/** Preview states an app declares in `preview-states.json` beside its `app.json`.
 *
 * {
 *   "fixtures": "app.test.contract",   // optional: the answers this test file's leading lines give every test
 *   "fetch": [ …answers… ],             // optional: more answers every state gets
 *   "store": { "session.token": "…" },  // optional: store values every state gets
 *   "states": [
 *     { "id": "chat", "name": "Chat", "route": "/chat/bot/b1", "fetch": [ … ], "store": { "session.token": null } }
 *   ]
 * }
 *
 * A state's answers replace shared answers for the same prefix and method; a store value of null removes a shared one.
 * The helper reads only registered app folders whose `app.json` matches the project's `manifest.json`, as native
 * previews do. Register a folder with EXACT_DESIGN_APPS (paths separated by the platform delimiter). */
import {sdk,target} from '../exact3/sdk.mjs';
import {builds as exact3Builds} from './exact3-inspection';
import {readFile,realpath,stat} from 'node:fs/promises';
import {delimiter,join,resolve,relative,isAbsolute} from 'node:path';
import {STATE_PARAM,previewState,type PreviewFixture,type PreviewState} from './preview-states';
import {screenRoute} from '../studio/project';
import {hasRouteParameters} from '../studio/discovery';

export const STATES_FILE='preview-states.json';
const root=resolve(import.meta.dir,'..');
const compiler=resolve(target,'debug/contract');
const FILE_LIMIT=512*1024;

export type StateScreen={name:string;route:string;path:string;state:string};
/** Where test data comes from, for a person reviewing it: the test file `fixtures` names, the top level of
 *  `preview-states.json`, or one state. `replaces` marks an entry that takes the place of one from an earlier source. */
export type AnswerInfo={method:string;prefix:string;status:number;fail:boolean;body:string;source:'fixtures'|'shared'|'state';replaces:boolean};
export type StoreInfo={key:string;value:string;replaces:boolean};
/** What a state declares itself: its own answers and store values, and the shared store values it removes. */
export type StateChanges={answers:AnswerInfo[];store:StoreInfo[];removed:string[]};
/** The data every state starts with, and what each state changes in it. Bodies are cut to a preview. */
export type TestData={fixtures:string;answers:AnswerInfo[];store:StoreInfo[];states:Record<string,StateChanges>};
export type AppStates={dir:string;states:PreviewState[];screens:StateScreen[];testData:TestData;error:string;notice?:string};
const noData=():TestData=>({fixtures:'',answers:[],store:[],states:{}});
const BODY_PREVIEW=160;

/** The folders the helper may read: EXACT_DESIGN_APPS and EXACT_DESIGN_NATIVE_APPS.
 *  The test launchers add `tools/states-fixture`, which the discovery fixture's `states` mode stands in for. */
export function registeredApps(env=process.env){
  const listed=[env.EXACT_DESIGN_APPS,env.EXACT_DESIGN_NATIVE_APPS].flatMap(v=>(v??'').split(delimiter)).filter(Boolean).map(p=>resolve(root,p));
  return [...(env.EXACT_DESIGN_TEST==='1'?[join(root,'tools/states-fixture')]:[]),...listed];
}

const sorted=(v:unknown)=>JSON.stringify(Array.isArray(v)?v.map(x=>JSON.parse(JSON.stringify(x,Object.keys(x).sort()))).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))):[]);
async function readManifest(origin:string,request:typeof fetch){
  const response=await request(`${origin}/manifest.json`,{redirect:'error',signal:AbortSignal.timeout(4000)});
  if(!response.ok)throw new Error('Could not read the project manifest.');
  const text=await response.text();if(text.length>256*1024)throw new Error('The project manifest is too large.');
  return JSON.parse(text);
}

/** The one registered folder whose app matches the project, or null. */
export async function appFolder(origin:string,{apps=registeredApps(),request=fetch}:{apps?:string[];request?:typeof fetch}={}){
  const local=exact3Builds.get(origin);if(local)return local.dir;
  let manifest:any;try{manifest=await readManifest(origin,request);}catch{return null;}
  const dirs=[...new Set(await Promise.all(apps.map(p=>realpath(p).catch(()=>''))))].filter(Boolean);
  const matches:string[]=[];
  for(const dir of dirs){try{const app=JSON.parse(await readFile(join(dir,'app.json'),'utf8'));if(app.name===manifest.name&&sorted(app.protocol_handlers)===sorted(manifest.protocol_handlers))matches.push(dir);}catch{}}
  return matches.length===1?matches[0]:null;
}

type Step={op:string;prefix?:string;method?:string;response?:{status:number;headers:Record<string,string>|[string,string][];body:string;afterMs?:number};times?:number|null;line?:number};
const leadingCache=new Map<string,{key:string;answers:PreviewFixture[]}>();
/** The answers a test file's leading lines give every test, from the SDK compiler's own reading of the file. */
export async function leadingAnswers(dir:string,file:string,run=compileTests):Promise<PreviewFixture[]>{
  const path=resolve(dir,file),rel=relative(dir,path);
  if(rel.startsWith('..')||isAbsolute(rel)||!path.endsWith('.contract'))throw new Error(`"fixtures" must name a .contract test file inside the app folder.`);
  const info=await stat(path).catch(()=>null);if(!info)throw new Error(`The fixtures file ${rel} was not found.`);
  const key=`${info.mtimeMs}:${info.size}`,cached=leadingCache.get(path);if(cached?.key===key)return cached.answers;
  const tests:{steps:Step[]}[]=JSON.parse(await run(path,dir)).tests??[];
  // The leading lines are the file's steps above its first test. The compiler copies them into every test, except
  // a line a test overrides with its own answer, so collect them from all tests.
  const header=(await readFile(path,'utf8')).split('\n').findIndex(line=>/^test\s/.test(line))+1||Infinity;
  const byLine=new Map<number,Step>();
  for(const test of tests)for(const step of test.steps)if(step.line!==undefined&&step.line<header&&!byLine.has(step.line))byLine.set(step.line,step);
  const answers:PreviewFixture[]=[];
  for(const [,step] of [...byLine].sort((a,b)=>a[0]-b[0])){
    if(step.op==='answer-fetch'&&step.response)answers.push({prefix:step.prefix!,...(step.method?{method:step.method}:{}),status:step.response.status,headers:Array.isArray(step.response.headers)?Object.fromEntries(step.response.headers):step.response.headers,body:step.response.body,...(step.response.afterMs?{afterMs:step.response.afterMs}:{})});
    if(step.op==='fail-fetch'&&step.times==null)answers.push({prefix:step.prefix!,fail:true});
  }
  leadingCache.set(path,{key,answers});
  return answers;
}
async function compileTests(path:string,dir:string){
  const child=Bun.spawn([compiler,'test',path],{cwd:dir,env:{...process.env,EXACT_ROOT:sdk},stdout:'pipe',stderr:'pipe'});
  const timer=setTimeout(()=>child.kill(),30000);
  const [out,err,code]=await Promise.all([new Response(child.stdout).text(),new Response(child.stderr).text(),child.exited]);
  clearTimeout(timer);
  if(code!==0)throw new Error(`The fixtures file did not compile: ${err.trim().split('\n')[0]||'unknown error'}`);
  return out;
}

const same=(a:PreviewFixture,b:PreviewFixture)=>a.prefix===b.prefix&&(a.method??'').toUpperCase()===(b.method??'').toUpperCase();
function merge(shared:PreviewFixture[],own:PreviewFixture[]){return [...shared.filter(s=>!own.some(o=>same(o,s))),...own];}
function mergeStore(shared:Record<string,unknown>,own:Record<string,unknown>){
  const store:Record<string,unknown>={...shared};
  for(const [key,value] of Object.entries(own))if(value===null)delete store[key];else store[key]=value;
  return store;
}
const object=(value:unknown,what:string)=>{if(value===undefined)return {};if(!value||typeof value!=='object'||Array.isArray(value))throw new Error(`${what} must be an object.`);return value as Record<string,unknown>;};
const list=(value:unknown,what:string)=>{if(value===undefined)return [];if(!Array.isArray(value))throw new Error(`${what} must be a list.`);return value as PreviewFixture[];};

// Entries are described as written, so a value a state never used may not be validated: coerce each field.
function answerInfo(f:PreviewFixture,source:AnswerInfo['source'],replaces:boolean):AnswerInfo{
  const fail=f.fail===true,body=fail||f.body===undefined?'':typeof f.body==='string'?f.body:JSON.stringify(f.body)??'';
  return {method:String(f.method??'').toUpperCase(),prefix:String(f.prefix),status:fail?0:Number(f.status)||0,fail,body:body.slice(0,BODY_PREVIEW),source,replaces};
}

/** A state's screen route: its path with the state named in Studio's own parameter. */
export function stateRoute(path:string,id:string){return path+(path.includes('?')?'&':'?')+STATE_PARAM+'='+id;}

/** Read and validate an app folder's states. A missing file is no states; an invalid one is an error. */
export async function readStates(dir:string,run=compileTests):Promise<Omit<AppStates,'dir'>>{
  let text:string;
  try{const info=await stat(join(dir,STATES_FILE));if(info.size>FILE_LIMIT)throw new Error(`${STATES_FILE} is over 512 KB.`);text=await readFile(join(dir,STATES_FILE),'utf8');}
  catch(e){if((e as {code?:string}).code==='ENOENT')return {states:[],screens:[],testData:noData(),error:''};throw e;}
  let body:any;try{body=JSON.parse(text);}catch{throw new Error(`${STATES_FILE} is not valid JSON.`);}
  const file=object(body,STATES_FILE);
  if(file.fixtures!==undefined&&typeof file.fixtures!=='string')throw new Error('"fixtures" must name a test file.');
  const fromTests=file.fixtures?await leadingAnswers(dir,file.fixtures as string,run):[],fromFile=list(file.fetch,'"fetch"');
  const shared=merge(fromTests,fromFile);
  const sharedStore=object(file.store,'"store"');
  const testData=noData();
  if(!Array.isArray(file.states)||file.states.length>200)throw new Error(`${STATES_FILE} needs a "states" list of up to 200 states.`);
  const states:PreviewState[]=[],screens:StateScreen[]=[],ids=new Set<string>();
  for(const [index,raw] of (file.states as unknown[]).entries()){
    const entry=object(raw,`State ${index+1}`),label=typeof entry.id==='string'?`State "${entry.id}"`:`State ${index+1}`;
    const name=typeof entry.name==='string'?entry.name.trim():'';
    if(!name||name.length>120)throw new Error(`${label} needs a name of up to 120 characters.`);
    let path:string;try{path=screenRoute(typeof entry.route==='string'?entry.route:'');}catch{throw new Error(`${label} needs a route starting with /.`);}
    if(hasRouteParameters(path.split('?')[0]))throw new Error(`${label} needs a concrete route, such as /chat/7, not a pattern.`);
    if(new URL(path,'http://x').searchParams.has(STATE_PARAM)||path.includes('#'))throw new Error(`${label} route cannot carry a state or a fragment.`);
    const own=list(entry.fetch,`${label} "fetch"`),ownStore=object(entry.store,`${label} "store"`);
    const state=previewState({id:entry.id,blockUnmatchedFetch:file.blockUnmatchedFetch,fetch:merge(shared,own),store:mergeStore(sharedStore,ownStore)});
    if(ids.has(state.id))throw new Error(`State ids must be unique: "${state.id}" repeats.`);
    ids.add(state.id);states.push(state);screens.push({name,route:stateRoute(path,state.id),path,state:state.id});
    testData.states[state.id]={
      answers:own.map(f=>answerInfo(f,'state',shared.some(s=>same(s,f)))),
      store:Object.entries(ownStore).filter(([,value])=>value!==null).map(([key,value])=>({key,value:String(value),replaces:key in sharedStore})),
      removed:Object.keys(ownStore).filter(key=>ownStore[key]===null&&key in sharedStore),
    };
  }
  // Without states nothing has validated the shared data, and nothing shows it.
  if(states.length){
    testData.fixtures=typeof file.fixtures==='string'?file.fixtures:'';
    testData.answers=shared.map(f=>fromFile.includes(f)?answerInfo(f,'shared',fromTests.some(t=>same(t,f))):answerInfo(f,'fixtures',false));
    testData.store=Object.entries(sharedStore).map(([key,value])=>({key,value:String(value),replaces:false}));
  }
  return {states,screens,testData,error:''};
}

/** The project's states, or an error to show beside its routes. No registered folder means no states. */
export async function previewStatesFor(origin:string,options:{apps?:string[];request?:typeof fetch;run?:typeof compileTests}={}):Promise<AppStates>{
  const dir=await appFolder(origin,options);
  if(!dir)return {dir:'',states:[],screens:[],testData:noData(),error:''};
  try{
    const result=await readStates(dir,options.run);
    if(!exact3Builds.get(origin)?.assetPaths&&result.states.some(state=>state.blockUnmatchedFetch)){
      return {dir,...result,notice:'Studio has no asset list for this app. Fixtures block unmatched fetches, including static files. Launch with --project to allow published assets.'};
    }
    return {dir,...result};
  }
  catch(e){return {dir,states:[],screens:[],testData:noData(),error:e instanceof Error?e.message:`Could not read ${STATES_FILE}.`};}
}
