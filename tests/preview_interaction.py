"""Click freshly opened previews, then jump between distant blocks in a disposable vault."""
import argparse
import json
from pathlib import Path
import tempfile
import time

from integration import connect, create_vault, enable_plugin, launch_obsidian, write_json
from preview_notes import note


PICK = r"""
async (name, index) => {
    const file = app.vault.getAbstractFileByPath(name);
    await leaf.openFile(file, {active:true});
    for (let i = 0; i < 20; i++) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        const ed = leaf.view.editor;
        const field = ed.cm.contentDOM.querySelectorAll(".obsidian-mathlive-codemirror-wrapper > .stat")[index];
        const r = field?.querySelector(".expr")?.getBoundingClientRect();
        if (!r?.width || !r.height) continue;
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        if (!field.contains(document.elementFromPoint(x, y))) continue;
        const target = window.picked = {
            from:+field.dataset.from, to:+field.dataset.to, text:ed.getValue(), hit:false
        };
        document.addEventListener("pointerdown", event => {
            target.hit = field.contains(event.target);
        }, {once:true, capture:true});
        return {x, y, frame:i + 1};
    }
    throw Error("Missing preview in " + name);
}
"""

READ = r"""
(() => {
    const {from,to,text,hit} = picked;
    const ed = leaf.view.editor;
    const m = ed.cm.contentDOM.querySelector("math-field");
    const before = text.slice(from,to);
    const focus = !!m && document.activeElement === m;
    const correct = !!m && +m.dataset.from === from &&
        m.value.split("q").length === before.split("q").length + 1 &&
        ed.getValue() === text.slice(0,from) + m.value + text.slice(to);
    ed.focus();
    delete window.picked;
    return {hit, focus, correct};
})()
"""


def exercise(cdp):
    enable_plugin(cdp)
    cdp.connection.settimeout(60)
    cdp.call("Page.bringToFront")
    cdp.call("Emulation.setFocusEmulationEnabled", enabled=True)
    cdp.js("""
        window.leaf = app.workspace.getLeavesOfType("markdown")[0];
        app.workspace.getLeavesOfType("markdown")[1].detach();
        void 0
    """)
    failures = []
    for theme in ("light", "dark"):
        cdp.call("Emulation.setEmulatedMedia", features=[dict(name="prefers-color-scheme", value=theme)])
        cdp.js(f"""
            document.body.classList.remove("theme-light","theme-dark");
            document.body.classList.add("theme-{theme}");
            document.body.style.colorScheme = "{theme}";
        """)
        time.sleep(.5)
        for kind, index in PICKS.items():
            name = f"{theme}-{kind}.md"
            point = cdp.js(f"({PICK})({json.dumps(name)},{index})")
            cdp.click(point["x"], point["y"])
            cdp.key("q", "KeyQ", 81, text="q")
            time.sleep(.45)
            result = cdp.js(READ)
            print(json.dumps(dict(name=name, frame=point["frame"], **result)), flush=True)
            if not all(result.values()):
                failures.append(name)
            time.sleep(.2)

    cdp.js("""
        leaf.openFile(app.vault.getAbstractFileByPath("long.md"), {active:true}).then(() => true)
    """)
    time.sleep(.8)
    # All source indices are distinct. Only a usable measurement of the adjacent
    # MathJax preview can reserve space for an unseen member of a formula family.
    route = cdp.js("""
        (async () => {
            const e = leaf.view.editor, root = e.cm.contentDOM, s = e.cm.scrollDOM;
            const before = e.getValue();
            const counts = {inline:0, block:0};
            const seen = new WeakSet();
            for (let i=0; i<32; i++) {
                s.scrollTop += 180;
                await new Promise(resolve => requestAnimationFrame(resolve));
                for (const stub of root.querySelectorAll("[data-pending-math]")) {
                    if (seen.has(stub)) continue;
                    seen.add(stub);
                    counts[stub.dataset.pendingMath]++;
                }
            }
            for (let i=0; i<40 && root.querySelector("[data-pending-math]"); i++)
                await new Promise(resolve => setTimeout(resolve, 100));
            return {...counts, y:s.scrollTop, changed:e.getValue()!==before,
                pending:root.querySelectorAll("[data-pending-math]").length};
        })()
    """)
    print(json.dumps(route), flush=True)
    if (route["pending"] or route["changed"] or route["y"] < 4000 or
            not route["inline"] or not route["block"]):
        failures.append("scroll with previously unseen indices")
    for i in (400, 100, 498, 1):
        result = cdp.js(r"""
            (async i => {
                const ed = leaf.view.editor, cm = ed.cm, initial = ed.getValue();
                const pos = initial.indexOf("Line " + i + " ");
                if (pos < 0) throw Error("Missing row");
                const cursor = ed.offsetToPos(pos);
                ed.setCursor(cursor);
                ed.scrollIntoView({from:cursor,to:cursor}, true);
                await new Promise(r => setTimeout(r, 1000));
                const viewport = cm.scrollDOM.getBoundingClientRect();
                const box = cm.coordsAtPos(pos);
                const expected = initial.indexOf("\\frac",pos);
                const block = cm.contentDOM.querySelector('.stat[data-from="'+expected+'"]');
                const visible = !!box && box.top >= viewport.top && box.bottom <= viewport.bottom;
                const offset = box && (box.top+box.bottom-viewport.top-viewport.bottom)/2;
                return {i, visible, offset, block:!!block, unchanged:ed.getValue()===initial,
                    cursor:ed.posToOffset(ed.getCursor())===pos,
                    pending:cm.contentDOM.querySelectorAll("[data-pending-math]").length};
            })(""" + str(i) + ")")
        print(json.dumps(result), flush=True)
        # Row 1 cannot be centered because it is too close to the start.
        if (not all(result[k] for k in ("visible", "block", "unchanged", "cursor"))
                or result["pending"] or (i != 1 and abs(result["offset"]) > 6)):
            failures.append(f"jump to {i}")
    if failures:
        raise AssertionError(f"Check clicks and scroll positions: {failures}")


PICKS = {"dense": 4, "mixed": 1, "varied": 1, "block": 1, "matrix": 1, "study": 0, "repeat": 3}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--obsidian", type=Path, required=True)
    parser.add_argument("--asar", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="ml-click-") as tmp:
        root = Path(tmp)
        vault, profile = create_vault(root, args.asar)
        config = vault / ".obsidian/plugins/mathlive-in-editor-mode/data.json"
        write_json(config, json.loads(config.read_text()) | dict(
            inlineOnDemand=False, blockOnDemand=False, inlineMenuIcon=True,
            inlineKeyboardIcon=True, blockAlignment="center"))
        for rep, theme in enumerate(("light", "dark")):
            for kind in PICKS:
                (vault / f"{theme}-{kind}.md").write_text(note(kind, rep), encoding="utf8")
        (vault / "long.md").write_text(note("mixed", 0, 500), encoding="utf8")
        with launch_obsidian(args.obsidian.resolve(), root, profile) as proc, connect(profile, proc, vault) as cdp:
            exercise(cdp)
