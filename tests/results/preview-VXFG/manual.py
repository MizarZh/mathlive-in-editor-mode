"""Try scrolling away during a jump into a not-yet-rendered part of a long note."""
from pathlib import Path
import json
import shutil
import sys
import tempfile
import time
sys.path.insert(0, "tests")
from integration import create_vault, enable_plugin, write_json, launch_obsidian, connect, PLUGIN_ROOT
from preview_notes import note

START = r"""
async (name,side)=>{
    await leaf.openFile(app.vault.getAbstractFileByPath(name),{active:true});
    await new Promise(r=>setTimeout(r,350));
    const e=leaf.view.editor,cm=e.cm,s=cm.scrollDOM;
    const initial=e.getValue(),p=initial.indexOf('Line 1290 '),cursor=e.offsetToPos(p);
    const from=initial.indexOf("x_{",p);
    const probe=()=> {
        const box=cm.coordsAtPos(p),v=s.getBoundingClientRect();
        return {t:Math.round(performance.now()-start),y:box?box.top-v.top:null,
            ready:!!cm.contentDOM.querySelector('.obsidian-mathlive-codemirror-wrapper [data-from="'+from+'"]'),
            h:v.height,top:s.scrollTop};
    };
    const start=performance.now();
    window.result={};
    window.done=()=>({...result,after:probe(),unchanged:initial===e.getValue()});
    s.addEventListener("wheel",event=>{
        result.wheel=probe();
        result.trusted=event.isTrusted;
        result.inContent=cm.contentDOM.contains(event.target);
    },{capture:true,once:true});
    e.setCursor(cursor);
    e.scrollIntoView({from:cursor,to:cursor},true);
    await new Promise(r=>requestAnimationFrame(r));
    const v=s.getBoundingClientRect();
    result.initial=probe();
    return {x:side?v.left+22:(v.left+v.right)/2,y:v.top+v.height/2};
}
"""
folder = Path(sys.argv[1]) if len(sys.argv)>1 else PLUGIN_ROOT
with tempfile.TemporaryDirectory(prefix="ml-interrupt-") as temp:
    root=Path(temp)
    vault,profile=create_vault(root, Path.home()/".config/obsidian/obsidian-1.16.2.asar")
    plugin=vault/".obsidian/plugins/mathlive-in-editor-mode"
    shutil.copyfile(folder/"main.js",plugin/"main.js")
    config=plugin/"data.json"
    write_json(config,json.loads(config.read_text()) | dict(
        blockOnDemand=False, inlineOnDemand=False, inlineMenuIcon=True,
        inlineKeyboardIcon=True, blockAlignment="center"))
    for i in range(6):
        (vault/f"notes{i}.md").write_text(note("mixed",0,1300), encoding="utf8")
    with launch_obsidian(Path.home()/"Applications/obsidian.appimage",root,profile) as proc,connect(profile,proc,vault) as c:
        enable_plugin(c)
        c.call("Page.bringToFront")
        c.call("Emulation.setFocusEmulationEnabled", enabled=True)
        c.js("""window.leaf=app.workspace.getLeavesOfType("markdown")[0];
                app.workspace.getLeavesOfType("markdown")[1].detach();void 0""")
        time.sleep(.5)
        for i in range(6):
            point=c.js(f'({START})("notes{i}.md",{i%2})')
            if i < 4:
                c.call("Input.dispatchMouseEvent",type="mouseWheel",**point,deltaY=-260,deltaX=0)
            time.sleep(1.7)
            result=c.js("done()")
            print(json.dumps(dict(index=i,**result)),flush=True)
