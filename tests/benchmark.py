"""Measure synchronous CodeMirror edits in a disposable Obsidian window."""
import argparse
import hashlib
import json
from pathlib import Path
import tempfile
import time

from integration import (PLUGIN_ROOT, enable_plugin, connect, create_vault, launch_obsidian,
                         wait_until)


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
    for size in (20, 100, 500, 2000):
        for location in ("start", "middle", "end"):
            cdp.js(f"""
                window.benchSize = {size};
                window.benchLocation = "{location}";
            """)
            cdp.js(r"""
                (() => {
                    const e = benchEditor;
                    const group = "plain text $x$\n\n$$y$$\n\n";
                    const part = group.repeat(benchSize / 4);
                    window.benchDoc = "start\n" + part + part + "end";
                    const pos = {start: 2, middle: 6 + part.length + 2,
                        end: benchDoc.length - 1}[benchLocation];
                    window.benchPos = pos;
                    e.setValue(benchDoc);
                    e.setCursor(e.offsetToPos(pos));
                    e.scrollIntoView({from: e.getCursor(), to: e.getCursor()}, true);
                })()
            """)
            time.sleep(1)
            samples = []
            for i in range(36):
                elapsed = cdp.js("""
                    (() => {
                        const cm = benchEditor.cm, pos = benchPos;
                        const add = cm.state.doc.length === benchDoc.length;
                        const changes = add ? {from: pos, insert: "a"} : {from: pos, to: pos + 1};
                        const start = performance.now();
                        cm.dispatch({changes});
                        return performance.now() - start;
                    })()
                """)
                if i >= 6:
                    samples.append(elapsed)
                time.sleep(0.012)
            if not cdp.js("""(() => {
                const root = benchEditor.cm.contentDOM;
                const previews = root.querySelectorAll(".obsidian-mathlive-codemirror-wrapper > .stat");
                const fields = root.querySelectorAll("math-field");
                return benchEditor.getValue() === benchDoc && previews.length > 0 &&
                    [...previews, ...fields].every(m => {
                        const from = Number(m.dataset.from), to = Number(m.dataset.to);
                        const latex = benchDoc.slice(from, to);
                        return m.isConnected && to === from + 1 &&
                            (latex === "x" || latex === "y") &&
                            (m.matches("math-field") ? m.value === latex : m.childElementCount > 0);
                    });
            })()"""):
                raise AssertionError(f"Source or rendered formula mismatch at {size} / {location}")
            ordered = sorted(samples)
            print(json.dumps(dict(formulas=size, position=location,
                                  median_ms=round((ordered[14] + ordered[15]) / 2, 3),
                                  p95_ms=round(ordered[28], 3),
                                  samples_ms=[round(x, 3) for x in samples])), flush=True)


def benchmark_demand(cdp):
    """Measure real selection moves and typing at the end of a large note."""
    cdp.js("""
        (async () => {
            const p = app.plugins.plugins["mathlive-in-editor-mode"];
            Object.assign(p.settings, {blockOnDemand:true, inlineOnDemand:true, inlinePanel:"below"});
            await p.saveSettings();
        })()
    """)
    for size in (100, 500, 2000):
        cdp.js(r"""
            (() => {
                const e = benchEditor;
                window.benchDoc = "start\n" + "plain text $x$\n\n$$y$$\n\n".repeat(""" + str(size // 2) + r""") + "end";
                e.setValue(benchDoc);
                e.setCursor(e.lastLine(), 2);
                e.scrollIntoView({from:e.getCursor(), to:e.getCursor()}, true);
            })()
        """)
        time.sleep(1)
        for action in ("cursor", "typing"):
            samples = cdp.js("""
                (async () => {
                    const cm = benchEditor.cm, pos = benchDoc.length - 1;
                    const samples = [];
                    for (let i = 0; i < 46; i++) {
                        const add = i % 2 === 0;
                        const spec = {selection: {anchor: pos + Number(add)}};
                        if (""" + json.dumps(action) + """ === "typing") {
                            spec.changes = add ? {from:pos,insert:"a"} : {from:pos,to:pos+1};
                        }
                        const start = performance.now();
                        cm.dispatch(spec);
                        if (i >= 6) samples.push(performance.now() - start);
                        await new Promise(resolve => setTimeout(resolve, 12));
                    }
                    if (benchEditor.getValue() !== benchDoc ||
                        cm.contentDOM.querySelector("math-field") ||
                        !cm.contentDOM.querySelector(".math")) throw Error("Unexpected editor state");
                    return samples;
                })()
            """)
            ordered = sorted(samples)
            print(json.dumps(dict(formulas=size, position="end", mode="on-demand", action=action,
                                  median_ms=round((ordered[19] + ordered[20]) / 2, 3),
                                  p95_ms=round(ordered[37], 3),
                                  samples_ms=[round(x, 3) for x in samples])), flush=True)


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
                benchmark_demand(cdp)


if __name__ == "__main__":
    main()
