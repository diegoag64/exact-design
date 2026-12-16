// Shows an earlier build of the app over this preview. Once loaded it stays behind the current build, so
// switching only shows or hides it.
let before=null,build='',wanted=false,detail=null;
const hide=document.createElement('style');hide.textContent='#exact-root{visibility:hidden!important}';
function place(){
  const shown=wanted&&before?.dataset.ready==='true';
  if(before)before.style.visibility=shown?'visible':'hidden';
  if(shown)document.head.append(hide);else hide.remove();
}
function remove(){before?.remove();before=null;build='';place();}
async function load(id){
  const url=new URL(location.href);
  // Compare the current route with the same canvas settings, even when
  // the app router has removed the preview parameters from its address.
  if(window.__exactDesignEntry){
    for(const [key,value] of new URL(window.__exactDesignEntry).searchParams)
      if(key.startsWith('__ed_'))url.searchParams.set(key,value);
  }
  url.searchParams.set('__ed_before',id);url.searchParams.set('__ed_frame',(url.searchParams.get('__ed_frame')||'preview')+'-before');
  const frame=document.createElement('iframe');
  frame.src=url.href;frame.tabIndex=-1;frame.setAttribute('aria-hidden','true');frame.dataset.edBefore='';
  // The pointer reaches the current build below, so the canvas pans, zooms and selects as usual.
  frame.style.cssText='position:fixed;inset:0;width:100%;height:100%;border:0;margin:0;padding:0;z-index:2147483646;pointer-events:none;visibility:hidden';
  before=frame;build=id;
  frame.addEventListener('load',async()=>{
    if(detail)frame.contentWindow?.postMessage(detail,'*');
    // Wait for the app and its first data, so the switch never shows a half-drawn screen.
    const end=Date.now()+5000;let last='';
    while(before===frame&&Date.now()<end){
      const root=frame.contentDocument?.getElementById('exact-root'),now=root?.textContent?root.innerHTML.length+':'+root.textContent:'';
      if(now&&now===last)break;
      last=now;await new Promise(done=>setTimeout(done,150));
    }
    if(before===frame&&frame.contentDocument?.getElementById('exact-root')?.firstElementChild){frame.dataset.ready='true';place();}
  });
  document.body.append(frame);
}
export function compare(id,shown){
  wanted=shown;
  if(id!==build){remove();if(id)void load(id);}
  place();
}
// Zoom detail, theme and plan view apply to both builds.
detail=window.__exactDesignDetail??null;
addEventListener('message',e=>{
  if(e.source!==parent||!['exact-design:preview-detail','exact-design:preview-settle'].includes(e.data?.kind))return;
  if(e.data.kind==='exact-design:preview-detail')detail=e.data;
  before?.contentWindow?.postMessage(e.data,'*');
});
