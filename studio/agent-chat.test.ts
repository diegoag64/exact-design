import {createStudioService} from './studio-service';
import {test,expect,afterAll} from 'bun:test';
import {chmod,mkdtemp,readFile,realpath,rm,symlink,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {appFile,diffLines,mergeChanges,packChange,swapChanges,unpackChange,writeChanges} from '../tools/change-set';
import {instructions,runTool,themeTokens,toolSpecs,type AgentApp} from '../tools/agent-tools';
import {codex,CodexLine,serversOff} from '../tools/agent-codex';
import {ClaudeLine,toolServer} from '../tools/agent-claude';
import {agentEnvironment,findProgram,programPath,type AgentEvent,type AgentStart} from '../tools/agent-provider';
import {AgentService,openApp,type AgentChat,type OpenedApp} from '../tools/agent-chat';
import {fixtureService} from '../tools/agent-fixture';
import {builds,type Build} from '../tools/exact3-inspection';
import {chatService} from '../exact3/tests/chat-service';
import {movedLine} from '../tools/design-session';

const made:string[]=[],pass=async()=>{};
afterAll(()=>Promise.all(made.map(d=>rm(d,{recursive:true,force:true}))));
async function app(files:Record<string,string>={'app.contract':'one\ntwo\nthree\nfour\nfive\n','app.forma':'forma x\n\ntheme\n  page = #fff\n'}){
  const dir=await mkdtemp(join(tmpdir(),'exact-design-test-'));made.push(dir);
  for(const [f,t]of Object.entries(files))await writeFile(join(dir,f),t);
  return {dir,read:(f:string)=>readFile(join(dir,f),'utf8')};
}

test('quitting joins the drawer check even after the chat stream disconnects',async()=>{
  const events:string[]=[],release=Promise.withResolvers<void>();
  const service=new AgentService({providers:[{
    id:'fake',name:'Fake',async open(){throw Error('unused');},
    async status(signal){
      events.push('login');
      signal?.addEventListener('abort',()=>events.push('cancel'));
      await release.promise;
      events.push(signal?.aborted?'closed':'spawn');
      return {ready:false,models:[],command:'',problem:''};
    },
  }]});
  const project='http://127.0.0.1:5274';
  const stream=service.stream({project},new Request(project));
  await stream.body!.cancel();
  const stopped=service.stop().then(()=>events.push('stopped'));
  await Bun.sleep(5);release.resolve();
  await stopped;
  await service.check();
  expect(events).toEqual(['login','cancel','closed','stopped']);
});

for(const phase of ['login','initialize','model/list'])test(`shutdown waits for the model discovery subprocess to exit during ${phase}`,async()=>{
  const {dir}=await app({});
  const program=join(dir,'codex'),pid=join(dir,'pid');
  await writeFile(program,`#!${process.execPath}
    const phase=${JSON.stringify(phase)};
    const pause=()=>Bun.write(${JSON.stringify(pid)},String(process.pid));
    setTimeout(()=>process.exit(1),5000);
    if(process.argv.includes('login')){
      if(phase==='login')pause();
      else{console.log('Logged in using ChatGPT');process.exit(0);}
    }else{
      let input='';
      process.stdin.on('data',chunk=>{
        input+=chunk;
        if(input.includes(phase))pause();
        else if(input.includes('initialize'))console.log(JSON.stringify({id:1,result:{}}));
      });
    }
  `);
  await chmod(program,0o700);
  const service=new AgentService({providers:[codex]});
  const path=process.env.PATH;
  try{
    process.env.PATH=dir;
    expect(findProgram('codex')).toBe(program);
    void service.check();
  }finally{process.env.PATH=path;}
  try{
    for(let n=0;n<200&&!existsSync(pid);n++)await Bun.sleep(10);
    expect(existsSync(pid)).toBe(true);
  }finally{await service.stop();}
  const child=Number(await readFile(pid,'utf8'));
  expect(child).toBeGreaterThan(0);
  expect(()=>process.kill(child,0)).toThrow(/ESRCH|No such process/i);
});

test('shutdown waits for stalled and active chat processes that ignore SIGTERM',async()=>{
  const {dir}=await app();
  const phases=['thread/start','turn/start','claude'];
  const providers=await Promise.all(phases.map(async phase=>{
    const id=phase.replace('/','-'),program=join(dir,id);
    await writeFile(program,`#!${process.execPath}
      process.on('SIGTERM',()=>{});
      setTimeout(()=>process.exit(1),9000);
      const phase=${JSON.stringify(phase)};
      for await(const line of console){
        const m=JSON.parse(line);
        if(m.method===phase||phase==='claude'){
          await Bun.write(${JSON.stringify(program+'.pid')},String(process.pid));
          break;
        }
        if(m.id!==undefined)console.log(JSON.stringify({id:m.id,result:{thread:{id:'fake'}}}));
      }
    `);
    await chmod(program,0o700);
    return {id,name:id,status:async()=>({ready:true,models:[],command:'',problem:''}),
      open:(start:AgentStart)=>phase==='claude'?new ClaudeLine(start).open(program):new CodexLine(start).open([program])};
  }));
  const service=new AgentService({open:async()=>({dir,plan:async()=>({})}),providers});
  const sends=providers.map(({id},n)=>service.chat('http://127.0.0.1:'+(5274+n)).send('first','',id+'/model',''));
  const pids=providers.map(({id})=>join(dir,id+'.pid'));
  try{
    for(let n=0;n<300&&!pids.every(file=>existsSync(file));n++)await Bun.sleep(10);
    expect(pids.every(file=>existsSync(file))).toBe(true);
    // New chat detaches the active Codex line just before the launcher quits.
    await service.chat('http://127.0.0.1:5275').clear();
  }finally{await service.stop();}
  for(const file of pids){
    const pid=Number(await readFile(file,'utf8'));
    expect(pid).toBeGreaterThan(0);
    expect(()=>process.kill(pid,0)).toThrow(/ESRCH|No such process/i);
  }
  await Promise.all(sends);
},8000);

test('shutdown drains a two-file revert before closing the chat',async()=>{
  const a=await app({'app.contract':'new','app.forma':'new'});
  const first=Promise.withResolvers<void>(),resume=Promise.withResolvers<void>();
  const events:string[]=[];
  const service=new AgentService({open:async()=>({dir:a.dir,plan:async()=>({})}),drafting:()=>false,
    async swap(dir,files,redo){
      const written=await swapChanges(dir,files.slice(0,1),redo,async()=>{});
      events.push('first');first.resolve();await resume.promise;
      written.push(...await swapChanges(dir,files.slice(1),redo,async()=>{}));
      events.push('second');return written;
    }});
  const change=packChange({id:'pair',identity:'',files:['app.contract','app.forma'].map(file=>({file,before:'old',after:'new'}))});
  const pending=service.action({project:'http://127.0.0.1:5274',op:'revert',change});
  await first.promise;
  const stopped=service.stop().then(()=>events.push('closed'));
  await Bun.sleep(5);resume.resolve();
  expect((await pending).ok).toBe(true);
  await stopped;
  expect(events).toEqual(['first','second','closed']);
  expect(await a.read('app.forma')).toBe('old');
});

test('shutdown cancels a pending app lookup and closes a provider that opens late',async()=>{
  const {dir}=await app();
  for(const stage of ['lookup','provider']){
    const lookup=Promise.withResolvers<OpenedApp>();
    const opening=Promise.withResolvers<void>(),ready=Promise.withResolvers<void>();
    const events:string[]=[];
    const service=new AgentService({open:()=>lookup.promise,providers:[{
      id:'fake',name:'Fake',status:async()=>({ready:true,models:[],command:'',problem:''}),
      async open(){
        events.push('open');opening.resolve();await ready.promise;
        return {send(){events.push('send');},interrupt(){},stop(){events.push('stop');}};
      },
    }]});
    const url='http://127.0.0.1:5274',chat=service.chat(url);
    const pending=chat.send('first','','fake/model','');
    await chat.send('queued','','fake/model','');
    lookup.resolve({dir,plan:async()=>({})});
    if(stage==='provider')await opening.promise;
    const stopped=service.stop().then(()=>events.push('closed'));
    await Bun.sleep(5);
    ready.resolve();
    await Promise.all([pending,stopped]);
    expect(events.pop()).toBe('closed');
    expect(events).toEqual(stage==='lookup'?[]:['open','stop']);
    expect((await service.action({op:'send',project:url,text:'late',model:'fake/model'})).ok).toBe(false);
  }
});

test('the provider check confines chat to its private Exact3 app and keeps TypeScript read-only',async()=>{
  const origin='http://127.0.0.1:5988';
  const copy=await app({'app.ts':'export function data() { return 1; }'});
  const dir=await realpath(copy.dir);
  const service=await chatService('fixture',origin,dir);
  try{
    builds.set(origin,{dir} as Build);
    expect((await service.deps.open(origin)).dir).toBe(dir);
    expect(await instructions(dir)).toContain('read app.ts');
    expect((await appFile(dir,'app.ts')).path).toBe(join(dir,'app.ts'));
    await expect(appFile(dir,'app.ts',true)).rejects.toThrow('read-only');
    await expect(service.deps.open('http://127.0.0.1:5989')).rejects.toThrow('paired Ember');
    builds.set(origin,{dir:dir+'-other'} as Build);
    await expect(service.deps.open(origin)).rejects.toThrow('disposable Ember');
  }finally{service.stop();builds.delete(origin);}
});

test('a batch is checked as a whole before any of it is written',async()=>{
  const a=await app(),changes=[{file:'app.contract',before:await a.read('app.contract'),after:'new\n'},{file:'new.contract',before:null,after:'made\n'}];
  let seen:any;
  await expect(writeChanges(a.dir,changes,async(_d,_f,text,others)=>{seen={text,others};throw new Error('line 1: no');})).rejects.toThrow('line 1');
  expect(seen.text).toBe('new\n');expect(Object.keys(seen.others)).toContain('new.contract');
  expect(await a.read('app.contract')).toStartWith('one');expect(existsSync(join(a.dir,'new.contract'))).toBe(false);
  await writeChanges(a.dir,changes,pass);expect(await a.read('new.contract')).toBe('made\n');
  await expect(writeChanges(a.dir,changes,pass)).rejects.toThrow('changed since');
  // Undoing compiles the app without the file it removes, before removing it.
  let others:any;
  await expect(swapChanges(a.dir,changes,false,async(_d,_f,_t,o)=>{others=o;throw new Error('needs new.contract');})).rejects.toThrow('needs');
  expect(others).toMatchObject({'new.contract':null});expect(await a.read('new.contract')).toBe('made\n');
  await swapChanges(a.dir,changes,false,pass);
  expect(await a.read('app.contract')).toStartWith('one');expect(existsSync(join(a.dir,'new.contract'))).toBe(false);
});
test('undo and redo keep later edits to other lines, and refuse the same lines',async()=>{
  const a=await app(),before=await a.read('app.contract'),change=[{file:'app.contract',before,after:before.replace('one','ONE')}];
  await writeChanges(a.dir,change,pass);
  await writeFile(join(a.dir,'app.contract'),(await a.read('app.contract')).replace('five','FIVE'));
  await swapChanges(a.dir,change,false,pass);expect(await a.read('app.contract')).toBe('one\ntwo\nthree\nfour\nFIVE\n');
  await swapChanges(a.dir,change,true,pass);expect(await a.read('app.contract')).toBe('ONE\ntwo\nthree\nfour\nFIVE\n');
  await writeFile(join(a.dir,'app.contract'),'mine\ntwo\nthree\nfour\nFIVE\n');
  await expect(swapChanges(a.dir,change,false,pass)).rejects.toThrow('same lines');
  expect(await a.read('app.contract')).toStartWith('mine');
});
test('only source inside the app can be reached',async()=>{
  const a=await app(),outside=await app({'secret.contract':'x'});
  await symlink(outside.dir,join(a.dir,'link'));
  for(const file of ['../x.contract','/etc/passwd','link/secret.contract','.exact/a.ts','node_modules/a.ts','app.json',''])await expect(appFile(a.dir,file)).rejects.toThrow();
  await expect(appFile(a.dir,'other.ts',true)).rejects.toThrow('read-only');
  await expect(appFile(a.dir,'screens/new.contract',true)).rejects.toThrow('top-level');
});
test('an answer’s writes fold into one change, shown with each old line above its new one',async()=>{
  const merged=mergeChanges([{file:'a',before:'1',after:'2'}],[{file:'a',before:'2',after:'3'},{file:'b',before:'x',after:'y'}]);
  expect(merged).toEqual([{file:'a',before:'1',after:'3'},{file:'b',before:'x',after:'y'}]);
  expect(mergeChanges(merged,[{file:'a',before:'3',after:'1'}])).toHaveLength(1);
  const diff=await diffLines({file:'a',before:'a\nb\nc\nd\n',after:'A\nB\nc\nd\ne\n'});
  expect(diff.lines.map(l=>`${l.kind}:${l.text}`)).toEqual(['remove:a','add:A','remove:b','add:B','gap:','add:e']);
  expect([diff.added,diff.removed]).toEqual([3,2]);
});
test('a selected element is found on its new line',()=>{
  const before='a\nb\n  text "Hi" testId="hi"\nd';
  expect(movedLine(before,'new\n'+before,3)).toBe(4);
  expect(movedLine(before,before+'\nmore',3)).toBe(3);
  expect(movedLine(before,'a\nb\n  row\n    text "Hello" size=2 testId="hi"\nd',3)).toBe(4);
});
test('the tools read, search, restyle and edit, and explain a refusal',async()=>{
  const a=await app(),tool:AgentApp={dir:a.dir,write:c=>writeChanges(a.dir,c,pass),plan:async ops=>({'app.forma':(await a.read('app.forma')).replace('#fff',(ops[0] as any).value)})};
  expect(toolSpecs().map(t=>t.name)).toEqual(['read_source','search_source','set_theme','edit_source','lookup']);
  expect((await runTool(tool,'read_source',{file:'app.contract',from:2,to:3})).text).toContain('2\ttwo\n3\tthree');
  expect((await runTool(tool,'search_source',{query:'^t',regex:true})).text).toContain('3 matching lines');
  for(const query of ['(a+)+$','(\\w*)*x','(a)\\1'])expect((await runTool(tool,'search_source',{query,regex:true})).text).toContain('too complex');
  const theme=await runTool(tool,'set_theme',{summary:'Darker',tokens:[{name:'page',value:'#000'}]});
  expect(theme.swatches).toEqual([{name:'page',before:'#fff',after:'#000'}]);
  const edit=(edits:object[])=>runTool(tool,'edit_source',{summary:'x',edits});
  expect((await edit([{file:'app.contract',old:'nine',new:'x'}])).text).toContain('not found');
  expect((await edit([{file:'app.contract',old:'e',new:'x'}])).text).toContain('appears');
  expect((await edit([{file:'app.contract',old:'two',new:'2'},{file:'app.contract',old:'2\nthree',new:'3'}])).error).toBeUndefined();
  expect(await a.read('app.contract')).toBe('one\n3\nfour\nfive\n');
  expect((await runTool(tool,'shell',{})).error).toBe(true);
  expect([...themeTokens('theme\n  a = #fff\n  b: color = light-dark(#fff, #000)\nstyles\n  c = 1')]).toEqual([['a','#fff'],['b','light-dark(#fff, #000)']]);
});

function line(){
  const events:AgentEvent[]=[],sent:any[]=[],calls:any[]=[];let receive:(m:any)=>void=()=>{},closed:(p:string)=>void=()=>{};
  const start:AgentStart={model:'m',instructions:'i',tools:toolSpecs(),emit:e=>{events.push(e);},call:async(name,input)=>{calls.push([name,input]);return {text:'ok'};}};
  const make=(r:typeof receive,c:typeof closed)=>{receive=r;closed=c;return {start:async()=>'/tmp/x',stop(){},write(m:any){sent.push(m);if(m.id!==undefined&&m.method)queueMicrotask(()=>receive({id:m.id,result:m.method==='thread/start'?{thread:{id:'t'}}:m.method==='turn/start'?{turn:{id:'u'}}:{}}));}};};
  return {events,sent,calls,start,make,receive:(m:any)=>receive(m),closed:(p:string)=>closed(p)};
}
test('shutdown cancels a Codex handshake without waiting for its timeout',async()=>{
  const {dir}=await app(),opening=Promise.withResolvers<void>();
  const events:string[]=[];
  const service=new AgentService({open:async()=>({dir,plan:async()=>({})}),providers:[{
    id:'fake',name:'Fake',status:async()=>({ready:true,models:[],command:'',problem:''}),
    async open(start){
      return new CodexLine(start,()=>({start:async()=>dir,
        write(){opening.resolve();},stop(){events.push('stop');}})).open(['fake']);
    },
  }]});
  const pending=service.chat('http://127.0.0.1:5274').send('first','','fake/model','');
  await opening.promise;
  await service.stop();
  expect(events).toEqual(['stop']);
  await pending;
});

test('Codex gets the studio’s tools and nothing else',async()=>{
  const l=line(),codex=new CodexLine(l.start,l.make);await codex.open(['codex']);
  const thread=l.sent.find(m=>m.method==='thread/start').params;
  expect(thread).toMatchObject({sandbox:'read-only',approvalPolicy:'never',ephemeral:true});expect(thread.dynamicTools).toHaveLength(5);
  codex.send('hi');await Bun.sleep(1);
  l.receive({method:'item/agentMessage/delta',params:{threadId:'t',delta:'Hello'}});
  l.receive({id:'x',method:'item/tool/call',params:{tool:'read_source',arguments:'{"file":"a"}'}});
  l.receive({id:'y',method:'item/commandExecution/requestApproval',params:{}});await Bun.sleep(1);
  expect(l.calls).toEqual([['read_source',{file:'a'}]]);
  expect(l.sent.find(m=>m.id==='x').result.success).toBe(true);expect(l.sent.find(m=>m.id==='y').result.decision).toBe('decline');
  l.receive({method:'thread/tokenUsage/updated',params:{threadId:'t',tokenUsage:{total:{inputTokens:100,cachedInputTokens:80,outputTokens:5}}}});
  expect(l.events.pop()).toEqual({type:'usage',usage:{fresh:20,cached:80,written:5,dollars:null}});
  l.receive({method:'turn/completed',params:{threadId:'t',turn:{status:'failed',error:{message:'Limit reached'}}}});
  expect(l.events).toEqual([{type:'text',delta:'Hello'},{type:'done',error:'Limit reached'}]);
  codex.send('again');l.closed('gone');expect(l.events.at(-1)).toEqual({type:'done',error:'gone'});
  expect(serversOff('[{"name":"a b","transport":{"type":"stdio"}},{"name":"c","transport":{"type":"http"}}]')[0]).toBe('mcp_servers={"a b"={enabled=false,command="false"},"c"={enabled=false,url="http://127.0.0.1:9/"}}');
});
test('Claude reports its answer, and a stop is not an error',async()=>{
  const l=line(),claude=new ClaudeLine(l.start,l.make);await claude.open('claude');
  try{
    claude.send('hi');
    l.receive({type:'stream_event',event:{type:'content_block_start',content_block:{type:'tool_use',name:'mcp__studio__edit_source'}}});
    l.receive({type:'stream_event',event:{type:'content_block_delta',delta:{type:'text_delta',text:'Done'}}});
    l.receive({type:'result',subtype:'success'});
    expect(l.events).toEqual([{type:'writing'},{type:'text',delta:'Done'},{type:'done'}]);
    l.receive({type:'result',subtype:'success',total_cost_usd:0.5,modelUsage:{a:{inputTokens:2,cacheCreationInputTokens:8,cacheReadInputTokens:30,outputTokens:4}}});
    expect(l.events.pop()).toEqual({type:'usage',usage:{fresh:10,cached:30,written:4,dollars:0.5}});
    claude.send('more');claude.interrupt();l.receive({type:'result',subtype:'error_during_execution',is_error:true});
    expect(l.events.at(-1)).toEqual({type:'done'});
  }finally{claude.stop();}
});
test('Claude’s tool server answers only to its token',async()=>{
  const l=line(),server=toolServer(l.start),post=(token:string)=>fetch(server.url,{method:'POST',headers:{authorization:`Bearer ${token}`},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'lookup',arguments:{}}})});
  try{
    expect((await post('guess')).status).toBe(403);expect(l.calls).toHaveLength(0);
    expect((await (await post(server.token)).json()).result.content[0].text).toBe('ok');
    server.hold(true);expect((await (await post(server.token)).json()).result.isError).toBe(true);
  }finally{server.stop();}
});
test('the programs run as the person’s terminal would, without API keys',()=>{
  const {PATH,OPENAI_API_KEY,ANTHROPIC_API_KEY}=process.env;
  try{
    process.env.PATH='/a/node_modules/.bin:/b/bin';process.env.OPENAI_API_KEY=process.env.ANTHROPIC_API_KEY='k';
    expect(programPath()).toStartWith('/b/bin:');
    expect(agentEnvironment()).not.toHaveProperty('OPENAI_API_KEY');expect(agentEnvironment()).not.toHaveProperty('ANTHROPIC_API_KEY');
  }finally{for(const [k,v]of Object.entries({PATH,OPENAI_API_KEY,ANTHROPIC_API_KEY}))if(v===undefined)delete process.env[k];else process.env[k]=v;}
});
test('the chat only opens apps on this computer',async()=>{
  await expect(openApp('http://example.com')).rejects.toThrow('running on this computer');
});

const idle=async(chat:AgentChat)=>{for(let i=0;i<400&&chat.snapshot().state!=='idle';i++)await Bun.sleep(10);return chat.snapshot();};
test('an answer saves, records itself, and can be undone and redone',async()=>{
  const service=fixtureService(),act=(op:string,more={})=>service.action({project:'http://127.0.0.1:5999',op,...more}),chat=service.chat('http://127.0.0.1:5999');
  await act('send',{text:'make it blue',model:'codex/fixture',context:'Home'});
  const done=await idle(chat),card=done.entries.at(-1)!;
  expect(done.entries.map(e=>e.kind)).toEqual(['user','text','step','step','text','changes']);
  expect(done.entries[0].detail).toBe('Home');
  expect(done.tokens).toBe('13k tokens');expect(done.tokenDetail).toBe('This chat · 12k read and 850 written, plus 48k reread from cache');
  expect(card).toMatchObject({text:'Cooler blue palette',state:'applied'});expect(card.swatches.map(s=>s.name)).toEqual(['accent','page']);
  const source=()=>readFile(join(chat.app!.dir,'app.forma'),'utf8');
  expect(await source()).toContain('#2f6df6');
  expect((await act('undo',{id:card.id})).ok).toBe(true);expect(await source()).not.toContain('#2f6df6');
  expect((await act('redo',{id:card.id})).ok).toBe(true);expect(await source()).toContain('#2f6df6');
  expect((await act('undo',{id:card.id,identity:'another app'})).error).toContain('different app');expect(await source()).toContain('#2f6df6');
  // Records stay until the timeline confirms it saved them.
  const taken=(await act('records')).records;
  expect(taken.map(r=>r.kind)).toEqual(['ai','ai-undo','ai-redo']);expect((await act('records')).records).toEqual([]);expect(chat.snapshot().records).toBe(0);
  await act('recorded',{seqs:taken.slice(0,2).map((r:any)=>r.seq)});
  await act('clear');expect(chat.snapshot()).toMatchObject({entries:[],tokens:''});service.stop();
});
test('comparing shows the build from before an answer until something changes',async()=>{
  const service=fixtureService(),seen:any[]=[];let released=0;
  Object.assign(service.deps,{hold:async()=>({id:'b'.repeat(32),release(){released++;}}),compare:(_url:string,build:string,shown:boolean)=>{seen.push([build.slice(0,1),shown]);}});
  const chat=service.chat('http://127.0.0.1:5996'),act=(op:string,id='')=>service.action({project:'http://127.0.0.1:5996',op,id});
  void chat.send('make it blue','','codex/fixture','');await Bun.sleep(20);
  const card=(await idle(chat)).entries.at(-1)!;expect(card.compare).toBe(true);expect(chat.snapshot().latest).toBe(card.id);
  await act('before',card.id);expect(chat.snapshot().before).toBe(card.id);
  await act('after',card.id);expect(chat.snapshot().before).toBe('');
  await act('before',card.id);expect((await act('undo',card.id)).ok).toBe(true);
  expect(chat.snapshot()).toMatchObject({before:'',latest:''});
  expect(seen).toEqual([['b',true],['b',false],['b',true],['',false]]);
  expect((await act('before','nope')).ok).toBe(false);
  // Comparing changes neither the source nor the timeline: the answer and its one undo are all there is to record.
  expect((await act('records')).records.map((r:any)=>r.kind)).toEqual(['ai','ai-undo']);
  await act('clear');expect(released).toBe(1);service.stop();
});
test('Before on an earlier answer is built without just that answer',async()=>{
  const service=fixtureService(),seen:any[]=[],built:any[]=[];let released=0;
  Object.assign(service.deps,{hold:async()=>({id:'b'.repeat(32),release(){}}),compare:(_url:string,build:string,shown:boolean)=>{seen.push([build.slice(0,1),shown]);},
    without:async(_url:string,_dir:string,changes:any[])=>{built.push(changes.map(c=>c.file));await Bun.sleep(30);return {id:'c'.repeat(32),release(){released++;}};}});
  const chat=service.chat('http://127.0.0.1:5994'),act=(op:string,id='')=>service.action({project:'http://127.0.0.1:5994',op,id});
  void chat.send('make it blue','','codex/fixture','');await Bun.sleep(20);
  const first=(await idle(chat)).entries.at(-1)!,source=join(chat.app!.dir,'app.forma');
  await writeFile(source,(await readFile(source,'utf8')).replace(/#2f6df6/g,'#000000'));
  void chat.send('make it blue','','codex/fixture','');await Bun.sleep(20);
  const second=(await idle(chat)).entries.at(-1)!;expect(second.id).not.toBe(first.id);
  expect(chat.snapshot().latest).toBe(second.id);expect(first.compare).toBe(true);
  // The latest answer uses the build kept from before it; an earlier one is built while its button says so.
  await act('before',second.id);expect(built).toEqual([]);
  const pending=act('before',first.id);await Bun.sleep(10);expect(chat.snapshot().preparing).toBe(first.id);
  expect((await pending).ok).toBe(true);expect(chat.snapshot()).toMatchObject({before:first.id,preparing:''});
  expect(built).toEqual([['app.forma']]);
  await act('after',first.id);await act('before',first.id);expect(built).toHaveLength(1);
  // Sending drops the earlier build, and so does one overtaken while it was made.
  void chat.send('a question','','codex/fixture','');expect(released).toBe(1);await idle(chat);
  const again=act('before',first.id);await Bun.sleep(5);await act('before',second.id);await again;
  expect(chat.snapshot().before).toBe(second.id);expect(released).toBe(2);
  expect(seen).toEqual([['b',true],['',false],['c',true],['c',false],['c',true],['',false],['b',true]]);
  await act('clear');service.stop();
});
test('a message sent while working waits its turn, and stopping makes way for it',async()=>{
  const service=fixtureService(),chat=service.chat('http://127.0.0.1:5998');
  void chat.send('slow','','codex/fixture','');await Bun.sleep(150);
  void chat.send('a question','','codex/fixture','');expect(chat.snapshot().queued).toBe('a question');
  expect(chat.unqueue()).toBe('a question');expect(chat.snapshot().queued).toBe('');
  void chat.send('a question','','codex/fixture','');chat.stop();
  for(let i=0;i<200&&chat.snapshot().entries.at(-1)?.kind!=='text';i++)await Bun.sleep(10);
  const done=await idle(chat);expect(done.entries.map(e=>e.kind)).toEqual(['user','step','user','text']);expect(done.entries[1].text).toBe('Stopped');
  void chat.send('fail','','codex/fixture','');await Bun.sleep(20);
  expect((await idle(chat)).entries.at(-1)).toMatchObject({kind:'error',text:'The model could not answer.'});service.stop();
});
test('a save waiting for the earlier build is dropped when the person stops',async()=>{
  const service=fixtureService();let release=0,held=()=>{};
  Object.assign(service.deps,{hold:()=>new Promise(done=>{held=()=>done({id:'b'.repeat(32),release(){release++;}});})});
  const chat=service.chat('http://127.0.0.1:5995');void chat.send('make it blue','','codex/fixture','');
  for(let i=0;i<200&&chat.snapshot().activity!=='Writing changes'&&!chat.snapshot().entries.some(e=>e.detail==='write');i++)await Bun.sleep(10);
  await Bun.sleep(30);chat.stop();held();
  const done=await idle(chat);
  expect(done.entries.some(e=>e.kind==='changes')).toBe(false);expect(release).toBe(1);
  expect(await readFile(join(chat.app!.dir,'app.forma'),'utf8')).not.toContain('#2f6df6');service.stop();
});
test('unapplied design changes hold back the chat’s saves',async()=>{
  const service=fixtureService();(service.deps as any).drafting=()=>true;
  const chat=service.chat('http://127.0.0.1:5997');void chat.send('make it blue','','codex/fixture','');await Bun.sleep(20);
  const done=await idle(chat);expect(done.entries.some(e=>e.kind==='changes')).toBe(false);
  expect(await readFile(join(chat.app!.dir,'app.forma'),'utf8')).not.toContain('#2f6df6');service.stop();
});

test('a kept change packs small and reads back, and anything else is refused',()=>{
  const text=Array.from({length:2000},(_,i)=>`  row gap=${i} padding="${i%7}px" testId="row-${i}"`).join('\n'),change={id:'c',identity:'app-x',files:[{file:'app.contract',before:text,after:text.replace('gap=40 ','gap=41 ')},{file:'new.contract',before:null,after:'made\n'}]};
  const packed=packChange(change);
  expect(packed).toStartWith('c1.');expect(packed.length).toBeLessThan(text.length/2);expect(unpackChange(packed)).toEqual(change);
  for(const bad of ['','nope','c1.AAAA',packChange({...change,files:[]}),packChange({...change,files:[{file:'a',before:1 as any,after:''}]})])expect(()=>unpackChange(bad)).toThrow('didn’t keep');
  expect(packChange({...change,files:[{file:'big',before:null,after:Array.from({length:60000},()=>crypto.randomUUID()).join('')}]})).toBe('');
});
test('the timeline reverts a change after the helper restarts, with the same checks as Undo',async()=>{
  const url='http://127.0.0.1:5993',first=fixtureService(),chat=first.chat(url);
  void chat.send('make it blue','','codex/fixture','');await Bun.sleep(20);await idle(chat);
  const [record]=(await first.action({project:url,op:'records'})).records as any[];
  expect(record).toMatchObject({kind:'ai',label:'Cooler blue palette'});expect(record.ref).toBeTruthy();
  const source=join(chat.app!.dir,'app.forma'),read=()=>readFile(source,'utf8'),edit=async(from:string,to:string)=>writeFile(source,(await read()).replace(from,to));
  // While the card is there, the timeline and the card are one state, and the timeline's own request adds no record.
  expect((await first.action({project:url,op:'revert',change:record.kept})).ok).toBe(true);
  expect(chat.snapshot().entries.at(-1)!.state).toBe('undone');expect(await read()).not.toContain('#2f6df6');
  expect((await first.action({project:url,op:'reapply',change:record.kept})).ok).toBe(true);
  expect(chat.snapshot()).toMatchObject({records:0});expect(chat.snapshot().entries.at(-1)!.state).toBe('applied');
  first.stop();
  // A new helper knows nothing of the conversation: the change is what the timeline kept.
  const second=fixtureService();Object.assign(second.deps,{open:first.deps.open});
  const act=(op:string,more={})=>second.action({project:url,op,change:record.kept,...more});
  expect(second.chat(url).snapshot().entries).toEqual([]);
  await edit('forma fixture','forma fixture-two');
  expect((await act('revert')).ok).toBe(true);expect(await read()).not.toContain('#2f6df6');expect(await read()).toStartWith('forma fixture-two');
  expect((await act('revert')).ok).toBe(true);expect(await read()).not.toContain('#2f6df6');
  expect((await act('reapply')).ok).toBe(true);expect(await read()).toContain('#2f6df6');expect(await read()).toStartWith('forma fixture-two');
  expect((await second.action({project:url,op:'records'})).records).toEqual([]);
  // Nothing is written when the same lines changed since, when another app answers, or while design changes wait.
  await edit('#2f6df6','#00ff00');
  const refused=await act('revert');
  expect(refused).toMatchObject({ok:false,error:'The same lines of app.forma changed since, so this can’t be reverted on its own.'});expect(await read()).toContain('#00ff00');
  await edit('#00ff00','#2f6df6');
  expect((await act('revert',{identity:'another app'})).error).toContain('different app');
  (second.deps as any).drafting=()=>true;expect((await act('revert')).error).toContain('Apply or discard');(second.deps as any).drafting=()=>false;
  expect((await act('revert',{change:'c1.nope'})).error).toContain('didn’t keep');
  expect(await read()).toContain('#2f6df6');
  // Another app at the address, such as another checkout: the change stays with the folder it was made in.
  const third=fixtureService();
  expect((await third.action({project:url,op:'revert',change:record.kept})).error).toContain('made in a different app');
  // An answer in progress is not interrupted.
  void second.chat(url).send('slow','','codex/fixture','');await Bun.sleep(100);
  expect((await act('revert')).error).toContain('Wait for the answer');second.chat(url).stop();await idle(second.chat(url));
  expect((await act('revert')).ok).toBe(true);expect(await read()).not.toContain('#2f6df6');
  second.stop();third.stop();
});
test('the timeline keeps one entry for an answer through undo, redo, a restart and a revert',async()=>{
  const url='http://127.0.0.1:5992',files=new Map<string,string>();
  const fs:any={readFile:async(p:string)=>{if(!files.has(p))throw {code:'ENOENT'};return new TextEncoder().encode(files.get(p));},atomicWriteFile:async(p:string,b:Uint8Array)=>{files.set(p,new TextDecoder().decode(b));},mkdir:async()=>{},
    readdir:async(dir:string)=>[...new Set([...files.keys()].filter(p=>p.startsWith(dir+'/')).map(p=>p.slice(dir.length+1).split('/')[0]))].sort()};
  let service=fixtureService();const open=service.deps.open,original=globalThis.fetch;
  globalThis.fetch=(async(input:any,init:any)=>{
    const path=new URL(String(input)).pathname,body=init?.body?JSON.parse(init.body):{};
    if(path==='/agent/action')return Response.json(await service.action(body));
    throw new Error(`Unexpected request ${path}`);
  }) as typeof fetch;
  try{
    const operations=createStudioService('http://127.0.0.1:5175',()=>fetch),call=(source:string,args:unknown[]):Promise<any>=>Promise.resolve(operations[source](args,{fs}));
    const chat=service.chat(url),act=(op:string,id='')=>call('chatAct',['',url,op,'','','',id]);
    void chat.send('make it blue','','codex/fixture','');await Bun.sleep(20);const card=(await idle(chat)).entries.at(-1)!;
    const source=join(chat.app!.dir,'app.forma'),read=()=>readFile(source,'utf8'),timeline=async()=>(await call('history',[''])).entries.filter((e:any)=>e.actor==='ai');
    expect((await call('chatRecord',['',url])).ok).toBe(true);
    expect(await timeline()).toMatchObject([{kind:'ai',label:'Cooler blue palette',state:'applied',revertable:true}]);
    // Flipping the card back and forth changes the entry's state, and adds nothing.
    for(const [op,state]of [['undo','reverted'],['redo','applied'],['undo','reverted'],['redo','applied']]){
      expect((await act(op,card.id)).ok).toBe(true);await call('chatRecord',['',url]);
      expect((await timeline()).map((e:any)=>e.state)).toEqual([state]);
    }
    const [entry]=await timeline();
    // The timeline's Revert reaches the card while it exists.
    expect((await act('revert',entry.id)).ok).toBe(true);expect(chat.snapshot().entries.at(-1)!.state).toBe('undone');expect((await timeline())[0].state).toBe('reverted');
    expect((await act('reapply',entry.id)).ok).toBe(true);expect(chat.snapshot().entries.at(-1)!.state).toBe('applied');
    // The helper restarts, and the chat is gone. The entry still takes its change back, and puts it in again.
    service.stop();service=fixtureService();Object.assign(service.deps,{open});
    expect((await act('revert',entry.id)).ok).toBe(true);expect(await read()).not.toContain('#2f6df6');expect(await timeline()).toMatchObject([{id:entry.id,state:'reverted'}]);
    expect((await act('reapply',entry.id)).ok).toBe(true);expect(await read()).toContain('#2f6df6');expect(await timeline()).toMatchObject([{id:entry.id,state:'applied'}]);
    // A refusal says why, and the entry keeps its state.
    await writeFile(source,(await read()).replace('#2f6df6','#00ff00'));
    expect(await act('revert',entry.id)).toMatchObject({ok:false,error:'The same lines of app.forma changed since, so this can’t be reverted on its own.'});
    expect((await timeline())[0].state).toBe('applied');
    expect((await act('revert','no such entry')).error).toContain('didn’t keep');
    expect((await call('history',[''])).entries.filter((e:any)=>e.kind.startsWith('ai'))).toHaveLength(1);
  }finally{globalThis.fetch=original;service.stop();}
});
