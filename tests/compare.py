"""Compare a trusted local release with the current build on Linux, in ABBA order."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import tempfile
import time

from integration import PLUGIN_ROOT, connect, create_vault, enable_plugin, launch_obsidian, write_json


def pressure():
    def stalled(resource):
        path = Path("/proc/pressure") / resource
        return float(path.read_text().split()[1].split("=")[1]) if path.exists() else None
    return dict(load=os.getloadavg()[0], cpu=stalled("cpu"), memory=stalled("memory"))


def sample(cdp, size, offset):
    start = pressure()
    cdp.js('e.focus(); e.setValue("start"); e.setCursor(0,0); s.scrollTop=0')
    time.sleep(.25)
    elapsed = cdp.js(r"""(async (size,offset) => {
        const text = "start\n" + Array.from({length:size/2}, (_,i) =>
            "Line "+i+" $x_{"+(offset+i)+"}+y$ text\n\n$$\\frac{a+"+(offset+i)+"}{b}+z^2$$\n\n"
        ).join("")+"end";
        const t=performance.now();
        e.setValue(text);
        e.setCursor(0,0);
        await frame();
        await frame();
        return performance.now()-t;
    })(""" + f"{size},{offset})")
    time.sleep(.7)
    cdp.call("HeapProfiler.collectGarbage")
    heap = cdp.call("Runtime.getHeapUsage")["usedSize"] / 1048576
    result = cdp.js("""(async () => {
        const counts=[".math","math-field",".stat"].map(q=>e.cm.contentDOM.querySelectorAll(q).length);
        const orig=e.getValue(), frames=[], edit=[], dist=[], cpu=[];
        for(let i=0;i<10;i++){
            await frame();
            const t=performance.now();
            e.replaceRange("a",{line:0,ch:0});
            cpu.push(performance.now()-t);
            await frame();
            edit.push(performance.now()-t);
        }
        await pause(200);
        for(const dir of [1,-1]){
            let t=await frame();
            for(let i=0;i<32;i++){
                s.scrollTop+=dir*130;
                const u=await frame();
                frames.push(u-t);
                t=u;
            }
            dist.push(s.scrollTop);
            await pause(450);
        }
        const pending=e.cm.contentDOM.querySelectorAll("[data-pending-math]").length;
        return {counts,frames,edit,cpu,dist,pending,ok:e.getValue()==="a".repeat(10)+orig};
    })()""")
    if not result["ok"] or result["dist"][0] < 3500 or sum(result["counts"][1:]) == 0:
        raise AssertionError(f"Invalid document or viewport: {result}")
    return dict(size=size, open=elapsed, heap=heap, pressure=start, end=pressure(), **result)


def run(args, index, build):
    with tempfile.TemporaryDirectory(prefix="mathlive-compare-") as directory:
        root = Path(directory)
        vault, profile = create_vault(root, args.asar)
        plugin = vault / ".obsidian/plugins/mathlive-in-editor-mode"
        for name in ("main.js", "styles.css", "manifest.json"):
            shutil.copyfile(build/name, plugin/name)
        digest = hashlib.sha256((plugin/"main.js").read_bytes()).hexdigest()
        settings = plugin / "data.json"
        write_json(settings, json.loads(settings.read_text()) | dict(
            inlineOnDemand=False, blockOnDemand=False, inlineMenuIcon=True,
            inlineKeyboardIcon=True, blockAlignment="center"))
        t = time.monotonic()
        with launch_obsidian(args.obsidian.resolve(), root, profile) as process:
            with connect(profile, process, vault) as cdp:
                enable_plugin(cdp)
                boot = round((time.monotonic()-t)*1000)
                cdp.connection.settimeout(90)
                cdp.call("Page.bringToFront")
                cdp.call("Emulation.setFocusEmulationEnabled", enabled=True)
                cdp.js("""
                    const leaves=app.workspace.getLeavesOfType("markdown");
                    window.e=leaves[0].view.editor;
                    leaves[1].detach();
                    e.focus();
                    window.s=e.cm.scrollDOM;
                    window.frame=()=>new Promise(r=>requestAnimationFrame(r));
                    window.pause=t=>new Promise(r=>setTimeout(r,t));
                    void 0
                """)
                time.sleep(.5)
                for rep,size in enumerate((100,500,1000,1000,500,100)):
                    result = sample(cdp, size, 1000*(1+min(rep,5-rep)))
                    mode = "static" if build == PLUGIN_ROOT else "always"
                    print(json.dumps(dict(mode=mode,n=index,rep=rep,boot=boot,sha256=digest,**result)),flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline",type=Path,required=True)
    parser.add_argument("--obsidian",type=Path,required=True)
    parser.add_argument("--asar",type=Path)
    args = parser.parse_args()
    for index,build in enumerate((args.baseline,PLUGIN_ROOT,PLUGIN_ROOT,args.baseline)):
        run(args, index, build)
