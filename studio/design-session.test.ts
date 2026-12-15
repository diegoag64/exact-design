import {test,expect} from 'bun:test';
import {builds, type Build} from '../tools/exact3-inspection';
import {DesignSession,editableRows,rowOperation,themeColors,colorFacts} from '../tools/design-session';
const row={name:'font_size',editable:{rung:'template',file:'app.contract',at:{line:10,col:8},sha256:'abc',row:'font-size',text:'28'}};
test('only supported source-backed visual rows become editable',()=>{
  expect(editableRows({rows:[row,{name:'width',editable:row.editable},{name:'color',editable:{rung:null}}]})).toEqual([row]);
  expect(editableRows({readOnly:'stale',rows:[row]})).toEqual([]);
  expect(rowOperation(row,'32')).toMatchObject({op:'set-row',row:'font-size',value:32,sha256:'abc'});
  expect(()=>rowOperation(row,'oops')).toThrow('number');
});
test('draft edits and undo never write; Apply checks the source version',async()=>{
  let files={file:'before'},events:any[]=[],writes:any[]=[];
  const request=(async(url:string,init:any)=>{
    const body=JSON.parse(init.body);
    if(url.endsWith('/events')) {const reply={files,events,seq:1,epoch:'run'};events=[];return Response.json(reply);}
    if(body.method==='hello') return Response.json({ok:{protocol:'forma/1.18',files}});
    if(body.method==='inspect') return Response.json({ok:{builds:['page']}});
    if(body.method==='describe') return Response.json({ok:{ir:{tokens:[{name:'ember',kind:'color',fallback:['#e8461fff','#ff6a45ff']}]}}});
    writes.push(body);files={file:'after'};return Response.json({ok:{files,inverse:'inverse-1'}});
  }) as typeof fetch;
  const s=new DesignSession('http://localhost:5174','not-a-real-token',request);await s.start();
  events=[{event:'selection',build:'page',source:{file:'app.contract',line:10},rows:[row]}];
  const selected=await s.poll();expect(selected.rows.length).toBe(1);
  const draft=await s.edit(selected.version,0,'32');expect(writes).toEqual([]);expect(draft.rows[0].value).toBe('32');expect(draft.canApply).toBe(true);
  s.undo();expect(s.view().draftCount).toBe(0);expect(writes).toEqual([]);
  await s.edit(s.version,0,'32');await s.apply();expect(writes[0].files).toEqual({file:'before'});expect(writes[0].ops[0].value).toBe(32);
  expect(s.view().draftCount).toBe(0);
  events=[{event:'selection',build:'page',rows:[row]}];const next=await s.poll();
  await s.edit(next.version,0,'40');files={file:'hand-edit'};
  await expect(s.apply()).rejects.toThrow('source changed');expect(writes.length).toBe(1);
  expect(s.view().draftCount).toBe(1);expect(s.view().canApply).toBe(false);
  expect(s.discard().draftCount).toBe(0);
});

test('reconnected viewports sharing a build resolve selection against the intended frame',async()=>{
  let events:any[]=[],inspections=0;
  const request=(async(url:string,init:any)=>{
    const body=JSON.parse(init.body);
    if(url.endsWith('/events')){const reply={files:{},events,seq:1,epoch:'run'};events=[];return Response.json(reply);}
    if(body.method==='hello')return Response.json({ok:{protocol:'forma/1.18',files:{}}});
    if(body.method==='inspect')inspections++;
    return Response.json({ok:{builds:['shared-build']}});
  })as typeof fetch;
  const instance=[{region:0,key:'card-1'}],node={id:'card',path:'root/card',parent:'',site:45,instance,depth:0,label:'Card',kind:'column',tag:'div'};
  const frames=new Map([
    ['phone',{frame:'phone',page:'phone-page',build:'shared-build',plan:'plan',inspecting:true,nodes:[{...node,instance:[]}]}],
    ['tablet',{frame:'tablet',page:'tablet-page',build:'shared-build',plan:'plan',inspecting:true,nodes:[node]}],
  ]);
  const s=new DesignSession('http://localhost:5174','test',request);
  s.bridge={frames,feedback:new Set(),select:()=>{},preview:()=>{},measure:()=>{}}as any;
  await s.start();s.navigate('card'); // defaults to the first frame until a frame is chosen
  s.pick('tablet','card');events=[{event:'selection',build:'shared-build',site:45,instance,rows:[row]}];
  const selected=await s.poll();expect(selected.rows.length).toBe(1);expect(s.picked?.frame).toBe('tablet');expect(selected.selecting).toBe(false);
  const count=inspections;await s.poll();expect(inspections).toBe(count);
  // Once both trees know identical instance paths, selection must still stay put.
  frames.get('phone')!.nodes[0].instance=instance;
  await s.poll();expect(s.picked?.frame).toBe('tablet');
  s.pick('phone','card');events=[{event:'selection',build:'shared-build',site:45,instance,rows:[row]}];
  await s.poll();expect(s.picked?.frame).toBe('phone');
});

test('Exact3 waits for the applied digest before timing out frame restoration',async()=>{
  const origin='http://127.0.0.1:5987',file='app.contract';
  const build={files:{[file]:'before'},ir:{tokens:[]},map:{digest:'new',nodes:[]}} as unknown as Build;
  builds.set(origin,build);
  try{
    const s=new DesignSession(origin,'test');
    const node={id:'card',path:'root/card',parent:'',site:45,instance:[],depth:0,label:'Card',kind:'column',tag:'div'};
    const frame={frame:'phone',plan:'old',inspecting:true,nodes:[node]};
    const picks:string[]=[];
    s.bridge={frames:new Map([['phone',frame]]),select:(_:string,id:string)=>picks.push(id)} as any;
    const arm=(elapsed=20000)=>{
      build.files=s.files={[file]:'before'};
      frame.plan='old';
      s.picked={frame:'phone',node};
      s.selection={source:{file,line:10,col:3}};
      s.armRestore({[file]:'after'});
      s.selection=null;
      s.restoring!.since-=elapsed;
    };
    arm();
    expect((await s.poll()).restoring).toBe(true);
    expect(picks).toEqual([]);
    build.files={[file]:'after'};
    expect((await s.poll()).restoring).toBe(true);
    frame.plan='new';
    await s.poll();
    expect(picks).toEqual(['card']);
    s.restoring!.since-=16000;
    expect((await s.poll()).restoring).toBe(false);
    arm();
    build.files={[file]:'unrelated'};
    expect((await s.poll()).restoring).toBe(false);
    arm(121000);
    expect((await s.poll()).restoring).toBe(false);
    // Polling resumed after the deadline with both the build and frame ready.
    arm(121000);
    build.files={[file]:'after'};
    frame.plan='new';
    expect((await s.poll()).restoring).toBe(false);
    expect(picks).toEqual(['card']);
  }finally{builds.delete(origin);}
});

test('Exact3 restores an unchanged caller only after all imported edits publish',async()=>{
  const origin='http://127.0.0.1:5988';
  const before={'app.contract':'caller','cards.contract':'old','app.forma':'light'};
  const after={...before,'cards.contract':'new','app.forma':'dark'};
  const build={files:before,ir:{tokens:[]},map:{digest:'new',nodes:[]}} as unknown as Build;
  builds.set(origin,build);
  try{
    const s=new DesignSession(origin,'test');
    const node={id:'macros',path:'root/macros',parent:'',site:45,instance:[],depth:0,label:'Macros',kind:'column',tag:'div'};
    const frame={frame:'phone',plan:'old',inspecting:true,nodes:[node]};
    const picks:string[]=[];
    s.bridge={frames:new Map([['phone',frame]]),select:(_:string,id:string)=>picks.push(id)} as any;
    const arm=()=>{
      build.files=s.files=before;
      s.picked={frame:'phone',node};
      s.selection={source:{file:'app.contract',line:1040,col:5}};
      s.armRestore(after);
      s.selection=null;
      s.restoring!.since-=20000;
    };
    arm();
    expect((await s.poll()).restoring).toBe(true);
    frame.plan='new';
    build.files={...before,'cards.contract':'new'};
    expect((await s.poll()).restoring).toBe(true);
    expect(picks).toEqual([]);
    build.files=after;
    await s.poll();
    expect(picks).toEqual(['macros']);
    arm();
    build.files={...before,'cards.contract':'unrelated'};
    expect((await s.poll()).restoring).toBe(false);
    expect(picks).toEqual(['macros']);
  }finally{builds.delete(origin);}
});

test('closing an old editor session leaves reconnected previews and hover active',async()=>{
  const calls:any[]=[],builds=[{id:'reconnected',inspector:'new-client'},{id:'old-preview',inspector:'old-client'}];
  const request=(async(_url:string,init:any)=>{
    const body=JSON.parse(init.body);calls.push(body);
    if(body.method==='hello')return Response.json({ok:{builds}});
    return Response.json({ok:{builds:[body.build]}});
  })as typeof fetch;
  const old=new DesignSession('http://localhost:5174','test',request);old.client='old-client';
  await old.close();
  expect(calls.filter(c=>c.method==='inspect')).toEqual([{method:'inspect',client:'old-client',build:'old-preview',on:false}]);
  // Once every preview belongs to the new client, expiry sends no off command.
  calls.length=0;builds[1].inspector='new-client';let cleared=false;
  old.bridge={frames:new Map(),feedback:new Set(),clearLinkedHover:()=>{cleared=true;}}as any;
  await old.close();expect(calls.filter(c=>c.method==='inspect')).toEqual([]);expect(cleared).toBe(false);
});
test('theme colours come from the design and mark literal colours that are off the theme',()=>{
  const colors=themeColors({ir:{tokens:[{name:'ember',kind:'color',fallback:['#e8461fff','#ff6a45ff']},{name:'glass',kind:'color',fallback:['#ffffff9e','#17171fa6']},{name:'space.md',kind:'length',fallback:['16px','16px']},{name:'bad name',kind:'color',fallback:['#000000ff']}]}});
  expect(colors).toEqual([{name:'ember',light:'#e8461f',dark:'#ff6a45'},{name:'glass',light:'#ffffff9e',dark:'#17171fa6'}]);
  expect(themeColors({})).toEqual([]);
  expect(colorFacts('color','ember',colors)).toEqual({swatch:'#e8461f',token:true,offTheme:false});
  expect(colorFacts('background-color','#123456',colors)).toEqual({swatch:'#123456',token:false,offTheme:true});
  expect(colorFacts('background-color','#123456',[])).toMatchObject({offTheme:false});
  expect(colorFacts('color','currentcolor',colors)).toEqual({swatch:'',token:false,offTheme:false});
  expect(colorFacts('width','ember',colors)).toEqual({swatch:'',token:false,offTheme:false});
});

test('failed editMany preserves the draft version and preview error',async()=>{
  const s=new DesignSession('http://localhost:5174','test');
  s.selection={rows:[row]} as any;s.files={};s.poll=async()=>s.view();
  await s.edit(s.version,0,'32');
  s.draftError='Existing preview error';
  const version=s.version,revision=s.drafts.revision,before=s.drafts.serialize(),past=s.drafts.past.slice();
  s.prepare=async(_index,value)=>()=>{if(value==='fail')throw Error('stage failed');s.drafts.stage({...s.drafts.snapshot()[0],value},s.files);};
  await expect(s.editMany(version,[[0,'40'],[0,'fail']])).rejects.toThrow('stage failed');
  expect(s.version).toBe(version);expect(s.draftError).toBe('Existing preview error');
  expect(s.drafts.revision).toBe(revision);expect(s.drafts.serialize()).toBe(before);expect(s.drafts.past).toEqual(past);expect(s.busy).toBe(false);
});
