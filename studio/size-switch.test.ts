import {test,expect} from 'bun:test';
import {mkdtemp,mkdir,readdir,cp,readFile,writeFile,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {homedir} from 'node:os';
import {startDiscoveryServer} from '../tools/discovery-server';
import {stopElementBridges} from '../tools/element-bridge';
import {suiteBrowser} from '../.exact-sdk/scripts/agent-launch.mjs';

// A size's previews report their heights after they load, and taller screens wrap into other rows. The second switch
// comes well inside the time the first one keeps the view fitted, and its heights arrive after that time has passed.
test('switching sizes keeps every screen in view after late previews change the layout',async()=>{
  const root=resolve(import.meta.dir,'..');await mkdir(resolve(root,'.exact'),{recursive:true});
  const temp=await mkdtemp(resolve(root,'.exact/size-switch-')),editor=resolve(temp,'studio');
  await mkdir(editor);await cp(resolve(root,'tools'),resolve(temp,'tools'),{recursive:true});
  for(const entry of await readdir(resolve(root,'studio'),{withFileTypes:true}))if(entry.isFile()&&!entry.name.includes('.test.')&&!entry.name.endsWith('.d.ts')&&/\.(ts|contract|json|forma)$/.test(entry.name))await cp(resolve(root,'studio',entry.name),resolve(editor,entry.name));
  for(const name of ['assets','modules'])await cp(resolve(root,'studio',name),resolve(editor,name),{recursive:true});
  const app=resolve(temp,'ember');await mkdir(app);
  for(const name of ['app.contract','app.ts','app.forma','app.json','assets'])await cp(resolve(root,'examples/ember',name),resolve(app,name),{recursive:true});
  const helper=startDiscoveryServer(0);
  await writeFile(resolve(editor,'app.ts'),(await readFile(resolve(editor,'app.ts'),'utf8')).replace("'http://127.0.0.1:5175'",JSON.stringify(helper.url.origin)));
  const manifest=JSON.parse(await readFile(resolve(editor,'app.json'),'utf8'));delete manifest.commands;delete manifest.server;await writeFile(resolve(editor,'app.json'),JSON.stringify(manifest));
  const freePort=()=>{const s=Bun.serve({hostname:'127.0.0.1',port:0,fetch:()=>new Response()});const p=s.port;s.stop(true);return p;};
  const editorPort=freePort(),appPort=freePort(),children:any[]=[];
  const start=async(dir:string,name:string,port:number)=>{
    const launcher=resolve(temp,name+'.mjs');await writeFile(launcher,`import {run} from ${JSON.stringify(resolve(root,'.exact-sdk/scripts/app-cli.mjs'))};process.exit(await run({dir:${JSON.stringify(dir)},name:${JSON.stringify(name)},exact2:${JSON.stringify(resolve(root,'.exact-sdk'))},args:['web','--port','${port}']}));`);
    const child=Bun.spawn([process.execPath,launcher],{cwd:root,env:{...process.env,PATH:resolve(homedir(),'.cargo/bin')+':'+process.env.PATH,EXACT_FEEDBACK:'0',EXACT_TOOL_PORT:String(editorPort)},stdout:Bun.file(resolve(temp,name+'.log')),stderr:Bun.file(resolve(temp,name+'-errors.log'))});children.push(child);
    const end=Date.now()+40000;for(;;){try{if((await fetch('http://127.0.0.1:'+port)).ok)return child;}catch{}if(Date.now()>end)throw new Error(name+' did not start: '+await Bun.file(resolve(temp,name+'-errors.log')).text());await new Promise(r=>setTimeout(r,100));}
  };
  let suite:any;const errors:string[]=[];
  try{
    await Promise.all([start(editor,'size-editor',editorPort),start(app,'size-ember',appPort)]);
    suite=await suiteBrowser();
    const page=await (await suite.newContext({viewport:{width:1440,height:900}})).newPage();
    page.on('pageerror',(e:Error)=>errors.push(e.message));
    await page.goto(`http://127.0.0.1:${editorPort}/?connect=http://127.0.0.1:${appPort}&name=Ember&viewports=Core&skip=1`,{waitUntil:'load'});
    const unveiled=()=>page.waitForFunction(()=>new URL(location.href).searchParams.has('project')&&!!document.querySelector('[data-testid="filter-phone"]')&&!document.querySelector('[data-testid="canvas-loading"]'),undefined,{timeout:30000});
    const choose=(size:string)=>page.locator(`[data-testid="filter-${size}"]`).click();
    // Visible frames, how many are cut off by the canvas, the tallest one's own height, and the canvas scale.
    const view=()=>page.evaluate(()=>{
      const stage=document.querySelector('[data-testid="canvas-stage"]')!.getBoundingClientRect();
      const frames=[...document.querySelectorAll<HTMLElement>('[data-testid^="frame-view-"]')].filter(f=>getComputedStyle(f).visibility!=='hidden');
      const cut=frames.map(f=>f.getBoundingClientRect()).filter(r=>r.left<stage.left-1||r.top<stage.top-1||r.right>stage.right+1||r.bottom>stage.bottom+1).length;
      return {count:frames.length,cut,tallest:Math.max(...frames.map(f=>f.offsetHeight)),scale:parseFloat(getComputedStyle(frames[0]).scale)};
    });
    // Reloading with one size chosen leaves the others' previews unloaded, so their heights are unknown until shown.
    const cold=async()=>{await choose('desktop');await page.waitForTimeout(600);await page.reload({waitUntil:'load'});await unveiled();};
    let release=()=>{},gate=Promise.resolve();
    const hold=()=>{gate=new Promise<void>(r=>{release=r;});};
    await page.route((url:URL)=>url.searchParams.get('__ed_canvas')==='1',async(route:any)=>{await gate;await route.continue().catch(()=>{});});
    await unveiled();await cold();
    await choose('tablet');await page.waitForTimeout(1200);
    hold();
    // Record every scale the canvas draws, to tell a smooth move from a jump.
    await page.evaluate(()=>{const w=window as any;w.scales=new Set();const f=()=>{const e=[...document.querySelectorAll('[data-testid^="frame-view-"]')].find(e=>getComputedStyle(e).visibility!=='hidden');if(e)w.scales.add(getComputedStyle(e).scale);requestAnimationFrame(f);};f();});
    await choose('phone');await page.waitForTimeout(2600);
    const early=await view();
    expect(early.count).toBe(10);expect(early.cut).toBe(0);
    release();await page.waitForFunction((h:number)=>[...document.querySelectorAll<HTMLElement>('[data-testid^="frame-view-"]')].some(f=>getComputedStyle(f).visibility!=='hidden'&&f.offsetHeight>h),early.tallest,{timeout:15000});
    await page.waitForTimeout(2500);
    const late=await view();
    expect(late.tallest).toBeGreaterThan(early.tallest);
    expect(late.count).toBe(10);expect(late.cut).toBe(0);expect(late.scale).not.toBe(early.scale);
    expect(await page.evaluate(()=>(window as any).scales.size)).toBeGreaterThan(6);
    // A camera the person moved stays where they left it, whatever loads afterwards.
    await cold();hold();await choose('phone');await page.waitForTimeout(800);
    await page.locator('[data-testid="canvas"]').hover({position:{x:700,y:20}});await page.mouse.wheel(0,40);await page.waitForTimeout(300);
    const left=await view();
    release();await page.waitForFunction((h:number)=>[...document.querySelectorAll<HTMLElement>('[data-testid^="frame-view-"]')].some(f=>getComputedStyle(f).visibility!=='hidden'&&f.offsetHeight>h),left.tallest,{timeout:15000});
    await page.waitForTimeout(1000);
    expect((await view()).scale).toBe(left.scale);
    expect(errors).toEqual([]);
  }finally{await suite?.close();for(const child of children){child.kill('SIGTERM');await child.exited;}helper.stop(true);stopElementBridges();await rm(temp,{recursive:true,force:true});}
},120000);
