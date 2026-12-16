import {createStudioService} from './studio-service';
import {test,expect} from 'bun:test';
import {parseRoutes,hasRouteParameters} from './discovery';
import {readRoutes,startDiscoveryServer} from '../tools/discovery-server';

test('Exact routes preserve order, omit notfound, deduplicate, and identify parameters',()=>{
  expect(parseRoutes({routes:[{name:'home',pattern:'/'},{name:'noteDetail',pattern:'/note/:id'},{name:'files',pattern:'/files/*path'},{name:'alias',pattern:'/'},{name:'notfound',pattern:'',notfound:true}]})).toEqual([
    {name:'Home',route:'/',dynamic:false,state:'',path:'/'},{name:'Note Detail',route:'/note/:id',dynamic:true,state:'',path:'/note/:id'},{name:'Files',route:'/files/*path',dynamic:true,state:'',path:'/files/*path'}
  ]);
  expect(hasRouteParameters('/notes/7')).toBe(false);
  expect(parseRoutes({routes:[]})).toEqual([]);
  for(const value of [{}, {routes:[null]}, {routes:[{name:'bad',pattern:'//evil.com'}]}, {routes:[{name:'bad',pattern:''}]}]) expect(()=>parseRoutes(value)).toThrow();
});
test('reads a real manifest and reports missing, malformed and oversized responses',async()=>{
  const fixture=Bun.serve({port:0,hostname:'127.0.0.1',fetch:()=>Response.json({routes:[{name:'library',pattern:'/'}]})});
  try { expect(await readRoutes(fixture.url.origin)).toEqual([{name:'Library',route:'/',dynamic:false,state:'',path:'/'}]); }
  finally {fixture.stop(true);}
  for(const response of [new Response('missing',{status:404}),new Response('<html>app</html>'),new Response('x'.repeat(1024*1024+1))]) {
    await expect(readRoutes('http://localhost:5274', (async()=>response) as typeof fetch)).rejects.toThrow();
  }
});
test('helper admits local editor requests and refuses unrelated browser origins',async()=>{
  const server=startDiscoveryServer(0);
  const fixture=Bun.serve({port:0,hostname:'127.0.0.1',fetch:()=>Response.json({routes:[{name:'home',pattern:'/'}]})});
  const call=(origin:string)=>fetch(new URL('/discover',server.url),{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({url:fixture.url.origin})});
  try {
    const allowed=await call('http://127.0.0.1:5273');
    expect((await allowed.json()).routes[0].route).toBe('/');
    expect(allowed.headers.get('access-control-allow-origin')).toBe('http://127.0.0.1:5273');
    expect((await call('https://unrelated.example')).status).toBe(403);
    expect((await call('null')).status).toBe(403);
  } finally {server.stop(true);fixture.stop(true);}
});

test('setup re-discovers an app after another app used the same port',async()=>{
 const operations=createStudioService('http://127.0.0.1:5275',()=>fetch);
 const original=globalThis.fetch;
 let routes=[{name:'Onboarding Goal',route:'/onboarding/goal'}];
 const files=new Map<string,Uint8Array>();
 const storage:any={fs:{readFile:async(p:string)=>{if(!files.has(p))throw {code:'ENOENT'};return files.get(p);},atomicWriteFile:async(p:string,b:Uint8Array)=>{files.set(p,b);},mkdir:async()=>{}}};
 const call=(source:string,args:unknown[]):Promise<any>=>Promise.resolve(operations[source](args,storage));
 globalThis.fetch=(async()=>Response.json({routes,error:''})) as typeof fetch;
 try {
  await call('discover',['http://127.0.0.1:5274',[],0]);
  routes=[{name:'Discover',route:'/'},{name:'Library',route:'/library'}];
  const result=await call('library',['','setup','Beat Connect','http://127.0.0.1:5274','Phone','','',1]);
  expect(result.ok).toBe(true);
  const doc=await call('document',[result.project,1]);
  expect(doc.groups.map((g:any)=>g.name)).toEqual(['Discover','Library']);
 }finally{globalThis.fetch=original;}
});

test('the helper identifies an app by its folder, not its port, and never reads exact.json',async()=>{
  const {identifyApp}=await import('../tools/project-identity');
  const {mkdtemp,symlink,rm}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');const {join}=await import('node:path');
  const root=await mkdtemp(join(tmpdir(),'exact-design-identity-')),dir=join(root,'lumen'),other=join(root,'tide'),link=join(root,'lumen-link');
  await Bun.write(join(dir,'app.json'),'{}');await Bun.write(join(other,'app.json'),'{}');await symlink(dir,link);
  const {builds}=await import('../tools/exact3-inspection');
  const origin='http://127.0.0.1:6123';
  const app=(async(input:string)=>{
    expect(new URL(input).pathname).toBe('/manifest.json');
    return Response.json({name:'Preview'});
  }) as typeof fetch;
  const {designRequest}=await import('../tools/design-session');
  const {stopElementBridges}=await import('../tools/element-bridge');
  const register=(dir:string)=>builds.set(origin,{dir,files:{},map:{digest:'test',nodes:[]},ir:{tokens:[]}} as any);
  try{
    expect(await identifyApp(origin,app)).toMatchObject({state:'unverified',identity:''});
    await expect(designRequest({op:'open',url:origin})).rejects.toThrow('--project=/path/to/app');
    register(dir);
    const {identity}=await identifyApp(origin,app);
    expect(identity).toMatch(/^app-[a-f\d]{24}$/);
    register(link);
    expect((await identifyApp(origin,app)).identity).toBe(identity);
    const opened=await designRequest({op:'open',url:origin,identity});
    await designRequest({op:'close',session:opened.session});
    register(other);
    expect((await identifyApp(origin,app)).identity).not.toBe(identity);
    await expect(designRequest({op:'open',url:origin,identity})).rejects.toThrow('different app');
  }finally{builds.delete(origin);stopElementBridges();await rm(root,{recursive:true,force:true});}
});
