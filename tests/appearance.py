"""Compare idle and focused equations in both Obsidian themes in an isolated vault."""
import argparse
import base64
import json
from pathlib import Path
import tempfile
import time

from integration import connect, create_vault, enable_plugin, launch_obsidian, wait_until


def compare(cdp, out, require_static):
    enable_plugin(cdp)
    cdp.call("Page.bringToFront")
    cdp.call("Emulation.setFocusEmulationEnabled", enabled=True)
    js = cdp.js
    js("""(async () => {
        const leaves=app.workspace.getLeavesOfType("markdown");
        leaves[1].detach();
        window.ed=leaves[0].view.editor;
        window.field=()=>ed.cm.contentDOM.querySelector(".obsidian-mathlive-codemirror-wrapper > :is(.stat,math-field)");
        const plugin=app.plugins.plugins["mathlive-in-editor-mode"];
        Object.assign(plugin.settings,{inlineMenuIcon:true,inlineKeyboardIcon:true,blockAlignment:"center"});
        await plugin.saveSettings();
    })()""")
    failures = []
    time.sleep(1)
    for theme in ("light", "dark"):
        cdp.call("Emulation.setEmulatedMedia", features=[dict(name="prefers-color-scheme", value=theme)])
        js(f'document.body.classList.remove("theme-light","theme-dark");document.body.classList.add("theme-{theme}");document.body.style.colorScheme="{theme}"')
        wait_until(theme,lambda: js(f'document.body.classList.contains("theme-{theme}")'))
        time.sleep(.5)
        for name, formula in [("block", r"$$\frac{\Delta I}{I}=k$$"), ("inline", "$I$"), ("matrix", r"$$\begin{pmatrix}a&b\\c&d\end{pmatrix}$$")]:
            note = "start\n" + formula + "\nend"
            js(f'ed.focus();ed.setValue({json.dumps(note)});ed.setCursor(0,0)')
            time.sleep(.5)
            pair = []
            for phase in ("idle", "focused"):
                data = js("""(() => {
                    const f=field(), r=f.getBoundingClientRect(), s=getComputedStyle(f);
                    return {x:r.x,y:r.y,w:r.width,h:r.height,background:s.backgroundColor,
                        color:s.color,border:s.border,static:f.matches(".stat")};
                })()""")
                pair.append(data)
                clip = dict(x=int(data["x"])-4,y=int(data["y"])-4,width=round(data["w"])+9,height=round(data["h"])+9,scale=1)
                shot = cdp.call("Page.captureScreenshot",clip=clip)
                (out/f"{theme}-{name}-{phase}.png").write_bytes(base64.b64decode(shot["data"]))
                if phase == "idle":
                    cdp.click(data["x"]+12,data["y"]+data["h"]/2)
                    wait_until("focused MathLive",lambda:js('field()?.matches("math-field") && document.activeElement===field()'))
                    time.sleep(.25)
            a,b = pair
            expected = "rgb(255, 255, 255)" if theme == "light" else "rgb(59, 59, 59)"
            if not js(f'document.body.classList.contains("theme-{theme}")') or a["background"] != expected:
                failures.append((theme,name,"unexpected default theme background"))
            print(theme,name,json.dumps(pair),flush=True)
            if (require_static and not a["static"] or js("ed.getValue()") != note or
                    any(a[k]!=b[k] for k in ("background","border","color")) or
                    any(abs(a[k]-b[k])>1 for k in ("w","h","x","y"))):
                failures.append((theme,name))
            js("ed.focus()")
            time.sleep(.3)
    if failures:
        raise AssertionError(f"Inspect appearance pairs: {failures}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--obsidian",type=Path,required=True)
    parser.add_argument("--asar",type=Path)
    parser.add_argument("--out",type=Path,required=True)
    parser.add_argument("--require-static",action="store_true")
    args = parser.parse_args()
    args.out.mkdir(exist_ok=True,parents=True)
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        vault,profile = create_vault(root,args.asar)
        with launch_obsidian(args.obsidian.resolve(),root,profile) as process:
            with connect(profile,process,vault) as cdp:
                compare(cdp,args.out,args.require_static)
