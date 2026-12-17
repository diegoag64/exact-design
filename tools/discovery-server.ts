import {nativePreviews} from './native-previews';
import {builds as exact3Builds} from './exact3-inspection';
import {previewScreens} from './preview-screens';
import { projectUrl, localPreview } from '../studio/project';
import { previewStatesFor, type AppStates } from './app-states';
import { bridgeFor } from './element-bridge';
import { parseRoutes } from '../studio/discovery';
import { designRequest,designEvents } from './design-session';
import { identifyApp } from './project-identity';

const MAX_BYTES = 1024 * 1024;
function localOrigin(origin: string): boolean {
  try { const u=new URL(origin); return u.protocol==='http:' && ['127.0.0.1','localhost','[::1]'].includes(u.hostname) && u.origin===origin; }
  catch { return false; }
}
export async function readRoutes(origin: string, request: typeof fetch = fetch) {
  const dev = exact3Builds.get(origin)?.dev;
  const endpoint = projectUrl(origin) + '/routes.json';
  const response = dev ? await dev.preview(new Request(endpoint)) :
    await request(endpoint, {redirect:'error', signal:AbortSignal.timeout(4000), headers:{accept:'application/json'}});
  if (!response.ok) throw new Error('No route manifest found. You can still enter a route manually.');
  const reader=response.body?.getReader();
  if (!reader) throw new Error('The route manifest is empty.');
  let size=0, text=''; const decoder=new TextDecoder();
  try {
    while (true) {
      const {done,value}=await reader.read(); if(done) break;
      size+=value.byteLength;
      if(size>MAX_BYTES) throw new Error('The route manifest is too large.');
      text+=decoder.decode(value,{stream:true});
    }
    text+=decoder.decode();
  } finally { await reader.cancel().catch(()=>{}); }
  let body: unknown;
  try { body=JSON.parse(text); } catch { throw new Error('This server did not return an Exact route manifest.'); }
  const routes=parseRoutes(body);
  try {
    const {manifest}=await import('./native-previews');
    const app=await manifest(projectUrl(origin),request);
    const landing=new Set((app.protocol_handlers??[]).map((h:any)=>new URL(h.url,origin).pathname));
    return routes.filter(route=>!landing.has(route.route));
  } catch { return routes; }
}
/** The screens `/discover` lists: the app's routes, then its preview states. Onboarding reviews the test data, so each
 *  state carries what it declares itself (`changes`), and `testData` is what every state starts with. */
export function discovered(routes:Awaited<ReturnType<typeof readRoutes>>,found:Pick<AppStates,'screens'|'testData'>){
  const {states:changes,...testData}=found.testData;
  return {routes:[...routes.map(r=>({...r,state:'',path:r.route})),...found.screens.map(s=>({name:s.name,route:s.route,dynamic:false,state:s.state,path:s.path,changes:changes[s.state]}))],testData};
}
/** Native previews: `native-previews.ts` drives Xcode's simulators; the test launchers use `native-fixture.ts` instead. */
type NativeModule={nativeScreens(body:unknown,request:Request):Response;nativeShot(path:string):Response};
const nativeModule=():Promise<NativeModule>=>process.env.EXACT_DESIGN_TEST==='1'?import('./native-fixture'):import('./native-previews');
/** Expo Simulators: `expo-sessions.ts` runs EAS CLI; the test launchers use `expo-fixture.ts` instead. */
type ExpoModule={expoStream(body:unknown,request:Request):Response;expoSetup(body:unknown):Promise<{ok:boolean;error:string;account:string}>;expoOpen(url:URL):Promise<Response>;expoStatus(url:URL):Promise<Response>};
const expoModule=():Promise<ExpoModule>=>process.env.EXACT_DESIGN_TEST==='1'?import('./expo-fixture'):import('./expo-sessions');
/** The chat can start an agent and write source, so only the studio's own page may ask: other local pages, such as an
 *  app's preview, also have loopback origins. Programs send no Origin. Test launchers use private ports and a fixture. */
const fromStudio=(origin:string|null,studioPort:number)=>!origin||process.env.EXACT_DESIGN_TEST==='1'||[`http://127.0.0.1:${studioPort}`,`http://localhost:${studioPort}`].includes(origin);
export function startDiscoveryServer(port=5275,studioPort: number | null=5273,agents?:import('./agent-chat').AgentService,attach?:(origin:string)=>Promise<unknown>) {
  const server=Bun.serve({hostname:'127.0.0.1',port,maxRequestBodySize:524288,idleTimeout:255,
    async fetch(req) {
      const url=new URL(req.url), origin=req.headers.get('origin');
      // The native launcher calls this private helper directly. No browser origin is trusted.
      if(studioPort===null && origin!==null)return new Response('Forbidden',{status:403});
      if(url.hostname!=='127.0.0.1' || (origin && !localOrigin(origin))) return new Response('Forbidden',{status:403});
      const headers = { 'access-control-allow-origin':origin??'http://127.0.0.1:5273', 'access-control-allow-methods':'GET, POST, OPTIONS', 'access-control-allow-headers':'content-type', 'cache-control':'no-store', vary:'Origin' };
      if(url.pathname==='/health' && req.method==='GET') return Response.json({service:'exact-design-discovery'},{headers});
      // Native screenshots: the real service, or a canned fixture under the test launchers.
      if(url.pathname.startsWith('/native/shot/')&&req.method==='GET'){
        const response=(await nativeModule()).nativeShot(url.pathname.slice('/native/shot/'.length));
        for(const [key,value]of Object.entries(headers))response.headers.set(key,value);
        return response;
      }
      // Open in Simulator: a top-level tab, so no CORS headers; the per-process key in the link guards it.
      if(url.pathname==='/expo/open'&&req.method==='GET')return (await expoModule()).expoOpen(url);
      if(url.pathname==='/expo/status'&&req.method==='GET')return (await expoModule()).expoStatus(url);
      if(exact3Builds.size&&(url.pathname==='/design'||url.pathname==='/design/events')&&origin&&origin!==`http://127.0.0.1:${studioPort}`)return new Response('Forbidden',{status:403});
      if(url.pathname==='/design/events'&&req.method==='GET'){
        const response=designEvents(url.searchParams.get('session')??'',req);
        for(const [key,value]of Object.entries(headers))response.headers.set(key,value);
        return response;
      }
      if(url.pathname==='/agent'||url.pathname==='/agent/action'){
        if(studioPort!==null&&!fromStudio(origin,studioPort))return new Response('Forbidden',{status:403});
        if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
        if(req.method!=='POST'||!req.headers.get('content-type')?.startsWith('application/json'))return new Response(null,{status:405,headers});
        const service=agents??await (await import('./agent-chat')).agentService(),body=await req.json().catch(()=>null);
        const response=url.pathname==='/agent'?service.stream(body,req):Response.json(await service.action(body));
        for(const [key,value]of Object.entries(headers))response.headers.set(key,value);
        return response;
      }
      if(!['/discover','/identify','/design','/previews','/native','/expo','/expo/setup'].includes(url.pathname)) return new Response(null,{status:404,headers});
      if(req.method==='OPTIONS') return new Response(null,{status:204,headers});
      if(req.method!=='POST' || !req.headers.get('content-type')?.startsWith('application/json')) return new Response(null,{status:405,headers});
      try {
        const body=await req.json();
        if(url.pathname==='/native'){const response=(await nativeModule()).nativeScreens(body,req);for(const [key,value]of Object.entries(headers))response.headers.set(key,value);return response;}
        if(url.pathname==='/expo'){const response=(await expoModule()).expoStream(body,req);for(const [key,value]of Object.entries(headers))response.headers.set(key,value);return response;}
        if(url.pathname==='/expo/setup')return Response.json(await (await expoModule()).expoSetup(body),{headers});
        if(url.pathname==='/previews'){const response=previewScreens(body,req);for(const [key,value]of Object.entries(headers))response.headers.set(key,value);return response;}
        if(url.pathname==='/design') {
          try {return Response.json({ok:true,error:'',...await designRequest(body)},{headers});}
          catch(e) {return Response.json({ok:false,error:e instanceof Error?e.message:'Could not update the app.'},{headers});}
        }
        if(typeof body?.url!=='string') throw new Error('Choose a project server first.');
        if(attach && (url.pathname==='/identify'||url.pathname==='/discover') &&
            (!origin || origin===`http://127.0.0.1:${studioPort}`) && localPreview(body.url))
          await attach(new URL(projectUrl(body.url)).origin);
        if(url.pathname==='/identify')return Response.json(await identifyApp(body.url),{headers});
        const routes=await readRoutes(body.url),project=projectUrl(body.url);
        // Preview states from the app's preview-states.json: concrete screens backed by fixture data.
        // A file that does not read keeps the bridge's last good states and is reported beside the routes.
        const found=await previewStatesFor(project);
        if(!found.error&&localPreview(project))bridgeFor(project).setPreviewStates(found.states);
        return Response.json({...discovered(routes,found),error:'',statesAvailable:!!found.dir&&!found.error,notice:found.error||found.notice||'',bridge:localPreview(project)?bridgeFor(project).origin:''},{headers});
      } catch(e) {
        const message=e instanceof Error ? e.message : '';
        const error=message.includes('manifest') || message.startsWith('Use a ') || message.startsWith('Choose a ') ? message : 'Couldn’t reach the project. Check that its dev server is running, then refresh.';
        return Response.json({routes:[],error,notice:''},{headers});
      }
    }
  });
  // Web helpers bind a unique port. The single locked Mac workspace binds
  // an ephemeral port, so use its stable identity instead.
  nativePreviews.options.launcher=studioPort===null?'mac':'web-'+server.port;
  return server;
}
if(import.meta.main) {
  if(process.env.EXACT_DESIGN_TEST==='1') (await import('./discovery-fixture')).startDiscoveryFixture();
  const server=startDiscoveryServer(Number(process.env.PORT??5275));
  console.log(`Screen discovery: ${server.url}`);
}
