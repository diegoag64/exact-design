// Exact's file storage needs Web Locks, which browsers offer only in secure contexts. The native macOS studio
// shows previews inside an insecure wrapper page. One page per project reads and writes its files, so locks
// held within that page are enough there.
(()=>{
  if(navigator.locks)return;
  const held=[],pending=[];
  const free=({name,mode})=>!held.some(lock=>lock.name===name&&(mode==='exclusive'||lock.mode==='exclusive'));
  async function run(entry,lock){
    if(lock)held.push(entry);
    try{entry.resolve(await entry.callback(lock));}catch(error){entry.reject(error);}
    finally{if(lock){held.splice(held.indexOf(entry),1);grant();}}
  }
  // Requests for one name are granted in order, so a later shared request waits behind an exclusive one.
  function grant(){
    const blocked=new Set();
    for(const entry of [...pending]){
      if(blocked.has(entry.name)||!free(entry)){blocked.add(entry.name);continue;}
      pending.splice(pending.indexOf(entry),1);entry.signal?.removeEventListener('abort',entry.abort);
      void run(entry,{name:entry.name,mode:entry.mode});
    }
  }
  const info=({name,mode})=>({name,mode});
  Object.defineProperty(navigator,'locks',{configurable:true,value:{
    request:(name,options,callback=options)=>new Promise((resolve,reject)=>{
      const {mode='exclusive',signal,ifAvailable=false}=typeof options==='function'?{}:options;
      if(signal?.aborted){reject(signal.reason);return;}
      const entry={name,mode,signal,callback,resolve,reject,abort:()=>{pending.splice(pending.indexOf(entry),1);reject(signal.reason);grant();}};
      if(ifAvailable&&(!free(entry)||pending.some(other=>other.name===name))){void run(entry,null);return;}
      pending.push(entry);signal?.addEventListener('abort',entry.abort,{once:true});grant();
    }),
    query:async()=>({held:held.map(info),pending:pending.map(info)}),
  }});
})();
