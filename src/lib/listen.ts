// Recognizing the language of a video's audio by listening, on this device: Whisper tiny (OpenAI,
// MIT) run by onnxruntime-web in a worker (src/workers/listen.worker.ts) on about 25 s of the
// stream (lib/listen-sample.ts). For the servers whose name, track list and stream say nothing
// (lib/audio-lang.ts); never on mobile data; one stream at a time. Nothing is sent anywhere: the
// sound is read from the stream as the player would, and stays on the device.
// The files (about 26 MB) are downloaded once from this repo's "listen-model" release (made by
// scripts/listen-model/build.py from Whisper tiny's ONNX export by k2-fsa/sherpa-onnx), checked
// against the SHA-256 written here, and kept on the device (IndexedDB).
import{onMobileData}from'./data-saver'
import{listenedTo,noteHeard,serverKey}from'./audio-lang'
import{RATE,sampleAudio}from'./listen-sample'

export const LISTEN_FILES='https://github.com/madaratn/NovelReader-Windows/releases/download/listen-model/'
type ListenFile={name:string,size:number,sha256:string}
const FILES:Record<'wasm'|'encoder'|'weights'|'lid',ListenFile>={
 wasm:{name:'ort-wasm-1.31.1.wasm.zst',size:2580889,sha256:'b535146fc2e680c568fe6e0dfa10e60d412f9754043e629a8c88a7db9d4e5c8d'},
 encoder:{name:'whisper-tiny-encoder.onnx.zst',size:41011,sha256:'19a441ec9c8cda1284dd45abb15f1acfc1c97f2c2f7f722ea5f2efbc59285395'},
 weights:{name:'whisper-tiny-encoder-f16.bin.zst',size:16836915,sha256:'8943ecb6e93ec74007e776d6c964a73fb0502864cb0fe08c00b6967e4e6ec676'},
 lid:{name:'whisper-tiny-lid.bin.zst',size:6281221,sha256:'3deedc0af7506a59816d3aa5afc029d331549f1639642ae55d53de64dc23aaa2'},
}
// (UI tests put small stand-ins here.)
const files=():typeof FILES=>(globalThis as any).__nrListenFiles||FILES
const filesUrl=()=>String((globalThis as any).__nrListenBase||LISTEN_FILES)
export const listenBytes=()=>Object.values(files()).reduce((n,f)=>n+f.size,0)

// ---- Can this device run it: WebAssembly with SIMD, a worker, decoding sound, IndexedDB ('engine'
// when not); and the memory it takes while it listens, about 350 MB ('memory': 1 GB or less). -------
let support:''|'engine'|'memory'|null=null
export function listenSupport(){
 if(support!==null)return support
 try{
  // The smallest module using a SIMD instruction (i8x16.splat).
  const simd=Uint8Array.of(0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11)
  const ok=typeof WebAssembly==='object'&&WebAssembly.validate(simd)&&typeof Worker!=='undefined'&&typeof indexedDB!=='undefined'
   &&!!((globalThis as any).OfflineAudioContext||(globalThis as any).webkitOfflineAudioContext)&&!!globalThis.crypto?.subtle
  const memory=Number((globalThis as any).navigator?.deviceMemory)
  support=!ok?'engine':memory&&memory<2?'memory':''
 }catch{support='engine'}
 return support}
export const listenSupported=()=>listenSupport()==='' 

// ---- The files kept (key: their SHA-256) ----------------------------------------------------------
let dbp:Promise<IDBDatabase>|null=null
function db(){return dbp??=new Promise((res,rej)=>{const r=indexedDB.open('nr-listen',1);r.onupgradeneeded=()=>{r.result.createObjectStore('files')};r.onsuccess=()=>res(r.result);r.onerror=()=>{dbp=null;rej(r.error)}})}
async function idb<T>(mode:IDBTransactionMode,fn:(s:IDBObjectStore)=>IDBRequest|void):Promise<T>{
 const d=await db()
 return new Promise((res,rej)=>{const tx=d.transaction('files',mode);const rq=fn(tx.objectStore('files'));tx.oncomplete=()=>res((rq as IDBRequest|undefined)?.result as T);tx.onerror=()=>rej(tx.error);tx.onabort=()=>rej(tx.error)})}
const hex=(b:ArrayBuffer)=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')

// On the PC the main process downloads them (the page may not read GitHub's downloads: no CORS);
// on the phone the page does, through the app. A download the network stops answering fails (after
// 60 s without a byte, or 5 min for a whole answer on the phone, which comes in one piece) instead
// of waiting for ever: the button comes back.
const within=<T>(p:Promise<T>,ms:number):Promise<T>=>{let t:any;return Promise.race([p,new Promise<T>((_,ko)=>{t=setTimeout(()=>ko(new Error('the network stopped answering')),ms)})]).finally(()=>clearTimeout(t))}
async function fetchBytes(url:string,size:number,onBytes:(n:number)=>void):Promise<ArrayBuffer>{
 const nr:any=(globalThis as any).novelReader
 if(nr?.translatorFetch&&url.startsWith(LISTEN_FILES)){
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
export type ListenState={phase:'absent'|'downloading'|'ready'|'error',done?:number,total?:number,error?:string}
const READY='listenReady'
let state:ListenState={phase:(()=>{try{return localStorage.getItem(READY)==='1'}catch{return false}})()?'ready':'absent'}
export const listenState=()=>state
const tell=(name:string)=>{if(typeof window!=='undefined')window.dispatchEvent(new Event(name))}
function setState(s:ListenState){state=s;try{if(s.phase==='ready')localStorage.setItem(READY,'1');else if(s.phase==='absent')localStorage.removeItem(READY)}catch{};tell('nr-listen')}

let installing:Promise<void>|null=null
/** Downloads what is missing, checks it, keeps it. */
export function installListen():Promise<void>{
 return installing??=(async()=>{
  try{
   const have=new Set((await idb<IDBValidKey[]>('readonly',s=>s.getAllKeys()).catch(()=>[])).map(String))
   const todo=Object.values(files()).filter(f=>!have.has(f.sha256)),total=todo.reduce((n,f)=>n+f.size,0)
   let done=0,said=0
   setState({phase:'downloading',done,total})
   for(const f of todo){
    const bytes=await fetchBytes(filesUrl()+f.name,f.size,n=>{if(Date.now()-said>200){said=Date.now();setState({phase:'downloading',done:done+n,total})}})
    if(hex(await crypto.subtle.digest('SHA-256',bytes))!==f.sha256)throw new Error(f.name+' arrived damaged (SHA-256 differs)')
    await idb('readwrite',s=>s.put(bytes,f.sha256))
    done+=f.size;setState({phase:'downloading',done,total})}
   setState({phase:'ready'})
  }catch(e:any){setState({phase:'error',error:String(e?.message||e)});throw e}
  finally{installing=null}})()}
/** Removes the files (and what was heard stays: it is still true). */
export async function removeListen(){
 stop()
 await idb('readwrite',s=>s.clear()).catch(()=>{})
 setState({phase:'absent'})}

// ---- The engine (a worker, stopped 20 s after its last work: it holds about 300 MB) --------------
type Port={postMessage:(m:any,t?:Transferable[])=>void,onmessage:((e:{data:any})=>void)|null,terminate:()=>void}
let port:Port|null=null,started:Promise<void>|null=null,seq=0,idle:any=null
const waiting=new Map<number,{res:(v:any)=>void,rej:(e:any)=>void}>()
async function makePort():Promise<Port>{
 const test=(globalThis as any).__nrListenEngine
 if(typeof test==='function')return test()
 const{default:ListenWorker}=await import('../workers/listen.worker?worker&inline')
 return new ListenWorker() as any}
function call(msg:any,transfer:Transferable[]=[]):Promise<any>{
 const id=++seq
 return new Promise((res,rej)=>{waiting.set(id,{res,rej});port!.postMessage({...msg,id},transfer)})}
function stop(){clearTimeout(idle);try{port?.terminate()}catch{};port=null;started=null;for(const w of waiting.values())w.rej(new Error('listener stopped'));waiting.clear()}
function engine(){
 clearTimeout(idle)
 if(!started){
  started=(async()=>{
   port=await makePort()
   port.onmessage=({data})=>{
    if(data?.fatal){for(const w of waiting.values())w.rej(new Error(data.fatal));waiting.clear();stop();return}
    const w=waiting.get(data?.id);if(!w)return;waiting.delete(data.id);data.error?w.rej(new Error(data.error)):w.res(data)}
   ;(port as any).onerror=(e:any)=>{for(const w of waiting.values())w.rej(new Error(String(e?.message||'the listener stopped')));waiting.clear();stop()}
   const f=files(),kept:Record<string,ArrayBuffer>={}
   for(const[k,x]of Object.entries(f)){const b=await idb<ArrayBuffer|undefined>('readonly',s=>s.get(x.sha256));if(!b){stop();setState({phase:'absent'});throw new Error('files missing')}kept[k]=b}
   let timer:any
   await Promise.race([call({type:'init',...kept},Object.values(kept)),new Promise((_,ko)=>{timer=setTimeout(()=>ko(new Error('the listener did not start in 60 s')),60000)})]).finally(()=>clearTimeout(timer))
  })()
  started.catch(()=>stop())}
 return started}
const rest=()=>{clearTimeout(idle);idle=setTimeout(()=>{if(!waiting.size&&!listening.size)stop()},20000)}

// ---- Listening -------------------------------------------------------------------------------------
export type Heard={lang:string,p:number}
// Hindi and Urdu sound the same (Whisper tells them apart by the script of its transcripts): a dub
// heard as either is Hindi, by far the more common. Whisper writes Javanese "jw".
const SAME:Record<string,string>={ur:'hi',nn:'no',jw:'jv'}
/** The language heard, when it is clear: speech (not only music), and one language at 50 % at least. */
export function heardFrom(r:{langs:{lang:string,p:number}[],noSpeech:number}):Heard{
 const sum=new Map<string,number>()
 for(const x of r.langs||[]){const l=SAME[x.lang]||x.lang;sum.set(l,(sum.get(l)||0)+x.p)}
 const[lang,p]=[...sum.entries()].sort((a,b)=>b[1]-a[1])[0]||['',0]
 return r.noSpeech>0.6||p<0.5?{lang:'',p}:{lang,p}}

const running=new Map<string,Promise<Heard|null>>(),listening=new Set<string>()
let queue:Promise<unknown>=Promise.resolve()
export const isListening=(video:any)=>listening.has(String(video?.streamUrl||''))
/** Can listen now: the files are here, on Wi-Fi (or a cable), online. */
export const canListen=()=>state.phase==='ready'&&listenSupported()&&!onMobileData()&&!(typeof navigator!=='undefined'&&navigator.onLine===false)
/** Listens to [video]'s stream (once per server of a title: lib/audio-lang.ts keeps what was heard). */
export function listenTo(video:any,o:{title:string}):Promise<Heard|null>{
 const url=String(video?.streamUrl||''),sid=String(video?.sourceId||''),title=String(o.title||'')
 if(!canListen()||!/^https?:\/\//.test(url)||!sid||!title||listenedTo(video,title))return Promise.resolve(null)
 const run=running.get(url);if(run)return run
 const p=queue.then(async()=>{
  if(listenedTo(video,title))return null
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),90000)
  listening.add(url);tell('nr-audio-lang')
  try{
   const pcm=await sampleAudio(url,ctl.signal)
   if(!pcm||pcm.length<2*RATE){noteHeard(sid,title,serverKey(video),'',0);return null}
   await engine()
   const heard=heardFrom(await call({type:'detect',pcm},[pcm.buffer]))
   noteHeard(sid,title,serverKey(video),heard.lang,heard.p*100)
   return heard
  }catch(e:any){console.warn('[novelreader] listening',String(e?.message||e).slice(0,160));return null}
  finally{clearTimeout(timer);listening.delete(url);running.delete(url);rest();tell('nr-audio-lang')}})
 queue=p.catch(()=>{})
 running.set(url,p)
 return p}

// For the checks with the real files (tests/ui/listen-real.spec.ts, scripts/android-smoke.cjs on the
// emulator): download them, and the language of a sound.
;(globalThis as any).__nrListenInstall=installListen
;(globalThis as any).__nrListenState=listenState
;(globalThis as any).__nrListenPcm=async(pcm:Float32Array)=>{await engine();const r=await call({type:'detect',pcm});rest();return{...r,heard:heardFrom(r)}}
