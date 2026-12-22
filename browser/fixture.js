(async()=>{
const h=R.createElement,main=document.getElementById('main')
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const log=(tag,data)=>console.error('RUN '+tag+' '+JSON.stringify(data))
const str=(n,lang)=>n+(lang==='de'?' Artikel':lang==='fr'?' article'+(n!==1?'s':''):n===1?' item':' items')
const errors=[]
const fatal=e=>errors.push(e.name+' '+e.message)
function make(type='mixed'){
 const box=document.createElement('section')
 main.appendChild(box)
 const root=C.createRoot(box,{onUncaughtError:fatal,onRecoverableError:fatal,onCaughtError:fatal})
 let commit,apply,done
 const decisions=[],history=[],journal=[]
 const ref=()=>box.querySelector('.line')
 function Field(){
  const [note,setNote]=R.useState('')
  return h('input',{value:note,onChange:e=>setNote(e.target.value),placeholder:'Delivery note'})
 }
 function App(){
  const [x,set]=R.useState({qty:1,lang:'en',rev:0,part:0,all:0})
  apply=set
  R.useLayoutEffect(()=>{commit=x;if(done){const cb=done;done=null;cb()}},[x])
  const label=str(x.qty,x.lang)
  const props={className:'line',key:x.part}
  const line=type==='mixed'?h('div',props,h('span',{'aria-hidden':true},'• '),label):h('div',props,label)
  return h('div',{key:x.all},line,h(Field),h('button',{type:'button',onClick:()=>decisions.push([commit.qty,ref().innerText.trim()])},'Review'))
 }
 D.flushSync(()=>root.render(h(App)))
 const initial=ref().lastChild
 const observer=new MutationObserver(rs=>{for(const r of rs)journal.push(r.type)})
 observer.observe(box,{subtree:true,childList:true,characterData:true})
 const input=box.querySelector('input')
 const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set
 setter.call(input,'Leave at desk');input.dispatchEvent(new Event('input',{bubbles:true}))
 input.focus()
 function snap(tag){
  const row=ref(),note=box.querySelector('input'),data={tag,q:commit.qty,view:row.innerText.replace('•','').trim(),original:initial.isConnected,old:initial.data,note:note.value,sameField:input===note,mut:journal.splice(0),size:[row.clientWidth,row.scrollWidth,row.clientHeight,row.scrollHeight]}
  history.push(data)
  return data
 }
 async function change(action){
  await new Promise(resolve=>{done=resolve;apply(old=>({...old,...action,rev:old.rev+1}))})
  await wait(1)
 }
 function translate(mode,n,lang='de'){
  const live=ref().lastChild,txt=str(n,lang)
  if(mode==='edit')live.textContent=txt
  if(mode==='replace'){const wrap=document.createElement('font');wrap.textContent=txt;live.replaceWith(wrap)}
 }
 function review(){box.querySelector('button').click()}
 function finish(){
  observer.disconnect()
  root.unmount();box.remove()
  return {history,decisions}
 }
 return {change,translate,snap,review,finish,ref,initial}
}

const id=window.caseId
const panel=make('mixed')
const start=performance.now()
window.reviewStart=start
const stages=[]
const timeline=[]

const sample=tag=>{
 const v=panel.snap(tag)
 timeline.push({ms:Math.round(performance.now()-start),tag,q:v.q,view:v.view,live:v.original})
 stages.push(tag)
}
sample('pending')
const button=main.querySelector('button')
const b=button.getBoundingClientRect()
log('button',[b.left,b.top,b.width,b.height])
button.addEventListener('click',event=>{sample('review');log('click',[event.isTrusted,event.detail,...stages])})
const gap=async ms=>wait(Math.max(0,ms-performance.now()+start))
await gap(120)
panel.translate(window.variant==='detached'?'replace':'edit',1)
sample('translated')
await gap(380)
await panel.change({qty:2});sample('accepted')
await gap(700)
if(id!=='D'&&!['second-only','neither'].includes(window.variant)){
  panel.translate('edit',id==='B'?2:1);sample('translated')
}
if(window.variant==='interleaved'){
  await gap(790);panel.translate('edit',2);sample('translated')
}
if(['duplicate','second-only','interleaved'].includes(window.variant)){
  await gap(880);panel.translate('edit',1);sample('translated')
}
await gap(window.variant==='early'?800:1400)
if(id!=='C'){panel.translate('edit',2);sample('translated')}
await gap(2150)
sample('end')
window.capture={timeline,decisions:panel.finish().decisions,errors}
log('done',window.capture)
document.title='DONE'
})().catch(e=>{console.error('FAIL '+e.message);document.title='ERR'})
