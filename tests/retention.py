"""Scroll across a disposable note and check detached MathLive elements after GC."""
import argparse
import hashlib
import json
from pathlib import Path
import tempfile
import time

from integration import PLUGIN_ROOT, connect, create_vault, enable_plugin, launch_obsidian, wait_until


def benchmark(cdp):
    enable_plugin(cdp)
    cdp.call("Page.bringToFront")
    cdp.js("""
        const leaves = app.workspace.getLeavesOfType("markdown");
        leaves[1].detach();
        window.benchEditor = leaves[0].view.editor;
        benchEditor.focus();
    """)
    wait_until("MathLive preview", lambda: cdp.js(
        '!!benchEditor.cm.contentDOM.querySelector(".obsidian-mathlive-codemirror-wrapper > .stat")'))
    cdp.connection.settimeout(90)
    cdp.js(r"""
        (() => {
            const editor = benchEditor;
            const scroller = editor.cm.scrollDOM;
            const text = "start\n" + "plain text $x$\n\n$$y$$\n\n".repeat(1000) + "end";
            // Observe insertions, including cloned previews, without retaining removed nodes.
            const root = editor.cm.contentDOM;
            const selectors = {preview: ".stat", stub: "[data-pending-math]", field: "math-field"};
            const refs = {preview: [], stub: [], field: []};
            const seen = new WeakSet();
            function track(el) {
                if (seen.has(el)) return;
                for (const [kind, selector] of Object.entries(selectors)) {
                    if (!el.matches(selector)) continue;
                    seen.add(el);
                    refs[kind].push(new WeakRef(el));
                    break;
                }
            }
            const selector = Object.values(selectors).join(",");
            const observer = new MutationObserver(records => {
                for (const record of records) {
                    for (const el of record.addedNodes) {
                        if (el.nodeType !== Node.ELEMENT_NODE) continue;
                        track(el);
                        el.querySelectorAll(selector).forEach(track);
                    }
                }
            });
            observer.observe(root, {childList: true, subtree: true});
            editor.setValue(text);
            editor.setCursor(0, 0);
            window.scrollSegment = async index => {
                const start = scroller.scrollTop;
                const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
                await frame();
                await frame();
                for (let i = 1; i <= 32; i++) {
                    scroller.scrollTop = start + (index < 10 ? 1 : -1) * 180 * i;
                    await frame();
                }
                await new Promise(resolve => setTimeout(resolve, 500));
                if (editor.getValue() !== text) throw Error("Scrolling changed the note");
                return scroller.scrollTop;
            };
            window.earlierFieldRetained = () => refs.field.slice(0, -1).some(ref => !!ref.deref());
            window.countFields = () => Object.fromEntries(
                Object.entries(selectors).map(([kind, selector]) => [kind, {
                    created: refs[kind].length,
                    mounted: root.querySelectorAll(selector).length,
                    detached: refs[kind].filter(ref => {
                        const el = ref.deref();
                        return el && !el.isConnected;
                    }).length
                }])
            );
        })()
    """)
    time.sleep(2)

    def measure(index, top):
        for _ in range(2):
            cdp.call("HeapProfiler.collectGarbage")
            time.sleep(0.15)
        counts = cdp.js("countFields()")
        print(json.dumps(dict(index=index, top=top, **counts)), flush=True)
        return counts

    # Count settled previews separately from transient scroll placeholders.
    for index in range(42):
        top = cdp.js(f"scrollSegment({index % 21})")
        counts = measure(index, top)
        if not counts["preview"]["mounted"] or (index % 21 == 9 and top < 50000):
            raise AssertionError("Scroll or preview fixture failed")
        if counts["field"]["mounted"]:
            raise AssertionError("Unexpected idle MathLive editor")
        if index % 21 == 20 and counts["preview"]["created"] >= 500:
            break
    if counts["preview"]["created"] < 500 or top > 500:
        raise AssertionError("Expected a long round trip with newly mounted previews")
    if any(item["detached"] for item in counts.values()):
        raise AssertionError("Detached MathLive elements retained after scrolling")
    verify_scroll_click(cdp)
    after_focus = measure("after focus", cdp.js("benchEditor.cm.scrollDOM.scrollTop"))
    if not after_focus["field"]["created"] or not after_focus["stub"]["created"]:
        raise AssertionError("Click fixture did not track fields and placeholders")
    if (cdp.js("earlierFieldRetained()") or after_focus["preview"]["detached"] or
            after_focus["stub"]["detached"]):
        raise AssertionError("Earlier clicks retained detached MathLive elements")
    # MathLive waits for the next click to release its last focus-restoration
    # listener. Finish the interaction by clicking back into the editor.
    point = cdp.js("""(() => {
        const box = benchEditor.cm.scrollDOM.getBoundingClientRect();
        return [box.left + 8, box.top + 12];
    })()""")
    cdp.click(*point)
    cdp.js("benchEditor.setValue('end')")
    time.sleep(3)
    idle = measure("idle", 0)
    if any(item["detached"] or item["mounted"] for item in idle.values()):
        raise AssertionError("MathLive elements retained after note replacement")


def verify_scroll_click(cdp):
    """Click a visible placeholder immediately, before the idle timer fires."""
    cdp.js("app.setting.close(); benchEditor.focus();")
    cdp.call("Page.bringToFront")
    for kind in ("inline", "block") * 2:
        point = cdp.js("""
            (async kind => {
                const editor = benchEditor;
                const scroller = editor.cm.scrollDOM;
                for (let i = 0; i < 20; i++) {
                    scroller.scrollTop += 120;
                    await new Promise(resolve => requestAnimationFrame(resolve));
                }
                const box = scroller.getBoundingClientRect();
                const stub = [...editor.cm.contentDOM.querySelectorAll('[data-pending-math="' + kind + '"]')]
                    .find(el => {
                        const r = el.getBoundingClientRect();
                        return r.top > box.top && r.bottom < box.bottom;
                    });
                if (!stub) throw Error("No visible scroll placeholder");
                const dots = stub.querySelector(".ml-scroll-dots");
                if (!dots || dots.children.length !== 3 || dots.getAnimations({subtree:true}).length ||
                    getComputedStyle(dots).visibility !== "visible" ||
                    [...dots.children].some(dot => !dot.getBoundingClientRect().width ||
                        Number(getComputedStyle(dot).opacity) === 0))
                    throw Error("Expected three immediately visible static dots");
                const r = stub.getBoundingClientRect();
                window.scrollClick = {wrapper:stub.parentElement, text:editor.getValue(), hit:false};
                document.addEventListener("pointerdown", ev => {
                    scrollClick.hit = ev.target === scrollClick.wrapper;
                }, {once:true, capture:true});
                return [r.left + Math.min(18, r.width / 2), r.top + r.height / 2];
            })(""" + json.dumps(kind) + ")")
        cdp.click(*point)
        cdp.key("q", "KeyQ", 81, text="q")
        time.sleep(0.6)
        result = cdp.js("""
            (() => {
                const {wrapper, text, hit} = scrollClick;
                const field = wrapper.querySelector("math-field");
                if (!hit || !field || document.activeElement !== field) return false;
                const start = Number(field.dataset.from);
                const source = benchEditor.getValue();
                const valid = field.value.includes("q") &&
                    source === text.slice(0, start) + field.value + text.slice(start + 1);
                benchEditor.focus();
                delete window.scrollClick;
                return valid;
            })()
        """)
        if not result:
            raise AssertionError(f"Lost first click, focus or source range for {kind}")
    print(json.dumps({"clicks": 4, "staticDots": True}), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--obsidian", required=True, type=Path)
    parser.add_argument("--asar", type=Path)
    args = parser.parse_args()
    print(json.dumps({"bundle": hashlib.sha256((PLUGIN_ROOT / "main.js").read_bytes()).hexdigest()}),
          flush=True)
    with tempfile.TemporaryDirectory(prefix="mathlive-bench-") as directory:
        root = Path(directory).resolve()
        vault, profile = create_vault(root, args.asar)
        with launch_obsidian(args.obsidian.resolve(), root, profile) as process:
            with connect(profile, process, vault) as cdp:
                benchmark(cdp)


if __name__ == "__main__":
    main()
