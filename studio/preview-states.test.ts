import {test,expect} from 'bun:test';
import {runInNewContext} from 'node:vm';
import {ElementBridge} from '../tools/element-bridge';
import {previewState,stateScript} from '../tools/preview-states';
const signedIn={id:'signed-in',store:{'session.token':'fixture-token','session.server':'https://api.test'},fetch:[
  {prefix:'https://api.test/rpc/me',status:200,body:{name:'Ada'}},
  {prefix:'https://api.test/rpc/notes',method:'post',status:503,headers:{'Retry-After':'1'},body:'Busy',afterMs:20},
]};

test('invalid preview states are refused with the reason the SDK would give',()=>{
  const answer=(fields:Record<string,unknown>)=>()=>previewState({id:'state',fetch:[{prefix:'https://api.test/',status:200,...fields}]});
  expect(()=>previewState({id:'Signed In'})).toThrow('lowercase letters');
  expect(answer({status:302})).toThrow('not a redirect');
  expect(answer({headers:{'set-cookie':'a=1'}})).toThrow('invalid header');
  expect(answer({prefix:'https://api.test/\tx'})).toThrow('without tabs');
  expect(answer({status:204,body:'x'})).toThrow('takes no body');
  expect(answer({body:'x'.repeat(64*1024+1)})).toThrow('over 64 KiB');
  expect(()=>previewState({id:'big',fetch:Array.from({length:8},(_,i)=>({prefix:`https://api.test/${i}`,status:200,body:'x'.repeat(9000)}))})).toThrow('over 60 KiB');
  expect(()=>previewState({id:'state',store:{token:7}})).toThrow('must be a string');
  const bridge=new ElementBridge('http://127.0.0.1:1');
  try{
    bridge.setPreviewStates([signedIn]);
    expect(()=>bridge.setPreviewStates([signedIn,{id:'bad',fetch:[{prefix:'',status:200}]}])).toThrow('URL prefix');
    expect(()=>bridge.setPreviewStates([signedIn,signedIn])).toThrow('unique');
    expect([...bridge.states.keys()]).toEqual(['signed-in']);
  }finally{bridge.server.stop(true);}
});

test('fixture frames isolate local storage and intercept only matching requests',async()=>{
  const script=stateScript(previewState({...signedIn,fetch:[...signedIn.fetch,{prefix:'https://blocked.test/',fail:true}]}))
    .replace(/^<script[^>]*>|<\/script>$/g,'');
  const context:any={URL,Response,location:{href:'https://api.test/'},document:{readyState:'loading',
    createElement:()=>({setAttribute(){}}),documentElement:{append(){}}},addEventListener(){},setTimeout:(fn:Function,ms:number)=>ms<1000&&fn(),
    fetch:async()=>new Response('live')};
  context.window=context;
  runInNewContext(script,context);
  expect(context.localStorage.getItem('session.token')).toBe('fixture-token');
  expect(await (await context.fetch('/rpc/me')).json()).toEqual({name:'Ada'});
  expect(await (await context.fetch('/rpc/notes')).text()).toBe('live');
  expect((await context.fetch('/rpc/notes',{method:'post'})).status).toBe(503);
  await expect(context.fetch('https://blocked.test/')).rejects.toThrow('blocked');
});

test('opt-in fixture fetch policy blocks unmatched operations before network dispatch',async()=>{
  expect(()=>previewState({id:'library',blockUnmatchedFetch:'true'})).toThrow('boolean');
  const state=previewState({...signedIn,blockUnmatchedFetch:true});
  const requests:string[]=[];
  const context:any={URL,Response,location:new URL('http://localhost:1234/'),document:{readyState:'loading',
    createElement:()=>({setAttribute(){}}),documentElement:{append(){}}},addEventListener(){},setTimeout(){},
    fetch:async(url:string)=>{requests.push(url);return new Response('live');}};
  context.window=context;
  runInNewContext(stateScript(state,undefined,['/motion.wasm','/regions/songs.js','/world.json','/icons/x.svg']).replace(/^<script[^>]*>|<\/script>$/g,''),context);
  expect(await (await context.fetch('https://api.test/rpc/me')).json()).toEqual({name:'Ada'});
  await expect(context.fetch('/device/send',{method:'POST'})).rejects.toThrow('blocked');
  await expect(context.fetch(new Request('https://device.test/songs',{method:'DELETE'}))).rejects.toThrow('blocked');
  await expect(context.fetch('https://device.test/__exact_design/tree',{method:'POST'})).rejects.toThrow('blocked');
  await context.fetch('/__exact_design/feedback',{method:'POST'});
  for(const path of ['/motion.wasm','/regions/songs.js','/world.json','/icons/x.svg'])await context.fetch(path);
  await context.fetch('/motion.wasm',{method:'HEAD'});
  await expect(context.fetch('/motion.wasm',{method:'POST'})).rejects.toThrow('blocked');
  await expect(context.fetch('https://device.test/motion.wasm')).rejects.toThrow('blocked');
  await expect(context.fetch('/device/inventory.json')).rejects.toThrow('blocked');
  expect(requests).toEqual(['/__exact_design/feedback','/motion.wasm','/regions/songs.js','/world.json','/icons/x.svg','/motion.wasm']);
});

test('nested fixture drafts resolve theme colors using the root inspection endpoint',async()=>{
  const source=await Bun.file(new URL('../tools/design-preview-client.js',import.meta.url)).text();
  const sheet={dataset:{},textContent:''};
  const context:any={URL,Response,location:new URL('http://localhost:1234/chat/7'),exact:{plan:'test'},
    document:{readyState:'loading',head:{append(){}},documentElement:{append(){}},getElementById(){},querySelectorAll(){return [];},
      createElement:(tag:string)=>tag==='style'?Object.assign(sheet,{setAttribute(){}}):{style:{setProperty(){},getPropertyValue(){return '';}}}},
    CSS:{supports:(_:string,value:string)=>value.startsWith('#')},MutationObserver:class{observe(){}},AbortSignal,addEventListener(){},setTimeout(){},setInterval(){},
    fetch:async(url:string)=>{expect(url).toBe('/dev-inspect.json');return Response.json({plan:'test',tokens:{ember:['#e8461f']}});}};
  context.window=context;
  runInNewContext(stateScript(previewState({id:'chat',blockUnmatchedFetch:true})).replace(/^<script[^>]*>|<\/script>$/g,''),context);
  const preview=runInNewContext(source.replace('export function','function')+';designPreview()',context);
  await preview.apply([{plan:'test',property:'color',site:5,value:'ember'}]);
  expect(sheet.textContent).toContain('color:#e8461f!important');
});

test('only live Ember frames join the shared form controls channel',async()=>{
  const bridge=await Bun.file(new URL('../exact3/published-preview.js',import.meta.url)).text();
  const plan=crypto.randomUUID();
  function connect(fixture:boolean){
    const location=new URL('http://localhost/add?__ed_frame=food'+(fixture?'&__ed_state=signed-in':''));
    const root:any={location,URL,URLSearchParams,crypto,BroadcastChannel,history:{replaceState(){}},
      document:{currentScript:{dataset:{plan}},createElement:()=>({setAttribute(){}}),documentElement:{append(){}}},
      addEventListener(){},setInterval(){},setTimeout(){}};
    root.window=root;
    if(fixture)runInNewContext(stateScript(previewState(signedIn)).replace(/^<script[^>]*>|<\/script>$/g,''),root);
    runInNewContext(bridge,root);
    return root.exact.connectControls(()=>{});
  }
  const live=connect(false),fixture=connect(true);
  try{
    expect(live).toBeDefined();
    expect(fixture).toBeUndefined();
  }finally{live?.destroy();fixture?.destroy();}
});

test('built-in previews signal readiness only on the editor port, regardless of load order',()=>{
  const origin='http://127.0.0.1:5273';
  const script=stateScript(previewState(signedIn),origin).replace(/^<script[^>]*>|<\/script>$/g,'');
  for(const early of [true,false]){
    const parent={},messages:string[]=[];
    let show!:Function,connect!:Function;
    const root={parent,document:{readyState:'loading',createElement:()=>({setAttribute(){},remove(){}}),documentElement:{append(){}}},
      addEventListener:(type:string,fn:Function)=>{if(type==='message')connect=fn;},
      setTimeout:(fn:Function,ms:number)=>{if(ms===4000)show=fn;},clearTimeout(){}};
    runInNewContext(script,Object.assign(root,{window:root}));
    const packet={source:parent,origin,data:'exact-preview-connect',ports:[{postMessage:(value:string)=>messages.push(value)}]};
    if(early)show();
    connect({...packet,source:{}});
    connect({...packet,origin:'http://127.0.0.1:9999'});
    connect({...packet,data:'other'});
    connect({...packet,ports:[]});
    expect(messages).toEqual([]);
    connect(packet);
    if(!early){expect(messages).toEqual([]);show();}
    show();
    expect(messages).toEqual(['exact-design:preview-shown']);
  }
});

const compiled=(steps:object[][])=>async()=>JSON.stringify({tests:steps.map((s,i)=>({name:`t${i}`,steps:s})),properties:[]});
async function appDir(files:Record<string,string>){
  const {mkdtemp,writeFile}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
  const dir=await mkdtemp(join(tmpdir(),'exact-design-states-'));
  for(const [name,text] of Object.entries(files))await writeFile(join(dir,name),text);
  return dir;
}

test('the leading lines of a test file become shared answers, including ones a test overrides',async()=>{
  const {leadingAnswers}=await import('../tools/app-states');
  const dir=await appDir({'app.test.contract':'size 100x100\nfail fetch "http://127.0.0.1"\nanswer fetch "https://api.test/me" with 200 {}\nanswer fetch "https://api.test/notes" with 200 []\n\ntest "one"\n  tap "x"\n'});
  const ok={status:200,headers:{'content-type':'application/json'},body:'{}'};
  const answers=await leadingAnswers(dir,'app.test.contract',compiled([
    [{op:'size',line:1},{op:'fail-fetch',prefix:'http://127.0.0.1',times:null,line:2},{op:'answer-fetch',prefix:'https://api.test/me',response:ok,line:3},{op:'answer-fetch',prefix:'https://api.test/notes',response:{...ok,body:'[]'},line:4},{op:'tap',line:7}],
    // This test answers /me itself, so the compiler leaves out the shared line.
    [{op:'size',line:1},{op:'fail-fetch',prefix:'http://127.0.0.1',times:null,line:2},{op:'answer-fetch',prefix:'https://api.test/notes',response:{...ok,body:'[]'},line:4},{op:'answer-fetch',prefix:'https://api.test/me',response:{...ok,status:401},line:9}],
  ]));
  expect(answers).toEqual([{prefix:'http://127.0.0.1',fail:true},{prefix:'https://api.test/me',...ok},{prefix:'https://api.test/notes',...ok,body:'[]'}]);
  await expect(leadingAnswers(dir,'../outside.contract',compiled([]))).rejects.toThrow('inside the app folder');
});

test('preview-states.json merges shared answers and store into each state and names its screens',async()=>{
  const {readStates}=await import('../tools/app-states');
  const dir=await appDir({'app.test.contract':'answer fetch "https://api.test/me" with 200 {"name":"Ada"}\ntest "t"\n','preview-states.json':JSON.stringify({
    fixtures:'app.test.contract',
    fetch:[{prefix:'https://api.test/notes',status:200,body:[{id:7}]}],
    store:{'session.token':'t1','session.server':'https://api.test'},
    states:[
      {id:'note',name:'Note seven',route:'/notes/7?view=full',fetch:[{prefix:'https://api.test/notes',status:200,body:[]}]},
      {id:'signed-out',name:'Signed out',route:'/',store:{'session.token':null},fetch:[{prefix:'https://api.test/me',fail:true}]},
    ]})});
  const run=compiled([[{op:'answer-fetch',prefix:'https://api.test/me',response:{status:200,headers:{'content-type':'application/json'},body:'{"name":"Ada"}'},line:1}]]);
  const {states,screens,testData}=await readStates(dir,run);
  expect(screens).toEqual([
    {name:'Note seven',route:'/notes/7?view=full&__ed_state=note',path:'/notes/7?view=full',state:'note'},
    {name:'Signed out',route:'/?__ed_state=signed-out',path:'/',state:'signed-out'},
  ]);
  expect(states[0].fetch.map(f=>[f.prefix,f.body])).toEqual([['https://api.test/me','{"name":"Ada"}'],['https://api.test/notes','[]']]);
  expect(states[0].store).toEqual({'session.token':'t1','session.server':'https://api.test'});
  expect(states[1].fetch).toEqual([{prefix:'https://api.test/notes',status:200,headers:{'content-type':'application/json'},body:'[{"id":7}]'},{prefix:'https://api.test/me',fail:true}]);
  expect(states[1].store).toEqual({'session.server':'https://api.test'});
  // The review of the data: where each shared entry comes from, and only what each state declares itself.
  expect(testData.fixtures).toBe('app.test.contract');
  expect(testData.answers.map(a=>[a.prefix,a.source,a.body])).toEqual([['https://api.test/me','fixtures','{"name":"Ada"}'],['https://api.test/notes','shared','[{"id":7}]']]);
  expect(testData.store).toEqual([{key:'session.token',value:'t1',replaces:false},{key:'session.server',value:'https://api.test',replaces:false}]);
  expect(testData.states.note).toEqual({answers:[{method:'',prefix:'https://api.test/notes',status:200,fail:false,body:'[]',source:'state',replaces:true}],store:[],removed:[]});
  expect(testData.states['signed-out']).toEqual({answers:[{method:'',prefix:'https://api.test/me',status:0,fail:true,body:'',source:'state',replaces:true}],store:[],removed:['session.token']});

  const invalid=async(body:unknown)=>{const d=await appDir({'preview-states.json':JSON.stringify(body)});return readStates(d,run).catch((e:Error)=>e.message);};
  expect(await invalid({states:[{id:'a',name:'A',route:'/chat/:id'}]})).toContain('concrete route');
  expect(await invalid({states:[{id:'a',name:'A',route:'/'},{id:'a',name:'B',route:'/b'}]})).toContain('unique');
  expect(await invalid({states:[{id:'a',route:'/'}]})).toContain('needs a name');
  expect(await invalid({})).toContain('"states" list');
  expect(await readStates(await appDir({}),run)).toEqual({states:[],screens:[],testData:{fixtures:'',answers:[],store:[],states:{}},error:''});
});

test('a state reports the answers and store values it adds, replaces and removes, with long bodies cut',async()=>{
  const {readStates}=await import('../tools/app-states');
  const dir=await appDir({'app.test.contract':'answer fetch "https://api.test/me" with 200 {}\ntest "t"\n','preview-states.json':JSON.stringify({
    fixtures:'app.test.contract',
    fetch:[{prefix:'https://api.test/me',status:200,body:{name:'Grace'}},{prefix:'https://api.test/log',method:'post',status:204}],
    store:{theme:'dark'},
    states:[{id:'busy',name:'Busy',route:'/',store:{theme:'light',draft:'x',missing:null},fetch:[
      {prefix:'https://api.test/feed',status:503,body:'x'.repeat(400)},{prefix:'https://api.test/log',method:'POST',status:500,body:'no'},{prefix:'https://cdn.test',fail:true}]}]})});
  const {testData}=await readStates(dir,compiled([[{op:'answer-fetch',prefix:'https://api.test/me',response:{status:200,headers:{},body:'{}'},line:1}]]));
  // A top-level answer replaces the test file's answer for the same prefix, and says so.
  expect(testData.answers.map(a=>[a.method,a.prefix,a.source,a.replaces])).toEqual([['','https://api.test/me','shared',true],['POST','https://api.test/log','shared',false]]);
  const busy=testData.states.busy;
  expect(busy.answers.map(a=>[a.method,a.prefix,a.status,a.fail,a.replaces,a.body.length])).toEqual([
    ['','https://api.test/feed',503,false,false,160],['POST','https://api.test/log',500,false,true,2],['','https://cdn.test',0,true,false,0]]);
  expect(busy.store).toEqual([{key:'theme',value:'light',replaces:true},{key:'draft',value:'x',replaces:false}]);
  // Removing a value the shared store never had changes nothing, so it is not reported.
  expect(busy.removed).toEqual([]);
});

test('discovery lists each state with its own changes, and the shared data once',async()=>{
  const {readStates}=await import('../tools/app-states'),{discovered}=await import('../tools/discovery-server');
  const dir=await appDir({'preview-states.json':JSON.stringify({store:{token:'t'},fetch:[{prefix:'https://api.test/me',status:200,body:{}}],
    states:[{id:'home',name:'Home',route:'/'},{id:'out',name:'Signed out',route:'/',store:{token:null}}]})});
  const body=discovered([{name:'Home',route:'/',dynamic:false,state:'',path:'/'}],await readStates(dir));
  expect(body.routes.map((r:any)=>[r.route,r.state,r.changes?.removed])).toEqual([['/','',undefined],['/?__ed_state=home','home',[]],['/?__ed_state=out','out',['token']]]);
  expect(body.testData).toEqual({fixtures:'',answers:[{method:'',prefix:'https://api.test/me',status:200,fail:false,body:'{}',source:'shared',replaces:false}],store:[{key:'token',value:'t',replaces:false}]});
});

test('the Test data tab groups shared data by file and server, and words each state\'s changes',async()=>{
  const {testDataView,splitPrefix}=await import('./test-data');
  const answer=(prefix:string,fields:object={})=>({method:'',prefix,status:200,fail:false,body:'{"ok":true}',source:'fixtures',replaces:false,...fields});
  const view=testDataView({fixtures:'app.test.contract',store:[{key:'session.token',value:'t1'}],answers:[
    answer('http://127.0.0.1',{fail:true,status:0,body:''}),answer('https://api.test/me'),answer('https://api.test/notes',{method:'POST',status:201}),
    answer('https://api.test/routines',{source:'shared'}),answer('https://cdn.test',{source:'shared',status:404,body:''}),
  ]},[
    {route:'/',state:''},
    {route:'/?__ed_state=inbox',state:'inbox',changes:{answers:[],store:[],removed:[]}},
    {route:'/?__ed_state=empty',state:'empty',changes:{answers:[answer('https://api.test/notes',{source:'state',replaces:true,body:'[]'}),answer('https://api.test/new',{source:'state',status:503,body:''}),answer('https://ads.test',{source:'state',fail:true,body:''})],
      store:[{key:'session.token',value:'t2',replaces:true},{key:'draft',value:'x',replaces:false}],removed:['session.server']}},
  ]);
  expect(view.shared.summary).toBe('4 answers · 1 blocked address · 1 store value');
  expect(view.shared.files).toBe('preview-states.json or app.test.contract');
  expect(view.shared.groups.map(g=>[g.kind,g.title,g.origin,g.source,g.lines.map(l=>[l.target,l.detail])])).toEqual([
    ['store','Store values','','preview-states.json',[['session.token','t1']]],
    ['answers','Answers','https://api.test','app.test.contract',[['/me','200'],['POST /notes','201']]],
    ['answers','Answers','https://api.test','preview-states.json',[['/routines','200']]],
    ['answers','Answers','https://cdn.test','preview-states.json',[['Every request','404']]],
    ['blocked','Blocked on purpose','','app.test.contract',[['http://127.0.0.1','']]],
  ]);
  // A refused prefix reads as intended, and names its file.
  const blocked=view.shared.groups[4];
  expect(blocked.note).toContain('refused, so the screen never reaches a real server');
  expect(blocked.lines[0]).toMatchObject({icon:'unplug',tip:'http://127.0.0.1 · Blocked on purpose · Requests to this address are refused, so the screen never reaches a real server there · From app.test.contract'});
  expect(view.shared.groups[1].lines[1].tip).toBe('https://api.test/notes · Answers POST requests with 201 Created · Body {"ok":true} · From app.test.contract');

  expect([...view.changes.keys()]).toEqual(['/?__ed_state=inbox','/?__ed_state=empty']);
  expect(view.changes.get('/?__ed_state=inbox')).toEqual([]);
  expect(view.changes.get('/?__ed_state=empty')!.map(l=>[l.icon,l.label,l.target,l.detail])).toEqual([
    ['git-compare','Replaces the answer for','https://api.test/notes','200 OK · []'],
    ['plus','Answers','https://api.test/new','503 Service Unavailable'],
    ['unplug','Blocks','https://ads.test','Refused on purpose'],
    ['git-compare','Replaces the value of','session.token','t2'],
    ['plus','Stores','draft','x'],
    ['minus','Starts without','session.server',''],
  ]);
  // Without a test file or shared data there is one file to edit and nothing to list; a missing report is the same.
  expect(view.shared.reported).toBe(true);
  expect(testDataView({answers:[],store:[]},[]).shared).toEqual({reported:true,summary:'',files:'preview-states.json',groups:[]});
  // A helper older than the studio sends no report: the tab then shows a notice instead of empty lists.
  expect(testDataView(undefined,undefined)).toEqual({shared:{reported:false,summary:'',files:'preview-states.json',groups:[]},changes:new Map()});
  expect(splitPrefix('https://api.test/rpc/me')).toEqual({origin:'https://api.test',path:'/rpc/me'});
  expect(splitPrefix('/rpc/me')).toEqual({origin:'',path:'/rpc/me'});
});

test('only a registered folder whose app matches the project manifest is read',async()=>{
  const {appFolder,previewStatesFor}=await import('../tools/app-states');
  const app=JSON.stringify({name:'Notes',protocol_handlers:[{protocol:'web+notes',url:'/open?u=%s'}]});
  const notes=await appDir({'app.json':app,'preview-states.json':JSON.stringify({states:[{id:'home',name:'Home',route:'/'}]})});
  const other=await appDir({'app.json':JSON.stringify({name:'Other'})});
  const request=(async()=>Response.json({name:'Notes',protocol_handlers:[{url:'/open?u=%s',protocol:'web+notes'}]})) as unknown as typeof fetch;
  const {realpath}=await import('node:fs/promises');
  expect(await appFolder('http://127.0.0.1:1',{apps:[other,notes],request})).toBe(await realpath(notes));
  expect(await appFolder('http://127.0.0.1:1',{apps:[notes,notes+'/'],request})).toBe(await realpath(notes));
  expect(await appFolder('http://127.0.0.1:1',{apps:[other],request})).toBeNull();
  const copy=await appDir({'app.json':app});
  expect(await appFolder('http://127.0.0.1:1',{apps:[notes,copy],request})).toBeNull();
  const found=await previewStatesFor('http://127.0.0.1:1',{apps:[notes],request});
  expect(found.screens.map(s=>s.route)).toEqual(['/?__ed_state=home']);
  expect(found.notice).toBeUndefined();
  const external=await appDir({'app.json':app,'preview-states.json':JSON.stringify({
    blockUnmatchedFetch:true,states:[{id:'home',name:'Home',route:'/'}]})});
  const limited=await previewStatesFor('http://127.0.0.1:1',{apps:[external],request});
  expect(limited.notice).toContain('no asset list');
  expect(limited.error).toBe('');
  expect(limited.screens).toEqual(found.screens);
  expect(limited.states[0].blockUnmatchedFetch).toBe(true);
  const broken=await appDir({'app.json':app,'preview-states.json':'{'});
  expect((await previewStatesFor('http://127.0.0.1:1',{apps:[broken],request})).error).toBe('preview-states.json is not valid JSON.');
});

test('discovered states keep their readable path, and frames compare routes without Studio parameters',async()=>{
  const {parseRoutes}=await import('./discovery');
  const {previewPath}=await import('../tools/preview-screens');
  expect(parseRoutes({routes:[
    {name:'noteDetail',pattern:'/notes/:id'},
    {name:'Note seven: full',pattern:'/notes/7?__ed_state=note',state:'note',path:'/notes/7'},
    {name:'sneaky',pattern:'/x',path:'/elsewhere'},
  ]})).toEqual([
    {name:'Note Detail',route:'/notes/:id',dynamic:true,state:'',path:'/notes/:id'},
    {name:'Note seven: full',route:'/notes/7?__ed_state=note',dynamic:false,state:'note',path:'/notes/7'},
    {name:'Sneaky',route:'/x',dynamic:false,state:'',path:'/x'},
  ]);
  expect(previewPath('http://127.0.0.1:9/notes/7?__ed_state=note&__ed_frame=f')).toBe('/notes/7?__ed_state=note');
  expect(previewPath('http://127.0.0.1:9/notes/7?agent=1&storage=mine')).toBe('/notes/7?agent=1&storage=mine');
});

test('a frame asking for a state the bridge lacks reloads the states once before refusing',async()=>{
  const app=Bun.serve({hostname:'127.0.0.1',port:0,fetch:()=>new Response('<p>app</p>',{headers:{'content-type':'text/html'}})}),bridge=new ElementBridge(app.url.origin);
  let loads=0;bridge.stateLoader=async()=>{loads++;return [signedIn];};
  try{
    const launch=await fetch(bridge.origin+'/?__ed_state=signed-in',{redirect:'manual'});
    expect(launch.status).toBe(200);expect(loads).toBe(1);
    expect((await fetch(bridge.origin+'/?__ed_state=nope')).status).toBe(404);
    expect(loads).toBe(1);
    bridge.stateLoader=async()=>{throw new Error('unreadable');};
    (bridge as any).stateLoadedAt=0;
    expect((await fetch(bridge.origin+'/?__ed_state=nope')).status).toBe(404);
    expect([...bridge.states.keys()]).toEqual(['signed-in']);
  }finally{bridge.server.stop(true);app.stop(true);}
});

test('plain routes a preview state opens are left out of setup and Add all',async()=>{
  const {coveredRoutes,parseRoutes}=await import('./discovery');
  const routes=parseRoutes({routes:[
    {name:'inbox',pattern:'/'},{name:'settings',pattern:'/settings'},{name:'help',pattern:'/help'},{name:'chat',pattern:'/chat/:id'},
    {name:'Inbox',pattern:'/?__ed_state=inbox',state:'inbox',path:'/'},
    {name:'Settings, wide',pattern:'/settings?tab=all&__ed_state=wide',state:'wide',path:'/settings?tab=all'},
    {name:'Chat',pattern:'/chat/7?__ed_state=chat',state:'chat',path:'/chat/7'},
  ]});
  expect([...coveredRoutes(routes)]).toEqual(['/','/settings']);
});

test('preview fixtures use the pinned compiler and normalize response headers',async()=>{
  const {leadingAnswers}=await import('../tools/app-states');
  const dir=await appDir({'app.test.contract':'answer fetch "https://api.test/me" with 200 {}\ntest "test"\n  tap "x"\n'});
  const [answer]=await leadingAnswers(dir,'app.test.contract');
  expect(answer.headers).toEqual({'content-type':'application/json'});
});
