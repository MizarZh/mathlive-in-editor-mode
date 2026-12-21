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
    wait_until("MathLive field", lambda: cdp.js(
        '!!benchEditor.cm.contentDOM.querySelector("math-field")'))
    cdp.connection.settimeout(90)
    cdp.js(r"""
        (() => {
            const editor = benchEditor;
            const scroller = editor.cm.scrollDOM;
            const text = "start\n" + "plain text $x$\n\n$$y$$\n\n".repeat(1000) + "end";
            editor.setValue(text);
            editor.setCursor(0, 0);
            // Track only new fields, without rooting elements in the test itself.
            const refs = [];
            const original = document.createElement;
            document.createElement = function(name, ...args) {
                const el = original.call(this, name, ...args);
                if (name === "math-field") refs.push(new WeakRef(el));
                return el;
            };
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
            window.countFields = () => ({
                created: refs.length,
                mounted: editor.cm.contentDOM.querySelectorAll("math-field").length,
                detached: refs.map(ref => ref.deref()).filter(el => el && !el.isConnected).length
            });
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

    for index in range(21):
        top = cdp.js(f"scrollSegment({index})")
        counts = measure(index, top)
        if not counts["mounted"] or (index == 9 and top < 50000):
            raise AssertionError("Scroll or field fixture failed")
    if counts["created"] < 500 or top > 500:
        raise AssertionError("Expected a long round trip with newly mounted fields")
    cdp.js("benchEditor.setValue('end')")
    time.sleep(3)
    idle = measure("idle", 0)
    if counts["detached"] or idle["detached"] or idle["mounted"]:
        raise AssertionError("MathLive fields retained after scrolling or note replacement")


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
