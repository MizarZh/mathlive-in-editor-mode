"""Run from the plugin repository root with a locally instrumented disposable copy."""
import hashlib
import json
import shutil
import sys
import tempfile
import time
from pathlib import Path
sys.path.insert(0, "tests")
from preview_benchmark import SETUP, summarize, pressure
from preview_notes import note
from integration import connect, create_vault, enable_plugin, launch_obsidian, write_json

BUILD = Path(__file__).parent
KINDS = ["mixed", "dense", "varied", "block", "study", "matrix", "repeat"]
METRICS = ["TaskDuration", "ScriptDuration", "RecalcStyleDuration", "LayoutDuration"]


def metric(cdp):
    return {p["name"]:p["value"] for p in cdp.call("Performance.getMetrics")["metrics"]}


with tempfile.TemporaryDirectory(prefix="ml-paired-") as tmp:
    root = Path(tmp)
    vault, profile = create_vault(root, Path.home()/".config/obsidian/obsidian-1.16.2.asar")
    folder = vault/".obsidian/plugins/mathlive-in-editor-mode"
    shutil.copyfile(BUILD/"main.js", folder/"main.js")
    digest = hashlib.sha256((folder/"main.js").read_bytes()).hexdigest()
    config = folder/"data.json"
    write_json(config, json.loads(config.read_text()) | dict(
        blockOnDemand=False, inlineOnDemand=False, inlineMenuIcon=True,
        inlineKeyboardIcon=True, blockAlignment="center"))
    order = []
    for rep in range(8):
        for i, kind in enumerate(KINDS):
            text = note(kind, rep)
            for mode in ([0, 1] if (rep+i)%2==0 else [1, 0]):
                name = f"{kind}-{rep}-{mode}.md"
                (vault/name).write_text(text, encoding="utf8")
                order.append((kind,rep,mode,name,text))
    with launch_obsidian(Path.home()/"Applications/obsidian.appimage", root, profile) as proc, connect(profile, proc, vault) as c:
        enable_plugin(c)
        c.connection.settimeout(90)
        c.call("Page.bringToFront")
        c.call("Emulation.setFocusEmulationEnabled", enabled=True)
        c.call("Performance.enable")
        c.js(SETUP)
        time.sleep(1)
        remaining = 300
        for kind, rep, mode, name, text in order:
            for stage in ("open","return"):
                c.js("leaf.openFile(app.vault.getAbstractFileByPath('test.md')).then(()=>true)")
                time.sleep(.32)
                if stage == "open":
                    c.js(f"window.candidate=!!{mode}; reset_before();reset_after();void 0")
                pre = pressure()
                while remaining and max(pre["cpu"] or 0, pre["memory"] or 0) > 10:
                    remaining -= 1
                    time.sleep(1)
                    pre = pressure()
                before = metric(c)
                result = c.js(f"measureOpen({json.dumps(name)},{json.dumps(text)})")
                after = metric(c)
                metrics = {m:round((after[m]-before[m])*1000,3) for m in METRICS}
                print(json.dumps(dict(run=mode, version=digest, kind=kind, rep=rep,
                                      stage=stage, pressure=pre, metrics=metrics, **summarize(result))), flush=True)
                time.sleep(.12)
