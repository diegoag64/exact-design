import {historyIcon} from './history-icons';
import type {FileSystem} from './app.contract.d.ts';
export type HistoryChange={target:string;property:string;before:string;after:string};
/** A chat answer (`kind: 'ai'`) also has `ref`, the helper's name for its change; `kept`, the change itself as the helper
 *  packed it, which is what reverting hands back; and `state`, whether the change is in the code now. */
export type HistoryEntry={id:string;parent:string;time:string;actor:'user'|'ai';kind:string;project:string;label:string;target:string;changes:HistoryChange[];beforeState:string;afterState:string;ref?:string;kept?:string;state?:'applied'|'reverted'};
/** The shared timeline of earlier releases. Read once to migrate it, then left unchanged. */
export const LEGACY_HISTORY_FILE='app:/data/design-history.json';
export function parseHistory(text:string):HistoryEntry[]{
  const data=JSON.parse(text);
  if(data.version!==1||!Array.isArray(data.entries)||data.entries.some((e:any)=>!e||typeof e.id!=='string'||typeof e.time!=='string'||!['user','ai'].includes(e.actor)||typeof e.beforeState!=='string'||typeof e.afterState!=='string'||!Array.isArray(e.changes)))throw new Error('Could not read the design timeline.');
  return data.entries;
}
/** Timelines saved before a chat answer kept its own state hold an "Undo …" or "Redo …" row for every flip. Each is
 *  left out, and the answer it names shows where the flips ended. */
export function foldChat(entries:HistoryEntry[]){
  const shown:HistoryEntry[]=[],states=new Map<string,'applied'|'reverted'>();
  for(const e of entries){
    if(e.kind!=='ai-undo'&&e.kind!=='ai-redo'){shown.push(e);continue;}
    const label=String(e.label??'').replace(/^(Undo|Redo) /,''),answers=shown.filter(a=>a.kind==='ai'&&!a.state&&a.label===label);
    const answer=answers.filter(a=>a.target===e.target).at(-1)??answers.at(-1);
    if(answer)states.set(answer.id,e.kind==='ai-undo'?'reverted':'applied');
  }
  return {shown,states};
}
/** A journal, one per project. Entries are only added, except that a chat answer's `state` changes in place. UI
 *  summaries never replace the stored comparison evidence. */
export class DesignHistory {
  entries:HistoryEntry[]=[];
  private loading?:Promise<void>;
  private writes:Promise<unknown>=Promise.resolve();
  constructor(readonly file=LEGACY_HISTORY_FILE){}
  load(fs:FileSystem){return this.loading??=this.read(fs).then(entries=>{this.entries=entries;}).catch(error=>{this.loading=undefined;throw error;});}
  private async read(fs:FileSystem):Promise<HistoryEntry[]>{
    try{return parseHistory(new TextDecoder().decode(await fs.readFile(this.file)));}
    catch(error){if((error as {code?:string}).code!=='ENOENT')throw error;return [];}
  }
  /** Reads the journal again before changing it, so another tab's entries for this project are kept. */
  private change(fs:FileSystem,next:(current:HistoryEntry[])=>HistoryEntry[]){
    const write=this.writes.catch(()=>{}).then(async()=>{
      await this.load(fs);
      const current=await this.read(fs),entries=next(current);
      if(entries!==current)await fs.atomicWriteFile(this.file,new TextEncoder().encode(JSON.stringify({version:1,entries})));
      this.entries=entries;
    });this.writes=write;return write;
  }
  /** Adds an entry. One that names a chat change (`ref`) the journal already has is not added twice. */
  append(fs:FileSystem,input:Omit<HistoryEntry,'id'|'parent'|'actor'>&{actor?:'user'|'ai'}){
    return this.change(fs,current=>input.ref&&current.some(e=>e.ref===input.ref)?current
      :[...current,{...input,id:crypto.randomUUID(),parent:current.filter(e=>e.project===input.project).at(-1)?.id??'',actor:input.actor??'user'}]);
  }
  /** Records whether a chat answer's change is in the code now, on the answer's own entry: taking a change back and
   *  reapplying it never adds entries. The entry is named by its id, or by the change's `ref`. */
  mark(fs:FileSystem,named:{id?:string;ref?:string},state:'applied'|'reverted'){
    return this.change(fs,current=>{
      const at=current.findIndex(e=>e.kind==='ai'&&(named.id?e.id===named.id:!!named.ref&&e.ref===named.ref));
      return at<0||(current[at].state??'applied')===state?current:current.map((e,i)=>i===at?{...e,state}:e);
    });
  }
  view(project?:string){
    const {shown,states}=foldChat(this.entries.filter(e=>project===undefined||e.project===project));
    return shown.map((e,index)=>({id:e.id,icon:historyIcon(e),number:index+1,label:e.label,target:e.target,actor:e.actor,kind:e.kind,time:e.time,timeLabel:new Date(e.time).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}),changes:e.changes.map((c,i)=>({...c,id:String(i)})),
      // '' for everything but a chat answer. `revertable` says the entry kept the change's code.
      state:e.kind==='ai'?e.state??states.get(e.id)??'applied':'',revertable:e.kind==='ai'&&!!e.kept}));
  }
}
export function draftChanges(beforeState:string,afterState:string,apply=false):HistoryChange[]{
  const parse=(text:string)=>{try{return JSON.parse(text).patches??[];}catch{return [];}};
  const before=new Map<string,any>(parse(beforeState).map((p:any)=>[p.key,p])),after=new Map<string,any>(parse(afterState).map((p:any)=>[p.key,p]));
  return [...new Set([...before.keys(),...after.keys()])].flatMap(key=>{
    const a=before.get(key),b=after.get(key),p=b??a;
    const old=apply?p.original:a?.value??b.original,next=apply?p.value:b?.value??a.original;
    return old===next?[]:[{target:`${p.binding.file}:${p.binding.line}:${p.binding.col}`,property:p.binding.property,before:old,after:next}];
  });
}
/** Structured paths keep workspace edits comparable without interpreting labels. */
export function workspaceChanges(before:any,after:any,path='workspace'):HistoryChange[]{
  if(JSON.stringify(before)===JSON.stringify(after))return [];
  if(before&&after&&typeof before==='object'&&typeof after==='object'){
    if(Array.isArray(before)&&Array.isArray(after)&&[...before,...after].every(x=>x&&typeof x.id==='string')){
      const a=new Map(before.map(x=>[x.id,x])),b=new Map(after.map(x=>[x.id,x]));
      return [...new Set([...a.keys(),...b.keys()])].flatMap(id=>workspaceChanges(a.get(id),b.get(id),`${path}/${id}`));
    }
    if(!Array.isArray(before)&&!Array.isArray(after))return [...new Set([...Object.keys(before),...Object.keys(after)])].flatMap(key=>workspaceChanges(before[key],after[key],`${path}/${key}`));
  }
  const split=path.lastIndexOf('/');
  const value=(v:any)=>v===undefined?'∅':typeof v==='string'?v:JSON.stringify(v);
  return [{target:path.slice(0,split),property:path.slice(split+1),before:value(before),after:value(after)}];
}
