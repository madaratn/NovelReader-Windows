// Music section: the stations' composer (src/lib/music-engine.ts) in its own thread, so the page
// stays smooth while a piece is written. The page (src/lib/music.ts) asks for a piece and gets
// its progress, then the piece itself:
//   {id, st, seed}       → {id, prog} … then {id, ok, wav, peaks, dur}  (or {id, error})
//   {cancel:id}          drops a piece no longer wanted (the person skipped ahead).
import{renderAsync}from'../lib/music-engine'

const ctx=self as any
const jobs:any[]=[],dead=new Set<number>()
let busy=false
async function run(){
 busy=true
 while(jobs.length){
  const m=jobs.shift();if(dead.delete(m.id))continue
  try{const r=await renderAsync(m.st,m.seed,p=>ctx.postMessage({id:m.id,prog:p}),()=>dead.has(m.id),40);ctx.postMessage({id:m.id,ok:1,wav:r.wav,peaks:r.peaks,dur:r.dur},[r.wav,r.peaks.buffer])}
  catch(e:any){if(!dead.delete(m.id))ctx.postMessage({id:m.id,error:String(e?.message||e)})}
 }
 busy=false
}
ctx.onmessage=(e:any)=>{const m=e.data;if(m?.cancel){dead.add(m.cancel);return}jobs.push(m);if(!busy)run()}
