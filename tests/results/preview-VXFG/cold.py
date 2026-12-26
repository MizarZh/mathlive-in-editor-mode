"""Identify the source of movement on the third study fixture. Run from the repository root."""
import json
from pathlib import Path
import sys
import tempfile
import shutil
import time

sys.path.insert(0, "tests")
from integration import PLUGIN_ROOT, connect, create_vault, enable_plugin, launch_obsidian, write_json
from preview_notes import note, FORMULAS

SAMPLE = """
(async name => {
    const file = app.vault.getAbstractFileByPath(name);
    const targetText=await app.vault.read(file);
    const start=performance.now(), frames=[];
    const opened=leaf.openFile(file,{active:true});
    for(let i=0;i<50;i++) {
        await new Promise(resolve=>requestAnimationFrame(resolve));
        const e=leaf.view.editor, cm=e.cm, root=cm.contentDOM;
        if (leaf.view.file!==file || e.getValue()!==targetText) continue;
        const top=cm.scrollDOM.getBoundingClientRect().top;
        const first=root.querySelector(".math-block");
        const line=[...root.children].find(el=>el.textContent.startsWith("第 2 个"));
        const box=el=>{
            if(!el) return null;
            const r=el.getBoundingClientRect();
            return [r.top-top,r.height];
        };
        const stat=root.querySelectorAll(".obsidian-mathlive-codemirror-wrapper > .stat");
        const native=root.querySelectorAll(".math-block");
        const state={native:box(first),typeset:box(first?.querySelector("mjx-container")),
                     second:box(line),preview:box(stat[1]), mounted:stat.length,blocks:native.length,
                     heights:[...native].slice(0,3).map(box),inline:box(stat[0]),fourth:box(stat[4])};
        const t=Math.round(performance.now()-start);
        if(!frames.length || JSON.stringify(frames.at(-1).state)!==JSON.stringify(state))
            frames.push({t,state});
        if (t>600 && i>=16) break;
    }
    await opened;
    const e=leaf.view.editor, text=e.getValue();
    const formulas=[...e.cm.contentDOM.querySelectorAll(".stat")].map(
        f=>text.slice(+f.dataset.from,+f.dataset.to));
    if(text!==await app.vault.read(file)) throw Error("note changed");
    return {frames,formulas};
})
"""

def run(edition, prior):
    with tempfile.TemporaryDirectory(prefix="ml-native-") as td:
        root=Path(td)
        vault,profile=create_vault(root,Path.home()/".config/obsidian/obsidian-1.16.2.asar")
        plugin=vault/".obsidian/plugins/mathlive-in-editor-mode"
        if edition=="native":
            write_json(vault/".obsidian/community-plugins.json",[])
            plugin.rename(root/"disabled")
        else:
            folder=Path(sys.argv[1]) if edition=="base" else PLUGIN_ROOT
            shutil.copyfile(folder/"main.js",plugin/"main.js")
            config=plugin/"data.json"
            write_json(config,json.loads(config.read_text()) | dict(
                blockOnDemand=False,inlineOnDemand=False,inlineMenuIcon=True,
                inlineKeyboardIcon=True,blockAlignment="center"))
        (vault/"study.md").write_text(note("study",2),encoding="utf8")
        (vault/"block.md").write_text(note("block",2),encoding="utf8")
        (vault/"target.md").write_text("start\n\n$$"+FORMULAS[20]+"$$\n\nend",encoding="utf8")
        with launch_obsidian(Path.home()/"Applications/obsidian.appimage",root,profile) as proc,connect(profile,proc,vault) as c:
            c.call("Page.bringToFront")
            c.call("Emulation.setFocusEmulationEnabled",enabled=True)
            if edition!="native":
                enable_plugin(c)
            else:
                assert c.js('!customElements.get("math-field") && !Object.keys(app.plugins.plugins).length')
            c.js("""window.leaf=app.workspace.getLeavesOfType("markdown")[0];
                    app.workspace.getLeavesOfType("markdown")[1].detach();void 0""")
            time.sleep(.6)
            previous=c.js(f'{SAMPLE}("{prior}.md")') if prior else None
            result=c.js(f'{SAMPLE}("study.md")')
            c.js('leaf.openFile(app.vault.getAbstractFileByPath("test.md")).then(()=>true)')
            time.sleep(.35)
            back=c.js(f'{SAMPLE}("study.md")')
            print(json.dumps(dict(edition=edition,prior=prior,previous=previous,first=result,back=back)),flush=True)

for edition, prior in [("native",None),("base",None),("final",None),
                       ("base","block"),("final","block"),("final","target")]:
    run(edition,prior)
