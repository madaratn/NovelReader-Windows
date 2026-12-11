// The audio language listener, in its own thread: Whisper tiny's encoder in onnxruntime-web
// (WebAssembly, one thread), then its language step in plain JavaScript (lib/listen-lid.ts). The
// page (lib/listen.ts) downloads and keeps the files, cuts the sound and sends it here.
// Messages (each answered with {id, ok} or {id, error}):
//   {type:'init', wasm, encoder, weights, lid}   the files, zstd-compressed, as downloaded
//   {type:'detect', pcm}                16 kHz mono, at most 30 s → {langs:[{lang,p}…], noSpeech}
import*as ort from'onnxruntime-web/wasm'
import{decompress}from'fzstd'
import{FRAMES,MELS,logMel}from'../lib/listen-mel'
import{type Lid,lidStep,parseLid}from'../lib/listen-lid'

const ctx=self as any
let session:ort.InferenceSession|null=null,lid:Lid|null=null
const bytes=(b:ArrayBuffer)=>decompress(new Uint8Array(b))
// The encoder's weights come in float16 (half the download); the model reads them in float32.
function float32(half:Uint8Array):Uint8Array{
 const table=new Float32Array(65536)
 for(let h=0;h<65536;h++){const s=h&0x8000?-1:1,e=(h>>10)&31,f=h&1023;table[h]=e===0?s*f*2**-24:e===31?(f?NaN:s*Infinity):s*(1+f/1024)*2**(e-15)}
 const u=new Uint16Array(half.buffer,half.byteOffset,half.length>>1),out=new Float32Array(u.length)
 for(let i=0;i<u.length;i++)out[i]=table[u[i]]
 return new Uint8Array(out.buffer)}

async function init(d:{wasm:ArrayBuffer,encoder:ArrayBuffer,weights:ArrayBuffer,lid:ArrayBuffer}){
 if(session)return
 ort.env.wasm.wasmBinary=bytes(d.wasm)
 ort.env.wasm.numThreads=1 // (threads need a page isolated from other origins)
 ort.env.wasm.proxy=false
 lid=parseLid(bytes(d.lid))
 session=await ort.InferenceSession.create(bytes(d.encoder),{executionProviders:['wasm'],graphOptimizationLevel:'all',externalData:[{path:'encoder.data',data:float32(bytes(d.weights))}]})
 ort.env.wasm.wasmBinary=undefined}

async function detect(pcm:Float32Array){
 if(!session||!lid)throw new Error('not started')
 const mel=logMel(pcm)
 const out=await session.run({mel:new ort.Tensor('float32',mel,[1,MELS,FRAMES])})
 const k=out.n_layer_cross_k,v=out.n_layer_cross_v
 try{const r=lidStep(lid,k.data as Float32Array,v.data as Float32Array,Number(k.dims[2]));return{langs:r.langs.slice(0,5),noSpeech:r.noSpeech}}
 finally{try{k.dispose();v.dispose()}catch{}}}

ctx.addEventListener('unhandledrejection',(e:any)=>ctx.postMessage({fatal:String(e?.reason?.message||e?.reason||'listener error')}))
ctx.addEventListener('error',(e:any)=>ctx.postMessage({fatal:String(e?.message||'listener error')}))
ctx.onmessage=async({data}:MessageEvent)=>{
 const{id,type}=data||{}
 try{
  if(type==='init'){await init(data);ctx.postMessage({id,ok:true});return}
  if(type==='detect'){ctx.postMessage({id,ok:true,...await detect(data.pcm)});return}
  throw new Error('unknown message '+type)
 }catch(e:any){ctx.postMessage({id,error:String(e?.message||e)})}
}
