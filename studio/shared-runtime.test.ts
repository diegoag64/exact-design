import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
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
