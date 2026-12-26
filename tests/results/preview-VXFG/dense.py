"""Build a diagnostic copy from a freshly instrumented paired directory."""
import sys
from pathlib import Path
import shutil

source,dest = map(Path,sys.argv[1:3])
shutil.copytree(source,dest,symlinks=True)
widget=dest/"src/mathlive-widget.ts"
code=widget.read_text()
code=code.replace("&& !this.isInline && this.hasPreview()", "&& (!this.isInline || window.variant === 3) && this.hasPreview()")
code=code.replace("toDOM(view: EditorView): HTMLElement {","toDOM(view: EditorView): HTMLElement {\n const ts=performance.now();")
code=code.replace("return div;\n\t}\n\n\tprivate preview(", "window.sum += performance.now()-ts;window.made++;return div;\n\t}\n\n\tprivate preview(")
assert "window.sum" in code
widget.write_text(code)
scroll=dest/"src/scroll-mount.ts"
scroll.write_text(scroll.read_text().replace('candidate && !field.style.height','candidate && window.variant !== 2 && !field.style.height'))
runner=dest/"pairs.py"
code=runner.read_text()
code=code.replace('KINDS = ["mixed", "dense", "varied", "block", "study", "matrix", "repeat"]', 'KINDS = ["dense"]')
code=code.replace("range(8)","range(12)")
code=code.replace('([0, 1] if (rep+i)%2==0 else [1, 0])', '([0,1,3,2],[1,2,0,3],[2,3,1,0],[3,0,2,1])[rep%4]')
code=code.replace('window.candidate=!!{mode};', 'window.variant={mode};window.candidate=!!{mode};')
code=code.replace('remaining = 300', 'remaining = 120')
code=code.replace('before = metric(c)', 'c.js("window.sum=0;window.made=0;void 0")\n                before = metric(c)')
code=code.replace('stage=stage, pressure=pre, metrics=metrics,', 'stage=stage, pressure=pre, metrics=metrics, widget=c.js("sum"), count=c.js("made"),')
runner.write_text(code)
