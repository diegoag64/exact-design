// Browser-owned DOM work belongs in an Exact hatch, outside data sources.
// The data runtime survives changes to the visible canvas and Preview frames.
import {CANVAS_STAGE,CANVAS_FRAME as FRAME,installCanvasNavigation,canvasFrame,previewFrame,previewFrames,previewHost} from './canvas-navigation.js';
import {installMenus} from './menus.js';
import {installTooltips} from './tooltips.js';
import {installNumberFields} from './number-fields.js';
import {installPlanRegions} from './plan-regions.js';
const hosts=new WeakMap();
const DETAIL='exact-design:preview-detail';
// Chrome's will-change transform hint keeps a layer's texture scale but never lets it fall below the device
// scale from 25% zoom up. At 32% zoom that is ten times the pixels the canvas shows: with many screens in
// view it exceeds the browser's tile budget, and tiles of the previews and of the studio itself go blank.
// Exact adds that hint to a moving frame, so the studio outranks it and keeps each frame on a layer of
// its own with a flat 3D transform instead. A pan then moves textures drawn for the current zoom.
const PAINT=`${FRAME}{will-change:auto!important;transform:translateZ(0)}[data-region-ready] ${CANVAS_STAGE},[data-region-ready] ${CANVAS_STAGE} *{cursor:crosshair!important}`;
// A zoom would draw every preview again at each step. While a compositor animation runs on a frame, Chrome
// keeps its textures and draws again only when the zoom passes 1.5 times their scale, with no device-scale
// floor. This one moves the frame along Z, which without perspective changes nothing on screen; keyframes
// with equal values would not reach the compositor. It runs from the first zoom step until the zoom has
// rested for HOLD_MS, when Chrome draws the previews at the zoom they rest at.
const HOLD=`@keyframes ed-zoom-hold{from{transform:translateZ(0)}to{transform:translateZ(1px)}}${FRAME}{animation:ed-zoom-hold 1s linear infinite}`,HOLD_MS=200,HOLD_RATIO=1.5;
// Below this zoom a backdrop blur spans a few screen pixels, but the GPU still
// re-renders it each frame, and a looping animation moves a pixel or two while the
// browser composites every frame for it. Previews drop the blurs and park those
// animations. The gap between the bounds stops flicker at the edge.
const LOW_DETAIL_BELOW=0.15,FULL_DETAIL_ABOVE=0.18;
/** The detail level for a zoom at rest. During a zoom gesture the level stays as it was: switching it restyles a
 *  whole preview, and crossing the threshold mid-gesture did that to every preview in one frame. */
export function detailTier(low,zoom,moving){
  if(moving||!Number.isFinite(zoom)||zoom<=0)return low;
  return low?zoom<FULL_DETAIL_ABOVE:zoom<LOW_DETAIL_BELOW;
}
/** Which previews hear a zoom that changed while nothing else did. Plan view and regions size their lines and
 *  labels by the zoom, so they follow each step. Other previews only keep it for the next plan or region, and
 *  hear it once the zoom rests. */
export const zoomAudience=(plan,moving)=>plan||!moving?'all':'regions';
// An app's own running transform animation keeps the texture size it had at the largest zoom, so after zooming
// out by this ratio the previews restart their animations and the browser draws them at the new size.
const SETTLE='exact-design:preview-settle',SETTLE_RATIO=1.25;
/** The zoom the previews' textures are drawn for after a zoom step inside a hold: Chrome follows a zoom-in by itself. */
export function heldRaster(raster,zoom){
  if(!Number.isFinite(zoom)||zoom<=0)return raster;
  return !Number.isFinite(raster)||zoom>raster*HOLD_RATIO?zoom:raster;
}
/** Whether textures drawn for `raster` are too large to keep at `zoom`. A held zoom-out multiplies tile memory by
 *  the square of the ratio, so the hold restarts once the textures are HOLD_RATIO times too large. */
export const oversized=(raster,zoom)=>Number.isFinite(raster)&&Number.isFinite(zoom)&&zoom>0&&raster>=zoom*HOLD_RATIO;
/** Follows the zoom between settles: the largest zoom since the last one, and whether the camera now rests far enough below it. */
export function settleZoom(peak,zoom,moving){
  if(!Number.isFinite(zoom)||zoom<=0)return {peak,settle:false};
  if(!Number.isFinite(peak)||zoom>=peak)return {peak:zoom,settle:false};
  return !moving&&zoom*SETTLE_RATIO<=peak?{peak:zoom,settle:true}:{peak,settle:false};
}
// A chosen scheme pins the page the way Exact's own dev pin does: light-dark() colours follow
// the root's color-scheme, and the runtime reads systemScheme again on a resize.
export function pinScheme(doc,scheme){
  let style=doc.getElementById('ed-scheme-pin');
  const exact=doc.defaultView.exact??={},was=exact.systemScheme??null,next=scheme==='light'||scheme==='dark'?scheme:null;
  // This runs on every camera change; rewriting an unchanged sheet would restyle the page each time.
  if(next){style??=doc.head.appendChild(Object.assign(doc.createElement('style'),{id:'ed-scheme-pin'}));const css=`:root{color-scheme:${next}!important}`;if(style.textContent!==css)style.textContent=css;}
  else style?.remove();
  if(was!==next){exact.systemScheme=next;doc.defaultView.dispatchEvent(new Event('resize'));}
}
class PreviewEngines {
  frames=new Map();
  constructor(root){
    this.root=root;// Regions install first: their Escape comes before the selection's.
    this.stopRegions=installPlanRegions(root);this.stopNavigation=installCanvasNavigation(root);this.stopMenus=installMenus(root);this.stopTooltips=installTooltips(root);this.stopNumberFields=installNumberFields(root);
    // Exact owns the transforms; these browser-only rules decide how the frames' textures follow them.
    this.paintStyle=document.createElement('style');
    // The style lives in the document head, outside the Contract-managed tree.
    // Holding Shift over the canvas offers a region, so the pointer becomes a crosshair.
    this.paintStyle.textContent=PAINT;
    document.head.append(this.paintStyle);
    this.observer=new MutationObserver(()=>this.update());
    this.observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['src']});
    // Zoom is read from the frame scale Exact writes, and the effects and plan view settings
    // from the attributes Exact writes on this element, not kept as separate state.
    // `lowDetail` is the level for the zoom at rest. A level change reaches the previews one per frame, so
    // `tiers` remembers what each preview last heard. `regions` holds the previews that show a region.
    this.lowDetail=false;this.tiers=new WeakMap();this.spreading=0;this.regions=new Set();
    this.sent={flat:false,still:false,plan:false,planBoxes:false,planText:false,zoom:1,scheme:''};this.stepped=1;
    this.peak=NaN;this.raster=NaN;this.lastZoom=NaN;this.holdTimer=0;this.releasing=false;
    this.holdStyle=document.createElement('style');this.holdStyle.textContent=HOLD;
    // A frame the size filter parks holds its looping animations, and continues them when it is shown again.
    this.zoom=new MutationObserver(records=>{
      for(const record of records)if(record.attributeName==='data-parked'){const frame=previewFrames(record.target)[0];if(frame)this.detail(frame);}
      this.zoomChanged();
    });
    this.zoom.observe(root,{subtree:true,attributes:true,attributeFilter:['style','data-parked','data-preview-blur','data-preview-animations','data-plan-view','data-plan-boxes','data-plan-text','data-studio-theme','data-screen-theme']});

    // A preview that loads or reloads starts at the current level, without waiting for its turn.
    this.loaded=e=>{
      const frame=previewFrame(e.target);
      if(!frame)return;
      if(frame!==e.target)this.update();
      if(e.target.closest(FRAME)){this.regions.delete(frame);this.tiers.set(frame,this.lowDetail);this.detail(frame);}
    };
    // Each preview reports its region, drawn from the studio's relay or from its own pointer while editing.
    this.region=e=>{
      if(e.data?.kind!=='exact-design:canvas'||e.data.op!=='region')return;
      const frame=canvasFrame(this.root,e);if(!frame)return;
      if(!e.data.region){this.regions.delete(frame);return;}
      for(const other of this.regions)if(!other.isConnected)this.regions.delete(other);
      // A region begun during a zoom gesture needs the zoom of this step, not of the last rest.
      if(!this.regions.has(frame)){this.regions.add(frame);if(this.stepped!==this.sent.zoom)this.detail(frame,this.stepped);}
    };
    addEventListener('message',this.region);
    // Alt-hover distances: keys reach the studio, not the previews, while the studio has focus.
    // Option held for 0.1 steps in a field is not a measuring gesture; a release always clears.
    this.alt=e=>{if(e.type==='keydown'&&e.target?.closest?.('input,textarea,select'))return;if(e.type==='blur'?e.target===window:e.key==='Alt')for(const frame of previewFrames(this.root,FRAME+' '))frame.contentWindow?.postMessage({kind:'exact-design:alt',down:e.type==='keydown'},'*');};
    for(const type of ['keydown','keyup','blur'])addEventListener(type,this.alt,true);
    root.addEventListener('load',this.loaded,true);
    this.update();this.zoomChanged();
  }
  update(){
    if(typeof SharedWorker!=='function')return;
    const origins=new Set();
    for(const frame of previewFrames(this.root)){
      let url;try{url=new URL(frame.src);}catch{continue;}
      if(url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname)&&url.searchParams.get('__ed_events')==='project-v2')origins.add(url.origin);
    }
    for(const [origin,frame]of this.frames)if(!origins.has(origin)){frame.remove();this.frames.delete(origin);}
    for(const origin of origins)if(!this.frames.has(origin)){
      const frame=document.createElement('iframe');
      frame.hidden=true;frame.setAttribute('aria-hidden','true');frame.tabIndex=-1;
      frame.src=origin+'/__exact_design/engine';frame.title='Project data runtime';
      document.documentElement.append(frame);this.frames.set(origin,frame);
    }
  }
  zoomChanged(){
    const zoom=parseFloat(this.root.querySelector(FRAME)?.style.scale);
    if(Number.isFinite(zoom)&&zoom!==this.lastZoom){const known=Number.isFinite(this.lastZoom);this.lastZoom=zoom;if(known)this.hold(zoom);}
    // The hold timer runs from the first zoom step until the zoom has rested, and calls back here when it ends.
    const moving=!!this.holdTimer;
    this.lowDetail=detailTier(this.lowDetail,zoom,moving);
    const settled=settleZoom(this.peak,zoom,moving);this.peak=settled.peak;
    if(settled.settle)for(const frame of previewFrames(this.root,FRAME+' '))frame.contentWindow?.postMessage({kind:SETTLE},'*');
    // Preview effects: hidden blur drops backdrop filters at every zoom, hidden animations hold still.
    const still=this.root.dataset.previewAnimations==='off',flat=this.root.dataset.previewBlur==='off';
    // Plan view and regions keep their lines and labels at screen size, so previews also get the zoom.
    const plan=this.root.dataset.planView==='on',scale=Number.isFinite(zoom)&&zoom>0?zoom:this.sent.zoom;
    // The studio's own theme pins this page; the screens' theme is pinned inside each canvas preview.
    const studioTheme=this.root.dataset.studioTheme,pinned=studioTheme==='light'||studioTheme==='dark'?studioTheme:'';
    pinScheme(document,pinned);
    const screen=this.root.dataset.screenTheme,scheme=screen==='light'||screen==='dark'?screen:'';
    const next={flat,still,plan,planBoxes:this.root.dataset.planBoxes==='on',planText:this.root.dataset.planText==='on',scheme};
    // A setting reaches every preview at once. So does the zoom, where every preview draws with it or it rests.
    if(Object.keys(next).some(key=>next[key]!==this.sent[key])||(scale!==this.sent.zoom&&zoomAudience(plan,moving)==='all')){
      this.sent={...next,zoom:scale};this.stepped=scale;
      for(const frame of previewFrames(this.root,FRAME+' '))this.detail(frame);
    }else if(scale!==this.stepped){
      // Other style changes arrive between zoom steps; a step is relayed once.
      this.stepped=scale;
      for(const frame of this.regions){if(frame.isConnected)this.detail(frame,scale);else this.regions.delete(frame);}
    }
    if(!moving)this.spread();
  }
  // A level change restyles a whole preview, so the previews switch one per frame, and only while the zoom rests.
  // A gesture that begins meanwhile pauses the rest until it settles, at the level that then applies.
  spread(){
    if(this.spreading)return;
    const step=()=>{
      this.spreading=0;if(this.holdTimer)return;
      let switched=false;
      for(const frame of previewFrames(this.root,FRAME+' ')){
        // A preview that has heard nothing shows full detail.
        if((this.tiers.get(frame)??false)===this.lowDetail)continue;
        if(switched){this.spreading=requestAnimationFrame(step);return;}
        this.tiers.set(frame,this.lowDetail);this.detail(frame);switched=true;
      }
    };
    step();
  }
  // Each zoom step extends the hold. Entering it draws the previews once at the current zoom.
  hold(zoom){
    if(!this.holdTimer){this.raster=zoom;if(!this.releasing)document.head.append(this.holdStyle);}
    clearTimeout(this.holdTimer);
    this.holdTimer=setTimeout(()=>{this.holdTimer=0;this.holdStyle.remove();this.zoomChanged();},HOLD_MS);
    this.raster=heldRaster(this.raster,zoom);
    if(oversized(this.raster,zoom)&&!this.releasing){this.raster=zoom;this.release();}
  }
  // Ending the animation for one drawn frame lets Chrome pick the texture scale again mid-gesture.
  release(){
    this.releasing=true;this.holdStyle.remove();
    requestAnimationFrame(()=>requestAnimationFrame(()=>{this.releasing=false;if(this.holdTimer)document.head.append(this.holdStyle);}));
  }
  detail(frame,zoom=this.sent.zoom){
    if(!this.tiers.has(frame))this.tiers.set(frame,this.lowDetail);
    const low=this.tiers.get(frame),{flat,...sent}=this.sent,parked=previewHost(frame).closest('[data-parked]')?.dataset.parked==='on';
    // Low detail drops backdrop filters and parks looping animations; hidden blur drops the filters at every zoom.
    // A frame the size filter parks is not drawn, so its looping animations wait too.
    frame.contentWindow?.postMessage({kind:DETAIL,...sent,zoom,low:flat||low,paused:low||parked},'*');
  }
  close(){for(const type of ['keydown','keyup','blur'])removeEventListener(type,this.alt,true);removeEventListener('message',this.region);cancelAnimationFrame(this.spreading);this.stopNavigation();this.stopRegions();this.stopMenus();this.stopTooltips();this.stopNumberFields();this.observer.disconnect();this.zoom.disconnect();pinScheme(document,'');this.root.removeEventListener('load',this.loaded,true);this.paintStyle.remove();clearTimeout(this.holdTimer);this.holdStyle.remove();for(const frame of this.frames.values())frame.remove();this.frames.clear();}
}
export function element(context){
  if(context.hatch==='preview-engines'&&!hosts.has(context.element))hosts.set(context.element,new PreviewEngines(context.element));
}
export function elementEnded(context){hosts.get(context.element)?.close();hosts.delete(context.element);}
