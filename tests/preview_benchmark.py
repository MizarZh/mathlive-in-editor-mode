"""Compare real note opens and revisits in isolated Obsidian profiles, in ABBA order."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import tempfile
import time

from compare import pressure
from integration import PLUGIN_ROOT, connect, create_vault, enable_plugin, launch_obsidian, write_json
from preview_notes import note


SETUP = r"""
window.leaf = app.workspace.getLeavesOfType("markdown")[0];
app.workspace.getLeavesOfType("markdown")[1].detach();
window.frame = () => new Promise(resolve => requestAnimationFrame(resolve));
window.measureOpen = async (name, text) => {
    const file = app.vault.getAbstractFileByPath(name);
    const samples = [];
    await frame();
    const start = performance.now();
    const opened = leaf.openFile(file, {active:true});
    for (let i=0; i<90; i++) {
        await frame();
        const ed = leaf.view.editor;
        // The file handle can change while the previous note is still visible.
        if (leaf.view.file !== file || ed.getValue() !== text) {
            samples.push([performance.now()-start, 0, 0, []]);
            continue;
        }
        const root = ed.cm.contentDOM;
        const fields = root.querySelectorAll(".obsidian-mathlive-codemirror-wrapper > .stat");
        const pending = root.querySelectorAll("[data-pending-math]").length;
        const viewport = ed.cm.scrollDOM.getBoundingClientRect();
        const visible = [];
        for (const field of fields) {
            const r = field.getBoundingClientRect();
            if (r.bottom>viewport.top && r.top<viewport.bottom)
                visible.push([+field.dataset.from,+field.dataset.to,r.x,r.y,r.width,r.height]);
        }
        const now = performance.now()-start;
        samples.push([now,fields.length,pending,visible]);
        if (now>350 && samples.length>=10 && visible.length &&
            samples.slice(-6).every(x=>x[1]===fields.length && !x[2] && x[3].length)) break;
    }
    await opened;
    const ed = leaf.view.editor;
    if (ed.getValue()!==text || leaf.view.file!==file) throw Error("Note changed");
    const root = ed.cm.contentDOM;
    const markup = [...root.querySelectorAll(".obsidian-mathlive-codemirror-wrapper > .stat")].map(el=>{
        const from=+el.dataset.from, to=+el.dataset.to;
        if (text[from-1]!=="$" || text[to]!=="$" || to<=from) throw Error("Incorrect range");
        return [from,to,el.querySelector(".expr").innerHTML];
    });
    return {samples,markup,scrollTop:ed.cm.scrollDOM.scrollTop};
};void 0
"""


def summarize(result):
    samples = result["samples"]
    times = [0] + [row[0] for row in samples]
    measured = [row for row in samples if row[3]]
    if not measured or samples[-1][2] or not samples[-1][3] or result["scrollTop"] > 1:
        raise AssertionError("No settled preview at the top of the note")
    final = {tuple(row[:2]): row[2:] for row in samples[-1][3]}
    visible = [row for row in result["markup"] if tuple(row[:2]) in final]
    if len(visible) != len(final):
        raise AssertionError("Duplicate or missing preview")
    # Count only movement of the same equation, not viewport overscan changes.
    shifts = [0, 0]
    for _, _, _, positions in measured:
        for start, end, *rect in positions:
            target = final.get((start, end))
            if target:
                for axis in (0, 1):
                    shifts[axis] = max(shifts[axis], abs(rect[axis]-target[axis]))
    ready = next(row[0] for row in measured if not row[2] and
                 row[1] == samples[-1][1] and [tuple(v[:2]) for v in row[3]] == list(final))
    # Distinguish a complete set of previews from the point after which the
    # measured viewport stops moving. MathJax may still be changing line heights.
    settled = samples[-1][0]
    for t, count, pending, boxes in reversed(samples):
        if pending or count != samples[-1][1] or boxes != samples[-1][3]:
            break
        settled = t
    return dict(first=measured[0][0], ready=ready, settled=settled,
                peak=max(b-a for a,b in zip(times,times[1:])),
                mounted=samples[-1][1], pending=max(row[2] for row in samples),
                dx=shifts[0], dy=shifts[1], boxes=samples[-1][3],
                html=hashlib.sha256(json.dumps(visible).encode()).hexdigest())


def run(args, index, build):
    with tempfile.TemporaryDirectory(prefix="ml-preview-") as tmp:
        root = Path(tmp)
        vault, profile = create_vault(root, args.asar)
        plugin = vault/".obsidian/plugins/mathlive-in-editor-mode"
        for name in ("main.js", "styles.css", "manifest.json"):
            shutil.copyfile(build/name, plugin/name)
        digest = hashlib.sha256((plugin/"main.js").read_bytes()).hexdigest()
        config = plugin/"data.json"
        write_json(config, json.loads(config.read_text()) | dict(
            blockOnDemand=False, inlineOnDemand=False, inlineMenuIcon=True,
            inlineKeyboardIcon=True, blockAlignment="center"))
        fixtures = []
        for rep in range(args.rounds):
            kinds = ["mixed", "dense", "varied", "block", "study", "matrix", "repeat"]
            if rep % 2:
                kinds.reverse()
            for kind in kinds:
                name = f"{kind}-{rep}.md"
                text = note(kind, rep)
                (vault/name).write_text(text, encoding="utf8")
                fixtures.append((name, text, kind, rep))
        with launch_obsidian(args.obsidian.resolve(), root, profile) as proc, connect(profile, proc, vault) as c:
            enable_plugin(c)
            c.connection.settimeout(90)
            c.call("Page.bringToFront")
            c.call("Emulation.setFocusEmulationEnabled", enabled=True)
            c.js(SETUP)
            time.sleep(1)
            remaining = args.wait_budget
            for name, text, kind, rep in fixtures:
                for stage in ("open", "return"):
                    if stage == "return":
                        c.js("leaf.openFile(app.vault.getAbstractFileByPath('test.md')).then(()=>true)")
                        time.sleep(.32)
                    pre = pressure()
                    # Only delay the measurement, never discard a slow result.
                    while remaining > 0 and max(pre["cpu"] or 0, pre["memory"] or 0) > 10:
                        time.sleep(1)
                        remaining -= 1
                        pre = pressure()
                    result = c.js(f"measureOpen({json.dumps(name)},{json.dumps(text)})")
                    print(json.dumps(dict(run=index, version=digest, kind=kind, rep=rep,
                                          stage=stage, pressure=pre, **summarize(result))), flush=True)
                    time.sleep(.15)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, required=True)
    parser.add_argument("--obsidian", type=Path, required=True)
    parser.add_argument("--asar", type=Path)
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--wait-budget", type=int, default=0,
                        help="Seconds per profile to wait for CPU and memory PSI below 10%%.")
    args = parser.parse_args()
    for i, build in enumerate((args.baseline, PLUGIN_ROOT, PLUGIN_ROOT, args.baseline)):
        run(args, i, build)
