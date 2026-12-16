import {builds as exact3Builds,propose} from './exact3-inspection';
import {readFile} from 'node:fs/promises';
import {isAbsolute,resolve} from 'node:path';
import {projectUrl} from '../studio/project';
import {agentTools,instructions,runTool,toolSpecs,type AgentApp,type ThemeSwatch} from './agent-tools';
import type {AgentEvent,AgentUsage,AgentLine,AgentModel,AgentProvider} from './agent-provider';
import {buildWith,holdBuild,type HeldBuild} from './app-builds';
import {diffLines,mergeChanges,packChange,sourceFiles,swapChanges,swappedChanges,unpackChange,writeChanges,type DiffLine,type SourceChange} from './change-set';
import {followSource,unappliedDraft} from './design-session';
import {bridgeFor} from './element-bridge';
import {folderIdentity} from './project-identity';

export type ChatFile={file:string;added:number;removed:number;lines:DiffLine[]};
/** One row of the transcript. `kind`: user, text, step (what the model is doing), changes (what an answer changed), error. */
export type ChatEntry={id:string;kind:'user'|'text'|'step'|'changes'|'error';text:string;state:string;detail:string;files:ChatFile[];swatches:ThemeSwatch[];compare:boolean};
/** What the timeline saves for a change. `ref` names the change, so its undo and redo update the entry it already has.
 *  `kept` (on `ai` only) is the change itself, packed: the timeline hands it back to revert the change once this
 *  conversation is gone. */
export type ChatRecord={time:string;kind:'ai'|'ai-undo'|'ai-redo';ref:string;kept:string;label:string;target:string;changes:{target:string;property:string;before:string;after:string}[]};
type RecoverAnswer=(record:ChatRecord)=>Promise<void>;
export type ChatProvider={id:string;name:string;ready:boolean;problem:string;command:string;models:AgentModel[]};
export type ChatSnapshot={state:'idle'|'working'|'stopping';activity:string;elapsed:number;entries:ChatEntry[];queued:string;providers:ChatProvider[];models:AgentModel[];checked:boolean;records:number;before:string;preparing:string;latest:string;tokens:string;tokenDetail:string;error:string};

/** The app at an address, through its design server. It names its folder only to programs on this computer. */
export type OpenedApp={dir:string;plan:AgentApp['plan']};
export async function openApp(url:string,request:typeof fetch=fetch):Promise<OpenedApp>{
  const origin=projectUrl(url),u=new URL(origin);
  if(u.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(u.hostname))throw new Error('The chat can only change apps running on this computer.');
  const build=exact3Builds.get(origin);
  if(build)return {dir:build.dir,plan:ops=>propose(build,ops)};
  const offline=()=>{throw new Error('The app’s server isn’t running. Start it, then try again.');};
  const token=String((await request(`${origin}/__forma/token`,{redirect:'error',signal:AbortSignal.timeout(4000)}).then(r=>r.ok?r.json():null).catch(()=>null))?.token??'')||offline();
  const call=async(body:object)=>{
    const r=await request(`${origin}/__forma`,{method:'POST',redirect:'error',signal:AbortSignal.timeout(60000),headers:{'content-type':'application/json','x-exact-forma-token':token as string},body:JSON.stringify(body)});
    const data:any=await r.json();
    if(!r.ok||data.error){const d=data.error?.diagnostics?.[0];throw new Error(d?`${d.file}:${d.line}: ${d.message}`:data.error?.message??'The design server refused this change.');}
    return data.ok??data;
  };
  const hello=await call({method:'hello'});
  if(hello.local!==true||typeof hello.app!=='string'||!isAbsolute(hello.app))throw new Error('This app doesn’t say where its source is, so the chat can’t change it.');
  return {dir:hello.app,plan:async ops=>(await call({method:'propose',texts:true,ops})).texts??{}};
}

const empty={detail:'',files:[],swatches:[],compare:false};
const unused:AgentUsage={fresh:0,cached:0,written:0,dollars:0};
const addUsage=(a:AgentUsage,b:AgentUsage):AgentUsage=>({fresh:a.fresh+b.fresh,cached:a.cached+b.cached,written:a.written+b.written,dollars:a.dollars===null||b.dollars===null?null:a.dollars+b.dollars});
const count=(n:number)=>n<1000?`${n}`:n<9950?`${(n/1000).toFixed(1).replace('.0','')}k`:n<999500?`${Math.round(n/1000)}k`:`${(n/1e6).toFixed(1).replace('.0','')}M`;
const plural=(n:number,word:string)=>`${n} ${word}${n===1?'':'s'}`;
type Deps={providers:AgentProvider[];open(url:string):Promise<OpenedApp>;write:typeof writeChanges;swap:typeof swapChanges;drafting(dir:string):boolean;hold:typeof holdBuild;without(url:string,dir:string,changes:SourceChange[]):Promise<HeldBuild>;compare(url:string,build:string,shown:boolean):void};

export class AgentChat{
  private entries:ChatEntry[]=[];private changes=new Map<string,{recover?:RecoverAnswer;files:SourceChange[];summaries:string[];build:HeldBuild|null;exact:boolean;ref:string}>();
  // What Before shows: a kept build, and the one made for it when the answer isn't the latest. `comparing` counts
  // requests, so one overtaken while its build was made is dropped.
  private compared:{id:string;shown:boolean;build:string;own:HeldBuild|null}={id:'',shown:false,build:'',own:null};private comparing=0;private preparing='';
  private state:ChatSnapshot['state']='idle';private started=0;private activity='';
  private queue:{text:string;context:string;model:string;identity:string;recover?:RecoverAnswer}[]=[];private records:(ChatRecord&{seq:number;recover?:RecoverAnswer})[]=[];private lent=new Map<number,number>();private seq=0;private swapping?:Promise<void>;
  private exits=new Set<Promise<number>>();
  private openings=new Set<{controller:AbortController;finished:Promise<void>}>();
  private line:AgentLine|null=null;private lineModel='';private owner:object|null=null;private primed=false;private asides:string[]=[];
  private finishing?:Promise<void>;
  private turn:{recover?:RecoverAnswer;files:SourceChange[];summaries:string[];swatches:Map<string,ThemeSwatch>;id:number;build?:Promise<HeldBuild|null>;calls:Set<Promise<unknown>>}|null=null;
  private listeners=new Set<()=>void>();private timer:ReturnType<typeof setTimeout>|undefined;private clock:ReturnType<typeof setInterval>|undefined;
  // Tokens of this conversation: programs that have ended, and the one answering now.
  private spent=unused;private spending=unused;
  private next=1;private turns=0;private closed=false;
  app:OpenedApp|null=null;
  constructor(readonly url:string,private deps:Deps){}

  private usage(){
    const u=addUsage(this.spent,this.spending),total=u.fresh+u.written;
    if(!total)return {tokens:'',tokenDetail:''};
    const cached=u.cached?`, plus ${count(u.cached)} reread from cache`:'',price=u.dollars?` · About $${Math.max(0.01,u.dollars).toFixed(2)} at API prices`:'';
    return {tokens:`${count(total)} tokens`,tokenDetail:`This chat · ${count(u.fresh)} read and ${count(u.written)} written${cached}${price}`};
  }
  snapshot():Omit<ChatSnapshot,'providers'|'models'|'checked'|'error'>{
    return {state:this.state,activity:this.activity,elapsed:this.started?Math.floor((Date.now()-this.started)/1000):0,entries:this.entries,queued:this.queue.map(q=>q.text).join('\n\n'),records:this.records.filter(r=>!this.lent.has(r.seq)).length,...this.usage(),before:this.compared.shown?this.compared.id:'',preparing:this.preparing,latest:this.latest()?.id??''};
  }
  private latest(){return this.entries.findLast(e=>e.compare&&e.state==='applied');}
  subscribe(listener:()=>void){this.listeners.add(listener);return()=>{this.listeners.delete(listener);};}
  get watched(){return this.listeners.size>0;}
  /** Words arrive many times a second; the studio hears at most 25 updates in that time. */
  private touch(){this.timer??=setTimeout(()=>{this.timer=undefined;for(const l of this.listeners)l();},40);}
  private add(entry:Partial<ChatEntry>&Pick<ChatEntry,'kind'|'text'>){const e:ChatEntry={id:`m${this.next++}`,state:'',...empty,...entry};this.entries.push(e);this.touch();return e;}
  private get last(){return this.entries.at(-1);}

  async send(text:string,context:string,model:string,identity:string,recover?:RecoverAnswer){
    if(this.closed)return;
    if(this.state!=='idle'||this.swapping){this.queue.push({text,context,model,identity,recover});this.touch();return;}
    this.unload();this.state='working';this.started=Date.now();this.activity='Thinking';
    this.add({kind:'user',text,detail:context.split('\n')[0]??''});
    const id=++this.turns;this.turn={recover,files:[],summaries:[],swatches:new Map(),id,calls:new Set()};
    this.clock=setInterval(()=>this.touch(),1000);this.clock.unref?.();
    try{
      const app=await this.deps.open(this.url);
      if(identity&&await folderIdentity(app.dir)!==identity)throw new Error('A different app is running at this project’s address.');
      if(this.turn?.id!==id)return;
      this.app=app;
      if(this.line&&this.lineModel!==model)this.endLine();
      if(!this.line){
        const [provider,...rest]=model.split('/'),chosen=this.deps.providers.find(p=>p.id===provider);
        if(!chosen)throw new Error('Choose a model first.');
        // Only the program this conversation is using now is heard; one that was stopped stays quiet.
        const prompt=await instructions(app.dir);
        if(this.turn?.id!==id)return;
        const owner={};this.owner=owner;
        const done=Promise.withResolvers<void>();
        const opening={controller:new AbortController(),finished:done.promise};
        this.openings.add(opening);
        try{
          const line=await chosen.open({
            signal:opening.controller.signal,model:rest.join('/'),instructions:prompt,tools:toolSpecs(),
            call:(name,input)=>this.call(name,input),
            emit:event=>{if(this.owner===owner)this.event(event);},
            trackExit:exited=>{
              this.exits.add(exited);
              const remove=()=>this.exits.delete(exited);
              exited.then(remove,remove);
            },
          });
          if(this.turn?.id!==id||this.owner!==owner){line.stop();if(this.owner===owner)this.owner=null;return;}
          this.spent=addUsage(this.spent,this.spending);this.spending=unused;
          this.line=line;this.lineModel=model;this.primed=false;
        }finally{this.openings.delete(opening);done.resolve();}
      }
      if((this.state as string)==='stopping'){await this.finish();return;}
      const message=await this.message(text,context);
      if(this.turn?.id===id)this.line?.send(message);
    }catch(e){if(this.turn?.id===id)await this.finish(e instanceof Error?e.message:'The chat could not start.');}
  }
  /** What the model reads: the app on a conversation's first message, then where the person is looking and what they undid. */
  private async message(text:string,context:string){
    const parts:string[]=[];
    if(!this.primed){
      const dir=this.app!.dir,read=(f:string)=>readFile(resolve(dir,f),'utf8').catch(()=>''),[forma,contract]=await Promise.all([read('app.forma'),read('app.contract')]);
      parts.push(`Source files: ${(await sourceFiles(dir)).join(', ')}`);
      const routes=/^routes [\s\S]*?(?=\n\S)/m.exec(contract)?.[0];if(routes)parts.push(`Routes in app.contract:\n${routes.trim()}`);
      if(forma)parts.push(`app.forma now:\n${forma.slice(0,16000)}`);
      const said=this.entries.slice(0,-1).filter(e=>e.kind==='user'||e.kind==='text'||e.kind==='changes').slice(-14).map(e=>`${e.kind==='user'?'Person':e.kind==='text'?'You':'Saved'}: ${e.text.slice(0,600)}`);
      if(said.length)parts.push(`The conversation so far:\n${said.join('\n')}`);
      this.primed=true;
    }
    if(this.asides.length)parts.push(this.asides.splice(0).join('\n'));
    if(context)parts.push(`The person is looking at:\n${context.slice(0,1500)}`);
    return parts.length?`<studio>\n${parts.join('\n\n')}\n</studio>\n\n${text}`:text;
  }
  private event(event:AgentEvent){
    if(event.type==='usage'){this.spending=event.usage;this.touch();return;}
    if(!this.turn)return;
    if(event.type==='text'){
      const last=this.last;
      if(last?.kind==='text'&&last.state==='writing')last.text+=event.delta;
      else if(event.delta.trim())this.add({kind:'text',text:event.delta.trimStart(),state:'writing'});
      this.activity='';
    }
    if(event.type==='break'||event.type==='thinking'){this.closeText();this.activity='Thinking';}
    if(event.type==='writing'){this.closeText();this.activity='Writing changes';}
    if(event.type==='done'){void this.finish(event.error??'');return;}
    this.touch();
  }
  private closeText(){const last=this.last;if(last?.kind==='text'&&last.state==='writing'){last.state='';last.text=last.text.trimEnd();}}
  private endLine(){this.line?.stop();this.line=null;this.owner=null;}
  /** Tool calls run until they end, even after Stop, so an answer finishes only once its saves have landed. */
  private call(name:string,input:any){
    const turn=this.turn;
    if(!turn)return Promise.resolve({text:'Stopped by the person.',error:true});
    const run=this.run(turn,name,input),done=()=>{turn.calls.delete(run);};
    turn.calls.add(run);run.then(done,done);
    return run;
  }
  private async run(turn:NonNullable<AgentChat['turn']>,name:string,input:any){
    const app=this.app,stopped=()=>this.state!=='working'||this.turn!==turn;
    if(!app||stopped())return {text:'Stopped by the person.',error:true};
    this.closeText();
    const activity=agentTools.find(t=>t.name===name)?.activity(input??{})??{kind:'read' as const,label:'Working'};
    // Looking around is one quiet row however many files it takes; each save has a row of its own.
    const last=this.last,row=activity.kind==='read'&&last?.kind==='step'&&last.detail==='read'?last:this.add({kind:'step',text:'',detail:activity.kind});
    row.text=activity.label;row.state='active';this.activity='';this.touch();
    const result=await runTool({dir:app.dir,plan:app.plan,write:async changes=>{
      if(this.deps.drafting(app.dir))throw new Error('The person has design changes that aren’t applied yet, so nothing was saved. Ask them to apply or discard those first, then stop.');
      if(stopped())throw new Error('Stopped by the person.');
      // The build before this answer's first save is what Before shows. Saves made at the same time wait for it too.
      await (turn.build??=this.deps.hold(this.url,app.dir).catch(()=>null));
      if(stopped())throw new Error('Stopped by the person.');
      return this.deps.write(app.dir,changes);
    }},name,input);
    if(result.changes?.length){
      turn.files=mergeChanges(turn.files,result.changes);turn.summaries.push(activity.label);
      for(const s of result.swatches??[]){const known=turn.swatches.get(s.name);turn.swatches.set(s.name,{...s,before:known?known.before:s.before});}
    }
    row.state='done';
    if(activity.kind==='read')row.text=row.text.replace(/^Reading /,'Read ').replace(/^Searching /,'Searched ').replace(/^Checking /,'Checked ');
    // A save the compiler refused is the model's to fix, so it leaves no row behind.
    if(activity.kind==='write'&&!result.changes?.length)this.entries=this.entries.filter(e=>e!==row);
    if(this.turn===turn)this.activity=result.error&&activity.kind==='write'?'Fixing a problem':'Thinking';
    this.touch();
    return result;
  }
  private finish(error=''){
    if(!this.turn)return this.finishing??Promise.resolve();
    return this.finishing=this.complete(error);
  }
  private async complete(error:string){
    const turn=this.turn;if(!turn)return;this.turn=null;
    clearInterval(this.clock);
    await Promise.allSettled([...turn.calls]);
    const build=await turn.build??null;
    this.closeText();
    for(const e of this.entries)if(e.kind==='step'&&e.state==='active')e.state='done';
    const stopped=this.state==='stopping';
    if(turn.files.length){
      const files=await Promise.all(turn.files.map(async c=>({file:c.file,...await diffLines(c)})));
      const summary=turn.summaries[0]+(turn.summaries.length>1?` and ${plural(turn.summaries.length-1,'more change')}`:'');
      const entry=this.add({kind:'changes',text:summary,state:'applied',files,swatches:[...turn.swatches.values()],compare:!!build});
      const ref=crypto.randomUUID();
      this.changes.set(entry.id,{recover:turn.recover,files:turn.files,summaries:turn.summaries,build,exact:true,ref});
      // Only the newest answer's kept build can be shown as is; earlier answers are built when asked for.
      for(const [id]of [...this.changes].filter(([,c])=>c.build).slice(0,-1))this.release(id);
      // The timeline keeps the change with the folder it was made in, so it is only ever taken back from that app.
      this.record('ai',entry,ref,this.app?packChange({id:ref,identity:await folderIdentity(this.app.dir),files:turn.files}):'',turn.recover);
    }
    else build?.release();
    if(error&&!stopped){this.add({kind:'error',text:error});this.endLine();}
    else if(stopped&&!turn.files.length)this.add({kind:'step',text:'Stopped',state:'stopped',detail:'stop'});
    this.state='idle';this.started=0;this.activity='';this.touch();
    // Stopping makes way for the message that is waiting. After a failure it waits for the person.
    const queued=error&&!stopped?undefined:this.queue.shift();
    if(queued)void this.send(queued.text,queued.context,queued.model,queued.identity,queued.recover);
  }
  stop(){
    if(this.state!=='working')return;
    this.state='stopping';this.activity='Stopping';this.line?.interrupt();this.touch();
    const turn=this.turn;
    // A program that does not answer the interrupt is ended; the next message starts a new one.
    setTimeout(()=>{if(this.turn===turn&&turn){this.endLine();void this.finish();}},4000).unref?.();
  }
  /** Shows every preview without one answer's changes, keeping the answers after it, and without touching the source.
   *  With `shown` false that build stays loaded, so the next switch is immediate. An empty id unloads it. */
  async compare(id:string,shown:boolean){
    if(!id){this.unload();return;}
    const entry=this.entries.find(e=>e.id===id),change=this.changes.get(id);
    if(!entry?.compare||!change||entry.state!=='applied')throw new Error('The app without this answer is no longer available.');
    if(id===this.compared.id){
      if(shown!==this.compared.shown){this.compared.shown=shown;this.deps.compare(this.url,this.compared.build,shown);this.touch();}
      return;
    }
    if(!shown)return;
    // The build kept from before the latest answer is the app without it, unless an undo has changed the app since.
    // Any other answer is taken out of a copy of the source as it is now, which is then built.
    let build=entry===this.latest()&&change.exact?change.build?.id??'':'',own:HeldBuild|null=null;
    if(!build){
      if(this.state!=='idle'||this.swapping)throw new Error('Wait for the answer to finish.');
      const ticket=++this.comparing;this.preparing=id;this.touch();
      try{
        const app=this.app=await this.deps.open(this.url);
        own=await this.deps.without(this.url,app.dir,change.files);
      }catch(e){
        if(this.comparing!==ticket)return;
        throw e instanceof Error&&/same lines/.test(e.message)?new Error('Later answers changed the same lines, so this one can’t be shown on its own.'):e;
      }finally{if(this.comparing===ticket){this.preparing='';this.touch();}}
      if(this.comparing!==ticket||this.state!=='idle'||this.swapping){own.release();return;}
      build=own.id;
    }
    this.unload();
    this.compared={id,shown:true,build,own};this.deps.compare(this.url,build,true);this.touch();
  }
  /** Back to the app as it is, also dropping a build still being made. */
  private unload(){
    this.comparing++;
    if(this.preparing){this.preparing='';this.touch();}
    if(!this.compared.id)return;
    this.compared.own?.release();this.compared={id:'',shown:false,build:'',own:null};
    this.deps.compare(this.url,'',false);this.touch();
  }
  private release(id:string){
    const change=this.changes.get(id);
    if(this.compared.id===id&&!this.compared.own)this.unload();
    change?.build?.release();if(change)change.build=null;
  }
  unqueue(){const text=this.queue.map(q=>q.text).join('\n\n');this.queue=[];this.touch();return text;}
  /** Takes a change out of the source, or puts it back with `redo`: the one path for a card's Undo and for a timeline
   *  entry whose conversation is gone. `made` is the folder the change was made in, when the timeline kept it. */
  private async flip(files:SourceChange[],redo:boolean,identity:string,made:string,done:()=>void){
    if(this.state!=='idle'||this.swapping)throw new Error('Wait for the answer to finish.');
    // A message sent meanwhile waits, so it never reads the source halfway through.
    const swapped=Promise.withResolvers<void>();
    this.swapping=swapped.promise;
    try{
      const app=this.app=await this.deps.open(this.url),folder=identity||made?await folderIdentity(app.dir):'';
      if(identity&&folder!==identity)throw new Error('A different app is running at this project’s address.');
      if(made&&folder!==made)throw new Error('This change was made in a different app, so it can’t be reverted here.');
      if(this.deps.drafting(app.dir))throw new Error('Apply or discard your design changes first.');
      this.unload();
      await this.deps.swap(app.dir,files,redo);
      done();this.touch();
    }finally{
      this.swapping=undefined;swapped.resolve();
      const queued=this.queue.shift();
      if(queued)void this.send(queued.text,queued.context,queued.model,queued.identity,queued.recover);
    }
  }
  /** A card's Undo or Redo. `record` is false when the timeline asked, since it saves the new state itself. */
  async swap(id:string,redo:boolean,identity:string,record=true,made=''){
    const entry=this.entries.find(e=>e.id===id),change=this.changes.get(id);
    if(!entry||!change)throw new Error('Wait for the answer to finish.');
    if(entry.state===(redo?'applied':'undone')&&this.state==='idle'&&!this.swapping)return;
    await this.flip(change.files,redo,identity,made,()=>{
      for(const [other,c]of this.changes)if(other!==id)c.exact=false;
      entry.state=redo?'applied':'undone';
      this.asides.push(`The person ${redo?'put back':'undid'} your change “${entry.text}”. Read the source again before editing it.`);
      if(record)this.record(redo?'ai-redo':'ai-undo',entry,change.ref,'',change.recover);
    });
  }
  /** Reverts or reapplies a change from the timeline, with what its entry kept. While the change's card is still in the
   *  conversation the card's own Undo runs, so both show the same state; after a restart or a new chat the kept text
   *  is merged out of the source the same way. */
  async revert(kept:string,redo:boolean,identity:string){
    const change=unpackChange(kept),card=[...this.changes].find(([,c])=>c.ref===change.id)?.[0];
    try{
      if(card)return await this.swap(card,redo,identity,false,change.identity);
      await this.flip(change.files,redo,identity,change.identity,()=>{
        for(const c of this.changes.values())c.exact=false;
        if(this.primed)this.asides.push(`The person ${redo?'put back':'took out'} an earlier change from the timeline. Read the source again before editing it.`);
      });
    }catch(e){
      // The merge speaks of undoing; the timeline's buttons say Revert and Reapply.
      throw e instanceof Error?new Error(e.message.replace('be undone on','be reverted on').replace('be redone on','be reapplied on')):e;
    }
  }
  private record(kind:ChatRecord['kind'],entry:ChatEntry,ref:string,kept='',recover?:RecoverAnswer){
    const back=kind==='ai-undo';
    this.records.push({recover,seq:++this.seq,time:new Date().toISOString(),kind,ref,kept,label:kind==='ai'?entry.text:`${back?'Undo':'Redo'} ${entry.text}`,target:entry.files.map(f=>f.file).join(', '),changes:[
      ...entry.swatches.map(s=>({target:'Theme',property:s.name,before:back?s.after:s.before,after:back?s.before:s.after})),
      ...entry.files.map(f=>({target:f.file,property:'source',before:`${plural(back?f.added:f.removed,'line')}`,after:`${plural(back?f.removed:f.added,'line')}`}))]});
  }
  /** Lends the records the timeline hasn't saved. They stay until `recorded` says they were saved, and are lent again
   *  after 30 seconds, so a failed save loses nothing and two tabs don't save them twice. */
  takeRecords(){
    const now=Date.now(),taken=this.records.filter(r=>!this.lent.has(r.seq));
    for(const r of taken)this.lent.set(r.seq,now);
    if(taken.length){this.touch();setTimeout(()=>{for(const r of taken)if(this.lent.get(r.seq)===now)this.lent.delete(r.seq);this.touch();},30000).unref?.();}
    return taken;
  }
  recorded(seqs:number[]){
    const saved=new Set(seqs);this.records=this.records.filter(r=>!saved.has(r.seq));
    for(const s of seqs)this.lent.delete(s);this.touch();
  }
  /** Starts a new conversation. An answer still running ends first, so its saves reach the timeline. */
  async clear(){
    this.queue=[];
    if(this.turn){this.state='stopping';this.endLine();await this.finish();}
    this.endLine();clearInterval(this.clock);
    this.unload();for(const id of this.changes.keys())this.release(id);
    this.spent=this.spending=unused;
    this.entries=[];this.changes.clear();this.queue=[];this.asides=[];this.state='idle';this.started=0;this.activity='';this.touch();
  }
  async close(){
    this.closed=true;this.queue=[];
    if(this.turn)this.state='stopping';
    // Detach the turn synchronously, then wait for any write already accepted.
    const finished=this.finish();
    const openings=[...this.openings];
    for(const opening of openings)opening.controller.abort();
    this.endLine();clearInterval(this.clock);
    try{
      await Promise.all([finished,this.swapping,...openings.map(o=>o.finished)]);
      // The Mac UI can disconnect before requesting or acknowledging the record.
      // Its original workspace owns the write, even after a project switch.
      for(const record of this.records)await record.recover?.(record);
    }finally{
      // Even rejected opens and previously detached lines can still be waiting
      // for the two-second force-kill timer. The launcher exits after close.
      await Promise.allSettled(this.exits);
      this.unload();for(const id of this.changes.keys())this.release(id);clearTimeout(this.timer);
    }
  }
}

export class AgentService{
  private discovery=new AbortController();
  private stopped=false;
  private chats=new Map<string,AgentChat>();private providers:ChatProvider[]=[];private checked=false;private checking:Promise<void>|null=null;
  private listeners=new Set<()=>void>();
  readonly deps:Deps;
  constructor(deps:Partial<Deps>&Pick<Deps,'providers'>){
    // The person's selected element stays selected through the chat's saves, so a follow-up is about the same thing.
    const follow=(dir:string,changes:SourceChange[])=>{followSource(dir,changes);return changes;};
    this.deps={open:openApp,write:async(dir,changes)=>follow(dir,await writeChanges(dir,changes)),swap:async(dir,changes,redo)=>follow(dir,await swapChanges(dir,changes,redo)),drafting:unappliedDraft,hold:holdBuild,without:async(url,dir,changes)=>buildWith(url,dir,await swappedChanges(dir,changes)),compare:(url,build,shown)=>bridgeFor(new URL(url).origin).compare(build,shown),...deps};
  }
  chat(url:string){
    if(this.stopped)throw new Error('Studio is shutting down.');
    const key=projectUrl(url);let chat=this.chats.get(key);if(!chat){chat=new AgentChat(key,this.deps);this.chats.set(key,chat);}return chat;
  }
  /** Asks each program whether it can answer. Runs again whenever the drawer opens, and when the person presses Check again. */
  check(){
    if(this.stopped)return Promise.resolve();
    return this.checking??=Promise.all(this.deps.providers.map(async p=>({
      id:p.id,name:p.name,...await p.status(this.discovery.signal).catch(()=>({ready:false,problem:`Couldn’t check ${p.name}.`,command:'',models:[]})),
    }))).then(found=>{
      if(this.stopped)return;
      this.providers=found.map(p=>({...p,models:p.models.map(m=>({...m,id:`${p.id}/${m.id}`}))}));
      this.checked=true;
      for(const l of this.listeners)l();
    }).finally(()=>{this.checking=null;});
  }
  snapshot(chat:AgentChat):ChatSnapshot{return {...chat.snapshot(),providers:this.providers,models:this.providers.flatMap(p=>p.models),checked:this.checked,error:''};}
  stream(body:any,request:Request):Response{
    let chat:AgentChat;
    try{chat=this.chat(String(body?.project??''));}catch{return new Response('Invalid chat request',{status:400});}
    let stop=()=>{};
    const encoder=new TextEncoder();
    const stream=new ReadableStream<Uint8Array>({start:controller=>{
      let last='';
      const send=()=>{const text=JSON.stringify(this.snapshot(chat));if(text===last)return;last=text;try{controller.enqueue(encoder.encode(`data: ${text}\n\n`));}catch{stop();}};
      const off=chat.subscribe(send);this.listeners.add(send);
      const keep=setInterval(()=>{try{controller.enqueue(encoder.encode(': keepalive\n\n'));}catch{stop();}},15000);keep.unref?.();
      stop=()=>{off();if(!chat.watched)void chat.compare('',false);this.listeners.delete(send);clearInterval(keep);try{controller.close();}catch{/* closed */}};
      request.signal.addEventListener('abort',()=>stop(),{once:true});
      send();void this.check();
    },cancel:()=>stop()});
    return new Response(stream,{headers:{'content-type':'text/event-stream','cache-control':'no-store'}});
  }
  async action(body:any,recover?:RecoverAnswer):Promise<{ok:boolean;error:string;text:string;records:ChatRecord[]}>{
    const done=(more:Partial<{text:string;records:ChatRecord[]}>={})=>({ok:true,error:'',text:'',records:[],...more});
    try{
      const chat=this.chat(String(body?.project??'')),text=String(body?.text??'').trim();
      switch(body?.op){
        case 'send':
          if(!text||text.length>20000)throw new Error('Write a message first.');
          void chat.send(text,String(body.context??''),String(body.model??''),String(body.identity??''),recover);return done();
        case 'stop':chat.stop();return done();
        case 'unqueue':return done({text:chat.unqueue()});
        case 'undo':case 'redo':await chat.swap(String(body.id??''),body.op==='redo',String(body.identity??''));return done();
        case 'revert':case 'reapply':await chat.revert(String(body.change??''),body.op==='reapply',String(body.identity??''));return done();
        case 'before':case 'after':await chat.compare(String(body.id??''),body.op==='before');return done();
        case 'clear':await chat.clear();return done();
        case 'check':await this.check();return done();
        case 'records':return done({records:chat.takeRecords()});
        case 'recorded':chat.recorded((Array.isArray(body.seqs)?body.seqs:[]).map(Number));return done();
      }
      throw new Error('Unknown chat action.');
    }catch(e){return {ok:false,error:e instanceof Error?e.message:'That did not work.',text:'',records:[]};}
  }
  async stop(){
    this.stopped=true;
    this.discovery.abort();
    const closing=[...this.chats.values()].map(chat=>chat.close());
    if(this.checking)closing.push(this.checking);
    this.chats.clear();
    const results=await Promise.allSettled(closing);
    for(const result of results)if(result.status==='rejected')throw result.reason;
  }
}

let service:AgentService|undefined;
let shuttingDown=false;
export async function agentService(){
  if(service)return service;
  if(process.env.EXACT_DESIGN_TEST==='1'){
    const {fixtureService}=await import('./agent-fixture');
    service??=fixtureService();
  }else{
    const [{codex},{claude}]=await Promise.all([import('./agent-codex'),import('./agent-claude')]);
    service??=new AgentService({providers:[codex,claude]});
  }
  // A request can still be loading provider modules when the helper closes.
  if(shuttingDown)service.stop();
  return service;
}
export async function stopAgents(){shuttingDown=true;await service?.stop();}

// A real turn from a terminal: bun tools/agent-chat.ts http://127.0.0.1:5174 "make it blue" [--model claude/sonnet]
if(import.meta.main){
  const args=process.argv.slice(2),at=args.indexOf('--model'),model=at<0?'codex/':args.splice(at,2)[1],[url,...words]=args;
  if(!url||!words.length){console.error('Usage: bun tools/agent-chat.ts <app address> "<message>" [--model codex/<id>|claude/<id>]');process.exit(1);}
  const chat=(await agentService()).chat(url),began=Date.now();let shown='';
  chat.subscribe(()=>{const row=chat.snapshot().entries.filter(e=>e.kind==='step').map(e=>`${e.state==='active'?'…':'✓'} ${e.text}`).at(-1)??'';if(row!==shown){shown=row;console.log(`${((Date.now()-began)/1000).toFixed(1)}s ${row}`);}});
  await chat.send(words.join(' '),'',model,'');
  while(chat.snapshot().state!=='idle')await Bun.sleep(100);
  for(const e of chat.snapshot().entries)if(e.kind!=='step')console.log(`\n[${e.kind}] ${e.text}${e.files.map(f=>`\n  ${f.file} +${f.added} −${f.removed}`).join('')}`);
  chat.close();process.exit(0);
}
