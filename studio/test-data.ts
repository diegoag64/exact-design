/** Onboarding's Test data tab: what every preview state starts with, and what each state changes in it.
 *  The helper reports where each answer and store value comes from (`tools/app-states.ts`); this module turns
 *  that report into the lines the tab shows, in plain words. The tab is a review, so nothing here writes. */
export type DataLine={id:string;icon:string;label:string;target:string;detail:string;tip:string};
/** Shared data from one file: store values, the answers of one server, or addresses blocked on purpose. */
export type DataGroup={id:string;kind:'store'|'answers'|'blocked';title:string;origin:string;source:string;note:string;lines:DataLine[]};
/** `reported` is false when the helper sent no test data, as one started before this studio was built. */
export type SharedData={reported:boolean;summary:string;files:string;groups:DataGroup[]};
export type TestDataView={shared:SharedData;changes:Map<string,DataLine[]>};

type Answer={method:string;prefix:string;status:number;fail:boolean;body:string;source:string;replaces:boolean};
type Value={key:string;value:string;replaces:boolean};

export const STATES_FILE='preview-states.json';
export const noShared=():SharedData=>({reported:false,summary:'',files:STATES_FILE,groups:[]});
const STATUS:Record<number,string>={200:'OK',201:'Created',202:'Accepted',204:'No Content',400:'Bad Request',401:'Unauthorized',403:'Forbidden',404:'Not Found',409:'Conflict',422:'Unprocessable Content',429:'Too Many Requests',500:'Internal Server Error',502:'Bad Gateway',503:'Service Unavailable',504:'Gateway Timeout'};
const statusText=(status:number)=>STATUS[status]?`${status} ${STATUS[status]}`:String(status);
const count=(n:number,one:string,many:string)=>`${n} ${n===1?one:many}`;
// A tooltip separates its lines with " · ", so a body that has one keeps it as a plain dot.
const preview=(body:string,length:number)=>(body.length>length?body.slice(0,length)+'…':body).replaceAll(' · ',' . ');
/** A prefix as its server and the rest, split as written: a prefix is matched as text, not as a URL. */
export function splitPrefix(prefix:string){
  const origin=prefix.match(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i)?.[0]??'';
  return {origin,path:prefix.slice(origin.length)};
}

const answers=(list:unknown):Answer[]=>(Array.isArray(list)?list:[]).slice(0,200).filter(a=>a&&typeof a==='object').map((a:any)=>({
  method:String(a.method??'').slice(0,16),prefix:String(a.prefix??'').slice(0,2048),status:Number(a.status)||0,fail:a.fail===true,
  body:String(a.body??'').slice(0,160),source:a.source==='fixtures'?'fixtures':a.source==='state'?'state':'shared',replaces:a.replaces===true}));
const values=(list:unknown):Value[]=>(Array.isArray(list)?list:[]).slice(0,200).filter(v=>v&&typeof v==='object').map((v:any)=>({
  key:String(v.key??'').slice(0,256),value:String(v.value??'').slice(0,512),replaces:v.replaces===true}));

const BLOCKED='Blocked on purpose · Requests to this address are refused, so the screen never reaches a real server there';
const responds=(a:Answer)=>`Answers ${a.method?a.method+' requests':'requests'} with ${statusText(a.status)}`+(a.body?` · Body ${preview(a.body,120)}`:'');

/** What one state declares itself, as lines that name the difference from the shared data. */
function stateLines(raw:any):DataLine[]{
  const lines:DataLine[]=[];
  for(const [i,a] of answers(raw?.answers).entries()){
    const target=(a.method?a.method+' ':'')+a.prefix,instead=a.replaces?' · In place of the shared answer':'';
    lines.push(a.fail
      ?{id:`answer-${i}`,icon:'unplug',label:'Blocks',target,detail:a.replaces?'Refused on purpose, in place of the shared answer':'Refused on purpose',tip:`${a.prefix} · ${BLOCKED}${instead}`}
      :{id:`answer-${i}`,icon:a.replaces?'git-compare':'plus',label:a.replaces?'Replaces the answer for':'Answers',target,detail:statusText(a.status)+(a.body?' · '+a.body:''),tip:`${a.prefix} · ${responds(a)}${instead}`});
  }
  for(const v of values(raw?.store))lines.push({id:`store-${v.key}`,icon:v.replaces?'git-compare':'plus',label:v.replaces?'Replaces the value of':'Stores',target:v.key,detail:v.value,tip:`${v.key} · ${v.replaces?'In place of the shared store value':'A store value only this state starts with'}`});
  for(const key of (Array.isArray(raw?.removed)?raw.removed:[]).slice(0,200).map((k:unknown)=>String(k).slice(0,256)))
    lines.push({id:`remove-${key}`,icon:'minus',label:'Starts without',target:key,detail:'',tip:`${key} · This state removes the shared store value`});
  return lines;
}

/** The helper's report as the tab shows it. `routes` are the discovered screens as the helper sent them. */
export function testDataView(report:unknown,routes:unknown):TestDataView{
  const reported=!!report&&typeof report==='object',data=(reported?report:{}) as Record<string,unknown>;
  const tests=typeof data.fixtures==='string'?data.fixtures.slice(0,256):'',file=(a:Answer)=>a.source==='fixtures'&&tests?tests:STATES_FILE;
  const all=answers(data.answers),store=values(data.store),groups:DataGroup[]=[];
  if(store.length)groups.push({id:'store',kind:'store',title:'Store values',origin:'',source:STATES_FILE,note:'',
    lines:store.map(v=>({id:v.key,icon:'',label:'',target:v.key,detail:v.value,tip:`${v.key} · ${preview(v.value,120)} · From ${STATES_FILE}`}))});
  // Answers group by the file to edit and the server they stand in for, in the order they apply.
  for(const a of all.filter(a=>!a.fail)){
    const {origin,path}=splitPrefix(a.prefix),id=`answers ${file(a)} ${origin}`;
    let group=groups.find(g=>g.id===id);
    if(!group)groups.push(group={id,kind:'answers',title:'Answers',origin,source:file(a),note:'',lines:[]});
    group.lines.push({id:`${a.method} ${a.prefix}`,icon:'',label:'',target:(a.method?a.method+' ':'')+(path||'Every request'),detail:String(a.status),
      tip:[a.prefix,responds(a),a.replaces&&tests?`In place of the answer from ${tests}`:'','From '+file(a)].filter(Boolean).join(' · ')});
  }
  for(const a of all.filter(a=>a.fail)){
    const id=`blocked ${file(a)}`;
    let group=groups.find(g=>g.id===id);
    if(!group)groups.push(group={id,kind:'blocked',title:'Blocked on purpose',origin:'',source:file(a),note:'Requests to these addresses are refused, so the screen never reaches a real server there.',lines:[]});
    group.lines.push({id:a.prefix,icon:'unplug',label:'',target:a.prefix,detail:'',tip:`${a.prefix} · ${BLOCKED} · From ${file(a)}`});
  }
  // The note sits once, under the last group of blocked addresses.
  const blocked=groups.filter(g=>g.kind==='blocked');for(const g of blocked.slice(0,-1))g.note='';
  const answered=all.filter(a=>!a.fail).length,refused=all.length-answered;
  const summary=[answered?count(answered,'answer','answers'):'',refused?count(refused,'blocked address','blocked addresses'):'',store.length?count(store.length,'store value','store values'):''].filter(Boolean).join(' · ');
  const changes=new Map<string,DataLine[]>();
  for(const r of (Array.isArray(routes)?routes:[]) as any[])if(typeof r?.route==='string'&&typeof r.state==='string'&&r.state)changes.set(r.route,stateLines(r.changes));
  return {shared:{reported,summary,files:tests?`${STATES_FILE} or ${tests}`:STATES_FILE,groups},changes};
}
