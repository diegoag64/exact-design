import {scopePreviewIdentity} from '../tools/preview-identity';
import {test,expect} from 'bun:test';
import {selectionPan} from './modules/web/canvas-navigation.js';
import {installPlanRegions} from './modules/web/plan-regions.js';
import {heldRaster,oversized,settleZoom,detailTier,zoomAudience} from './modules/web/index.js';
import {ElementBridge,bridgeFor,stopElementBridges} from '../tools/element-bridge';
import {DesignSession} from '../tools/design-session';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {visibleSvgShape,visibleColor} from '../tools/plan-geometry.js';

const previewCrypto={getRandomValues:(bytes:Uint8Array)=>bytes.fill(1)};

for(const type of ['keydown','pointerdown'])test(`plan regions ignore disconnected frames on ${type}`,()=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'window'),handlers=new Map<string,Function>(),sent:any[]=[];
  const target={closest:(selector:string)=>selector==='[data-testid="canvas-stage"]'?target:null};
  const frame={localName:'iframe',getRootNode:()=>({}),isConnected:true,src:'http://localhost/?__ed_events=project-v2&__ed_canvas=1',
    contentWindow:{postMessage:(packet:any)=>sent.push(packet)},closest:target.closest,
    clientWidth:100,clientHeight:100,getBoundingClientRect:()=>({left:0,top:0,right:100,bottom:100,width:100,height:100})};
  const root={dataset:{},contains:(node:any)=>node===target,addEventListener:()=>{},removeEventListener:()=>{},
    querySelectorAll:()=>frame.isConnected?[frame]:[],
    querySelector:(selector:string)=>selector==='[aria-label="Design canvas"]'?{closest:()=>null}:null};
  Object.defineProperty(globalThis,'window',{configurable:true,value:{
    addEventListener:(name:string,handler:Function)=>handlers.set(name,handler),removeEventListener:(name:string)=>handlers.delete(name),
  }});
  let dispose:undefined|(()=>void);
  try{
    dispose=installPlanRegions(root);
    handlers.get('message')!({source:frame.contentWindow,origin:'http://localhost',data:{kind:'exact-design:canvas',op:'region',region:{x:10,y:10,width:20,height:20}}});
    const dispatch=()=>{
      let prevented=false,stopped=false;
      handlers.get(type)!({type,key:'Escape',button:0,target,clientX:200,clientY:200,
        preventDefault:()=>{prevented=true;},stopImmediatePropagation:()=>{stopped=true;}});
      return {prevented,stopped};
    };
    expect(dispatch()).toEqual({prevented:type==='keydown',stopped:type==='keydown'});
    expect(sent).toEqual([{kind:'exact-design:region',op:'clear'}]);
    sent.length=0;frame.isConnected=false;
    expect(dispatch()).toEqual({prevented:false,stopped:false});
    expect(sent).toEqual([]);
  }finally{
    dispose?.();
    if(previous)Object.defineProperty(globalThis,'window',previous);else Reflect.deleteProperty(globalThis,'window');
  }
});

for(const mode of ['iframe','exact-preview'])for(const type of ['keydown','pointerdown'])test(`plan regions forget reloaded ${mode} frames on ${type}`,()=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'window'),navigatorBefore=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  const handlers=new Map<string,Function>(),loads=new Set<Function>(),sent:any[]=[],copied:string[]=[];
  const target={localName:'img',closest:(selector:string)=>selector==='[data-testid="canvas-stage"]'?target:null};
  const shadow=mode==='exact-preview';
  const host={matches:(selector:string)=>selector==='exact-preview[data-exact-preview]',closest:target.closest,shadowRoot:{querySelector:():unknown=>frame}};
  const frame={localName:'iframe',getRootNode:()=>shadow?{host}:{},isConnected:true,src:'http://localhost/?__ed_events=project-v2&__ed_canvas=1',
    contentWindow:{postMessage:(packet:any)=>sent.push(packet)},closest:target.closest,
    clientWidth:100,clientHeight:100,getBoundingClientRect:()=>({left:0,top:0,right:100,bottom:100,width:100,height:100})};
  const root={dataset:{},contains:(node:any)=>node===target,querySelectorAll:()=>[shadow?host:frame],
    querySelector:(selector:string)=>selector==='[aria-label="Design canvas"]'?{closest:()=>null}:null,
    addEventListener:(name:string,handler:Function,capture:boolean)=>{expect(name).toBe('load');expect(capture).toBe(true);loads.add(handler);},
    removeEventListener:(name:string,handler:Function,capture:boolean)=>{expect(name).toBe('load');expect(capture).toBe(true);expect(loads.delete(handler)).toBe(true);}};
  Object.defineProperty(globalThis,'window',{configurable:true,value:{
    addEventListener:(name:string,handler:Function)=>handlers.set(name,handler),removeEventListener:(name:string)=>handlers.delete(name),
  }});
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:(text:string)=>{copied.push(text);return Promise.resolve();}}}});
  let dispose:undefined|(()=>void);
  try{
    dispose=installPlanRegions(root);
    handlers.get('message')!({source:frame.contentWindow,origin:'http://localhost',data:{kind:'exact-design:canvas',op:'region',
      region:{x:10,y:10,width:80,height:80},copy:{x:20,y:20,width:30,height:20},text:'stale spec'}});
    const dispatch=(kind:string,extra={})=>{
      let prevented=false,stopped=false;
      handlers.get(kind)!({type:kind,key:'Escape',button:0,target,clientX:25,clientY:25,...extra,
        preventDefault:()=>{prevented=true;},stopImmediatePropagation:()=>{stopped=true;},stopPropagation:()=>{stopped=true;}});
      return {prevented,stopped};
    };
    expect(dispatch('keydown')).toEqual({prevented:true,stopped:true});
    for(const load of loads)load({target});
    expect(dispatch('keydown')).toEqual({prevented:true,stopped:true});
    sent.length=0;
    for(const load of loads)load({target:shadow?host:frame});
    expect(dispatch(type)).toEqual({prevented:false,stopped:false});
    if(type==='keydown')expect(dispatch('keydown',{key:'a',code:'KeyA',altKey:true})).toEqual({prevented:false,stopped:false});
    expect(sent).toEqual([]);expect(copied).toEqual([]);
    expect(loads.size).toBe(1);
    dispose();dispose=undefined;expect(loads.size).toBe(0);
  }finally{
    dispose?.();
    if(previous)Object.defineProperty(globalThis,'window',previous);else Reflect.deleteProperty(globalThis,'window');
    if(navigatorBefore)Object.defineProperty(globalThis,'navigator',navigatorBefore);else Reflect.deleteProperty(globalThis,'navigator');
  }
});

test('plan scenes retain zero-opacity modals and their stacking key but skip hidden descendants',()=>{
  const script=readFileSync(new URL('../tools/plan-client.js',import.meta.url),'utf8');
  const style={display:'block',visibility:'visible',opacity:'1',position:'static',zIndex:'auto',backgroundImage:'none',backgroundColor:'transparent',boxShadow:'none',outlineStyle:'none',filter:'none',overflowX:'visible',overflowY:'visible'};
  const element=(tag:string,opacity:string,children:any[]=[],modal=false):any=>({localName:tag,children,childNodes:[],textContent:'',
    style:{...style,opacity},matches:(selector:string)=>modal&&selector.includes(':modal'),querySelector:()=>null,getAttribute:()=>null,
    getBoundingClientRect:()=>({left:20,top:20,right:220,bottom:120,width:200,height:100})});
  const visible=element('div','1'),hidden=element('div','0',[element('div','1')]);
  const modal=element('dialog','0',[visible,hidden],true);
  const popover=element('div','0');popover.matches=(selector:string)=>selector.includes(':popover-open');
  const root={children:[modal,popover]};
  const read=runInNewContext(script.slice(script.indexOf('function readScene()'),script.indexOf('/* Drawing the plan'))+'\nreadScene;',{
    document:{getElementById:()=>root,documentElement:{clientWidth:400,clientHeight:800}},host:null,
    getComputedStyle:(node:any)=>node.style,px:(v:string)=>parseFloat(v)||0,maskUrl:()=>'',visibleColor:()=>false,layerName:()=> 'Dialog',
  });
  visible.style={...visible.style,marginTop:'1.5px',marginRight:'2px',marginBottom:'0px',marginLeft:'-4px'};
  const scene=read();
  expect(scene.records.map((r:any)=>r.margin)).toEqual([[0,0,0,0],[1.5,2,0,-4]]);
  expect(scene.records.map((r:any)=>r.node)).toEqual([modal,visible]);
  expect(scene.records.map((r:any)=>r.key[0])).toEqual([1,1]);
  const sibling=element('div','1'),card=element('div','1',[modal,sibling]);
  card.style={...card.style,overflowX:'hidden',overflowY:'hidden'};
  card.getBoundingClientRect=()=>({left:300,top:600,right:380,bottom:680,width:80,height:80});
  root.children=[card];
  for(const selector of [':modal',':popover-open']){
    modal.matches=(s:string)=>s.includes(selector);modal.style.opacity=selector===':modal'?'0':'1';
    const records=read().records,record=(node:any)=>records.find((r:any)=>r.node===node);
    expect(record(modal).clip).toEqual({x:0,y:0,r:400,b:800});expect(record(modal).visible).toBe(true);
    expect(record(visible).clip).toEqual({x:0,y:0,r:400,b:800});expect(record(visible).visible).toBe(true);
    expect(record(sibling).clip).toEqual({x:300,y:600,r:380,b:680});expect(record(sibling).visible).toBe(false);
    expect(record(modal).key[0]).toBe(1);expect(record(sibling).key[0]).toBe(0);
    modal.style.overflowX='auto';modal.style.overflowY='auto';
    expect(read().records.find((r:any)=>r.node===visible).clip).toEqual({x:20,y:20,r:220,b:120});
    modal.style.overflowX='visible';modal.style.overflowY='visible';
  }
});

test('file SVG parsing excludes hidden shapes through the SVG root before outlining',()=>{
  const script=readFileSync(new URL('../tools/plan-client.js',import.meta.url),'utf8');
  const node=(attrs:Record<string,string>={},parentElement:any=null):any=>({parentElement,getAttribute:(name:string)=>attrs[name]??null,closest:()=>null});
  const root=node({visibility:'hidden'});root.localName='svg';
  const visible=node({visibility:'visible'},root),hidden=node({},root),transparent=node({opacity:'0',visibility:'visible'},root);
  const group=node({style:'display:none'},root),nested=node({visibility:'visible'},group);
  root.querySelectorAll=()=>[visible,hidden,transparent,nested];
  const parse=runInNewContext(script.slice(script.indexOf('function parseSvg('),script.indexOf('// Readable text:'))+'\nparseSvg;',{
    DOMParser:class{parseFromString(){return {documentElement:root};}},SHAPES:'path',visibleSvgShape,
  });
  expect(parse('<svg/>').shapes).toEqual([visible]);
  root.getAttribute=(name:string)=>name==='style'?'opacity:0':null;
  expect(parse('<svg/>').shapes).toEqual([]);
});

test('file SVG plans copy only geometry and text attributes',()=>{
  const script=readFileSync(new URL('../tools/plan-client.js',import.meta.url),'utf8');
  const node=(localName:string,attrs:Record<string,string>={}):any=>({localName,attrs:{...attrs},children:[],
    getAttribute(name:string){return this.attrs[name]??null;},hasAttribute(name:string){return name in this.attrs;},
    setAttribute(name:string,value:any){this.attrs[name]=String(value);},removeAttribute(name:string){delete this.attrs[name];},
    append(child:any){this.children.push(child);}});
  const unsafe={onfocus:'window.stolen=true',onload:'window.stolen=true',tabindex:'0',autofocus:'',href:'javascript:alert(1)','xlink:href':'#app',id:'app',class:'app',style:'fill:red','data-plan-shape':'app'};
  const path=node('path',{...unsafe,d:'M0 0L4 4',transform:'translate(1 1)'}),text=node('text',{...unsafe,x:'2',y:'3','font-size':'12','text-anchor':'middle'});
  path.parentElement=node('g',{transform:'scale(2)'});text.textContent='Label';
  const draw=runInNewContext(script.slice(script.indexOf('function outlineShape('),script.indexOf('function drawInlineSvg('))+'\ndrawIcon;',{
    svgSource:()=>({viewBox:'0 0 24 24',shapes:[path,text]}),k:()=>1,
    el:(tag:string,attrs:any,parent:any)=>{const n=node(tag,attrs);parent?.append(n);return n;},
    document:{importNode:(n:any)=>node(n.localName,n.attrs)},
  });
  const g=node('g');draw(g,{src:'mask',x:20,y:40,w:24,h:24});
  const [p,t]=g.children[0].children,outline={fill:'none',stroke:'var(--ink)','stroke-width':'1','vector-effect':'non-scaling-stroke','stroke-linejoin':'round','stroke-linecap':'round'};
  expect(p.attrs).toEqual({d:'M0 0L4 4',transform:'scale(2) translate(1 1)',...outline});
  expect(t.attrs).toEqual({x:'2',y:'3','font-size':'12','text-anchor':'middle',...outline});expect(t.textContent).toBe('Label');
});

test('inline SVG plans strip handlers and focus attributes from the root and descendants',()=>{
  const script=readFileSync(new URL('../tools/plan-client.js',import.meta.url),'utf8');
  const node=()=>({attrs:new Map([['onfocus','window.stolen=true'],['onClick','window.stolen=true'],['tabindex','0'],['autofocus',''],['id','app'],['data-visible','yes'],['href','#app']]),
    get attributes(){return [...this.attrs.keys()].map(name=>({name}));},removeAttribute(name:string){this.attrs.delete(name);},setAttribute:()=>{}});
  const child=node(),copy={...node(),querySelectorAll:(s:string)=>s==='*'||s==='[id]'?[child]:[]};
  const source={cloneNode:()=>copy,getScreenCTM:()=>null,querySelectorAll:()=>[]};
  const draw=runInNewContext(script.slice(script.indexOf('function drawInlineSvg('),script.indexOf('function drawPlan('))+'\ndrawInlineSvg;',{SHAPES:'path'});
  draw({append:()=>{}},{node:source,x:0,y:0,w:24,h:24});
  for(const n of [copy,child])expect([...n.attrs]).toEqual([['data-visible','yes'],['href','#app']]);
});

test('inline SVG plans omit hidden shapes before outlining or cloning wide strokes',()=>{
  const script=readFileSync(new URL('../tools/plan-client.js',import.meta.url),'utf8');
  const style={display:'inline',visibility:'visible',opacity:'1',stroke:'black',strokeWidth:'6',strokeOpacity:'1',fill:'none',fillOpacity:'1',strokeDasharray:'none',getPropertyValue:()=>''};
  const draw=runInNewContext(script.slice(script.indexOf('function drawInlineSvg('),script.indexOf('function drawPlan('))+'\ndrawInlineSvg;',{
    getComputedStyle:(n:any)=>n.computed,SHAPES:'path',GEOMETRY:[],k:()=>1,
  });
  const cases=[
    {own:{},group:{},root:{},drawn:true},
    {own:{opacity:'0'},group:{},root:{},drawn:false},
    {own:{},group:{opacity:'0'},root:{},drawn:false},
    {own:{display:'none'},group:{},root:{},drawn:false},
    {own:{},group:{display:'none'},root:{},drawn:false},
    {own:{visibility:'hidden'},group:{},root:{},drawn:false},
    {own:{opacity:'0.5'},group:{opacity:'0.5'},root:{},drawn:true},
    {own:{},group:{},root:{opacity:'0'},drawn:false},
    {own:{},group:{},root:{display:'none'},drawn:false},
    {own:{visibility:'visible'},group:{visibility:'hidden'},root:{},drawn:true},
  ];
  for(const {own,group,root,drawn} of cases){
    let removed=false,clones=0;
    const shape:any={style:{setProperty:()=>{}},remove:()=>{removed=true;},cloneNode:()=>{clones++;return shape;},after:()=>{},setAttribute:()=>{}};
    const copy={attributes:[],querySelectorAll:(s:string)=>s==='path'?[shape]:[],removeAttribute:()=>{},setAttribute:()=>{}};
    const source:any={computed:{...style,...root},parentElement:{computed:{...style,opacity:'0'}},cloneNode:()=>copy,getScreenCTM:()=>null};
    const parent={computed:{...style,...group},parentElement:source};
    source.querySelectorAll=()=>[{localName:'path',computed:{...style,...own},parentElement:parent}];
    draw({append:()=>{}},{node:source,x:0,y:0,w:24,h:24});
    expect(removed).toBe(!drawn);expect(clones).toBe(drawn?1:0);
  }
});

test.each([
  {name:'zero fill opacity',own:{fillOpacity:'0'},drawn:false},
  {name:'no fill',own:{fill:'none'},drawn:false},
  {name:'transparent fill',own:{fill:'transparent'},drawn:false},
  {name:'zero alpha fill',own:{fill:'rgba(0, 0, 0, 0)'},drawn:false},
  {name:'zero alpha modern fill',own:{fill:'color(srgb 0 0 0 / 0)'},drawn:false},
  {name:'visible stroke without fill',own:{fill:'none',stroke:'black'},drawn:true},
  {name:'zero stroke opacity',own:{fill:'none',stroke:'black',strokeOpacity:'0'},drawn:false},
  {name:'zero stroke width',own:{fill:'none',stroke:'black',strokeWidth:'0px'},drawn:false},
  {name:'transparent stroke',own:{fill:'none',stroke:'rgba(0, 0, 0, 0)'},drawn:false},
  {name:'normal text',own:{},drawn:true},
])('inline SVG text respects paint visibility: $name',({own,drawn})=>{
  const script=readFileSync(new URL('../tools/plan-client.js',import.meta.url),'utf8');
  const computed={display:'inline',visibility:'visible',opacity:'1',fill:'rgb(0, 0, 0)',fillOpacity:'1',stroke:'none',strokeOpacity:'1',strokeWidth:'1px',getPropertyValue:()=>'',...own};
  const draw=runInNewContext(script.slice(script.indexOf('function drawInlineSvg('),script.indexOf('function drawPlan('))+'\ndrawInlineSvg;',{
    getComputedStyle:(n:any)=>n.computed,SHAPES:'text',GEOMETRY:[],visibleColor,
  });
  let removed=false;const painted:Record<string,string>={};
  const shape={style:{setProperty:(p:string,v:string)=>{painted[p]=v;}},remove:()=>{removed=true;}};
  const copy={attributes:[],querySelectorAll:(s:string)=>s==='text'?[shape]:[],removeAttribute:()=>{},setAttribute:()=>{}};
  const source:any={computed:{opacity:'1',display:'inline'},cloneNode:()=>copy,getScreenCTM:()=>null};
  source.querySelectorAll=()=>[{localName:'text',computed,parentElement:source}];
  draw({append:()=>{}},{node:source,x:0,y:0,w:100,h:100});
  expect(removed).toBe(!drawn);
  if(drawn){expect(painted.fill).toBe('var(--ink)');expect(painted['fill-opacity']).toBe('.5');expect(painted.stroke).toBe('none');}
});

test.each([
  {name:'painted tspan',own:{fill:'none'},children:[{tag:'tspan',own:{}}],kept:[true]},
  {name:'painted textPath',own:{fill:'none'},children:[{tag:'textPath',own:{fill:'none',stroke:'black'}}],kept:[true]},
  {name:'all children transparent',own:{fill:'none'},children:[{own:{fill:'transparent'}},{own:{fillOpacity:'0'}},{own:{fill:'none',stroke:'rgba(0, 0, 0, 0)'}}],kept:[false,false,false]},
  {name:'visible text with hidden span',own:{},children:[{own:{display:'none'}},{own:{fill:'transparent'}}],kept:[false,false]},
  ...['display','visibility','opacity'].map(prop=>({name:'nested span hidden by '+prop,own:{fill:'none'},children:[{own:{[prop]:prop==='display'?'none':prop==='visibility'?'hidden':'0'},children:[{own:{}}]}],kept:[false]})),
  {name:'unpainted span with painted child',own:{fill:'none'},children:[{own:{fill:'none'},children:[{own:{}}]}],kept:[true]},
])('inline SVG text descendants: $name',({own,children,kept})=>{
  const script=readFileSync(new URL('../tools/plan-client.js',import.meta.url),'utf8');
  const style={display:'inline',visibility:'visible',opacity:'1',fill:'black',fillOpacity:'1',stroke:'none',strokeOpacity:'1',strokeWidth:'1px',getPropertyValue:()=>''};
  const draw=runInNewContext(script.slice(script.indexOf('function drawInlineSvg('),script.indexOf('function drawPlan('))+'\ndrawInlineSvg;',{
    getComputedStyle:(n:any)=>n.computed,SHAPES:'text',GEOMETRY:[],visibleColor,
  });
  const node=(spec:any,parent:any=null):any=>{
    const original:any={localName:spec.tag||'tspan',computed:{...style,...spec.own},parentElement:parent};
    const copy:any={painted:{},removed:false,remove(){this.removed=true;},style:{setProperty:(p:string,v:string)=>{copy.painted[p]=v;}}};
    const pairs=(spec.children||[]).map((child:any)=>node(child,original));
    original.children=pairs.map((p:any)=>p.original);copy.children=pairs.map((p:any)=>p.copy);
    return {original,copy};
  };
  const pair=node({tag:'text',own,children}),shape=pair.copy;
  const copy={attributes:[],querySelectorAll:(s:string)=>s==='text'?[shape]:[],removeAttribute:()=>{},setAttribute:()=>{}};
  const source:any={computed:style,cloneNode:()=>copy,getScreenCTM:()=>null,querySelectorAll:()=>[pair.original]};
  pair.original.parentElement=source;
  draw({append:()=>{}},{node:source,x:0,y:0,w:100,h:100});
  expect(shape.removed).toBe(own.fill==='none'&&!kept.some(Boolean));
  expect(shape.children.map((c:any)=>!c.removed)).toEqual(kept);
  const ink=(c:any)=>{expect(c.painted.fill).toBe('var(--ink)');expect(c.painted['fill-opacity']).toBe('.5');expect(c.painted.stroke).toBe('none');};
  if(!shape.removed)ink(shape);
  const check=(o:any,c:any)=>{
    if(c.removed)return;
    if(o.computed.fill==='black'||o.computed.stroke==='black')ink(c);
    else expect(c.painted.fill).toBe('none');
    o.children.forEach((n:any,i:number)=>check(n,c.children[i]));
  };
  pair.original.children.forEach((n:any,i:number)=>check(n,shape.children[i]));
});

test('layer names describe layout spans without repeating their descendants text',()=>{
  const script=readFileSync(new URL('../tools/element-bridge-client.js',import.meta.url),'utf8');
  const present=runInNewContext(script.slice(script.indexOf('function presentElement('),script.indexOf('function snapshot('))+'\npresentElement;');
  const element=(tag:string,text:string,children=false,label='')=>({tagName:tag,textContent:text,dataset:{},getAttribute:(name:string)=>name==='aria-label'?label:null,querySelector:()=>children?{}:null});
  const title='The art of paying attention',column={display:'flex',flexDirection:'column',overflowY:'visible'};
  expect(present(element('SPAN',title+' An excerpt',true),column)).toEqual({kind:'column',label:'Column'});
  expect(present(element('SPAN',title),{display:'block'})).toEqual({kind:'text',label:title});
  expect(present(element('BUTTON',title+' An excerpt',true,title),column)).toEqual({kind:'button',label:title});
  expect(present(element('DIV',title,true),{...column,overflowY:'auto'})).toEqual({kind:'scroll',label:'Scroll'});
  expect(present(element('BUTTON','',false,'A'.repeat(200)),column).label).toHaveLength(120);
});

test('preview proxy injects before bootstrap, forwards routes, and refuses token and foreign-origin requests',async()=>{
  const paths:string[]=[];
  const app=Bun.serve({hostname:'127.0.0.1',port:0,fetch:req=>{
    paths.push(new URL(req.url).pathname+new URL(req.url).search);
    return new Response('<!doctype html><head><script>original()</script></head><body>App</body>',{headers:{'content-type':'text/html'}});
  }}),bridge=new ElementBridge(app.url.origin);
  try{
    const html=await(await fetch(bridge.origin+'/note?record=7&__ed_frame=view-1')).text();
    expect(paths).toEqual(['/note?record=7']);
    expect(html.indexOf('window.fetch')).toBeLessThan(html.indexOf('original()'));
    expect(html).toContain('/__exact_design/canvas-input-client.js');
    expect(html.indexOf('/__exact_design/canvas-input-client.js')).toBeLessThan(html.indexOf('original()'));
    expect(html).toContain('/__exact_design/client.js');
    expect((await fetch(bridge.origin+'/__forma/token')).status).toBe(404);
    expect((await fetch(bridge.origin+'/__tamber/token')).status).toBe(404);
    expect((await fetch(bridge.origin+'/note',{headers:{origin:'https://unrelated.example'}})).status).toBe(403);
    expect(paths.length).toBe(1);
  }finally{bridge.server.stop(true);app.stop(true);}
});
test('preview proxy admits the native wrapper only on scoped preview pages',async()=>{
  const appPolicy="frame-ancestors 'self' http://127.0.0.1:4242";
  const devPolicy="frame-ancestors 'self' http://127.0.0.1:5173";
  const policy=`${appPolicy}, ${devPolicy}`;
  const app=Bun.serve({hostname:'127.0.0.1',port:0,fetch:()=>new Response('<head></head>',{
    headers:{'content-type':'text/html','content-security-policy':policy},
  })}),bridge=new ElementBridge(app.url.origin);
  try{
    const native={referer:'http://exact.invalid/'};
    const frame=bridge.origin+'/?__ed_frame=view-1';
    const nativePreview=await fetch(frame,{headers:native});
    const browserPreview=await fetch(frame,{headers:{referer:'http://127.0.0.1:5173/'}});
    const unscoped=await fetch(bridge.origin+'/',{headers:native});
    expect(nativePreview.headers.get('content-security-policy')).toBe(`${policy} http://exact.invalid`);
    expect(browserPreview.headers.get('content-security-policy')).toBe(policy);
    expect(unscoped.headers.get('content-security-policy')).toBe(policy);
  }finally{bridge.server.stop(true);app.stop(true);}
});
test('preview proxy adapts the frame sampler chunk and passes unknown chunks through',async()=>{
  const sampler='function w(e){e?.exactFlowCapture||(n=performance.now(),!h&&(h=requestAnimationFrame(S)))}export{t as createFrameSampler};';
  const app=Bun.serve({hostname:'127.0.0.1',port:0,fetch:req=>{
    const path=new URL(req.url).pathname;
    return new Response(path.endsWith('/frames-known.js')?sampler:'export const frames=1;',{headers:{'content-type':'text/javascript',etag:'"chunk"'}});
  }}),bridge=new ElementBridge(app.url.origin);
  try{
    const known=await fetch(bridge.origin+'/.exact/gen/build/frames-known.js');
    expect(await known.text()).toBe(sampler.replace('{e?.','{globalThis.__exactDesignCanvas===!0||e?.'));
    expect(known.headers.get('cache-control')).toBe('no-store');expect(known.headers.get('etag')).toBeNull();
    const unknown=await fetch(bridge.origin+'/.exact/gen/build/frames-other.js');
    expect(await unknown.text()).toBe('export const frames=1;');expect(unknown.headers.get('etag')).toBe('"chunk"');
  }finally{bridge.server.stop(true);app.stop(true);}
});
test('tree commands are scoped to a frame and the plan it reported',async()=>{
  const bridge=new ElementBridge('http://127.0.0.1:1');
  const node={id:'node',identity:'[2,[]]',path:'root/0:button',parent:'',depth:0,label:'Save',tag:'button',site:2,instance:[]};
  const post=(frame:string,after=0)=>fetch(bridge.origin+'/__exact_design/tree',{method:'POST',headers:{origin:bridge.origin,'content-type':'application/json'},body:JSON.stringify({frame,after,build:'page',plan:'plan-1',inspecting:true,nodes:[node]})});
  try{
    expect((await post('phone')).ok).toBe(true);bridge.select('phone','node');
    expect((await(await post('tablet')).json()).commands).toEqual([]);
    const tasks=(await(await post('phone')).json()).commands;
    expect(tasks[0]).toMatchObject({id:'node',plan:'plan-1',op:'select'});
    expect((await(await post('phone',tasks[0].seq)).json()).commands).toEqual([]);
    bridge.hover('phone','node');bridge.hover('phone','');
    expect((await(await post('phone')).json()).commands).toMatchObject([
      {op:'select',id:'node'}, {op:'hover',id:'',plan:'plan-1'},
    ]);
  }finally{bridge.server.stop(true);}
});
test('selection commands are pushed without another tree poll',async()=>{
  const bridge=new ElementBridge('http://127.0.0.1:1'),abort=new AbortController();
  try{
    const response=await fetch(bridge.origin+'/__exact_design/events?frame=phone',{signal:abort.signal});
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    const reader=response.body!.getReader(),decoder=new TextDecoder();
    expect(decoder.decode((await reader.read()).value)).toContain(': connected');
    bridge.select('tablet','other');bridge.select('phone','target');
    const pushed=decoder.decode((await reader.read()).value);
    expect(pushed).toContain('"id":"target"');expect(pushed).not.toContain('"id":"other"');
    bridge.hover('phone','hovered');
    expect(decoder.decode((await reader.read()).value)).toContain('"op":"hover","id":"hovered"');
    bridge.hover('phone','');
    expect(decoder.decode((await reader.read()).value)).toContain('"op":"hover","id":""');
    await reader.cancel();
  }finally{abort.abort();bridge.server.stop(true);}
});
test('shutdown releases cached preview ports so a restart can reuse them',()=>{
  const target='http://127.0.0.1:51991';
  try{
    const first=bridgeFor(target),origin=first.origin;
    stopElementBridges();
    const restarted=bridgeFor(target);
    expect(restarted).not.toBe(first);expect(restarted.origin).toBe(origin);
  }finally{stopElementBridges();}
});
test('hover follows element bounds, clears safely, and does not cancel an in-flight selection',async()=>{
  const animations=new Map<number,Function>();let next=0,inspecting=true,rect={left:10,top:20,width:100,height:40};
  const picked:string[]=[],overlays:any[]=[];
  const element:any={isConnected:true,dataset:{site:'2'},tagName:'BUTTON',textContent:'Save',parentElement:null,
    closest:()=>null,checkVisibility:()=>true,getBoundingClientRect:()=>rect,getAttribute:()=>null,
    setAttribute(){},removeAttribute(){},scrollIntoView(){}};
  const context:any={URL,crypto:previewCrypto,window:{},location:{href:'http://localhost/?__ed_frame=phone'},exact:{plan:'plan-1'},innerWidth:400,innerHeight:800,
    requestAnimationFrame:(fn:Function)=>{animations.set(++next,fn);return next;},cancelAnimationFrame:(id:number)=>animations.delete(id),
    addEventListener(){},setInterval(){},fetch:()=>new Promise(()=>{}),EventSource:class{},PointerEvent:class{constructor(public type:string){}},
    getComputedStyle:()=>({display:'block'}),gate:(event:any)=>picked.push(event.type),
    document:{head:{append(){}},body:{append:(el:any)=>{el.isConnected=true;overlays.push(el);}},
      getElementById:()=>inspecting?{}:null,querySelectorAll:()=>[element],
      createElement:()=>({dataset:{},style:{},isConnected:false,setAttribute(){},remove(){this.isConnected=false;}})},
  };
  const script=readFileSync(new URL('../tools/element-bridge-client.js',import.meta.url),'utf8');
  // Stub Exact's native inspector module; execute the production command and overlay code.
  runInNewContext(script.replaceAll("import('/__dev/inspect.js')",'Promise.resolve({gate})')+'\nglobalThis.testClient={deliver,snapshot};',context);
  context.testClient.snapshot();const id='root/0:button';
  const selection=context.testClient.deliver({seq:1,op:'select',id,plan:'plan-1'});
  await context.testClient.deliver({seq:2,op:'hover',id,plan:'plan-1'});
  const outline=overlays.at(-1);expect(outline.style.width).toBe('100px');expect(outline.style.cssText).toContain('pointer-events:none');
  const step=()=>{const callbacks=[...animations.values()];animations.clear();for(const fn of callbacks)fn();};
  rect={...rect,left:25,width:160};step();await selection;
  expect(outline.style.left).toBe('25px');expect(outline.style.width).toBe('160px');expect(picked).toEqual(['pointerdown','pointerup']);
  await context.testClient.deliver({seq:3,op:'hover',id:'',plan:'plan-1'});expect(outline.isConnected).toBe(false);
  await context.testClient.deliver({seq:4,op:'hover',id,plan:'old-plan'});expect(outline.isConnected).toBe(false);
  await context.testClient.deliver({seq:2,op:'hover',id,plan:'plan-1'});expect(outline.isConnected).toBe(false);
  await context.testClient.deliver({seq:5,op:'hover',id,plan:'plan-1'});context.exact.plan='plan-2';step();expect(outline.isConnected).toBe(false);
  await context.testClient.deliver({seq:6,op:'hover',id,plan:'plan-2'});inspecting=false;step();expect(outline.isConnected).toBe(false);
  inspecting=true;await context.testClient.deliver({seq:7,op:'hover',id,plan:'plan-2'});element.isConnected=false;step();expect(outline.isConnected).toBe(false);
});
test('selection restoration waits for the new plan and verifies the source location',async()=>{
  let files={'app.contract':'before'},events:any[]=[];
  const node={id:'old',identity:'[2,[]]',path:'root/0:button',parent:'',depth:0,label:'Save',tag:'button',site:2,instance:[]};
  const frame={frame:'phone',page:'generation-1',build:'page',plan:'old-plan',inspecting:true,nodes:[node],seen:Date.now()};
  const commands:any[]=[];
  const request=(async(url:string,init:any)=>{
    const body=JSON.parse(init.body);
    if(url.endsWith('/events')){const reply={files,events,seq:1,epoch:'run'};events=[];return Response.json(reply);}
    if(body.method==='hello')return Response.json({ok:{protocol:'forma/1.18',files}});
    if(body.method==='inspect')return Response.json({ok:{builds:['page']}});
    if(body.method==='transaction'){files={'app.contract':'after'};return Response.json({ok:{files,inverse:'undo'}});}
    throw new Error('Unexpected request');
  }) as typeof fetch;
  const s=new DesignSession('http://localhost:5174','fixture',request);
  const hovers:any[]=[];
  s.bridge={frames:new Map([['phone',frame]]),origin:'http://localhost:9999',select:(...args:any[])=>commands.push(args),linkedHover:(frame:string,id:string)=>hovers.push([frame,id])} as any;
  await s.start();
  const source={file:'app.contract',line:10,col:5};
  events=[{event:'selection',build:'page',site:2,instance:[],source,rows:[{name:'background_color',editable:{rung:'template',file:'app.contract',at:{line:10,col:10},sha256:'before',row:'background-color',text:'#fff'}}]}];
  const picked=await s.poll();expect(picked.crumbs[0].label).toBe('Save');
  expect(picked.selectionRevision).toBe(1);expect((await s.poll()).selectionRevision).toBe(1);
  s.hover('old');s.hover('');
  expect(hovers).toEqual([['phone','old'],['phone','']]);expect(s.view()).toEqual(picked);
  s.hover('old');s.hover('removed');expect(hovers.at(-1)).toEqual(['phone','']);expect(s.view()).toEqual(picked);
  await s.edit(picked.version,0,'#000');await s.apply();expect(s.view().restoring).toBe(true);
  await s.poll();expect(commands.length).toBe(0);
  // A literal source edit can renumber every plan site without moving the element.
  frame.plan='new-plan';frame.nodes=[{...node,id:'new',identity:'[40,[]]',site:40}];
  await s.poll();expect(commands).toEqual([['phone','new']]);
  // A page may keep Exact's build ID across a reload. Reattach and reselect it.
  frame.page='generation-2';await s.poll();expect(commands).toEqual([['phone','new'],['phone','new']]);
  events=[{event:'selection',build:'page',site:40,instance:[],source,rows:[]}];
  await s.poll();expect(s.view().restoring).toBe(false);expect(s.view().selectedLabel).toBe('Save');
  expect(s.view().selectionRevision).toBe(1);
  const immediate=s.navigate('new');expect(immediate.selecting).toBe(true);expect(immediate.tree[0].selected).toBe(true);
  // Layers focus follows the source identity, which survives a shift in tree paths.
  expect(immediate.tree[0].identity).toBe('[40,[]]');expect(immediate.rows).toEqual([]);
  expect(immediate.selectionRevision).toBe(2);
  events=[{event:'selection',build:'page',site:2,instance:[],source,rows:[]}];
  await s.poll();expect(s.view().selecting).toBe(true);
  events=[{event:'selection',build:'page',site:40,instance:[],source,rows:[]}];
  await s.poll();expect(s.view().selecting).toBe(false);
  expect(s.view().selectionRevision).toBe(2);
  events=[{event:'selection',build:'page',site:40,instance:[],source,rows:[]}];
  expect((await s.poll()).selectionRevision).toBe(3);
  s.restoring={frame:'phone',path:node.path,file:'app.contract',line:10,col:5,sha:'after',before:'after',plan:'new-plan',sent:'',since:Date.now()};
  frame.plan='third-plan';events=[{event:'selection',build:'page',site:40,instance:[],source:{...source,line:99},rows:[]}];
  await s.poll();expect(s.view().restoring).toBe(false);expect(s.view().source).toBe('');
  events=[{event:'selected',build:'page',selected:null}];await s.poll();expect(s.ended).toBe(true);
});
test('the first selection waits for instance paths in the next hierarchy snapshot',async()=>{
  let events:any[]=[];
  const request=(async(url:string,init:any)=>{
    const body=JSON.parse(init.body);
    if(url.endsWith('/events')){const reply={files:{},events,seq:1,epoch:'run'};events=[];return Response.json(reply);}
    return Response.json({ok:body.method==='hello'?{protocol:'forma/1.18',files:{}}:{builds:['page']}});
  }) as typeof fetch;
  const node={id:'node',identity:'[12,[]]',path:'root/0:div',parent:'',depth:0,label:'Row',tag:'div',site:12,instance:[] as unknown[]};
  const frame={frame:'phone',build:'page',plan:'plan',inspecting:true,nodes:[node],seen:Date.now()};
  const s=new DesignSession('http://localhost:5174','fixture',request);
  s.bridge={frames:new Map([['phone',frame]]),origin:'http://localhost:9999',select(){}} as any;await s.start();s.navigate('node');
  events=[{event:'selection',build:'page',site:12,instance:[{region:1,key:'home'}],source:{file:'app.contract',line:3},rows:[]}];
  expect((await s.poll()).selecting).toBe(true);expect(s.view().spacingId).toBe('');
  node.instance=[{region:1,key:'home'}];
  const confirmed=await s.poll();expect(confirmed.selecting).toBe(false);expect(confirmed.source).toBe('app.contract:3');expect(confirmed.spacingId).toBe('node');
});
test('picking the selected element again keeps its spacing measurement',async()=>{
  const request=(async(url:string,init:any)=>{
    const body=JSON.parse(init.body);
    if(url.endsWith('/events'))return Response.json({files:{},events:[],seq:1,epoch:'run'});
    return Response.json({ok:body.method==='hello'?{protocol:'forma/1.18',files:{}}:{builds:['page']}});
  }) as typeof fetch;
  const nodes=[{id:'card',identity:'[1,[]]',path:'root/0:div',parent:'',depth:0,label:'Card',tag:'div',site:1,instance:[]},{id:'title',identity:'[2,[]]',path:'root/0:div/0:span',parent:'card',depth:1,label:'Title',tag:'span',site:2,instance:[]}];
  const frame={frame:'phone',build:'page',plan:'plan',inspecting:true,nodes,seen:Date.now()};
  const s=new DesignSession('http://localhost:5174','fixture',request);
  s.bridge={frames:new Map([['phone',frame]]),origin:'http://localhost:9999',select(){}} as any;await s.start();
  const boxes=[{key:'padding-top-0',property:'padding-top',x:0,y:0,width:100,height:20,labelX:50,labelY:10,value:'20',label:true,linked:1}];
  s.receivePreview(frame,{kind:'pick',id:'card'});
  s.receivePreview(frame,{kind:'spacing',id:'card',plan:'plan',boxes});
  expect(s.preview.measurement.boxes).toHaveLength(1);
  s.receivePreview(frame,{kind:'pick',id:'card'});
  expect(s.preview.measurement).toMatchObject({id:'card',boxes});
  s.receivePreview(frame,{kind:'pick',id:'title'});
  expect(s.preview.measurement.boxes).toEqual([]);
});
test('undo before a rebuild retains the source location and restores on the original plan',async()=>{
  let events:any[]=[];const commands:any[]=[];
  const request=(async(url:string)=>url.endsWith('/events')?Response.json({files:{'app.contract':'before'},events:events.splice(0),seq:1,epoch:'run'}):Response.json({ok:{protocol:'forma/1.18',files:{'app.contract':'before'},builds:['page']}})) as typeof fetch;
  const node={id:'node',identity:'[2,[]]',path:'root/0:button',parent:'',depth:0,label:'Save',tag:'button',site:2,instance:[]};
  const frame={frame:'phone',page:'generation',build:'page',plan:'original-plan',inspecting:true,nodes:[node],seen:Date.now()};
  const s=new DesignSession('http://localhost:5174','fixture',request);
  s.bridge={frames:new Map([['phone',frame]]),origin:'http://localhost:9999',select:(...args:any[])=>commands.push(args)} as any;
  await s.start();s.picked={frame:'phone',node};
  s.restoring={frame:'phone',path:node.path,file:'app.contract',line:3,col:1,sha:'after',before:'before',plan:'original-plan',sent:'',since:Date.now()};
  s.armRestore({'app.contract':'before'});expect(s.restoring!.sha).toBe('before');expect(s.restoring!.allowSamePlan).toBe(true);
  await s.poll();expect(commands).toEqual([['phone','node']]);
  events=[{event:'selection',build:'page',site:2,instance:[],source:{file:'app.contract',line:3,col:1},rows:[]}];
  expect((await s.poll()).restoring).toBe(false);expect(s.view().source).toBe('app.contract:3');
});

test('canvas picks are pushed to the tree without waiting for the inspection poll; old pages cannot select',async()=>{
  const bridge=new ElementBridge('http://127.0.0.1:1');
  const node={id:'node',identity:'[2,[]]',path:'root/0:button',parent:'',depth:0,label:'Save',tag:'button',site:2,instance:[]};
  const post=(path:string,body:any)=>fetch(bridge.origin+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  try{
    await post('/__exact_design/tree',{frame:'phone',page:'current',build:'build',plan:'plan',inspecting:true,nodes:[node]});
    const session=new DesignSession('http://localhost:1','fixture');session.bridge=bridge;
    bridge.feedback.add(session.receivePreview);
    const stream=session.preview.subscribe(new Request('http://localhost/events')).body!.getReader();await stream.read();
    expect((await post('/__exact_design/feedback',{kind:'pick',frame:'phone',page:'old',plan:'plan',id:'node'})).status).toBe(409);
    expect(session.picked).toBe(null);
    expect((await post('/__exact_design/feedback',{kind:'pick',frame:'phone',page:'current',plan:'plan',id:'node'})).ok).toBe(true);
    expect(session.view().tree[0].selected).toBe(true);expect(session.view().selecting).toBe(true);
    expect(new TextDecoder().decode((await stream.read()).value)).toContain('"updateRevision":1');
    await stream.cancel();session.preview.close();
  }finally{bridge.server.stop(true);}
});

test('canvas frames relay gestures independently of inspection while Preview input stays local',()=>{
  const script=readFileSync(new URL('../tools/canvas-input-client.js',import.meta.url),'utf8');
  const handlers:Record<string,Function>={},packets:any[]=[],frameWindow={},parentWindow={postMessage:(packet:any)=>packets.push(packet)};let inspecting=true;
  runInNewContext(script,{URL,location:{href:'http://localhost/?__ed_canvas=1'},window:frameWindow,parent:parentWindow,document:{getElementById:()=>inspecting?{}:null},addEventListener:(name:string,fn:Function)=>{handlers[name]=fn;},dispatchEvent:()=>true,Event:class{}},{importModuleDynamically:(async()=>import('data:text/javascript,export const detail=()=>{};export const region=()=>false;export const hasRegion=()=>false;')) as any});
  const event=(extra:any={})=>({code:'Space',target:{closest:()=>null},preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;},...extra});
  let wheel=event({clientX:12,clientY:34,deltaX:5,deltaY:20,deltaMode:0,ctrlKey:true});handlers.wheel(wheel);
  expect(wheel.prevented).toBe(true);expect(packets.at(-1)).toMatchObject({kind:'exact-design:canvas',op:'wheel',x:12,y:34,dx:5,dy:20,mode:0,ctrl:true});
  handlers.keydown(event());const blur=event({target:frameWindow});handlers.blur(blur);expect(blur.stopped).toBe(true);handlers.keydown(event());handlers.keyup(event());
  expect(packets.filter(p=>p.op==='space').map(p=>p.down)).toEqual([true,true,false]);
  handlers.keydown(event({code:'KeyH'}));handlers.keydown(event({code:'KeyV'}));
  expect(packets.slice(-2).map(p=>p.tool)).toEqual(['Pan','Select']);
  // Shift+P toggles plan view in the studio, matched by physical key.
  handlers.keydown(event({code:'KeyP',key:'P',shiftKey:true}));expect(packets.at(-1)).toMatchObject({kind:'exact-design:canvas',op:'plan'});
  // Shift+B and Shift+T are plan view's options, so they stay the app's keys until the plan shows.
  const quiet=packets.length;handlers.keydown(event({code:'KeyB',key:'B',shiftKey:true}));expect(packets.length).toBe(quiet);
  inspecting=false;handlers.message({source:parentWindow,data:{kind:'exact-design:preview-detail',plan:true,zoom:1}});inspecting=true;
  handlers.keydown(event({code:'KeyB',key:'B',shiftKey:true}));handlers.keydown(event({code:'KeyT',key:'T',shiftKey:true}));
  expect(packets.slice(-2).map(p=>p.op)).toEqual(['plan-boxes','plan-text']);
  const before=packets.length,typing=event({target:{closest:()=>({})}});handlers.keydown(typing);expect(typing.prevented).toBeUndefined();
  expect(packets.length).toBe(before);
  // Native inspection may stop or not be ready yet. Canvas navigation still owns input.
  inspecting=false;wheel=event({deltaY:20});handlers.wheel(wheel);
  expect(wheel.prevented).toBe(true);expect(packets.at(-1).op).toBe('wheel');
  handlers.keyup(event());expect(packets.at(-1)).toMatchObject({op:'space',down:false});
  // A normal Preview page keeps wheel, context menu and keyboard input local.
  const preview:Record<string,Function>={};const count=packets.length;
  runInNewContext(script,{URL,location:{href:'http://localhost/?__ed_canvas=0'},window:frameWindow,parent:{postMessage:(p:any)=>packets.push(p)},document:{getElementById:()=>({})},addEventListener:(name:string,fn:Function)=>{preview[name]=fn;}});
  wheel=event({deltaY:20});preview.wheel(wheel);preview.keydown(event());preview.keyup(event());preview.contextmenu(event());
  expect(wheel.prevented).toBeUndefined();expect(packets.length).toBe(count);
});

test('a held zoom keeps preview textures within one and a half times the zoom',()=>{
  // Inside a hold the textures stay as drawn while the zoom falls; Chrome follows a zoom-in past the ratio by itself.
  expect(heldRaster(NaN,0.5)).toBe(0.5);expect(heldRaster(1,0.8)).toBe(1);expect(heldRaster(1,1.4)).toBe(1);
  expect(heldRaster(1,1.6)).toBe(1.6);expect(heldRaster(2,NaN)).toBe(2);
  // Textures one and a half times too large restart the hold, before a long zoom-out exhausts tile memory.
  expect(oversized(1,0.7)).toBe(false);expect(oversized(1.3,0.8)).toBe(true);expect(oversized(NaN,0.5)).toBe(false);
  // The app's own animations restart once the camera rests well below the largest zoom since the last restart.
  expect(settleZoom(NaN,0.5,false)).toEqual({peak:0.5,settle:false});
  expect(settleZoom(0.5,2,true)).toEqual({peak:2,settle:false});
  expect(settleZoom(2,1,true)).toEqual({peak:2,settle:false});
  expect(settleZoom(2,1,false)).toEqual({peak:1,settle:true});
  expect(settleZoom(1,0.9,false)).toEqual({peak:1,settle:false});
  expect(settleZoom(1,0.8,false)).toEqual({peak:0.8,settle:true});
  expect(settleZoom(1,NaN,false)).toEqual({peak:1,settle:false});
});
test('the detail level changes only at rest, with a gap between its bounds; the zoom reaches who draws with it',()=>{
  // Full detail holds down to 15% and returns above 18%.
  expect(detailTier(false,0.16,false)).toBe(false);expect(detailTier(false,0.149,false)).toBe(true);
  expect(detailTier(true,0.17,false)).toBe(true);expect(detailTier(true,0.18,false)).toBe(false);
  // A gesture crossing either bound keeps the level it began with, and an unknown zoom changes nothing.
  expect(detailTier(false,0.05,true)).toBe(false);expect(detailTier(true,1,true)).toBe(true);
  expect(detailTier(true,NaN,false)).toBe(true);expect(detailTier(false,0,false)).toBe(false);
  // Plan view follows every zoom step. Otherwise only previews with a region do, and the rest hear the resting zoom.
  expect(zoomAudience(true,true)).toBe('all');expect(zoomAudience(true,false)).toBe('all');
  expect(zoomAudience(false,true)).toBe('regions');expect(zoomAudience(false,false)).toBe('all');
});

test('previews read their layer tree only after the page changes and send it only when it changes',async()=>{
  let inspecting=false,reads=0,mutated!:Function,held:number|null=null,forget=false;const posts:any[]=[],picks:any[]=[];
  const element:any={nodeType:1,isConnected:true,dataset:{site:'2'},tagName:'BUTTON',textContent:'Save',parentElement:null,
    closest:(selector:string)=>selector==='[data-site]'?element:null,checkVisibility:()=>true,getBoundingClientRect:()=>{reads++;return {left:0,top:0,width:100,height:40};},getAttribute:()=>null};
  const context:any={URL,crypto:previewCrypto,window:{},location:{href:'http://localhost/?__ed_frame=phone',pathname:'/',search:'',hash:''},exact:{plan:'plan-1'},
    requestAnimationFrame:()=>1,cancelAnimationFrame(){},addEventListener(){},setInterval(){},
    // A helper that holds the last tree it was sent, and can forget it as a restart does.
    fetch:async(url:string,init:any)=>{
      const body=JSON.parse(init.body);(url==='/__exact_design/tree'?posts:picks).push(body);
      if(url==='/__exact_design/tree'){if(forget){held=null;forget=false;}if(body.nodes)held=body.tree;}
      return {ok:true,json:async()=>({commands:[],tree:body.tree===held?held:null})};
    },
    EventSource:class{constructor(){context.events=this;}},PointerEvent:class{},getComputedStyle:()=>({display:'block'}),
    MutationObserver:class{constructor(fn:Function){mutated=fn;}observe(){}},
    document:{head:{append(){}},body:{append(){}},documentElement:{},getElementById:()=>inspecting?{contains:()=>true}:null,elementsFromPoint:()=>[element],querySelectorAll:()=>[element],
      createElement:()=>({dataset:{},style:{},isConnected:false,setAttribute(){},remove(){}})}};
  const script=readFileSync(new URL('../tools/element-bridge-client.js',import.meta.url),'utf8');
  // Stub Exact's native inspector module; the production tick and scan run as they are.
  runInNewContext(script.replaceAll("import('/__dev/inspect.js')",'Promise.resolve({})')+'\nglobalThis.testClient={tick};',context);
  await new Promise(resolve=>setImmediate(resolve));
  const ticks=async(n:number)=>{for(let i=0;i<n;i++)await context.testClient.tick();};
  const sentTree=()=>posts.findLast((post:any)=>post.nodes);
  // The first report reads and sends the tree: the helper matches selections to this frame before inspection reaches it.
  expect(posts.length).toBe(1);expect(posts[0]).toMatchObject({frame:'phone',inspecting:false,after:0,tree:1});expect(posts[0].nodes.map((n:any)=>n.id)).toEqual(['root/0:button']);
  // Until commands are pushed, each tick polls for them, without reading an element or resending the tree the helper holds.
  let read=reads;await ticks(3);expect(posts.length).toBe(4);expect(reads).toBe(read);expect(posts.slice(1).some((post:any)=>post.nodes)).toBe(false);
  // Outside inspection a changed page is read at most every tenth report.
  element.textContent='Send';mutated([{target:{nodeType:3,parentElement:element}}]);await ticks(6);expect(reads).toBe(read);expect(sentTree().nodes[0].label).toBe('Save');
  await ticks(1);expect(reads).toBeGreaterThan(read);expect(posts.at(-1)).toMatchObject({tree:2});expect(posts.at(-1).nodes[0].label).toBe('Send');
  // A click as inspection begins finds the tree, and the next reports read again: the inspector's instance
  // table arrives after a pick without changing the page.
  inspecting=true;context.window.__exactDesignPick(10,10);await new Promise(resolve=>setImmediate(resolve));
  expect(picks).toMatchObject([{kind:'pick',id:'root/0:button',frame:'phone'}]);
  read=reads;for(let i=0;i<4;i++){await ticks(1);expect(reads).toBeGreaterThan(read);read=reads;}
  // A tree read again unchanged keeps its revision, so it is not sent again.
  expect(posts.at(-1)).toMatchObject({inspecting:true,tree:2});expect(posts.at(-1).nodes).toBeUndefined();
  // After that a still page is not read, and the plan drawing is not the app's layers.
  await ticks(1);expect(reads).toBe(read);
  mutated([{target:{nodeType:1,closest:()=>({})}}]);await ticks(1);expect(reads).toBe(read);
  // While inspected, a page change is read and sent on the next tick.
  element.textContent='Done';mutated([{target:{nodeType:3,parentElement:element}}]);await ticks(1);
  expect(reads).toBeGreaterThan(read);expect(posts.at(-1)).toMatchObject({tree:3});expect(posts.at(-1).nodes[0].label).toBe('Done');
  // Every fifth report reads a still page anyway, for changes that leave no mutation.
  read=reads;await ticks(4);expect(reads).toBe(read);
  await ticks(1);expect(reads).toBeGreaterThan(read);
  // Ending inspection is reported; the helper still holds the tree.
  inspecting=false;await ticks(1);expect(posts.at(-1)).toMatchObject({inspecting:false,tree:3});expect(posts.at(-1).nodes).toBeUndefined();
  // Once commands are pushed, an unchanged page sends nothing until a heartbeat every third tick.
  context.events.onopen();const count=posts.length;
  await ticks(2);expect(posts.length).toBe(count);
  await ticks(1);expect(posts.length).toBe(count+1);expect(posts.at(-1).nodes).toBeUndefined();
  // A changed report goes out on the next tick.
  context.location.pathname='/settings';await ticks(1);expect(posts.length).toBe(count+2);expect(posts.at(-1).routeUrl).toBe('/settings');
  // A helper that lost the tree, as after a restart, asks for it and gets it at once.
  forget=true;await ticks(3);expect(posts.length).toBe(count+4);
  expect(posts.at(-2).nodes).toBeUndefined();expect(posts.at(-1)).toMatchObject({tree:3});expect(posts.at(-1).nodes[0].label).toBe('Done');
  await ticks(2);expect(posts.length).toBe(count+4);
  // Exact3's gate can open between reports, with the plan unchanged. Hold
  // the acknowledgement to prove the first pick waits for the new tree.
  context.exact.designHost=true;inspecting=true;element.dataset.site='9';
  const fetch=context.fetch,ack=Promise.withResolvers<void>();
  context.fetch=async(url:string,init:any)=>{
    const response=await fetch(url,init);
    if(url==='/__exact_design/tree')await ack.promise;
    return response;
  };
  const pick=context.window.__exactDesignPick(10,10);
  await new Promise(resolve=>setImmediate(resolve));
  expect(posts.at(-1)).toMatchObject({inspecting:true,nodes:[{site:9}]});
  expect(picks).toHaveLength(1);
  ack.resolve();await pick;
  expect(picks).toHaveLength(2);
});

test('feedback for the app plan waits for a report that carries it',async()=>{
  let helper:string|null=null,down=false;const log:string[]=[];
  const element:any={nodeType:1,isConnected:true,dataset:{site:'2'},tagName:'BUTTON',textContent:'Save',parentElement:null,
    closest:(selector:string)=>selector==='[data-site]'?element:null,checkVisibility:()=>true,getBoundingClientRect:()=>({left:0,top:0,width:100,height:40}),getAttribute:()=>null};
  // The app has not started when the preview script first reports, so that report has no plan.
  const context:any={URL,crypto:previewCrypto,window:{},location:{href:'http://localhost/?__ed_frame=phone',pathname:'/',search:'',hash:''},exact:{},
    requestAnimationFrame:()=>1,cancelAnimationFrame(){},addEventListener(){},setInterval(){},
    // A helper that refuses feedback for a plan other than the frame's last report, as the bridge does.
    fetch:async(url:string,init:any)=>{
      const body=JSON.parse(init.body);
      if(url==='/__exact_design/tree'){
        if(down)return {ok:false,json:async()=>({})};
        helper=body.plan;log.push('tree:'+body.plan);return {ok:true,json:async()=>({commands:[],tree:body.tree})};
      }
      const ok=body.plan===helper;log.push(`${body.kind}:${body.plan}:${ok?200:409}`);return {ok,json:async()=>({})};
    },
    EventSource:class{},PointerEvent:class{},getComputedStyle:()=>({display:'block'}),
    document:{head:{append(){}},body:{append(){}},documentElement:{},getElementById:()=>({contains:()=>true}),elementsFromPoint:()=>[element],querySelectorAll:()=>[element],
      createElement:()=>({dataset:{},style:{},isConnected:false,setAttribute(){},remove(){}})}};
  const script=readFileSync(new URL('../tools/element-bridge-client.js',import.meta.url),'utf8');
  runInNewContext(script.replaceAll("import('/__dev/inspect.js')",'Promise.resolve({})'),context);
  const settle=()=>new Promise(resolve=>setImmediate(resolve));
  await settle();expect(log).toEqual(['tree:']);
  // Once the app starts, feedback stamped with its plan sends the report first and is accepted.
  context.exact.plan='plan-1';context.window.__exactDesignPick(10,10);await settle();
  expect(log).toEqual(['tree:','tree:plan-1','pick:plan-1:200']);
  // Feedback for the reported plan goes out without another report.
  context.window.__exactDesignPick(10,10);await settle();
  expect(log.slice(3)).toEqual(['pick:plan-1:200']);
  // While no report gets through, feedback the helper would refuse is not sent.
  down=true;context.exact.plan='plan-2';context.window.__exactDesignPick(10,10);await settle();
  expect(log.length).toBe(4);
  down=false;context.window.__exactDesignPick(10,10);await settle();
  expect(log.slice(4)).toEqual(['tree:plan-2','pick:plan-2:200']);
});

test('the helper keeps a held tree for reports that leave it out, and asks for one it lacks',async()=>{
  const bridge=new ElementBridge('http://127.0.0.1:1');
  const node={id:'node',identity:'[2,[]]',path:'root/0:button',parent:'',depth:0,label:'Save',tag:'button',site:2,instance:[]};
  const post=async(extra:Record<string,unknown>)=>(await fetch(bridge.origin+'/__exact_design/tree',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({frame:'phone',page:'page',build:'build',plan:'plan',inspecting:true,after:0,...extra})})).json();
  try{
    // Nothing is held yet, so a report without the tree registers nothing.
    expect(await post({tree:1})).toEqual({commands:[],tree:null});expect(bridge.frames.has('phone')).toBe(false);
    expect((await post({tree:1,nodes:[node]})).tree).toBe(1);
    const seen=bridge.frames.get('phone')!.seen;await Bun.sleep(5);
    // A heartbeat keeps the nodes and refreshes liveness.
    expect((await post({tree:1,inspecting:false})).tree).toBe(1);
    expect(bridge.frames.get('phone')).toMatchObject({inspecting:false,nodes:[node],tree:1});expect(bridge.frames.get('phone')!.seen).toBeGreaterThan(seen);
    // Another revision, or the same revision from a reloaded page, needs the tree.
    expect((await post({tree:2})).tree).toBeNull();
    expect((await post({tree:1,page:'reloaded'})).tree).toBeNull();
    expect(bridge.frames.get('phone')).toMatchObject({page:'page',tree:1});
    // A revision must be an integer.
    const response=await fetch(bridge.origin+'/__exact_design/tree',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({frame:'phone',page:'page',build:'build',plan:'plan',inspecting:true,after:0,tree:'1',nodes:[node]})});
    expect(response.status).toBe(400);
  }finally{bridge.server.stop(true);}
});

test('a settled zoom-out restarts running preview animations',()=>{
  const script=readFileSync(new URL('../tools/canvas-input-client.js',import.meta.url),'utf8');
  const handlers:Record<string,Function>={},parentWindow={},log:string[]=[],timers:Function[]=[];
  const animation=(name:string,playState:string)=>({playState,pause(){this.playState='paused';log.push(name+' pause');},play(){this.playState='running';log.push(name+' play');}});
  const animations=[animation('drift','running'),animation('rise','finished')];
  const start=(href:string,into:Record<string,Function>)=>runInNewContext(script,{URL,location:{href},window:{},parent:parentWindow,document:{getElementById:()=>null,getAnimations:()=>animations},addEventListener:(name:string,fn:Function)=>{into[name]=fn;},setTimeout:(fn:Function)=>{timers.push(fn);}});
  start('http://localhost/?__ed_canvas=1',handlers);
  const settle={kind:'exact-design:preview-settle'};
  // Only the studio may ask, and only running animations hold.
  handlers.message({source:{},data:settle});expect(log).toEqual([]);
  handlers.message({source:parentWindow,data:settle});expect(log).toEqual(['drift pause']);
  // A request during the hold changes nothing, and the hold ends by itself.
  handlers.message({source:parentWindow,data:settle});expect(log).toEqual(['drift pause']);expect(timers.length).toBe(1);
  timers[0]();expect(log).toEqual(['drift pause','drift play']);
  handlers.message({source:parentWindow,data:settle});expect(log.slice(2)).toEqual(['drift pause']);
  // An animation the app ended during the hold stays as the app left it.
  animations[0].playState='finished';timers[1]();expect(log.length).toBe(3);
  // Full-screen Preview keeps its animations untouched.
  const preview:Record<string,Function>={};start('http://localhost/?__ed_canvas=0',preview);
  animations[0].playState='running';preview.message({source:parentWindow,data:settle});expect(log.length).toBe(3);
});

test('low detail parks looping preview animations and resumes them where they were',()=>{
  const script=readFileSync(new URL('../tools/canvas-input-client.js',import.meta.url),'utf8');
  const handlers:Record<string,Function>={},parentWindow={},log:string[]=[],timers:Function[]=[];
  const animation=(name:string,playState:string,endTime:number)=>({playState,effect:{getComputedTiming:()=>({endTime})},pause(){this.playState='paused';log.push(name+' pause');},play(){this.playState='running';log.push(name+' play');}});
  const drift=animation('drift','running',Infinity),rise=animation('rise','running',700),stopped=animation('stopped','paused',Infinity);
  const animations=[drift,rise,stopped];
  const start=(href:string,into:Record<string,Function>)=>runInNewContext(script,{URL,location:{href},window:{},parent:parentWindow,document:{getElementById:()=>null,head:{append(){}},createElement:()=>({remove(){}}),getAnimations:()=>animations},addEventListener:(name:string,fn:Function)=>{into[name]=fn;},setTimeout:(fn:Function)=>{timers.push(fn);},dispatchEvent(){}});
  start('http://localhost/?__ed_canvas=1',handlers);
  const full={kind:'exact-design:preview-detail',zoom:0.2,paused:false},low={...full,zoom:0.1,paused:true},settle={kind:'exact-design:preview-settle'};
  // Only looping animations wait. An entry animation finishes, or its element would stay at its first frame.
  handlers.message({source:parentWindow,data:low});expect(log).toEqual(['drift pause']);
  handlers.message({source:parentWindow,data:low});expect(log).toEqual(['drift pause']);
  // One that starts during the hold waits too.
  const pulse=animation('pulse','running',Infinity);animations.push(pulse);
  handlers.animationstart({});expect(log).toEqual(['drift pause','pulse pause']);
  // Above the threshold they continue; an animation the app had paused itself stays paused.
  handlers.message({source:parentWindow,data:full});expect(log.slice(2)).toEqual(['drift play','pulse play']);
  expect(stopped.playState).toBe('paused');
  handlers.animationstart({});expect(log.length).toBe(4);
  // An animation the app ended during the hold is not started again.
  handlers.message({source:parentWindow,data:low});drift.playState='idle';
  handlers.message({source:parentWindow,data:full});expect(log.slice(4)).toEqual(['drift pause','pulse pause','pulse play']);
  // Low detail that begins during a settle restart keeps its looping animations paused when the restart ends.
  log.length=0;drift.playState='running';
  handlers.message({source:parentWindow,data:settle});expect(log).toEqual(['drift pause','rise pause','pulse pause']);
  handlers.message({source:parentWindow,data:low});timers.at(-1)!();
  expect(log.slice(3)).toEqual(['rise play']);expect(drift.playState).toBe('paused');
  handlers.message({source:parentWindow,data:full});expect(log.slice(4)).toEqual(['drift play','pulse play']);
  // Full-screen Preview ignores the request.
  const preview:Record<string,Function>={};start('http://localhost/?__ed_canvas=0',preview);log.length=0;
  preview.message({source:parentWindow,data:low});expect(log).toEqual([]);
});

test('canvas plan loading applies the latest detail and stays lazy for off-only frames',async()=>{
  const script=readFileSync(new URL('../tools/canvas-input-client.js',import.meta.url),'utf8');
  const handlers:Record<string,Function>={},parentWindow={},calls:any[]=[],module={detail:(packet:any)=>calls.push(packet)};
  let resolveImport!:()=>void,imports=0;
  const pending=new Promise<void>(resolve=>{resolveImport=resolve;});
  runInNewContext(script,{URL,location:{href:'http://localhost/?__ed_canvas=1'},window:{},parent:parentWindow,document:{getElementById:()=>null},addEventListener:(name:string,fn:Function)=>{handlers[name]=fn;}},{importModuleDynamically:(async()=>{imports++;await pending;return module;}) as any});
  const off={kind:'exact-design:preview-detail',plan:false,zoom:0.5},on={...off,plan:true,zoom:1};
  handlers.message({source:parentWindow,data:off});
  await new Promise(resolve=>setImmediate(resolve));expect(imports).toBe(0);expect(calls).toEqual([]);
  handlers.message({source:parentWindow,data:on});handlers.message({source:parentWindow,data:off});
  expect(imports).toBe(1);expect(calls).toEqual([]);
  resolveImport();await new Promise(resolve=>setImmediate(resolve));
  expect(calls.at(-1)).toBe(off);
});

test('revealing a selected layer scrolls only ancestors inside its preview document',()=>{
  const script=readFileSync(new URL('../tools/element-bridge-client.js',import.meta.url),'utf8'),calls:any[]=[];
  const root:any={parentElement:null,clientLeft:0,clientTop:0,clientWidth:500,clientHeight:500,offsetWidth:500,offsetHeight:500,scrollWidth:500,scrollHeight:500,scrollLeft:0,scrollTop:0,css:{},getBoundingClientRect:()=>({left:0,top:0,width:500,height:500}),scrollTo(v:any){calls.push(['root',v]);Object.assign(this,{scrollLeft:v.left,scrollTop:v.top});}};
  const scroll:any={...root,parentElement:root,clientWidth:100,clientHeight:100,offsetWidth:100,offsetHeight:100,scrollWidth:400,scrollHeight:700,css:{overflowX:'auto',overflowY:'auto'},getBoundingClientRect:()=>({left:0,top:10,width:100,height:100}),scrollTo(v:any){calls.push(['inner',v]);Object.assign(this,{scrollLeft:v.left,scrollTop:v.top});}};
  const el={parentElement:scroll,getBoundingClientRect:()=>({left:200-scroll.scrollLeft,right:220-scroll.scrollLeft,top:350-scroll.scrollTop,bottom:370-scroll.scrollTop}),scrollIntoView(){throw new Error('Must not scroll embedding ancestors');}};
  const reveal=runInNewContext(script.slice(script.indexOf('function revealWithinFrame('),script.indexOf('async function select('))+';revealWithinFrame;',{document:{scrollingElement:root},getComputedStyle:(node:any)=>node.css,innerWidth:500,innerHeight:500});
  reveal(el);expect(calls).toEqual([['inner',{left:120,top:260,behavior:'instant'}]]);
  calls.length=0;reveal(el);expect(calls).toEqual([]);
  root.scrollHeight=1200;
  reveal({parentElement:root,getBoundingClientRect:()=>({left:20,right:40,top:800-root.scrollTop,bottom:820-root.scrollTop})});
  expect(calls).toEqual([['root',{left:0,top:320,behavior:'instant'}]]);
});

test('offscreen selections use the smallest camera pan and large selections align to their top',()=>{
  const view={left:200,top:50,width:1000,height:900};
  expect(selectionPan(view,{left:300,top:100,width:100,height:40})).toEqual({x:0,y:0});
  expect(selectionPan(view,{left:300,top:900,width:100,height:18.1})).toEqual({x:0,y:0});
  expect(selectionPan(view,{left:300,top:1000,width:100,height:50})).toEqual({x:0,y:132});
  expect(selectionPan(view,{left:100,top:100,width:40,height:40})).toEqual({x:-132,y:0});
  expect(selectionPan(view,{left:300,top:-100,width:100,height:1500})).toEqual({x:0,y:-182});
});


test('hover links matching instances on the same route and clears on leave or reload',async()=>{
  const bridge=new ElementBridge('http://127.0.0.1:1');
  const node=(id:string,instance:unknown[]=[])=>({id,identity:JSON.stringify([2,instance]),path:id,parent:'',depth:0,label:'Card',tag:'button',site:2,instance});
  const post=async(frame:string,url:string,nodes:any[],page='page',plan='plan',routeUrl=url)=>{
    const response=await fetch(bridge.origin+'/__exact_design/tree',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({frame,page,plan,build:'build',inspecting:true,nodes,after:0,url,routeUrl,width:400,viewportHeight:800,contentHeight:1000,fullHeight:true})});
    expect(response.ok).toBe(true);
  };
  const hovered=(frame:string)=>bridge.commands.get(frame)?.find(c=>c.op==='hover')?.id??'';
  try{
    await post('phone','/notes?filter=all&__ed_frame=phone',[node('phone-first',['one']),node('phone-second',['two'])]);
    await post('tablet','/notes?__ed_frame=tablet&filter=all',[node('tablet-first',['one']),node('tablet-second',['two'])]);
    await post('other','/notes?filter=favorites',[node('other',['two'])]);
    await post('branch','/notes?filter=all',[node('missing',['one'])]);
    await post('old-build','/notes?filter=all',[node('old',['two'])],'page','old-plan');
    bridge.linkedHover('phone','phone-second');
    expect(['phone','tablet','other','branch','old-build'].map(hovered)).toEqual(['phone-second','tablet-second','','','']);
    // A leave from the previous screen must not erase a newer screen's hover.
    bridge.linkedHover('tablet','tablet-first');bridge.linkedHover('phone','');
    expect(hovered('phone')).toBe('phone-first');expect(hovered('tablet')).toBe('tablet-first');
    bridge.linkedHover('tablet','');expect(hovered('phone')).toBe('');expect(hovered('tablet')).toBe('');
    bridge.linkedHover('phone','phone-second','tree');
    await post('late','/notes?filter=all',[node('late-second',['two'])]);expect(hovered('late')).toBe('late-second');
    // Source page replacement invalidates all copies, even with the same plan.
    await post('phone','/notes?filter=all',[node('phone-second',['two'])],'reloaded');
    expect(hovered('tablet')).toBe('');expect(hovered('late')).toBe('');
    let hoverTime=0;
    const feedback=async(page:string,id:string,time=++hoverTime)=>fetch(bridge.origin+'/__exact_design/feedback',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({kind:'hover',frame:'phone',page,plan:'plan',id,time})});
    expect((await feedback('page','phone-second')).status).toBe(409);
    expect((await feedback('reloaded','missing')).status).toBe(400);
    expect((await feedback('reloaded','phone-second')).ok).toBe(true);expect(hovered('tablet')).toBe('tablet-second');
    expect((await feedback('reloaded','')).ok).toBe(true);expect(hovered('tablet')).toBe('');
    expect((await feedback('reloaded','phone-second',1)).ok).toBe(true);expect(hovered('tablet')).toBe('');
    // In-app navigation changes hover grouping, not the URL used for size updates.
    await post('tablet','/notes?filter=all',[node('tablet-second',['two'])],'page','plan','/different');
    bridge.linkedHover('phone','phone-second');expect(hovered('tablet')).toBe('');
    expect(bridge.frames.get('tablet')?.url).toBe('/notes?filter=all');
  }finally{bridge.server.stop(true);}
});

test('selection outlines stay on viewports of the selected screen',async()=>{
  const bridge=new ElementBridge('http://127.0.0.1:1');
  const post=(frame:string,routeUrl:string)=>fetch(bridge.origin+'/__exact_design/tree',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({frame,page:'page',plan:'plan',build:frame,inspecting:true,nodes:[],after:0,url:routeUrl,routeUrl,width:400,viewportHeight:800,contentHeight:800,fullHeight:false})});
  const hidden=(frame:string)=>bridge.commands.get(frame)?.find(c=>c.op==='outlines')?.id==='hide';
  try{
    await post('phone','/?__ed_frame=phone');await post('tablet','/?__ed_frame=tablet');await post('welcome','/welcome');
    expect(['phone','tablet','welcome'].map(hidden)).toEqual([false,false,false]);
    bridge.linkedOutline('phone');expect(['phone','tablet','welcome'].map(hidden)).toEqual([false,false,true]);
    // A screen that opens later, and one that navigates, follow the same selection.
    await post('late','/plan');await post('tablet','/diary');
    expect(['phone','tablet','welcome','late'].map(hidden)).toEqual([false,true,true,true]);
    bridge.linkedOutline('welcome');expect(['phone','tablet','welcome','late'].map(hidden)).toEqual([true,true,false,true]);
    // Escape clears the selection, so no screen keeps an outline.
    bridge.deselect('welcome');expect(['phone','tablet','welcome','late'].map(hidden)).toEqual([true,true,true,true]);
  }finally{bridge.server.stop(true);}
});

test('each viewport scopes its stored build and inspector identity before Exact boots',()=>{
  const html=`<script>const ch={nonce:null,registered:null},cp=false,bk=cp?'exact.dev.build:'+window.name:'exact.dev.build',bid=read(bk);const channel=new BroadcastChannel('exact.dev.build');sessionStorage.getItem('exact.dev.inspect');sessionStorage.getItem('exact.dev.inspect.left');m.install({fetch,report:rep,status});</script><script>app()</script>`;
  const phone=scopePreviewIdentity(html,'phone'),tablet=scopePreviewIdentity(html,'tablet');
  expect(phone).toContain(`bk=(cp?'exact.dev.build:'+window.name:'exact.dev.build')+":studio:phone",bid=`);
  expect(phone).toContain('sessionStorage.getItem("exact.dev.inspect:studio:phone")');
  expect(phone).toContain('sessionStorage.getItem("exact.dev.inspect:studio:phone.left")');
  expect(phone).toContain('m.install({key:"exact.dev.inspect:studio:phone",fetch,report:rep,');
  expect(phone).toContain("new BroadcastChannel('exact.dev.build')");
  expect(tablet).toContain(':studio:tablet');expect(tablet).not.toContain(':studio:phone');
  expect(scopePreviewIdentity(html,'')).toBe(html);
  expect(scopePreviewIdentity('<script>app()</script>','phone')).toBe('<script>app()</script>');
});

test('a full frame table evicts frames left by closed pages, but never live ones',async()=>{
  const bridge=new ElementBridge('http://127.0.0.1:1');
  const post=(frame:string)=>fetch(bridge.origin+'/__exact_design/tree',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({frame,page:'page',plan:'plan',build:'build',inspecting:false,nodes:[],after:0,url:'/',routeUrl:'/',width:400,viewportHeight:800,contentHeight:800,fullHeight:false})});
  const fill=(seen:number)=>{bridge.frames.clear();for(let i=0;i<200;i++){const frame=`old~view-${i}`;bridge.frames.set(frame,{frame,page:'page',build:'build',plan:'plan',inspecting:false,nodes:[],seen:Date.now()-seen});bridge.commands.set(frame,[]);}};
  try{
    fill(10000);
    expect((await post('new~view-1')).status).toBe(200);
    expect(bridge.frames.size).toBe(200);expect(bridge.frames.has('new~view-1')).toBe(true);expect(bridge.commands.size).toBe(199);
    fill(1000);
    expect((await post('new~view-2')).status).toBe(429);
  }finally{bridge.server.stop(true);}
});

test('draft previews watch for a rebuilt plan only while they have patches',async()=>{
  const saved={document:globalThis.document,MutationObserver:globalThis.MutationObserver,setInterval:globalThis.setInterval,clearInterval:globalThis.clearInterval,addEventListener:globalThis.addEventListener,CSS:(globalThis as any).CSS,exact:(globalThis as any).exact};
  const timers=new Map<number,Function>();let serial=0;
  const sheet:any={dataset:{},textContent:''};
  Object.assign(globalThis,{
    document:{head:{append(){}},body:{},getElementById:()=>null,querySelectorAll:()=>[],createElement:(tag:string)=>tag==='style'?sheet:{style:{value:'',setProperty(_:string,v:string){this.value=v;},getPropertyValue(){return this.value;}}}},
    MutationObserver:class{observe(){}disconnect(){}},
    setInterval:(fn:Function)=>{timers.set(++serial,fn);return serial;},clearInterval:(id:number)=>{timers.delete(id);},
    addEventListener(){},CSS:{supports:()=>true},exact:{plan:'plan-1'},
  });
  try{
    const {designPreview}=await import('../tools/design-preview-client.js');
    const preview=designPreview();
    // Without drafts nothing polls.
    expect(timers.size).toBe(0);
    // A draft for the next plan waits for it, then renders once it arrives.
    await preview.apply([{property:'color',value:'#fff',plan:'plan-2',site:3}]);
    expect(timers.size).toBe(1);expect(sheet.textContent).toBe('');
    (globalThis as any).exact.plan='plan-2';[...timers.values()][0]();await new Promise(resolve=>setImmediate(resolve));
    expect(sheet.textContent).toBe('#exact-root [data-site="3"]{color:#fff!important}');
    // Discarding the drafts stops the check.
    await preview.apply([]);expect(timers.size).toBe(0);expect(sheet.textContent).toBe('');
  }finally{Object.assign(globalThis,saved);}
});
