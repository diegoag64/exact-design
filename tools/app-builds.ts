import {builds as exact3Builds} from './exact3-inspection';
import {existsSync} from 'node:fs';
import {cp,mkdir,mkdtemp,readFile,readdir,realpath,rename,rm,symlink,utimes,writeFile} from 'node:fs/promises';
import {basename,dirname,resolve} from 'node:path';

import type {SourceChange} from './change-set';

/** A build of the app that its dev server keeps, and keeps serving, until it is released. */
export type HeldBuild={id:string;release():void};

/** Where the app's dev server keeps its builds, and the one it runs now. Null when it does not keep earlier builds. */
async function servedBuild(url:string,app:string){
  const page=await fetch(url+'/',{redirect:'error',signal:AbortSignal.timeout(4000)}).then(r=>r.text());
  const id=/<base\s+href=["']\/\.exact\/gen\/([a-f0-9]{32})\/["']/i.exec(page)?.[1];
  if(!id)return null;
  const {generationOf,leaseGeneration}=await import('../.exact-sdk/host/web/generations.mjs');
  const loops=resolve(app,'target/web-loops'),dirs=[resolve(app,'dist'),...(await readdir(loops).catch(()=>[])).map(name=>resolve(loops,name,'js'))];
  const dist=dirs.find(dir=>existsSync(`${dir}.gen/${id}`)||generationOf(dir)===id);
  return dist?{id,dist,generationOf,leaseGeneration}:null;
}

/** The build the app at this address runs now. Null when its dev server does not keep earlier builds. */
export async function holdBuild(url:string,app:string):Promise<HeldBuild|null>{
  const local=exact3Builds.get(url);if(local?.dir===app)return local.hold();
  const served=await servedBuild(url,app);
  return served?{id:served.id,release:served.leaseGeneration(served.dist,served.id)}:null;
}

const sdk=resolve(import.meta.dir,'../.exact-sdk');
const skipped=new Set(['target','dist','.exact','.git','node_modules']);
/** Builds the app as its source would be with `changes` written, without writing them, and puts the build beside
 *  the dev server's kept builds, so the server serves it like one of its own. A dev build of a copy, so it matches
 *  what the canvas runs. */
export async function buildWith(url:string,app:string,changes:SourceChange[]):Promise<HeldBuild>{
  const local=exact3Builds.get(url);if(local?.dir===app)return local.hold(changes);
  const served=await servedBuild(url,app);
  if(!served)throw new Error('This app’s server doesn’t keep earlier builds.');
  const {generationOf,leaseGeneration}=served;
  const {buildFileCards}=await import('../.exact-sdk/host/web/serve.mjs');
  const root=await realpath(app);await mkdir(resolve(root,'target'),{recursive:true});
  // Inside the app's target folder: on the same disk as the kept builds, and skipped by every source walk.
  const work=await mkdtemp(resolve(root,'target','exact-design-compare-')),copy=resolve(work,basename(root)),out=resolve(work,'out');
  try{
    await mkdir(copy);
    for(const name of await readdir(root)){
      if(skipped.has(name)||name.startsWith('dist.'))continue;
      await cp(resolve(root,name),resolve(copy,name),{recursive:true});
    }
    if(existsSync(resolve(root,'node_modules')))await symlink(resolve(root,'node_modules'),resolve(copy,'node_modules'),'dir');
    for(const c of changes){
      const path=resolve(copy,c.file);
      if(c.after===null)await rm(path,{force:true});
      else{await mkdir(dirname(path),{recursive:true});await writeFile(path,c.after);}
    }
    const run=Bun.spawn([process.execPath,resolve(sdk,'host/web-js/build.mjs'),basename(root),'--out',out,'--render','none','--dev'],
      {cwd:sdk,env:{...process.env,EXACT_APP_DIR:copy,EXACT_FEEDBACK:'0'},stdout:'pipe',stderr:'pipe'});
    const timer=setTimeout(()=>run.kill(),120000);
    const [log,err,code]=await Promise.all([new Response(run.stdout).text(),new Response(run.stderr).text(),run.exited]).finally(()=>clearTimeout(timer));
    // The dev loop writes a build's receipt as it publishes it (host/web-js/dev.mjs); this one, whose files name its
    // generation, is written the same way.
    if(code===0){
      const app=JSON.parse(await readFile(resolve(copy,'app.json'),'utf8')).app??{};
      await writeFile(resolve(out,'.exact-build.json'),JSON.stringify({exactBuild:1,target:'js',app:{id:app.id,name:app.name},files:buildFileCards(out)})+'\n');
    }
    const id=code===0?generationOf(out):null;
    if(!id){
      const lines=`${log}\n${err}`.split('\n').filter(l=>l.trim()&&!/ warning \[/.test(l)),said=lines.findLast(l=>/error/i.test(l))??lines.at(-1)??'';
      throw new Error(`The app couldn’t be built without this answer. ${said.trim().slice(0,240)}`.trim());
    }
    // Leased before it is put in place, so the server's cleanup never takes it.
    const release=leaseGeneration(served.dist,id),kept=resolve(`${served.dist}.gen`,id);
    if(!existsSync(kept)&&generationOf(served.dist)!==id){
      await mkdir(dirname(kept),{recursive:true});
      await rename(out,kept).catch(e=>{if(!existsSync(kept))throw e;});
      const now=new Date();await utimes(kept,now,now).catch(()=>{});
    }
    return {id,release};
  }finally{await rm(work,{recursive:true,force:true});}
}
