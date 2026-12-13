import {mkdir,mkdtemp,readFile,readdir,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,relative,resolve,sep} from 'node:path';
import {brotliCompressSync,brotliDecompressSync,constants} from 'node:zlib';
import {builds as exact3Builds} from './exact3-inspection';
import {checkLayout,replaceSource} from './layout-source';

/** One file's text before and after a change. `null` means the file does not exist on that side. */
export type SourceChange={file:string;before:string|null;after:string|null};
type Check=typeof checkLayout;

const skipped=new Set(['.exact','target','dist','.git','node_modules','assets','tools']);
const writable=(rel:string)=>/\.(contract|forma)$/.test(rel)||rel==='app.ts';

/** The app's own source the chat may read: Contract, design and data-module files. */
export async function sourceFiles(app:string):Promise<string[]>{
  const root=await realpath(app),found:string[]=[];
  const walk=async(dir:string)=>{
    for(const entry of await readdir(dir,{withFileTypes:true})){
      if(entry.name.startsWith('.')||skipped.has(entry.name)||entry.name.startsWith('dist.'))continue;
      const path=resolve(dir,entry.name);
      if(entry.isDirectory())await walk(path);
      else if(entry.isFile()&&/\.(contract|forma|ts)$/.test(entry.name)&&!entry.name.endsWith('.d.ts'))found.push(relative(root,path).split(sep).join('/'));
      if(found.length>400)throw new Error('This project has too many source files.');
    }
  };
  await walk(root);
  return found.sort();
}

/** Resolves a file inside the app. New files resolve through their nearest existing folder, so links cannot lead outside. */
export async function appFile(app:string,file:string,write=false){
  const root=await realpath(app),wanted=resolve(root,file),rel=relative(root,wanted).split(sep).join('/');
  const inside=(path:string)=>{const r=relative(root,path);return r===''||(r!=='..'&&!r.startsWith('..'+sep));};
  if(!rel||!inside(wanted)||rel.split('/').some(part=>part.startsWith('.')||skipped.has(part)))throw new Error(`${file} is not one of this app’s source files.`);
  let dir=wanted,real='';
  while(!real){real=await realpath(dir).catch(()=>'');if(!real)dir=dirname(dir);}
  if(!inside(real))throw new Error(`${file} is outside this app.`);
  if(!/\.(contract|forma|ts)$/.test(rel)||(write&&!writable(rel)))throw new Error(write?`Only .contract files, .forma files and app.ts can be edited, not ${file}.`:`${file} is not a readable source file.`);
  if(write&&[...exact3Builds.values()].some(build=>build.dir===root)&&(!/^[\w.-]+\.(contract|forma)$/.test(rel)))
    throw new Error('The Exact3 preview edits top-level Contract and Forma files. Its TypeScript data source is shared.');
  return {root,path:wanted,rel};
}
export const readSource=async(path:string)=>readFile(path,'utf8').catch((e:NodeJS.ErrnoException)=>{if(e.code==='ENOENT')return null;throw e;});

/** Compiles the whole batch before writing any of it, then writes it together or not at all. */
export async function writeChanges(app:string,changes:SourceChange[],check:Check=checkLayout){
  const batch:(SourceChange&{path:string})[]=[];
  for(const change of changes)if(change.before!==change.after){
    const {path,rel}=await appFile(app,change.file,true);
    if(await readSource(path)!==change.before)throw new Error(`${rel} changed since it was read. Read it again.`);
    batch.push({...change,file:rel,path});
  }
  if(!batch.length)return [];
  for(const change of batch)if(change.file.endsWith('.ts')&&change.after!==null)new Bun.Transpiler({loader:'ts'}).transformSync(change.after);
  // Files the batch removes are compiled as gone, so nothing left behind can still need them.
  const compiled=batch.filter(c=>!c.file.endsWith('.ts')),root=await realpath(app);
  if(compiled.length){
    const main=compiled.find(c=>c.file==='app.contract');
    if(main&&main.after===null)throw new Error('app.contract can’t be removed.');
    const entry=main?.after??await readFile(resolve(root,'app.contract'),'utf8');
    await check(root,'app.contract',entry,Object.fromEntries(compiled.map(c=>[c.file,c.after])));
  }
  const put=async(path:string,from:string|null,to:string|null)=>{
    if(await readSource(path)!==from)throw new Error('The source changed while it was being checked. Read it again.');
    if(to===null)await rm(path);
    else if(from===null){await mkdir(dirname(path),{recursive:true});await writeFile(path,to,{flag:'wx'});}
    else await replaceSource(path,from,to);
  };
  const written:typeof batch=[];
  try{for(const c of batch){await put(c.path,c.before,c.after);written.push(c);}}
  catch(error){for(const c of written.reverse())await put(c.path,c.after,c.before).catch(()=>{});throw error;}
  return batch.map(({file,before,after})=>({file,before,after}));
}

/** Folds a later write into the changes of the same answer, so an answer is one undo step. */
export function mergeChanges(all:SourceChange[],next:SourceChange[]){
  const files=new Map(all.map(c=>[c.file,{...c}]));
  for(const c of next){const known=files.get(c.file);if(known)known.after=c.after;else files.set(c.file,{...c});}
  return [...files.values()].filter(c=>c.before!==c.after);
}

/** Takes an answer's changes back, or puts them in again with `redo`, keeping edits made since to other lines. */
export async function swapChanges(app:string,changes:SourceChange[],redo=false,check:Check=checkLayout){
  return writeChanges(app,await swappedChanges(app,changes,redo),check);
}
/** What `swapChanges` would write, from the source as it is now, without writing it. */
export async function swappedChanges(app:string,changes:SourceChange[],redo=false){
  const next:SourceChange[]=[];
  for(const change of changes){
    const from=redo?change.before:change.after,to=redo?change.after:change.before;
    const {path,rel}=await appFile(app,change.file,true),now=await readSource(path);
    if(now===to)continue;
    if(now===from){next.push({file:rel,before:now,after:to});continue;}
    if(now===null||from===null||to===null)throw new Error(`${rel} changed since, so this can’t be ${redo?'redone':'undone'} on its own.`);
    next.push({file:rel,before:now,after:await merge(now,from,to,rel,redo)});
  }
  return next;
}
async function merge(now:string,from:string,to:string,file:string,redo:boolean){
  const dir=await mkdtemp(resolve(tmpdir(),'exact-design-merge-'));
  try{
    const paths=[now,from,to].map((_,i)=>resolve(dir,String(i)));
    await Promise.all([now,from,to].map((text,i)=>writeFile(paths[i],text)));
    const run=Bun.spawn(['git','merge-file','-p','-q',...paths],{stdout:'pipe',stderr:'ignore'});
    const [text,code]=await Promise.all([new Response(run.stdout).text(),run.exited]);
    if(code!==0)throw new Error(`The same lines of ${file} changed since, so this can’t be ${redo?'redone':'undone'} on its own.`);
    return text;
  }finally{await rm(dir,{recursive:true,force:true});}
}

/** An answer's change set as the timeline keeps it: the app's folder identity and each file's text before and after. */
export type KeptChange={id:string;identity:string;files:SourceChange[]};
const KEPT_LIMIT=256*1024,KEPT_TEXT=16*1024*1024;
/** Packs a change set into text the timeline can save, so the change can be taken back after the helper restarts.
 *  A file's two sides are nearly the same, so compressed together they cost about a fifth of one. Empty when the result
 *  would not fit in a request to the helper. */
export function packChange(change:KeptChange){
  const text=JSON.stringify(change);
  if(text.length>KEPT_TEXT)return '';
  const packed='c1.'+brotliCompressSync(text,{params:{[constants.BROTLI_PARAM_QUALITY]:9,[constants.BROTLI_PARAM_LGWIN]:24,[constants.BROTLI_PARAM_SIZE_HINT]:text.length}}).toString('base64');
  return packed.length>KEPT_LIMIT?'':packed;
}
/** Reads what `packChange` wrote. The text comes back from browser storage, so its shape is checked again. */
export function unpackChange(packed:string):KeptChange{
  try{
    if(!packed.startsWith('c1.')||packed.length>KEPT_LIMIT)throw new Error('unknown');
    const data=JSON.parse(brotliDecompressSync(Buffer.from(packed.slice(3),'base64'),{maxOutputLength:KEPT_TEXT*2}).toString('utf8'));
    const side=(v:unknown)=>v===null||typeof v==='string';
    if(typeof data?.id!=='string'||typeof data.identity!=='string'||!Array.isArray(data.files)||!data.files.length||data.files.length>400
      ||data.files.some((f:any)=>typeof f?.file!=='string'||!side(f.before)||!side(f.after)))throw new Error('unknown');
    return {id:data.id,identity:data.identity,files:data.files.map((f:SourceChange)=>({file:f.file,before:f.before,after:f.after}))};
  }catch{throw new Error('The timeline didn’t keep this change’s code, so it can’t be reverted from here.');}
}

export type DiffLine={id:number;kind:'add'|'remove'|'gap';text:string};
/** The changed lines of a file, for the chat's change card. */
export async function diffLines(change:SourceChange,limit=3000):Promise<{added:number;removed:number;lines:DiffLine[]}>{
  const dir=await mkdtemp(resolve(tmpdir(),'exact-design-diff-'));
  try{
    await Promise.all([writeFile(resolve(dir,'a'),change.before??''),writeFile(resolve(dir,'b'),change.after??'')]);
    const run=Bun.spawn(['git','diff','--no-index','--no-color','--no-ext-diff','-U0','a','b'],{cwd:dir,stdout:'pipe',stderr:'ignore'});
    const text=await new Response(run.stdout).text();
    let added=0,removed=0,body=false,out:string[]=[],into:string[]=[];const lines:Omit<DiffLine,'id'>[]=[];
    // Where a place swaps lines one for one, each old line sits above its new one.
    const flush=()=>{
      const pairs=out.length===into.length;
      if(pairs)out.forEach((text,i)=>lines.push({kind:'remove',text},{kind:'add',text:into[i]}));
      else lines.push(...out.map(text=>({kind:'remove' as const,text})),...into.map(text=>({kind:'add' as const,text})));
      added+=into.length;removed+=out.length;out=[];into=[];
    };
    for(const line of text.split('\n')){
      if(line.startsWith('@@')){flush();if(body)lines.push({kind:'gap',text:''});body=true;continue;}
      if(!body)continue;
      if(line.startsWith('+'))into.push(line.slice(1).trim());
      else if(line.startsWith('-'))out.push(line.slice(1).trim());
    }
    flush();
    return {added,removed,lines:lines.slice(0,limit).map((l,id)=>({id,...l,text:l.text.slice(0,4000)}))};
  }finally{await rm(dir,{recursive:true,force:true});}
}
