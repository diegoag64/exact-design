import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {sharedRuntime,sharedBundle,sharedRuntimeChunk,quietFrameSampler} from '../tools/shared-runtime';
const source=readFileSync(new URL('../tools/project-state-hub.js',import.meta.url),'utf8');
function fixture(){
  const clients=new Map(),messages:any[]=[];
  const hub=new Function('clients','post',source+';return createProjectState(clients,post);')(clients,(client:any,packet:any)=>messages.push({client:client.id,...packet}));
  const join=(id:string,role='view',version='v1')=>{const client={id};clients.set(id,client);hub.receive(client,{op:'project:hello',role,version});return client;};
  const send=(client:any,packet:any)=>hub.receive(client,{...packet,op:'project:'+packet.op});
  const leave=(client:any)=>{clients.delete(client.id);hub.leave(client);};
  const executions=()=>messages.filter(m=>m.event==='execute');
  const reply=(engine:any,value:any,error?:string)=>send(engine,{op:'result',id:executions().at(-1).id,value,error});
  return {clients,messages,hub,join,send,leave,executions,reply};
}
test('an engine can load before any visible screen without a reload loop',()=>{
  const f=fixture(),engine=f.join('engine','engine');expect(f.messages).toEqual([]);
  const view=f.join('phone');f.send(view,{op:'ask',id:'read',source:'notes',args:[]});
  expect(f.executions().at(-1).client).toBe(engine.id);
});
test('project data runs once, coalesces reads, serializes mutations, and refreshes every view',()=>{
  const f=fixture(),a=f.join('phone'),b=f.join('tablet'),engine=f.join('engine','engine');
  f.send(a,{op:'ask',id:'a',source:'notes',args:[]});f.send(b,{op:'ask',id:'b',source:'notes',args:[]});
  expect(f.executions()).toHaveLength(1);f.reply(engine,['initial']);
  expect(f.messages.filter(m=>m.event==='answer').map(m=>[m.client,m.value])).toEqual([['phone',['initial']],['tablet',['initial']]]);
  f.send(a,{op:'ask',id:'save-a',source:'edit',args:['one'],mutation:true});
  f.send(b,{op:'ask',id:'save-b',source:'edit',args:['two'],mutation:true});
  expect(f.executions().map(m=>m.args)).toEqual([[],['one']]);f.reply(engine,true);
  expect(f.executions().at(-1).args).toEqual(['two']);f.reply(engine,true);
  expect(f.messages.filter(m=>m.event==='invalidate').map(m=>m.client)).toEqual(['phone','tablet','phone','tablet']);
});
test('late view seeds cannot overwrite shared edits; slot shapes gate new defaults',()=>{
  const f=fixture(),a=f.join('phone');
  f.send(a,{op:'state',entries:[['query','"s"','Sunday']],seq:1});
  const b=f.join('desktop');expect(f.messages.filter(m=>m.client==='desktop'&&m.event==='state').at(-1).entries).toEqual([['query','"s"','Sunday']]);
  f.send(b,{op:'state',entries:[['query','"s"','']],seed:true,seq:1});
  const c=f.join('tablet');expect(f.messages.filter(m=>m.client==='tablet'&&m.event==='state').at(-1).entries[0][2]).toBe('Sunday');
  f.send(c,{op:'state',entries:[['query','"n"',2]],seed:true,seq:2});
  expect(f.messages.filter(m=>m.client==='phone'&&m.event==='state').at(-1).entries).toEqual([['query','"n"',2]]);
});
test('a seed that adds nothing is acknowledged to its sender and not broadcast',()=>{
  const f=fixture(),a=f.join('phone'),b=f.join('tablet'),c=f.join('desktop');
  const states=(id:string)=>f.messages.filter(m=>m.client===id&&m.event==='state');
  // Each join answers the joining view alone, with the current state, even when that is empty.
  expect([a,b,c].map(v=>states(v.id).length)).toEqual([1,1,1]);
  f.send(a,{op:'state',entries:[['query','"s"','']],seed:true,seq:1});
  expect([a,b,c].map(v=>states(v.id).length)).toEqual([2,2,2]);expect(states('phone').at(-1).ack).toBe(1);
  // The other views already hold the slot: only the sender hears, and its acknowledgement keeps its order.
  f.send(b,{op:'state',entries:[['query','"s"','']],seed:true,seq:1});
  expect([a,b,c].map(v=>states(v.id).length)).toEqual([2,3,2]);
  expect(states('tablet').at(-1)).toMatchObject({entries:[],ack:1});
  // An edit still reaches every view, and a later joiner receives it.
  f.send(c,{op:'state',entries:[['query','"s"','Sunday']],seq:2});
  expect([a,b,c].map(v=>states(v.id).at(-1).entries)).toEqual(Array(3).fill([['query','"s"','Sunday']]));
  expect([a,b,c].map(v=>states(v.id).at(-1).ack)).toEqual([undefined,undefined,2]);
  f.join('late');expect(states('late')[0].entries).toEqual([['query','"s"','Sunday']]);
  // A packet with no valid entries is acknowledged the same way.
  f.send(a,{op:'state',entries:[['query',7,'x']],seq:2});
  expect([a,b,c].map(v=>states(v.id).length)).toEqual([4,4,3]);expect(states('phone').at(-1)).toMatchObject({entries:[],ack:2});
  // Authority stays with the first view throughout.
  expect(f.messages.filter(m=>m.event==='authority'&&m.value).map(m=>m.client)).toEqual(['phone']);
});
test('a shared preview joins on signals, without polling, and commits only state it can write',()=>{
  const script=readFileSync(new URL('../tools/shared-state-client.js',import.meta.url),'utf8');
  const sent:any[]=[],commits:string[]=[],timers=new Map<number,{fn:Function,ms:number}>(),writes:any[]=[];
  let listener!:(packet:any)=>void,timerId=0;
  const After:Function[]=[];
  const runtime={After,commit(fn:Function,label:string){commits.push(label);fn();for(const hook of [...After])hook();},conforms:()=>true,W:(slot:any,value:any)=>{slot.n.value=value;writes.push([slot.n.devName,value]);},Store:{},Resources:[]};
  const slot=(name:string,value:any)=>{const read:any=()=>read.n.value;read.n={devName:name,devType:'s',t:'s',value};return read;};
  const context:any={URL,location:{pathname:'/'},document:{baseURI:'http://localhost/.exact/gen/build/'},addEventListener(){},
    setTimeout:(fn:Function,ms:number)=>{timers.set(++timerId,{fn,ms});return timerId;},clearTimeout:(id:number)=>{timers.delete(id);},
    __exactDesignHub:{available:true,send:(packet:any)=>sent.push(packet),listen:(fn:any)=>{listener=fn;}}};
  context.window=context;runInNewContext(script,context);
  const run=(ms:number)=>{const due=[...timers].filter(([,t])=>t.ms===ms);for(const [id,t]of due){timers.delete(id);t.fn();}return due.length;};
  context.__exactDesignInstallRuntime(runtime,{ts(){}});
  expect(sent).toEqual([{op:'project:hello',role:'view',version:'/.exact/gen/build/'}]);
  // Waiting costs one slow fallback timer, not a 1ms poll.
  expect([...timers.values()].map(t=>t.ms)).toEqual([50]);
  // The hub answers before the app has mounted: the join waits for the mount.
  listener({event:'state',entries:[]});
  expect(sent.length).toBe(1);expect([...timers.values()].map(t=>t.ms)).toEqual([50]);
  // The app mounts with a commit; Exact assigns its state when that commit returns.
  runtime.commit(()=>{},'mount');context.exact={state:[[slot('query','')]]};
  expect([...timers.values()].map(t=>t.ms)).toEqual([0]);expect(run(0)).toBe(1);
  expect(sent.at(-1)).toEqual({op:'project:state',entries:[['query','"s"','']],seq:1,seed:true});
  expect(timers.size).toBe(0);expect(commits).toEqual(['mount']);
  // An acknowledgement and an empty packet write nothing, so they commit nothing.
  listener({event:'state',entries:[],ack:1});listener({event:'state',entries:[]});
  expect(commits).toEqual(['mount']);expect(timers.size).toBe(0);
  listener({event:'state',entries:[['query','"s"','Sunday'],['missing','"s"','x']]});
  expect(commits).toEqual(['mount','shared preview state']);expect(writes).toEqual([['query','Sunday']]);
  // Later commits no longer look for the mount.
  runtime.commit(()=>{},'edit');expect(timers.size).toBe(0);
});
test('a shared preview that mounts without a commit still joins, and state queued before it applies once',()=>{
  const script=readFileSync(new URL('../tools/shared-state-client.js',import.meta.url),'utf8');
  const sent:any[]=[],commits:string[]=[],timers=new Map<number,{fn:Function,ms:number}>(),writes:any[]=[];
  let listener!:(packet:any)=>void,timerId=0;
  const After:Function[]=[];
  const runtime={After,commit(fn:Function,label:string){commits.push(label);fn();for(const hook of [...After])hook();},conforms:()=>true,W:(slot:any,value:any)=>{slot.n.value=value;writes.push([slot.n.devName,value]);},Store:{},Resources:[]};
  const slot=(name:string,value:any)=>{const read:any=()=>read.n.value;read.n={devName:name,devType:'s',t:'s',value};return read;};
  const context:any={URL,location:{pathname:'/'},document:{baseURI:'http://localhost/.exact/gen/build/'},addEventListener(){},
    setTimeout:(fn:Function,ms:number)=>{timers.set(++timerId,{fn,ms});return timerId;},clearTimeout:(id:number)=>{timers.delete(id);},
    __exactDesignHub:{available:true,send:(packet:any)=>sent.push(packet),listen:(fn:any)=>{listener=fn;}}};
  context.window=context;runInNewContext(script,context);
  context.__exactDesignInstallRuntime(runtime,{ts(){}});
  context.exact={state:[[slot('query','')]]};
  // Mounted but not yet answered: the fallback keeps waiting, and the hub's answer starts sharing at once.
  for(const [id,t]of [...timers]){timers.delete(id);t.fn();}
  expect(sent.length).toBe(1);expect([...timers.values()].map(t=>t.ms)).toEqual([50]);
  listener({event:'authority',value:true});
  listener({event:'state',entries:[['query','"s"','Sunday']]});
  expect(writes).toEqual([['query','Sunday']]);expect(timers.size).toBe(0);
  expect(commits).toEqual(['shared preview state','shared preview mounted']);
  expect(sent.at(-1)).toMatchObject({op:'project:state',seed:true,seq:1});
});
test('closing a visible screen keeps data authority; losing the engine never replays a mutation',()=>{
  const f=fixture(),a=f.join('phone'),b=f.join('tablet'),engine=f.join('engine','engine');
  f.send(a,{op:'ask',id:'change',source:'edit',args:[],mutation:true});f.leave(a);
  expect(f.executions()).toHaveLength(1);f.reply(engine,true);
  f.send(b,{op:'ask',id:'change-b',source:'edit',args:[],mutation:true});f.leave(engine);
  expect(f.messages.find(m=>m.id==='change-b'&&m.event==='answer').error).toContain('disconnected');
  f.join('new-engine','engine');expect(f.executions()).toHaveLength(2);
});
test('rebuilds reject outstanding writes, reload the engine, and refuse retired builds',()=>{
  const f=fixture(),a=f.join('phone'),engine=f.join('engine','engine');
  f.send(a,{op:'ask',id:'change',source:'edit',args:[],mutation:true});
  const b=f.join('tablet','view','v2');
  expect(f.messages.find(m=>m.id==='change'&&m.event==='answer').error).toContain('rebuilt');
  expect(f.messages.some(m=>m.client==='engine'&&m.event==='reload')).toBe(true);
  f.join('old-late','view','v1');f.send(a,{op:'ask',id:'old',source:'notes',args:[]});
  expect(f.messages.find(m=>m.id==='old'&&m.event==='answer').error).toContain('older build');
  const replacement=f.join('engine2','engine','v2');f.send(b,{op:'ask',id:'new',source:'notes',args:[]});
  expect(f.executions().at(-1).client).toBe('engine2');f.reply(replacement,[]);
});
test('undoing an edit brings an earlier build back, and its late pages stay refused',()=>{
  const f=fixture(),view=(id:string,version:string,loaded:number)=>{const client={id};f.clients.set(id,client);f.hub.receive(client,{op:'project:hello',role:'view',version,loaded});return client;};
  view('before','v1',10);view('edited','v2',20);
  const late=view('late','v1',15);f.send(late,{op:'ask',id:'late',source:'notes',args:[]});
  expect(f.messages.find(m=>m.id==='late').error).toContain('older build');
  const undone=view('undone','v1',30);f.join('engine','engine','v1');f.send(undone,{op:'ask',id:'undone',source:'notes',args:[]});
  expect(f.executions().at(-1).source).toBe('notes');
  const stale=view('stale','v2',25);f.send(stale,{op:'ask',id:'stale',source:'notes',args:[]});
  expect(f.messages.find(m=>m.id==='stale').error).toContain('older build');
});
test('an earlier build shown for comparison reads shared data and changes nothing',()=>{
  const f=fixture();f.join('phone','view','v2');f.join('engine','engine','v2');
  const before=f.join('before','guest','v1');f.send(before,{op:'ask',id:'read',source:'notes',args:[]});
  expect(f.executions().at(-1).source).toBe('notes');
  f.send(before,{op:'ask',id:'write',source:'edit',args:[],mutation:true});
  expect(f.executions()).toHaveLength(1);expect(f.messages.find(m=>m.id==='write').error).toContain('cannot change data');
  f.send(before,{op:'state',entries:[['query','"s"','x']],seq:1});
  expect(f.messages.filter(m=>m.client==='phone'&&m.event==='state').at(-1).entries).toEqual([]);
});
test('unknown runtime bundles are left unchanged',()=>{expect(sharedRuntime('globalThis.exact={ready:true}')).toBeNull();});

const chunk='var rt=wrap({AGENT_ADMITTED:()=>!0,After:()=>after,Store:()=>store,W:()=>write,commit:()=>commit,conforms:()=>conforms,useSchedule:()=>schedule});const schedule=s=>{scheduler=s};scheduler?.gates();export{rt as r};';
test('split runtime adaptation gates scheduled work to the elected preview',()=>{
  const adapted=sharedRuntimeChunk(chunk)!;
  expect(adapted).not.toBeNull();
  const run=new Function('globalThis','wrap','scheduler','after','store','write','commit','conforms',adapted.replace('export{rt as r};',''));
  let calls=0;const scheduler={gates:()=>calls++};
  for(const state of [{},{__exactDesignShared:true},{__exactDesignShared:true,__exactDesignAuthority:true}])run(state,()=>({}),scheduler);
  expect(calls).toBe(2);
});
test('split bundles install sharing before the app mounts with either TypeScript layout',async()=>{
  const head='import{x}from"./rt-hash.js";';
  const inline=head+'function install(data){data.ts=answer,data.tool=tool}install(data);globalThis.exact={ready:true,data:data,state:mount()};';
  const separate=head+'import{t as install}from"./ts-data-hash.js";install(data,!1,()=>import(`./native-hash.js`)),globalThis.exact={ready:true,data:data,state:mount()};';
  for(const source of [inline,separate]){
    const adapted=await sharedBundle(source,async path=>path.includes('ts-data')?'data.ts=answer,data.tool=tool':chunk);
    expect(adapted).not.toBeNull();
    const events:string[]=[];const data:any={};
    const executable=adapted!.replace(/import\{[^}]+\}from[^;]+;/g,'');
    const run=new Function('__exactDesignRuntime','globalThis','data','answer','tool','mount','install',executable);
    run({}, {__exactDesignInstallRuntime:(_rt:any,d:any)=>{expect(d.ts).toBeDefined();events.push('share');}},data,()=>{},()=>{},()=>events.push('mount'),(d:any)=>{d.ts=()=>{};});
    expect(events).toEqual(['share','mount']);
  }
});
test('split bundles refuse unknown runtime or ambiguous TypeScript installers',async()=>{
  const entry='import{x}from"./rt-hash.js";data.ts=answer,globalThis.exact={ready:true,data:data,state:mount()};';
  expect(await sharedBundle(entry,async()=>chunk.replace('Store:','Unknown:'))).toBeNull();
  expect(await sharedBundle(entry+'other.ts=answer,next()',async()=>chunk)).toBeNull();
  expect(sharedRuntimeChunk(chunk.replace('scheduler?.gates()','scheduler.tick()'))).toBeNull();
});

test('a replacement engine hydrates prior reads before accepting queued writes',()=>{
  const f=fixture(),view=f.join('phone'),engine=f.join('engine','engine');
  f.send(view,{op:'ask',id:'read',source:'notes',args:[]});f.reply(engine,['saved']);f.leave(engine);
  f.send(view,{op:'ask',id:'write',source:'edit',args:[],mutation:true});const replacement=f.join('replacement','engine');
  expect(f.executions().at(-1).source).toBe('notes');f.reply(replacement,['saved']);
  expect(f.executions().at(-1).source).toBe('edit');f.reply(replacement,true);
});

// The pinned SDK's frame sampler, as its minified `frames-*.js` chunk shapes the loop: an activity hook starts a
// requestAnimationFrame loop that continues while an animation runs.
const sampler='function t({log:n}){let h=0,_=-1/0,c={segments:0},g=null,u,f;let x=()=>document.getAnimations?.().some(e=>e.playState===`running`);function S(e){if(h=0,g=e,document.visibilityState!==`visible`||performance.now()-_>500&&!x())return C();h=requestAnimationFrame(S)}function C(){cancelAnimationFrame(h),h=0,g=null}function w(e){e?.exactFlowCapture||(_=performance.now(),!h&&document.visibilityState===`visible`&&(c.segments++,g=null,u=1/0,f=[],h=requestAnimationFrame(S)))}addEventListener(`keydown`,e=>{e.exactFlowCapture||e.altKey&&n(`trace`)},!0);return w(),{activity:w,lifetime:c}}export{t as createFrameSampler};';
test('canvas previews never start the development frame sampler; other pages keep it',()=>{
  const adapted=quietFrameSampler(sampler)!;
  expect(adapted).not.toBeNull();
  const start=(source:string,canvas:boolean|undefined)=>{
    let frames=0,reads=0;const queue:Function[]=[];
    const create=new Function('globalThis','document','performance','requestAnimationFrame','cancelAnimationFrame','addEventListener',source.replace('export{t as createFrameSampler};','return t;'))(
      {__exactDesignCanvas:canvas},{visibilityState:'visible',getAnimations:()=>{reads++;return [{playState:'running'}];}},{now:()=>1e6},(fn:Function)=>{frames++;queue.push(fn);return frames;},()=>{},()=>{});
    const made=create({log:()=>{}});
    // An endless animation keeps the unadapted loop alive for as long as frames arrive.
    for(let i=0;i<5&&queue.length;i++)queue.shift()!(i*16);
    made.activity();
    return {frames,reads,segments:made.lifetime.segments};
  };
  expect(start(sampler,true).frames).toBeGreaterThan(5);
  expect(start(adapted,true)).toEqual({frames:0,reads:0,segments:0});
  // Full-screen Preview (`__ed_canvas=0`) and pages without the canvas client sample as the SDK wrote it.
  expect(start(adapted,false)).toEqual(start(sampler,false));
  expect(start(adapted,undefined)).toEqual(start(sampler,undefined));
  expect(start(adapted,false).frames).toBeGreaterThan(5);
});
test('unknown or ambiguous frame sampler chunks are served unchanged',()=>{
  expect(quietFrameSampler('export const frames=1;')).toBeNull();
  // The SDK's readable source, a renamed hook body, a second hook, and an already adapted chunk all fail closed.
  expect(quietFrameSampler('export function createFrameSampler(){function activity(event){if(event?.exactFlowCapture)return;raf=requestAnimationFrame(tick);}}')).toBeNull();
  expect(quietFrameSampler(sampler.replace('h=requestAnimationFrame(S)))}','h=schedule(S)))}'))).toBeNull();
  expect(quietFrameSampler(sampler+sampler)).toBeNull();
  expect(quietFrameSampler(quietFrameSampler(sampler)!)).toBeNull();
});
test('previews without Web Locks get page-scoped locks with the same rules',async()=>{
  const script=readFileSync(new URL('../tools/web-locks-client.js',import.meta.url),'utf8');
  const own={},secure:any={locks:own};runInNewContext(script,{navigator:secure});expect(secure.locks).toBe(own);
  const navigator:any={};runInNewContext(script,{navigator});const {locks}=navigator;
  const order:string[]=[],gates:Record<string,Function>={};
  const hold=(id:string,options:any={})=>locks.request('file',options,()=>{order.push(id);return new Promise(done=>{gates[id]=()=>done(id);});});
  const tick=()=>new Promise(r=>setTimeout(r));
  // Readers share; a writer waits for them, and a later reader waits behind the writer.
  const first=hold('read-1',{mode:'shared'}),second=hold('read-2',{mode:'shared'}),write=hold('write'),late=hold('read-3',{mode:'shared'});
  expect(order).toEqual(['read-1','read-2']);
  expect((await locks.query()).pending).toEqual([{name:'file',mode:'exclusive'},{name:'file',mode:'shared'}]);
  expect(await locks.request('file',{ifAvailable:true},(lock:any)=>lock)).toBeNull();
  expect(await locks.request('other',(lock:any)=>lock.name)).toBe('other');
  const abort=new AbortController(),cancelled=hold('cancelled',{signal:abort.signal});abort.abort(new Error('stopped'));
  expect(await cancelled.catch((error:Error)=>error.message)).toBe('stopped');
  gates['read-1']();gates['read-2']();expect(await Promise.all([first,second])).toEqual(['read-1','read-2']);await tick();
  expect(order).toEqual(['read-1','read-2','write']);
  gates.write();await write;await tick();expect(order.at(-1)).toBe('read-3');gates['read-3']();await late;
  // A failed operation releases its lock.
  expect(await locks.request('file',()=>{throw new Error('failed');}).catch((error:Error)=>error.message)).toBe('failed');
  expect((await locks.query()).held).toEqual([]);
});
