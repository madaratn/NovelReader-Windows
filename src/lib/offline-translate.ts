// Offline translation on this device, with Firefox's translator: its engine (Bergamot, compiled
// to WebAssembly) and its language models (MPL-2.0), downloaded the first time a language is
// used, then kept on the device. They come from this repo's "offline-translator" release, a copy
// of Mozilla's Remote Settings files (Mozilla's file server refuses browsers other than Firefox:
// scripts/offline-translator-mirror.mjs, .github/workflows/offline-translator.yml).
// - About 1.2 MB for the engine, about 25 MB per language direction (en→fr, ko→en…).
//   Models go through English: ko→fr is ko→en then en→fr (two models), as in Firefox.
// - Each file is checked against the SHA-256 Mozilla publishes before it is kept.
// - The engine runs in a worker (src/workers/offline-translate.worker.ts), started only when
//   needed (its code is a separate chunk).
// - No limit and no request per chapter: the answer when Google refuses a connection.
// Errors: "offline-unsupported" (no model for these languages), "offline-download" (a file could
// not be downloaded), "offline-failed" (the engine failed); then " — " and the details.
import{offlineFail,type OfflinePlan,type OfflineRecords,planOffline,offlineCode,guessLanguage}from'./offline-plan'

export{guessLanguage,offlineCode}
export type OfflineProgress={phase:'download'|'translate',done:number,total:number}

export const MIRROR='https://github.com/madaratn/NovelReader-Windows/releases/download/offline-translator/'
const RECORDS_FOR=24*3600*1000

const android=()=>{const C=(window as any).Capacitor;return C?.isNativePlatform?.()&&C.getPlatform?.()==='android'}

// --- What is kept: the files (key: their SHA-256), and the list of records.
let dbp:Promise<IDBDatabase>|null=null
function db(){return dbp??=new Promise((res,rej)=>{const r=indexedDB.open('nr-offline-translate',1);r.onupgradeneeded=()=>{const d=r.result;d.createObjectStore('files');d.createObjectStore('meta')};r.onsuccess=()=>res(r.result);r.onerror=()=>{dbp=null;rej(r.error)}})}
async function idb<T>(store:string,mode:IDBTransactionMode,fn:(s:IDBObjectStore)=>IDBRequest|void):Promise<T>{
 const d=await db()
 return new Promise((res,rej)=>{const tx=d.transaction(store,mode);const rq=fn(tx.objectStore(store));tx.oncomplete=()=>res((rq as IDBRequest|undefined)?.result as T);tx.onerror=()=>rej(tx.error);tx.onabort=()=>rej(tx.error)})
}
type Kept={bytes:ArrayBuffer,name:string,size:number,at:number,from:string,to:string}

// A file of the release, with its size as it comes. On the PC the main process downloads it (the
// page may not read GitHub's downloads: no CORS); on the phone the page does, through the app.
async function fetchBytes(url:string,size:number,onBytes?:(n:number)=>void):Promise<ArrayBuffer>{
 const nr:any=(window as any).novelReader
 if(nr?.translatorFetch){
  const off=nr.onTranslatorProgress?.((p:{url:string,done:number})=>{if(p.url===url)onBytes?.(p.done)})
  try{
   const r=await nr.translatorFetch(url)
   if(r?.status!==200||!r.bytes)throw new Error('HTTP '+(r?.status??'?'))
   const b=r.bytes as Uint8Array
   if(size&&b.byteLength>size)throw new Error('larger than announced')
   onBytes?.(b.byteLength)
   return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength) as ArrayBuffer
  }finally{try{off?.()}catch{}}
 }
 const res=await fetch(url)
 if(!res.ok)throw new Error('HTTP '+res.status)
 const reader=size?res.body?.getReader():null
 if(!reader){const b=await res.arrayBuffer();if(size&&b.byteLength>size)throw new Error('larger than announced');onBytes?.(b.byteLength);return b}
 const buf=new Uint8Array(size);let at=0
 for(;;){const{done,value}=await reader.read();if(done)break;if(at+value.length>size)throw new Error('larger than announced');buf.set(value,at);at+=value.length;onBytes?.(at)}
 return buf.buffer.slice(0,at)
}

async function records():Promise<OfflineRecords>{
 const saved=await idb<{at:number}&OfflineRecords|undefined>('meta','readonly',s=>s.get('records')).catch(()=>undefined)
 if(saved&&Date.now()-saved.at<RECORDS_FOR)return saved
 try{
  const index=JSON.parse(new TextDecoder().decode(await fetchBytes(MIRROR+'index.json',0)))
  const fresh={at:Date.now(),wasm:index.wasm||[],models:index.models||[]}
  idb('meta','readwrite',s=>s.put(fresh,'records')).catch(()=>{})
  return fresh
 }catch(e:any){
  if(saved)return saved // offline: the list kept earlier still says which files to use
  throw offlineFail('offline-download','list of languages: '+String(e?.message||e))
 }
}

async function planFor(texts:string[],to:string,from?:string){
 const source=from&&from!=='auto'?offlineCode(from):guessLanguage(texts),target=offlineCode(to)
 if(source===target)return{source,target,plan:null as OfflinePlan|null}
 const plan=planOffline(await records(),source,target,!!android())
 if(!plan)throw offlineFail('offline-unsupported',source+' → '+target)
 return{source,target,plan}
}
const keptKeys=()=>idb<IDBValidKey[]>('files','readonly',s=>s.getAllKeys()).then(k=>new Set(k.map(String))).catch(()=>new Set<string>())
const filesOf=(plan:OfflinePlan)=>[plan.engine,...plan.pairs.flatMap(p=>Object.values(p.files))]

// What is still to download for these texts (0: ready). -1: the offline translator cannot help
// (languages it does not have, the list unavailable, or the text already in that language).
export async function offlineMissingBytes(texts:string[],to:string,from?:string){
 try{const{plan}=await planFor(texts,to,from);if(!plan)return -1;const have=await keptKeys();return filesOf(plan).filter(r=>!have.has(r.attachment.hash)).reduce((n,r)=>n+r.attachment.size,0)}
 catch{return -1}
}
export const offlineReadyFor=async(texts:string[],to:string,from?:string)=>await offlineMissingBytes(texts,to,from)===0

const hex=(b:ArrayBuffer)=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')
// One download at a time: a second chapter asking for the same language waits, then finds the
// files already kept.
let queue:Promise<unknown>=Promise.resolve()
function download(plan:OfflinePlan,onProgress?:(p:OfflineProgress)=>void){
 const run=queue.then(()=>downloadNow(plan,onProgress))
 queue=run.catch(()=>{})
 return run
}
async function downloadNow(plan:OfflinePlan,onProgress?:(p:OfflineProgress)=>void){
 const have=await keptKeys(),todo=filesOf(plan).filter(r=>!have.has(r.attachment.hash))
 const total=todo.reduce((n,r)=>n+r.attachment.size,0);let done=0
 for(const r of todo){
  let bytes:ArrayBuffer
  try{bytes=await fetchBytes(MIRROR+r.attachment.location,r.attachment.size,n=>onProgress?.({phase:'download',done:done+n,total}))}
  catch(e:any){throw offlineFail('offline-download',r.name+' '+String(e?.message||e))}
  if(hex(await crypto.subtle.digest('SHA-256',bytes))!==r.attachment.hash)throw offlineFail('offline-download',r.name+' arrived damaged (SHA-256 differs)')
  await idb('files','readwrite',s=>s.put({bytes,name:r.name,size:bytes.byteLength,at:Date.now(),from:r.sourceLanguage||'',to:r.targetLanguage||''} as Kept,r.attachment.hash))
  done+=r.attachment.size;onProgress?.({phase:'download',done,total})
 }
}
const kept=async(hash:string)=>{const k=await idb<Kept|undefined>('files','readonly',s=>s.get(hash));if(!k)throw offlineFail('offline-download','a file is missing, download it again');return k}

// --- The engine.
type Port={postMessage:(m:any,t?:Transferable[])=>void,onmessage:((e:{data:any})=>void)|null,terminate:()=>void}
let port:Port|null=null,started:Promise<void>|null=null,seq=0
const waiting=new Map<number,{res:(v:any)=>void,rej:(e:any)=>void}>()
async function makePort():Promise<Port>{
 // UI tests put a stand-in here; the app starts the real worker.
 const test=(window as any).__nrOfflineEngine
 if(typeof test==='function')return test()
 const{default:OfflineWorker}=await import('../workers/offline-translate.worker?worker&inline')
 return new OfflineWorker() as any
}
function call(msg:any,transfer:Transferable[]=[]):Promise<any>{
 const id=++seq
 return new Promise((res,rej)=>{waiting.set(id,{res,rej});port!.postMessage({...msg,id},transfer)})
}
function stop(){try{port?.terminate()}catch{};port=null;started=null;for(const w of waiting.values())w.rej(offlineFail('offline-failed','engine stopped'));waiting.clear()}
async function engine(plan:OfflinePlan){
 if(!started){
  started=(async()=>{
   port=await makePort()
   port.onmessage=({data})=>{
    if(data?.fatal){for(const w of waiting.values())w.rej(offlineFail('offline-failed',data.fatal));waiting.clear();stop();return}
    const w=waiting.get(data?.id);if(!w)return;waiting.delete(data.id);data.error?w.rej(offlineFail('offline-failed',data.error)):w.res(data)
   }
   ;(port as any).onerror=(e:any)=>{const m=String(e?.message||'the engine stopped');for(const w of waiting.values())w.rej(offlineFail('offline-failed',m));waiting.clear();stop()}
   const k=await kept(plan.engine.attachment.hash)
   // A worker that never starts (a page rule, a broken WebView) must not leave the reader waiting.
   let timer:any
   await Promise.race([call({type:'init',wasm:k.bytes},[k.bytes]),new Promise((_,ko)=>{timer=setTimeout(()=>ko(offlineFail('offline-failed','the engine did not start in 60 s')),60000)})]).finally(()=>clearTimeout(timer))
  })()
  started.catch(()=>stop())
 }
 return started
}
async function load(pair:OfflinePlan['pairs'][number]){
 const quick=await call({type:'load',from:pair.from,to:pair.to}).then(()=>true,()=>false)
 if(quick)return
 const files:Record<string,{name:string,buffer:ArrayBuffer}>={},transfer:ArrayBuffer[]=[]
 for(const[type,r]of Object.entries(pair.files)){const k=await kept(r.attachment.hash);files[type]={name:r.name,buffer:k.bytes};transfer.push(k.bytes)}
 await call({type:'load',from:pair.from,to:pair.to,files},transfer)
}

// Paragraphs in groups of about 1,200 words: progress shows, and the engine's memory stays low.
export function offlineGroups(texts:string[],words=1200,items=24){
 const out:number[][]=[];let cur:number[]=[],n=0
 texts.forEach((t,i)=>{const w=(t.replace(/<[^>]*>/g,' ').match(/\S+/g)||[]).length||1;if(cur.length&&(n+w>words||cur.length>=items)){out.push(cur);cur=[];n=0}cur.push(i);n+=w})
 if(cur.length)out.push(cur)
 return out
}

// Translate paragraphs (HTML) on this device. Downloads what is missing first.
export async function offlineTranslate(texts:string[],to:string,opts:{from?:string,html?:boolean,onProgress?:(p:OfflineProgress)=>void}={}){
 const list=(texts||[]).map(x=>String(x||''))
 const{plan}=await planFor(list,to,opts.from)
 if(!plan)return list.slice()
 await download(plan,opts.onProgress)
 await engine(plan)
 for(const pair of plan.pairs)await load(pair)
 const out=list.slice(),groups=offlineGroups(list)
 let done=0;opts.onProgress?.({phase:'translate',done,total:list.length})
 for(const g of groups){
  const r=await call({type:'translate',pairs:plan.pairs.map(p=>[p.from,p.to]),texts:g.map(i=>list[i]),html:opts.html!==false})
  g.forEach((i,k)=>{out[i]=String(r.texts[k]??list[i])})
  done+=g.length;opts.onProgress?.({phase:'translate',done,total:list.length})
 }
 return out
}

// The files kept on this device, for the menu.
export async function offlineStorage(){
 const items=await idb<Kept[]>('files','readonly',s=>s.getAll()).catch(()=>[] as Kept[])
 const langs=new Set<string>();for(const k of items){if(k.from&&k.from!=='en')langs.add(k.from);if(k.to&&k.to!=='en')langs.add(k.to)}
 return{bytes:items.reduce((n,k)=>n+(k.size||0),0),languages:[...langs].sort()}
}
export async function deleteOfflineFiles(){
 stop()
 await idb('files','readwrite',s=>s.clear())
}
// For the checks on the emulator and in the packaged PC app (scripts/android-smoke.cjs,
// electron/main.cjs): the real engine, the real files, the page's own rules.
;(globalThis as any).__nrOfflineTranslate=offlineTranslate
