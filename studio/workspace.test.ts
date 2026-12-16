import { test, expect } from 'bun:test';
import { WorkspaceEditor, loadWorkspace } from './workspace';
import { resolveDevices, devices, kindOfWidth } from './devices';
import { initial } from './model';
test('old documents migrate without losing edits',()=>{ const d=initial();d.layers[0].text='Saved';const w=loadWorkspace(d);expect(w.screens[0].layers[0].text).toBe('Saved');expect(loadWorkspace(w)).toEqual(w); });
test('variants share content but retain independent geometry',()=>{const e=new WorkspaceEditor();e.addView('Phone');expect(e.document.screens.length).toBe(1);expect(e.view.width).toBe(390);e.selected='title';e.property('text','Shared');e.select('view-1');expect(e.screen.layers[0].text).toBe('Shared');expect(e.view.width).toBe(720);});
test('duplicated screens are independent and undo restores deleted frames',()=>{const e=new WorkspaceEditor();e.addView('',true,true);e.selected='title';e.property('text','Copy');expect(e.document.screens[0].layers[0].text).not.toBe('Copy');e.select(e.active);e.remove();expect(e.document.views.length).toBe(1);e.undo();expect(e.document.views.length).toBe(2);expect(loadWorkspace(e.document)).toEqual(e.document);});
test('hit testing converts canvas coordinates and respects frame clipping',()=>{const e=new WorkspaceEditor();e.addView('Phone');const v=e.view;e.hit(v.x+90,230);expect(e.selected).toBe('card-title');e.hit(v.x+400,230);expect(e.selected).toBe('');e.hit(v.x+10,-10);expect(e.selected).toBe(v.id);e.move(30,40);expect(e.view.x).toBe(830);expect(e.screen.layers[0].x).toBe(56);});
test('frame resize is one undo step and cannot delete final frame',()=>{const e=new WorkspaceEditor();e.select(e.active);e.move(-900,-900,true);expect(e.view.width).toBe(100);e.undo();expect(e.view.width).toBe(720);e.remove();expect(e.document.views.length).toBe(1);});
test('invalid references and viewport geometry are rejected',()=>{const e=new WorkspaceEditor();e.document.views[0].screenId='missing';expect(()=>loadWorkspace(e.document)).toThrow();e.document.views[0].screenId='screen-1';e.document.views[0].width=Infinity;expect(()=>loadWorkspace(e.document)).toThrow();});

test('fill widths resolve independently and resizing updates the shared right inset',()=>{
  const e=new WorkspaceEditor(); e.addView('Phone'); e.selected='card';
  expect(e.target?.width).toBe(278);
  e.move(20,0,true); expect(e.target?.width).toBe(298);
  e.select('view-1'); e.selected='card'; expect(e.target?.width).toBe(628);
  e.undo(); expect(e.target?.width).toBe(608);
});
test('switching width mode preserves visible geometry and undo restores the constraint',()=>{
  const e=new WorkspaceEditor(); e.addView('Phone'); e.selected='card';
  e.property('widthMode','fixed'); expect(e.target?.width).toBe(278);
  e.select('view-1'); e.selected='card'; expect(e.target?.width).toBe(278);
  e.undo(); expect(e.target?.width).toBe(608);
  e.property('width','500'); expect(e.target?.width).toBe(500);
  e.select('view-2'); e.selected='card'; expect(e.target?.width).toBe(170);
});
test('old layers stay fixed and invalid constraints are rejected without mutating input',()=>{
  const d=initial(); const old=JSON.parse(JSON.stringify(d)); delete old.layers[0].widthMode; delete old.layers[0].right;
  expect(loadWorkspace(old).screens[0].layers[0].widthMode).toBe('fixed'); expect(old.layers[0].widthMode).toBeUndefined();
  d.layers[0].right=NaN; expect(()=>loadWorkspace(d)).toThrow();
});
test('responsive export retains width rules instead of baking the active viewport',()=>{
  const e=new WorkspaceEditor(); const code=e.code(); expect(code).toContain('calc(100% - 112px)');
  e.addView('Phone'); expect(e.code()).toContain('calc(100% - 112px)'); expect(e.code()).toContain('white-space="pre-wrap"');
});

test('live sources are shared across variants and copied with independent screens',()=>{
  const e=new WorkspaceEditor(); e.select(e.active); e.property('source','http://localhost:5174/settings');
  e.addView('Phone'); expect(e.screen.source).toBe('http://localhost:5174/settings'); expect(e.layers).toEqual([]);
  e.addView('',true,true); e.property('source','http://localhost:5174/profile');
  expect(e.document.screens[0].source).toBe('http://localhost:5174/settings');
  expect(loadWorkspace(e.document).screens[1].source).toBe('http://localhost:5174/profile');
  e.undo(); expect(e.screen.source).toBe('http://localhost:5174/settings');
  e.property('source',''); expect(e.layers.length).toBe(6);
});
test('invalid preview URL schemes are rejected',()=>{
  const e=new WorkspaceEditor(); e.select(e.active); e.property('source','javascript:alert(1)'); expect(e.screen.source).toBe('');
  e.document.screens[0].source='data:text/html,bad'; expect(()=>loadWorkspace(e.document)).toThrow();
});
test('device sets add every missing size to a screen in one undo step',()=>{
  const e=new WorkspaceEditor();e.connectProject('Ember','http://127.0.0.1:5174');e.addScreen('Today','/','Phone',true);
  e.addViews('Core');const today=e.document.views.filter(v=>v.screenId===e.screen.id);
  expect(today.map(v=>v.name)).toEqual(['Phone','Tablet','Desktop']);
  e.addViews('Core');expect(e.document.views.filter(v=>v.screenId===e.screen.id).length).toBe(3);
  e.undo();expect(e.document.views.filter(v=>v.screenId===e.screen.id).length).toBe(1);
  e.addView('iPad mini');expect([e.view.width,e.view.height]).toEqual([744,1133]);
  expect(loadWorkspace(e.document)).toEqual(e.document);
});
test('adding many screens lays out one row each and rejects duplicates, parameters and overflow',()=>{
  const e=new WorkspaceEditor();expect(()=>e.addScreens([{name:'Today',route:'/'}],'Core',true)).toThrow('Connect a project');
  e.connectProject('Ember','http://127.0.0.1:5174');
  e.addScreens([{name:'Today',route:'/'},{name:'Diary',route:'/diary'}],'Every size',true);
  expect(e.document.screens.length).toBe(3);expect(e.document.views.length).toBe(27);
  const diary=e.document.screens.find(s=>s.route==='/diary')!,row=e.document.views.filter(v=>v.screenId===diary.id);
  expect(row.map(v=>v.width)).toEqual([...row.map(v=>v.width)].sort((a,b)=>a-b));expect(new Set(row.map(v=>v.y)).size).toBe(1);
  expect(row[1].x).toBe(row[0].width+80);
  e.undo();expect(e.document.screens.length).toBe(1);
  expect(()=>e.addScreens([{name:'A',route:'/a'},{name:'B',route:'/a'}],'Core',true)).toThrow('already');
  expect(()=>e.addScreens([{name:'Note',route:'/note/:id'}],'Core',true)).toThrow('route parameters');
  expect(()=>e.addScreens(Array.from({length:20},(_,i)=>({name:`S${i}`,route:`/s${i}`})),'Every size',true)).toThrow('holds 200');
  expect(e.document.screens.length).toBe(1);
});
test('tidy up stacks one row per screen using displayed content heights',()=>{
  const e=new WorkspaceEditor();e.connectProject('Ember','http://127.0.0.1:5174');
  e.addScreens([{name:'Today',route:'/'},{name:'Diary',route:'/diary'}],'Core',true);
  const today=e.document.views.find(v=>v.name==='Phone'&&e.document.screens.find(s=>s.id===v.screenId)?.route==='/')!;
  e.contentSizes.set(today.id,{source:'http://127.0.0.1:5174/',width:today.width,viewportHeight:today.height,height:2400});
  e.arrange();
  const rows=e.document.screens.map(s=>e.document.views.filter(v=>v.screenId===s.id));
  const todayRow=rows[1],diaryRow=rows[2];
  expect(diaryRow[0].y).toBe(todayRow[0].y+2400+80);expect(todayRow.map(v=>v.x)).toEqual([0,470,1318]);
  e.undo();expect(e.document.screens.length).toBe(3);
});
test('a collage tidy packs screens into columns and keeps the frames of a screen side by side',()=>{
  const e=new WorkspaceEditor();e.connectProject('Ember','http://127.0.0.1:5174');
  e.addScreens(Array.from({length:8},(_,i)=>({name:`S${i}`,route:`/s${i}`})),'Core',true);
  e.arrange(false,true);
  const rows=e.document.screens.map(s=>e.document.views.filter(v=>v.screenId===s.id)).filter(r=>r.length);
  for(const row of rows.filter(r=>r.length>1)){expect(new Set(row.map(v=>v.y)).size).toBe(1);expect(row[1].x).toBe(row[0].x+row[0].width+80);}
  const columns=new Set(rows.map(r=>r[0].x));expect(columns.size).toBeGreaterThan(1);
  const boxes=e.document.views.map(v=>({l:v.x,t:v.y,r:v.x+v.width,b:v.y+v.height}));
  expect(boxes.some((a,i)=>boxes.some((b,j)=>i<j&&a.l<b.r&&b.l<a.r&&a.t<b.b&&b.t<a.b))).toBe(false);
  const wide=Math.max(...boxes.map(b=>b.r))-Math.min(...boxes.map(b=>b.l)),high=Math.max(...boxes.map(b=>b.b))-Math.min(...boxes.map(b=>b.t));
  expect(wide/high).toBeGreaterThan(1);expect(wide/high).toBeLessThan(2.6);
  e.undo();expect(new Set(e.document.views.map(v=>v.x)).size).toBe(3);
});
// Rows of a tidied workspace, as displayed: each screen's frames, its first frame's position, and whether any two frames overlap.
const tidied=(e:WorkspaceEditor)=>{
  const frames=e.frames,rows=e.document.screens.map(s=>frames.filter(v=>v.screenId===s.id).sort((a,b)=>a.x-b.x)).filter(r=>r.length);
  const boxes=frames.map(v=>({l:v.x,t:v.y,r:v.x+v.width,b:v.y+v.height}));
  return {rows,overlap:boxes.some((a,i)=>boxes.some((b,j)=>i<j&&a.l<b.r&&b.l<a.r&&a.t<b.b&&b.t<a.b)),columns:new Set(rows.map(r=>r[0].x)).size};
};
const sideBySide=(rows:ReturnType<typeof tidied>['rows'])=>{for(const row of rows){expect(new Set(row.map(v=>v.y)).size).toBe(1);for(let i=1;i<row.length;i++)expect(row[i].x).toBe(row[i-1].x+row[i-1].width+80);}};
test('switching between single column and collage keeps viewports together with uneven content heights, and each switch undoes in one step',()=>{
  const e=new WorkspaceEditor();e.connectProject('Ember','http://127.0.0.1:5174');
  e.addScreens(Array.from({length:6},(_,i)=>({name:`S${i}`,route:`/s${i}`})),'Core',true);
  // Uneven loaded heights: a long feed, a medium page, and the rest at their device height.
  const phone=(route:string)=>e.document.views.find(v=>v.name==='Phone'&&e.document.screens.find(s=>s.id===v.screenId)?.route===route)!;
  for(const [route,height] of [['/s1',3200],['/s4',1500]] as const){const v=phone(route);e.contentSizes.set(v.id,{source:`http://127.0.0.1:5174${route}`,width:v.width,viewportHeight:v.height,height});}
  const start=JSON.stringify(e.document.views),depth=e.past.length;
  e.arrange(false,true);
  const collage=tidied(e);expect(collage.overlap).toBe(false);expect(collage.columns).toBeGreaterThan(1);sideBySide(collage.rows);
  const collageViews=JSON.stringify(e.document.views);
  e.arrange(false,false);
  const column=tidied(e);expect(column.overlap).toBe(false);expect(column.columns).toBe(1);sideBySide(column.rows);
  // Each row starts below the tallest displayed frame of the row above it.
  for(let i=1;i<column.rows.length;i++)expect(column.rows[i][0].y).toBe(column.rows[i-1][0].y+Math.max(...column.rows[i-1].map(v=>v.height))+80);
  expect(e.past.length).toBe(depth+2);
  e.undo();expect(JSON.stringify(e.document.views)).toBe(collageViews);
  e.undo();expect(JSON.stringify(e.document.views)).toBe(start);
  e.redo();expect(JSON.stringify(e.document.views)).toBe(collageViews);
  e.redo();expect(tidied(e).columns).toBe(1);
  // Tidying again in the same layout changes nothing and adds no undo step.
  e.arrange(false,false);expect(e.past.length).toBe(depth+2);
});
test('a collage settles to late content heights into the bulk add, so one undo removes both',()=>{
  const e=new WorkspaceEditor();e.connectProject('Ember','http://127.0.0.1:5174');
  e.addScreens(Array.from({length:6},(_,i)=>({name:`S${i}`,route:`/s${i}`})),'Core',true);
  const depth=e.past.length,v=e.document.views.find(v=>v.name==='Phone'&&e.document.screens.find(s=>s.id===v.screenId)?.route==='/s0')!;
  expect(e.arrange(true,true)).toBe(true);expect(e.past.length).toBe(depth);
  e.contentSizes.set(v.id,{source:'http://127.0.0.1:5174/s0',width:v.width,viewportHeight:v.height,height:4000});
  expect(e.arrange(true,true)).toBe(false);expect(e.past.length).toBe(depth);
  const settled=tidied(e);expect(settled.overlap).toBe(false);expect(settled.columns).toBeGreaterThan(1);sideBySide(settled.rows);
  const views=JSON.stringify(e.document.views);
  e.undo();expect(e.document.screens.length).toBe(1);
  e.redo();expect(JSON.stringify(e.document.views)).toBe(views);
});
test('choosing a layout settles late measurements into the choice, so one undo restores the previous layout',()=>{
  const e=new WorkspaceEditor();e.connectProject('Ember','http://127.0.0.1:5174');
  e.addScreens(Array.from({length:9},(_,i)=>({name:`S${i}`,route:`/s${i}`})),'Phone',true);
  e.select(e.document.views[0].id);e.property('name','Start');
  const column=JSON.stringify(e.document.views),depth=e.past.length;
  e.arrange(false,true);expect(e.past.length).toBe(depth+1);
  const v=e.document.views.find(v=>e.document.screens.find(s=>s.id===v.screenId)?.route==='/s3')!;
  e.contentSizes.set(v.id,{source:'http://127.0.0.1:5174/s3',width:v.width,viewportHeight:v.height,height:4000});
  expect(tidied(e).overlap).toBe(false);
  expect(e.arrange(true,true)).toBe(false);expect(e.past.length).toBe(depth+1);
  const settled=tidied(e);expect(settled.overlap).toBe(false);expect(settled.columns).toBeGreaterThan(1);
  const views=JSON.stringify(e.document.views);
  e.undo();expect(JSON.stringify(e.document.views)).toBe(column);
  // After an undo, a stale automatic pass cannot overwrite the restored layout.
  e.redo();expect(JSON.stringify(e.document.views)).toBe(views);
  e.undo();expect(e.arrange(true,true)).toBe(false);expect(e.past.length).toBe(depth);expect(JSON.stringify(e.document.views)).toBe(column);
});
test('a single-screen add ends the earlier settling window instead of owning it',()=>{
  const e=new WorkspaceEditor();e.connectProject('Ember','http://127.0.0.1:5174');
  e.addScreens(Array.from({length:9},(_,i)=>({name:`S${i}`,route:`/s${i}`})),'Phone',true);
  e.select(e.document.views[0].id);e.property('name','Start');
  e.arrange(false,true);
  e.addScreen('Blank','','Phone',false);const added=e.past.length,screens=e.document.screens.length;
  const v=e.document.views.find(v=>e.document.screens.find(s=>s.id===v.screenId)?.route==='/s3')!;
  e.contentSizes.set(v.id,{source:'http://127.0.0.1:5174/s3',width:v.width,viewportHeight:v.height,height:4000});
  // Measurements update the arrangement without adding another undo step.
  expect(e.arrange(true,true)).toBe(false);expect(e.past.length).toBe(added);expect(tidied(e).overlap).toBe(false);
  e.undo();expect(e.document.screens.length).toBe(screens-1);e.redo();
  // A screen added with a device set opens its own window and owns the tidy that follows.
  e.addScreen('Set','','Core',false);const owned=e.past.length;
  expect(e.arrange(true,true)).toBe(false);expect(e.past.length).toBe(owned);
  e.undo();expect(e.document.screens.length).toBe(screens);
});
test('device-set additions record their automatic collage in the add undo step',()=>{
  for(const add of [(e:WorkspaceEditor)=>e.addScreen('Set','','Core',false),(e:WorkspaceEditor)=>e.addViews('Every size')]){
    const e=new WorkspaceEditor(),before=JSON.stringify(e.document);
    add(e);const depth=e.past.length;
    expect(e.arrange(true,true)).toBe(true);expect(e.past.length).toBe(depth);
    expect(e.document.arrangedCollage).toBe(true);expect(tidied(e).overlap).toBe(false);
    e.undo();expect(JSON.stringify(e.document)).toBe(before);
    expect(e.arrange(true,true)).toBe(false);expect(JSON.stringify(e.document)).toBe(before);
    e.redo();expect(e.document.arrangedCollage).toBe(true);
  }
});
test('both layouts keep hidden screens below the visible rows, without a gap',()=>{
  for(const collage of [false,true]) {
    const e=new WorkspaceEditor();e.connectProject('Ember','http://127.0.0.1:5174');
    e.addScreens([{name:'Today',route:'/'},{name:'Diary',route:'/diary'},{name:'Profile',route:'/profile'}],'Core',true);
    const screen=(route:string)=>e.document.screens.find(s=>s.route===route)!;
    e.setHidden(screen('/diary').id,true);
    // A screen with one hidden viewport stays in place; its hidden frame keeps its slot in the row.
    const profilePhone=e.document.views.find(v=>v.screenId===screen('/profile').id&&v.name==='Phone')!;e.setHidden(profilePhone.id,true);
    e.arrange(false,collage);
    const {rows,overlap}=tidied(e);expect(overlap).toBe(false);sideBySide(rows);
    const row=(route:string)=>rows.find(r=>r[0].screenId===screen(route).id)!,bottom=(r:typeof rows[number])=>r[0].y+Math.max(...r.map(v=>v.height));
    const visible=rows.filter(r=>r[0].screenId!==screen('/diary').id);
    expect(row('/diary')[0].y).toBe(Math.max(...visible.map(bottom))+80);
    expect(row('/diary')[0].x).toBe(Math.min(...rows.map(r=>r[0].x)));
    if(!collage)expect(row('/profile')[0].y).toBe(bottom(row('/'))+80);
    expect(row('/profile').length).toBe(3);
  }
});
test('automatic layout joins a bulk add, while later measurements and stale passes leave undo alone',()=>{
  const e=new WorkspaceEditor();e.connectProject('Ember','http://127.0.0.1:5174');
  e.addScreens([{name:'Today',route:'/'},{name:'Diary',route:'/diary'}],'Core',true);
  const depth=e.past.length,phone=e.document.views.find(v=>v.name==='Phone'&&e.document.screens.find(s=>s.id===v.screenId)?.route==='/')!;
  // A click before the first automatic choice keeps the bulk add's undo ownership.
  e.hit(phone.x+10,phone.y-10);e.move(0,0);
  expect(e.arrange(true)).toBe(true);expect(e.past.length).toBe(depth);
  const saved=JSON.stringify(e.document);
  for(const height of [2000,3000]){
    e.contentSizes.set(phone.id,{source:'http://127.0.0.1:5174/',width:phone.width,viewportHeight:phone.height,height});
    expect(e.arrange(true)).toBe(false);expect(e.past.length).toBe(depth);
    expect(JSON.stringify(e.document)).toBe(saved);
    const diary=e.frames.find(v=>v.name==='Phone'&&e.document.screens.find(s=>s.id===v.screenId)?.route==='/diary')!;
    expect(diary.y).toBe(e.frames.find(v=>v.id===phone.id)!.y+height+80);
  }
  e.undo();expect(e.document.screens.length).toBe(1);e.redo();
  e.select(phone.id);e.move(30,20);const manual=JSON.stringify(e.document),edited=e.past.length;
  expect(e.document.arranged).toBeUndefined();
  expect(e.arrange(true,true)).toBe(false);expect(e.past.length).toBe(edited);expect(JSON.stringify(e.document)).toBe(manual);
  e.undo();expect(e.document.arranged).toBe(true);expect(tidied(e).overlap).toBe(false);
});
test('collage stays separated as content grows and restores its layout after reload',()=>{
  const e=new WorkspaceEditor();e.connectProject('Ember','http://127.0.0.1:5174');
  e.addScreens(Array.from({length:8},(_,i)=>({name:`S${i}`,route:`/s${i}`})),'Core',true);
  e.arrange(false,true);
  const saved=JSON.stringify(e.document),depth=e.past.length;
  const phone=e.document.views.find(v=>v.name==='Phone'&&e.document.screens.find(s=>s.id===v.screenId)?.route==='/s0')!;
  e.contentSizes.set(phone.id,{source:'http://127.0.0.1:5174/s0',width:phone.width,viewportHeight:phone.height,height:3200});
  const frames=e.frames,boxes=frames.map(v=>({l:v.x,t:v.y,r:v.x+v.width,b:v.y+v.height}));
  expect(boxes.some((a,i)=>boxes.some((b,j)=>i<j&&a.l<b.r&&b.l<a.r&&a.t<b.b&&b.t<a.b))).toBe(false);
  expect(JSON.stringify(e.document)).toBe(saved);expect(e.past.length).toBe(depth);
  const restored=new WorkspaceEditor();restored.document=loadWorkspace(JSON.parse(saved));restored.contentSizes=e.contentSizes;
  expect(restored.frames).toEqual(frames);expect(restored.document.arrangedCollage).toBe(true);
  e.arrange(false,false);expect(e.document.arrangedCollage).toBe(false);
  e.undo();expect(e.document.arrangedCollage).toBe(true);expect(e.frames).toEqual(frames);
});
test('tidy records one layout choice while later measurements stay out of undo and storage',()=>{

  const e=new WorkspaceEditor();e.connectProject('Ember','http://127.0.0.1:5174');
  e.addScreens([{name:'Today',route:'/'},{name:'Diary',route:'/diary'}],'Core',true);
  const depth=e.past.length,phone=e.document.views.find(v=>v.name==='Phone'&&e.document.screens.find(s=>s.id===v.screenId)?.route==='/')!;
  e.arrange();expect(e.past.length).toBe(depth+1);
  const saved=JSON.stringify(e.document);
  for(const height of [2000,3000]){
    e.contentSizes.set(phone.id,{source:'http://127.0.0.1:5174/',width:phone.width,viewportHeight:phone.height,height});
    e.arrange(true);expect(e.past.length).toBe(depth+1);
    expect(JSON.stringify(e.document)).toBe(saved);
    const diary=e.frames.find(v=>v.name==='Phone'&&e.document.screens.find(s=>s.id===v.screenId)?.route==='/diary')!;
    expect(diary.y).toBe(phone.y+height+80);
  }
  e.undo();expect(e.document.arranged).toBeUndefined();expect(e.past.length).toBe(depth);
});
test('project setup connects, adds missing routes once, replaces the untouched starter, and undoes in one step',()=>{
  const e=new WorkspaceEditor();expect(e.isPristine()).toBe(true);
  const routes=[{name:'Today',route:'/'},{name:'Diary',route:'/diary'},{name:'Note',route:'/note/:id'}];
  expect(e.setupProject('Ember','http://127.0.0.1:5174',routes,'Core')).toBe(2);
  expect(e.document.project).toEqual({name:'Ember',url:'http://127.0.0.1:5174',identity:''});
  expect(e.document.screens.map(s=>s.name)).toEqual(['Today','Diary']);expect(e.document.views.length).toBe(6);
  expect(e.document.views.some(v=>v.id===e.active)).toBe(true);
  e.setupProject('Ember','http://127.0.0.1:5174',routes,'Core');expect(e.document.views.length).toBe(6);expect(e.past.length).toBe(1);
  e.undo();expect(e.isPristine()).toBe(true);
  // An edited starter stays.
  e.selected='title';e.property('text','Mine');e.setupProject('Ember','http://127.0.0.1:5174',routes,'Phone');
  expect(e.document.screens.map(s=>s.name)).toEqual(['Home','Today','Diary']);
});

test('project setup lays the screens it hides below the visible ones, and the tidy that follows settles into its undo step',()=>{
  const e=new WorkspaceEditor();
  const routes=[{name:'Today',route:'/'},{name:'Welcome',route:'/welcome'},{name:'Diary',route:'/diary'},{name:'Profile',route:'/profile'}];
  e.setupProject('Ember','http://127.0.0.1:5174',routes,'Core',['Welcome','/profile']);
  expect(e.document.screens.map(s=>s.name)).toEqual(['Today','Welcome','Diary','Profile']);
  const top=(name:string)=>e.document.views.find(v=>v.screenId===e.document.screens.find(s=>s.name===name)!.id)!.y;
  expect(top('Welcome')).toBeLessThan(top('Profile'));expect(top('Profile')).toBeLessThan(top('Today'));expect(top('Today')).toBeLessThan(top('Diary'));
  expect(e.isShown(e.active)).toBe(true);
  const before=JSON.stringify(e.document.views);
  expect(e.arrange(true)).toBe(false);expect(e.past.length).toBe(1);expect(JSON.stringify(e.document.views)).toBe(before);
  e.undo();expect(e.isPristine()).toBe(true);
  // A collage after setup settles into the setup's undo step too.
  e.setupProject('Ember','http://127.0.0.1:5174',routes,'Core',['Welcome','/diary','/profile']);
  expect(e.arrange(true,true)).toBe(true);expect(e.past.length).toBe(1);
  const collage=tidied(e);expect(collage.overlap).toBe(false);expect(collage.columns).toBeGreaterThan(1);
  e.undo();expect(e.isPristine()).toBe(true);
});
test('a second setup link that only changes visibility settles its reorder into the same undo step',()=>{
  const e=new WorkspaceEditor();
  const routes=[{name:'Today',route:'/'},{name:'Welcome',route:'/welcome'},{name:'Diary',route:'/diary'},{name:'Profile',route:'/profile'}];
  e.setupProject('Ember','http://127.0.0.1:5174',routes,'Core');
  const views=JSON.stringify(e.document.views),depth=e.past.length;
  // Every screen exists, so this setup adds nothing: it only hides all but a later screen.
  e.setupProject('Ember','http://127.0.0.1:5174',routes,'Core',['/profile']);
  expect(e.past.length).toBe(depth+1);
  for(const collage of [false,true]){expect(e.arrange(true,collage)).toBe(collage);expect(e.past.length).toBe(depth+1);}
  const profile=tidied(e).rows.find(r=>e.document.screens.find(s=>s.id===r[0].screenId)!.route==='/profile')!;
  expect(profile[0].y).toBe(Math.min(...e.document.views.map(v=>v.y)));
  e.undo();expect(e.document.screens.every(s=>!s.hidden)).toBe(true);expect(JSON.stringify(e.document.views)).toBe(views);
});
test('project setup with a show list adds every route but leaves only the listed screens visible, in one undo step',()=>{
  const e=new WorkspaceEditor();
  const routes=[{name:'Today',route:'/'},{name:'Welcome',route:'/welcome'},{name:'Diary',route:'/diary'},{name:'Profile',route:'/profile'}];
  expect(e.setupProject('Ember','http://127.0.0.1:5174',routes,'Core',['today',' /welcome ',''])).toBe(4);
  expect(e.document.screens.filter(s=>!s.hidden).map(s=>s.name)).toEqual(['Today','Welcome']);
  expect(e.shownFrames.length).toBe(6);expect(e.isShown(e.active)).toBe(true);expect(e.past.length).toBe(1);
  // Running it again with a new list re-applies visibility to existing screens, including a screen whose viewports were all hidden.
  for(const v of e.document.views.filter(v=>v.screenId===e.document.screens[2].id)) v.hidden=true;
  e.setupProject('Ember','http://127.0.0.1:5174',routes,'Core',['Diary']);
  expect(e.document.screens.filter(s=>!s.hidden).map(s=>s.name)).toEqual(['Diary']);
  expect(e.shownFrames.length).toBe(3);expect(e.isShown(e.active)).toBe(true);
  // A list that matches nothing leaves visibility alone, so the canvas never starts empty.
  e.setupProject('Ember','http://127.0.0.1:5174',routes,'Core',['Nope']);
  expect(e.shownFrames.length).toBe(3);
  e.undo();e.undo();expect(e.isPristine()).toBe(true);
});

test('hiding screens and viewports removes them from the canvas, hit testing and snapping, and undoes',()=>{
  const e=new WorkspaceEditor(); e.addView('Phone'); e.addView('',true);
  const [first,phone,other]=e.document.views;
  expect(e.setHidden(phone.id,true)).toBe(true);
  expect(e.shownFrames.map(v=>v.id)).toEqual([first.id,other.id]);
  e.hit(phone.x+10,phone.y+10); expect(e.selected).not.toBe(phone.id);
  expect(e.setHidden('screen-1',true)).toBe(true);
  expect(e.shownFrames.map(v=>v.id)).toEqual([other.id]);
  expect(loadWorkspace(e.document)).toEqual(e.document);
  // Showing the screen keeps the viewport that was hidden on its own.
  e.setHidden('screen-1',false); expect(e.shownFrames.map(v=>v.id)).toEqual([first.id,other.id]);
  e.undo(); e.undo(); e.undo(); expect(e.shownFrames.length).toBe(3);
});
test('showing a viewport inside a hidden screen shows only that viewport',()=>{
  const e=new WorkspaceEditor(); e.addView('Phone'); const [first,phone]=e.document.views;
  e.setHidden('screen-1',true); e.setHidden(phone.id,false);
  expect(e.shownFrames.map(v=>v.id)).toEqual([phone.id]);
  expect(e.document.screens[0].hidden).toBeUndefined();
  expect(e.document.views.find(v=>v.id===first.id)!.hidden).toBe(true);
  // Showing a screen whose viewports are all hidden shows them all.
  e.setHidden(phone.id,true); e.setHidden('screen-1',false); expect(e.shownFrames.length).toBe(2);
});
test('invalid visibility flags are rejected',()=>{const e=new WorkspaceEditor();(e.document.views[0] as any).hidden='yes';expect(()=>loadWorkspace(e.document)).toThrow();});

test('native devices are not viewport presets',()=>{
  const e=new WorkspaceEditor();e.setupProject('App','http://127.0.0.1:5176',[{name:'Home',route:'/'}],'Native iOS');
  expect(e.document.views.every(v=>!('platform' in v))).toBe(true);
  expect(resolveDevices('Every size').some(d=>d.name.startsWith('Native'))).toBe(false);
  e.addView('Native iPhone 17');expect(e.view.name).not.toBe('Native iPhone 17');expect('platform' in e.view).toBe(false);
});
test('saved native canvas frames load as editable web frames of the same size',()=>{
  const e=new WorkspaceEditor();e.setupProject('App','http://127.0.0.1:5176',[{name:'Home',route:'/'}],'Phone');
  const saved=structuredClone(e.document) as any;Object.assign(saved.views[0],{name:'Native iPhone 17',width:402,height:874,platform:'ios',heightMode:'fixed'});
  const view=loadWorkspace(saved).views[0]!;
  expect('platform' in view).toBe(false);expect(view).toMatchObject({name:'iPhone 17',width:402,height:874,heightMode:'fixed'});
  expect(loadWorkspace(structuredClone(loadWorkspace(saved)))).toEqual(loadWorkspace(saved));
});

const ember=()=>{
  const e=new WorkspaceEditor();e.connectProject('Ember','http://127.0.0.1:5174');
  e.addScreens([{name:'Today',route:'/'},{name:'Diary',route:'/diary'},{name:'Profile',route:'/profile'},{name:'Welcome',route:'/welcome'}],'Core',true);
  e.change(d=>{d.views=d.views.filter(v=>v.screenId!=='screen-1');d.screens=d.screens.filter(s=>s.id!=='screen-1');});e.reconcile();
  return e;
};
/** Positions measured from the workspace's top-left frame, since the rows start below the removed starter screen. */
const placed=(e:WorkspaceEditor)=>{const all=e.frames,x0=Math.min(...all.map(v=>v.x)),y0=Math.min(...all.map(v=>v.y));return e.shownFrames.map(v=>[v.x-x0,v.y-y0]);};
const apart=(frames:{x:number;y:number;width:number;height:number}[])=>frames.every((a,i)=>frames.every((b,j)=>i>=j||a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y));
test('every preset falls in the width range of its device kind',()=>{
  for(const d of devices)expect(kindOfWidth(d.width)).toBe(d.kind);
  expect([599,600,1199,1200].map(kindOfWidth)).toEqual(['phone','tablet','tablet','desktop']);
});
test('a size filter shows one device kind on the canvas without adding an undo step',()=>{
  const e=ember(),depth=e.past.length,views=JSON.stringify(e.document.views);
  expect(e.setFilter('phone')).toBe(true);
  expect(e.shownFrames.map(v=>v.name)).toEqual(['Phone','Phone','Phone','Phone']);
  expect(e.past.length).toBe(depth);expect(JSON.stringify(e.document.views)).toBe(views);
  // The other sizes take no clicks, and the filter is saved with the workspace.
  const desktop=e.frames.find(v=>v.name==='Desktop')!;e.hit(desktop.x+10,desktop.y+10);expect(e.active).not.toBe(desktop.id);
  expect(loadWorkspace(e.document).filter).toBe('phone');
  expect(e.setFilter('phone')).toBe(false);
  expect(e.setFilter('')).toBe(true);expect(e.shownFrames.length).toBe(12);expect('filter' in e.document).toBe(false);
});
test('a size filter survives undo and redo, which restore the document it is looking at',()=>{
  const e=ember();e.select(e.document.views[0].id);e.setFilter('tablet');
  const id=e.active;e.property('name','Home');e.setFilter('');
  e.undo();expect(e.screen.name).toBe('Today');expect(e.document.filter).toBeUndefined();
  e.setFilter('desktop');e.redo();expect(e.screen.name).toBe('Home');expect(e.document.filter).toBe('desktop');
  expect(e.document.views.find(v=>v.id===id)!.name).toBe('Tablet');expect(kindOfWidth(e.view.width)).toBe('desktop');
});
test('the active viewport follows the filter to the same screen and keeps a frame selection',()=>{
  const e=ember(),diary=e.document.screens.find(s=>s.route==='/diary')!,of=(name:string)=>e.document.views.find(v=>v.screenId===diary.id&&v.name===name)!;
  e.select(of('Desktop').id);e.setFilter('phone');
  expect(e.active).toBe(of('Phone').id);expect(e.selected).toBe(of('Phone').id);
  // A hidden match gives way to a frame on the canvas only when the screen has no other.
  e.setFilter('');e.setHidden(of('Tablet').id,true);e.selected='';e.setFilter('tablet');
  expect(e.active).toBe(of('Tablet').id);expect(e.selected).toBe('');
});
test('a kind no viewport has is refused, and a saved filter with no match is dropped',()=>{
  const e=new WorkspaceEditor();expect(e.setFilter('phone')).toBe(false);expect(e.shownFrames.length).toBe(1);
  expect(e.setFilter('tablet')).toBe(true);
  const saved=structuredClone(e.document) as any;saved.filter='desktop';expect(loadWorkspace(saved).filter).toBeUndefined();
  saved.filter='watch';expect(()=>loadWorkspace(saved)).toThrow('Invalid size filter');
});
test('a tidied workspace flows the filtered screens left to right in library order and restores its rows',()=>{
  for(const collage of [false,true]){
    const e=ember();e.arrange(false,collage);
    const rows=JSON.stringify(e.frames),saved=JSON.stringify(e.document.views);
    e.contentSizes.set(e.document.views[0].id,{source:'http://127.0.0.1:5174/',width:390,viewportHeight:844,height:1996});
    e.setFilter('phone');
    const shown=e.shownFrames;
    expect(shown.map(v=>e.document.screens.find(s=>s.id===v.screenId)!.name)).toEqual(['Today','Diary','Profile','Welcome']);
    // One line: equal tops, 80 apart, starting where the workspace starts.
    expect(placed(e)).toEqual([[0,0],[470,0],[940,0],[1410,0]]);
    expect(shown[0].height).toBe(1996);
    // The other sizes wait in rows below the flow, so nothing overlaps if a drag freezes these positions.
    expect(apart(e.frames)).toBe(true);
    expect(Math.min(...e.frames.filter(v=>v.name!=='Phone').map(v=>v.y))-shown[0].y).toBeGreaterThanOrEqual(1996+160);
    expect(JSON.stringify(e.document.views)).toBe(saved);
    e.contentSizes.clear();e.setFilter('');expect(JSON.stringify(e.frames)).toBe(rows);
  }
});
test('filtered screens wrap into even lines, keep several matching sizes together, and leave hidden screens out',()=>{
  const e=ember();e.arrange();e.setFilter('desktop');
  // Four 1440 × 900 frames are nearest a wide screen as two lines of two.
  expect(placed(e)).toEqual([[0,0],[1520,0],[0,1060],[1520,1060]]);
  const diary=e.document.screens.find(s=>s.route==='/diary')!;e.setHidden(diary.id,true);
  expect(placed(e)).toEqual([[0,0],[1520,0],[0,1060]]);
  expect(apart(e.frames)).toBe(true);
  e.setHidden(diary.id,false);e.setFilter('phone');e.select(e.shownFrames[0].id);e.addViews('Apple devices');
  // The set added tablets and a laptop, so the filter ended; phones alone keep each screen's sizes side by side.
  expect(e.document.filter).toBeUndefined();
  e.setFilter('phone');
  const today=e.shownFrames.filter(v=>v.screenId===e.screen.id).sort((a,b)=>a.x-b.x);
  expect(today.map(v=>v.name)).toEqual(['Phone','iPhone SE','iPhone Pro Max']);expect(new Set(today.map(v=>v.y)).size).toBe(1);
  expect(apart(e.frames)).toBe(true);
});
test('a free-placed workspace keeps its positions under a filter, and a drag freezes the flow without overlaps',()=>{
  const e=ember(),views=JSON.stringify(e.frames.filter(v=>v.name==='Phone'));
  e.setFilter('phone');expect(JSON.stringify(e.shownFrames)).toBe(views);
  e.arrange();const moved=e.shownFrames[1];e.select(moved.id);e.move(0,40);
  expect(e.document.arranged).toBeUndefined();expect(e.frame.y).toBe(moved.y+40);expect(apart(e.frames)).toBe(true);
  e.setFilter('');expect(apart(e.frames)).toBe(true);
});
test('adding or resizing a viewport outside the filter ends it, while new screens keep it',()=>{
  const e=ember();e.setFilter('phone');e.select(e.shownFrames[0].id);
  e.addView('iPhone SE');expect(e.document.filter).toBe('phone');expect(e.view.name).toBe('iPhone SE');
  e.addView('Desktop');expect(e.document.filter).toBeUndefined();expect(e.view.name).toBe('Desktop');
  e.setFilter('phone');e.select(e.shownFrames[0].id);e.property('width','700');expect(e.document.filter).toBeUndefined();expect(e.view.width).toBe(700);
  e.undo();e.setFilter('phone');e.select(e.shownFrames[0].id);e.move(400,0,true);expect(e.document.filter).toBeUndefined();
  e.undo();e.setFilter('desktop');
  e.addScreens([{name:'Activity',route:'/activity'}],'Core',true);
  expect(e.document.filter).toBe('desktop');expect(e.view.name).toBe('Desktop');expect(e.selected).toBe(e.active);expect(e.screen.name).toBe('Activity');
  e.addScreens([{name:'Add food',route:'/diary/add'}],'Phone',true);expect(e.document.filter).toBeUndefined();expect(e.view.name).toBe('Phone');
});
test('deleting the last viewport of the filtered kind ends the filter',()=>{
  const e=new WorkspaceEditor();e.addView('Phone');e.setFilter('phone');
  e.select(e.active);e.remove();expect(e.document.views.length).toBe(1);expect(e.document.filter).toBeUndefined();expect(e.shownFrames.length).toBe(1);
  e.undo();expect(e.document.views.length).toBe(2);expect(e.document.filter).toBeUndefined();
});
test('showing a screen under a filter shows its matching viewports',()=>{
  const e=ember(),today=e.document.screens[0],phone=e.document.views.find(v=>v.screenId===today.id&&v.name==='Phone')!;
  e.setHidden(phone.id,true);e.setFilter('phone');
  expect(e.shownFrames.some(v=>v.screenId===today.id)).toBe(false);
  expect(e.setHidden(today.id,false)).toBe(true);
  expect(e.isShown(phone.id)).toBe(true);
  // Hiding the screen hides every size, as it does without a filter.
  e.setHidden(today.id,true);e.setFilter('');expect(e.shownFrames.some(v=>v.screenId===today.id)).toBe(false);
});
test('only the size filter marks a viewport as filtered; hidden viewports and screens are not',()=>{
  const e=ember(),[today,welcome]=e.document.screens,of=(screen:{id:string},name:string)=>e.document.views.find(v=>v.screenId===screen.id&&v.name===name)!;
  expect(e.isFiltered(of(today,'Tablet').id)).toBe(false);
  e.setHidden(of(today,'Desktop').id,true);e.setHidden(welcome.id,true);e.setFilter('phone');
  expect(e.isFiltered(of(today,'Tablet').id)).toBe(true);
  expect(e.isFiltered(of(today,'Phone').id)).toBe(false);
  // The eye already keeps these off the canvas, with or without the filter.
  expect(e.isFiltered(of(today,'Desktop').id)).toBe(false);
  expect(e.isFiltered(of(welcome,'Tablet').id)).toBe(false);
  expect(e.isFiltered('missing')).toBe(false);
});

const connected=(routes=['/','/settings','/help'],choice='Phone')=>{const e=new WorkspaceEditor();e.setupProject('App','http://127.0.0.1:5174',routes.map(route=>({name:route,route})),choice);return e;};
test('a workspace device size applies to every viewport of that device and to new ones, in one undo step',()=>{
  const e=connected(['/','/settings'],'Core');
  e.setDevice('Phone',440,956);
  expect(e.document.views.filter(v=>v.name==='Phone').map(v=>[v.width,v.height])).toEqual([[440,956],[440,956]]);
  expect(e.document.views.filter(v=>v.name==='Tablet').every(v=>v.width===768)).toBe(true);
  expect(e.document.devices).toEqual([{name:'Phone',width:440,height:956}]);
  expect(e.deviceList().find(d=>d.name==='Phone')).toMatchObject({width:440,viewports:2,screens:2,preset:false,kind:'phone'});
  e.addScreen('Help','/help','Phone',true);
  expect(e.view).toMatchObject({name:'Phone',width:440,height:956});
  e.select(e.document.views[0].id);e.property('preset','Phone');expect(e.view.width).toBe(440);
  // A viewport resized by hand leaves its device, so later device edits pass it by.
  e.property('width','500');expect(e.view.name).toBe('Custom');
  e.setDevice('Phone',430,932);expect(e.view.width).toBe(500);
  // Undo the resize, the hand resize, choosing the preset (it also sets the height mode) and the added screen.
  e.undo();e.undo();e.undo();e.undo();
  expect(e.document.views.filter(v=>v.name==='Phone').map(v=>v.width)).toEqual([440,440]);
  e.undo();
  expect(e.document.views.filter(v=>v.name==='Phone').map(v=>v.width)).toEqual([390,390]);expect(e.document.devices).toBeUndefined();
  expect(()=>e.setDevice('Phone',50,900)).toThrow('100 to 10000');
  expect(()=>e.setDevice('Watch',200,200)).toThrow('Choose a device');
  expect(loadWorkspace(e.document)).toEqual(e.document);
});
test('adding a device gives every screen a viewport of it and tidies; removing one keeps screens it alone shows',()=>{
  const e=connected();
  e.setDevice('Phone',440,956);
  expect(e.addDevice('Tablet')).toBe(3);expect(e.addDevice('Tablet')).toBe(0);
  for(const screen of e.document.screens)expect(e.document.views.filter(v=>v.screenId===screen.id).map(v=>v.name).sort()).toEqual(['Phone','Tablet']);
  expect(e.document.arranged).toBe(true);
  const frames=e.frames;for(const a of frames)for(const b of frames)if(a!==b)expect(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y).toBe(true);
  expect(e.deviceList().map(d=>[d.name,d.viewports])).toEqual([['Phone',3],['Tablet',3]]);
  e.setFilter('tablet');
  expect(e.removeDevice('Tablet')).toBe(3);expect(e.document.filter).toBeUndefined();
  expect(e.deviceList().map(d=>d.name)).toEqual(['Phone']);
  expect(()=>e.removeDevice('Phone')).toThrow('3 screens show only Phone');
  e.undo();expect(e.document.views.length).toBe(6);
});
test('onboarding connects with the chosen screens and device sizes in one undo step',()=>{
  const e=new WorkspaceEditor();
  expect(e.onboard('Rakazo','http://127.0.0.1:8765',[{name:'Inbox',route:'/?__ed_state=inbox'},{name:'Chat',route:'/chat/7'}],[{name:'Phone',width:440,height:956},{name:'Desktop',width:1440,height:900}])).toBe(2);
  expect(e.document.project).toEqual({name:'Rakazo',url:'http://127.0.0.1:8765',identity:''});
  expect(e.document.screens.map(s=>s.route)).toEqual(['/?__ed_state=inbox','/chat/7']);
  expect(e.document.views.map(v=>[v.name,v.width])).toEqual([['Phone',440],['Desktop',1440],['Phone',440],['Desktop',1440]]);
  e.undo();expect(e.isPristine()).toBe(true);expect(e.document.devices).toBeUndefined();
  expect(()=>e.onboard('A','http://127.0.0.1:1',[{name:'A',route:'/'}],[])).toThrow('at least one device');
  expect(()=>e.onboard('A','http://127.0.0.1:1',[],[{name:'Phone',width:390,height:844}])).toThrow('at least one screen');
  expect(()=>e.onboard('A','http://127.0.0.1:1',[{name:'A',route:'/'}],[{name:'Phone, big',width:390,height:844}])).toThrow('100 to 10000');
});
test('reviewing onboarding adds and removes listed screens and devices in one undo step, and keeps the rest',()=>{
  const e=new WorkspaceEditor();
  e.onboard('Rakazo','http://127.0.0.1:8765',[{name:'Inbox',route:'/?__ed_state=inbox'},{name:'Chat',route:'/chat/7'}],[{name:'Phone',width:440,height:956}]);
  e.addScreen('Sketch','','Phone',false);
  const sketch=e.document.screens.find(s=>s.name==='Sketch')!.id,inbox=e.document.screens[0].id,depth=e.past.length;
  const offered=['/?__ed_state=inbox','/chat/7','/settings'];
  expect(e.review([{name:'Inbox',route:'/?__ed_state=inbox'},{name:'Settings',route:'/settings'}],offered,[{name:'Phone',width:430,height:932},{name:'Desktop',width:1440,height:900}])).toBe(2);
  expect(e.past.length).toBe(depth+1);
  // Chat was listed and left out; Settings is new; the drawn Sketch screen and the kept Inbox screen stay.
  expect(e.document.screens.map(s=>s.route)).toEqual(['/?__ed_state=inbox','','/settings']);
  expect(e.document.screens[0].id).toBe(inbox);expect(e.document.screens[1].id).toBe(sketch);
  for(const screen of e.document.screens)
    expect(e.document.views.filter(v=>v.screenId===screen.id).map(v=>[v.name,v.width]).sort()).toEqual([['Desktop',1440],['Phone',430]]);
  // Leaving a device out removes it everywhere.
  e.review([{name:'Inbox',route:'/?__ed_state=inbox'},{name:'Settings',route:'/settings'}],offered,[{name:'Desktop',width:1440,height:900}]);
  expect(e.document.views.every(v=>v.name==='Desktop')).toBe(true);
  e.undo();e.undo();
  expect(e.document.screens.map(s=>s.route)).toEqual(['/?__ed_state=inbox','/chat/7','']);
  expect(e.document.views.every(v=>v.name==='Phone'&&v.width===440)).toBe(true);
  expect(()=>new WorkspaceEditor().review([{name:'A',route:'/'}],['/'],[{name:'Phone',width:390,height:844}])).toThrow('Connect a project first');
  expect(()=>e.review([],offered,[{name:'Phone',width:390,height:844}])).toThrow('at least one screen');
});
test('saved device sizes are validated on load',()=>{
  const e=connected();e.setDevice('Phone',440,956);
  for(const devices of [[{name:'Custom',width:400,height:800}],[{name:'Phone',width:99,height:800}],[{name:'A',width:400,height:800},{name:'A',width:500,height:800}],'x'])
    expect(()=>loadWorkspace({...e.document,devices})).toThrow();
});

test('keeping a manual layout reserves space across screens and successive device additions',()=>{
  const routes=[{name:'Home',route:'/'},{name:'Settings',route:'/settings'}];
  const phone={name:'Phone',width:390,height:844};
  for(const positions of [[[900,0],[0,1500]],[[0,600],[470,600]]]){
    const e=new WorkspaceEditor();
    e.onboard('App','http://127.0.0.1:5174',routes,[phone]);
    positions.forEach(([x,y],i)=>{
      e.select(e.document.views[i].id);
      e.property('x',String(x));e.property('y',String(y));
    });
    const before=e.document;
    e.restoreLayout(routes,['/','/settings'],[phone,{name:'Tablet',width:768,height:1024},{name:'Desktop',width:1440,height:900}],false);
    const frames=e.shownFrames;
    expect(frames).toHaveLength(6);
    expect(frames.slice(0,2).map(v=>[v.x,v.y])).toEqual(positions);
    for(const [i,a] of frames.entries())for(const b of frames.slice(i+1)){
      expect(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y).toBe(true);
    }
    e.undo();
    expect(e.document).toEqual(before);
  }
});

test('layout review keeps live heights without saving them and places new screens below measured content',()=>{
  const e=new WorkspaceEditor(),url='http://127.0.0.1:5174';
  const routes=[{name:'Home',route:'/'}],devices=[{name:'Phone',width:390,height:844}];
  e.onboard('App',url,routes,devices);
  e.select(e.view.id);e.property('x','10');e.property('y','610');
  const measure=(index:number,height:number)=>e.contentSizes.set(e.document.views[index].id,
    {source:url+routes[index].route,width:390,viewportHeight:844,height});
  measure(0,1800);
  const apply=(fresh=false)=>e.restoreLayout(routes,routes.map(r=>r.route),devices,fresh);
  apply();
  expect(e.frames[0].height).toBe(1800);
  routes.push({name:'Next',route:'/next'},{name:'Last',route:'/last'});
  apply();
  measure(1,3206);
  const [home,next,last]=e.frames;
  expect(home).toMatchObject({x:10,y:610,height:1800});
  expect(next.y).toBeGreaterThanOrEqual(home.y+home.height);
  expect(next.x).toBeGreaterThanOrEqual(home.x+home.width);
  expect(last.x).toBeGreaterThanOrEqual(next.x+next.width);
  apply(true);
  expect(e.frames[0].height).toBe(1800);
  expect(e.document.views.map(v=>v.height)).toEqual([844,844,844]);
});

test('added auto-height phones can grow past the next manual desktop row',()=>{
  const e=new WorkspaceEditor(),url='http://127.0.0.1:5174';
  const routes=[{name:'Home',route:'/'},{name:'More',route:'/more'}];
  const desktop={name:'Desktop',width:1440,height:900};
  e.onboard('App',url,routes,[desktop]);
  e.document.views.forEach((v,i)=>{e.select(v.id);e.property('y',String(i*1000));});
  e.restoreLayout(routes,['/','/more'],[desktop,{name:'Phone',width:390,height:844}],false);
  const first=e.frames.find(v=>v.name==='Phone')!;
  e.contentSizes.set(first.id,{source:url+'/',width:390,viewportHeight:844,height:3206});
  const [a,b]=e.frames.filter(v=>v.name==='Phone');
  expect(a.height).toBe(3206);
  expect(b.x).toBeGreaterThanOrEqual(a.x+a.width);
  expect(e.frames.slice(0,2).map(v=>v.y)).toEqual([0,1000]);
});
