import {builds as exact3Builds,LocalInspection} from './exact3-inspection';
import {propertyCatalog,defaultProperties,computedValue} from './property-catalog';
import {attributeRange,elementInsertion} from './source-properties';
import {propertyName,propertyGroup,compoundFields,compoundValue} from './inspector-fields';
import {readFile} from 'node:fs/promises';
import { projectUrl } from '../studio/project';
import {relative,isAbsolute,resolve} from 'node:path';
import {layoutProperties,layoutOptions,layoutValue,sourceLiteral,digest,ownFile,type LayoutSite} from './layout-source';
import {ElementBridge,bridgeFor,liveFrames,type ElementNode} from './element-bridge';
import {spacingProperties,spacingRows,spacingShorthand,expandSpacing} from '../studio/spacing';
import {emptySpacing} from '../studio/spacing';
import {PreviewChannel} from './preview-channel';
import {folderIdentity} from './project-identity';
import {DesignDraft,applyDesignDraft,bindingTargets,bindingKey,previewValue,type DesignBinding,type DesignPatch} from './design-drafts';

const properties=new Set([...Object.keys(propertyCatalog),'color','background-color','font-size','font-weight','line-height','letter-spacing','border-radius','opacity','font-family','text-content']);
type Row={name:string;editable?:any};
export function editableRows(selection:any) {
  if(!selection || selection.readOnly) return [];
  const seen=new Set<string>();
  return (selection.rows??[]).filter((r:Row)=>{
    const e=r.editable,key=JSON.stringify([e?.file,e?.at,e?.style,e?.row]);
    const layout=e?.rung==='layout' && (layoutProperties.has(e.row)||properties.has(e.row));
    if((!layout && (!properties.has(String(e?.row??r.name).replaceAll('_','-')) || !['template','style'].includes(e?.rung))) || e.state || typeof e.text!=='string' || seen.has(key)) return false;
    seen.add(key);return true;
  });
}
export function rowOperation(row:Row,value:string) {
  const e=row.editable;
  if(!editableRows({rows:[row]}).length) throw new Error('This property is read-only.');
  if(e.rung==='layout') throw new Error('Layout edits require staged source validation.');
  if(!value.trim() || value.length>256) throw new Error('Enter a property value.');
  const normalized=e.row.replaceAll('_','-');
  const numeric=['font-size','font-weight','line-height','letter-spacing','border-radius','opacity'].includes(normalized);
  if(numeric && !Number.isFinite(Number(value))) throw new Error('Enter a number.');
  if(normalized==='opacity' && (Number(value)<0||Number(value)>1)) throw new Error('Opacity must be between 0 and 1.');
  const address=e.rung==='style'?{style:e.style,file:e.file}:{file:e.file,at:e.at,sha256:e.sha256};
  return {op:'set-row',...address,row:e.row,value:numeric?Number(value):value.trim()};
}
export function spacingOperation(rows:Row[],property:string,value:string){
  if(!spacingProperties.includes(property)||value.trim().split(/\s+/).length!==1)throw new Error('Enter one spacing value.');
  layoutValue(property,value);
  const {name,index:side}=spacingShorthand(property);
  let index=rows.findIndex(r=>r.editable.row===property);
  if(index<0)index=rows.findIndex(r=>r.editable.row===name);
  if(index<0)throw new Error('This spacing is computed. Edit it in source.');
  if(rows[index].editable.row===name){
    const values=expandSpacing(name,rows[index].editable.text);values[side]=value.trim();value=values.join(' ');
  }
  return {index,value};
}
/** Where a line is after an edit elsewhere in its file: the text above and below the edited stretch stays in step. */
export function movedLine(before:string,after:string,line:number){
  const a=before.split('\n'),b=after.split('\n');let top=0;
  while(top<a.length&&top<b.length&&a[top]===b[top])top++;
  if(line<=top)return line;
  let end=0;while(end<a.length-top&&end<b.length-top&&a[a.length-1-end]===b[b.length-1-end])end++;
  if(line>a.length-end)return line+b.length-a.length;
  // Inside the stretch, an unchanged copy of the line or the same element's line (its test ID or first words) is it.
  const text=a[line-1],key=/testId=\S+/.exec(text)?.[0]??text.trim().split(' ').slice(0,3).join(' ');
  const at=b.findIndex((l,i)=>i>=top&&i<b.length-end&&l===text),like=b.findIndex((l,i)=>i>=top&&i<b.length-end&&l.includes(key));
  return (at>=0?at:like>=0?like:line-1)+1;
}
export class DesignSession {
  client=`exact-design:${crypto.randomUUID()}`;
  cursor=0; epoch=''; files:any={}; selection:any=null; version=0;
  selectionRevision=0;
  preview=new PreviewChannel();
  drafts=new DesignDraft();
  overrides=new Set<string>();
  extraProperties=new Map<string,Set<string>>();
  draftError='';
  sourceMap:any=null;
  private sourceMapGeneration?:string;
  handoff:DesignPatch[]=[];
  /** The app's theme colours, read from the design's folded tokens: `light` and `dark` per name. */
  colors:{name:string;light:string;dark:string}[]=[];
  colorFiles='';
  receivePreview=(frame:any,packet:any)=>{
    if(packet.kind==='pick'){
      // Picking the selected element again keeps its measurement: the preview
      // sends spacing only when it changes, so a cleared one would not return.
      const same=this.picked?.frame===frame.frame&&this.picked.node.id===packet.id;
      this.pick(frame.frame,packet.id);
      this.preview.publish(true,same?undefined:emptySpacing(frame.frame));
    }else if(packet.kind==='ready'){this.syncDrafts();this.preview.publish(true);}
    else if(packet.kind==='spacing'&&frame.frame===this.picked?.frame&&packet.id===this.picked.node.id)this.preview.publish(false,{frame:frame.frame,id:packet.id,plan:packet.plan,width:packet.width??0,height:packet.height??0,direction:packet.direction??'',boxes:packet.boxes});
    else if(packet.kind==='draft-status'&&packet.revision===this.drafts.revision&&packet.error!==this.draftError){this.draftError=packet.error;this.preview.publish(true);}
  };
  applied=false; busy=false;
  app='';
  bridge:ElementBridge|null=null;
  preferredFrame='';
  hoveredFrame='';
  ended=false;
  picked:{frame:string;node:ElementNode}|null=null;
  pendingSelection:{frame:string;path:string;until:number}|null=null;
  restoring:{frame:string;path:string;file:string;line:number;col:number;sha:string;before:string;plan:string;sent:string;since:number;dependencies?:{file:string;before:string|undefined;after:string|undefined}[];awaitingPublication?:boolean;allowSamePlan?:boolean}|null=null;
  builds=new Set<string>();
  inspectedPages=new Map<string,string>();
  deferredSelections:{event:any;until:number;plan:string}[]=[];
  private local?:LocalInspection;
  constructor(readonly origin:string,private token:string,private request:typeof fetch=fetch) {
    if(exact3Builds.has(origin))this.local=new LocalInspection(origin);
  }
  async call(body:any,path='/__forma') {
    if(this.local)return this.local.call(body,this.bridge);
    const r=await this.request(this.origin+path,{method:'POST',redirect:'error',headers:{'content-type':'application/json','x-exact-forma-token':this.token},body:JSON.stringify(body)});
    const data=await r.json();
    if(!r.ok || data.error) throw new Error(data.error?.message??'The design server refused this change. Select the element again.');
    return data.ok??data;
  }
  async start() {
    const hello=await this.call({method:'hello'});
    if(!hello.protocol?.startsWith('forma/1.')) throw new Error('This Exact editing protocol is not supported.');
    this.files=hello.files;
    this.app=hello.local===true && typeof hello.app==='string' && isAbsolute(hello.app)?hello.app:'';
    this.bridge?.feedback?.add(this.receivePreview);
    await this.poll();
    if(!this.bridge){
      const inspecting=await this.call({method:'inspect',client:this.client,on:true});
      this.builds=new Set(inspecting.builds??[]);
    }
    this.selection=null;this.version++;
    return this.view();
  }
  async poll() {
    if(this.bridge)for(const frame of liveFrames(this.bridge.frames))if(frame.build&&this.inspectedPages.get(frame.frame)!==`${frame.build}:${frame.page??""}`){
      try{await this.call({method:'inspect',client:this.client,build:frame.build,on:true});this.builds.add(frame.build);this.inspectedPages.set(frame.frame,`${frame.build}:${frame.page??""}`);}catch{/* The page can report its ID before registration completes. */}
    }
    const r=await this.call({client:this.client,after:this.cursor,...(this.epoch?{epoch:this.epoch}:{}),wait:false},'/__forma/events');
    if(this.epoch && this.epoch!==r.epoch) throw new Error('The app server restarted. Finish editing and reconnect.');
    this.epoch=r.epoch; this.cursor=r.seq;
    if(r.missed || JSON.stringify(this.files)!==JSON.stringify(r.files)) {this.selection=null;this.overrides.clear();this.version++;}
    this.files=r.files;
    await this.loadColors();
    if(this.pendingSelection&&Date.now()>this.pendingSelection.until)this.pendingSelection=null;
    const selections=[...this.deferredSelections,...(r.events??[]).map((event:any)=>({event,until:Date.now()+1500,plan:''}))];
    this.deferredSelections=[];

    for(const report of selections) {
      const event=report.event;
      if(event.event==='selection' && this.builds.has(String(event.build))) {
        const {frame,node}=this.selectionTarget(event);
        // Exact learns instance paths when its inspector table first loads. Its
        // selection report can arrive before the preview's next hierarchy snapshot.
        if(this.bridge&&(!frame||!node)){
          if(Date.now()<report.until&&(!report.plan||report.plan===frame?.plan)&&this.deferredSelections.length<8)this.deferredSelections.push({...report,plan:frame?.plan??''});
          continue;
        }
        if(this.pendingSelection&&(!frame||frame.frame!==this.pendingSelection.frame||node?.path!==this.pendingSelection.path))continue;
        if(this.restoring && (!frame || frame.frame!==this.restoring.frame || !node || node.path!==this.restoring.path))continue;
        if(this.restoring && ((!this.restoring.allowSamePlan&&frame!.plan===this.restoring.plan) || event.readOnly || this.files[this.restoring.file]!==this.restoring.sha || this.restoring.dependencies?.some(d=>this.files[d.file]!==d.after)))continue;
        if(this.restoring&&(event.source?.file!==this.restoring.file||event.source?.line!==this.restoring.line||event.source?.col!==this.restoring.col)){this.restoring=null;this.selection=null;this.version++;continue;}
        if(!this.pendingSelection&&!this.restoring)this.selectionRevision++;
        if(frame&&node){this.picked={frame:frame.frame,node};this.bridge?.linkedOutline?.(frame.frame);}
        this.selection=await this.withLayout(event);this.version++;this.applied=false;this.restoring=null;this.pendingSelection=null;
      }
      if(event.event==='selected' && event.selected===null && this.builds.has(String(event.build))) {this.selection=null;this.version++;this.ended=true;}
    }
    if(this.selection&&this.bridge){
      const {frame,node}=this.selectionTarget(this.selection);
      if(frame&&node)this.picked={frame:frame.frame,node};
    }
    if(this.restoring&&this.bridge){
      const pending=this.restoring,frame=this.bridge.frames.get(pending.frame);
      // Exact3 still advertises the previous digests while publishing. Give
      // the frame its own restore window once the expected build is served.
      const sha=this.files[pending.file],now=Date.now();
      const timeout=pending.awaitingPublication?120000:15000;
      const dependencies=pending.dependencies??[];
      if(now-pending.since>timeout || (sha!==pending.sha&&sha!==pending.before) ||
          dependencies.some(d=>this.files[d.file]!==d.before&&this.files[d.file]!==d.after)){
        this.restoring=null;
        return this.view();
      }
      if(pending.awaitingPublication&&sha===pending.sha&&dependencies.every(d=>this.files[d.file]===d.after)){
        pending.awaitingPublication=false;
        pending.since=now;
      }
      if(!pending.awaitingPublication&&frame?.inspecting&&(pending.allowSamePlan||frame.plan!==pending.plan)&&pending.sent!==(frame.page||frame.build)+':'+frame.plan){
        const matches=frame.nodes.filter(n=>n.path===pending.path);
        if(matches.length===1){this.local?.pick(matches[0],frame.plan,frame.build);this.bridge.select(frame.frame,matches[0].id);pending.sent=(frame.page||frame.build)+':'+frame.plan;}
      }
    }
    return this.view();
  }
  async loadColors(){
    const files=JSON.stringify(this.files);if(files===this.colorFiles)return;
    this.colorFiles=files;
    // A failed read (the build still starting) is retried on the next poll rather than kept until files change.
    try{this.colors=themeColors(await this.call({method:'describe'}));}catch{this.colors=[];this.colorFiles='';}
  }
  selectionTarget(event:any){
    // A reload/shared state checkpoint can give several viewports the same
    // runtime build ID. It identifies a build, not a canvas frame.
    const candidates=(this.bridge?liveFrames(this.bridge.frames):[]).filter(f=>f.build===String(event.build));
    const locked=this.pendingSelection?.frame??this.restoring?.frame;
    const preferred=locked??this.picked?.frame??this.preferredFrame;
    const matches=(frame:typeof candidates[number])=>frame.nodes.find(n=>n.site===event.site&&JSON.stringify(n.instance)===JSON.stringify(event.instance??[]));
    const hinted=candidates.find(f=>f.frame===preferred);
    const frame=locked?hinted:hinted&&matches(hinted)?hinted:candidates.find(f=>matches(f))??hinted??candidates[0];
    return {frame,node:frame&&matches(frame)};
  }
  async withLayout(event:any) {
    if(!this.app || event.readOnly) return event;
    const rows=await Promise.all((event.rows??[]).map(async(r:any)=>{
      if(!r.at?.sha256 || r.state || r.source!=='authored' || !(r.origin==='own'||/^class:[\w-]+$/.test(r.origin??'')) || !(layoutProperties.has(r.attr)||properties.has(r.attr))) return r;
      const file=relative(this.app,resolve(this.app,r.at.file));
      if(this.files[file]!==r.at.sha256)return r;
      const site:LayoutSite={file,line:r.at.line,col:r.at.col,sha256:r.at.sha256,attr:r.attr,shared:r.origin!=='own'};
      try {
        const literal=await sourceLiteral(this.app,site);
        return literal?{...r,editable:{rung:'layout',row:r.attr,file,at:{line:site.line,col:site.col},sha256:site.sha256,text:literal.value,site}}:r;
      } catch {return r;}
    }));
    const at=event.source;
    if(at?.file&&this.picked?.node.kind==='text'){
      const file=relative(this.app,resolve(this.app,at.file)),sha256=this.files[file];
      if(sha256){
        const site:LayoutSite={file,line:at.line,col:at.col,sha256,attr:'text-content',shared:false};
        try{const literal=await sourceLiteral(this.app,site);
          if(literal)rows.unshift({name:'text-content',source:'authored',editable:{rung:'layout',row:'text-content',file,at:{line:site.line,col:site.col},sha256,text:literal.value,site}});
          else rows.unshift({name:'text-content',attr:'text-content',source:'dynamic',value:this.picked.node.label,editable:{rung:null,reason:'Text comes from app data or an expression. Edit its data source.'}});
        }catch{/* No local literal: do not invent a writable binding. */}
      }
    }
    return this.withDefaults({...event,rows});
  }
  async withDefaults(event:any){
    const at=event.source;if(!at?.file||!this.app||event.readOnly)return event;
    const file=relative(this.app,resolve(this.app,at.file)),sha256=this.files[file];if(!sha256)return event;
    let source:string;try{const own=await ownFile(this.app,file);source=await readFile(own.path,'utf8');}catch{return event;}
    if(digest(source)!==sha256)return event;
    const address={file,line:at.line,col:at.col,sha256,property:'',shared:false};
    if(elementInsertion(source,address)===null)return event;
    const rows=[...event.rows],attributes=new Set<string>(rows.map(r=>r.attr??r.editable?.row).filter(Boolean));
    const key=`${file}:${at.line}:${at.col}`;
    const requested=new Set([...defaultProperties(this.picked?.node.kind??'container',attributes),...this.extraProperties.get(key)??[],...this.drafts.snapshot().filter(p=>p.binding.file===file&&p.binding.line===at.line&&p.binding.col===at.col&&p.binding.mode==='insert').map(p=>p.binding.property)]);
    // Source-backed expressions become explicit override candidates. Opening an
    // inspector never rewrites them or freezes the app's responsive behavior.
    for(const row of rows){
      if(!row.attr||!properties.has(row.attr)&&!layoutProperties.has(row.attr)||row.state||row.source==='initial'||row.source==='inherited'||editableRows({rows:[row]}).length)continue;
      if(!row.at||row.origin!=='own'||row.attr==='text-content')continue;
      const binding={file,line:row.at.line,col:row.at.col,sha256,property:row.attr,shared:false,mode:'replace' as const};
      const range=attributeRange(source,binding);if(!range)continue;
      row.editable={rung:'layout',row:row.attr,file,at:{line:binding.line,col:binding.col},sha256,text:computedValue(row.attr,rows),mode:'replace',expression:range.raw};
    }
    const offered=new Set(editableRows({rows}).map(r=>r.editable.row));
    for(const property of requested){
      if(offered.has(property)||!Object.hasOwn(propertyCatalog,property))continue;
      // Existing own declarations must be replaced at their source address,
      // never duplicated. An inherited/shared declaration can be overridden.
      if(rows.some(r=>r.attr===property&&r.origin==='own'&&r.at))continue;
      rows.push({name:property,source:'initial',editable:{rung:'layout',row:property,file,at:{line:at.line,col:at.col},sha256,text:computedValue(property,rows),mode:'insert'}});
    }
    return {...event,rows,canAddProperties:true};
  }
  async addProperty(version:number,property:string){
    if(version!==this.version||!this.selection?.canAddProperties||!Object.hasOwn(propertyCatalog,property))throw new Error('Select a property for the current element.');
    const at=this.selection.source,key=`${at.file}:${at.line}:${at.col}`;
    const extras=this.extraProperties.get(key)??new Set<string>();extras.add(property);this.extraProperties.set(key,extras);
    this.selection=await this.withDefaults(this.selection);
    const index=this.currentRows().findIndex(r=>r.editable.row===property);
    return this.edit(version,index,propertyCatalog[property]);
  }
  async override(version:number,index:number){
    if(version!==this.version||!this.selection)throw new Error('The selection changed.');
    const row=this.currentRows()[index];if(!row||row.editable.mode!=='replace')throw new Error('This property does not need an override.');
    this.overrides.add(bindingKey(this.binding(row)));return this.edit(version,index,row.editable.text);
  }
  binding(row:Row):DesignBinding {
    const e=row.editable,at=e.site??e.at??(row as any).at;
    const file=e.site?.file??e.file??at?.file;
    if(!file||!at?.line||!at?.col)throw new Error('This property has no writable source binding.');
    const name=this.app?relative(this.app,resolve(this.app,file)):file;
    return {file:name,line:at.line,col:at.col,sha256:e.sha256??at.sha256??this.files[name],property:e.row,shared:e.rung==='style'||e.site?.shared===true,...(e.mode?{mode:e.mode,expression:e.expression}: {})};
  }
  currentRows(){return editableRows(this.selection).map(row=>{
    let patch;try{patch=this.drafts.patches.get(bindingKey(this.binding(row)));}catch{}
    return patch?{...row,editable:{...row.editable,text:patch.value}}:row;
  });}
  syncDrafts(){this.bridge?.preview?.([...this.handoff,...this.drafts.snapshot()].map(p=>p.preview),this.drafts.revision);}
  view() {
    const s=this.selection, rows=this.currentRows();this.syncDrafts();
    const frame=this.bridge&&(this.picked?this.bridge.frames.get(this.picked.frame):this.bridge.frames.get(this.preferredFrame)??liveFrames(this.bridge.frames)[0]);
    const selected=this.picked?.node.id??'';
    const tree=frame?.nodes.map(n=>{
      const ancestors:string[]=[];let at=frame.nodes.find(p=>p.id===n.parent);
      while(at&&ancestors.length<100){ancestors.push(at.id);at=frame.nodes.find(p=>p.id===at!.parent);}
      return {id:n.id,identity:n.identity??n.id,label:n.label,depth:n.depth,kind:n.kind??n.tag,ancestors,hasChildren:frame.nodes.some(p=>p.parent===n.id),selected:n.id===selected};
    })??[];
    const crumbs:typeof tree=[];let at=frame?.nodes.find(n=>n.id===selected);
    while(at&&crumbs.length<30){const entry=tree.find(n=>n.id===at!.id);if(entry)crumbs.unshift(entry);at=frame?.nodes.find(n=>n.id===at!.parent);}
    const spacingId=s&&!this.pendingSelection&&!this.restoring?selected:'',spacingPlan=frame?.plan??'';
    if(frame)this.bridge?.measure?.(frame.frame,spacingId);
    return {source:s?.source?`${s.source.file}:${s.source.line}`:'',component:s?.source?.component??'',version:this.version,selectionRevision:this.selectionRevision,
      ...(s?.caller ? {caller:s.caller} : {}),
      spacingId,spacingPlan,spacingFrame:frame?.frame??'',
      spacingInputs:spacingRows(rows.filter(r=>r.editable.mode!=='replace'||this.overrides.has(bindingKey(this.binding(r)))||this.drafts.patches.has(bindingKey(this.binding(r)))).map((r,i)=>({id:String(i),property:r.editable.row,value:r.editable.text,shared:r.editable.rung==='style'||r.editable.site?.shared===true}))),
      draftCount:this.drafts.count,draftState:this.drafts.serialize(),draftError:this.draftError||(this.drafts.conflict(this.files)?'The source changed. Discard this draft before editing the new source.':''),canApply:this.drafts.count>0&&!this.drafts.conflict(this.files)&&!this.draftError,
      instances:frame&&this.picked?frame.nodes.filter(n=>n.site===this.picked!.node.site).length:1,bridgeOrigin:this.bridge?.origin??'',tree,crumbs,selectedLabel:this.picked?.node.label??'',restoring:!!this.restoring,selecting:!!this.pendingSelection,
      message:this.pendingSelection?'Selecting element…':this.restoring?'Updating selection…':s?.readOnly || (s && !rows.length?'No editable properties.':'Select an element in a screen.'),
      availableProperties:this.selection?.canAddProperties?Object.keys(propertyCatalog).filter(p=>!rows.some(r=>r.editable.row===p)).map(value=>({value,label:propertyName[value]??value})):[],rows:this.inspectorRows(rows),canUndo:this.drafts.past.length>0,applied:this.applied,colors:this.colors};
  }
  inspectorRows(rows:Row[]){
    const position=rows.find(r=>r.editable.row==='position')?.editable.text??'static';
    // Unwritten values fall back to catalog defaults. For the flow, the preview reports what it renders,
    // so a button or row that source leaves unset reads as Row, not the catalog's Column.
    const measured=this.preview.measurement,flow=measured.id&&measured.id===this.picked?.node.id&&measured.frame===this.picked.frame?measured.direction:'';
    const result=rows.map((row:Row,i:number)=>{
      const unset=row.editable.row==='flex-direction'&&row.editable.mode==='insert'&&flow!==''&&!this.drafts.patches.has(bindingKey(this.binding(row)));
      const r=unset?{...row,editable:{...row.editable,text:flow}}:row;
      const e=r.editable,property=e.row,binding=this.binding(r),fields=compoundFields(property,e.text),key=bindingKey(binding),positionLocked=['left','top','right','bottom'].includes(property)&&position==='static',locked=e.mode==='replace'&&!this.overrides.has(key)&&!this.drafts.patches.has(key);
      return {id:String(i),property,name:propertyName[property]??property.replaceAll('-',' '),value:property==='opacity'?`${Math.round(Number(e.text)*10000)/100}%`:e.text,shared:binding.shared,group:propertyGroup(property),binding:`${binding.file}:${binding.line}:${binding.col}#${property}`,reason:positionLocked?'Choose Relative or Absolute':locked?'Controlled by code':e.mode==='replace'?'Static override':'',readonly:locked||positionLocked,canOverride:locked&&!positionLocked,added:e.mode==='insert',fields,linked:fields.length>0&&fields.every(f=>f.value===fields[0].value),options:layoutOptions(property).map(value=>({value,label:optionLabels[value]??value})),...colorFacts(property,e.text,this.colors)};
    });
    const seen=new Set(result.map(r=>r.property));
    for(const r of this.selection?.rows??[]){
      const property=r.attr??String(r.name).replaceAll('_','-');
      if(seen.has(property)||!(layoutProperties.has(property)||properties.has(property))||r.source==='initial'||r.source==='inherited')continue;
      seen.add(property);
      result.push({id:'readonly-'+property,property,name:propertyName[property]??property.replaceAll('-',' '),value:String(r.token?.text??r.value??''),shared:false,group:propertyGroup(property),binding:r.at?`${r.at.file}:${r.at.line}:${r.at.col}`:'',reason:r.source==='dynamic'?(property==='text-content'?'Bound to app data · edit its source':'Responsive or data-driven expression'):r.origin==='tag'?'Defined by the element type':r.editable?.reason??'Controlled in source',readonly:true,canOverride:false,added:false,fields:[],linked:false,options:[],...colorFacts(property,String(r.token?.text??r.value??''),this.colors)});
    }
    return result;
  }
  async editField(version:number,address:string,value:string){
    const [index,part]=address.split(':');
    const row=this.currentRows()[Number(index)];
    if(!row)throw new Error('Select the element again.');
    return this.edit(version,Number(index),compoundValue(row.editable.row,row.editable.text,part,value));
  }
  async edit(version:number,index:number,value:string) {return this.editMany(version,[[index,value]]);}
  /** Stage one or more property values for the selection as a single undo step. */
  async editMany(version:number,edits:[number,string][]) {
    if(this.busy) throw new Error('A change is still being applied.');
    this.busy=true;
    try {
      await this.poll();
      if(version!==this.version || !this.selection) throw new Error('The source or selection changed. Select the element again.');
      const staged:(()=>void)[]=[];
      for(const [index,value] of edits)staged.push(await this.prepare(index,value));
      // A failed group restores its revision and patches; keep the version and
      // preview error tied to that unchanged draft. Only success clears them.
      this.drafts.group(()=>{for(const stage of staged)stage();});
      this.draftError='';this.version++;this.applied=false;
      return this.view();
    } finally {this.busy=false;}
  }
  /** Validate one edit and return the step that stages it, so a group stages all or nothing. */
  async prepare(index:number,value:string) {
      const row=editableRows(this.selection)[index];
      if(!row) throw new Error('This property is no longer editable.');
      const binding=this.binding(row),key=bindingKey(binding);
      if(binding.mode==='replace'&&!this.overrides.has(key)&&!this.drafts.patches.has(key))throw new Error('Choose Override before replacing a code-controlled value.');
      const next=previewValue(binding.property,value);
      const frame=this.picked&&this.bridge?.frames.get(this.picked.frame);
      let targets;
      if(this.app&&frame){
        if(this.sourceMap?.digest!==frame.plan||this.sourceMapGeneration!==frame.generation){
          this.sourceMap=null;
          this.sourceMapGeneration=frame.generation;
          try{
            if(this.local)this.sourceMap=exact3Builds.get(this.origin)?.map;
            else if(frame.generation){
              const response=await this.request(this.origin+frame.generation+'app.plan.map.json',{redirect:'error'});
              if(response.ok)this.sourceMap=await response.json();
            }else this.sourceMap=JSON.parse(await readFile(resolve(this.app,'target/web-dist/app.plan.map.json'),'utf8'));
          }catch{/* The preview may have been rebuilt or disconnected. */}
        }
        if(this.sourceMap?.digest===frame.plan)targets=bindingTargets(this.sourceMap,this.app,binding);
        if(!targets?.length)throw new Error('This build has no matching preview source map. Reconnect after it rebuilds.');
      }else if(binding.shared)throw new Error('Shared style drafts require a local Exact source map.');
      const patch={key,binding,original:binding.mode==='insert'?'[not set]':binding.mode==='replace'?binding.expression??row.editable.text:row.editable.text,value:next.author,preview:{key,site:this.picked?.node.site??0,plan:frame?.plan??'',property:binding.property,value:next.css,scope:binding.shared?'style':'site' as const,targets},operation:this.app||row.editable.rung==='layout'?null:rowOperation(row,next.author),...(this.picked?.node.label?{label:this.picked.node.label}:{})};
      return ()=>this.drafts.stage(patch,this.files);
  }
  /** Flex alignment from the 3×3 grid: `justify|align`, both staged as one change. */
  async align(version:number,value:string){
    const [justify,align]=value.split('|'),rows=this.currentRows();
    const index=(property:string)=>rows.findIndex(r=>r.editable.row===property);
    const edits:[number,string][]=[];
    if(justify&&index('justify-content')>=0)edits.push([index('justify-content'),justify]);
    if(align&&index('align-items')>=0)edits.push([index('align-items'),align]);
    if(!edits.length)throw new Error('This element has no editable alignment.');
    return this.editMany(version,edits);
  }
  async apply(){
    if(this.busy||!this.drafts.count)throw new Error('There is no design draft to apply.');
    this.busy=true;
    try{
      await this.poll();
      // The same server, epoch and folder that opened the session: a restarted or replaced app never receives this draft.
      const hello=await this.call({method:'hello'});
      if(this.app&&hello.app!==this.app)throw new Error('A different app is running at this address. The draft was not applied.');
      if(this.drafts.conflict(this.files))throw new Error('The source changed. The draft was not applied.');
      if(this.draftError)throw new Error(this.draftError);
      const patches=this.drafts.snapshot();let expected:any;
      if(this.app){const inverse=await applyDesignDraft(this.app,patches);expected={...this.files,...Object.fromEntries(inverse.map(i=>[i.file,digest(i.after)]))};}
      else{
        const result=await this.call({method:'transaction',client:this.client,files:this.files,ops:patches.map(p=>{if(!p.operation)throw new Error('Layout drafts require a local Exact project.');return p.operation;})});
        expected=result.files;
      }
      this.armRestore(expected);this.handoff=patches;this.drafts.clear();this.selection=null;this.version++;this.applied=true;
      return this.view();
    }finally{this.busy=false;}
  }
  undo(){if(this.busy)throw new Error('A change is still being applied.');this.drafts.undo();this.draftError='';this.version++;return this.view();}
  revert(key:string){if(this.busy)throw new Error('A change is still being applied.');this.drafts.revert(key);this.draftError='';this.version++;return this.view();}
  discard(){if(this.busy)throw new Error('A change is still being applied.');this.drafts.clear();this.draftError='';this.version++;return this.view();}
  async editSpacing(version:number,property:string,value:string){
    await this.poll();
    if(version!==this.version||!this.selection)throw new Error('The source or selection changed. Select the element again.');
    const operation=spacingOperation(this.currentRows(),property,value);
    return this.edit(version,operation.index,operation.value);
  }
  armRestore(files:any){
    const frame=this.picked&&this.bridge?.frames.get(this.picked.frame),previous=this.restoring,source=this.selection?.source??previous;
    const allowSamePlan=!this.selection&&!!previous&&frame?.plan===previous.plan&&files?.[previous.file]===previous.before&&
      !previous.dependencies?.some(d=>files[d.file]!==d.before);
    if(frame&&this.picked&&source?.file&&files?.[source.file]){
      const sha=files[source.file],before=this.files[source.file];
      // The selected node can live in an unchanged caller while the edit
      // updates an imported style. Wait for every file in that publication.
      const dependencies=this.local?Object.keys({...this.files,...files})
        .filter(file=>file!==source.file&&this.files[file]!==files[file])
        .map(file=>({file,before:this.files[file],after:files[file]})):[];
      this.restoring={frame:frame.frame,path:this.picked.node.path,file:source.file,line:source.line,col:source.col,
        sha,before,plan:frame.plan,sent:'',since:Date.now(),dependencies,awaitingPublication:!!this.local&&(sha!==before||dependencies.length>0),allowSamePlan};
    }
  }
  follow(changes:{file:string;before:string|null;after:string|null}[]){
    const files={...this.files};
    for(const c of changes){
      if(c.after!==null)files[c.file]=digest(c.after);
      else if(this.local)delete files[c.file];
    }
    this.armRestore(files);
    const target=this.restoring,change=changes.find(c=>c.file===target?.file);
    if(target&&change?.before&&change.after)target.line=movedLine(change.before,change.after,target.line);
  }
  navigate(id:string){
    const frame=this.bridge&&(this.picked?this.bridge.frames.get(this.picked.frame):this.bridge.frames.get(this.preferredFrame)??liveFrames(this.bridge.frames)[0]);
    const node=frame?.nodes.find(n=>n.id===id);
    if(!frame||!node)throw new Error('This element is no longer on the screen.');
    this.pick(frame.frame,id);this.bridge!.select(frame.frame,id);
    return this.view();
  }
  /** Clears the selection and Exact's own selection in the preview, without ending inspection.
   *  Reports already queued, such as the click's own, are taken in first so they cannot select it again. */
  async deselect(){
    await this.poll();
    const frame=this.picked?.frame??'';
    this.picked=null;this.selection=null;this.pendingSelection=null;this.restoring=null;this.deferredSelections=[];
    this.version++;this.selectionRevision++;
    if(frame)this.bridge?.deselect(frame);
    return this.view();
  }
  pick(frameId:string,id:string){
    const frame=this.bridge?.frames.get(frameId),node=frame?.nodes.find(n=>n.id===id);
    if(!frame||!node)return;
    this.picked={frame:frame.frame,node};this.selection=null;this.version++;this.selectionRevision++;
    this.local?.pick(node,frame.plan,frame.build);
    this.pendingSelection={frame:frame.frame,path:node.path,until:Date.now()+1000};this.restoring=null;
    this.bridge!.linkedOutline?.(frame.frame);
  }
  hover(id:string){
    const frame=this.bridge&&(this.picked?this.bridge.frames.get(this.picked.frame):this.bridge.frames.get(this.preferredFrame)??liveFrames(this.bridge.frames)[0]);
    const next=frame&&id&&frame.nodes.some(n=>n.id===id)?frame.frame:'';
    if(this.hoveredFrame&&this.hoveredFrame!==next)this.bridge?.linkedHover(this.hoveredFrame,'',this.client);
    if(next)this.bridge!.linkedHover(next,id,this.client);
    this.hoveredFrame=next;
  }
  async close() {
    this.hover('');this.bridge?.feedback?.delete(this.receivePreview);this.preview.close();
    if(this.local){this.local.close(this.bridge);return;}
    // A reloaded editor has a new client. Exact's unscoped inspect-off command
    // stops every build, including previews already claimed by that new client.
    const hello=await this.call({method:'hello'});
    const owned=(hello.builds??[]).filter((build:any)=>build.inspector===this.client);
    for(const build of owned)await this.call({method:'inspect',client:this.client,build:build.id,on:false});
    if(owned.length)this.bridge?.clearLinkedHover?.();
  }
}
const sessions=new Map<string,{session:DesignSession;seen:number}>();
/** Whether someone has changes to this app that are not applied yet, so other writers to its source should wait. */
export const unappliedDraft=(app:string)=>[...sessions.values()].some(({session,seen})=>session.app===app&&session.drafts.count>0&&Date.now()-seen<120000);
/** Keeps the selected element selected when another writer, such as the chat, saves this app's source. `changes` holds
 *  each file's text before and after, so the element is found on its new line. */
export function followSource(app:string,changes:{file:string;before:string|null;after:string|null}[]){
  for(const {session}of sessions.values())if(session.app===app)session.follow(changes);
}
export function designEvents(id:string,request:Request){
  const entry=sessions.get(id);
  if(!entry)return new Response('The editing session ended.',{status:404});
  entry.seen=Date.now();return entry.session.preview.subscribe(request);
}
const optionLabels:Record<string,string>={static:'Auto layout',relative:'Relative',absolute:'Absolute',fixed:'Fixed',sticky:'Sticky',block:'Block',flex:'Flex',grid:'Grid',none:'None',inline:'Inline','inline-flex':'Inline flex',solid:'Solid',dashed:'Dashed',dotted:'Dotted',inset:'Inset',row:'Row',column:'Column','row-reverse':'Row reversed','column-reverse':'Column reversed',stretch:'Stretch','flex-start':'Start',center:'Center','flex-end':'End',baseline:'Baseline','space-between':'Space between','space-around':'Space around','space-evenly':'Space evenly',nowrap:'No wrap',wrap:'Wrap','wrap-reverse':'Wrap reversed'};
export async function designRequest(body:any) {
  for(const [id,entry] of sessions) if(Date.now()-entry.seen>120000) {sessions.delete(id);void entry.session.close().catch(()=>{});}
  if(body.op==='open') {
    const origin=projectUrl(body.url),u=new URL(origin);
    if(u.protocol!=='http:' || !['127.0.0.1','localhost','[::1]'].includes(u.hostname)) throw new Error('Source editing currently supports Exact dev servers on this computer.');
    let token='';
    if(!exact3Builds.has(origin)){
      const r=await fetch(origin+'/__forma/token',{redirect:'error',signal:AbortSignal.timeout(4000)});
      if(!r.ok) throw new Error('This app does not expose Exact’s development editing API.');
      ({token}=await r.json().catch(()=>({})));
      if(typeof token!=='string'||!token) throw new Error('No local editing session is available.');
    }
    const session=new DesignSession(origin,token);session.bridge=bridgeFor(origin);session.preferredFrame=typeof body.row==='string'?body.row:'';
    await session.start();
    // Source writes stay with the project that owns the screen: the app answering at this address must be the one the
    // studio recorded for it. An app that names no folder has no identity, and matches only a project without one.
    const live=session.app?await folderIdentity(session.app):'';
    if(live!==(typeof body.identity==='string'?body.identity:'')){await session.close().catch(()=>{});throw new Error('A different app is running at this address. Open its own project to edit it.');}
    try{if(typeof body.draftState==='string'&&body.draftState)session.drafts.restore(body.draftState);}
    catch(error){await session.close();throw error;}
    const id=crypto.randomUUID();
    sessions.set(id,{session,seen:Date.now()});
    return {session:id,...session.view()};
  }
  const entry=sessions.get(body.session);
  if(!entry) throw new Error('The editing session ended. Connect again.');
  entry.seen=Date.now();const s=entry.session;
  if(body.op==='hover'){s.hover(String(body.row??''));return {};}
  if(body.op==='close') {await s.close();sessions.delete(body.session);return {};}
  if(body.op==='poll') {
    const view=s.busy?s.view():await s.poll();
    if(s.ended){await s.close();sessions.delete(body.session);return {...view,session:''};}
    return view;
  }
  if(body.op==='add-property')return s.addProperty(Number(body.version),String(body.row));
  if(body.op==='override')return s.override(Number(body.version),Number(body.row));
  if(body.op==='field')return s.editField(Number(body.version),String(body.row),String(body.value));
  if(body.op==='edit') return s.edit(Number(body.version),Number(body.row),body.value);
  if(body.op==='align')return s.align(Number(body.version),String(body.value));
  if(body.op==='apply')return s.apply();
  if(body.op==='discard')return s.discard();
  if(body.op==='revert')return s.revert(String(body.row));
  if(body.op==='spacing')return s.editSpacing(Number(body.version),String(body.row),String(body.value));
  if(body.op==='undo') return s.undo();
  if(body.op==='parent') {
    if(!s.selection) throw new Error('Select an element first.');
    await s.call({method:'inspect',client:s.client,build:s.selection.build,select:{up:1}});
    return s.view();
  }
  if(body.op==='select')return s.navigate(String(body.row));
  if(body.op==='deselect')return await s.deselect();
  throw new Error('Unknown design action.');
}

const colorProperties=new Set(['color','background-color','border-color']);
/** Colour tokens from a `describe` answer, with their light and dark values. */
export function themeColors(described:any){
  const tokens=Array.isArray(described?.ir?.tokens)?described.ir.tokens:[];
  return tokens.filter((t:any)=>t?.kind==='color'&&typeof t.name==='string'&&/^[A-Za-z][\w.-]*$/.test(t.name)&&Array.isArray(t.fallback)&&typeof t.fallback[0]==='string')
    .slice(0,200).map((t:any)=>({name:t.name as string,light:cssColor(t.fallback[0]),dark:cssColor(t.fallback[1]??t.fallback[0])}));
}
const cssColor=(value:string)=>/^#[0-9a-f]{8}$/i.test(value)&&value.endsWith('ff')?value.slice(0,7):value;
const literalColor=(value:string)=>/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)||/^(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color)\(/i.test(value);
/** How the inspector draws a colour value: its swatch, and whether it is one of the theme's tokens. */
export function colorFacts(property:string,value:string,colors:{name:string;light:string;dark:string}[]){
  if(!colorProperties.has(property))return {swatch:'',token:false,offTheme:false};
  const text=value.trim(),token=colors.find(c=>c.name===text||`var(--${c.name})`===text);
  if(token)return {swatch:token.light,token:true,offTheme:false};
  const literal=literalColor(text);
  return {swatch:literal?text:'',token:false,offTheme:literal&&colors.length>0};
}
