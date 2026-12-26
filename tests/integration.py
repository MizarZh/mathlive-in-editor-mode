"""Test split-pane editing, settings, Escape and arrow navigation in a disposable vault."""

import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from urllib.request import ProxyHandler, build_opener

import websocket


PLUGIN_ROOT = Path(__file__).resolve().parents[1]
NOTE = "test.md"
PREFIX = "![[sample.svg]]\nא $a+b$\ntrying to replicate the bug:\n"
INITIAL = PREFIX + r"$$\left|a\right|+\left|b\right|\le\sqrt2$$"
BODY_EDIT = "\ncursor goes out after 1 letter"
EXPECTED = PREFIX + "$$ssss$$" + BODY_EDIT * 2


def write_json(path, data):
    path.write_text(json.dumps(data), encoding="utf-8")


def create_vault(root, asar):
    vault = root / "vault"
    profile = root / "config" / "obsidian"
    profile.mkdir(parents=True)
    vault_id = "abcd1234abcd1234"
    write_json(profile / "obsidian.json", {
        "vaults": {vault_id: {"path": str(vault), "open": True, "ts": int(time.time() * 1000)}},
    })
    write_json(profile / f"{vault_id}.json", {"x": 0, "y": 0, "width": 1200, "height": 800})
    if asar:
        shutil.copyfile(asar, profile / asar.name)

    obsidian = vault / ".obsidian"
    manifest = json.loads((PLUGIN_ROOT / "manifest.json").read_text(encoding="utf-8"))
    plugin_id = manifest["id"]
    plugin = obsidian / "plugins" / plugin_id
    plugin.mkdir(parents=True)
    for filename in ("main.js", "manifest.json", "styles.css"):
        shutil.copyfile(PLUGIN_ROOT / filename, plugin / filename)
    shutil.copytree(PLUGIN_ROOT / "fonts", plugin / "fonts")
    write_json(plugin / "data.json", {
        "display": True,
        "blockDisplay": True,
        "inlineDisplay": True,
        "inlineMenuIcon": False,
        "inlineWidgetPosition": "right",
        "hideMathJaxBlock": False,
        "hideMathJaxInline": False,
        "immediateUpdate": True,
    })
    write_json(obsidian / "community-plugins.json", [plugin_id])
    tabs = [
        {"id": f"tab{index}", "type": "tabs", "children": [{
            "id": f"editor{index}",
            "type": "leaf",
            "state": {"type": "markdown", "state": {"file": NOTE, "mode": "source", "source": False}},
        }]}
        for index in (1, 2)
    ]
    write_json(obsidian / "workspace.json", {
        "main": {"id": "main", "type": "split", "direction": "vertical", "children": tabs},
        "active": "editor2",
    })
    (vault / NOTE).write_text(INITIAL, encoding="utf-8")
    (vault / "sample.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="80">'
        '<rect width="320" height="80" fill="blue"/></svg>', encoding="utf-8",
    )
    return vault, profile


@contextmanager
def launch_obsidian(executable, root, profile):
    temp = root / "tmp"
    temp.mkdir()
    env = os.environ | {
        "APPIMAGE_EXTRACT_AND_RUN": "1",
        "XDG_CONFIG_HOME": str(profile.parent),
        "XDG_DATA_HOME": str(root / "data"),
        "XDG_CACHE_HOME": str(root / "cache"),
        "TMPDIR": str(temp),
    }
    command = [
        "xvfb-run", "-a", "-s", "-screen 0 1280x900x24",
        str(executable), "--disable-gpu", "--disable-breakpad",
        "--ozone-platform=x11",
        "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0",
        f"--user-data-dir={profile}",
    ]
    with (root / "obsidian.log").open("w+", encoding="utf-8") as log:
        process = subprocess.Popen(
            command, env=env, cwd=root, start_new_session=True,
            stdout=log, stderr=subprocess.STDOUT,
        )
        try:
            yield process
        except Exception:
            log.seek(0)
            lines = [line for line in log.read().splitlines() if "/appimage_extracted_" not in line]
            print("\n".join(lines[-20:]), file=sys.stderr)
            raise
        finally:
            try:
                os.killpg(process.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait()
            # The launcher can exit before its Chromium children finish shutting down.
            time.sleep(0.2)


def wait_until(description, predicate, timeout=15):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        result = predicate()
        if result:
            return result
        time.sleep(0.1)
    raise RuntimeError(f"Timed out waiting for {description}")


class CDP:
    def __init__(self, connection):
        self.connection = connection
        self.request_id = 0

    def call(self, method, **params):
        self.request_id += 1
        self.connection.send(json.dumps({"id": self.request_id, "method": method, "params": params}))
        while True:
            response = json.loads(self.connection.recv())
            if response.get("id") == self.request_id:
                if "error" in response:
                    raise RuntimeError(f"{method}: {response['error']}")
                return response["result"]

    def js(self, expression):
        response = self.call("Runtime.evaluate", expression=expression, returnByValue=True, awaitPromise=True)
        if "exceptionDetails" in response:
            raise RuntimeError(response["result"].get("description", response["exceptionDetails"]))
        return response["result"].get("value")

    def click(self, x, y):
        for event in ("mousePressed", "mouseReleased"):
            self.call("Input.dispatchMouseEvent", type=event, x=x, y=y, button="left", clickCount=1)

    def key(self, key, code, number, text="", modifiers=0):
        for event in ("keyDown", "keyUp"):
            self.call(
                "Input.dispatchKeyEvent", type=event, key=key, code=code,
                windowsVirtualKeyCode=number, text=text if event == "keyDown" else "",
                modifiers=modifiers,
            )


@contextmanager
def connect(profile, process, vault):
    opener = build_opener(ProxyHandler({}))
    port_file = profile / "DevToolsActivePort"

    def page_url():
        if process.poll() is not None:
            raise RuntimeError(f"Obsidian exited with status {process.returncode}")
        if not port_file.exists():
            return None
        port = port_file.read_text().splitlines()[0]
        with opener.open(f"http://127.0.0.1:{int(port)}/json/list", timeout=2) as response:
            targets = json.load(response)
        return next((
            target["webSocketDebuggerUrl"] for target in targets
            if target["type"] == "page" and target["url"].startswith("app://obsidian.md/")
        ), None)

    url = wait_until("Obsidian DevTools target", page_url, timeout=75)
    connection = websocket.create_connection(url, suppress_origin=True, timeout=15)
    try:
        cdp = CDP(connection)
        verify_vault(cdp, vault)
        yield cdp
    finally:
        connection.close()


def verify_vault(cdp, vault):
    base = wait_until("Obsidian vault", lambda: cdp.js("globalThis.app?.vault?.adapter?.basePath"))
    if Path(base).resolve() != vault:
        raise RuntimeError(f"Obsidian opened {base!r} instead of the disposable vault {str(vault)!r}")
    wait_until("two Live Preview panes", lambda: cdp.js(f"""
        (() => {{
            const leaves = globalThis.app?.workspace?.getLeavesOfType("markdown");
            return leaves?.length === 2 && leaves.every(({{view}}) => view.file?.path === {json.dumps(NOTE)} && view.editor?.cm?.contentDOM);
        }})()
    """))


def check_equal(label, actual, expected):
    if actual != expected:
        raise AssertionError(f"{label}\nExpected: {expected!r}\nActual:   {actual!r}")


def verify_document(cdp, vault, stage):
    check_equal(f"{stage} file", (vault / NOTE).read_text(encoding="utf-8"), EXPECTED)
    check_equal(
        f"{stage} editors",
        cdp.js('app.workspace.getLeavesOfType("markdown").map(leaf => leaf.view.editor.getValue())'),
        [EXPECTED, EXPECTED],
    )


def enable_plugin(cdp):
    # The caller has verified this is the disposable vault with only the fixture plugin installed.
    wait_until("the fixture plugin or first-run trust prompt", lambda: cdp.js("""
        app.plugins?.isEnabled() || [...document.querySelectorAll(".modal button")].some(
            button => button.textContent.trim() === "Trust author and enable plugins"
        )
    """))
    cdp.js("""
        [...document.querySelectorAll(".modal button")].find(
            button => button.textContent.trim() === "Trust author and enable plugins"
        )?.click()
    """)
    wait_until("MathLive registration", lambda: cdp.js('!!customElements.get("math-field")'))


def activate_preview(cdp, editor, index, name):
    point = wait_until(f"{editor} preview {index}", lambda: cdp.js(f"""
        (() => {{
            const root = {editor}.cm.contentDOM;
            const preview = root.querySelectorAll(".obsidian-mathlive-codemirror-wrapper > .stat")[{index}];
            const r = preview?.querySelector(".expr")?.getBoundingClientRect();
            if (!r?.width || !r.height) return null;
            if (!preview.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))) return null;
            window.clickedWrapper = preview.parentElement;
            return [r.left + r.width / 2, r.top + r.height / 2];
        }})()
    """))
    cdp.click(*point)
    wait_until(f"{name} focus after click", lambda: cdp.js(f"""
        window.{name} = clickedWrapper.querySelector("math-field");
        !!{name} && document.activeElement === {name} && !clickedWrapper.querySelector(".stat")
    """))


def replay(cdp, vault):
    cdp.call("Page.bringToFront")
    enable_plugin(cdp)
    cdp.js("""
        app.workspace.leftSplit.collapse();
        void (window.paneEditors = app.workspace.getLeavesOfType("markdown").map(leaf => leaf.view.editor));
    """)
    for round_number, pane in enumerate((1, 0, 1), start=1):
        cdp.js(f"""
            window.replayEditor = paneEditors[{pane}];
            replayEditor.focus();
            replayEditor.setCursor(2, 0);
        """)
        time.sleep(0.35)
        activate_preview(cdp, "replayEditor", 1, "replayField")
        time.sleep(0.3)
        check_equal(f"Round {round_number} formula focus after click", cdp.js(
            'replayField.executeCommand("selectAll"); document.activeElement === replayField'
        ), True)
        cdp.key("Backspace", "Backspace", 8)
        for _ in range(4):
            time.sleep(0.13)
            cdp.key("s", "KeyS", 83, text="s")
        time.sleep(0.13)
        check_equal(f"Round {round_number} field after typing", cdp.js("""
            [replayField.isConnected, document.activeElement === replayField, replayField.value]
        """), [True, True, "ssss"])

        cdp.js("""
            (() => {
                replayEditor.focus();
                const last = replayEditor.lastLine();
                replayEditor.setCursor(last, replayEditor.getLine(last).length);
            })()
        """)
        cdp.key("Enter", "Enter", 13, text="\r")
        cdp.call("Input.insertText", text=BODY_EDIT[1:])
        time.sleep(0.4)
        if round_number == 2:
            cdp.key("z", "KeyZ", 90, modifiers=2)
        time.sleep(0.4)
        print(f"Round {round_number}: pane {pane + 1} kept MathLive focused while typing ssss", flush=True)

    time.sleep(2.5)
    verify_document(cdp, vault, "Before reload")
    cdp.call("Page.reload")
    time.sleep(2.5)
    verify_vault(cdp, vault)
    wait_until("both editors populated after reload", lambda: cdp.js(
        'app.workspace.getLeavesOfType("markdown").every(leaf => leaf.view.editor.getValue().length > 0)'))
    cdp.call("Page.bringToFront")
    cdp.js("app.workspace.leftSplit.collapse(); void 0")
    time.sleep(.6)
    verify_document(cdp, vault, "After reload")


def verify_display_settings(cdp):
    cdp.js('window.displayEditor = app.workspace.getLeavesOfType("markdown")[0].view.editor; void 0')
    activate_preview(cdp, "displayEditor", 1, "displayBlock")
    result = cdp.js("""
        (async () => {
            const plugin = app.plugins.plugins["mathlive-in-editor-mode"];
            const editor = app.workspace.getLeavesOfType("markdown")[0].view.editor;
            const results = [];
            // MathLive hides its own menu when a theme disables text selection.
            const block = displayBlock;
            block.style.userSelect = "none";
            block.focus();
            await new Promise(resolve => setTimeout(resolve, 200));

            if (!block.shadowRoot.querySelector('[part~="menu-toggle"]')?.getBoundingClientRect().width) {
                throw new Error("Enabled block menu is hidden");
            }
            block.blur();
            await new Promise(resolve => setTimeout(resolve, 350));
            for (const change of [
                {blockMenuIcon: false}, {blockMenuIcon: true}, {display: false},
                {display: true, inlineDisplay: false}, {inlineDisplay: true, blockDisplay: false},
                {blockDisplay: true}
            ]) {
                Object.assign(plugin.settings, change);
                await plugin.saveSettings();
                await new Promise(resolve => setTimeout(resolve, 100));
                if (editor.cm.contentDOM.querySelector("math-field")) throw new Error("Idle field still mounted");
                const fields = [...editor.cm.contentDOM.querySelectorAll(".obsidian-mathlive-codemirror-wrapper > .stat")];
                results.push(fields.map(m => {
                    const menu = m.querySelector(".menuIcon");
                    const source = editor.getValue().slice(+m.dataset.from, +m.dataset.to);
                    const keyboard = m.querySelector(".keyboard");
                    return [source.trim(), !!menu?.getBoundingClientRect().width,
                        !!keyboard?.getBoundingClientRect().width];
                }));
            }
            return results;
        })()
    """)
    inline = ["a+b", False, False]
    block = ["ssss", True, True]
    check_equal("Live display settings", result, [
        [inline, ["ssss", False, True]], [inline, block], [], [block], [inline], [inline, block]
    ])


def verify_escape(cdp):
    """Escape should cancel an ordinary edit without stealing nested interactions."""
    cdp.call("Page.bringToFront")
    cdp.js("""
        app.workspace.getLeavesOfType("markdown")[0].detach();
        void (window.escapeEditor = app.workspace.getLeavesOfType("markdown")[0].view.editor);
    """)

    def click_part(selector):
        xy = wait_until(selector, lambda: cdp.js(f"""
            (() => {{
                const root = escapeField.shadowRoot;
                const item = {selector};
                const r = item?.getBoundingClientRect();
                return r?.width && r.height ? [r.x + r.width / 2, r.y + r.height / 2] : null;
            }})()
        """))
        cdp.click(*xy)
        time.sleep(0.35)

    content = 'root.querySelector("[part=content]")'
    menu = 'root.querySelector("[part~=menu-toggle]")'
    select_all = '[...root.querySelectorAll("menu li")].find(el => el.textContent.startsWith("Select All"))'
    for case in ("menu", "command", "ime", "select-all", "ctrl-a"):
        cdp.js(r"""
            (async () => {
                const e = escapeEditor;
                e.focus();
                e.setValue("reset");
                await new Promise(r => setTimeout(r, 200));
                e.setValue("Start\n$a+b$\n$$xyz$$\nEnd");
                e.setCursor(0, 0);
            })()
        """)
        activate_preview(cdp, "escapeEditor", 1, "escapeField")
        check_equal("Fresh block field", cdp.js("escapeField.value"), "xyz")
        click_part(content)
        cdp.js('escapeField.executeCommand("moveToMathfieldEnd")')
        cdp.key("s", "KeyS", 83, text="s")
        wait_until("first edit", lambda: cdp.js('escapeEditor.getLine(2) === "$$xyzs$$"'))
        if case == "menu":
            click_part(menu)
            wait_until("open menu", lambda: cdp.js('!!escapeField.shadowRoot.querySelector("menu")'))
        elif case == "command":
            cdp.key("\\", "Backslash", 220, text="\\")
            for letter in "frac":
                cdp.key(letter, "Key" + letter.upper(), ord(letter.upper()), text=letter)
                time.sleep(0.09)
            check_equal("LaTeX command mode", cdp.js("escapeField.mode"), "latex")
        elif case == "ime":
            cdp.js("""
                window.escapeComposing = false;
                escapeField.addEventListener("keydown", ev => {
                    window.escapeComposing = ev.isComposing;
                }, {capture: true, once: true});
            """)
            cdp.call("Input.imeSetComposition", text="ni", selectionStart=2, selectionEnd=2)

        cdp.key("Escape", "Escape", 27)
        time.sleep(0.4)
        state = cdp.js("""[escapeField.mode, escapeField.value, escapeEditor.getLine(2),
            document.activeElement === escapeField, !!escapeField.shadowRoot.querySelector("menu")]""")
        if case == "command":
            if not state[1].startswith(r"xyzs\frac"):
                raise AssertionError(f"Escape did not complete the command: {state}")
            check_equal(case, state, ["math", state[1], "$$" + state[1] + "$$", True, False])
            continue
        if case in ("menu", "ime"):
            check_equal(case, state, ["math", "xyzs", "$$xyzs$$", True, False])
            if case == "ime":
                check_equal("Escape during composition", cdp.js("escapeComposing"), True)
                # CDP has no OS candidate window. Explicitly cancel its preedit.
                cdp.call("Input.imeSetComposition", text="", selectionStart=0, selectionEnd=0)
            expected = "xyzsa"
        else:
            check_equal(case + " restored source", state[2:], ["$$xyz$$", False, False])
            activate_preview(cdp, "escapeEditor", 1, "escapeField")
            check_equal(case + " reopened", cdp.js("[escapeField.mode, escapeField.value]"), ["math", "xyz"])
            if case == "select-all":
                click_part(menu)
                click_part(select_all)
            else:
                cdp.key("a", "KeyA", 65, modifiers=2)
            wait_until("full selection", lambda: cdp.js("""
                escapeField.selection.ranges[0][0] === 0 &&
                escapeField.selection.ranges[0][1] === escapeField.lastOffset
            """))
            expected = "a"

        cdp.key("a", "KeyA", 65, text="a")
        time.sleep(0.4)
        check_equal(case + " subsequent input", cdp.js("""
            [escapeField.value, escapeEditor.getLine(2), document.activeElement === escapeField]
        """), [expected, "$$" + expected + "$$", True])
    print("PASS: Escape with menu, LaTeX completion, IME, menu Select All and Ctrl+A.")


def verify_vertical_navigation(cdp):
    """Navigate the single pane left by verify_escape using actual arrow events."""
    def load(formula, line=1, column=3, suffix=""):
        note = "abcdefghijklmnop\n$$" + formula + "$$" + suffix + "\nabcdefghijklmnop"
        cdp.js(f"""
            (() => {{
                const e = app.workspace.getLeavesOfType("markdown")[0].view.editor;
                window.navEditor = e;
                e.focus();
                e.setValue({json.dumps(note)});
                e.setCursor({line}, {column});
            }})()
        """)
        wait_until("visible math field", lambda: cdp.js("""
            window.navField = navEditor.cm.contentDOM.querySelector(".obsidian-mathlive-codemirror-wrapper > .stat");
            !!navField?.getBoundingClientRect().height
        """))
        time.sleep(0.35)
        return note

    def arrow(direction):
        key = "Arrow" + direction
        cdp.key(key, key, {"Up": 38, "Down": 40, "Left": 37, "Right": 39}[direction])
        time.sleep(0.25)
        return cdp.js("""
            (() => {
                const e = navEditor, m = e.cm.contentDOM.querySelector("math-field");
                if (document.activeElement === m) {
                    const atom = m.getElementInfo(m.position);
                    return ["field", m.position, atom?.latex];
                }
                const {line, ch} = e.getCursor();
                return [e.cm.hasFocus ? "editor" : "other", line, ch];
            })()
        """)

    def alignment(mode):
        cdp.js(f"""
            (async () => {{
                const plugin = app.plugins.plugins["mathlive-in-editor-mode"];
                plugin.settings.blockAlignment = "{mode}";
                await plugin.saveSettings();
            }})()
        """)

    check_equal("Default block alignment", cdp.js(
        'app.plugins.plugins["mathlive-in-editor-mode"].settings.blockAlignment'), "start")
    for mode in ("start", "center"):
        alignment(mode)
        for formula in (r"\frac{abc}{def}", r"\begin{matrix}ab&cd\\ef&gh\end{matrix}"):
            note = load(formula)
            position = cdp.js("""
                (() => {
                    const frame = navField.getBoundingClientRect();
                    const formula = navField.querySelector(".expr .ML__latex").getBoundingClientRect();
                    if (Math.abs((formula.left + formula.right - frame.left - frame.right) / 2) < 2)
                        return "center";
                    return formula.left - frame.left < 14 ? "start" : "unexpected";
                })()
            """)
            check_equal("Block alignment", position, mode)
            top = arrow("Down")
            bottom = arrow("Down")
            check_equal("top row", top[0], "field")
            check_equal("bottom row", bottom[0], "field")
            rows = ("abc", "def") if "frac" in formula else ("abcd", "efgh")
            if top[2] not in set(rows[0]) or bottom[2] not in set(rows[1]):
                raise AssertionError(f"Expected two distinct rows in {formula}: {top}, {bottom}")
            below = arrow("Down")
            check_equal("exit below", below[:2], ["editor", 2])
            check_equal("enter from below", arrow("Up"), bottom)
            check_equal("return to first row", arrow("Up"), top)
            above = arrow("Up")
            check_equal("exit above", above[:2], ["editor", 1])
            if abs(above[2] - 3) > 1 or abs(below[2] - 3) > 1:
                raise AssertionError(f"Column drift: {above}, {below}")
            check_equal("navigation must preserve Markdown", cdp.js("navEditor.getValue()"), note)

    load("abcdef", line=0, column=4)
    check_equal("reveal folded source", arrow("Down")[:2], ["editor", 1])
    middle = arrow("Down")
    if middle[0] != "field" or not 0 < middle[1] < 6:
        raise AssertionError(f"Lost target column after unfolding: {middle}")

    load("abcdef", suffix=" trailing text")
    check_equal("enter above trailing text", arrow("Down")[0], "field")
    trailing = arrow("Down")
    if trailing[:2] != ["editor", 1] or trailing[2] < len("$$abcdef$$"):
        raise AssertionError(f"Expected text after block: {trailing}")
    check_equal("return from trailing text", arrow("Up")[0], "field")

    load("a" * 240, column=1)
    wrapped = arrow("Down")
    if wrapped[:2] != ["editor", 1] or wrapped[2] <= 1:
        raise AssertionError(f"Skipped a wrapped source row: {wrapped}")
    load("abcdef", column=8)
    check_equal("enter from left", arrow("Right")[:2], ["field", 0])
    check_equal("exit to left", arrow("Left"), ["editor", 1, 8])
    load("abcdef", line=2, column=0)
    check_equal("enter from right", arrow("Left")[:2], ["field", 6])
    check_equal("exit to right", arrow("Right"), ["editor", 2, 0])
    alignment("start")
    print("PASS: Start/Center alignment, vertical navigation, fractions, matrices, wrapping and horizontal entry.")


def verify_settings_preview(cdp):
    """Check the actual settings tab, including Obsidian's separate window."""
    result = cdp.js(r"""
        (async () => {
            const plugin = app.plugins.plugins["mathlive-in-editor-mode"];
            const editor = app.workspace.getLeavesOfType("markdown")[0].view.editor;
            const note = editor.getValue();
            const original = {...plugin.settings};
            await app.setting.open();
            await app.setting.openTabById(plugin.manifest.id);
            const settle = () => new Promise(resolve => setTimeout(resolve, 200));
            try {
                await settle();
                const root = app.setting.activeTab.containerEl;
                const field = root.querySelector(".mathlive-preview math-field");
                const source = root.querySelector(".mathlive-preview-source input");
                const macros = root.querySelector(".mathlive-customization textarea");
                const set = (element, value) => {
                    element.value = value;
                    const win = element.ownerDocument.defaultView;
                    element.dispatchEvent(new win.Event("input", {bubbles: true}));
                };
                const rendered = () => field.shadowRoot.querySelector(".ML__latex").textContent;
                const [macroPanel, shortcutPanel, keyPanel] = root.querySelectorAll(".mathlive-rules");
                const addRow = panel => panel.querySelector(".mathlive-rules-footer button").click();
                const switchMode = panel => panel.querySelector(".mathlive-rules-header button").click();
                addRow(macroPanel);
                const [name, expansion] = macroPanel.querySelectorAll("input");
                set(name, "demo");
                set(expansion, "\\alpha");
                const saved = plugin.settings.macros;
                addRow(macroPanel);
                const inputs = macroPanel.querySelectorAll("input");
                set(inputs[2], "demo");
                set(inputs[3], "\\gamma");
                if (!macroPanel.classList.contains("is-invalid") || saved !== plugin.settings.macros)
                    throw new Error("Duplicate rule replaced a valid macro");
                macroPanel.querySelectorAll(".mathlive-rule button")[1].click();
                switchMode(macroPanel);
                if (macros.hidden) throw new Error("Could not switch to JSON5");
                set(source, "\\demo");
                await settle();
                const first = rendered();
                set(macros, "{");
                await settle();
                const invalid = root.querySelectorAll(".is-invalid").length;
                const previous = rendered();
                set(macros, "{ demo: '\\\\beta' }");
                switchMode(macroPanel);
                if (!macros.hidden || macroPanel.querySelectorAll("input")[1].value !== "\\beta")
                    throw new Error("Updated JSON5 did not return to rows");
                addRow(shortcutPanel);
                const [trigger, latex] = shortcutPanel.querySelectorAll("input");
                set(trigger, "ifty");
                set(latex, "\\infty");
                const addShortcut = (key, value) => {
                    addRow(shortcutPanel);
                    const row = shortcutPanel.querySelector(".mathlive-rule:last-child");
                    const [trigger, input] = row.querySelectorAll("input");
                    set(trigger, key);
                    set(input, value);
                    return {row, trigger, input};
                };
                addShortcut("bra", "\\langle #?\\rvert");
                const snippet = addShortcut("braket", "\\langle x\\mid #?\\rangle");
                const warning = shortcutPanel.querySelector(".mathlive-prefix-warning");
                if (warning.hidden || !warning.textContent.includes("braket") ||
                    !plugin.settings.inlineShortcuts.includes("braket"))
                    throw new Error("Missing prefix warning or blocked save");
                const {row, input} = snippet;
                const index = input.value.indexOf("x");
                input.focus();
                input.setSelectionRange(index, index + 1);
                row.querySelector(".mathlive-shortcut-editor button").click();
                await settle();
                const template = "\\langle #?\\mid #?\\rangle";
                const boxes = row.querySelector(".mathlive-rule-result").textContent.match(/[□◻]/g);
                if (input.value !== template || input.selectionStart !== index + 2 ||
                    boxes?.length !== 2 || field.inlineShortcuts.braket !== template)
                    throw new Error("Placeholder insertion, preview or raw shortcut mismatch");
                switchMode(shortcutPanel);
                if (warning.hidden) throw new Error("Lost prefix warning in JSON5");
                switchMode(shortcutPanel);
                const last = shortcutPanel.querySelector(".mathlive-rule:last-child");
                set(last.querySelector("input"), "qbt");
                if (!warning.hidden) throw new Error("Stale shortcut prefix warning");
                addRow(keyPanel);
                keyPanel.querySelector("input").dispatchEvent(new root.ownerDocument.defaultView.KeyboardEvent(
                    "keydown", {key: "a", code: "KeyA", ctrlKey: true, altKey: true, bubbles: true}));
                await settle();
                const corrected = rendered();
                root.querySelector(".mathlive-preview button").click();
                const cleared = [field.value, source.value];
                field.executeCommand(["insert", "x"]);
                await settle();
                return [first, invalid, previous, corrected, root.querySelectorAll(".is-invalid").length,
                    field.inlineShortcuts.ifty, field.keybindings.at(-1).key, cleared,
                    source.value, note === editor.getValue()];
            } finally {
                Object.assign(plugin.settings, original);
                await plugin.saveSettings();
                app.setting.close();
            }
        })()
    """)
    check_equal("Settings preview", result,
                ["α", 1, "α", "β", 0, r"\infty", "ctrl+alt+a", ["", ""], "x", True])
    print("PASS: Settings preview, invalid JSON5 recovery and note isolation.")


def verify_mixed_modes(cdp):
    # The fixture has two inline and two block equations. The temporary
    # editor must never redirect input to a permanent field in the same pane.
    for inline in (True, False):
        cdp.js(f"""
            demandPlugin.settings.inlineOnDemand = {json.dumps(inline)};
            demandPlugin.settings.blockOnDemand = {json.dumps(not inline)};
            demandPlugin.saveSettings()
        """)
        wait_until("persistent pair", lambda: cdp.js("demandPreviews().length === 2 && !demandFields().length"))
        index = 0 if inline else 2
        point = cdp.js(f"""
            (() => {{
                const r = demandEditor.cm.contentDOM.querySelectorAll(".math")[{index}].getBoundingClientRect();
                return [r.left + r.width / 2, r.top + r.height / 2];
            }})()
        """)
        cdp.click(*point)
        time.sleep(0.4)
        check_equal("Mixed field focus", cdp.js("""
            [demandPreviews().length, demandFields().length, document.activeElement.value,
             document.activeElement.parentElement.classList.contains("mathlive-temporary")]
        """), [2, 1, "a+b" if inline else "xyz", True])
        cdp.key("Escape", "Escape", 27)
        wait_until("only persistent fields", lambda: cdp.js("demandPreviews().length === 2 && !demandFields().length"))

    result = cdp.js("""
        (async () => {
            const results = [];
            for (const display of [true, false, true]) {
                Object.assign(demandPlugin.settings, {display, blockOnDemand: false, inlineOnDemand: false,
                    hideMathJaxBlock: false, hideMathJaxInline: true});
                await demandPlugin.saveSettings();
                await new Promise(resolve => setTimeout(resolve, 250));
                const preview = demandEditor.cm.contentDOM.querySelector("span.math mjx-container");
                results.push([demandPreviews().length, demandFields().length, preview?.getBoundingClientRect().width > 0]);
            }
            demandPlugin.settings.hideMathJaxInline = false;
            demandPlugin.settings.inlineOnDemand = demandPlugin.settings.blockOnDemand = true;
            await demandPlugin.saveSettings();
            return results;
        })()
    """)
    check_equal("Global switch restores MathLive only", result, [[2, 2, False], [0, 0, True], [2, 2, False]])
    print("PASS: Mixed display modes, correct focus and global switch.")


def verify_on_demand(cdp):
    """Click an equation in Live Preview, switch fields and check the Markdown."""
    cdp.js(r"""
        (async () => {
            window.demandPlugin = app.plugins.plugins["mathlive-in-editor-mode"];
            window.demandEditor = app.workspace.getLeavesOfType("markdown")[0].view.editor;
            window.demandPreviews = () => demandEditor.cm.contentDOM.querySelectorAll(".obsidian-mathlive-codemirror-wrapper > .stat");
            window.demandFields = () => [...demandEditor.cm.contentDOM.querySelectorAll("math-field")];
            demandEditor.focus();
            demandEditor.setValue("Start\nInline $a+b$ and $x^2$.\n\n$$xyz$$\n\n$$abc$$\nEnd");
            demandEditor.setCursor(0, 0);
            demandPlugin.settings.blockOnDemand = demandPlugin.settings.inlineOnDemand = true;
            await demandPlugin.saveSettings();
        })()
    """)
    wait_until("four native previews", lambda: cdp.js(
        'demandEditor.cm.contentDOM.querySelectorAll(".math").length === 4'))
    check_equal("Idle", cdp.js("demandFields().length"), 0)
    verify_mixed_modes(cdp)

    def click(index, expected):
        point = cdp.js(f"""
            (() => {{
                const rect = demandEditor.cm.contentDOM.querySelectorAll(".math")[{index}].getBoundingClientRect();
                return [rect.left + rect.width / 2, rect.top + rect.height / 2];
            }})()
        """)
        cdp.click(*point)
        time.sleep(0.4)
        check_equal("One focused equation", cdp.js(
            'demandFields().map(m => [m.value, document.activeElement === m])'), [[expected, True]])

    click(0, "a+b")
    cdp.key("s", "KeyS", 83, text="s")
    wait_until("immediate edit", lambda: cdp.js('demandEditor.getLine(1).includes("a+bs")'))
    cdp.key("Escape", "Escape", 27)
    wait_until("dismiss on Escape", lambda: cdp.js("!demandFields().length"))
    check_equal("Cancel inline", cdp.js("demandEditor.getLine(1)"), "Inline $a+b$ and $x^2$.")
    cdp.js("demandPlugin.settings.immediateUpdate = false")
    click(2, "xyz")
    cdp.key("s", "KeyS", 83, text="s")
    time.sleep(0.25)
    check_equal("Defer block edit", cdp.js("demandEditor.getLine(3)"), "$$xyz$$")
    click(3, "abc")
    check_equal("Commit previous block", cdp.js("demandEditor.getLine(3)"), "$$xyzs$$")
    cdp.js("demandEditor.focus(); demandEditor.setCursor(0, 1)")
    wait_until("leave equation", lambda: cdp.js("!demandFields().length"))
    cdp.js("demandEditor.setCursor(1, 8)")
    wait_until("source activates field", lambda: cdp.js(
        'demandFields().length === 1 && demandFields()[0].value === "a+b" && demandEditor.cm.hasFocus'))
    verify_inline_panels(cdp)
    verify_source_buttons(cdp)
    cdp.js("demandPlugin.settings.immediateUpdate = true; demandPlugin.settings.blockOnDemand = demandPlugin.settings.inlineOnDemand = false; demandPlugin.saveSettings()")
    wait_until("restore always visible", lambda: cdp.js("demandPreviews().length === 3 && !demandFields().length"))
    print("PASS: On-demand activation, cancel, deferred switch and source editing.")


def verify_inline_panels(cdp):
    """Use a wrapped paragraph so an editor at the logical line end fails."""
    cdp.js(r"""
        (async () => {
            window.panelNote = "Start\n\n" + "word ".repeat(17) +
                "some $a+b$ text and $c+d$ " + "more ".repeat(28) + "\n\nEnd";
            demandEditor.focus();
            demandEditor.setValue(panelNote);
            demandEditor.setCursor(0, 0);
            demandPlugin.settings.immediateUpdate = true;
            window.panelState = () => {
                const dom = demandEditor.cm.contentDOM;
                const box = node => {
                    const r = node?.getBoundingClientRect();
                    return r && [r.left, r.top, r.right, r.bottom];
                };
                return {
                    fields: demandFields().map(box),
                    math: [...dom.querySelectorAll("span.math")].map(box),
                    end: box(dom.lastElementChild)[1],
                    right: box(dom)[2],
                };
            };
        })()
    """)
    for mode in ("below", "floating"):
        cdp.js(f'demandPlugin.settings.inlinePanel = "{mode}"; demandPlugin.saveSettings()')
        time.sleep(0.55)
        before = cdp.js("panelState()")
        for index in (0, 1):
            left, top, right, bottom = before["math"][index]
            cdp.click((left + right) / 2, (top + bottom) / 2)
            time.sleep(0.45)
            now = cdp.js("panelState()")
            check_equal("one inline panel", len(now["fields"]), 1)
            field = now["fields"][0]
            if not (bottom <= field[1] <= bottom + 16 and field[2] <= now["right"] + 1):
                raise AssertionError(f"{mode} did not follow its visual row: {before}, {now}")
            expected_left = min(left, now["right"] - (field[2] - field[0]))
            if abs(field[0] - expected_left) > 2:
                raise AssertionError(f"{mode} not aligned: {before}, {now}")
            shift = now["end"] - before["end"]
            if mode == "below" and shift < field[3] - field[1] - 2:
                raise AssertionError(f"Below did not reserve space: {shift}")
            if mode == "floating" and abs(shift) > 1:
                raise AssertionError(f"Floating shifted the paragraph: {shift}")
            cdp.key("s", "KeyS", 83, text="s")
            wait_until("inline edit", lambda: cdp.js("demandEditor.getValue() !== panelNote"))
            cdp.key("Escape", "Escape", 27)
            wait_until("panel dismissal", lambda: cdp.js("!demandFields().length"))
            check_equal("no Markdown layout edits", cdp.js("demandEditor.getValue() === panelNote"), True)
            time.sleep(0.2)
    for mode in ("below", "floating"):
        cdp.js(f"""
            (async () => {{
                Object.assign(demandPlugin.settings, {{inlinePanel: "{mode}", inlineMenuIcon: true,
                    inlineKeyboardIcon: true}});
                await demandPlugin.saveSettings();
                demandEditor.focus();
                demandEditor.setValue("$d$ same unit vector.");
                demandEditor.setCursor(0, 1);
            }})()
        """)
        wait_until("compact field with both controls", lambda: cdp.js("""
            (() => {
                const m = demandFields()[0];
                if (!m || m.offsetWidth >= 180) return false;
                return ["menu-toggle", "virtual-keyboard-toggle"].every(part =>
                    m.shadowRoot.querySelector('[part="' + part + '"]')?.offsetWidth > 0);
            })()
        """))
    # Expanded source has a caret-sized anchor even for a wide matrix.
    matrix = r"fexfref\gamma e\begin{pmatrix}" + r"\\".join(
        " & ".join([r"\placeholder{}"] * 5) for _ in range(5)) + r"\end{pmatrix}"
    note = "I tried $" + matrix + "$ but something is not good here\nNext paragraph"
    for mode in ("below", "floating"):
        cdp.js(f"""
            (async () => {{
                Object.assign(demandPlugin.settings, {{inlinePanel: "{mode}", inlineMenuIcon: true,
                    inlineKeyboardIcon: true}});
                await demandPlugin.saveSettings();
                demandEditor.focus();
                demandEditor.setValue({json.dumps(note)});
                demandEditor.setCursor(0, 12);
            }})()
        """)
        wait_until("matrix fits without horizontal clipping", lambda: cdp.js("""
            (() => {
                const m = demandFields()[0];
                const body = m?.shadowRoot.querySelector('[part="content"]');
                if (!body || !body.querySelector(".ML__mtable")) return false;
                const host = m.getBoundingClientRect();
                const pane = demandEditor.cm.contentDOM.getBoundingClientRect();
                return body.clientWidth > 0 && body.scrollWidth <= body.clientWidth + 1 &&
                    host.right <= pane.right + 1 && host.left >= pane.left - 1;
            })()
        """))
        check_equal("Matrix source unchanged", cdp.js("demandEditor.getValue()"), note)
    cdp.js("demandPlugin.settings.inlineMenuIcon = demandPlugin.settings.inlineKeyboardIcon = false")
    cdp.js("delete demandPlugin.settings.inlinePanel; demandPlugin.saveSettings()")
    print("PASS: Below and Floating alignment on wrapped text, editing and dismissal.")


def verify_source_buttons(cdp):
    matrix = r"\begin{pmatrix}a&b\\c&d\\e&f\\g&h\\i&j\end{pmatrix}"
    note = "Start\n\nInline $" + matrix + "$ and $x^2$.\n\n$$xyz$$\n\nEnd"
    cdp.js(f"demandEditor.setValue({json.dumps(note)}); demandEditor.setCursor(0, 0)")
    wait_until("matrix preview", lambda: cdp.js(
        '!!demandEditor.cm.contentDOM.querySelector("span.math mjx-mtable")'))
    for selector, button, expected in [
        ("span.math", ".mathlive-edit-source", matrix),
        ("div.math-block", ".edit-block-button", "xyz"),
    ]:
        cdp.js("demandEditor.setCursor(0, 0)")
        time.sleep(0.3)
        x, y, height, rendered = cdp.js(f"""
            (() => {{
                const math = demandEditor.cm.contentDOM.querySelector("{selector}");
                const b = math.getBoundingClientRect();
                return [b.x + b.width / 2, b.y + 4, b.height,
                    math.querySelector("mjx-math").getBoundingClientRect().height];
            }})()
        """)
        if height + 1 < rendered:
            raise AssertionError(f"Hover area {height}px is shorter than math {rendered}px")
        cdp.call("Input.dispatchMouseEvent", type="mouseMoved", x=x, y=y)
        point = wait_until(button, lambda: cdp.js(f"""
            (() => {{
                const r = demandEditor.cm.dom.querySelector("{button}")?.getBoundingClientRect();
                return r?.width ? [r.x + r.width / 2, r.y + r.height / 2] : null;
            }})()
        """))
        cdp.call("Input.dispatchMouseEvent", type="mouseMoved", x=point[0], y=point[1])
        cdp.click(*point)
        time.sleep(0.4)
        check_equal("First source click", cdp.js("""
            [demandEditor.getSelection(), demandEditor.cm.hasFocus,
             demandFields().map(m => demandEditor.getValue().slice(+m.dataset.from, +m.dataset.to))]
        """), [expected, True, [expected]])
    cdp.js("demandEditor.setSelection({line:2,ch:0},{line:4,ch:7})")
    wait_until("multi-equation selection", lambda: cdp.js("!demandFields().length"))
    check_equal("Source buttons preserve Markdown", cdp.js("demandEditor.getValue()"), note)
    print("PASS: Tall inline hover, first source clicks and multi-equation selection.")


def verify_macro_sync(cdp):
    cdp.call("Page.bringToFront")
    result = cdp.js(r"""
        (async () => {
            const p = app.plugins.plugins["mathlive-in-editor-mode"];
            const e = app.workspace.getLeavesOfType("markdown")[0].view.editor;
            const saved = {...p.settings};
            const wait = () => new Promise(resolve => setTimeout(resolve, 400));
            const note = "Start\n$\\mlsample$\n\n$$\\mlpair{a}{b}+\\placeholder{}+\\alpha$$\nEnd";
            const rows = [];
            e.focus();
            e.setValue(note);
            e.setCursor(0, 0);
            await wait();
            try {
                for (const [enabled, macros] of [
                    [true, {mlsample:"x", mlpair:"#1+#2", alpha:"X"}],
                    [true, {mlsample:{def:"y", args:0}}],
                    [false, {mlsample:"y"}]
                ]) {
                    p.settings.syncMathJaxMacros = enabled;
                    p.settings.macros = JSON.stringify(macros);
                    await p.saveSettings();
                    await wait();
                    const [inline, block] = [...e.cm.contentDOM.querySelectorAll(".math")]
                        .map(el => el.textContent.replace(/\s/g, ""));
                    rows.push([inline, block, e.getValue() === note]);
                }
            } finally {
                Object.assign(p.settings, saved);
                await p.saveSettings();
            }
            return rows;
        })()
    """)
    first, second, disabled = result
    check_equal("Macro updates leave source intact", [r[2] for r in result], [True] * 3)
    if first[0] != "𝑥" or first[1] != "𝑎+𝑏+◻+𝛼" or second[0] != "𝑦":
        raise AssertionError(f"Unexpected macro rendering: {result}")
    if r"\mlpair" not in second[1] or disabled[0] != r"\mlsample" or r"\placeholder" not in disabled[1]:
        raise AssertionError(f"Macro removal failed: {result}")

    print("PASS: MathJax sync, existing commands and removal.")


def verify_preview_macros(cdp):
    """Preserve defaults with no overrides, nested custom definitions and active input."""
    cdp.js("""
        window.macroPlugin = app.plugins.plugins["mathlive-in-editor-mode"];
        window.macroEditor = app.workspace.getLeavesOfType("markdown")[0].view.editor;
        window.savedPreviewSettings = {...macroPlugin.settings};
        window.readMacroPreview = () => {
            const root = macroEditor.cm.contentDOM;
            const expr = root.querySelector(".stat > .expr");
            return expr && !expr.querySelector(".ML__error") && expr.textContent;
        };
        void 0
    """)
    try:
        for macros, note, expected in [
            ({}, r"$\R+\iff+\ket{x}$", "R+⟺+∣x⟩"),
            ({"mlouter": r"\R+\alpha"}, r"$\mlouter+\ket{x}$", "R+α+∣x⟩"),
            ({"mlouter": r"\R+\alpha", "R": r"\beta"}, r"$\mlouter+\ket{x}$", "β+α+∣x⟩"),
        ]:
            source = "Start\n" + note + "\nEnd"
            cdp.js(f"""
                (async () => {{
                    macroEditor.focus();
                    macroEditor.setValue("Start");
                    Object.assign(macroPlugin.settings, {{
                        display:true, inlineDisplay:true, inlineOnDemand:false, hideMathJaxInline:false,
                        macros:{json.dumps(json.dumps(macros))}
                    }});
                    await macroPlugin.saveSettings();
                    macroEditor.setValue({json.dumps(source)});
                    macroEditor.setCursor(0, 0);
                }})()
            """)
            text = wait_until("built-in and custom commands", lambda: cdp.js("readMacroPreview()"))
            check_equal("Preview text", text, expected)
            check_equal("No leaked temporary field", cdp.js('document.querySelectorAll("body > math-field").length'), 0)
            activate_preview(cdp, "macroEditor", 0, "activeMacro")
            expanded = wait_until("live macro expansion", lambda: cdp.js("""
                activeMacro.hasFocus() && !activeMacro.shadowRoot.querySelector(".ML__error") &&
                activeMacro.shadowRoot.querySelector(".ML__latex")
                    ?.textContent.replace(/[\\u200b\\u200e\\u200f]/g, "")
            """))
            check_equal("Live expansion", expanded, text)
            cdp.js("macroEditor.focus()")
            wait_until("restored macro preview", lambda: cdp.js("readMacroPreview()") == expected)
            check_equal("Click and blur preserve macros", cdp.js("macroEditor.getValue()"), source)
        # Some missing definitions (e.g. limsup) change layout without an
        # ML__error node. An unrelated macro must leave that layout intact.
        layouts = cdp.js(r"""
            (async () => {
                const values = [];
                const expr = "Start\n$$\\limsup_{n}x$$\nEnd";
                for (const macros of ["", '{unrelated:"x"}']) {
                    macroEditor.setValue("Start");
                    Object.assign(macroPlugin.settings, {
                        blockDisplay:true, blockOnDemand:false, hideMathJaxBlock:false, macros
                    });
                    await macroPlugin.saveSettings();
                    macroEditor.setValue(expr);
                    macroEditor.setCursor(0,0);
                    await new Promise(r => setTimeout(r, 300));
                    values.push(macroEditor.cm.contentDOM.querySelector(".stat .expr")?.innerHTML);
                }
                return values;
            })()
        """)
        if not layouts[0] or layouts[0] != layouts[1]:
            raise AssertionError("An unrelated macro changed the default limit layout")
    finally:
        cdp.js("""
            macroEditor.setValue("Start");
            Object.assign(macroPlugin.settings, savedPreviewSettings);
            macroPlugin.saveSettings()
        """)
    print("PASS: Default, nested and overridden macros survive preview, activation and blur.")


def verify_cached_previews(cdp):
    """Changing a macro invalidates both copies, while placeholder slots stay interactive."""
    result = cdp.js(r"""
        (async () => {
            const p = app.plugins.plugins["mathlive-in-editor-mode"];
            const e = app.workspace.getLeavesOfType("markdown")[0].view.editor;
            const saved = p.settings.macros;
            const note = "Start\n$\\mlstudy$ and $\\mlstudy$\n$$\\frac{\\placeholder{}}{x}$$\nEnd";
            e.focus();
            e.setValue(note);
            e.setCursor(0, 0);
            const rows = [];
            try {
                for (const command of ["\\alpha", "\\beta"]) {
                    p.settings.macros = JSON.stringify({mlstudy:command});
                    await p.saveSettings();
                    await new Promise(resolve => setTimeout(resolve, 450));
                    const root = e.cm.contentDOM;
                    const text = [...root.querySelectorAll(".stat > .expr")].map(el => el.textContent.trim());
                    rows.push([text, root.querySelectorAll("math-field").length, e.getValue() === note]);
                }
            } finally {
                p.settings.macros = saved;
                await p.saveSettings();
            }
            return rows;
        })()
    """)
    check_equal("Cached macros and placeholder fallback", result,
                [[["α", "α"], 1, True], [["β", "β"], 1, True]])
    print("PASS: Duplicate macro previews refresh and placeholder slots keep live fields.")


def verify_numeric_previews(cdp):
    """Activate one of several lookalike previews and verify its exact Markdown range."""
    note = "Start\n$x_{1234}+y$ and $x_{5678}+y$ and $x_{1234}+y$\nEnd"
    cdp.js(f"""
        window.numericEditor = app.workspace.getLeavesOfType("markdown")[0].view.editor;
        numericEditor.focus();
        numericEditor.setValue({json.dumps(note)});
        numericEditor.setCursor(0, 0);
        window.previewDigits = () => [...numericEditor.cm.contentDOM.querySelectorAll(".stat .expr")]
            .map(el => el.textContent.replace(/[^0-9]/g, ""));
        void 0
    """)
    wait_until("three numeric previews", lambda: cdp.js("previewDigits().length === 3"))
    check_equal("Distinct indices", cdp.js("previewDigits()"), ["1234", "5678", "1234"])
    activate_preview(cdp, "numericEditor", 1, "numericField")
    cdp.js('numericField.executeCommand("moveToMathfieldEnd")')
    cdp.key("q", "KeyQ", 81, text="q")
    cdp.js("numericEditor.focus()")
    wait_until("restored numeric previews", lambda: cdp.js("previewDigits().length === 3"))
    check_equal("Numeric source", cdp.js("numericEditor.getValue()"), note.replace("5678}+y", "5678}+yq"))
    check_equal("Cached siblings", cdp.js("previewDigits()"), ["1234", "5678", "1234"])
    print("PASS: Distinct numeric previews, exact source edit and repeated sibling.")


def verify_block_padding(cdp):
    for immediate in (True, False):
        cdp.js(r"""
            (async () => {
                window.padPlugin = app.plugins.plugins["mathlive-in-editor-mode"];
                window.padEditor = app.workspace.getLeavesOfType("markdown")[0].view.editor;
                padPlugin.settings.preserveBlockFormat = true;
                padPlugin.settings.immediateUpdate = """ + json.dumps(immediate) + r""";
                await padPlugin.saveSettings();
                padEditor.focus();
                padEditor.setValue("Start\n$$\n    a + b\n  $$\nEnd");
                padEditor.setCursor(0, 0);
                await new Promise(resolve => setTimeout(resolve, 500));
            })()
        """)
        activate_preview(cdp, "padEditor", 0, "padField")
        cdp.js('padField.executeCommand("moveToMathfieldEnd")')
        time.sleep(0.3)
        cdp.key("q", "KeyQ", 81, text="q")
        time.sleep(0.4)
        before = "Start\n$$\n    a + b\n  $$\nEnd"
        after = "Start\n$$\n    a+bq\n  $$\nEnd"
        check_equal("Block before blur", cdp.js("padEditor.getValue()"), after if immediate else before)
        cdp.js("padField.blur()")
        time.sleep(0.3)
        check_equal("Block after blur", cdp.js("padEditor.getValue()"), after)
    cdp.js("padPlugin.settings.preserveBlockFormat = false; padPlugin.settings.immediateUpdate = true; padPlugin.saveSettings()")
    print("PASS: Block padding in both update modes.")


def verify_field_reuse(cdp):
    """Move both anchors and ensure CodeMirror updates the original DOM in place."""
    for immediate in (True, False):
        cdp.js(r"""
            (async () => {
                const plugin = app.plugins.plugins["mathlive-in-editor-mode"];
                plugin.settings.immediateUpdate = """ + json.dumps(immediate) + r""";
                await plugin.saveSettings();
                const e = window.reuseEditor = app.workspace.getLeavesOfType("markdown")[0].view.editor;
                e.focus();
                e.setValue("Start\n$a$\n$$b$$\nEnd");
                e.setCursor(0, 0);
            })()
        """)
        wait_until("two visible previews", lambda: cdp.js("""
            window.reused = [...reuseEditor.cm.contentDOM.querySelectorAll(".obsidian-mathlive-codemirror-wrapper > .stat")];
            window.previewSource = m => reuseEditor.getValue().slice(+m.dataset.from, +m.dataset.to);
            reused.length === 2 && reused.map(previewSource).join(",") === "a,b"
        """))
        cdp.js('reuseEditor.replaceRange("New ", {line:0, ch:0}); window.editedFields = []')
        time.sleep(0.35)
        for index, key in enumerate(("q", "z")):
            check_equal("Reused DOM and current source ranges", cdp.js("""
                reused.map(m => m.isConnected && previewSource(m))
            """), ["a", "b"] if index == 0 else [False, "b"])
            before = cdp.js("reuseEditor.getValue()")
            activate_preview(cdp, "reuseEditor", index, "reuseField")
            check_equal("Activated mapped field", cdp.js("reuseField.value === previewSource(reuseField)"), True)
            cdp.js('editedFields.push(reuseField); reuseField.executeCommand("moveToMathfieldEnd")')
            time.sleep(0.15)
            cdp.key(key, "Key" + key.upper(), ord(key.upper()), text=key)
            time.sleep(0.35)
            after = "New Start\n$aq$\n" + ("$$b$$" if index == 0 else "$$bz$$") + "\nEnd"
            check_equal("Reused field focus", cdp.js("document.activeElement === reuseField"), True)
            check_equal("Reused field before blur", cdp.js("reuseEditor.getValue()"), after if immediate else before)
            cdp.js("reuseField.blur()")
            time.sleep(0.35)
            check_equal("Reused field after blur", cdp.js("reuseEditor.getValue()"), after)
        cdp.js('reuseEditor.setValue("End")')
        wait_until("detached and cleaned fields", lambda: cdp.js(
            "editedFields.every(m => !m.isConnected && !m.parentElement)"))
    cdp.js("delete window.reused; delete window.reuseEditor")
    cdp.js('(() => { const p = app.plugins.plugins["mathlive-in-editor-mode"]; p.settings.immediateUpdate = true; return p.saveSettings(); })()')
    print("PASS: Inline and block DOM reuse, focus, shifted ranges, both sync modes and cleanup.")


def verify_rule_reset(cdp):
    """Remove custom rules from existing note fields without remounting them."""
    for index in (0, 1):
        cdp.js(r"""
            window.ruleEditor = app.workspace.getLeavesOfType("markdown")[0].view.editor;
            ruleEditor.focus();
            ruleEditor.setValue("Start\n$x$\n$$y$$\nEnd");
            ruleEditor.setCursor(0, 0);
        """)
        activate_preview(cdp, "ruleEditor", index, "ruleField")
        result = cdp.js(r"""
        (async () => {
            const p = app.plugins.plugins["mathlive-in-editor-mode"];
            const e = ruleEditor;
            const original = {...p.settings};
            const settle = () => new Promise(resolve => setTimeout(resolve, 350));
            const note = "Start\n$x$\n$$y$$\nEnd";
            const fields = [ruleField];
            const sizes = fields.map(m => m.keybindings.length);
            try {
                Object.assign(p.settings, {
                    macros: "{scrolltest:'q'}", inlineShortcuts: "{scrolltest:'y'}",
                    keybindings: "[{key:'ctrl+alt+a',command:'selectAll'}]"
                });
                await p.saveSettings();
                await settle();
                const hasRules = () => fields.every((m, i) => m.isConnected && m.macros.scrolltest &&
                    m.inlineShortcuts.scrolltest === "y" && m.keybindings.length === sizes[i] + 1);
                const applied = hasRules();
                // Reattaching a custom element retains its dataset, but MathLive
                // rebuilds the internal model and can lose non-attribute options.
                for (const field of fields) {
                    const wrapper = field.parentElement;
                    field.remove();
                    wrapper.appendChild(field);
                    field.focus();
                }
                await settle();
                const reconnected = hasRules();
                Object.assign(p.settings, {macros:"", inlineShortcuts:"", keybindings:""});
                await p.saveSettings();
                await settle();
                const restored = fields.every((m, i) => m.isConnected && !m.macros.scrolltest &&
                    !m.inlineShortcuts.scrolltest && m.keybindings.length === sizes[i]);
                return [fields.length, applied, reconnected, restored, e.getValue() === note];
            } finally {
                Object.assign(p.settings, original);
                await p.saveSettings();
            }
        })()
        """)
        check_equal("Custom rule reset", result, [1, True, True, True, True])
    print("PASS: Applied, reconnected and cleared custom rules on mounted inline and block fields.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--obsidian", type=Path, required=True, help="Linux Obsidian AppImage path")
    parser.add_argument("--asar", type=Path, help="Optional local Obsidian update archive (obsidian-VERSION.asar)")
    args = parser.parse_args()
    if not (PLUGIN_ROOT / "main.js").is_file():
        parser.error("Build the plugin with pnpm build first")
    if args.asar and (not args.asar.is_file() or not args.asar.match("obsidian-*.asar")):
        parser.error("--asar must be an existing obsidian-VERSION.asar update archive")
    with tempfile.TemporaryDirectory(prefix="mathlive-integration-") as directory:
        root = Path(directory).resolve()
        vault, profile = create_vault(root, args.asar)
        with launch_obsidian(args.obsidian.resolve(), root, profile) as process:
            with connect(profile, process, vault) as cdp:
                print(f"Disposable Obsidian vault {vault}", flush=True)
                replay(cdp, vault)
                verify_display_settings(cdp)
                verify_document(cdp, vault, "After display changes")
                print("PASS: Both panes and the Markdown file match before and after reload.", flush=True)
                verify_escape(cdp)
                verify_vertical_navigation(cdp)
                verify_on_demand(cdp)
                verify_preview_macros(cdp)
                verify_macro_sync(cdp)
                verify_cached_previews(cdp)
                verify_numeric_previews(cdp)
                verify_block_padding(cdp)
                verify_field_reuse(cdp)
                verify_rule_reset(cdp)
                verify_settings_preview(cdp)


if __name__ == "__main__":
    main()
