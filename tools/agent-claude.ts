import {randomUUID} from 'node:crypto';
import {findProgram,JsonProcess,output,type AgentLine,type AgentProvider,type AgentStart} from './agent-provider';

/** The chat's tools as an MCP server of its own, answered only to whoever shows its token. */
export function toolServer(start:Pick<AgentStart,'tools'|'call'>){
  const token=randomUUID();let stopped=false;
  const server=Bun.serve({hostname:'127.0.0.1',port:0,idleTimeout:255,async fetch(request){
    if(request.headers.get('authorization')!==`Bearer ${token}`)return new Response('Forbidden',{status:403});
    if(request.method!=='POST')return new Response(null,{status:405});
    const m:any=await request.json().catch(()=>null);
    if(!m||m.id===undefined)return new Response(null,{status:202});
    const reply=(result:object)=>Response.json({jsonrpc:'2.0',id:m.id,result});
    if(m.method==='initialize')return reply({protocolVersion:m.params?.protocolVersion??'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'studio',version:'1.0.0'}});
    if(m.method==='ping')return reply({});
    if(m.method==='tools/list')return reply({tools:start.tools});
    if(m.method==='tools/call'){
      const result=stopped?{text:'Stopped by the person.',error:true}:await start.call(String(m.params?.name??''),m.params?.arguments??{});
      return reply({content:[{type:'text',text:result.text}],isError:!!result.error});
    }
    return Response.json({jsonrpc:'2.0',id:m.id,error:{code:-32601,message:'Method not found'}});
  }});
  return {url:`http://127.0.0.1:${server.port}/mcp`,token,hold(on:boolean){stopped=on;},stop(){server.stop(true);}};
}

/** `claude -p` kept open on its pipes: one JSON message a line each way, on the person's own sign-in. */
export class ClaudeLine implements AgentLine{
  private busy=false;private wrote=false;private stopped=false;
  readonly process:Pick<JsonProcess,'start'|'write'|'stop'>;
  private server:ReturnType<typeof toolServer>;
  constructor(private start:AgentStart,make:(receive:(m:any)=>void,closed:(p:string)=>void)=>Pick<JsonProcess,'start'|'write'|'stop'>=(r,c)=>new JsonProcess(r,c,start.trackExit)){
    this.server=toolServer(start);
    this.process=make(m=>this.receive(m),problem=>{this.server.stop();this.finish(problem||'Claude stopped.');});
  }
  async open(program:string){
    const servers=JSON.stringify({mcpServers:{studio:{type:'http',url:this.server.url,headers:{Authorization:`Bearer ${this.server.token}`}}}});
    await this.process.start([program,'-p','--input-format','stream-json','--output-format','stream-json','--verbose','--include-partial-messages',
      '--tools','','--strict-mcp-config','--mcp-config',servers,'--allowedTools','mcp__studio__*','--permission-mode','dontAsk','--setting-sources','',
      '--disable-slash-commands','--no-session-persistence','--system-prompt',this.start.instructions,...(this.start.model?['--model',this.start.model]:[])]);
    return this;
  }
  send(text:string){
    this.busy=true;this.wrote=false;this.stopped=false;this.server.hold(false);
    this.process.write({type:'user',message:{role:'user',content:text},parent_tool_use_id:null,session_id:''});
  }
  interrupt(){this.stopped=true;this.server.hold(true);this.process.write({type:'control_request',request_id:randomUUID(),request:{subtype:'interrupt'}});}
  stop(){this.busy=false;this.process.stop();this.server.stop();}
  private finish(error=''){if(!this.busy)return;this.busy=false;this.start.emit(error&&!this.stopped?{type:'done',error}:{type:'done'});}
  private receive(m:any){
    if(m.type==='stream_event'){
      const e=m.event;
      if(e?.type==='content_block_start'){
        if(/thinking/.test(e.content_block?.type))this.start.emit({type:'thinking'});
        if(/set_theme|edit_source/.test(e.content_block?.name??''))this.start.emit({type:'writing'});
        if(e.content_block?.type==='text'&&this.wrote)this.start.emit({type:'break'});
      }
      if(e?.type==='content_block_delta'&&e.delta?.type==='text_delta'&&e.delta.text){this.wrote=true;this.start.emit({type:'text',delta:e.delta.text});}
    }
    if(m.type==='result'&&m.modelUsage){
      const usage={fresh:0,cached:0,written:0,dollars:Number(m.total_cost_usd)||0};
      for(const u of Object.values<any>(m.modelUsage)){usage.fresh+=u.inputTokens+u.cacheCreationInputTokens;usage.cached+=u.cacheReadInputTokens;usage.written+=u.outputTokens;}
      this.start.emit({type:'usage',usage});
    }
    if(m.type==='result')this.finish(m.subtype==='success'&&!m.is_error?'':String(m.errors?.join('\n')||m.result||'Claude could not answer.'));
  }
}
export const claude:AgentProvider={
  id:'claude',name:'Claude',
  async status(signal){
    const program=findProgram('claude');
    if(!program)return {ready:false,problem:'Claude Code isn’t installed.',command:'npm install -g @anthropic-ai/claude-code',models:[]};
    const {out}=await output([program,'auth','status'],15000,signal);
    let signedIn=false;try{signedIn=JSON.parse(out).loggedIn===true;}catch{/* an answer this version does not know */}
    if(!signedIn)return {ready:false,problem:'Claude Code isn’t signed in.',command:'claude auth login',models:[]};
    return {ready:true,problem:'',command:'',models:[{id:'sonnet',label:'Claude Sonnet'},{id:'opus',label:'Claude Opus'},{id:'haiku',label:'Claude Haiku'}]};
  },
  async open(start){
    const program=findProgram('claude');if(!program)throw new Error('Claude Code isn’t installed.');
    const line=new ClaudeLine(start);
    try{return await line.open(program);}catch(e){line.stop();throw e;}
  },
};
