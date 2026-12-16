// Runs only in the local development proxy, never in the app's source.
const frame=new URL(window.__exactDesignEntry || location.href).searchParams.get('__ed_frame')||'preview';
// The native WebKit wrapper makes the preview an insecure context, even on loopback.
const page=Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
const nodes=new Map();let command=0,selectionCommand=0,ticking=null,helperPlan=null,pushed=false;
let pageObserver;
let spacingObserver,measurement={id:'',plan:''};
let comparing;
let draftObserver,draft={patches:[],revision:0};
async function renderDraft(){
  if(!draftObserver)return;
  const current=draft;
  try{
    await draftObserver.apply(current.patches);
    if(current!==draft)return;
    if(document.getElementById('exact-inspect')){
      nativeInspector??=import('/__dev/inspect.js');
      (await nativeInspector).refreshStudioOutlines?.();
    }
    if(current===draft)void feedback({kind:'draft-status',revision:current.revision,plan:globalThis.exact?.plan||'',error:''});}
  catch(error){if(current===draft)void feedback({kind:'draft-status',revision:current.revision,plan:globalThis.exact?.plan||'',error:String(error.message??error).slice(0,300)});}
}
// The helper refuses feedback whose plan is not the one this frame last reported. The first report leaves
// before the app has started, so feedback for the app's plan waits for a report that carries it.
async function feedback(packet){
  if(packet.plan!==helperPlan&&packet.plan===(globalThis.exact?.plan||'')){
    if(ticking)await ticking;
    if(packet.plan!==helperPlan)await tick();
    if(packet.plan!==helperPlan)return false;
  }
  try{return (await fetch('/__exact_design/feedback',{method:'POST',headers:{'content-type':'application/json'},keepalive:packet.kind==='hover',body:JSON.stringify({...packet,frame,page})})).ok;}catch{return false;}
}
window.__exactDesignPick=async(x,y)=>{
  if(!document.getElementById('exact-inspect'))return;
  const root=document.getElementById('exact-root');
  const el=document.elementsFromPoint(x,y).find(el=>root?.contains(el))?.closest('[data-site]');
  if(!el)return;
  if(globalThis.exact?.designHost){
    // The Exact3 gate can open before the helper has the inspecting tree.
    // Keep the hit element, then look up its path in the acknowledged tree.
    if(ticking)await ticking;
    if(!helperInspecting||held!==tree||stale)await tick();
    if(!helperInspecting||held!==tree||!el.isConnected||!document.getElementById('exact-inspect'))return;
  }else ready();
  const id=[...nodes].find(([,node])=>node===el)?.[0];
  unsettle();
  if(id)void feedback({kind:'pick',id,plan:globalThis.exact?.plan||''});
};
const style=document.createElement('style');style.textContent='#exact-inspect{display:none!important}';document.head.append(style);
const outline=document.createElement('div');outline.dataset.edHover='';outline.setAttribute('aria-hidden','true');
outline.style.cssText='position:fixed;pointer-events:none;z-index:2147483647;box-sizing:border-box;border:1px solid #3b82f6;';
let hovered='',hoverPlan='',hoverAnimation=0;
let pointerHover='',hoverSending=false,hoverPending=null,nativeInspector,instancePlan='';
function clearHover(){hovered='';cancelAnimationFrame(hoverAnimation);outline.remove();}
function drawHover(){
  const el=nodes.get(hovered);
  if(!el?.isConnected||hoverPlan!==globalThis.exact?.plan||!document.getElementById('exact-inspect')){clearHover();return;}
  const rect=el.getBoundingClientRect();
  Object.assign(outline.style,{left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px'});
  if(!outline.isConnected)document.body.append(outline);
  hoverAnimation=requestAnimationFrame(drawHover);
}
function hover(id,plan){clearHover();if(!id||plan!==globalThis.exact?.plan)return;hovered=id;hoverPlan=plan;drawHover();}
addEventListener('pagehide',clearHover);
window.__exactDesignClearNativeHover=()=>{
  if(!document.getElementById('exact-inspect'))return;
  nativeInspector??=import('/__dev/inspect.js');
  void nativeInspector.then(inspector=>inspector.gate(new PointerEvent('pointermove',{clientX:-1,clientY:-1}))).catch(()=>{});
};
async function sendHover(){
  if(hoverSending)return;hoverSending=true;
  try{while(hoverPending){
    const packet=hoverPending;hoverPending=null;
    if(!await feedback(packet)){
      if(!hoverPending&&pointerHover===packet.id&&packet.plan===globalThis.exact?.plan)hoverPending=packet;
      break; // Retry after the next hierarchy report, not in a request loop.
    }
  }}
  finally{hoverSending=false;}
}
window.__exactDesignHover=event=>{
  window.__exactDesignClearNativeHover();
  if(event)ready();
  const root=document.getElementById('exact-root');
  const el=event&&document.getElementById('exact-inspect')?document.elementsFromPoint(event.clientX,event.clientY).find(el=>root?.contains(el))?.closest('[data-site]'):null;
  const id=el?[...nodes].find(([,node])=>node===el)?.[0]||'':'';
  if(id===pointerHover)return;
  pointerHover=id;hover(id,globalThis.exact?.plan||'');
  hoverPending={kind:'hover',id,time:performance.timeOrigin+performance.now(),plan:globalThis.exact?.plan||''};void sendHover();
};

function presentElement(el,css){
  const tag=el.tagName.toLowerCase(),text=el.textContent?.trim().replace(/\s+/g,' ').slice(0,120)||'';
  const flex=css.display.includes('flex'),grid=css.display.includes('grid');
  const scroll=el.dataset.edPageScroll!==undefined||['auto','scroll'].includes(css.overflowY)||['auto','scroll'].includes(css.overflowX);
  const leaf=!el.querySelector?.('[data-site]');
  const kind=tag==='button'?'button':tag==='img'||tag==='svg'?'image':['input','textarea','select'].includes(tag)?'input':tag==='main'?'screen':scroll?'scroll':flex?(css.flexDirection.startsWith('row')?'row':'column'):grid?'grid':leaf&&text?'text':'container';
  const names={button:'Button',image:'Image',input:'Input',screen:'Screen',scroll:'Scroll',row:'Row',column:'Column',grid:'Grid',text:'Text',container:'Container'};
  const explicit=(el.getAttribute('aria-label')||el.getAttribute('data-testid')||el.dataset.testid||'').trim().replace(/\s+/g,' ').slice(0,120);
  return {kind,label:explicit||(kind==='text'||kind==='button'?text:'')||names[kind]};
}
// Reading the layer tree means reading up to 600 elements' styles and boxes. Every preview shares the studio's
// main thread, and doing that in each of them every 400ms took a sixth of it. So each report repeats the
// tree as last read, and the tree is read again only when the page may have changed: on the next report
// while the app is inspected, and at most every IDLE reports otherwise, when it only has to be present for
// the helper to match a selection to this frame. While inspected, every RESCAN reports it is read anyway,
// for changes that leave no mutation, such as an image or a font arriving. Reports are counted, not
// timed: they keep the helper's five-second liveness whatever clock drives the page.
// Each tick takes a report, but sends it only when it differs from the last one the helper accepted, and
// sends the tree only when the helper does not hold its revision. An unchanged page sends a small report
// every HEARTBEAT ticks (1.2s), for liveness. With 30 previews, resending every tree every 400ms uploaded 3.3 MB/s.
const RESCAN=5,IDLE=10,SETTLE=4,HEARTBEAT=3;
let stale=true,quiet=0,settling=0,read=false,inspected=false,helperInspecting=false,rows=[],rowsText='[]',tree=0,held=-1,sent='',unsent=0;
// Exact's inspector loads its instance table on the first selection, which changes each row's identity
// without changing the page, and the helper waits 1.5s for a tree that matches a selection. So a pick, a
// selection and the start of inspection are each followed by SETTLE reports that read the tree again.
const unsettle=()=>{settling=SETTLE;};
const own=node=>{const el=node.nodeType===1?node:node.parentElement;return !el||el===outline||!!el.closest?.('#ed-plan');};
if(typeof MutationObserver==='function'){
  // The studio's hover outline moves every frame, and the plan drawing is not the app's layers.
  new MutationObserver(list=>{if(!stale&&list.some(m=>!own(m.target)))stale=true;}).observe(document.documentElement,{subtree:true,childList:true,attributes:true,characterData:true});
  addEventListener('resize',()=>{stale=true;});
}
function scan(){
  nodes.clear();const list=[],ids=new Map(),byId=new Map(),children=new Map();
  for(const el of document.querySelectorAll('#exact-root [data-site]')){
    if(list.length>=600)break;
    if(el.closest('[data-exiting], [hidden], [inert]') || !el.checkVisibility({visibilityProperty:true,contentVisibilityAuto:true}))continue;
    const rect=el.getBoundingClientRect();if(!rect.width||!rect.height)continue;
    const sample=el.parentElement?.closest('[data-ed-list-sample]');
    if(sample){const clip=sample.getBoundingClientRect();if(rect.top>=clip.bottom||rect.bottom<=clip.top)continue;}
    let parent=el.parentElement?.closest('[data-site]');while(parent&&!ids.has(parent))parent=parent.parentElement?.closest('[data-site]');
    const instance=globalThis.exact?.instanceOf?.(el)??[];
    const identity=JSON.stringify([Number(el.dataset.site),instance]);
    const parentId=ids.get(parent)||'',above=byId.get(parentId);
    const tag=el.tagName.toLowerCase(),index=children.get(parentId)??0;children.set(parentId,index+1);
    const path=(above?.path||'root')+'/'+index+':'+tag;
    const id=path;ids.set(el,id);nodes.set(id,el);
    const {kind,label}=presentElement(el,getComputedStyle(el));
    const row={id,identity,path,parent:parentId,depth:parentId?(above?.depth??0)+1:0,label,kind,tag,site:Number(el.dataset.site),instance};
    list.push(row);byId.set(id,row);
  }
  return list;
}
function readTree(){stale=false;quiet=0;read=true;rows=scan();const text=JSON.stringify(rows);if(text!==rowsText||!tree)tree++;rowsText=text;}
// A hover or a click can arrive before the first report after inspection begins.
function ready(){if(!rows.length&&document.getElementById('exact-inspect')){unsettle();readTree();}}
function snapshot(){
  const inspecting=!!document.getElementById('exact-inspect');
  if(inspecting&&!inspected)unsettle();
  inspected=inspecting;quiet++;
  if(!read||(inspecting?stale||settling>0||quiet>=RESCAN:stale&&quiet>=IDLE)){if(settling>0)settling--;readTree();}
  return {...pageObserver?.snapshot(),routeUrl:location.pathname+location.search+location.hash,frame,page,build:window.__exactDesignBuild||'',plan:globalThis.exact?.plan||'',inspecting,nodes:rows};
}
// Scroll only this document. scrollIntoView also scrolls the embedding
// editor's overflow:hidden canvas, independently of its camera coordinates.
function revealWithinFrame(el){
  const delta=(start,end,low,high)=>end-start>high-low?start-low:start<low?start-low:end>high?end-high:0;
  for(let at=el.parentElement;at;at=at.parentElement){
    const root=at===document.scrollingElement,css=getComputedStyle(at),box=at.getBoundingClientRect();
    const sx=root?1:(box.width/at.offsetWidth||1),sy=root?1:(box.height/at.offsetHeight||1);
    const left=root?0:box.left+at.clientLeft*sx,top=root?0:box.top+at.clientTop*sy;
    const width=root?innerWidth:at.clientWidth*sx,height=root?innerHeight:at.clientHeight*sy;
    const rect=el.getBoundingClientRect();
    const x=(root||['auto','scroll','hidden'].includes(css.overflowX))&&at.scrollWidth>at.clientWidth?delta(rect.left,rect.right,left,left+width)/sx:0;
    const y=(root||['auto','scroll','hidden'].includes(css.overflowY))&&at.scrollHeight>at.clientHeight?delta(rect.top,rect.bottom,top,top+height)/sy:0;
    if(x||y)at.scrollTo({left:at.scrollLeft+x,top:at.scrollTop+y,behavior:'instant'});
  }
}
async function select(id,sequence){
  const el=nodes.get(id);if(!el?.isConnected||!document.getElementById('exact-inspect'))return;
  revealWithinFrame(el);
  await new Promise(requestAnimationFrame);
  if(sequence!==selectionCommand||!el.isConnected||!document.getElementById('exact-inspect'))return;
  const rect=el.getBoundingClientRect(),x=Math.max(1,Math.min(innerWidth-1,rect.left+rect.width/2)),y=Math.max(1,Math.min(innerHeight-1,rect.top+rect.height/2));
  // The inspector's gate receives the press. Keep descendants out of hit testing
  // briefly so a container can be selected even when children cover its padding.
  const marker='ed-'+Math.random().toString(36).slice(2);el.setAttribute('data-ed-pick',marker);
  const mask=document.createElement('style');mask.textContent=`[data-ed-pick="${marker}"] *{pointer-events:none!important}`;document.head.append(mask);
  try{
    const inspector=await import('/__dev/inspect.js');
    if(sequence!==selectionCommand)return;
    const bounds=el.getBoundingClientRect();
    window.parent?.postMessage({kind:'exact-design:canvas',op:'reveal',x:bounds.left,y:bounds.top,width:bounds.width,height:bounds.height},'*');
    for(const type of ['pointerdown','pointerup'])inspector.gate(new PointerEvent(type,{bubbles:true,clientX:x,clientY:y,pointerId:991,button:0}));
  }
  finally{mask.remove();el.removeAttribute('data-ed-pick');unsettle();}
}
async function deliver(task){
  if(!Number.isSafeInteger(task.seq)||task.seq<=command)return;
  command=task.seq;
  if(task.op==='inspect'&&globalThis.exact?.designHost){
    const gate=document.getElementById('exact-inspect');
    if(task.id==='on'&&!gate){
      const marker=document.createElement('div');marker.id='exact-inspect';document.body.append(marker);
    }else if(task.id==='off')gate?.remove();
    unsettle();
  }
  if(task.op==='select'){
    selectionCommand=task.seq;
    // An inactive preview can pause animation frames. Keep polling for
    // commands and reporting the tree while the outline waits for paint.
    if(task.plan===globalThis.exact?.plan)void select(task.id,task.seq).catch(()=>{});
  }
  if(task.op==='inspect'&&task.id==='off')selectionCommand=task.seq;
  if(task.op==='deselect'){selectionCommand=task.seq;if(document.getElementById('exact-inspect')){nativeInspector??=import('/__dev/inspect.js');(await nativeInspector).clearStudioSelection?.();}}
  if(task.op==='outlines'){nativeInspector??=import('/__dev/inspect.js');(await nativeInspector).showStudioOutlines?.(task.id!=='hide');}
  if(task.op==='hover'&&(!task.page||task.page===page))hover(task.id,task.plan);
  if(task.op==='measure'){measurement={id:task.id,plan:task.plan};spacingObserver?.select(task.id,task.plan);}
  if(task.op==='compare'&&(task.id||comparing)){comparing??=import('/__exact_design/compare-client.js');(await comparing).compare(task.id,task.shown===true);}
  if(task.op==='draft'){draft={patches:task.patches||[],revision:task.draftRevision};void renderDraft();}
}
const events=new EventSource('/__exact_design/events?frame='+encodeURIComponent(frame));
events.onopen=()=>{pushed=true;};events.onerror=()=>{pushed=false;clearHover();};
events.onmessage=e=>{try{void deliver(JSON.parse(e.data)).catch(()=>{});}catch{}};
// One report runs at a time; a tick during one waits for it.
function tick(){return ticking??=reportFrame().finally(()=>{ticking=null;});}
async function reportFrame(){
  try{
    const plan=globalThis.exact?.plan;
    if(plan&&instancePlan!==plan&&document.getElementById('exact-inspect')){
      nativeInspector??=import('/__dev/inspect.js');
      const inspector=await nativeInspector;
      // The instance table changes each row's identity without changing the page.
      if(inspector.prepareStudioInstances){await inspector.prepareStudioInstances();instancePlan=plan;stale=true;}
    }
    const state=snapshot(),report=JSON.stringify({...state,nodes:undefined,tree});
    // Commands arrive by push; without it, every tick polls for them. A hover the helper refused retries now.
    if(report===sent&&held===tree&&pushed&&!hoverPending&&++unsent<HEARTBEAT)return;
    for(let attempt=0;attempt<2;attempt++){
      // The tree's text is kept from its last read, so sending it costs no serialization of 600 rows.
      const body=report.slice(0,-1)+',"after":'+command+(held===tree?'':',"nodes":'+rowsText)+'}';
      const response=await fetch('/__exact_design/tree',{method:'POST',headers:{'content-type':'application/json'},body});
      if(!response.ok){sent='';return;}
      const result=await response.json();
      held=result.tree??-1;
      // A helper that restarted, or expired this frame, asks for the tree again.
      if(held!==tree)continue;
      sent=report;unsent=0;helperPlan=state.plan;helperInspecting=state.inspecting;
      if(hoverPending)void sendHover();
      if(!pushed)for(const task of result.commands||[])await deliver(task);
      return;
    }
    sent='';
  }catch{sent='';}
}
setInterval(tick,400);void tick();
import('/__exact_design/spacing-client.js').then(m=>{spacingObserver=m.observeSpacing(id=>nodes.get(id),feedback);spacingObserver.select(measurement.id,measurement.plan);}).catch(()=>{});
import('/__exact_design/design-preview-client.js').then(m=>{draftObserver=m.designPreview();void renderDraft();}).catch(()=>{});

import('/__exact_design/full-page-client.js').then(m=>{pageObserver=m.fullPage(packet=>feedback({...packet,plan:globalThis.exact?.plan||''}));}).catch(()=>{});
