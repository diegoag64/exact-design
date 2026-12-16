import {test,expect} from 'bun:test';
import {DesignHistory,draftChanges,workspaceChanges} from './design-history';
import type {FileSystem} from './host';
import {compoundFields,compoundValue} from '../tools/inspector-fields';

test('timeline preserves ordered actor, source and before/after evidence across reloads',async()=>{
  let disk='',fail=false;
  const fs={readFile:async()=>{if(!disk)throw {code:'ENOENT'};return new TextEncoder().encode(disk);},atomicWriteFile:async(_file:string,bytes:Uint8Array)=>{if(fail)throw Error('disk full');disk=new TextDecoder().decode(bytes);}} as FileSystem;
  const h=new DesignHistory('history.json'),base={time:'2026-11-11T12:00:00.000Z',kind:'draft',project:'app-a',label:'Edit padding',target:'Card',changes:[{target:'app.contract:10:5',property:'padding',before:'8',after:'16'}],beforeState:'before',afterState:'after'};
  await Promise.all([h.append(fs,base),h.append(fs,{...base,actor:'ai',label:'AI edit'})]);
  expect(h.entries[1].parent).toBe(h.entries[0].id);expect(h.entries[1].actor).toBe('ai');
  fail=true;await expect(h.append(fs,base)).rejects.toThrow('disk full');expect(h.entries.length).toBe(2);
  fail=false;await h.append(fs,{...base,project:'app-b'});expect(h.entries[2].parent).toBe('');
  const restored=new DesignHistory('history.json');await restored.load(fs);expect(restored.entries).toEqual(h.entries);expect(restored.view('app-a').length).toBe(2);expect(restored.view('app-b').length).toBe(1);
});
test('draft changes describe edit, undo, discard and apply without inventing an inverse on apply',()=>{
  const patch={key:'binding',binding:{file:'app.contract',line:3,col:8,property:'gap'},original:'8',value:'16'};
  const empty=JSON.stringify({patches:[]}),draft=JSON.stringify({patches:[patch]});
  expect(draftChanges(empty,draft)).toMatchObject([{before:'8',after:'16'}]);
  expect(draftChanges(draft,empty)).toMatchObject([{before:'16',after:'8'}]);
  expect(draftChanges(draft,empty,true)).toMatchObject([{before:'8',after:'16'}]);
  expect(draftChanges(draft,draft)).toEqual([]);
});
test('workspace changes identify layers by id, independent of array ordering',()=>{
  const before={layers:[{id:'a',x:10},{id:'b',x:20}]},after={layers:[{id:'b',x:20},{id:'a',x:30}]};
  expect(workspaceChanges(before,after)).toEqual([{target:'workspace/layers/a',property:'x',before:'10',after:'30'}]);
});
test('linked controls expand CSS edges and axes, preserving untouched values',()=>{
  expect(compoundFields('padding','8 16').map(f=>f.value)).toEqual(['8','16','8','16']);
  expect(compoundValue('padding','8 16','3','24')).toBe('8 16 8 24');
  expect(compoundValue('border-radius','12','1','0')).toBe('12 0 12 12');
  expect(compoundValue('gap','8 16','all','20')).toBe('20');
  expect(compoundFields('padding','spacing.large')).toEqual([]);
  expect(()=>compoundValue('padding','8','7','24')).toThrow();
});

test('timeline icons identify the action and property, including older stored histories',async()=>{
  const {historyIcon}=await import('./history-icons');
  const event=(property:string,kind='draft')=>({kind,changes:[{target:'node',property,before:'0',after:'10'}]});
  expect(historyIcon(event('text-content'))).toBe('type');
  expect(historyIcon(event('padding'))).toBe('between-horizontal-start');
  expect(historyIcon(event('border-radius'))).toBe('radius');
  expect(historyIcon(event('color'))).toBe('paint-bucket');
  expect(historyIcon(event('width'))).toBe('scan');
  expect(historyIcon(event('x','workspace-move'))).toBe('move');
  expect(historyIcon(event('width','workspace-duplicate'))).toBe('copy');
  expect(historyIcon(event('width','apply'))).toBe('code-2');
});

const memory=()=>{
  let disk='';
  return {read:()=>JSON.parse(disk).entries,put:(entries:unknown[])=>{disk=JSON.stringify({version:1,entries});},
    fs:{readFile:async()=>{if(!disk)throw {code:'ENOENT'};return new TextEncoder().encode(disk);},atomicWriteFile:async(_file:string,bytes:Uint8Array)=>{disk=new TextDecoder().decode(bytes);}} as FileSystem};
};
test('a chat answer keeps one entry, whose state changes in place when it is reverted and reapplied',async()=>{
  const {fs,read}=memory(),h=new DesignHistory('history.json');
  const answer={time:'2026-12-05T12:00:00.000Z',actor:'ai' as const,kind:'ai',project:'app-a',label:'Cooler blue palette',target:'app.forma',changes:[],beforeState:'',afterState:'',ref:'change-1',kept:'c1.x',state:'applied' as const};
  await h.append(fs,answer);await h.append(fs,answer);
  expect(h.entries).toHaveLength(1);expect(h.view()[0]).toMatchObject({state:'applied',revertable:true,icon:'message-circle'});
  for(const state of ['reverted','applied','reverted','reverted'] as const){await h.mark(fs,{ref:'change-1'},state);expect(h.view()[0].state).toBe(state);}
  await h.mark(fs,{id:h.entries[0].id},'applied');await h.mark(fs,{ref:'unknown'},'reverted');await h.mark(fs,{},'reverted');
  expect(read()).toHaveLength(1);expect(read()[0]).toMatchObject({state:'applied',kept:'c1.x'});
  // Only chat answers have a state, and the kept code never reaches the view.
  await h.append(fs,{...answer,actor:'user',kind:'draft',ref:undefined,kept:undefined,state:undefined});
  await h.mark(fs,{id:h.entries[1].id},'reverted');
  expect(h.view()[1]).toMatchObject({state:'',revertable:false});expect(h.view()[0]).not.toHaveProperty('kept');
  const restored=new DesignHistory('history.json');await restored.load(fs);expect(restored.view().map(e=>e.state)).toEqual(['applied','']);
});
test('timelines saved with a row for every undo and redo fold those rows into their answer',async()=>{
  const {fs,put}=memory();
  const row=(id:string,kind:string,label:string,more={})=>({id,parent:'',time:'2026-12-01T09:00:00.000Z',actor:kind.startsWith('ai')?'ai':'user',kind,project:'app-a',label,target:'app.forma',changes:[],beforeState:'',afterState:'',...more});
  put([row('1','ai','Warm palette'),row('2','ai-undo','Undo Warm palette'),row('3','ai-redo','Redo Warm palette'),row('4','draft','Edit gap'),row('5','ai','Cool palette'),
    row('6','ai-undo','Undo Cool palette'),row('7','ai-redo','Redo Cool palette'),row('8','ai-undo','Undo Cool palette'),row('9','ai-undo','Undo something else'),row('10','ai-redo',undefined as any),
    row('11','ai','Cool palette',{ref:'r',kept:'c1.x',state:'applied'})]);
  const h=new DesignHistory('history.json');await h.load(fs);
  const view=h.view();
  expect(view.map(e=>[e.number,e.label,e.state,e.revertable])).toEqual([[1,'Warm palette','applied',false],[2,'Edit gap','',false],[3,'Cool palette','reverted',false],[4,'Cool palette','applied',true]]);
  // The saved rows stay as they were; adding to the timeline keeps them too.
  await h.append(fs,row('x','draft','Edit padding'));expect(h.entries).toHaveLength(12);expect(h.view()).toHaveLength(5);
});
