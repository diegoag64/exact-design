/** Preview states: a canvas frame that opens a route against fixture data instead of the app's server.
 *
 * The pinned SDK has no public way to open a page in a named state (diegoag64/exact#7), so this module
 * adapts the launch handshake its authored-test driver uses. Recheck it after each SDK upgrade:
 * - the page URL carries `agent=1`, `storage=<name>` and `failFetch=1` (`host/web/navigation/agent-parameters.js`);
 * - the document request carries the fixture table as `x-exact-faults` (`host/web-js/render.mjs`);
 * - the page reads the same table from `globalThis.__exactLaunchFaults` before boot (`host/web/faults.js`);
 * - agent mode freezes animation clocks, so the page settles them with `exact.agentSettled`.
 * The table uses `faultSpecOf`'s tab-separated line format. Each frame keeps its store in memory, seeded
 * from the state and reset on reload, because every frame of a project shares the preview origin. */
/** An answer, or with `fail` a refused connection, for every request whose URL starts with `prefix`. */
export type PreviewFixture={prefix:string;fail?:boolean;method?:string;status?:number;headers?:Record<string,string>;body?:unknown;afterMs?:number};
export type PreviewState={id:string;fetch:PreviewFixture[];store:Record<string,string>};

export const STATE_PARAM='__ed_state';
export const FIXTURE_HEADER='x-exact-faults';
const STORAGE_PREFIX='exact-design-';
const ID=/^[a-z0-9][a-z0-9-]{0,62}$/;
const TOKEN=/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
// The SDK refuses a launch table over 64 KiB and reserves room for hit counts to grow.
const SPEC_LIMIT=60*1024,BODY_LIMIT=64*1024,STORE_LIMIT=256*1024;

function fail(id:string,message:string):never{throw new Error(`Preview state ${JSON.stringify(id)}: ${message}`);}

/** A validated copy of a state, or an error naming what the SDK would refuse. */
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
  const state={id,fetch,store};
  if(new TextEncoder().encode(fixtureSpec(state)).length>SPEC_LIMIT)fail(id,'fixtures are over 60 KiB.');
  return state;
}

/** The SDK's launch table: one `faultSpecOf` line per answer or failure, armed, unlimited and not yet hit. */
export function fixtureSpec(state:PreviewState){
  return state.fetch.map(f=>f.fail?[f.prefix,'-','-',0,1,'',0].join('\t'):[f.prefix,'-','-',0,1,JSON.stringify({status:f.status,headers:f.headers??{},body:f.body??'',...(f.afterMs?{afterMs:f.afterMs}:{})}),0,...(f.method?[f.method]:[])].join('\t')).join('\n');
}

/** The state a page was launched in, from its own launch parameters. The SDK keeps them on every
 *  History entry it writes and restores them on a dev-loop reload, so the state survives both. */
export function launchedState(params:URLSearchParams){
  const storage=params.get('storage');
  if(!['','1'].includes(params.get('agent')??'x')||params.get('failFetch')!=='1'||!storage?.startsWith(STORAGE_PREFIX))return null;
  const id=storage.slice(STORAGE_PREFIX.length);
  return ID.test(id)?id:null;
}

/** The parameters without the state handshake, so a state frame's route compares with its screen's. */
export function withoutLaunch(params:URLSearchParams){
  if(launchedState(params)===null)return params;
  const next=new URLSearchParams(params);for(const key of ['agent','storage','failFetch'])next.delete(key);
  return next;
}

/** Where a frame asked for a state should go first: its URL with the state's launch parameters,
 *  or null when it already has them. */
export function launchRedirect(url:URL,id:string){
  if(launchedState(url.searchParams)===id)return null;
  const next=new URL(url);
  next.searchParams.set('agent','1');next.searchParams.set('storage',STORAGE_PREFIX+id);next.searchParams.set('failFetch','1');
  return next;
}

/** The fixture table for the dev server's render, as the SDK's carrier sends it. */
export function fixtureHeader(state:PreviewState){return Buffer.from(fixtureSpec(state)).toString('base64');}

/** The store's key prefix in this development page, read from the scheme meta the SDK writes. */
function storePrefix(html:string){
  const content=html.match(/<meta\s+name=["']?exact-scheme["']?\s+content=["']exact\.state\.(@[^/"']+\/)?#scheme["']/i);
  return 'exact.secret.'+(content?.[1]??'');
}

/** A script for the top of the page: it must run before the SDK reads its store or its fixture table. */
export function stateScript(state:PreviewState,html:string,editorOrigin?:string){
  const prefix=storePrefix(html),seed=Object.entries(state.store).map(([key,text])=>[prefix+key,text]);
  const literal=(value:unknown)=>JSON.stringify(value).replaceAll('<','\\u003c').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029');
  return `<script data-exact-design-state>(()=>{`+
    // Same-origin frames share localStorage. Each state frame gets its own, seeded and reset on reload.
    `const m=new Map(${literal(seed)}),s={get length(){return m.size},key:i=>[...m.keys()][i]??null,getItem:k=>m.has(String(k))?m.get(String(k)):null,setItem:(k,v)=>{m.set(String(k),String(v))},removeItem:k=>{m.delete(String(k))},clear:()=>m.clear()};`+
    `try{Object.defineProperty(window,'localStorage',{configurable:true,get:()=>s});}catch{}`+
    // It also leaves the project's shared state: its data module runs here, not in the shared engine.
    `window.__exactDesignPreviewState=${literal(state.id)};`+
    `globalThis.__exactLaunchFaults=${literal(fixtureSpec(state))};`+
    // Agent mode freezes animation clocks until a driver moves them. Settle after load and after input,
    // one run at a time, so sheets open and transitions finish as they would for a person.
    // The page stays invisible until its first settle, so a sheet never shows the screen below it first. The frame
    // is transparent meanwhile, so whatever the studio shows behind it stays in view. It shows after 4 s regardless.
    `const hold=document.createElement('style');hold.setAttribute('data-exact-design-hold','');hold.textContent='html{opacity:0!important}';`+
    // Showing tells the embedding page once, so onboarding can end its loading indicator at that moment.
    `document.documentElement.append(hold);let shown=false;`+
    // The SDK transfers a port on load. Settling can finish on either side of that handshake.
    (editorOrigin ?
      `let port;const ready=()=>{if(shown&&port)port.postMessage('exact-design:preview-shown');};`+
      `addEventListener('message',e=>{if(e.source===parent&&e.origin===${literal(editorOrigin)}&&e.data==='exact-preview-connect'&&e.ports[0]){port?.close();port=e.ports[0];ready();}});` :
      `const ready=()=>{try{parent.postMessage('exact-design:preview-shown','*');}catch{}};`)+
    `const show=()=>{if(shown)return;shown=true;hold.remove();ready();};setTimeout(show,4000);`+
    `let running=false,again=false,timer=0,tries=0;`+
    `const run=async()=>{const x=globalThis.exact;if(typeof x?.agentSettled!=='function'){if(++tries<400)timer=setTimeout(run,50);return;}`+
    `if(running){again=true;return;}running=true;let settled=true;`+
    `try{for(const op of [{op:'clock',data:true},{op:'clock',settle:true}]){const r=await x.agentSettled(op);if(r&&r.settled===false)settled=false;}}catch{settled=false;}`+
    `running=false;if(settled)requestAnimationFrame(show);if(again||!settled&&++tries<400){again=false;clearTimeout(timer);timer=setTimeout(run,settled?30:200);}};`+
    `const soon=()=>{clearTimeout(timer);timer=setTimeout(run,30);};`+
    `for(const type of ['pointerup','keyup','change','submit','popstate'])addEventListener(type,soon,true);`+
    `if(document.readyState==='complete')soon();else addEventListener('load',soon,{once:true});`+
    `})();</script>`;
}
