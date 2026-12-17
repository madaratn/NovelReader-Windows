// The native engine that runs the voices' model: ONNX Runtime in the PC's main process
// (electron/voices.cjs) or in the phone's app (VoicesPlugin.java), the same model file, with the
// processor's cores (a few seconds of speech in about a second). The page hands it the tokens, a
// style and a speed (lib/voices/kokoro.ts) and gets the sound back, 24 000 samples a second.
// (UI tests give a stand-in: window.__nrVoiceEngine.)
export type Engine={
 /** ready: the model is there and the engine runs; engine: false where it cannot run (32-bit phones). */
 model():Promise<{ready:boolean,engine?:boolean}>
 install(file:{url:string,sha256:string,size:number},onBytes:(n:number)=>void):Promise<void>
 synth(ids:number[],style:Float32Array,speed:number):Promise<Float32Array>
 remove():Promise<void>
 release():void
}
export function engine():Engine|null{
 const fake=(globalThis as any).__nrVoiceEngine
 if(fake)return fake
 const nr=(globalThis as any).novelReader
 if(typeof nr?.voicesSynth!=='function')return null
 return{
  model:async()=>{const r=await nr.voicesModel();return{ready:!!r?.ready,engine:r?.engine!==false}},
  install:async(file,onBytes)=>{
   const off=nr.onVoicesProgress?.((p:any)=>onBytes(Number(p?.done)||0))
   try{const r=await nr.voicesInstall(file);if(!r?.ok)throw new Error(r?.error||'the download failed')}
   finally{try{off?.()}catch{}}},
  synth:async(ids,style,speed)=>{const r=await nr.voicesSynth({ids,style:Array.from(style),speed});return r instanceof Float32Array?r:new Float32Array(r)},
  remove:async()=>{await nr.voicesRemove?.()},
  release:()=>{try{nr.voicesRelease?.()}catch{}},
 }}

// Whether the engine runs here, asked once: the phone app has it for 64-bit ARM phones only, and a
// phone without it is not offered the voices (rather than a download that could not be used).
let works:Promise<boolean>|null=null,known:boolean|undefined
export function engineWorks():Promise<boolean>{
 return works??=(async()=>{
  const e=engine();if(!e)return known=false
  try{return known=(await e.model()).engine!==false}
  catch{works=null;return true}})()} // (asked again next time; the download would say what is wrong)
export const engineKnown=()=>known
