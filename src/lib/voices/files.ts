// The files of the literature voices (about 100 MB), downloaded once from this repo's "voices-model"
// release (made by scripts/voices-model/build.py from their public sources), checked against the
// SHA-256 written here. The model goes to the phone's or the PC's own storage, where the native
// engine reads it (lib/voices/engine.ts); the rest (the pronunciation dictionaries, the voices'
// styles, the network for unknown words) is kept by the page (IndexedDB).
import{decompress}from'fzstd'
import{G2P,type Lexicon}from'./g2p'
import{weightsOf,makeFallback}from'./fallback'
import{styleTableOk,styleFor,pieces,VOICES,SAMPLE_RATE}from'./kokoro'
import{engine}from'./engine'

export const VOICE_FILES='https://github.com/madaratn/NovelReader-Windows/releases/download/voices-model/'
type VoiceFile={name:string,size:number,sha256:string}
const FILES:Record<'model'|'styles'|'us'|'gb'|'fallback',VoiceFile>={
 model:{name:'kokoro-v1.0.int8.onnx',size:92361271,sha256:'6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb'},
 styles:{name:'kokoro-voices-en-v1.bin.zst',size:1686104,sha256:'a818db3459531dfa5585835c410e3bbdc00bbc90be9f59c77ccfc513293e23e1'},
 us:{name:'misaki-us-0.7.4.json.zst',size:1180606,sha256:'f67832e43ae3831ed483f26b4f146b88aab18f4299289950211e68700689c1f6'},
 gb:{name:'misaki-gb-0.7.4.json.zst',size:1258645,sha256:'9af6627c021818572acda7ef61d162fdacc2e4160ee82a99780d03b5a9c819a9'},
 fallback:{name:'g2p-en-2.1.0.bin.zst',size:3098877,sha256:'0828e9554a08e1b37a97c99c0ffad66059e6da105b11057406afa1f08eff2bf6'},
}
// (UI tests put small stand-ins here.)
const files=():typeof FILES=>(globalThis as any).__nrVoiceFiles||FILES
const filesUrl=()=>String((globalThis as any).__nrVoiceBase||VOICE_FILES)
export const voiceBytes=()=>Object.values(files()).reduce((n,f)=>n+f.size,0)
const pageFiles=()=>{const f=files();return[f.styles,f.us,f.gb,f.fallback]}

// ---- Kept by the page (key: their SHA-256) -------------------------------------------------------
let dbp:Promise<IDBDatabase>|null=null
function db(){return dbp??=new Promise((res,rej)=>{const r=indexedDB.open('nr-voices',1);r.onupgradeneeded=()=>{r.result.createObjectStore('files')};r.onsuccess=()=>res(r.result);r.onerror=()=>{dbp=null;rej(r.error)}})}
async function idb<T>(mode:IDBTransactionMode,fn:(s:IDBObjectStore)=>IDBRequest|void):Promise<T>{
 const d=await db()
 return new Promise((res,rej)=>{const tx=d.transaction('files',mode);const rq=fn(tx.objectStore('files'));tx.oncomplete=()=>res((rq as IDBRequest|undefined)?.result as T);tx.onerror=()=>rej(tx.error);tx.onabort=()=>rej(tx.error)})}
const hex=(b:ArrayBuffer)=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')

// On the PC the main process downloads them (the page may not read GitHub's downloads: no CORS);
// on the phone the page does, through the app. A network that stops answering fails the download.
const within=<T>(p:Promise<T>,ms:number):Promise<T>=>{let t:any;return Promise.race([p,new Promise<T>((_,ko)=>{t=setTimeout(()=>ko(new Error('the network stopped answering')),ms)})]).finally(()=>clearTimeout(t))}
async function fetchBytes(url:string,size:number,onBytes:(n:number)=>void):Promise<ArrayBuffer>{
 const nr:any=(globalThis as any).novelReader
 if(nr?.translatorFetch&&url.startsWith(VOICE_FILES)){
  const off=nr.onTranslatorProgress?.((p:{url:string,done:number})=>{if(p.url===url)onBytes(p.done)})
  try{
   const r:any=await within(nr.translatorFetch(url),10*60e3)
   if(r?.status!==200||!r.bytes)throw new Error('HTTP '+(r?.status??'?'))
   const b=r.bytes as Uint8Array
   if(b.byteLength>size)throw new Error('larger than announced')
   onBytes(b.byteLength)
   return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength) as ArrayBuffer
  }finally{try{off?.()}catch{}}}
 const res=await within(fetch(url),5*60e3)
 if(!res.ok)throw new Error('HTTP '+res.status)
 const reader=res.body?.getReader()
 if(!reader){const b=await within(res.arrayBuffer(),5*60e3);if(b.byteLength>size)throw new Error('larger than announced');onBytes(b.byteLength);return b}
 const buf=new Uint8Array(size);let at=0
 try{for(;;){const{done,value}=await within(reader.read(),60e3);if(done)break;if(at+value.length>size)throw new Error('larger than announced');buf.set(value,at);at+=value.length;onBytes(at)}}
 catch(e){reader.cancel().catch(()=>{});throw e}
 return buf.buffer.slice(0,at)}

// ---- State: absent, downloading (done/total bytes), ready, error --------------------------------
export type VoicesState={phase:'absent'|'downloading'|'ready'|'error',done?:number,total?:number,error?:string}
const READY='voicesReady'
let state:VoicesState={phase:(()=>{try{return localStorage.getItem(READY)==='1'}catch{return false}})()?'ready':'absent'}
export const voicesState=()=>state
function setState(s:VoicesState){state=s;try{if(s.phase==='ready')localStorage.setItem(READY,'1');else if(s.phase==='absent')localStorage.removeItem(READY)}catch{};if(typeof window!=='undefined')window.dispatchEvent(new Event('nr-voices'))}

let installing:Promise<void>|null=null
/** Downloads what is missing (the page's files, then the model for the engine), checks it, keeps it. */
export function installVoices():Promise<void>{
 return installing??=(async()=>{
  await null // ("installing" is set before anything here can end)
  try{
   const e=engine()
   if(!e)throw new Error('engine')
   const have=new Set((await idb<IDBValidKey[]>('readonly',s=>s.getAllKeys()).catch(()=>[])).map(String))
   const todo=pageFiles().filter(f=>!have.has(f.sha256)),model=files().model
   const modelReady=(await e.model().catch(()=>({ready:false}))).ready
   const total=todo.reduce((n,f)=>n+f.size,0)+(modelReady?0:model.size)
   let base=0
   setState({phase:'downloading',done:0,total})
   for(const f of todo){
    const bytes=await fetchBytes(filesUrl()+f.name,f.size,n=>setState({phase:'downloading',done:base+n,total}))
    if(hex(await crypto.subtle.digest('SHA-256',bytes))!==f.sha256)throw new Error('a file is not the expected one ('+f.name+')')
    await idb('readwrite',s=>s.put(bytes,f.sha256))
    base+=f.size}
   if(!modelReady)await e.install({url:filesUrl()+model.name,sha256:model.sha256,size:model.size},n=>setState({phase:'downloading',done:base+n,total}))
   setState({phase:'ready'})
  }catch(e:any){setState({phase:'error',error:String(e?.message||e)})}
  finally{installing=null}})()}

/** The voices are kept, files and model: false when the model went (the app's data was cleared). */
export async function voicesUsable():Promise<boolean>{
 const e=engine();if(!e||state.phase!=='ready')return false
 const ok=(await e.model().catch(()=>({ready:false}))).ready
 if(!ok)setState({phase:'absent'})
 return ok}

/** Removes the files (Settings, or a broken download). */
export async function removeVoices(){
 data.clear()
 await idb('readwrite',s=>s.clear()).catch(()=>{})
 await engine()?.remove().catch(()=>{})
 setState({phase:'absent'})}

// ---- What the page needs, loaded once (a G2P per accent, the styles) -----------------------------
const data=new Map<string,Promise<any>>()
async function kept(f:VoiceFile):Promise<Uint8Array>{
 const b=await idb<ArrayBuffer|undefined>('readonly',s=>s.get(f.sha256))
 if(!b){setState({phase:'absent'});throw new Error('the voices are not downloaded')}
 return decompress(new Uint8Array(b))}
const once=<T>(k:string,make:()=>Promise<T>):Promise<T>=>{let p=data.get(k);if(!p){p=make();p.catch(()=>data.delete(k));data.set(k,p)}return p}
const fallback=()=>once('fallback',async()=>{const b0=await kept(files().fallback),b=b0.byteOffset%4?b0.slice():b0;return makeFallback(weightsOf(new Float32Array(b.buffer,b.byteOffset,b.byteLength/4)))})
export const g2pFor=(british:boolean):Promise<G2P>=>once(british?'gb':'us',async()=>{
 const lex=JSON.parse(new TextDecoder().decode(await kept(british?files().gb:files().us))) as Lexicon
 return new G2P(lex,british,await fallback())})
export const styleTable=():Promise<Uint16Array>=>once('styles',async()=>{
 const b0=await kept(files().styles),b=b0.byteOffset%2?b0.slice():b0,t=new Uint16Array(b.buffer,b.byteOffset,b.byteLength/2)
 if(!styleTableOk(t))throw new Error('the voices file is not the expected one')
 return t})

// For the check on a real phone (scripts/android-smoke.cjs): the files downloaded as the reader does,
// then a sentence made into speech by the whole chain (pronunciation, styles, engine), not played.
;(globalThis as any).__nrVoicesInstall=async()=>{await installVoices();const s=voicesState();if(s.phase!=='ready')throw new Error(s.error||s.phase)}
;(globalThis as any).__nrVoicesSay=async(text:string,id:string)=>{
 const i=VOICES.findIndex(v=>v.id===id),e=engine()
 if(i<0||!e)throw new Error(e?'no such voice':'engine')
 const ph=(await g2pFor(VOICES[i].british)).phonemize(text),table=await styleTable(),list=pieces(ph)
 let samples=0,peak=0,finite=true
 for(const p of list){const a=await e.synth(p.ids,styleFor(table,i,p.ids.length),1);samples+=a.length;for(const x of a){if(!Number.isFinite(x))finite=false;else if(Math.abs(x)>peak)peak=Math.abs(x)}}
 return{phonemes:ph.phonemes,pieces:list.length,seconds:+(samples/SAMPLE_RATE).toFixed(2),peak:+peak.toFixed(3),finite}}
