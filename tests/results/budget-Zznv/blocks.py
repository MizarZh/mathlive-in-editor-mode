import sys,hashlib
sys.path.insert(0,'tests')
from integration import *
from compare import pressure
def note(k,i):
 rows=[]
 for a in range(125):
  n=str(1000+i*150+a)
  if k=='mixed': r="$$"+r"\begin{pmatrix}a&b&"+n+r"\\c&d&z\end{pmatrix}"+'+'+r'\frac{a+b}{c+d}'*4+"$$\n"
  elif k=='dense': r="Line $x_{"+n+"}+y$ and $z_{"+n+"}-w$ text"
  else: r="Line $"+[r'\sin x',r'\sqrt{y}','a^2+b^2',r'\int_0^1 t^2 dt',r'\sum_{i=1}^n i',r'\alpha+\beta',r'\frac{1}{x}',r'\left|x\right|',r'\log x',r'\binom{n}{k}',r'\vec{v}','x_{ij}',r'\lim_{x\to0}x',r'\sqrt[3]{z}',r'\text{hello}',r'\pi',r'\infty','x^3',r'\overline{AB}','a+b+c'][a%20]+"+"+n+"$ text\n"
  rows.append(r)
 return "start\n"+'\n'.join(rows)+'\nend'
init=r"""
window.leaf=app.workspace.getLeavesOfType('markdown')[0];
app.workspace.getLeavesOfType('markdown')[1].detach();
window.frame=()=>new Promise(r=>requestAnimationFrame(r));
window.root=()=>leaf.view.editor.cm.contentDOM;
window.measure=async (path,text)=>{
 const f=app.vault.getAbstractFileByPath(path), samples=[];
 await frame();const t=performance.now();
 const opened=leaf.openFile(f,{active:true});
 for(let i=0;i<90;i++){
  await frame(); const now=performance.now()-t;
  if(leaf.view.file!==f || leaf.view.editor.getValue()!==text){samples.push([now,0,0,[]]);continue}
  const b=root(), boxes=[...b.querySelectorAll('.obsidian-mathlive-codemirror-wrapper')];
  const pos=boxes.slice(0,24).map(el=>{const r=el.getBoundingClientRect();return [r.x,r.y,r.width,r.height]});
  samples.push([performance.now()-t,b.querySelectorAll('.stat').length,b.querySelectorAll('[data-pending-math]').length,pos]);
  if(now>350 && samples.length>=10 && samples.slice(-6).every(x=>x[1]>0&&!x[2]&&x[1]===samples.at(-1)[1]))break;
 }
 await opened;
 return {samples,source:leaf.view.editor.getValue(),html:[...root().querySelectorAll('.expr')].map(x=>x.innerHTML).join('')};
};void 0"""
def run(ix,mode,reps):
 with tempfile.TemporaryDirectory() as tmp:
  root=Path(tmp)
  v,p=create_vault(root,Path.home()/'.config/obsidian/obsidian-1.16.2.asar')
  plug=v/'.obsidian/plugins/mathlive-in-editor-mode'
  for name in ('main.js','styles.css'):shutil.copyfile(Path(__file__).parent/mode/name,plug/name)
  digest=hashlib.sha256((plug/'main.js').read_bytes()).hexdigest()
  f=plug/'data.json';write_json(f,json.loads(f.read_text())|dict(blockOnDemand=False,inlineOnDemand=False,inlineMenuIcon=True,inlineKeyboardIcon=True,blockAlignment="center"))
  files={}
  for i in range(reps):
   for k in ['mixed','dense','varied']:
    files[k+str(i)+'.md']=note(k,3*i+['mixed','dense','varied'].index(k))
  for name,txt in files.items():(v/name).write_text(txt)
  with launch_obsidian(Path.home()/'Applications/obsidian.appimage',root,p) as pr,connect(p,pr,v) as c:
   j=c.js;enable_plugin(c);c.connection.settimeout(60)
   c.call("Page.bringToFront");c.call("Emulation.setFocusEmulationEnabled",enabled=True)
   j(init);time.sleep(.5)
   if os.getenv('CLICK'):
    exec(Path(os.environ['CLICK']).read_text(),globals(),locals());return
   for name,txt in files.items():
    for stage in ['first','return']:
     if stage=='return':j("leaf.openFile(app.vault.getAbstractFileByPath('test.md')).then(()=>true)");time.sleep(.32)
     pre=pressure();x=j("measure("+json.dumps(name)+","+json.dumps(txt)+")")
     assert x.pop('source')==txt
     h=hashlib.sha256(x.pop('html').encode()).hexdigest()[:16]
     a=x['samples'];assert a[-1][1] and not a[-1][2],a[-1]
     print(json.dumps(dict(ix=ix,mode=mode,sha=digest,name=name,stage=stage,pressure=pre,html=h,**x)),flush=True)
     time.sleep(.15)
for i,m in enumerate(sys.argv[2:]):run(i,m,int(sys.argv[1]))
