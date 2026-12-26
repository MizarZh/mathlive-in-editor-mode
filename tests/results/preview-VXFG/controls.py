"""Run after building, from the repository root. Supply prior build as the last argument."""
import hashlib
import json
import shutil
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, "tests")
from integration import PLUGIN_ROOT, connect, create_vault, enable_plugin, launch_obsidian, write_json
from preview_notes import note

JUMP = r"""
async (i, mode) => {
    const ed=leaf.view.editor, cm=ed.cm, initial=ed.getValue(), s=cm.scrollDOM;
    const pos=initial.indexOf("Line "+i+" "), cursor=ed.offsetToPos(pos);
    const start=performance.now();
    const at=()=>{
        const now=performance.now()-start;
        const v=s.getBoundingClientRect(), box=cm.coordsAtPos(pos);
        const expected=initial.indexOf("\\frac",pos);
        const block=cm.contentDOM.querySelector('.stat[data-from="'+expected+'"]');
        const line=[...cm.contentDOM.children].find(el=>el.textContent.startsWith('Line '+i+' '));
        return {t:Math.round(now),scroll:s.scrollTop,end:s.scrollHeight-s.scrollTop-v.height,
            height:v.height,y:box?box.top-v.top:null,block:!!block,inline:!!line?.querySelector(".stat"),
            native:cm.contentDOM.querySelectorAll("mjx-container").length,
            lineHeight:line?.offsetHeight, cursor:ed.getCursor(), pending:cm.contentDOM.querySelectorAll("[data-pending-math]").length,
            visible:!!box&&box.top>=v.top&&box.bottom<=v.bottom};
    };
    if (mode!=="center") ed.setCursor(cursor);
    if (mode!=="cursor") ed.scrollIntoView({from:cursor,to:cursor},true);
    const samples=[];
    for(let k=0;k<28;k++){
        await frame();
        if([0,1,2,4,6,10,15,21,27].includes(k)) samples.push(at());
    }
    await new Promise(r=>setTimeout(r,Math.max(10,1100-(performance.now()-start))));
    samples.push(at());
    if(ed.getValue()!==initial) throw Error("changed");
    return samples;
}
"""
def probe(build, edition, routes):
    with tempfile.TemporaryDirectory(prefix="ml-jump-") as temp:
        root = Path(temp)
        vault, profile = create_vault(root, Path.home()/".config/obsidian/obsidian-1.16.2.asar")
        plugin = vault/".obsidian/plugins/mathlive-in-editor-mode"
        if edition == "native":
            write_json(vault/".obsidian/community-plugins.json", [])
            # Keep even the plugin's manifest outside the fixture vault.
            plugin.rename(root/"disabled")
            digest = "native"
        else:
            shutil.copyfile(build/"main.js", plugin/"main.js")
            digest = hashlib.sha256((plugin/"main.js").read_bytes()).hexdigest()
            config = plugin/"data.json"
            write_json(config, json.loads(config.read_text()) | dict(
                blockOnDemand=False, inlineOnDemand=False, inlineMenuIcon=True,
                inlineKeyboardIcon=True, blockAlignment="center"))
        for rep in range(len(routes)):
            (vault/f"long{rep}.md").write_text(note("mixed",0,500),encoding="utf8")
        with launch_obsidian(Path.home()/"Applications/obsidian.appimage",root,profile) as proc, connect(profile,proc,vault) as c:
            c.connection.settimeout(90)
            c.call("Page.bringToFront")
            c.call("Emulation.setFocusEmulationEnabled", enabled=True)
            if edition != "native":
                enable_plugin(c)
            else:
                assert c.js('!customElements.get("math-field") && !Object.keys(app.plugins.plugins).length')
            c.js("""
                window.leaf=app.workspace.getLeavesOfType("markdown")[0];
                app.workspace.getLeavesOfType("markdown")[1].detach();
                window.frame=()=>new Promise(r=>requestAnimationFrame(r));void 0
            """)
            time.sleep(.8)
            for rep, mode in enumerate(routes):
                c.js("leaf.openFile(app.vault.getAbstractFileByPath('test.md'),{active:true}).then(()=>true)")
                time.sleep(.35)
                c.js(f"leaf.openFile(app.vault.getAbstractFileByPath('long{rep}.md'),{{active:true}}).then(()=>true)")
                time.sleep(.8)
                y = c.js("""(async()=>{
                    const s=leaf.view.editor.cm.scrollDOM;
                    for(let i=0;i<32;i++){s.scrollTop+=180;await frame()}
                    for(let i=0;i<40 && leaf.view.editor.cm.contentDOM.querySelector("[data-pending-math]");i++)
                        await new Promise(r=>setTimeout(r,100));
                    return s.scrollTop;
                })()""")
                for i in (400,100,498,1,498):
                    samples = c.js(f"({JUMP})({i},{json.dumps(mode)})")
                    print(json.dumps(dict(edition=edition,version=digest,rep=rep,mode=mode,i=i,route=y,samples=samples)), flush=True)


if __name__ == "__main__":
    routes = ["both", "center", "cursor", "both"]
    for name, loc in [("native",None),("base",Path(sys.argv[1])),("final",PLUGIN_ROOT)]:
        if len(sys.argv)<3 or name in sys.argv[2:]:
            probe(loc,name,routes)
