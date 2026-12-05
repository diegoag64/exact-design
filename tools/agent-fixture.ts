import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {AgentService} from './agent-chat';
import type {AgentLine,AgentProvider} from './agent-provider';
import {swapChanges,writeChanges} from './change-set';

const forma='forma fixture\n\ntheme\n  page = light-dark(#ffffff, #101014)\n  ink = light-dark(#141317, #f4f3f6)\n  accent = light-dark(#e8461f, #ff6a45)\n';
const contract='routes nav\n  home "/"\n\ncomponent App\n  view\n    main background-color="page"\n      text "Hello"\n';

/** A scripted model: "slow" waits to be stopped, "fail" ends in an error, "question" only talks, anything else restyles. */
const scripted:AgentProvider={
  id:'codex',name:'Codex',
  status:async()=>({ready:true,problem:'',command:'',models:[{id:'fixture',label:'Test model'},{id:'fixture-2',label:'Other test model'}]}),
  async open(start){
    let stopped:()=>void=()=>{},halted=false;
    const wait=(ms:number)=>new Promise<void>(done=>{const t=setTimeout(done,ms);stopped=()=>{halted=true;clearTimeout(t);done();};});
    const line:AgentLine={
      send(text){
        halted=false;const message=text.split('</studio>').at(-1)!;
        void (async()=>{
          start.emit({type:'thinking'});await wait(60);
          if(message.includes('slow'))await wait(60000);
          if(halted)return start.emit({type:'done'});
          if(message.includes('fail'))return start.emit({type:'done',error:'The model could not answer.'});
          for(const word of ['I’ll ','try ','a ','cooler ','**blue** ','palette.']){start.emit({type:'text',delta:word});await wait(10);}
          if(!message.includes('question')){
            await start.call('read_source',{file:'app.forma'});await wait(60);
            await start.call('set_theme',{summary:'Cooler blue palette',tokens:[{name:'accent',value:'light-dark(#2f6df6, #6b9bff)'},{name:'page',value:'light-dark(#eef3ff, #05070d)'}]});
            start.emit({type:'break'});start.emit({type:'text',delta:'Every screen now uses cool blues.'});
          }
          start.emit({type:'usage',usage:{fresh:12000,cached:48000,written:850,dollars:null}});
          start.emit({type:'done'});
        })();
      },
      interrupt(){stopped();},stop(){stopped();},
    };
    return line;
  },
};
export function fixtureService(providers:AgentProvider[]=[scripted]){
  const dirs=new Map<string,string>(),pass=async()=>{};
  return new AgentService({providers,drafting:()=>false,hold:async()=>({id:'0'.repeat(32),release(){}}),without:async()=>({id:'1'.repeat(32),release(){}}),compare(){},
    async open(url){
      let dir=dirs.get(url);
      if(!dir){dir=mkdtempSync(resolve(tmpdir(),'exact-design-agent-'));writeFileSync(resolve(dir,'app.forma'),forma);writeFileSync(resolve(dir,'app.contract'),contract);dirs.set(url,dir);}
      const source=resolve(dir,'app.forma');
      return {dir,plan:async ops=>{
        let text=await Bun.file(source).text();
        for(const op of ops as {name:string;value:string}[])text=text.replace(new RegExp(`^  ${op.name} = .*$`,'m'),()=>`  ${op.name} = ${op.value}`);
        return {'app.forma':text};
      }};
    },
    write:(app,changes)=>writeChanges(app,changes,pass),
    swap:(app,changes,redo)=>swapChanges(app,changes,redo,pass)});
}
