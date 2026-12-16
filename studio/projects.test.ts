import {createStudioService} from './studio-service';
import {test,expect,afterEach,beforeAll,afterAll} from 'bun:test';
import {ProjectStore,resolveConnection,projectFiles,REGISTRY_FILE,type ProjectRecord,type LiveApp} from './projects';
import {createWorkspace} from './workspace';

// Two apps, each identified by its folder, never by its port.
const LUMEN='app-'+'a'.repeat(24),TIDE='app-'+'b'.repeat(24);
type App={identity:string;name:string;statesAvailable?:boolean;notice?:string;routes:{name:string;route:string;state?:string;path?:string}[]};
const lumen:App={identity:LUMEN,name:'Lumen',routes:[{name:'Home',route:'/'},{name:'Activity',route:'/activity'}]};
const tide:App={identity:TIDE,name:'Tide',routes:[{name:'Spending',route:'/spending'},{name:'Savings',route:'/savings'}]};

function disk(){
  const files=new Map<string,string>();
  const fs:any={
    readFile:async(p:string)=>{if(!files.has(p))throw {code:'ENOENT'};return new TextEncoder().encode(files.get(p));},
    atomicWriteFile:async(p:string,b:Uint8Array)=>{await Promise.resolve();files.set(p,new TextDecoder().decode(b));},
    mkdir:async()=>{},
    readdir:async(dir:string)=>[...new Set([...files.keys()].filter(p=>p.startsWith(dir+'/')).map(p=>p.slice(dir.length+1).split('/')[0]))].sort(),
  };
  return {files,fs,storage:{fs}};
}
/** A fake studio helper: apps answer at addresses, and design requests are recorded. */
const helper={apps:new Map<string,App>(),design:[] as any[]};
const original=globalThis.fetch;
const fake=(async(input:any,init:any)=>{
  const url=new URL(String(input)),body=init?.body?JSON.parse(init.body):{};
  if(url.pathname==='/identify'){const app=helper.apps.get(body.url);return Response.json(app?{state:app.identity?'verified':'unverified',identity:app.identity,name:app.name,error:''}:{state:'offline',identity:'',name:'',error:'Couldn’t reach the app.'});}
  if(url.pathname==='/discover'){const app=helper.apps.get(body.url);return Response.json(app?{routes:app.routes,statesAvailable:app.statesAvailable??true,notice:app.notice,error:''}:{routes:[],error:'Couldn’t reach the project.'});}
  if(url.pathname==='/design'){
    helper.design.push(body);
    const draft=(value:string)=>JSON.stringify({patches:[{key:'k',binding:{file:'app.contract',line:3,col:5,property:'gap'},original:'8',value}]});
    if(body.op==='open')return Response.json({ok:true,error:'',session:`s-${helper.design.length}`,version:1,draftState:body.draftState||JSON.stringify({patches:[]})});
    if(body.op==='close')return Response.json({});
    if(body.op==='edit')return Response.json({ok:true,error:'',session:body.session,version:2,draftState:draft(String(body.value))});
    return Response.json({ok:true,error:'',session:body.session,version:3,draftState:JSON.stringify({patches:[]})});
  }
  throw new Error(`Unexpected request ${url}`);
}) as typeof fetch;
beforeAll(()=>{globalThis.fetch=fake;});
afterAll(()=>{globalThis.fetch=original;});
afterEach(()=>{helper.apps.clear();helper.design=[];});


/** A studio tab: its own copy of the data module, sharing the browser's storage. */
async function tab(storage:any){
  const operations=createStudioService('http://127.0.0.1:5175',()=>fetch);
  return (source:string,args:unknown[]):Promise<any>=>Promise.resolve(operations[source](args,storage));
}
const read=(d:ReturnType<typeof disk>,path:string)=>JSON.parse(d.files.get(path)!);
const workspaceOf=(d:ReturnType<typeof disk>,key:string)=>read(d,projectFiles(key).workspace).workspace;
let clock=1;
const setup=(call:any,key:string,name:string,url:string,show='',decision='',op='setup')=>call('library',[key,op,name,url,'Phone',show,decision,clock++]);
const connect=(call:any,key:string,name:string,url:string,decision='',op='connect')=>call('library',[key,op,name,url,'','',decision,clock++]);

test('the issue’s steps keep each app in its own workspace and reopen the first exactly as it was',async()=>{
  const d=disk(),call=await tab(d.storage);
  helper.apps.set('http://127.0.0.1:5177',lumen);helper.apps.set('http://127.0.0.1:5194',tide);
  const a=await setup(call,'','Lumen','http://127.0.0.1:5177','Home,Activity');
  expect(a.ok).toBe(true);
  const lumenDoc=await call('document',[a.project,1]);
  expect(lumenDoc.groups.map((g:any)=>g.name)).toEqual(['Home','Activity']);
  await call('edit',[a.project,'select',lumenDoc.views[0].id,'',0,0,clock++]);
  await call('edit',[a.project,'property','x','240',0,0,clock++]);
  const lumenSaved=d.files.get(projectFiles(a.project).workspace);

  const b=await setup(call,a.project,'Tide','http://127.0.0.1:5194');
  expect(b.ok).toBe(true);expect(b.project).not.toBe(a.project);
  const tideDoc=await call('document',[b.project,1]);
  expect(tideDoc.groups.map((g:any)=>g.name)).toEqual(['Spending','Savings']);
  expect(tideDoc.projectUrl).toBe('http://127.0.0.1:5194');

  // Step 3: A's link again, both as a link this browser already applied and as a fresh one.
  for(const op of ['open','setup']){
    const again=await setup(call,b.project,'Lumen','http://127.0.0.1:5177','Home,Activity','',op);
    expect(again.ok).toBe(true);expect(again.project).toBe(a.project);
    expect(d.files.get(projectFiles(a.project).workspace)).toBe(lumenSaved);
  }
  const reopened=await call('document',[a.project,1]);
  expect(reopened.groups.map((g:any)=>g.route)).toEqual(['/','/activity']);
  expect(reopened.views[0].x).toBe(240);
  expect(workspaceOf(d,b.project).screens.map((s:any)=>s.route)).toEqual(['/spending','/savings']);
  expect(reopened.projects.map((p:any)=>p.name)).toEqual(['Lumen','Tide']);
  expect(reopened.projects.find((p:any)=>p.current).key).toBe(a.project);
});

test('a reused port opens a separate workspace, pauses the old one, and its drafts never reach the new app',async()=>{
  const d=disk(),call=await tab(d.storage),url='http://127.0.0.1:5174';
  helper.apps.set(url,lumen);
  const a=await setup(call,'','Lumen',url);
  const doc=await call('document',[a.project,1]);
  const opened=await call('design',['open','',url+'/',0,doc.views[0].id,a.project,clock++]);
  expect(opened.ok).toBe(true);expect(helper.design.at(-1).identity).toBe(LUMEN);
  await call('design',['edit',opened.session,'',1,'0','24',clock++]);
  await call('design',['close',opened.session,'',0,'','',clock++]);
  const drafts=read(d,projectFiles(a.project).drafts).drafts;
  expect(Object.keys(drafts)).toEqual([LUMEN]);

  // Another app now answers at the same address.
  helper.apps.set(url,tide);
  const linked=await call('connection',[a.project,url,1]);
  expect(linked.state).toBe('mismatch');expect(linked.liveName).toBe('Tide');
  const paused=await call('document',[a.project,1]);
  expect(paused.connectionState).toBe('mismatch');expect(JSON.parse(paused.previewRequests)).toEqual([]);
  expect(paused.views.every((v:any)=>v.source===''&&v.previewSource==='')).toBe(true);
  const sent=helper.design.length;
  const refused=await call('design',['open','',url+'/',0,doc.views[0].id,a.project,clock++]);
  expect(refused.ok).toBe(false);expect(refused.error).toContain('different app');expect(helper.design.length).toBe(sent);

  const lumenSaved=d.files.get(projectFiles(a.project).workspace);
  // The link names Tide, but Lumen's project was at this address: the switch waits for the person (#35).
  const asked=await setup(call,a.project,'Tide',url);
  expect(asked.ok).toBe(false);expect(asked.choice).toBe(a.project);expect(asked.options).toBe('new');expect(asked.error).toContain('where “Lumen” ran before');
  expect(d.files.get(projectFiles(a.project).workspace)).toBe(lumenSaved);
  const b=await setup(call,a.project,'Tide',url,'','new');
  expect(b.project).not.toBe(a.project);
  expect(workspaceOf(d,b.project).screens.map((s:any)=>s.route)).toEqual(['/spending','/savings']);
  expect(workspaceOf(d,b.project).project.identity).toBe(TIDE);
  expect(d.files.get(projectFiles(a.project).workspace)).toBe(lumenSaved);
  const tideDoc=await call('document',[b.project,1]);
  const tideSession=await call('design',['open','',url+'/',0,tideDoc.views[0].id,b.project,clock++]);
  expect(tideSession.ok).toBe(true);expect(helper.design.at(-1)).toMatchObject({op:'open',identity:TIDE,draftState:''});

  // Lumen restarts on another port: the same workspace follows it, with its drafts.
  helper.apps.set('http://127.0.0.1:5180',lumen);
  const moved=await setup(call,b.project,'Lumen','http://127.0.0.1:5180','','','open');
  expect(moved.project).toBe(a.project);
  const movedDoc=await call('document',[a.project,1]);
  expect(movedDoc.projectUrl).toBe('http://127.0.0.1:5180');expect(movedDoc.views[0].source).toBe('http://127.0.0.1:5180/');
  await call('design',['open','','http://127.0.0.1:5180/',0,movedDoc.views[0].id,a.project,clock++]);
  expect(helper.design.at(-1).draftState).toBe(drafts[LUMEN]);
});

test('a saved app moving onto another project’s port waits for confirmation and keeps both drafts',async()=>{
  const d=disk(),call=await tab(d.storage),url='http://127.0.0.1:5174',other='http://127.0.0.1:5194';
  helper.apps.set(url,lumen);
  const second={...tide,routes:[lumen.routes[0]]};
  helper.apps.set(other,second);
  const a=await setup(call,'','Lumen',url),b=await setup(call,a.project,'My Tide',other);
  for(const [key,address,value] of [[a.project,url,'24'],[b.project,other,'32']]){
    const doc=await call('document',[key,1]);
    const session=await call('design',['open','',address+'/',0,doc.views[0].id,key,clock++]);
    expect((await call('design',['edit',session.session,'',1,'0',value,clock++])).ok).toBe(true);
    await call('design',['close',session.session,'',0,'','',clock++]);
  }
  const snapshot=(key:string)=>[d.files.get(projectFiles(key).workspace),d.files.get(projectFiles(key).drafts)];
  const before=[snapshot(a.project),snapshot(b.project)];
  helper.apps.delete(other);
  helper.apps.set(url,second);
  for(const [op,preset] of [['prepare','setup'],['prepare','new'],['connect',''],['setup','Phone']]){
    const ask=await call('library',[a.project,op,'Tide',url,preset,'','',clock++]);
    expect(ask).toMatchObject({ok:false,choice:b.project,options:'switch'});
    for(const part of ['Lumen','Tide','My Tide',url])expect(ask.error).toContain(part);
    expect([snapshot(a.project),snapshot(b.project)]).toEqual(before);
  }
  expect(read(d,projectFiles(a.project).drafts).drafts[LUMEN]).toContain('24');
  expect(read(d,projectFiles(b.project).drafts).drafts[TIDE]).toContain('32');
  const decision='switch:'+b.project;
  helper.apps.set(url,{...second,identity:''});
  expect(await setup(call,a.project,'Tide',url)).toMatchObject({ok:false,choice:a.project,options:'adopt,new'});
  expect((await connect(call,a.project,'Tide',url,decision)).ok).toBe(false);
  helper.apps.set(url,lumen);
  expect((await connect(call,a.project,'Tide',url,decision)).ok).toBe(false);
  expect([snapshot(a.project),snapshot(b.project)]).toEqual(before);
  helper.apps.set(url,second);
  expect(await connect(call,a.project,'Lumen',url,decision)).toMatchObject({ok:true,project:b.project});
  expect(workspaceOf(d,b.project).project).toEqual({name:'My Tide',url,identity:TIDE});
  expect(snapshot(a.project)).toEqual(before[0]);
  expect(snapshot(b.project)[1]).toEqual(before[1][1]);
  expect((await call('document',[b.project,1])).projects.map((p:any)=>p.key)).toEqual([a.project,b.project]);
  expect(await connect(call,a.project,'Lumen',url)).toMatchObject({ok:false,choice:b.project,options:'switch'});
  expect(await setup(call,b.project,'Tide',url)).toMatchObject({ok:true,project:b.project});
});

test('a new workspace decision cannot switch to a saved app that replaced the server',async()=>{
  const d=disk(),call=await tab(d.storage),url='http://127.0.0.1:5174',other='http://127.0.0.1:5194';
  helper.apps.set(url,lumen);
  helper.apps.set(other,tide);
  const a=await setup(call,'','Lumen',url),b=await setup(call,a.project,'My Tide',other);
  const before=[a,b].map(p=>workspaceOf(d,p.project));
  helper.apps.set(url,{...lumen,name:'Third',identity:'app-'+'c'.repeat(24)});
  expect(await setup(call,a.project,'Third',url)).toMatchObject({ok:false,options:'new'});
  helper.apps.set(url,lumen);
  expect((await setup(call,a.project,'Third',url,'','new')).ok).toBe(false);
  helper.apps.set(url,tide);
  const next=await setup(call,a.project,'Third',url,'','new');
  expect(next).toMatchObject({ok:false,choice:b.project,options:'switch'});
  expect(next.error).toContain('My Tide');
  expect([a,b].map(p=>workspaceOf(d,p.project))).toEqual(before);
  expect(await setup(call,a.project,'Third',url,'','switch:'+b.project)).toMatchObject({ok:true,project:b.project});
  expect(workspaceOf(d,b.project).project).toEqual({name:'My Tide',url,identity:TIDE});
  expect(workspaceOf(d,a.project)).toEqual(before[0]);
});

test('manual connect opens another app in its own workspace, follows a moved app, and asks before tying unverified work',async()=>{
  const d=disk(),call=await tab(d.storage);
  helper.apps.set('http://127.0.0.1:5177',lumen);helper.apps.set('http://127.0.0.1:5194',tide);
  const a=await connect(call,'','Lumen','http://127.0.0.1:5177');
  expect(read(d,REGISTRY_FILE).projects.length).toBe(1);
  await call('library',[a.project,'add','Home','/','Phone','','',clock++]);
  const lumenSaved=d.files.get(projectFiles(a.project).workspace);

  // Lumen's settings, with Tide's address: the person confirms, and Tide opens in its own workspace.
  const asked=await connect(call,a.project,'Lumen','http://127.0.0.1:5194');
  expect(asked.ok).toBe(false);expect(asked.options).toBe('new');expect(asked.error).toContain('not “Lumen”');
  const b=await connect(call,a.project,'Lumen','http://127.0.0.1:5194','new');
  expect(b.ok).toBe(true);expect(b.project).not.toBe(a.project);
  expect(workspaceOf(d,b.project).project).toEqual({name:'Lumen',url:'http://127.0.0.1:5194',identity:TIDE});
  expect(d.files.get(projectFiles(a.project).workspace)).toBe(lumenSaved);
  // Tide's settings, with Lumen's address, open Lumen's workspace, which keeps its own name.
  const back=await connect(call,b.project,'Tide','http://127.0.0.1:5177');
  expect(back.project).toBe(a.project);expect(workspaceOf(d,a.project).project.name).toBe('Lumen');
  expect((await connect(call,a.project,'Lumen again','http://127.0.0.1:5177','','new')).project).toBe(a.project);

  // Lumen moves to a new port: the address changes, the workspace stays.
  helper.apps.set('http://127.0.0.1:5300',lumen);
  expect((await connect(call,a.project,'Lumen','http://127.0.0.1:5300')).project).toBe(a.project);
  expect(workspaceOf(d,a.project).screens[1]).toMatchObject({route:'/'});
  expect((await call('document',[a.project,1])).views.at(-1).source).toBe('http://127.0.0.1:5300/');

  // Renaming the shown project saves the new name.
  expect((await connect(call,a.project,'Lumen Pro','http://127.0.0.1:5300')).project).toBe(a.project);
  expect(workspaceOf(d,a.project).project).toEqual({name:'Lumen Pro',url:'http://127.0.0.1:5300',identity:LUMEN});
  // Nothing answers at the new address, so it cannot be confirmed as Tide: the person chooses.
  const unsure=await connect(call,b.project,'Tide','http://127.0.0.1:6000');
  expect(unsure.ok).toBe(false);expect(unsure.choice).toBe(b.project);expect(workspaceOf(d,b.project).project.url).toBe('http://127.0.0.1:5194');
  const kept=await connect(call,b.project,'Tide','http://127.0.0.1:6000','adopt');
  expect(kept.project).toBe(b.project);expect(workspaceOf(d,b.project).project).toEqual({name:'Tide',url:'http://127.0.0.1:6000',identity:TIDE});
  const fresh=await connect(call,b.project,'Elsewhere','http://127.0.0.1:6001','new');
  expect(fresh.project).not.toBe(b.project);expect(workspaceOf(d,fresh.project).project).toEqual({name:'Elsewhere',url:'http://127.0.0.1:6001',identity:''});
});

test('two tabs on different projects never overwrite each other’s workspace, drafts, timeline or project list',async()=>{
  const d=disk(),[first,second]=[await tab(d.storage),await tab(d.storage)];
  helper.apps.set('http://127.0.0.1:5177',lumen);helper.apps.set('http://127.0.0.1:5194',tide);
  // Both tabs start before either has listed a project.
  const [a,b]=await Promise.all([setup(first,'','Lumen','http://127.0.0.1:5177'),setup(second,'','Tide','http://127.0.0.1:5194')]);
  expect(a.ok&&b.ok).toBe(true);
  // Each fresh tab set up its own app, in its own workspace.
  const keys=[a.project,b.project];expect(new Set(keys).size).toBe(2);
  const [lumenKey,tideKey]=keys;
  const docs=await Promise.all([first('document',[lumenKey,1]),second('document',[tideKey,1])]);
  const edits=[];
  for(let i=0;i<6;i++){
    edits.push(first('edit',[lumenKey,'select',docs[0].views[0].id,'',0,0,clock++]).then(()=>first('edit',[lumenKey,'property','x',String(100+i),0,0,clock++])));
    edits.push(second('edit',[tideKey,'select',docs[1].views[0].id,'',0,0,clock++]).then(()=>second('edit',[tideKey,'property','y',String(300+i),0,0,clock++])));
  }
  const [s1,s2]=await Promise.all([first('design',['open','','http://127.0.0.1:5177/',0,docs[0].views[0].id,lumenKey,clock++]),second('design',['open','','http://127.0.0.1:5194/',0,docs[1].views[0].id,tideKey,clock++])]);
  await Promise.all([...edits,first('design',['edit',s1.session,'',1,'0','16',clock++]),second('design',['edit',s2.session,'',1,'0','32',clock++])]);
  const third=await tab(d.storage);
  const [lumenDoc,tideDoc]=await Promise.all([third('document',[lumenKey,1]),third('document',[tideKey,1])]);
  expect(lumenDoc.views[0].x).toBe(105);expect(tideDoc.views[0].y).toBe(305);
  expect(lumenDoc.groups.map((g:any)=>g.route)).toEqual(['/','/activity']);expect(tideDoc.groups.map((g:any)=>g.route)).toEqual(['/spending','/savings']);
  expect(read(d,REGISTRY_FILE).projects.filter((p:ProjectRecord)=>p.url).map((p:ProjectRecord)=>p.name).sort()).toEqual(['Lumen','Tide']);
  // The starters the two fresh tabs opened stay untouched and out of the project menu.
  expect(lumenDoc.projects.map((p:any)=>p.name).sort()).toEqual(['Lumen','Tide']);
  expect(Object.keys(read(d,projectFiles(lumenKey).drafts).drafts)).toEqual([LUMEN]);expect(Object.keys(read(d,projectFiles(tideKey).drafts).drafts)).toEqual([TIDE]);
  expect(read(d,projectFiles(lumenKey).drafts).drafts[LUMEN]).toContain('"16"');expect(read(d,projectFiles(tideKey).drafts).drafts[TIDE]).toContain('"32"');
  const timeline=(key:string)=>read(d,projectFiles(key).history).entries.map((e:any)=>e.project);
  expect(timeline(lumenKey).length).toBeGreaterThan(6);expect(timeline(tideKey).length).toBeGreaterThan(6);
  expect(new Set(timeline(lumenKey))).toEqual(new Set(['http://127.0.0.1:5177']));expect(new Set(timeline(tideKey))).toEqual(new Set(['http://127.0.0.1:5194']));
  expect((await third('history',[lumenKey])).entries.length).toBe(read(d,projectFiles(lumenKey).history).entries.length);
});

test('a tab with a stale project list still lists projects another tab added',async()=>{
  const d=disk(),store=new ProjectStore(()=>'p-one'),other=new ProjectStore(()=>'p-two');
  await Promise.all([store.load(d.fs),other.load(d.fs)]);
  await store.create(d.fs,undefined,e=>e.connectProject('One','http://127.0.0.1:5001'));
  await other.create(d.fs,undefined,e=>e.connectProject('Two','http://127.0.0.1:5002'));
  expect(read(d,REGISTRY_FILE).projects.map((p:ProjectRecord)=>p.key)).toEqual(['p-one','p-two']);
  await store.sync(d.fs);expect(store.records.map(r=>r.key)).toEqual(['p-one','p-two']);
});

test('late replies land in the project they were sent for, never the one the tab shows now',async()=>{
  const d=disk(),call=await tab(d.storage);
  helper.apps.set('http://127.0.0.1:5177',lumen);helper.apps.set('http://127.0.0.1:5194',tide);
  const a=await setup(call,'','Lumen','http://127.0.0.1:5177'),b=await setup(call,a.project,'Tide','http://127.0.0.1:5194');
  const lumenDoc=await call('document',[a.project,1]);
  const session=await call('design',['open','','http://127.0.0.1:5177/',0,lumenDoc.views[0].id,a.project,clock++]);
  // The tab switches to Tide; edits and draft changes queued for Lumen arrive afterwards.
  const tideBefore=d.files.get(projectFiles(b.project).workspace);
  await call('document',[b.project,1]);
  await call('edit',[a.project,'select',lumenDoc.views[0].id,'',0,0,clock++]);
  const late=await call('edit',[a.project,'property','x','999',0,0,clock++]);
  expect(late.project).toBe(a.project);
  const drafted=await call('design',['edit',session.session,'',1,'0','40',clock++]);
  expect(drafted.project).toBe(a.project);
  expect(workspaceOf(d,a.project).views[0].x).toBe(999);
  expect(d.files.get(projectFiles(b.project).workspace)).toBe(tideBefore);
  expect(read(d,projectFiles(a.project).drafts).drafts[LUMEN]).toContain('"40"');
  expect(d.files.has(projectFiles(b.project).drafts)).toBe(false);
  // A project this browser no longer lists is refused, not redirected to another one.
  for(const reply of [await call('edit',['p-gone','property','x','5',0,0,clock++]),await call('library',['p-gone','add','X','/x','Phone','','',clock++])]){
    expect(reply.ok).toBe(false);
  }
  expect(workspaceOf(d,b.project).views[0].x).not.toBe(5);
});

test('screens whose routes the app no longer serves are listed for removal instead of loading a missing page',async()=>{
  const d=disk(),call=await tab(d.storage),url='http://127.0.0.1:5177';
  helper.apps.set(url,{...lumen,routes:[...lumen.routes,{name:'Note',route:'/note/:id'}]});
  const a=await setup(call,'','Lumen',url);
  await call('library',[a.project,'add','Note 7','/note/7?tab=a','Phone','','',clock++]);
  helper.apps.set(url,{...lumen,routes:[{name:'Home',route:'/'}]});
  const found=await call('discover',[url,['/','/activity','/note/7?tab=a',''],1]);
  expect(found.missing).toEqual(['/activity','/note/7?tab=a']);
  const removed=await call('library',[a.project,'remove-missing','',found.missing.join(' '),'','','',clock++]);
  expect(removed.ok).toBe(true);
  expect(workspaceOf(d,a.project).screens.map((s:any)=>s.route)).toEqual(['/']);
  expect((await call('edit',[a.project,'undo','','',0,0,clock++])).ok).toBe(true);
  expect(workspaceOf(d,a.project).screens.map((s:any)=>s.route)).toEqual(['/','/activity','/note/7?tab=a']);
});

test('switching projects keeps each camera, and a fresh tab opens the project last opened',async()=>{
  const d=disk(),call=await tab(d.storage);
  helper.apps.set('http://127.0.0.1:5177',lumen);helper.apps.set('http://127.0.0.1:5194',tide);
  const a=await setup(call,'','Lumen','http://127.0.0.1:5177'),b=await setup(call,a.project,'Tide','http://127.0.0.1:5194');
  await call('camera',[a.project,-120,40,0.5,b.project]);
  expect((await call('document',[a.project,1])).cameraZoom).toBe(0.5);
  expect((await call('document',[b.project,1])).cameraZoom).toBe(0);
  const fresh=await tab(d.storage);
  expect((await fresh('document',['',1])).projectKey).toBe(b.project);
  const back=await fresh('document',[a.project,1]);
  expect([back.cameraX,back.cameraY,back.cameraZoom]).toEqual([-120,40,0.5]);
  // Cameras are not edits: no undo step and no timeline entry.
  expect(back.canUndo).toBe(false);
  await call('camera',[a.project,1e9,0,0.5,'']);expect((await fresh('document',[a.project,1])).cameraX).toBe(-120);
});

test('connection requests resolve by app identity, never by address alone',()=>{
  const at=(state:LiveApp['state'],identity='',name='')=>({state,identity,name}) as LiveApp;
  const records:ProjectRecord[]=[{key:'p-a',name:'A',url:'http://127.0.0.1:5174',identity:LUMEN},{key:'p-old',name:'Old',url:'http://127.0.0.1:5176',identity:''}];
  const empty={key:'p-start',name:'Untitled',url:'',identity:''};
  // The same app on any port opens its workspace; another app at A's port does not.
  expect(resolveConnection(records,null,'http://127.0.0.1:9000',at('verified',LUMEN),'setup','')).toEqual({kind:'open',key:'p-a',adopt:false});
  expect(resolveConnection(records,null,'http://127.0.0.1:5174',at('verified',TIDE),'setup','new')).toEqual({kind:'new'});
  // A setup link never reuses the current workspace, not even an untouched starter.
  expect(resolveConnection(records,empty,'http://127.0.0.1:5199',at('verified',TIDE),'setup','',true)).toEqual({kind:'new'});
  expect(resolveConnection(records,empty,'http://127.0.0.1:7000',at('verified',TIDE),'connect','',true)).toEqual({kind:'here',adopt:false});
  // Unverified saved work at the address waits for a choice.
  expect(resolveConnection(records,null,'http://127.0.0.1:5176',at('verified',TIDE),'setup','').kind).toBe('choose');
  expect(resolveConnection(records,null,'http://127.0.0.1:5176',at('verified',TIDE),'setup','adopt')).toEqual({kind:'open',key:'p-old',adopt:true});
  expect(resolveConnection(records,null,'http://127.0.0.1:5176',at('verified',TIDE),'setup','new')).toEqual({kind:'new'});
  // Nothing says which app runs there: saved work at the address reopens only by choice.
  expect(resolveConnection(records,null,'http://127.0.0.1:5176',at('offline'),'setup','').kind).toBe('choose');
  expect(resolveConnection(records,null,'http://127.0.0.1:5176',at('offline'),'setup','adopt')).toEqual({kind:'open',key:'p-old',adopt:false});
  expect(resolveConnection(records,null,'http://127.0.0.1:5199',at('offline'),'setup','')).toEqual({kind:'new'});
  expect(resolveConnection(records,null,'http://127.0.0.1:5174',at('unverified'),'setup','').kind).toBe('choose');
  expect(resolveConnection(records,records[0],'http://127.0.0.1:6000',at('offline'),'connect','').kind).toBe('choose');
  expect(resolveConnection(records,records[0],'http://127.0.0.1:6000',at('offline'),'connect','')).toMatchObject({options:['adopt','new']});
  // Unverified saved work moves to an address that cannot be verified only by choice; renaming in place needs none.
  expect(resolveConnection(records,records[1],'http://127.0.0.1:6000',at('offline'),'connect','').kind).toBe('choose');
  expect(resolveConnection(records,records[1],'http://127.0.0.1:6000',at('offline'),'connect','adopt')).toEqual({kind:'here',adopt:false});
  expect(resolveConnection(records,records[1],'http://127.0.0.1:5176',at('offline'),'connect','')).toEqual({kind:'here',adopt:false});
  expect(resolveConnection(records,records[0],'http://127.0.0.1:5174',at('verified',LUMEN),'connect','')).toEqual({kind:'open',key:'p-a',adopt:false});
  expect(resolveConnection(records,records[1],'http://127.0.0.1:6000',at('verified',TIDE),'connect','').kind).toBe('choose');
  expect(resolveConnection(records,records[0],'http://127.0.0.1:6000',at('verified',TIDE),'connect','')).toMatchObject({kind:'choose',options:['new']});
  expect(resolveConnection(records,records[0],'http://127.0.0.1:6000',at('verified',TIDE),'connect','new')).toEqual({kind:'new'});
  // Another verified app at a verified project's address asks before switching, and never offers to adopt.
  expect(resolveConnection(records,null,'http://127.0.0.1:5174',at('verified',TIDE),'setup','')).toMatchObject({kind:'choose',key:'p-a',options:['new']});
  // A known app always opens its own project, even when a new workspace was asked for.
  expect(resolveConnection(records,null,'http://127.0.0.1:9000',at('verified',LUMEN),'setup','new')).toEqual({kind:'open',key:'p-a',adopt:false});
  // An unconnected workspace that holds work is connected only by choice; the untouched starter needs none.
  const local={key:'p-local',name:'Sketch',url:'',identity:''};
  expect(resolveConnection(records,local,'http://127.0.0.1:7000',at('verified',TIDE),'connect','').kind).toBe('choose');
  expect(resolveConnection(records,local,'http://127.0.0.1:7000',at('offline'),'connect','').kind).toBe('choose');
  expect(resolveConnection(records,local,'http://127.0.0.1:7000',at('offline'),'connect','',true)).toEqual({kind:'here',adopt:false});
  expect(()=>resolveConnection(records,null,'javascript:alert(1)',at('offline'),'setup','')).toThrow();
});

test('project keys from addresses cannot name other files',async()=>{
  for(const key of ['../design','p-../../x','P-UP','p-a/b',''])expect(()=>projectFiles(key)).toThrow();
  const d=disk(),store=new ProjectStore();
  d.files.set(REGISTRY_FILE,JSON.stringify({version:1,projects:[{key:'../evil',name:'x',url:'',identity:''},{key:'p-ok',name:'Ok',url:'http://127.0.0.1:5174',identity:'not-an-id'},{key:'p-good',name:'Good',url:'',identity:''}],last:'../evil'}));
  d.files.set(projectFiles('p-good').workspace,JSON.stringify({version:1,workspace:{...createWorkspace(),name:'Good'},active:'view-1',selected:''}));
  d.files.set('app:/data/projects/..%2Fevil/workspace.json','{}');
  await store.load(d.fs);expect(store.records.map(r=>r.key)).toEqual(['p-good']);expect(store.last).toBe('');
  expect((await store.current(d.fs,'../evil')).key).toBe('p-good');
  expect(createWorkspace().project.identity).toBe('');
});

test('requests a fresh page sends at once share one starter workspace',async()=>{
  const d=disk(),call=await tab(d.storage);
  const docs=await Promise.all([call('document',['',1]),call('scene',['','',[],1]),call('document',['',2]),call('history',['']),call('savedDrafts',['p-none'])]);
  expect(new Set([docs[0].projectKey,docs[1].projectKey,docs[2].projectKey]).size).toBe(1);
  expect(read(d,REGISTRY_FILE).projects.length).toBe(1);
});

test('reopening an app’s link keeps the person’s layout and visibility, and the route list cannot change a paused project',async()=>{
  const d=disk(),call=await tab(d.storage),url='http://127.0.0.1:5177';
  helper.apps.set(url,lumen);helper.apps.set('http://127.0.0.1:5194',tide);
  const a=await setup(call,'','Lumen',url,'Home');
  const doc=await call('document',[a.project,1]);
  await call('edit',[a.project,'select',doc.views[0].id,'',0,0,clock++]);
  await call('edit',[a.project,'property','x','777',0,0,clock++]);
  await call('edit',[a.project,'show',doc.groups[1].id,'',0,0,clock++]);
  const saved=d.files.get(projectFiles(a.project).workspace);
  await setup(call,a.project,'Tide','http://127.0.0.1:5194');
  // A link this browser already applied reopens with `open`, which leaves layout and visibility alone.
  const again=await setup(call,a.project,'Lumen',url,'Home','','open');
  expect(again.project).toBe(a.project);expect(again.fit).toBe(false);
  expect(d.files.get(projectFiles(a.project).workspace)).toBe(saved);
  // Tide now answers at Lumen's address: its routes may neither add nor remove Lumen's screens.
  helper.apps.set(url,{...tide,routes:[{name:'Home',route:'/'},{name:'Spending',route:'/spending'}]});
  for(const op of ['add-all','remove-missing']){
    const refused=await call('library',[a.project,op,'',op==='remove-missing'?'/activity':'','Phone','','',clock++]);
    expect(refused.ok).toBe(false);expect(refused.error).toContain('isn’t confirmed');
  }
  expect(d.files.get(projectFiles(a.project).workspace)).toBe(saved);
  // A link with a new `show` list sets which screens are visible again, as on a first setup.
  helper.apps.set(url,lumen);
  const other=await setup(call,a.project,'Lumen',url,'Activity');
  expect(other.ok).toBe(true);
  const shown=await call('document',[a.project,1]);
  expect(shown.groups.map((g:any)=>[g.route,g.hidden])).toEqual([['/',true],['/activity',false]]);
});

test('a tab returning to a project another tab edited works from that edit, not its older copy',async()=>{
  const d=disk(),[first,second]=[await tab(d.storage),await tab(d.storage)];
  helper.apps.set('http://127.0.0.1:5177',lumen);helper.apps.set('http://127.0.0.1:5194',tide);
  const a=await setup(first,'','Lumen','http://127.0.0.1:5177'),b=await setup(first,a.project,'Tide','http://127.0.0.1:5194');
  // The first tab has Tide cached and moves to Lumen; the second tab resizes Tide.
  await first('document',[b.project,1]);await first('camera',[b.project,0,0,1,a.project]);await first('document',[a.project,1]);
  const tideDoc=await second('document',[b.project,1]);
  await second('edit',[b.project,'select',tideDoc.views[0].id,'',0,0,clock++]);
  await second('edit',[b.project,'property','width','640',0,0,clock++]);
  // Back in the first tab, a camera save and an edit keep the second tab's resize.
  const back=await first('document',[b.project,1]);
  expect(back.views[0].width).toBe(640);
  await first('camera',[b.project,-10,-20,0.5,'']);
  await first('edit',[b.project,'select',back.views[1].id,'',0,0,clock++]);
  expect(workspaceOf(d,b.project).views[0].width).toBe(640);
  expect(read(d,projectFiles(b.project).workspace).camera).toEqual({x:-10,y:-20,zoom:0.5});
});

test('routes match as the router does',async()=>{
  const {routeServed,missingRoutes,parseRoutes}=await import('./discovery');
  const manifest=parseRoutes({routes:[
    {name:'Note',pattern:'/notes/:id'},
    {name:'Empty',pattern:'/notes/1?__ed_state=empty',state:'empty',path:'/notes/1'},
  ]});
  expect(missingRoutes(['/notes/1?__ed_state=empty','/notes/1?__ed_state=old','/notes/3?tab=b',''],manifest)).toEqual(['/notes/1?__ed_state=old']);
  expect(routeServed('/activity','/activity')).toBe(true);expect(routeServed('/activity/','/activity')).toBe(false);
  expect(routeServed('/note/7?tab=a#x','/note/:id')).toBe(true);expect(routeServed('/note/','/note/:id')).toBe(false);
  expect(routeServed('/files/a/b','/files/*path')).toBe(true);expect(routeServed('/','/')).toBe(true);expect(routeServed('/x','/')).toBe(false);
});

test('onboarding opens in the app’s own workspace, fills it once, and a review applies the difference',async()=>{
  const d=disk(),call=await tab(d.storage);
  helper.apps.set('http://127.0.0.1:5177',lumen);helper.apps.set('http://127.0.0.1:5194',tide);
  const onboard=(key:string,name:string,url:string,routes:string[],devices:string)=>call('library',[key,'onboard',name,url,devices,routes.join('\n'),'',clock++]);
  // A setup link for a new app opens a workspace without adding screens, and asks for onboarding.
  const a=await call('library',['','prepare','Lumen','http://127.0.0.1:5177','setup','','',clock++]);
  expect(a.ok).toBe(true);expect(a.onboard).toBe(true);
  expect((await call('document',[a.project,1])).projectUrl).toBe('');
  const done=await onboard(a.project,'Lumen','http://127.0.0.1:5177',['/'],'Phone=440x956');
  expect(done.ok).toBe(true);expect(done.project).toBe(a.project);
  let doc=await call('document',[a.project,1]);
  expect(doc.projectUrl).toBe('http://127.0.0.1:5177');expect(doc.projectVerified).toBe(true);
  expect(doc.groups.map((g:any)=>g.route)).toEqual(['/']);
  expect(doc.views.map((v:any)=>[v.name,v.width])).toEqual([['Phone',440]]);
  // Its link again opens the workspace as it was, with no onboarding.
  const again=await call('library',[a.project,'prepare','Lumen','http://127.0.0.1:5177','setup','','',clock++]);
  expect(again.onboard).toBe(false);expect(again.project).toBe(a.project);
  // Connecting another app from this workspace opens onboarding in a new one, and leaves this one alone.
  const saved=d.files.get(projectFiles(a.project).workspace);
  const b=await call('library',[a.project,'prepare','Tide','http://127.0.0.1:5194','new','','',clock++]);
  expect(b.onboard).toBe(true);expect(b.project).not.toBe(a.project);
  expect(d.files.get(projectFiles(a.project).workspace)).toBe(saved);
  // A review of the first app swaps a screen and a device, in one undo step.
  const review=await onboard(a.project,'Lumen','http://127.0.0.1:5177',['/activity'],'Tablet=768x1024');
  expect(review.ok).toBe(true);
  doc=await call('document',[a.project,1]);
  expect(doc.groups.map((g:any)=>g.route)).toEqual(['/activity']);
  expect(doc.views.map((v:any)=>[v.name,v.width])).toEqual([['Tablet',768]]);
  await call('edit',[a.project,'undo','','',0,0,clock++]);
  doc=await call('document',[a.project,1]);
  expect(doc.groups.map((g:any)=>g.route)).toEqual(['/']);
  expect(doc.views.map((v:any)=>[v.name,v.width])).toEqual([['Phone',440]]);
});

test('removing a project survives an index rebuild and other tabs without deleting work',async()=>{
  const d=disk(),call=await tab(d.storage),url='http://127.0.0.1:5174',other='http://127.0.0.1:5194';
  helper.apps.set(url,lumen);helper.apps.set(other,tide);
  const a=await setup(call,'','Lumen',url),b=await setup(call,a.project,'Tide',other);
  const oldTab=await tab(d.storage);
  const doc=await oldTab('document',[a.project,1]);
  const session=await call('design',['open','',url+'/',0,doc.views[0].id,a.project,clock++]);
  await call('design',['edit',session.session,'',1,'0','24',clock++]);
  const files=projectFiles(a.project);
  const drafts=d.files.get(files.drafts),entries=read(d,files.history).entries;
  expect(drafts).toContain('24');expect(entries.length).toBeGreaterThan(0);
  expect((await call('library',[a.project,'layout','Lumen',url,'Phone=390x844','/','fresh\n/\n/activity\n\n',clock++])).ok).toBe(true);
  expect(d.files.get(files.drafts)).toBe(drafts);
  const history=d.files.get(files.history);
  const after=read(d,files.history).entries;
  expect(after.slice(0,-1)).toEqual(entries);
  expect(after.at(-1).kind).toBe('workspace-layout');
  helper.apps.delete(other);
  const remove=(key:string)=>call('library',[key,'remove-project','','','','','',clock++]);
  expect(await remove(a.project)).toMatchObject({ok:true,project:b.project});
  await oldTab('camera',[b.project,0,0,1,a.project]);
  d.files.delete(REGISTRY_FILE);
  const restarted=await tab(d.storage);
  const saved=await restarted('document',['',1]);
  expect(saved.projectKey).toBe(b.project);
  expect(saved.projects.map((p:any)=>p.key)).toEqual([b.project]);
  expect(saved.removedProjects).toEqual([{key:a.project,name:'Lumen',url,current:false}]);
  const recovered=await restarted('document',[saved.removedProjects[0].key,1]);
  expect(recovered.projectName).toBe('Lumen');
  expect(recovered.removedProjects[0].current).toBe(true);
  expect(d.files.get(files.drafts)).toBe(drafts);expect(d.files.get(files.history)).toBe(history);
  const starter=await remove(b.project);
  expect(starter.ok).toBe(true);
  expect((await (await tab(d.storage))('document',['',1])).projectUrl).toBe('');
});

test('review after restart retains matching positions or resets them and refuses stale route or app changes',async()=>{
  const d=disk(),call=await tab(d.storage),url='http://127.0.0.1:5174';
  helper.apps.set(url,lumen);
  const a=await setup(call,'','Lumen',url),key=a.project;
  const initial=await call('document',[key,1]);
  await call('edit',[key,'select',initial.views[0].id,'',0,0,clock++]);
  await call('edit',[key,'property','x','235',0,0,clock++]);
  const before=workspaceOf(d,key);
  const restart=await tab(d.storage);
  const changed={...lumen,routes:[lumen.routes[0],{name:'Stats',route:'/stats'}]};
  helper.apps.set(url,changed);
  const apply=(mode:string,removed='/activity')=>restart('library',[key,'layout','Lumen',url,'Phone=390x844','/\n/stats',mode+'\n/\n/stats\n\n'+removed,clock++]);
  expect((await apply('keep','')).ok).toBe(false);
  helper.apps.set(url,tide);
  expect((await apply('fresh')).ok).toBe(false);
  helper.apps.delete(url);
  expect((await apply('fresh')).ok).toBe(false);
  expect(workspaceOf(d,key)).toEqual(before);
  helper.apps.set(url,changed);
  expect((await apply('keep')).ok).toBe(true);
  const kept=workspaceOf(d,key);
  expect(kept.screens.map((s:any)=>s.route)).toEqual(['/','/stats']);
  expect(kept.views[0]).toMatchObject({id:initial.views[0].id,x:235});
  expect((await apply('fresh','')).ok).toBe(true);
  expect(workspaceOf(d,key).views[0].x).toBe(0);
  await restart('edit',[key,'undo','','',0,0,clock++]);
  expect(workspaceOf(d,key)).toEqual(kept);
  expect((await restart('discover',[url,['/?__ed_state=old','/'],2])).missing).toEqual(['/?__ed_state=old']);
  const devices='Phone=390x844\nDesktop=1440x900';
  expect((await restart('library',[key,'layout','Lumen',url,devices,'/\n/stats','keep\n/\n/stats\n\n',clock++])).ok).toBe(true);
  const expanded=workspaceOf(d,key);
  expect(expanded.arranged).toBeFalsy();
  expect(expanded.views[0].x).toBe(235);
  expect(expanded.views.length).toBe(4);
});

test('review refuses a newly listed concrete route that was never offered for removal',async()=>{
  const d=disk(),call=await tab(d.storage),url='http://127.0.0.1:5174';
  const home=lumen.routes[0];
  helper.apps.set(url,{...lumen,routes:[home,{name:'Note',route:'/note/:id'}]});
  const {project:key}=await setup(call,'','Lumen',url);
  await call('library',[key,'add','Note 7','/note/7','Phone','','',clock++]);
  const before=workspaceOf(d,key);
  expect(before.screens.map((s:any)=>s.route)).toEqual(['/','/note/7']);
  const review=await call('discover',[url,['/','/note/7'],1]);
  expect(review.routes.filter((r:any)=>!r.dynamic).map((r:any)=>r.route)).toEqual(['/']);
  expect(review.missing).toEqual([]);
  helper.apps.set(url,{...lumen,routes:[home,{name:'Note',route:'/note/7'}]});
  for(const mode of ['keep','fresh']){
    const result=await call('library',[key,'layout','Lumen',url,'Phone=390x844','/',mode+'\n/\n\n',clock++]);
    expect(result.error).toContain('route list changed');
    expect(workspaceOf(d,key)).toEqual(before);
  }
});

test('fixture screens survive unreadable states and missing folders until removal is confirmed',async()=>{
  const d=disk(),call=await tab(d.storage),url='http://127.0.0.1:5174';
  const route='/notes/1?__ed_state=empty',live=[lumen.routes[0],{name:'Note',route:'/notes/:id'}];
  helper.apps.set(url,{...lumen,routes:[...live,{name:'Empty',route,state:'empty',path:'/notes/1'}]});
  const {project:key}=await setup(call,'','Lumen',url);
  const saved=()=>workspaceOf(d,key).screens.map((s:any)=>s.route);
  expect(saved()).toEqual(['/',route]);
  for(const notice of ['Invalid preview-states.json','']){
    helper.apps.set(url,{...lumen,routes:live,statesAvailable:false,notice});
    const found=await call('discover',[url,saved(),clock++]);
    expect(found.notice).toBe(notice);
    expect(found.missing).toEqual([]);
    for(const mode of ['keep','fresh']){
      expect((await call('library',[key,'layout','Lumen',url,'Phone=390x844','/',mode+'\n/\n\n',clock++])).ok).toBe(true);
      expect(saved()).toEqual(['/',route]);
    }
    expect((await call('library',[key,'remove-missing','',route,'','','',clock++])).ok).toBe(false);
    expect(saved()).toEqual(['/',route]);
  }
  helper.apps.set(url,{...lumen,routes:live,statesAvailable:true});
  expect((await call('discover',[url,saved(),clock++])).missing).toEqual([route]);
  expect((await call('library',[key,'layout','Lumen',url,'Phone=390x844','/','keep\n/\n\n'+route,clock++])).ok).toBe(true);
  expect(saved()).toEqual(['/']);
});

test('settings reconnect the recovered workspace while new connections use the active list',async()=>{
  const d=disk(),call=await tab(d.storage),url='http://127.0.0.1:5174',moved='http://127.0.0.1:5184';
  helper.apps.set(url,lumen);
  const {project:key}=await setup(call,'','Lumen',url);
  const removed=await call('library',[key,'remove-project','','','','','',clock++]);
  const restart=await tab(d.storage);
  const recovered=(await restart('document',['',1])).removedProjects[0];
  expect(recovered.key).toBe(key);
  expect(await connect(restart,key,'Original',url)).toMatchObject({ok:true,project:key});
  const replacement=await setup(restart,removed.project,'Replacement',url);
  expect(replacement.ok).toBe(true);
  expect(replacement.project).not.toBe(key);
  helper.apps.delete(url);
  helper.apps.set(moved,lumen);
  expect(await connect(restart,key,'Original',moved)).toMatchObject({ok:true,project:key});
  const doc=await restart('document',[key,1]);
  expect(doc.removedProjects).toEqual([{key,name:'Original',url:moved,current:true}]);
  expect(doc.projects).toEqual([{key:replacement.project,name:'Replacement',url,current:false}]);
  helper.apps.set(moved,tide);
  expect((await connect(restart,key,'Original',moved)).ok).toBe(false);
});
