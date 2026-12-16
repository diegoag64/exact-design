import {rmSync} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {homedir,tmpdir} from 'node:os';
import {resolve} from 'node:path';
import type {ToolResult} from './agent-tools';

/** What a provider reports while it answers. Every turn ends with exactly one `done`. */
/** Tokens since the program started. `fresh` was sent for the first time, `cached` was reread at a fraction of the cost.
 *  `dollars` is the price at API rates, from programs that say. */
export type AgentUsage={fresh:number;cached:number;written:number;dollars:number|null};
export type AgentEvent=
  |{type:'usage';usage:AgentUsage}
  |{type:'text';delta:string}
  /** The model began a new passage, such as after using a tool. */
  |{type:'break'}
  |{type:'thinking'}
  /** The model began to write out a save, which can take a while for a big one. */
  |{type:'writing'}
  |{type:'done';error?:string};
export type AgentStart={
  signal?:AbortSignal;
  /** Register at spawn, before a provider can stall or fail its handshake. */
  trackExit?(exited:Promise<number>):void;
  model:string;
  instructions:string;
  tools:{name:string;description:string;inputSchema:any}[];
  call(name:string,input:any):Promise<ToolResult>;
  emit(event:AgentEvent):void;
};
/** One conversation with the person's own signed-in program. */
export interface AgentLine{send(text:string):void;interrupt():void;stop():void}
export type AgentModel={id:string;label:string};
export type AgentProvider={
  id:string;name:string;
  /** Whether the program can answer, and what to run in a terminal when it can't. */
  status(signal?:AbortSignal):Promise<{ready:boolean;problem:string;command:string;models:AgentModel[]}>;
  open(start:AgentStart):Promise<AgentLine>;
};

/** The PATH of the person's own terminal: without the `node_modules/.bin` folders `bun run` puts first, which can hold
 *  an older copy, and with the usual install locations, since a studio started from an app has a short one. */
export const programPath=()=>[...(process.env.PATH??'').split(':').filter(p=>p&&!p.endsWith('node_modules/.bin')),`${homedir()}/.local/bin`,'/opt/homebrew/bin','/usr/local/bin',`${homedir()}/.claude/local`,`${homedir()}/.bun/bin`].join(':');
export const findProgram=(name:string)=>Bun.which(name,{PATH:programPath()});
/** The person's environment without keys or session variables that would change which account answers. */
export function agentEnvironment(){
  const env:Record<string,string>={};
  for(const [key,value]of Object.entries(process.env))if(value!==undefined&&!/^(CLAUDE|ANTHROPIC_|OPENAI_|CODEX_(?!HOME$))/.test(key))env[key]=value;
  if(process.env.CLAUDE_CONFIG_DIR)env.CLAUDE_CONFIG_DIR=process.env.CLAUDE_CONFIG_DIR;
  return {...env,PATH:programPath()};
}
export async function output(args:string[],timeout=15000,signal?:AbortSignal){
  signal?.throwIfAborted();
  const run=Bun.spawn(args,{env:agentEnvironment(),cwd:tmpdir(),stdin:'ignore',stdout:'pipe',stderr:'pipe'});
  const cancel=()=>run.kill(9),timer=setTimeout(cancel,timeout);
  signal?.addEventListener('abort',cancel);
  try{const [out,err,code]=await Promise.all([new Response(run.stdout).text(),new Response(run.stderr).text(),run.exited]);return {out,err,code};}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
}

/** A program that exchanges one JSON object a line, in an empty folder of its own. */
export class JsonProcess{
  private child:Bun.Subprocess<'pipe','pipe','pipe'>|undefined;
  private folder='';private ended=false;private errors='';
  constructor(private receive:(message:any)=>void,private closed:(problem:string)=>void,private trackExit?:AgentStart['trackExit']){}
  async start(args:string[]){
    this.folder=await mkdtemp(resolve(tmpdir(),'exact-design-chat-'));
    if(this.ended){await rm(this.folder,{recursive:true,force:true});throw new Error('Chat stopped.');}
    this.child=Bun.spawn(args,{cwd:this.folder,env:agentEnvironment(),stdin:'pipe',stdout:'pipe',stderr:'pipe'});
    const child=this.child;this.trackExit?.(child.exited);void this.read(child);
    void (async()=>{for await(const chunk of child.stderr)this.errors=(this.errors+new TextDecoder().decode(chunk)).slice(-2000);})().catch(()=>{});
    return this.folder;
  }
  private async read(child:NonNullable<JsonProcess['child']>){
    const decoder=new TextDecoder();let rest='';
    try{
      for await(const chunk of child.stdout){
        rest+=decoder.decode(chunk,{stream:true});
        const lines=rest.split('\n');rest=lines.pop()!;
        for(const line of lines){let message;try{message=JSON.parse(line);}catch{continue;}this.receive(message);}
      }
    }catch{/* the program ended */}
    await child.exited;
    void rm(this.folder,{recursive:true,force:true}).catch(()=>{});
    if(!this.ended){this.ended=true;this.closed(this.errors.trim().split('\n').at(-1)?.slice(0,300)??'');}
  }
  write(message:object){if(this.ended||!this.child)return;try{this.child.stdin.write(JSON.stringify(message)+'\n');this.child.stdin.flush();}catch{/* closing */}}
  async shutdown(){this.stop();await this.child?.exited;}
  stop(){
    if(this.ended)return;this.ended=true;
    if(!this.child)return;
    try{this.child.stdin.end();}catch{/* already closed */}
    this.child.kill();
    // The studio may be closing, so the folder goes now rather than when the program has ended.
    if(this.folder)try{rmSync(this.folder,{recursive:true,force:true});}catch{/* removed when it ends */}
    const child=this.child,force=setTimeout(()=>child.kill(9),2000);void child.exited.then(()=>clearTimeout(force));
  }
}
