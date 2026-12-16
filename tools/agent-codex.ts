import {findProgram,JsonProcess,output,type AgentLine,type AgentModel,type AgentProvider,type AgentStart} from './agent-provider';

/** Codex's own tools, off: the chat acts only through the studio's. Versions without one of these ignore it. */
const featuresOff=['shell_tool','unified_exec','view_image','image_generation','apps','plugins','remote_plugin','multi_agent','multi_agent_v2','browser_use','browser_use_external','computer_use','in_app_browser','memories','goals','sleep_tool','skill_search','tool_suggest','hooks'];

/** One setting that turns off every MCP server the person has configured. Codex merges it into their own list. */
export function serversOff(listing:string){
  const list=JSON.parse(listing);
  if(!Array.isArray(list))throw new Error('unexpected list');
  const entries=new Map<string,string>();
  for(const server of list){
    if(typeof server?.name!=='string')throw new Error('a server has no name');
    // Codex refuses a server without a transport, even one that is off, so each gets a placeholder that never runs.
    entries.set(server.name,`${JSON.stringify(server.name)}={enabled=false,${(server.transport?.type??'stdio')==='stdio'?'command="false"':'url="http://127.0.0.1:9/"'}}`);
  }
  return entries.size?[`mcp_servers={${[...entries.values()].join(',')}}`]:[];
}
async function args(program:string,signal?:AbortSignal){
  const listed=await output([program,'mcp','list','--json'],15000,signal);
  let off:string[];
  try{if(listed.code!==0)throw new Error('failed');off=serversOff(listed.out);}
  catch{throw new Error('Codex was not started, because its own MCP servers could not be turned off for this chat.');}
  return [program,...['web_search="disabled"',...featuresOff.map(f=>`features.${f}=false`),...off].flatMap(s=>['-c',s]),'app-server','--listen','stdio://'];
}

/** The app server's JSON-RPC: numbered requests both ways, with no `jsonrpc` field. */
export class CodexLine implements AgentLine{
  private next=1;private waiting=new Map<number,{resolve(v:any):void;reject(e:Error):void}>();
  private thread='';private turn='';private busy=false;private stopped=false;private wrote=false;private lastError='';
  readonly process:Pick<JsonProcess,'start'|'write'|'stop'>;
  constructor(private start:AgentStart,make:(receive:(m:any)=>void,closed:(p:string)=>void)=>Pick<JsonProcess,'start'|'write'|'stop'>=(r,c)=>new JsonProcess(r,c,start.trackExit)){
    this.process=make(m=>this.receive(m),problem=>{
      const error=new Error(problem||'Codex stopped.');
      for(const w of this.waiting.values())w.reject(error);this.waiting.clear();
      this.finish(error.message);
    });
  }
  private request(method:string,params:object,timeout=0){
    const id=this.next++;
    return new Promise<any>((resolve,reject)=>{
      const timer=timeout?setTimeout(()=>{this.waiting.delete(id);reject(new Error('Codex took too long to answer.'));},timeout):undefined;
      this.waiting.set(id,{resolve:v=>{clearTimeout(timer);resolve(v);},reject:e=>{clearTimeout(timer);reject(e);}});
      this.process.write({id,method,params});
    });
  }
  async open(command:string[]){
    const {signal}=this.start;
    signal?.throwIfAborted();
    const cancel=()=>this.stop();
    signal?.addEventListener('abort',cancel);
    try{
      const folder=await this.process.start(command);
      signal?.throwIfAborted();
      await this.request('initialize',{clientInfo:{name:'exact_design',title:'Exact Design',version:'1.0.0'},capabilities:{experimentalApi:true}},60000);
      signal?.throwIfAborted();
      this.process.write({method:'initialized'});
      const opened=await this.request('thread/start',{cwd:folder,approvalPolicy:'never',sandbox:'read-only',ephemeral:true,baseInstructions:this.start.instructions,
        dynamicTools:this.start.tools.map(t=>({type:'function',...t})),...(this.start.model?{model:this.start.model}:{})},60000);
      this.thread=opened.thread.id;
      return this;
    }finally{signal?.removeEventListener('abort',cancel);}
  }
  send(text:string){
    this.busy=true;this.stopped=false;this.wrote=false;this.turn='';this.lastError='';
    this.request('turn/start',{threadId:this.thread,input:[{type:'text',text}],summary:'auto'}).then(r=>{this.turn=r?.turn?.id??this.turn;if(this.stopped)this.interrupt();},e=>this.finish(e.message));
  }
  interrupt(){
    this.stopped=true;
    if(this.turn)void this.request('turn/interrupt',{threadId:this.thread,turnId:this.turn}).catch(()=>{});
  }
  stop(){
    this.busy=false;
    for(const w of this.waiting.values())w.reject(new Error('Codex stopped.'));
    this.waiting.clear();
    this.process.stop();
  }
  private finish(error=''){if(!this.busy)return;this.busy=false;this.start.emit(error?{type:'done',error}:{type:'done'});}
  private receive(m:any){
    if(m.method===undefined){
      const w=this.waiting.get(m.id);this.waiting.delete(m.id);
      if(m.error)w?.reject(new Error(String(m.error.message??'Codex refused the request.')));else w?.resolve(m.result);
      return;
    }
    const p=m.params??{};
    if(m.id!==undefined){void this.answer(m,p);return;}
    if(p.threadId&&p.threadId!==this.thread)return;
    switch(m.method){
      case 'turn/started':this.turn=p.turn?.id??this.turn;break;
      case 'item/started':
        if(p.item?.type==='reasoning')this.start.emit({type:'thinking'});
        if(p.item?.type==='agentMessage'&&this.wrote)this.start.emit({type:'break'});
        break;
      case 'item/agentMessage/delta':if(p.delta){this.wrote=true;this.start.emit({type:'text',delta:p.delta});}break;
      case 'error':this.lastError=String(p.error?.message??'');break;
      case 'thread/tokenUsage/updated':{
        const t=p.tokenUsage?.total;
        if(t)this.start.emit({type:'usage',usage:{fresh:t.inputTokens-t.cachedInputTokens,cached:t.cachedInputTokens,written:t.outputTokens,dollars:null}});
        break;
      }
      case 'turn/completed':this.finish(p.turn?.status==='failed'?String(p.turn.error?.message??(this.lastError||'Codex could not answer.')):'');break;
    }
  }
  private async answer(m:any,p:any){
    const reply=(result:object)=>this.process.write({id:m.id,result});
    if(m.method==='item/tool/call'){
      if(this.stopped)return reply({contentItems:[{type:'inputText',text:'Stopped by the person.'}],success:false});
      let input=p.arguments;if(typeof input==='string')try{input=JSON.parse(input);}catch{input={};}
      const result=await this.start.call(String(p.tool??''),input);
      return reply({contentItems:[{type:'inputText',text:result.text}],success:!result.error});
    }
    // Anything else Codex asks for is its own tool wanting permission.
    if(m.method.endsWith('requestApproval')&&m.method!=='item/permissions/requestApproval')return reply({decision:'decline'});
    this.process.write({id:m.id,error:{code:-32601,message:'The studio does not allow this. Use the studio’s tools.'}});
  }
}

let models:AgentModel[]=[];
async function listModels(program:string,signal?:AbortSignal):Promise<AgentModel[]>{
  signal?.throwIfAborted();
  if(models.length)return models;
  // The two requests are sequential. Wake the current waiter on exit or quit.
  let pending:{id:number;resolve:(value:any)=>void}|undefined;
  const process=new JsonProcess(m=>{if(pending&&m.id===pending.id)pending.resolve(m.result);},()=>pending?.resolve(null));
  const cancel=()=>{process.stop();pending?.resolve(null);};
  const ask=async(id:number,method:string,params:object)=>{
    signal?.throwIfAborted();
    const reply=Promise.withResolvers<any>();
    pending={id,resolve:reply.resolve};
    const timer=setTimeout(()=>reply.resolve(null),15000);
    try{
      process.write({id,method,params});
      const result=await reply.promise;
      signal?.throwIfAborted();
      return result;
    }finally{clearTimeout(timer);pending=undefined;}
  };
  signal?.addEventListener('abort',cancel);
  try{
    await process.start([program,'app-server','--listen','stdio://']);
    const initialized=await ask(1,'initialize',{clientInfo:{name:'exact_design',title:'Exact Design',version:'1.0.0'},capabilities:{experimentalApi:true}});
    if(!initialized)return [];
    process.write({method:'initialized'});
    const list=await ask(2,'model/list',{});
    models=(list?.data??[]).filter((m:any)=>!m.hidden).sort((a:any,b:any)=>Number(!!b.isDefault)-Number(!!a.isDefault)).slice(0,4).map((m:any)=>({id:String(m.id),label:String(m.displayName??m.id)}));
    return models;
  }finally{signal?.removeEventListener('abort',cancel);await process.shutdown();}
}
export const codex:AgentProvider={
  id:'codex',name:'Codex',
  async status(signal){
    const program=findProgram('codex');
    if(!program)return {ready:false,problem:'Codex isn’t installed.',command:'npm install -g @openai/codex',models:[]};
    const {out,err}=await output([program,'login','status'],15000,signal);
    if(!/Logged in using ChatGPT/.test(out+err))return {ready:false,problem:'Codex isn’t signed in with ChatGPT.',command:'codex login',models:[]};
    return {ready:true,problem:'',command:'',models:await listModels(program,signal).catch(()=>[])};
  },
  async open(start){
    const program=findProgram('codex');if(!program)throw new Error('Codex isn’t installed.');
    const line=new CodexLine(start);
    try{return await line.open(await args(program,start.signal));}catch(e){line.stop();throw e;}
  },
};
