// How fast each video source gives something to play on this device (lib/start-log.ts notes it at
// each start): the time from the moment the source starts looking to its servers being chosen. The
// player then tries first, for a title, the source that is clearly the fastest here
// (playAnimeEpisode in main.tsx); Settings › Video › Video starts lists the fastest ones.
// Kept per device (it depends on the connection), shared by the phone's profiles.
export const SPEED_KEY='videoSourceSpeed'
const KEEP=8,MAX_AGE=30*86400e3
type Sample=[number,number] // [ms, when]
type Entry={n:string,s:Sample[]} // the name as shown, the samples

function readAll():Record<string,Entry>{try{const v=JSON.parse(localStorage.getItem(SPEED_KEY)||'{}');return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch{return{}}}
const fresh=(e:Entry|undefined,now:number)=>(e&&Array.isArray(e.s)?e.s:[]).filter(x=>Array.isArray(x)&&typeof x[0]==='number'&&now-x[1]<MAX_AGE)
const nameKey=(name:string)=>String(name||'').trim().toLowerCase()

/** A start: [source] took [ms] to give its servers (or was still looking after [ms]: lower bound). */
export function noteSpeed(source:string,ms:number,now=Date.now()){
 const k=nameKey(source);if(!k||!(ms>=0)||ms>10*60e3)return
 const all=readAll(),list=fresh(all[k],now)
 list.push([Math.round(ms),now]);all[k]={n:String(source).trim(),s:list.slice(-KEEP)}
 try{localStorage.setItem(SPEED_KEY,JSON.stringify(all))}catch{}}

const middle=(l:number[])=>{const s=[...l].sort((a,b)=>a-b);const m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2}
/** The usual time of [source] on this device (ms), or null when it was not timed lately. */
export function speedOf(source:string,now=Date.now()):number|null{
 const list=fresh(readAll()[nameKey(source)],now).map(x=>x[0])
 return list.length?middle(list):null}
/** The timed sources, the fastest first: [name, usual ms, number of starts]. */
export function fastestSources(now=Date.now()):[string,number,number][]{
 const all=readAll(),out:[string,number,number][]=[]
 for(const[k,e]of Object.entries(all)){const ms=fresh(e,now).map(x=>x[0]);if(ms.length)out.push([String(e?.n||k),middle(ms),ms.length])}
 return out.sort((a,b)=>a[1]-b[1])}

/** The fastest source first: among the sources that work or are not known to fail (health ≤ 2),
 *  the one clearly faster than the first in the list (half a second and a third quicker at least,
 *  or the first never timed) moves to the front. The rest keeps its order. */
export function fastestFirst<T>(list:T[],health:(c:T)=>number,speed:(c:T)=>number|null):T[]{
 if(list.length<2)return list
 let best=-1,bestMs=Infinity
 list.forEach((c,i)=>{if(health(c)>2)return;const s=speed(c);if(s!=null&&s<bestMs){best=i;bestMs=s}})
 if(best<=0)return list
 const first=speed(list[0])
 if(first!=null&&!(first-bestMs>=500&&bestMs<=first*0.67))return list
 const out=[...list];out.unshift(...out.splice(best,1));return out}
