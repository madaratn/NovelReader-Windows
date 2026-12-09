// Which video sources work, from the best evidence there is:
//  1. this device: what the player saw lately (videoSourceRuns, noted by main.tsx). A source that
//     played a video lately works; one that failed twice in a row (five minutes apart at least,
//     and with no success since) does not, for now;
//  2. the test of your sources from home (features/home-check.ts, videoSourceHealth), for 21 days;
//  3. the weekly check from GitHub's data centres (lib/source-kinds.ts scanFor), which many sites
//     turn away: "blocked" there says nothing.
// The most recent of 1 and 2 wins; 3 only when neither says anything. Used to try the sources
// that work first (search, "Find on other sources", the fallback while playing) and to say when
// the source of a title is broken.
import{scanFor,setAside,nameKey}from'./source-kinds'

export type SourceState='ok'|'unknown'|'partial'|'dead'
/** score: 0 works here, 1 works for the weekly check, 2 unknown, 3 partly, 4 down for the weekly check, 5 failing here. */
export type Health={state:SourceState,score:number,here:boolean,at:number}
export const RUNS_KEY='videoSourceRuns'
const DAY=86400e3,RUN_DAYS=7,HOME_DAYS=21,RUN_GAP=5*60e3
type Run={ok?:number,fail?:number,n?:number}
const readJson=(k:string,d:any)=>{try{const v=JSON.parse(localStorage.getItem(k)||'null');return v&&typeof v==='object'?v:d}catch{return d}}

/** The player found a video on [name] (ok), or the source itself failed (not: this title is not there). */
export function noteSourceRun(name:string,ok:boolean,now=Date.now()){
 const k=nameKey(name);if(!k)return
 const all:Record<string,Run>=readJson(RUNS_KEY,{}),r:Run={...(all[k]||{})}
 if(ok){r.ok=now;r.n=0}
 else{
  // (Two tries of the same moment count once: the next episode right after, another title…)
  if(!(Number(r.fail)>Number(r.ok||0)&&now-Number(r.fail)<RUN_GAP))r.n=(Number(r.n)||0)+1
  r.fail=now}
 all[k]=r
 memo=new Map()
 // Only the sources of the last 60 days are kept.
 for(const[x,v]of Object.entries(all))if(now-Math.max(Number(v?.ok)||0,Number(v?.fail)||0)>60*DAY)delete all[x]
 try{localStorage.setItem(RUNS_KEY,JSON.stringify(all))}catch{}}

function homeOf(name:string,id:string){
 const h=readJson('videoSourceHealth',{}),k=nameKey(name)
 const rows=Object.values<any>(h).filter(x=>x&&typeof x==='object')
 return rows.find(x=>id&&Array.isArray(x.sourceIds)&&x.sourceIds.map(String).includes(id))||rows.find(x=>k&&nameKey(String(x.name||''))===k)||null}

// (Pages ask often while they fill in: what was read stays a few seconds, until the next play.)
let memo=new Map<string,{h:Health,at:number}>()
export function sourceHealth(name:string,id='',now=Date.now()):Health{
 const mk=name+'\u0000'+id,hit=memo.get(mk)
 if(hit&&Math.abs(now-hit.at)<3000)return hit.h
 const h=readHealth(name,id,now)
 if(memo.size>500)memo=new Map()
 memo.set(mk,{h,at:now})
 return h}
function readHealth(name:string,id:string,now:number):Health{
 const k=nameKey(name),run:Run|undefined=readJson(RUNS_KEY,{})[k]
 const seen:Health[]=[]
 if(run){
  const ok=Number(run.ok)||0,fail=Number(run.fail)||0,n=Number(run.n)||0
  if(ok&&ok>=fail&&now-ok<RUN_DAYS*DAY)seen.push({state:'ok',score:0,here:true,at:ok})
  else if(n>=2&&fail>ok&&now-fail<RUN_DAYS*DAY)seen.push({state:'dead',score:5,here:true,at:fail})
 }
 const home=homeOf(name,id),homeAt=Number(home?.at)||0
 if(home&&now-homeAt<HOME_DAYS*DAY)seen.push(home.state==='ok'?{state:'ok',score:0,here:true,at:homeAt}:home.state==='dead'?{state:'dead',score:5,here:true,at:homeAt}:{state:'partial',score:3,here:true,at:homeAt})
 let best=seen.sort((a,b)=>b.at-a.at)[0]
 if(!best){
  const scan=scanFor(name)
  best=setAside(name,now)?{state:'dead',score:4,here:false,at:0}:scan?.state==='ok'?{state:'ok',score:1,here:false,at:0}:scan?.state==='partial'?{state:'partial',score:3,here:false,at:0}:scan?.state==='dead'?{state:'dead',score:4,here:false,at:0}:{state:'unknown',score:2,here:false,at:0}
 }
 // One failure just now (not two yet): after the others of its kind.
 if(run&&best.score<5&&(Number(run.n)||0)===1&&Number(run.fail)>(Number(run.ok)||0)&&now-Number(run.fail)<2*DAY)best={...best,score:best.score+.5}
 return best}

/** The sources that work first, the broken ones last (in their order otherwise). */
export function byHealth<T>(list:T[],nameOf:(x:T)=>string,idOf:(x:T)=>string=()=>''):T[]{
 const now=Date.now()
 return list.map((x,i)=>({x,i,s:sourceHealth(String(nameOf(x)||''),String(idOf(x)||''),now).score})).sort((a,b)=>a.s-b.s||a.i-b.i).map(y=>y.x)}
/** For tests and after a new check (home test, weekly check): read everything again. */
export function forgetHealth(){memo=new Map()}

/** A source that is not working now (for a warning), or null. */
export function sourceBroken(name:string,id='',now=Date.now()):Health|null{
 if(!name&&!id)return null
 const h=sourceHealth(name,id,now)
 return h.state==='dead'?h:null}
// A test from home or a weekly check just came: what was read before is forgotten.
if(typeof window!=='undefined'&&typeof window.addEventListener==='function')for(const e of['nr-sources-changed','nr-source-scan'])window.addEventListener(e,forgetHealth)
/** What the player saw lately with [name] on this device (Sources › Installed sources says it). */
export function sourceRun(name:string):{ok:number,fail:number,n:number}|null{
 const r:Run|undefined=readJson(RUNS_KEY,{})[nameKey(name)]
 return r?{ok:Number(r.ok)||0,fail:Number(r.fail)||0,n:Number(r.n)||0}:null}
