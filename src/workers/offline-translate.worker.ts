// Offline translation, in its own thread: Firefox's translation engine (Bergamot, WebAssembly)
// with the language models Firefox uses. The page (src/lib/offline-translate.ts) downloads and
// keeps the files; this worker only runs them, the same way Firefox's
// translations-engine.worker.js does.
// Messages (each answered with {id, ok} or {id, error}):
//   {type:'init', wasm}                         the engine (zstd-compressed bytes)
//   {type:'load', from, to, files}              a language model: {model, lex?, vocab | srcvocab+trgvocab}
//   {type:'translate', pairs, texts, html}      pairs: [[from,to]] or, through English, two pairs
import{loadBergamot}from'../vendor/bergamot/bergamot-translator.js'
import{decompress}from'fzstd'

const ctx=self as any
let bergamot:any=null,service:any=null
const models=new Map<string,any>() // "en>fr" -> TranslationModel, the most recent last
const KEEP=4

// Memory alignment of each file in the engine (as in Firefox).
const ALIGN:Record<string,number>={model:256,lex:64,vocab:64,srcvocab:64,trgvocab:64}
const zstd=(u:Uint8Array)=>u[0]===0x28&&u[1]===0xb5&&u[2]===0x2f&&u[3]===0xfd
const bytes=(b:ArrayBuffer)=>{const u=new Uint8Array(b);return zstd(u)?decompress(u):u}

function init(wasm:ArrayBuffer){
 if(bergamot)return Promise.resolve()
 return new Promise<void>((resolve,reject)=>{
  const m=loadBergamot({
   // Firefox starts small and lets the memory grow: less memory used in the end.
   INITIAL_MEMORY:41_943_040,
   print:()=>{},printErr:(x:string)=>console.warn('[offline translation]',x),
   onAbort:(e:any)=>reject(new Error('engine-abort '+String(e||''))),
   onRuntimeInitialized:async()=>{await Promise.resolve();bergamot=m;service=new m.BlockingService({cacheSize:0});resolve()},
   wasmBinary:bytes(wasm),
  })
 })
}

const config=(o:Record<string,string>)=>'\n'+Object.entries(o).map(([k,v])=>'            '+k+': '+v).join('\n')+'\n            '

function load(from:string,to:string,files?:Record<string,{name:string,buffer:ArrayBuffer}>){
 const key=from+'>'+to
 if(models.has(key)){const m=models.get(key);models.delete(key);models.set(key,m);return}
 if(!files)throw new Error('need-files')
 const mem=(type:string)=>{const f=files[type];if(!f)return null;const b=bytes(f.buffer);const x=new bergamot.AlignedMemory(b.byteLength,ALIGN[type]);x.getByteArrayView().set(b);return x}
 const vocabs=new bergamot.AlignedMemoryList()
 if(files.vocab)vocabs.push_back(mem('vocab'))
 else if(files.srcvocab&&files.trgvocab){vocabs.push_back(mem('srcvocab'));vocabs.push_back(mem('trgvocab'))}
 else throw new Error('vocabulary missing')
 const model=new bergamot.TranslationModel(from,to,config({
  'beam-size':'1',normalize:'1.0','word-penalty':'0','max-length-break':'128','mini-batch-words':'1024',
  workspace:'128','max-length-factor':'2.0','skip-cost':'true','cpu-threads':'0',quiet:'true','quiet-translation':'true',
  'gemm-precision':files.model.name.endsWith('intgemm8.bin')?'int8shiftAll':'int8shiftAlphaAll',alignment:'soft',
 }),mem('model'),mem('lex'),vocabs,null)
 models.set(key,model)
 // Keep a few: a model takes tens of MB.
 while(models.size>KEEP){const[k,m]=models.entries().next().value as[string,any];models.delete(k);try{m.delete()}catch{}}
}

// Spaces around the text are kept as they are; soft hyphens break the words for the engine.
const EDGES=/^(\s*)([\s\S]*?)(\s*)$/
function translate(pairs:[string,string][],texts:string[],html:boolean){
 const list=pairs.map(([f,t])=>{const m=models.get(f+'>'+t);if(!m)throw new Error('model not loaded '+f+'>'+t);return m})
 const out=texts.slice(),parts:{i:number,before:string,after:string}[]=[]
 const messages=new bergamot.VectorString(),options=new bergamot.VectorResponseOptions()
 try{
  texts.forEach((t,i)=>{const m=EDGES.exec(t)!;const text=m[2].replaceAll('­','');if(!text)return;parts.push({i,before:m[1],after:m[3]});messages.push_back(text);options.push_back({qualityScores:false,alignment:true,html})})
  if(!parts.length)return out
  const r=list.length===1?service.translate(list[0],messages,options):service.translateViaPivoting(list[0],list[1],messages,options)
  parts.forEach((p,k)=>{out[p.i]=p.before+r.get(k).getTranslatedText()+p.after})
  try{r.delete()}catch{}
  return out
 }finally{messages.delete();options.delete()}
}

// An error the engine throws outside a message (its setup is asynchronous) would leave the page
// waiting: it is passed on, and the page gives up on this engine.
ctx.addEventListener('unhandledrejection',(e:any)=>ctx.postMessage({fatal:String(e?.reason?.message||e?.reason||'engine error')}))
ctx.addEventListener('error',(e:any)=>ctx.postMessage({fatal:String(e?.message||'engine error')}))
ctx.onmessage=async({data}:MessageEvent)=>{
 const{id,type}=data||{}
 try{
  if(type==='init'){await init(data.wasm);ctx.postMessage({id,ok:true});return}
  if(!bergamot)throw new Error('engine not started')
  if(type==='load'){load(data.from,data.to,data.files);ctx.postMessage({id,ok:true});return}
  if(type==='translate'){ctx.postMessage({id,ok:true,texts:translate(data.pairs,data.texts,data.html!==false)});return}
  throw new Error('unknown message '+type)
 }catch(e:any){ctx.postMessage({id,error:String(e?.message||e)})}
}
