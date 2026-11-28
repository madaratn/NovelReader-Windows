// Puts the subtitles shown by the player back in time (the maths are in lib/sub-sync.ts).
// The film's sound comes:
// - on the PC, from ffmpeg (electron/subtitles.cjs): five minutes around the current
//   position, read in a few seconds, before anything is shown;
// - elsewhere (a phone, a video that is not served by this device), from the player itself
//   while the film plays: up to two minutes, stopping as soon as the answer is sure.
import{align,levelsFromSamples,speechFromLevels,STEP,type SyncResult}from'../lib/sub-sync'
import{capturable}from'./party-stream'

type Cue={start:number,end:number}
const LOCAL=/^http:\/\/(127\.0\.0\.1|localhost):\d+\//i
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms))

/** Where the lines should be, or null when the film's sound cannot be read here.
 * auto: started by itself, so the film is never loaded again to be listened to. */
export async function findTiming(el:HTMLVideoElement,url:string,cues:Cue[],onStep:(text:'reading'|'listening',done?:number,total?:number)=>void,signal?:AbortSignal,auto=false):Promise<SyncResult|null>{
 const nr:any=(window as any).novelReader
 if(typeof nr?.subsSound==='function'&&LOCAL.test(url)){
  onStep('reading')
  const dur=Number.isFinite(el.duration)&&el.duration>0?el.duration:0
  const start=Math.max(0,Math.min(el.currentTime-20,dur?dur-300:Infinity))
  try{
   const buf:Uint8Array=await nr.subsSound({src:url,start,dur:300})
   const pcm=new Int16Array(buf.buffer,buf.byteOffset,Math.floor(buf.byteLength/2))
   return align(speechFromLevels(levelsFromSamples(pcm,8000,STEP)),start,cues)
  }catch{/* the sound could not be read by ffmpeg: listen instead */}
 }
 if(signal?.aborted)return null
 return listen(el,url,cues,onStep,signal,auto)
}

// The film's sound as the player plays it: the picture element's own sound, or the separate
// sound element some sources use (the volume of the app does not change what is heard here).
function soundStream(el:HTMLVideoElement):MediaStream|null{
 const other=Array.from(document.querySelectorAll('.media-player-top audio')).find(a=>!(a as HTMLMediaElement).paused&&((a as HTMLMediaElement).currentSrc||(a as HTMLMediaElement).src)) as HTMLMediaElement|undefined
 for(const x of [other,el]){try{const s=(x as any)?.captureStream?.();if(s&&s.getAudioTracks().length)return s}catch{}}
 return null
}
async function listen(el:HTMLVideoElement,url:string,cues:Cue[],onStep:(text:'listening',done?:number,total?:number)=>void,signal?:AbortSignal,auto=false,total=120):Promise<SyncResult|null>{
 let stream=soundStream(el)
 // A video from this device that was loaded without permission to capture: loaded again with it (same position).
 if(!stream&&!auto&&capturable(el.currentSrc||url)){const ev=new CustomEvent('nr-party-capture',{detail:{ok:false}});window.dispatchEvent(ev);if(ev.detail.ok)for(let i=0;i<30&&!stream;i++){await sleep(300);stream=soundStream(document.querySelector('.media-player-top video') as HTMLVideoElement||el)}}
 if(!stream)return null
 const Ctx=(window as any).AudioContext||(window as any).webkitAudioContext;if(!Ctx)return null
 const ctx:AudioContext=new Ctx(),src=ctx.createMediaStreamSource(stream)
 const hp=ctx.createBiquadFilter();hp.type='highpass';hp.frequency.value=250
 const lp=ctx.createBiquadFilter();lp.type='lowpass';lp.frequency.value=3400
 const an=ctx.createAnalyser();an.fftSize=2048;src.connect(hp);hp.connect(lp);lp.connect(an)
 const buf=new Float32Array(an.fftSize)
 // Loudness every tenth of a second, at the film's time (a jump in the film starts again).
 let t0=-1,levels:number[]=[],last=-1,next=60,result:SyncResult={ok:false,offset:0,scale:1,gain:0,why:'unsure'}
 try{
  if(ctx.state==='suspended')await ctx.resume().catch(()=>{})
  while(!signal?.aborted){
   await sleep(100)
   const v=document.querySelector('.media-player-top video') as HTMLVideoElement|null||el
   if(v.paused||v.seeking||v.readyState<3)continue
   const now=v.currentTime
   if(t0<0||now<last-0.5||now>last+1.5){t0=now;levels=[];next=60}
   last=now
   an.getFloatTimeDomainData(buf);let sum=0;for(let i=0;i<buf.length;i++)sum+=buf[i]*buf[i]
   const k=Math.round((now-t0)/STEP);while(levels.length<k)levels.push(levels.length?levels[levels.length-1]:-120);levels[k]=10*Math.log10(sum/buf.length+1e-12)
   const heard=levels.length*STEP
   onStep('listening',Math.min(total,Math.round(heard)),total)
   // A first answer after a minute, then every 20 s: stop as soon as it is sure.
   if(heard>=next||heard>=total){next+=20;result=align(speechFromLevels(Float32Array.from(levels)),t0,cues,{maxShift:60});if(result.ok||heard>=total)break}
  }
  return signal?.aborted?null:result
 }finally{try{src.disconnect();ctx.close()}catch{}}
}
