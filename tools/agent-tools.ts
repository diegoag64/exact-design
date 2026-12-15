import {builds as exact3Builds} from './exact3-inspection';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {appFile,readSource,sourceFiles,type SourceChange} from './change-set';

const sdk=resolve(import.meta.dir,'../.exact-sdk');
/** What the chat works on: one app's folder, its design server, and how changes reach its source. */
export type AgentApp={
  dir:string;
  /** Plans design-token edits and answers with the new text of each file it would write. */
  plan(ops:object[]):Promise<Record<string,string>>;
  write(changes:SourceChange[]):Promise<SourceChange[]>;
};
export type ThemeSwatch={name:string;before:string;after:string};
/** `activity` is what the transcript shows for the call; `changes` is what it wrote. */
export type ToolResult={text:string;error?:boolean;changes?:SourceChange[];swatches?:ThemeSwatch[]};
export type Activity={kind:'read'|'write';label:string};
type Tool={name:string;description:string;inputSchema:any;activity(input:any):Activity;run(app:AgentApp,input:any):Promise<ToolResult>};

const text=(v:unknown,max=20000)=>typeof v==='string'?v.slice(0,max):'';
const object=(properties:Record<string,unknown>,required:string[])=>({type:'object',properties,required,additionalProperties:false});
const summary={type:'string',description:'What this changes for someone looking at the app, in 2 to 5 plain words, such as "Cooler card colours". No file names.'};

/** Token names and values of a design's theme block, as its lines write them. */
export function themeTokens(forma:string):Map<string,string>{
  const tokens=new Map<string,string>();let inside=false;
  for(const line of forma.split('\n')){
    if(/^\S/.test(line)){inside=line.trim()==='theme';continue;}
    const m=inside&&/^ {2}([A-Za-z][\w.-]*)(?::\s*[\w-]+)?\s*=\s*(.+?)(?:\s{2,}\S.*)?$/.exec(line);
    if(m)tokens.set(m[1],m[2].trim());
  }
  return tokens;
}
const colour=(value:string)=>/^(?:light-dark\()?\s*(#[0-9a-f]{3,8}|(?:rgb|hsl|oklch|oklab|lab|lch)a?\([^()]*\))/i.exec(value)?.[1]??'';

async function command(args:string[],dir:string){
  const run=Bun.spawn(args,{cwd:dir,stdout:'pipe',stderr:'pipe',env:{...process.env,EXACT_FEEDBACK:'0'}});
  const timer=setTimeout(()=>run.kill(),20000);
  try{const [out,err]=await Promise.all([new Response(run.stdout).text(),new Response(run.stderr).text()]);return (out.trim()||err.trim()).slice(0,14000);}
  finally{clearTimeout(timer);}
}

export const agentTools:Tool[]=[
  {
    name:'read_source',
    description:'Read one of the app’s source files with line numbers. Returns up to 700 lines; pass `from` for the rest.',
    inputSchema:object({file:{type:'string'},from:{type:'integer',description:'First line, from 1'},to:{type:'integer',description:'Last line'}},['file']),
    activity:i=>({kind:'read',label:`Reading ${text(i.file,80)}`}),
    async run(app,i){
      const {path,rel}=await appFile(app.dir,text(i.file,400)),source=await readSource(path);
      if(source===null)throw new Error(`${rel} does not exist.`);
      const lines=source.split('\n'),from=Math.max(1,Math.floor(Number(i.from)||1)),to=Math.min(lines.length,Math.floor(Number(i.to)||Infinity),from+699);
      return {text:`${rel}, lines ${from}–${to} of ${lines.length}\n`+lines.slice(from-1,to).map((l,n)=>`${from+n}\t${l}`).join('\n')};
    },
  },
  {
    name:'search_source',
    description:'Find every line in the app’s source that contains some text (or matches a regular expression with `regex`). Use it before an app-wide change to see every place it touches.',
    inputSchema:object({query:{type:'string'},regex:{type:'boolean'}},['query']),
    activity:i=>({kind:'read',label:/^[\w .-]{2,40}$/.test(text(i.query))?`Searching for “${i.query}”`:'Searching the app'}),
    async run(app,i){
      const query=text(i.query,300);if(!query)throw new Error('Give some text to search for.');
      // A pattern that repeats a repetition, or refers back to a group, can take forever on one line, so it is refused.
      if(i.regex===true&&(/\\[1-9k]|\([^)]*[+*}][^)]*\)[+*{?]/.test(query)||query.length>120))throw new Error('That pattern is too complex to search with. Use a simpler one, or plain text.');
      const pattern=i.regex===true?new RegExp(query):null,hits:string[]=[];let total=0;
      for(const file of await sourceFiles(app.dir)){
        const source=await readSource((await appFile(app.dir,file)).path)??'';
        source.split('\n').forEach((line,n)=>{if(pattern?pattern.test(line.slice(0,4000)):line.includes(query)){total++;if(hits.length<200)hits.push(`${file}:${n+1}\t${line.trim().slice(0,260)}`);}});
      }
      return {text:total?`${total} matching lines${total>200?', first 200':''}\n${hits.join('\n')}`:'No matches.'};
    },
  },
  {
    name:'set_theme',
    description:'Set any number of design tokens in app.forma at once. Screens refer to tokens by name, so this restyles the whole app. A name that does not exist yet is added. Values are written as app.forma writes them, such as "light-dark(#ffffff, #141419)". Give every colour both a light and a dark value.',
    inputSchema:object({tokens:{type:'array',minItems:1,items:object({name:{type:'string'},value:{type:'string'}},['name','value'])},summary},['tokens','summary']),
    activity:i=>({kind:'write',label:text(i.summary,80)||'Updating the theme'}),
    async run(app,i){
      const asked=(Array.isArray(i.tokens)?i.tokens:[]).map((t:any)=>({name:text(t?.name,200).trim(),value:text(t?.value,4096).trim()})).filter((t:any)=>t.name&&t.value);
      if(!asked.length)throw new Error('Give at least one token.');
      const {path}=await appFile(app.dir,'app.forma'),before=await readSource(path);
      if(before===null)throw new Error('This app has no app.forma yet. Create it with edit_source first.');
      const known=themeTokens(before);
      const texts=await app.plan(asked.map((t:any)=>({op:known.has(t.name)?'set-token':'add-token',...t})));
      const changes=await app.write(await Promise.all(Object.entries(texts).map(async([file,after])=>({file,before:file==='app.forma'?before:await readSource((await appFile(app.dir,file)).path),after}))));
      const after=themeTokens(texts['app.forma']??before);
      const swatches=asked.filter((t:any)=>known.get(t.name)!==after.get(t.name)).map((t:any)=>({name:t.name,before:colour(known.get(t.name)??''),after:colour(after.get(t.name)??t.value)})).filter((s:ThemeSwatch)=>s.after);
      return {text:changes.length?`Saved ${asked.length} tokens. Every screen that uses them has updated.`:'Those tokens already have these values.',changes,swatches};
    },
  },
  {
    name:'edit_source',
    description:'Replace exact text in the app’s source. All edits are compiled together and saved only if the whole app still builds, so put edits that depend on each other in one call. `old` must match the file exactly, including indentation, and appear once, unless `all` is true, which replaces every occurrence. To create a file, give an empty `old`.',
    inputSchema:object({edits:{type:'array',minItems:1,items:object({file:{type:'string'},old:{type:'string'},new:{type:'string'},all:{type:'boolean'}},['file','old','new'])},summary},['edits','summary']),
    activity:i=>({kind:'write',label:text(i.summary,80)||'Editing the app'}),
    async run(app,i){
      const files=new Map<string,SourceChange>();
      for(const [n,edit]of (Array.isArray(i.edits)?i.edits:[]).entries()){
        const {path,rel}=await appFile(app.dir,text(edit?.file,400),true),old=text(edit?.old,400000),next=text(edit?.new,400000),where=`Edit ${n+1} (${rel})`;
        let file=files.get(rel);
        if(!file){const before=await readSource(path);file={file:rel,before,after:before};files.set(rel,file);}
        if(old===''){if(file.after!==null&&file.after!=='')throw new Error(`${where}: the file already exists, so \`old\` can’t be empty.`);file.after=next;continue;}
        const count=(file.after??'').split(old).length-1;
        if(!count)throw new Error(`${where}: \`old\` was not found. Read the file again and copy the text exactly.`);
        if(count>1&&edit.all!==true)throw new Error(`${where}: \`old\` appears ${count} times. Include more surrounding text, or set \`all\`.`);
        file.after=file.after!.split(old).join(next);
      }
      const changes=await app.write([...files.values()]);
      return {text:changes.length?`Saved ${changes.map(c=>c.file).join(', ')}. The app rebuilds on its own.`:'Nothing changed.',changes};
    },
  },
  {
    name:'lookup',
    description:'Look up Exact Contract before writing something you are not sure of. `names` answers tags, attributes, styles, functions, keywords and recipes (such as "box-shadow", "for", "animation", "list-rows"). `docs` prints a guide section by its heading words.',
    inputSchema:object({names:{type:'array',items:{type:'string'}},docs:{type:'string'}},[]),
    activity:()=>({kind:'read',label:'Checking the Contract docs'}),
    async run(app,i){
      const names=(Array.isArray(i.names)?i.names:[]).map((n:unknown)=>text(n,60)).filter((n:string)=>/^[\w:@.-]+$/.test(n)&&!n.startsWith('-')).slice(0,12),docs=text(i.docs,120).split(/\s+/).filter(w=>/^[\w'.,-]+$/.test(w)&&!w.startsWith('-'));
      const parts:string[]=[];
      const build=[...exact3Builds.values()].find(b=>b.dir===app.dir);
      if(build){
        if(names.length)parts.push(await command([build.compiler,'vocab',...names],build.sdk));
        if(docs.length){
          const guide=await readFile(resolve(build.sdk,'contract/reference/docs/reference.md'),'utf8');
          parts.push(guide.split(/(?=^##+ )/m).filter(section=>docs.every(w=>section.split('\n')[0].toLowerCase().includes(w.toLowerCase()))).join('\n').slice(0,20000)||'No matching section.');
        }
        return {text:parts.join('\n\n')};
      }
      if(names.length)parts.push(await command([resolve(sdk,'target/debug/contract'),'vocab',...names],sdk));
      if(docs.length)parts.push(await command([process.execPath,resolve(import.meta.dir,'../studio/exact.mjs'),'docs',...docs],resolve(import.meta.dir,'../studio')));
      return {text:parts.join('\n\n')||'Give names or docs.'};
    },
  },
];
export const toolSpecs=()=>agentTools.map(({name,description,inputSchema})=>({name,description,inputSchema}));
export async function runTool(app:AgentApp,name:string,input:any):Promise<ToolResult>{
  const tool=agentTools.find(t=>t.name===name);
  if(!tool)return {text:`There is no tool named ${name}.`,error:true};
  try{return await tool.run(app,input??{});}
  catch(e){return {text:e instanceof Error?e.message:'That did not work.',error:true};}
}

/** How the model should work here. The Contract card teaches the language; the rest is what the studio needs of it. */
export async function instructions(dir?:string){
  const local=[...exact3Builds.values()].some(b=>b.dir===dir);
  const card=local?'Use Exact3 Slate syntax. Limit edits to top-level Contract and Forma files. You may read app.ts for context. It is read-only in the Exact3 preview. Follow app.contract for indentation and block delimiters. Check the Contract vocabulary when unsure.':await readFile(resolve(sdk,'docs/card.md'),'utf8').catch(()=>'');
  return `You are the design partner inside Exact Design, a canvas that shows every screen of the person’s app live, at several sizes. They ask for changes in words and watch the canvas. You change the app’s source with your tools, and the canvas updates a moment after each save.

# The app
- It is written in Exact Contract: \`app.contract\` holds the screens, \`app.forma\` the design tokens, \`app.ts\` the data.
- Screens name tokens (\`background-color="card"\`), so \`set_theme\` restyles every screen at once. Shared looks live in \`style\` blocks in \`.contract\` files: edit the style, not each use.
- The current app.forma comes with the first message. Find the rest with search_source and read_source. Read before you edit.

# How to work
- Make the change rather than describing it. Ask only when two readings would give clearly different results.
- Match the scope of the request. "The app", "the theme", "everywhere" means every screen: search for hard-coded values that would be left behind (literal colours, radii, gradients, shadows) and bring them along. A request about one element changes that element.
- A restyle is a design decision, not a palette swap. Choose a clear direction, keep the hierarchy, and carry it through surfaces, text, accents, radii and shadows together.
- Keep text readable: at least 4.5:1 contrast for body text in both light and dark. Change tokens as a set, so surfaces and the text on them still work together.
- Keep behaviour, test IDs, accessible names and data as they are unless asked.
- Save in a few meaningful steps, so the person sees progress. If a save is refused, read the message, fix the cause and try again.
- Work from the tokens and styles already there before adding new ones.

# How to talk
- Be brief and plain. Before a longer change, one short sentence on the direction you are taking. Afterwards, one to three sentences on what is different, in terms of what they see. No file names, code or tool names unless asked, and no lists of every token.
- The studio shows the changed files with an Undo button, so don’t offer to revert.
- Never claim to have seen the result: you can’t see the canvas.

# Exact Contract card
${card}`;
}
