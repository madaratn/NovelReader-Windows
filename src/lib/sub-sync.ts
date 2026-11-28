// Subtitles put back in time by themselves: where people speak in the film's sound is
// compared with where the subtitle lines are, and the lines are moved (and stretched when
// they were made for a film at another speed, 23.976 / 24 / 25 pictures a second) to the
// place where both agree best. Pure, unit-tested (tests/unit/sub-sync.test.cjs).
// The sound comes from ffmpeg on the PC (electron/subtitles.cjs, several minutes in a few
// seconds) or is listened to while the film plays (features/sub-sync-listen.ts).

export const STEP=0.1 // seconds per frame of the comparison

/** Speech or not, frame by frame, from the loudness of each frame in the voice band (dB).
 * The quiet of this film is learned from the frames themselves (no fixed level). */
export function speechFromLevels(db:ArrayLike<number>):Uint8Array{
 const n=db.length,out=new Uint8Array(n);if(!n)return out
 const sorted=Array.from(db).filter(Number.isFinite).sort((a,b)=>a-b);if(!sorted.length)return out
 const at=(q:number)=>sorted[Math.min(sorted.length-1,Math.max(0,Math.floor(q*(sorted.length-1))))]
 const floor=at(0.15),top=at(0.95)
 // Above the quiet by a third of the way to the loudest (at least 6 dB): someone speaks.
 const thr=floor+Math.max(6,(top-floor)/3)
 for(let i=0;i<n;i++)out[i]=Number.isFinite(db[i])&&db[i]>thr?1:0
 // Short holes inside a sentence are filled, lone blips removed.
 for(let i=1;i<n-1;i++)if(!out[i]&&out[i-1]&&out[i+1])out[i]=1
 for(let i=1;i<n-1;i++)if(out[i]&&!out[i-1]&&!out[i+1])out[i]=0
 return out
}

/** Loudness per frame (dB) of mono samples, in the voice band (about 250 to 3 400 Hz). */
export function levelsFromSamples(pcm:ArrayLike<number>,rate:number,step=STEP):Float32Array{
 const size=Math.max(1,Math.round(rate*step)),frames=Math.floor(pcm.length/size),out=new Float32Array(frames)
 // Two simple filters: a high pass at ~250 Hz (no rumble, music bass) and a low pass at ~3.4 kHz.
 const hp=Math.exp(-2*Math.PI*250/rate),lp=1-Math.exp(-2*Math.PI*3400/rate)
 let px=0,py=0,ly=0
 for(let f=0;f<frames;f++){
  let sum=0
  for(let i=f*size,end=i+size;i<end;i++){const x=Number(pcm[i])||0;const y=hp*(py+x-px);px=x;py=y;ly+=lp*(y-ly);sum+=ly*ly}
  out[f]=10*Math.log10(sum/size+1e-12)
 }
 return out
}

type Cue={start:number,end:number}
// The subtitle lines as frames on a grid starting at t0 (seconds), as they would be with a
// speed (scale) and a shift (offset): start*scale+offset. A frame where a line shows at all
// counts, as a frame where someone speaks at all counts as speech.
export function cueFrames(cues:Cue[],t0:number,n:number,scale=1,offset=0,step=STEP):Uint8Array{
 const out=new Uint8Array(n),eps=1e-6
 for(const c of cues){const s=c.start*scale+offset,e=c.end*scale+offset;let a=Math.floor((s-t0)/step+eps),b=Math.ceil((e-t0)/step-eps)-1;if(b<0||a>=n||b<a)continue;a=Math.max(0,a);b=Math.min(n-1,b);for(let i=a;i<=b;i++)out[i]=1}
 return out
}
export const SPEEDS=[1,25/23.976,23.976/25,24/25,25/24,24/23.976,23.976/24]
export type SyncResult={ok:boolean,offset:number,scale:number,gain:number,why:'' |'few-lines'|'no-speech'|'unsure'}

/** The best speed and shift for the lines, from the speech of a stretch of the film that
 * starts at t0 (one value per STEP). Only answers when it is sure: the best shift must stand
 * out clearly from all the others. */
export function align(speech:Uint8Array,t0:number,cues:Cue[],opts:{maxShift?:number,speeds?:number[],step?:number}={}):SyncResult{
 const step=opts.step||STEP,maxShift=opts.maxShift??90,speeds=opts.speeds||SPEEDS,n=speech.length,span=n*step
 const none=(why:SyncResult['why']):SyncResult=>({ok:false,offset:0,scale:1,gain:0,why})
 let talk=0;for(let i=0;i<n;i++)talk+=speech[i];if(talk<n*0.05)return none('no-speech')
 // Speech +1, quiet -1 (the lines are compared to both).
 const x=new Int8Array(n);for(let i=0;i<n;i++)x[i]=speech[i]?1:-1
 const D=Math.round(maxShift/step)
 type Best={score:number,d:number,scale:number,mean:number,sd:number,second:number,lines:number}
 let best:Best|null=null
 for(const scale of speeds){
  // The lines that can meet this stretch for some shift.
  const near=cues.filter(c=>c.end*scale>=t0-maxShift&&c.start*scale<=t0+span+maxShift)
  if(near.length<8)continue
  // One long grid of the lines (shift 0), read at each shift.
  const lo=t0-maxShift,len=n+2*D+2,grid=cueFrames(near,lo,len,scale,0,step)
  const g=new Int8Array(len);for(let i=0;i<len;i++)g[i]=grid[i]?1:-1
  const scores=new Float64Array(2*D+1)
  for(let k=-D;k<=D;k++){
   // Shift +k frames: the line said at grid time u is seen at film time u+k*step.
   const base=D-k;let s=0
   for(let i=0;i<n;i++)s+=x[i]*g[base+i]
   scores[k+D]=s/n}
  let bi=0;for(let i=1;i<scores.length;i++)if(scores[i]>scores[bi])bi=i
  let mean=0;for(const s of scores)mean+=s;mean/=scores.length
  // Shifts that do as well as the best (within 2 % of its gain, at most half a second
  // around it): the middle of them is taken, not the first one.
  const tol=(scores[bi]-mean)*0.02,wide=Math.round(0.5/step);let lo2=bi,hi2=bi
  while(lo2>0&&bi-lo2<wide&&scores[lo2-1]>=scores[bi]-tol)lo2--
  while(hi2<scores.length-1&&hi2-bi<wide&&scores[hi2+1]>=scores[bi]-tol)hi2++
  const mid=(lo2+hi2)/2
  let v=0;for(const s of scores)v+=(s-mean)**2;const sd=Math.sqrt(v/scores.length)||1e-9
  // The best elsewhere (more than 1.5 s away): a second place close to the first means unsure.
  let second=-Infinity;const gap=Math.round(1.5/step);for(let i=0;i<scores.length;i++)if(Math.abs(i-bi)>gap&&scores[i]>second)second=scores[i]
  const cand:Best={score:scores[bi],d:Math.round(mid-D)*step,scale,mean,sd,second,lines:near.length}
  const z=(cand.score-mean)/sd
  if(!best||z>(best.score-best.mean)/best.sd+(scale===1?0:1))best=cand
 }
 if(!best)return none('few-lines')
 const z=(best.score-best.mean)/best.sd,lead=(best.score-best.second)/Math.max(1e-9,best.score-best.mean)
 if(z<4||lead<0.15)return none('unsure')
 // The shift found, as a whole number of tenths of a second.
 const offset=Math.round(best.d*10)/10
 return{ok:true,offset,scale:best.scale,gain:best.score-best.mean,why:''}
}

/** The times of the lines of a WebVTT text (hh:mm:ss.mmm or mm:ss.mmm). */
export function vttCues(text:string):Cue[]{
 const out:Cue[]=[],re=/(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/g
 const sec=(h:string|undefined,m:string,s:string,ms:string)=>(Number(h)||0)*3600+Number(m)*60+Number(s)+Number(ms.padEnd(3,'0'))/1000
 let m:RegExpExecArray|null
 while((m=re.exec(String(text||''))))out.push({start:sec(m[1],m[2],m[3],m[4]),end:sec(m[5],m[6],m[7],m[8])})
 return out.filter(c=>c.end>c.start)
}
