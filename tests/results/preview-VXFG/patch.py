"""Instrument a disposable copy. Never deploy this build."""
from pathlib import Path

if Path(".git").exists() or not Path("src/static-before.ts").is_file():
    raise SystemExit("Run in the disposable copy described in README.md")
if "reset_before" in Path("src/static-before.ts").read_text():
    raise SystemExit("Already instrumented")

for name, flag in [("static-before","before"),("static-cache","after")]:
    p = Path("src", name+".ts")
    s = p.read_text().replace("const caches = new WeakMap", "let caches = new WeakMap")
    s += f"\n(window as any).reset_{flag} = () => {{ caches=new WeakMap(); }};\n"
    p.write_text(s)
p = Path("src/mathlive-widget.ts")
s = 'import { staticContent as before } from "./static-before";\n' + p.read_text()
s = s.replace("return !this.isInline && this.hasPreview() ? 44", "return (window as any).candidate && !this.isInline && this.hasPreview() ? 44")
s = s.replace("content = staticContent(this.equation, this.isInline, this.global);", """content = (window as any).candidate
                    ? staticContent(this.equation, this.isInline, this.global)
                    : before(this.equation, this.isInline, rules);""")
p.write_text(s)
p = Path("src/scroll-mount.ts")
s = p.read_text().replace("if (!field.style.height)", "if ((window as any).candidate && !field.style.height)")
s = s.replace(r"if (!this.fast || /\\placeholder\b/.test(text)) {", r"if ((window as any).candidate && (!this.fast || /\\placeholder\b/.test(text))) {")
s = s.replace("if (!size) {", r"if (!this.fast || !size || /\\placeholder\b/.test(text)) {")
p.write_text(s)
