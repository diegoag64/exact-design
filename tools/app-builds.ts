import {existsSync} from 'node:fs';
import {readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {generationOf,leaseGeneration} from '../.exact-sdk/host/web/generations.mjs';

/** A build of the app that its dev server keeps, and keeps serving, until it is released. */
export type HeldBuild={id:string;release():void};
/** The build the app at this address runs now. Null when its dev server does not keep earlier builds. */
export async function holdBuild(url:string,app:string):Promise<HeldBuild|null>{
  const page=await fetch(url+'/',{redirect:'error',signal:AbortSignal.timeout(4000)}).then(r=>r.text());
  const id=/<base\s+href=["']\/\.exact\/gen\/([a-f0-9]{32})\/["']/i.exec(page)?.[1];
  if(!id)return null;
  const loops=resolve(app,'target/web-loops'),dirs=[resolve(app,'dist'),...(await readdir(loops).catch(()=>[])).map(name=>resolve(loops,name,'js'))];
  const dist=dirs.find(dir=>existsSync(`${dir}.gen/${id}`)||generationOf(dir)===id);
  return dist?{id,release:leaseGeneration(dist,id)}:null;
}
