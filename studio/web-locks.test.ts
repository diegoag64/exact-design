import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
test('previews without Web Locks get page-scoped locks with the same rules',async()=>{
  const script=readFileSync(new URL('../tools/web-locks-client.js',import.meta.url),'utf8');
  const own={},secure:any={locks:own};runInNewContext(script,{navigator:secure});expect(secure.locks).toBe(own);
  const navigator:any={};runInNewContext(script,{navigator});const {locks}=navigator;
  const order:string[]=[],gates:Record<string,Function>={};
  const hold=(id:string,options:any={})=>locks.request('file',options,()=>{order.push(id);return new Promise(done=>{gates[id]=()=>done(id);});});
  const tick=()=>new Promise(r=>setTimeout(r));
  // Readers share; a writer waits for them, and a later reader waits behind the writer.
  const first=hold('read-1',{mode:'shared'}),second=hold('read-2',{mode:'shared'}),write=hold('write'),late=hold('read-3',{mode:'shared'});
  expect(order).toEqual(['read-1','read-2']);
  expect((await locks.query()).pending).toEqual([{name:'file',mode:'exclusive'},{name:'file',mode:'shared'}]);
  expect(await locks.request('file',{ifAvailable:true},(lock:any)=>lock)).toBeNull();
  expect(await locks.request('other',(lock:any)=>lock.name)).toBe('other');
  const abort=new AbortController(),cancelled=hold('cancelled',{signal:abort.signal});abort.abort(new Error('stopped'));
  expect(await cancelled.catch((error:Error)=>error.message)).toBe('stopped');
  gates['read-1']();gates['read-2']();expect(await Promise.all([first,second])).toEqual(['read-1','read-2']);await tick();
  expect(order).toEqual(['read-1','read-2','write']);
  gates.write();await write;await tick();expect(order.at(-1)).toBe('read-3');gates['read-3']();await late;
  // A failed operation releases its lock.
  expect(await locks.request('file',()=>{throw new Error('failed');}).catch((error:Error)=>error.message)).toBe('failed');
  expect((await locks.query()).held).toEqual([]);
});
