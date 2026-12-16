import {builds as exact3Builds} from './exact3-inspection';
import {createHash} from 'node:crypto';
import {realpath} from 'node:fs/promises';
import {projectUrl} from '../studio/project';

export const unregisteredProject = 'Studio couldn’t verify this app’s source. Connect to the local URL printed by exact dev or launch Studio with --project=/path/to/app.';
// Non-editable previews may supply an identity from a trusted local adapter.
export const previewIdentities=new Map<string,string>();

/** What the helper learned about the app at a project address.
 *  `verified`: the launcher registered the app's folder, so `identity` names that folder.
 *  `unverified`: something answers at the address, but it does not say which app it is.
 *  `offline`: nothing answers at the address. */
export type AppIdentity={state:'verified'|'unverified'|'offline';identity:string;name:string;error:string};

// Never trust a served manifest or a remote path as authority to edit a folder.
export async function identifyApp(value:string,request:typeof fetch=fetch,resolveDir:(dir:string)=>Promise<string>=realpath):Promise<AppIdentity>{
  const origin=projectUrl(value),u=new URL(origin);
  if(u.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(u.hostname))return {state:'unverified',identity:'',name:'',error:'Only apps on this computer can be identified.'};
  const local=exact3Builds.get(origin);
  const name=local?.dev ? {value:local.dev.name,reached:true} : await manifestName(origin,request);
  if(local)return {state:'verified',identity:await folderIdentity(local.dir,resolveDir),name:name.value,error:''};
  const identity=previewIdentities.get(origin);
  if(identity&&name.reached)return {state:'verified',identity,name:name.value,error:''};
  return {state:name.reached?'unverified':'offline',identity:'',name:name.value,
    error:name.reached?unregisteredProject:'Couldn’t reach the app.'};
}
/** A stable, opaque identity for an app folder: the studio never stores or shows the path itself. */
export async function folderIdentity(dir:string,resolveDir:(dir:string)=>Promise<string>=realpath){
  const real=await resolveDir(dir).catch(()=>dir);
  return 'app-'+createHash('sha256').update(real).digest('hex').slice(0,24);
}
async function manifestName(origin:string,request:typeof fetch){
  try{
    const r=await request(`${origin}/manifest.json`,{redirect:'error',signal:AbortSignal.timeout(3000)});
    const text=r.ok?(await r.text()).slice(0,256*1024):'';
    let value='';try{const name=JSON.parse(text)?.name;if(typeof name==='string')value=name.trim().slice(0,120);}catch{}
    return {reached:true,value};
  }catch{return {reached:false,value:''};}
}
