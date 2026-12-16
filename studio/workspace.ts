import { projectUrl, screenRoute, screenSource, validIdentity, type Project } from './project';
import { hasRouteParameters } from './discovery';
import { snapMove, FRAME_GAP } from './snapping';
import { Editor, initial, validate, exportContract, resolveLayer, type Layer } from './model';
export type Screen = { id: string; name: string; source: string; route: string; layers: Layer[]; hidden?: boolean };
export type View = { id: string; screenId: string; name: string; x: number; y: number; width: number; height: number; heightMode?: 'content'|'fixed'; listRows?: number; hidden?: boolean };
/** A device's size in this workspace. A viewport belongs to the device its `name` names; resizing it by hand makes it
 *  `Custom`. Devices without an entry use the built-in preset size. */
export type DeviceSize = { name: string; width: number; height: number };
/** `filter` shows only the viewports of one device kind. It is a view of the workspace, like the camera: saved, but never an undo step.
 *  `devices` holds this workspace's own device sizes, such as a 440-point Phone. */
export type Workspace = { version: 2; name: string; arranged?: boolean; arrangedCollage?: boolean; filter?: DeviceKind; devices?: DeviceSize[]; project: Project; screens: Screen[]; views: View[] };
import { presets, deviceSets, deviceKinds, kindOfWidth, type DeviceKind } from './devices';
export { presets } from './devices';
export type NewScreen = { name: string; route: string };
export const createWorkspace = (): Workspace => ({ version: 2, name: 'Untitled', project: {name: '', url: '', identity: ''}, screens: [{ id: 'screen-1', name: 'Home', source: '', route: '', layers: initial().layers.map(n => n.kind === 'button' ? n : {...n, widthMode: 'fill', right: 720 - n.x - n.width, fontSize: n.id === 'title' ? 28 : n.id === 'card-title' ? 18 : n.fontSize, height: n.id === 'card-title' ? 44 : n.id === 'card-copy' ? 48 : n.height}) }], views: [{ id: 'view-1', screenId: 'screen-1', name: 'Custom', x: 0, y: 0, width: 720, height: 520 }] });
export function loadWorkspace(value: unknown): Workspace {
  if ((value as {version?: number})?.version === 1) {
    const old = validate(value), next = createWorkspace();
    next.name = old.name; next.screens[0].layers = old.layers; return next;
  }
  const d = structuredClone(value) as Workspace;
  if (!d || d.version !== 2 || typeof d.name !== 'string' || !Array.isArray(d.screens) || !Array.isArray(d.views) || !d.views.length || !d.screens.length || d.views.length > 200 || d.screens.length > 100) throw new Error('Invalid workspace');
  if(d.arrangedCollage!==undefined&&typeof d.arrangedCollage!=='boolean')throw new Error('Invalid collage layout');
  if(d.arranged!==undefined&&typeof d.arranged!=='boolean')throw new Error('Invalid workspace layout');
  if(d.filter!==undefined&&!deviceKinds.includes(d.filter))throw new Error('Invalid size filter');
  if(d.devices!==undefined){
    if(!Array.isArray(d.devices)||d.devices.length>40)throw new Error('Invalid devices');
    const names=new Set<string>();
    for(const device of d.devices)if(!validDevice(device)||names.has(device.name)||!names.add(device.name))throw new Error('Invalid device');
  }
  d.project ??= {name:'',url:''};
  if(typeof d.project.name !== 'string' || typeof d.project.url !== 'string' || (d.project.url && (!d.project.name.trim() || projectUrl(d.project.url)!==d.project.url))) throw new Error('Invalid project');
  // Workspaces saved before identities have none: they stay unverified until the person confirms their app.
  d.project.identity ??= '';
  if(!validIdentity(d.project.identity) || (d.project.identity && !d.project.url)) throw new Error('Invalid project identity');
  const ids = new Set<string>();
  for (const s of d.screens) {
    if (!s || typeof s.id !== 'string' || !s.id || ids.has(s.id) || typeof s.name !== 'string') throw new Error('Invalid screen');
    s.source ??= ''; s.route ??= '';
    if(s.hidden!==undefined&&typeof s.hidden!=='boolean') throw new Error('Invalid screen visibility');
    if(typeof s.route !== 'string' || (s.route && (!d.project.url || screenRoute(s.route)!==s.route))) throw new Error('Invalid screen route');
    if (!validSource(s.source)) throw new Error('Invalid preview URL');
    ids.add(s.id); s.layers = validate({version: 1, name: s.name, width:720, height:520, layers:s.layers}).layers;
  }
  for (const v of d.views) {
    if (!v || typeof v.id !== 'string' || !v.id || ids.has(v.id) || typeof v.name !== 'string' || !d.screens.some(s => s.id === v.screenId)) throw new Error('Invalid viewport');
    // Read-only native canvas frames were replaced by the native preview drawer: they load as editable web frames of the same size.
    if('platform' in v){delete v.platform;v.name=String(v.name).replace(/^Native /,'');v.heightMode='fixed';}
    ids.add(v.id);
    if(v.hidden!==undefined&&typeof v.hidden!=='boolean')throw new Error('Invalid viewport visibility');
    if(v.listRows!==undefined&&![0,5,10,20].includes(v.listRows))throw new Error('Invalid list sample size');
    if(v.heightMode!==undefined&&!['content','fixed'].includes(v.heightMode))throw new Error('Invalid viewport height mode');
    if (![v.x,v.y,v.width,v.height].every(Number.isFinite) || v.width < 100 || v.height < 100 || v.width > 10000 || v.height > 10000) throw new Error('Invalid viewport geometry');
  }
  if (d.screens.some(s => !d.views.some(v => v.screenId === s.id))) throw new Error('Screen has no viewport');
  // A filter that no viewport matches would leave the canvas empty.
  if(d.filter&&!d.views.some(v=>kindOfWidth(v.width)===d.filter))delete d.filter;
  return structuredClone(d);
}
/** A device name a person can give, and a size the canvas can show. */
export function validDevice(value: unknown): value is DeviceSize {
  const d=value as DeviceSize;
  return !!d&&typeof d.name==='string'&&d.name.trim()===d.name&&d.name.length>=1&&d.name.length<=40&&d.name!=='Custom'&&!d.name.includes(',')
    &&[d.width,d.height].every(n=>Number.isInteger(n)&&n>=100&&n<=10000);
}
export class WorkspaceEditor {
  document = createWorkspace(); active = 'view-1'; selected = ''; past: Workspace[] = []; future: Workspace[] = [];
  /** The next automatic layout choice can join the bulk add or setup that requested it. */
  private settling = false;
  contentSizes=new Map<string,{source:string;width:number;viewportHeight:number;height:number;listRows?:number}>();
  get frames(){
    const frames=this.document.views.map(v=>{const screen=this.document.screens.find(s=>s.id===v.screenId)!,source=screenSource(screen,this.document.project),size=this.contentSizes.get(v.id);return source&&v.heightMode!=='fixed'&&size?.source===source&&size.width===v.width&&size.viewportHeight===v.height&&(size.listRows??5)===(v.listRows??5)?{...v,height:size.height}:{...v};});
    if(this.document.arranged)this.placeRows(frames);
    return frames;
  }
  private placeRows(frames: View[], collage=!!this.document.arrangedCollage){
    const x0=Math.min(...frames.map(v=>v.x)),y0=Math.min(...frames.map(v=>v.y));
    const rows=this.document.screens.map(screen=>frames.filter(v=>v.screenId===screen.id).sort((a,b)=>a.x-b.x||a.y-b.y)).filter(row=>row.length);
    const lay=(row: typeof frames,x: number,y: number)=>{for(const v of row){v.x=Math.round(x);v.y=Math.round(y);x+=v.width+FRAME_GAP;}};
    const span=(row: typeof frames)=>row.reduce((w,v)=>w+v.width,0)+FRAME_GAP*(row.length-1),tall=(row: typeof frames)=>Math.max(...row.map(v=>v.height));
    if(this.document.filter) {
      // One size showing: each screen's matching frames are a cell, and the cells run left to right in library order,
      // wrapping into the lines whose outline is nearest a wide screen's. Both tidy layouts share this flow, since a
      // row per screen would stack single frames into one tall column.
      const cells=rows.map(row=>row.filter(v=>this.matches(v))).filter(cell=>cell.some(v=>this.isShown(v.id))),flowing=new Set(cells.flat());
      const gap=cells.every(cell=>cell.length===1)?FRAME_GAP:FRAME_GAP*2,lineGap=FRAME_GAP*2,target=16/10;
      const wrap=(count: number)=>{
        const lines=Array.from({length:Math.ceil(cells.length/count)},(_,i)=>cells.slice(i*count,(i+1)*count));
        return {lines,width:Math.max(...lines.map(line=>line.reduce((w,cell)=>w+span(cell),0)+gap*(line.length-1))),height:lines.reduce((h,line)=>h+Math.max(...line.map(tall)),0)+lineGap*(lines.length-1)};
      };
      // Each line count is tried with its lines evened out, so the last line is never a lone screen under a full one.
      const best=Array.from({length:cells.length},(_,i)=>wrap(Math.ceil(cells.length/(i+1)))).sort((a,b)=>Math.abs(Math.log(a.width/Math.max(1,a.height)/target))-Math.abs(Math.log(b.width/Math.max(1,b.height)/target)))[0];
      let y=y0;
      for(const line of best?.lines??[]){let x=x0;for(const cell of line){lay(cell,x,y);x+=span(cell)+gap;}y+=Math.max(...line.map(tall))+lineGap;}
      // The other sizes and hidden screens keep a row each below the flow, so they never overlap when the filter ends.
      for(const row of rows.map(row=>row.filter(v=>!flowing.has(v))).filter(row=>row.length)){lay(row,x0,y);y+=tall(row)+FRAME_GAP;}
      return;
    }
    const shown=rows.filter(row=>row.some(v=>this.isShown(v.id))),rest=rows.filter(row=>!shown.includes(row));
    if(collage) {
      // Hidden screens keep a row each below the collage, so showing one later never lands on another frame.
      const width=Math.max(0,...shown.map(span)),gutter=FRAME_GAP*2;
      // Each row goes to the shortest column; the column count whose outline is nearest a wide screen's wins.
      const pack=(count: number)=>{const heights=Array.from({length:count},()=>0);const cells=shown.map(row=>{const c=heights.indexOf(Math.min(...heights)),y=heights[c];heights[c]+=tall(row)+gutter;return {row,c,y};});return {cells,height:Math.max(0,...heights)-gutter,width:count*width+(count-1)*gutter};};
      const packs=Array.from({length:shown.length},(_,i)=>pack(i+1)),target=16/10;
      const best=packs.sort((a,b)=>Math.abs(Math.log(a.width/Math.max(1,a.height)/target))-Math.abs(Math.log(b.width/Math.max(1,b.height)/target)))[0];
      for(const cell of best?.cells??[]) lay(cell.row,x0+cell.c*(width+gutter),y0+cell.y);
      let y=y0+(best?best.height+FRAME_GAP:0); for(const row of rest){lay(row,x0,y);y+=tall(row)+FRAME_GAP;}
    } else {
      let y=y0; for(const row of [...shown,...rest]){lay(row,x0,y);y+=Math.max(...row.map(v=>v.height))+FRAME_GAP;}
    }
  }
  private manualLayout(d:Workspace){
    if(!d.arranged)return;
    const frames=this.frames;
    for(const v of d.views){const frame=frames.find(f=>f.id===v.id)!;v.x=frame.x;v.y=frame.y;}
    delete d.arranged;delete d.arrangedCollage;
  }

  /** Frames drawn on the canvas: a viewport is shown when neither it nor its screen is hidden and the size filter includes it. */
  get shownFrames(){return this.frames.filter(v=>this.isShown(v.id));}
  isShown(viewId: string){const v=this.document.views.find(v=>v.id===viewId);return !!v&&!v.hidden&&this.matches(v)&&!this.document.screens.find(s=>s.id===v.screenId)?.hidden;}
  /** True when only the size filter keeps a viewport off the canvas: neither it nor its screen is hidden. */
  isFiltered(viewId: string){const v=this.document.views.find(v=>v.id===viewId);return !!v&&!v.hidden&&!this.matches(v)&&!this.document.screens.find(s=>s.id===v.screenId)?.hidden;}
  /** True when the size filter includes a viewport; every viewport matches while it is off. */
  matches(v: {width: number}){return !this.document.filter||kindOfWidth(v.width)===this.document.filter;}
  /** Show only the viewports of one device kind, or all of them with ''. A kind no viewport has is refused.
   *  The active viewport moves to the same screen's matching size, keeping a frame selection. */
  setFilter(kind: DeviceKind|''): boolean {
    if((this.document.filter??'')===kind||(kind&&!this.document.views.some(v=>kindOfWidth(v.width)===kind)))return false;
    const next=structuredClone(this.document); if(kind)next.filter=kind; else delete next.filter;
    this.document=next; this.refocus();
    return true;
  }
  /** Keep the active viewport inside the filter: the same screen's matching size first, then any shown frame.
   *  With no matching viewport left, the filter ends. */
  private refocus(){
    if(this.matches(this.view))return;
    const pool=this.document.views.filter(v=>this.matches(v)),mine=pool.filter(v=>v.screenId===this.view.screenId);
    const next=mine.find(v=>this.isShown(v.id))??mine[0]??pool.find(v=>this.isShown(v.id))??pool[0];
    if(!next){this.clearFilter();return;}
    const framed=this.selected===this.active; this.active=next.id; if(framed)this.selected=next.id; else if(!this.target)this.selected='';
  }
  private clearFilter(){if(this.document.filter){const next=structuredClone(this.document);delete next.filter;this.document=next;}}
  /** An undo or redo restores the document, not the filter it was seen through. */
  private through(d: Workspace): Workspace {
    const filter=this.document.filter; if(d.filter===filter)return d;
    const next=structuredClone(d); if(filter)next.filter=filter; else delete next.filter; return next;
  }
  /** Show or hide a screen (with all its viewports) or a single viewport, as one undo step. */
  setHidden(id: string, hidden: boolean): boolean {
    return this.change(d=>{
      const target=d.screens.find(s=>s.id===id)??d.views.find(v=>v.id===id); if(!target)return;
      if(hidden) target.hidden=true; else delete target.hidden;
      // Showing a viewport inside a hidden screen reveals the screen too, keeping its other viewports' own state.
      // Showing a screen whose viewports are all hidden shows them all, so the screen appears.
      // Under a size filter that means its matching viewports, so the screen appears in the sizes on the canvas.
      if(!hidden&&!('screenId' in target)){
        const mine=d.views.filter(v=>v.screenId===id),matching=mine.filter(v=>this.matches(v)),pool=matching.length?matching:mine;
        if(pool.every(v=>v.hidden))for(const v of pool)delete v.hidden;
      }
      if(!hidden&&'screenId' in target){const s=d.screens.find(s=>s.id===target.screenId);if(s?.hidden){delete s.hidden;for(const v of d.views)if(v.screenId===s.id&&v.id!==id)v.hidden=true;}}
    });
  }
  get frame(){return this.frames.find(v=>v.id===this.active)??this.frames[0];}
  get view() { return this.document.views.find(v => v.id === this.active) ?? this.document.views[0]; }
  get screen() { return this.document.screens.find(s => s.id === this.view.screenId)!; }
  get target() { return this.selected === this.view.id ? this.view : this.layers.find(n => n.id === this.selected); }
  get source() { return screenSource(this.screen,this.document.project); }
  get layers() { return (this.source ? [] : this.screen.layers).map(n=>resolveLayer(n,this.view.width)); }
  /** Apply one undoable edit; returns false when it changed nothing and left no undo step. */
  change(work: (d: Workspace) => void): boolean {
    const next = structuredClone(this.document); work(next);
    if (JSON.stringify(next) === JSON.stringify(this.document)) return false;
    // A real edit ends merging into a settling step; a no-op, such as a click that moves nothing, keeps it.
    this.settling = false;
    this.past.push(this.document); if (this.past.length > 100) this.past.shift(); this.document = next; this.future = []; this.reconcile();
    return true;
  }
  reconcile() { if (!this.document.views.some(v => v.id === this.active)) this.active = this.document.views[0].id; if (!this.target) this.selected = ''; }
  undo() { this.settling=false; const d=this.past.pop(); if(d) { this.future.push(this.document); this.document=this.through(d); this.reconcile(); this.refocus(); } }
  redo() { this.settling=false; const d=this.future.pop(); if(d) { this.past.push(this.document); this.document=this.through(d); this.reconcile(); this.refocus(); } }
  select(id: string) { if(this.document.views.some(v=>v.id===id)) this.active=id; this.selected=id; }
  private id(prefix: string) { let i=1; const ids=[...this.document.views,...this.document.screens].map(n=>n.id); while(ids.includes(`${prefix}-${i}`)) i++; return `${prefix}-${i}`; }
  /** A device's size here: this workspace's own, else the built-in preset's. */
  deviceSize(name: string): DeviceSize|undefined {
    const own=this.document.devices?.find(d=>d.name===name);
    return own?{...own}:presets[name]?{name,width:presets[name][0],height:presets[name][1]}:undefined;
  }
  /** A device set, a device, or a comma-separated list of devices as sizes, narrowest first; unknown names add nothing. */
  resolve(choice: string): DeviceSize[] {
    const names=deviceSets[choice]??(this.deviceSize(choice)?[choice]:choice.split(',').map(n=>n.trim()));
    return [...new Set(names)].flatMap(n=>{const size=this.deviceSize(n);return size?[size]:[];}).sort((a,b)=>a.width-b.width);
  }
  addView(preset: string, independent = false, duplicate = false) {
    if(this.document.views.length >= 200 || (independent && this.document.screens.length >= 100)) return;
    const id=this.id('view'), screenId=independent?this.id('screen'):this.view.screenId;
    const device=this.deviceSize(preset), [width,height]=device ? [device.width,device.height] : [this.view.width,this.view.height];
    const x=Math.max(...this.frames.map(v=>v.x+v.width))+FRAME_GAP, y=this.view.y;
    const source=structuredClone(this.screen);
    this.change(d=>{
      if(independent) d.screens.push({id:screenId,name:duplicate?`${source.name} copy`:`Screen ${d.screens.length+1}`,source:duplicate?source.source:'',route:duplicate?source.route:'',layers:duplicate?source.layers:[]});
      d.views.push({id,screenId,name:device?preset:this.view.name,x,y,width,height,listRows:this.view.listRows,heightMode:device?'content':this.view.heightMode});
    });
    // A size added outside the filter ends it, so the new frame is on the canvas.
    if(!this.matches({width}))this.clearFilter();
    this.active=id; this.selected=id;
  }
  /** Connect this workspace to an app at `value`. `identity` is the verified app identity the caller resolved, or '' to keep
   *  the current one: callers decide whether an app may join this workspace (see ProjectStore.resolve). */
  connectProject(name: string, value: string, identity = '') {
    if(!name.trim()) throw new Error('Give your project a name.');
    const url=projectUrl(value);
    if(!validIdentity(identity)) throw new Error('Invalid project identity');
    this.change(d=>{
      d.project={name:name.trim().slice(0,120),url,identity:identity||d.project.identity||''};
      for(const screen of d.screens) {
        if(!screen.route && (screen.source===url || screen.source.startsWith(url+'/'))) {
          screen.route=screen.source.slice(url.length)||'/'; screen.source='';
        }
      }
    });
  }
  disconnectProject() {
    this.change(d=>{
      for(const screen of d.screens) if(screen.route) {screen.source=screenSource(screen,d.project);screen.route='';}
      d.project={name:'',url:'',identity:''};
    });
  }
  /** One screen; like the studio, only a device set starts a settling window for it. */
  addScreen(name: string, path: string, preset: string, linked: boolean) { this.addScreens([{name, route: path}], preset, linked); this.settling=!!deviceSets[preset]; }
  /** Add screens in one undo step: one row each, with a viewport per device in the chosen device or set.
   *  Rows that `later` names (screens about to be hidden) go below the others, where Tidy up keeps hidden screens. */
  addScreens(items: NewScreen[], choice: string, linked: boolean, later?: (row: {name: string; route: string}) => boolean) {
    const sizes = this.resolve(choice), list = sizes.length ? sizes : [{name: 'Custom', width: 720, height: 520}];
    if(!items.length) throw new Error('There are no screens to add.');
    if(linked && !this.document.project.url) throw new Error('Connect a project first.');
    if(this.document.screens.length+items.length>100 || this.document.views.length+items.length*list.length>200) throw new Error(items.length*list.length>1?`That adds ${items.length*list.length} viewports; a workspace holds 200. Choose fewer sizes or screens.`:'This workspace is full.');
    const seen=new Set(this.document.screens.map(s=>s.route).filter(Boolean)),rows:{name:string;route:string}[]=[];
    for(const item of items) {
      if(!item.name.trim()) throw new Error('Give your screen a name.');
      const route=linked?screenRoute(item.route):'';
      if(route && hasRouteParameters(route)) throw new Error('Replace route parameters with a real path, such as /notes/7.');
      if(route && seen.has(route)) throw new Error('That route is already in your screen library.');
      if(route)seen.add(route); rows.push({name:item.name.trim().slice(0,120),route});
    }
    let y=Math.max(...this.frames.map(v=>v.y+v.height))+FRAME_GAP; let first='';
    const placed=later?[...rows.filter(row=>!later(row)),...rows.filter(row=>later(row))]:rows;
    this.change(d=>{
      // Screens join the library in the given order; their rows are laid out in placement order.
      const ids=new Map(rows.map(row=>{const screenId=this.nextId(d,'screen');d.screens.push({id:screenId,name:row.name,route:row.route,source:'',layers:[]});return [row,screenId];}));
      for(const row of placed) {
        const screenId=ids.get(row)!;
        let x=0;
        for(const size of list) {
          const id=this.nextId(d,'view'); first||=id;
          d.views.push({id,screenId,name:size.name,x,y,width:size.width,height:size.height}); x+=size.width+FRAME_GAP;
        }
        y+=Math.max(...list.map(size=>size.height))+FRAME_GAP;
      }
    });
    // New screens keep the filter when it shows one of their sizes, and that size becomes the active viewport.
    if(!list.some(size=>this.matches(size)))this.clearFilter();
    this.active=first;this.selected=first;this.refocus();this.settling=true;
  }
  /** Add each device of a set to the active screen that it does not already show, in one undo step. */
  addViews(choice: string) {
    if(!deviceSets[choice]) return this.addView(choice);
    const screenId=this.view.screenId,shown=this.document.views.filter(v=>v.screenId===screenId);
    const fresh=this.resolve(choice).filter(size=>!shown.some(v=>v.width===size.width&&v.height===size.height));
    if(!fresh.length) return;
    if(this.document.views.length+fresh.length>200) throw new Error('This workspace is full.');
    let x=Math.max(...this.frames.map(v=>v.x+v.width))+FRAME_GAP; const y=this.view.y; let first='';
    this.change(d=>{for(const size of fresh){const id=this.nextId(d,'view');first||=id;d.views.push({id,screenId,name:size.name,x,y,width:size.width,height:size.height,heightMode:'content'});x+=size.width+FRAME_GAP;}});
    if(!fresh.every(size=>this.matches(size)))this.clearFilter();
    this.active=first;this.selected=first;this.settling=true;
  }
  /** The devices this workspace shows, narrowest first, with how many viewports and screens use each. */
  deviceList() {
    const views=this.document.views,names=[...new Set(views.map(v=>v.name))].filter(name=>name!=='Custom'&&this.deviceSize(name));
    return names.map(name=>{
      const size=this.deviceSize(name)!,own=views.filter(v=>v.name===name),preset=presets[name];
      return {...size,kind:kindOfWidth(size.width),viewports:own.length,screens:new Set(own.map(v=>v.screenId)).size,
        preset:!!preset&&preset[0]===size.width&&preset[1]===size.height};
    }).sort((a,b)=>a.width-b.width||a.name.localeCompare(b.name));
  }
  /** Set a device's size and resize every viewport of it, in one undo step. */
  setDevice(name: string, width: number, height: number) {
    const device=this.deviceSize(name),size={name,width:Math.round(width),height:Math.round(height)};
    if(!device)throw new Error('Choose a device first.');
    if(!validDevice(size))throw new Error('Use a width and height from 100 to 10000.');
    if(device.width===size.width&&device.height===size.height)return;
    this.change(d=>{
      d.devices=[...(d.devices??[]).filter(x=>x.name!==name),size];
      for(const v of d.views)if(v.name===name){v.width=size.width;v.height=size.height;}
    });
    if(!this.matches(size))this.clearFilter();
  }
  /** Set several devices' sizes without touching viewports, as a setup does before it adds screens. */
  setDevices(sizes: DeviceSize[]) {
    if(!sizes.length)return;
    if(sizes.some(size=>!validDevice(size)))throw new Error('Use a width and height from 100 to 10000.');
    this.change(d=>{const names=new Set(sizes.map(s=>s.name));d.devices=[...(d.devices??[]).filter(x=>!names.has(x.name)),...sizes.map(s=>({...s}))];});
  }
  /** Add a viewport of the device to every screen that lacks one, then tidy, in one undo step. */
  addDevice(name: string, keepManual=false): number {
    const size=this.deviceSize(name);if(!size)throw new Error('Choose a device to add.');
    const lacking=this.document.screens.filter(s=>!this.document.views.some(v=>v.screenId===s.id&&v.name===name));
    if(!lacking.length)return 0;
    if(this.document.views.length+lacking.length>200)throw new Error(`That adds ${lacking.length} viewports; a workspace holds 200. Remove a device or some screens first.`);
    const frames=this.frames;
    this.change(d=>{
      if(!d.devices?.some(x=>x.name===name)&&!presets[name])d.devices=[...(d.devices??[]),size];
      for(const screen of lacking){
        const row=frames.filter(v=>v.screenId===screen.id),first=row[0];
        const y=Math.min(...row.map(v=>v.y));
        let x=Math.max(...row.map(v=>v.x+v.width))+FRAME_GAP;
        // New previews can grow after loading. Give each its own horizontal
        // space, even if the screens appear to be on separate rows now.
        if(keepManual)x=Math.max(...d.views.map(v=>v.x+v.width))+FRAME_GAP;
        d.views.push({id:this.nextId(d,'view'),screenId:screen.id,name,x,y,width:size.width,height:size.height,heightMode:'content',...(first?.listRows!==undefined?{listRows:first.listRows}:{})});
      }
      // Rows grow by a frame each, so the layout is tidied in the same step instead of overlapping the next row.
      if(!keepManual)d.arranged=true;
    });
    if(!this.matches(size))this.clearFilter();
    return lacking.length;
  }
  /** Remove every viewport of the device, in one undo step. A screen that shows only this device keeps it. */
  removeDevice(name: string): number {
    const views=this.document.views,only=this.document.screens.filter(s=>views.filter(v=>v.screenId===s.id).every(v=>v.name===name));
    if(only.length)throw new Error(only.length===1?`${only[0].name} shows only ${name}. Add another device first.`:`${only.length} screens show only ${name}. Add another device first.`);
    const removing=views.filter(v=>v.name===name).length;
    if(!removing)return 0;
    this.change(d=>{d.views=d.views.filter(v=>v.name!==name);d.devices=d.devices?.filter(x=>x.name!==name);if(!d.devices?.length)delete d.devices;});
    if(this.document.filter&&!this.document.views.some(v=>this.matches(v)))this.clearFilter();
    return removing;
  }
  /** Record the layout choice once; measurements only change displayed geometry.
   * An automatic choice joins its requesting add/setup, never a later edit or undo. */
  arrange(settle=false, collage=false): boolean {
    if(settle&&!this.settling)return false;
    if(this.document.arranged&&!!this.document.arrangedCollage===collage)return false;
    const frames=this.frames;this.placeRows(frames,collage);
    const place=(d:Workspace)=>{d.arranged=true;d.arrangedCollage=collage;for(const v of d.views){const frame=frames.find(f=>f.id===v.id)!;v.x=frame.x;v.y=frame.y;}};
    if(settle){const next=structuredClone(this.document);place(next);this.document=next;this.future=[];return true;}
    this.change(place);
    return false;
  }
  /** True for the untouched starter workspace, which a project setup may replace. */
  isPristine() {
    const fresh=createWorkspace(),d=this.document;
    return !d.project.url&&d.views.length===1&&d.views[0].width===fresh.views[0].width&&d.views[0].height===fresh.views[0].height&&JSON.stringify(d.screens)===JSON.stringify(fresh.screens);
  }
  /** Run several edits as one undo step. */
  batch(work: () => void) {
    const before=this.document,depth=this.past.length;
    try { work(); } finally { if(this.document!==before&&this.past.length>depth){ this.past.length=depth; this.past.push(before); } }
  }
  /** Connect a project with the screens and device sizes its onboarding chose, in one undo step with its tidy. */
  onboard(name: string, url: string, routes: NewScreen[], devices: DeviceSize[], identity = '') {
    if(!devices.length) throw new Error('Choose at least one device.');
    if(!routes.length) throw new Error('Choose at least one screen.');
    const before=this.document;let count=0;
    this.batch(()=>{this.setDevices(devices);count=this.setupProject(name,url,routes,devices.map(d=>d.name).join(','),[],identity);});
    this.settling=this.document!==before;
    return count;
  }
  /** Apply a review of a connected project's onboarding, in one undo step with its tidy. `routes` are the chosen screens,
   *  `offered` every route the review listed. A listed route left unchosen loses its screen; a newly chosen one gains a
   *  screen. The chosen devices take their sizes and appear on every screen, and other devices are removed. Screens
   *  whose route the review did not list, such as drawn screens, keep their place. Kept screens keep their layout. */
  review(routes: NewScreen[], offered: string[], devices: DeviceSize[], keepManual=false) {
    if(!this.document.project.url) throw new Error('Connect a project first.');
    if(!devices.length) throw new Error('Choose at least one device.');
    if(!routes.length) throw new Error('Choose at least one screen.');
    const before=this.document,names=new Set(devices.map(d=>d.name));
    this.batch(()=>{
      for(const size of devices) this.setDevice(size.name,size.width,size.height);
      const have=new Set(this.document.screens.map(s=>s.route)),missing=routes.filter(r=>!have.has(screenRoute(r.route)));
      if(missing.length){
        const start=this.document.views.length;
        this.addScreens(missing,devices.map(d=>d.name).join(','),true);
        if(keepManual)this.change(d=>{
          // Start below the measured canvas and outside existing columns.
          // Even an old preview can still be waiting for its first measurement.
          let x=Math.max(...d.views.slice(0,start).map(v=>v.x+v.width))+FRAME_GAP;
          for(const view of d.views.slice(start)){
            view.y=d.views[start].y;view.x=x;x+=view.width+FRAME_GAP;
          }
        });
      }
      const chosen=new Set(routes.map(r=>screenRoute(r.route))),listed=new Set(offered.map(screenRoute));
      const dropped=new Set(this.document.screens.filter(s=>s.route&&listed.has(s.route)&&!chosen.has(s.route)).map(s=>s.id));
      if(dropped.size) this.change(d=>{d.screens=d.screens.filter(s=>!dropped.has(s.id));d.views=d.views.filter(v=>!dropped.has(v.screenId));});
      // Add the chosen devices to every screen before removing the others, so no screen is left without a viewport.
      for(const size of devices) this.addDevice(size.name,keepManual);
      for(const name of new Set(this.document.views.map(v=>v.name))) if(name!=='Custom'&&!names.has(name)) this.removeDevice(name);
    });
    this.reconcile();
    this.settling=this.document!==before;
    return this.document.screens.filter(s=>s.route).length;
  }
  /** Stage layout changes separately so a rejected device or frame limit leaves
   *  the saved arrangement and its undo stack intact. Never copy preview data. */
  restoreLayout(routes:NewScreen[],offered:string[],devices:DeviceSize[],fresh:boolean){
    const staged=new WorkspaceEditor();
    staged.document=structuredClone(this.document);
    staged.active=this.active;
    if(!fresh)staged.contentSizes=new Map(this.contentSizes);
    staged.review(routes,offered,devices,!fresh&&!this.document.arranged);
    const next=staged.document;
    if(fresh){
      delete next.filter;
      next.arranged=true;
      next.arrangedCollage=false;
      for(const screen of next.screens)delete screen.hidden;
      for(const view of next.views){
        delete view.hidden;
        view.x=0;view.y=0;
      }
      next.views=staged.frames;
    }
    this.change(d=>{Object.assign(d,next);if(!next.filter)delete d.filter;});
    this.settling=false;
    // Unchanged preview requests do not trigger another measurement. Keep
    // matching live sizes out of the document and discard deleted frame IDs.
    const retained=new Set(next.views.map(v=>v.id));
    for(const id of this.contentSizes.keys())if(!retained.has(id))this.contentSizes.delete(id);
    this.selected='';
    if(!this.isShown(this.active))this.active=this.shownFrames[0]?.id??this.active;
    this.refocus();
  }
  /** Connect a project and add each of its routes the library lacks, replacing an untouched starter screen; one undo step.
   *  A non-empty `show` (screen names or routes) leaves only the matching project screens visible; with no match, visibility is unchanged. */
  setupProject(name: string, url: string, routes: NewScreen[], choice: string, show: string[] = [], identity = '') {
    const pristine=this.isPristine(),starter=this.document.screens[0]?.id,before=this.document;
    this.batch(()=>{
      if(this.document.project.url!==projectUrl(url)||(identity&&this.document.project.identity!==identity)) this.connectProject(name||this.document.project.name||'Project',url,identity);
      const have=new Set(this.document.screens.map(s=>s.route)),missing=routes.filter(r=>!hasRouteParameters(r.route)&&!have.has(screenRoute(r.route)));
      // `show` only sets which of the project's screens are visible, to see a few at once: the setup still adds every
      // screen, and the person can show or hide any of them afterwards.
      const wanted=new Set(show.map(entry=>entry.trim().toLowerCase()).filter(Boolean)),listed=(s:{name:string;route:string})=>wanted.has(s.name.toLowerCase())||wanted.has(s.route);
      const filtering=wanted.size>0&&[...this.document.screens,...missing.map(r=>({name:r.name.trim(),route:screenRoute(r.route)}))].some(s=>s.route&&listed(s));
      if(missing.length) {this.addScreens(missing,choice,true,filtering?row=>!listed(row):undefined);this.change(d=>{d.arranged=true;});}
      if(pristine&&missing.length) this.change(d=>{d.views=d.views.filter(v=>v.screenId!==starter);d.screens=d.screens.filter(s=>s.id!==starter);});
      if(wanted.size&&this.document.screens.some(s=>s.route&&listed(s))) this.change(d=>{
        for(const s of d.screens) {
          if(!s.route) continue;
          if(!listed(s)) {s.hidden=true;continue;}
          delete s.hidden;
          if(d.views.every(v=>v.screenId!==s.id||v.hidden)) for(const v of d.views) if(v.screenId===s.id) delete v.hidden;
        }
      });
      if(!this.isShown(this.active)){const first=this.shownFrames[0]?.id;if(first){this.active=first;this.selected=first;}}
    });
    this.reconcile();
    // The tidy that follows a setup settles into the setup's undo step, whichever layout it uses.
    this.settling=this.document!==before;
    return this.document.screens.filter(s=>s.route).length;
  }
  private nextId(d: Workspace, prefix: string) { let i=1; const ids=[...d.views,...d.screens].map(n=>n.id); while(ids.includes(`${prefix}-${i}`)) i++; return `${prefix}-${i}`; }
  layerEdit(work: (e: Editor)=>void) {
    const e=new Editor(); e.document={version:1,name:this.screen.name,width:this.view.width,height:this.view.height,layers:structuredClone(this.screen.layers)}; e.selected=this.selected;
    work(e); const screenId=this.screen.id;
    this.change(d=>{ d.screens.find(s=>s.id===screenId)!.layers=e.document.layers; }); this.selected=e.selected;
  }
  add(kind: string) { if(this.source)return; this.layerEdit(e=>e.add(kind)); }
  remove() {
    if(this.selected!==this.view.id) { this.layerEdit(e=>e.remove()); return; }
    if(this.document.views.length===1) return;
    const id=this.active; this.change(d=>{d.views=d.views.filter(v=>v.id!==id); d.screens=d.screens.filter(s=>d.views.some(v=>v.screenId===s.id));}); this.selected=''; this.refocus();
  }
  property(key: string,value: string) {
    if(this.selected!==this.view.id) {
      const id=this.selected, screenId=this.screen.id, width=this.view.width;
      if(key==='widthMode' && ['fixed','fill'].includes(value)) {
        this.change(d=>{ const n=d.screens.find(s=>s.id===screenId)!.layers.find(n=>n.id===id); if(!n)return;
          const current=resolveLayer(n,width).width; n.width=current; n.right=width-n.x-current; n.widthMode=value;
        });
      } else if(key==='width' && this.target && this.screen.layers.find(n=>n.id===id)?.widthMode==='fill') {
        if(value.trim() && Number.isFinite(Number(value))) this.change(d=>{const n=d.screens.find(s=>s.id===screenId)!.layers.find(n=>n.id===id)!; n.width=Math.max(1,Math.min(10000,Math.round(Number(value))));n.right=width-n.x-n.width;});
      } else this.layerEdit(e=>e.property(key,value));
      return;
    }
    const id=this.active;
    this.change(d=>{ if((key==='x'||key==='y')&&value.trim()&&Number.isFinite(Number(value)))this.manualLayout(d);const v=d.views.find(v=>v.id===id)!;
      if(key==='source' && validSource(value.trim())) { const s=d.screens.find(s=>s.id===v.screenId)!; s.source=value.trim();s.route=''; }
      if(key==='route' && d.project.url) d.screens.find(s=>s.id===v.screenId)!.route=screenRoute(value);
      if(key==='name' && value.trim()) d.screens.find(s=>s.id===v.screenId)!.name=value.trim().slice(0,120);
      const device=key==='preset'?this.deviceSize(value):undefined;
      if(device) { v.width=device.width; v.height=device.height; v.name=value;v.heightMode='content'; }
      if(key==='listRows'&&['0','5','10','20'].includes(value))v.listRows=Number(value);
      if(key==='heightMode'&&['content','fixed'].includes(value))v.heightMode=value as 'content'|'fixed';
      if(['x','y','width','height'].includes(key) && value.trim() && Number.isFinite(Number(value))) { const k=key as 'x'|'y'|'width'|'height'; v[k]=Math.round(Math.max(k==='x'||k==='y'?-10000:100,Math.min(10000,Number(value)))); if(k==='width'||k==='height') v.name='Custom';if(k==='height')v.heightMode='fixed'; }
    });
    // A viewport resized out of the filter's range ends the filter instead of leaving the canvas.
    if(!this.matches(this.view))this.clearFilter();
  }
  move(x: number,y: number,resize=false,snapZoom=0) {
    if(!Number.isFinite(x+y)) return;
    if (!resize && snapZoom > 0 && this.selected === this.active) { const snapped=snapMove(this.frame,this.shownFrames,x,y,snapZoom); x=snapped.dx; y=snapped.dy; }
    const id=this.selected, active=this.active,frameHeight=this.frame.height;
    this.change(d=>{ if(id===active&&!resize&&(x||y))this.manualLayout(d);const v=d.views.find(v=>v.id===active)!; const n=id===active?v:d.screens.find(s=>s.id===v.screenId)!.layers.find(n=>n.id===id); if(!n)return;
      if(resize) { if(id!==active && 'widthMode' in n && n.widthMode==='fill') { const current=resolveLayer(n,v.width).width; n.right=v.width-n.x-Math.min(10000,Math.max(1,Math.round(current+x))); } n.width=Math.min(10000,Math.max(id===active?100:1,Math.round(n.width+x))); n.height=Math.min(10000,Math.max(id===active?100:1,Math.round((id===active?frameHeight:n.height)+y))); if(id===active){v.name='Custom';v.heightMode='fixed';} }
      else {n.x=Math.round(n.x+x);n.y=Math.round(n.y+y);}
    });
    if(!this.matches(this.view))this.clearFilter();
  }
  hit(x: number,y: number, tolerance=9): boolean {
    const v=this.frame,n=this.isShown(v.id)?(this.selected===v.id?v:this.target):undefined;
    const ox=this.selected===v.id?0:v.x, oy=this.selected===v.id?0:v.y;
    if(n && Math.abs(x-ox-n.x-n.width)<tolerance && Math.abs(y-oy-n.y-n.height)<tolerance) return true;
    for(const f of [...this.shownFrames].reverse()) {
      if(x<f.x || x>f.x+f.width || y<f.y-tolerance*3 || y>f.y+f.height) continue;
      this.active=f.id;
      const layer=y>=f.y?[...this.layers].reverse().find(n=>x-f.x>=n.x && y-f.y>=n.y && x-f.x<=n.x+n.width && y-f.y<=n.y+n.height):undefined;
      this.selected=layer?.id??f.id; return false;
    }
    this.selected='';return false;
  }
  code() { if(this.source)return ''; return exportContract({version:1,name:this.screen.name,width:this.view.width,height:this.view.height,layers:this.screen.layers}); }
}

export function validSource(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 2048 && (value === '' || /^https?:\/\/[^\s/?#]+(?:[/?#][^\s]*)?$/.test(value));
}
