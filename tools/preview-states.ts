/** An answer, or with `fail` a refused connection, for every request whose URL starts with `prefix`. */
export type PreviewFixture={prefix:string;fail?:boolean;method?:string;status?:number;headers?:Record<string,string>;body?:unknown;afterMs?:number};
export type PreviewState={id:string;blockUnmatchedFetch?:boolean;fetch:PreviewFixture[];store:Record<string,string>};

export const STATE_PARAM='__ed_state';
const ID=/^[a-z0-9][a-z0-9-]{0,62}$/;
const TOKEN=/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
// Bound the JSON injected into each preview.
const SPEC_LIMIT=60*1024,BODY_LIMIT=64*1024,STORE_LIMIT=256*1024;

function fail(id:string,message:string):never{throw new Error(`Preview state ${JSON.stringify(id)}: ${message}`);}

/** A validated copy of a state, or an error naming the invalid field. */
export function previewState(value:unknown):PreviewState{
  const raw=value as Record<string,unknown>;
  const id=typeof raw?.id==='string'?raw.id:'';
  if(!ID.test(id))throw new Error('A preview state needs an id of lowercase letters, digits and dashes, up to 63 characters.');
  if(raw.fetch!==undefined&&!Array.isArray(raw.fetch))fail(id,'fetch must be a list of answers.');
  const fetch=((raw.fetch??[]) as unknown[]).map((entry,index)=>{
    const f=entry as Record<string,unknown>,at=`answer ${index+1}`;
    if(typeof f?.prefix!=='string'||!f.prefix||/[\t\r\n]/.test(f.prefix))fail(id,`${at} needs a URL prefix without tabs or newlines.`);
    if(f.fail===true){
      if(f.method!==undefined||f.status!==undefined||f.body!==undefined||f.headers!==undefined)fail(id,`${at} fails its prefix, so it takes no method, status, headers or body.`);
      return {prefix:f.prefix as string,fail:true};
    }
    if(f.method!==undefined&&(typeof f.method!=='string'||!TOKEN.test(f.method)))fail(id,`${at} has an invalid method.`);
    const status=f.status;
    if(!Number.isInteger(status)||(status as number)<200||(status as number)>599||[301,302,303,307,308].includes(status as number))fail(id,`${at} needs a status from 200 to 599 that is not a redirect.`);
    if(f.headers!==undefined&&(!f.headers||typeof f.headers!=='object'||Array.isArray(f.headers)))fail(id,`${at} headers must be an object of strings.`);
    const headers:Record<string,string>={};
    for(const [name,text] of Object.entries((f.headers??{}) as Record<string,unknown>)){
      if(!TOKEN.test(name)||typeof text!=='string'||/[^\t\x20-\x7e\x80-\xff]/.test(text)||/^set-cookie2?$/i.test(name))fail(id,`${at} has an invalid header ${JSON.stringify(name)}.`);
      headers[name.toLowerCase()]=text;
    }
    // As in authored tests, text is plain text and any other value is JSON.
    const body=f.body===undefined?'':typeof f.body==='string'?f.body:JSON.stringify(f.body);
    if(body===undefined)fail(id,`${at} has a body that is not JSON.`);
    if(new TextEncoder().encode(body).length>BODY_LIMIT)fail(id,`${at} body is over 64 KiB.`);
    if([204,205,304].includes(status as number)&&body)fail(id,`${at} status ${status} takes no body.`);
    headers['content-type']??=typeof f.body==='string'?'text/plain; charset=utf-8':'application/json';
    if(f.afterMs!==undefined&&(!Number.isInteger(f.afterMs)||(f.afterMs as number)<0||(f.afterMs as number)>0xffffffff))fail(id,`${at} has an invalid delay.`);
    return {prefix:f.prefix as string,...(f.method?{method:(f.method as string).toUpperCase()}:{}),status:status as number,headers,body,...(f.afterMs?{afterMs:f.afterMs as number}:{})};
  });
  if(raw.store!==undefined&&(!raw.store||typeof raw.store!=='object'||Array.isArray(raw.store)))fail(id,'store must be an object of strings.');
  const store:Record<string,string>={};let size=0;
  for(const [key,text] of Object.entries((raw.store??{}) as Record<string,unknown>)){
    if(!key||key.length>256||typeof text!=='string')fail(id,`store value ${JSON.stringify(key)} must be a string.`);
    store[key]=text;size+=key.length+text.length;
  }
  if(size>STORE_LIMIT)fail(id,'store is over 256 KiB.');
  if(raw.blockUnmatchedFetch!==undefined&&typeof raw.blockUnmatchedFetch!=='boolean')fail(id,'blockUnmatchedFetch must be a boolean.');
  const state={id,fetch,store,...(raw.blockUnmatchedFetch?{blockUnmatchedFetch:true}:{})};
  if(new TextEncoder().encode(JSON.stringify(fetch)).length>SPEC_LIMIT)fail(id,'fixtures are over 60 KiB.');
  return state;
}

// Install in the document before application scripts. Only the selected
// frame sees these fetch responses and this in-memory localStorage.
export function stateScript(state:PreviewState,editorOrigin?:string,assetPaths:string[]=[]){
  const literal=(value:unknown)=>JSON.stringify(value).replaceAll('<','\\u003c').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029');
  return `<script data-exact-design-state>(()=>{`+
    `window.__exactDesignPreviewState=${literal(state.id)};`+
    `const m=new Map(${literal(Object.entries(state.store))});`+
    `const storage={get length(){return m.size},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(String(k))??null,setItem:(k,v)=>m.set(String(k),String(v)),removeItem:k=>m.delete(String(k)),clear:()=>m.clear()};`+
    `Object.defineProperty(window,'localStorage',{configurable:true,get:()=>storage});`+
    `const answers=${literal(state.fetch)},network=window.fetch;`+
    // Only files in this publication qualify. A same-origin service can also
    // use GET or a filename ending in .json, .js or .wasm.
    (state.blockUnmatchedFetch?
      `const assets=new Set(${literal(assetPaths)});`+
      `function allowed(u,method){`+
        `if(u.origin!==location.origin)return false;`+
        `if(method==='POST')return ['/__exact_design/feedback','/__exact_design/tree'].includes(u.pathname);`+
        `if(method==='GET'&&['/__dev/digest','/dev-inspect.json'].includes(u.pathname))return true;`+
        `return (method==='GET'||method==='HEAD')&&assets.has(u.pathname);`+
      `}`:'')+
    `window.fetch=async(input,init)=>{`+
      `const url=new URL(input?.url??input,location.href).href,method=(init?.method??input?.method??'GET').toUpperCase();`+
      `const answer=answers.find(a=>url.startsWith(a.prefix)&&(!a.method||a.method===method));`+
      (state.blockUnmatchedFetch?
        `if(!answer&&!allowed(new URL(url),method))throw new TypeError('Unmatched preview request blocked');`:'')+
      `if(!answer)return network.call(window,input,init);`+
      `const signal=init?.signal??input?.signal;signal?.throwIfAborted();`+
      `if(answer.fail)throw new TypeError('Preview request blocked');`+
      `if(answer.afterMs)await new Promise(resolve=>setTimeout(resolve,answer.afterMs));`+
      `signal?.throwIfAborted();return new Response(answer.body||null,{status:answer.status,headers:answer.headers});`+
    `};`+
    `const hold=document.createElement('style');hold.setAttribute('data-exact-design-hold','');hold.textContent='html{opacity:0!important}';`+
    `document.documentElement.append(hold);let shown=false;`+
    (editorOrigin ?
      `let port;const ready=()=>{if(shown&&port)port.postMessage('exact-design:preview-shown');};`+
      `addEventListener('message',e=>{if(e.source===parent&&e.origin===${literal(editorOrigin)}&&e.data==='exact-preview-connect'&&e.ports[0]){port?.close();port=e.ports[0];ready();}});` :
      `const ready=()=>{try{parent.postMessage('exact-design:preview-shown','*');}catch{}};`)+
    `const show=()=>{if(shown)return;shown=true;hold.remove();ready();};setTimeout(show,4000);`+
    `if(document.readyState==='complete')show();else addEventListener('load',()=>requestAnimationFrame(show),{once:true});`+
    `})();</script>`;
}
