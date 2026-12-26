j(r"""window.pick=async (path,kind)=>{
 window.hit=null;
 const file=app.vault.getAbstractFileByPath(path);
 await new Promise(resolve=>{
   const o=new MutationObserver(()=>{if(root().querySelector('[data-pending-math]')){o.disconnect();resolve()}});
   o.observe(leaf.view.containerEl,{childList:true,subtree:true});
   leaf.openFile(file,{active:true}).then(()=>{o.disconnect();resolve()});
 });
 for(let i=0;i<6;i++){
  const list=[...root().querySelectorAll('[data-pending-math]')].filter(x=>{
   const r=x.getBoundingClientRect();return (!kind||kind===x.dataset.pendingMath) && r.top>130 && r.bottom<innerHeight-60 && r.width>60});
  if(list.length){
   const el=list.at(-1),r=el.getBoundingClientRect();
   const from=+el.dataset.from,to=+el.dataset.to;
   document.addEventListener('pointerdown',ev=>{
    const w=ev.target.closest('.obsidian-mathlive-codemirror-wrapper'),node=w?.querySelector('[data-from]');
    window.hit={pending:!!node?.hasAttribute('data-pending-math'),from:node?.dataset.from,tag:ev.target.tagName};
   },{capture:true,once:true});
   return {from,to,x:r.x+24,y:r.y+r.height/2,type:el.dataset.pendingMath,source:leaf.view.editor.getValue().slice(from,to)};
  }
  await frame();
 }
 return null
};void 0""")
for name,txt in files.items():
 if 'varied' in name:continue
 theme="theme-dark" if int(name[-4])%2 else "theme-light"
 j("document.body.classList.remove('theme-dark','theme-light');document.body.classList.add("+json.dumps(theme)+")")
 kind="block" if name.startswith("mixed") else "inline"
 pt=j("pick("+json.dumps(name)+","+json.dumps(kind)+")")
 if not pt:print(name,'no target',flush=True);continue
 c.click(pt['x'],pt['y']);c.key("q","KeyQ",81,"q")
 time.sleep(1.1)
 after=j("""({hit,focus:document.activeElement.tagName,src:leaf.view.editor.getValue(),pending:root().querySelectorAll('[data-pending-math]').length,fields:root().querySelectorAll('math-field').length})""")
 src=after.pop('src');delta=len(src)-len(txt);a=pt['from'];z=pt['to']
 after.update(correct=src[:a]==txt[:a] and src[z+delta:]==txt[z:] and 'q' in src[a:z+delta],changed=src[a:z+delta])
 print(name,theme,pt,after,flush=True)
 j("leaf.openFile(app.vault.getAbstractFileByPath('test.md')).then(()=>true)");time.sleep(.3)
