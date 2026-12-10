// How long each video took to start, step by step: from the click to the source found (with the
// sources that failed or were slow on the way), then to its servers, then to the first picture.
// Shown in the player ("Started in 2.4 s"), in Settings › Video › Video starts, and written in
// problem reports. The last 20 starts are kept on this device.
import{getLang}from'../i18n'
import{noteSpeed}from'./source-speed'

export type StartTry={source:string,ms:number,why:string}
export type VideoStart={at:number,title:string,source:string,total:number,find:number,servers:number,picture:number,before:boolean,tries:StartTry[]}
const KEY='videoStarts',KEEP=20
type Try={start:number,servers:number}
type Run={at:number,title:string,tries:Map<string,Try>,failed:StartTry[],chosen:{source:string,at:number,serversAt:number,before:boolean}|null}
let run:Run|null=null
let last:VideoStart|null=null
const listeners=new Set<()=>void>()

/** The click on Play (or "Next"): a new start is timed. */
export function startBegin(title:string){run={at:Date.now(),title:String(title||'').slice(0,80),tries:new Map(),failed:[],chosen:null}}
/** Not timed after all (a downloaded episode, nothing to play). */
export function startCancel(){run=null}
/** A source starts looking for the episode. */
export function startTrying(source:string){if(run&&!run.tries.has(source))run.tries.set(source,{start:Date.now(),servers:0})}
/** That source asks for the episode's servers (the episode was found). */
export function startServers(source:string){if(!run)return;const x=run.tries.get(source)||{start:Date.now(),servers:0};x.servers=Date.now();run.tries.set(source,x)}
/** That source gave nothing to play. */
export function startFailed(source:string,why:string){if(!run)return;const x=run.tries.get(source);run.failed.push({source,ms:x?Date.now()-x.start:0,why:String(why||'').replace(/\s+/g,' ').slice(0,140)})}
/** The servers to play are chosen ([before]: found before the click). */
export function startChosen(source:string,before:boolean){if(!run||run.chosen)return;const x=run.tries.get(source);run.chosen={source,at:Date.now(),serversAt:x?.servers||x?.start||run.at,before}}
/** The first picture: the start is complete. Returns it, or null when no start was being timed. */
export function startPicture(videoTitle:string):VideoStart|null{
 if(!run)return null
 const now=Date.now(),r=run,c=r.chosen||{source:'',at:now,serversAt:r.at,before:false}
 // The sources tried on the way: those that failed, and those still looking when another one played.
 const tries=r.failed.filter(f=>f.source!==c.source)
 for(const[source,x]of r.tries)if(source!==c.source&&!tries.some(f=>f.source===source))tries.push({source,ms:Math.max(0,c.at-x.start),why:'slow'})
 const v:VideoStart={at:r.at,title:r.title||String(videoTitle||'').slice(0,80),source:c.source,total:now-r.at,find:Math.max(0,c.serversAt-r.at),servers:Math.max(0,c.at-c.serversAt),picture:Math.max(0,now-c.at),before:c.before,tries:tries.slice(0,6)}
 run=null;last=v
 // Each source's speed on this device (lib/source-speed.ts): the one that played, from the moment it
 // started looking; those still looking when it played, as slow as that at least.
 if(c.source){const x=r.tries.get(c.source);noteSpeed(c.source,c.at-(x?.start??r.at))}
 for(const x of v.tries)if(x.why==='slow')noteSpeed(x.source,x.ms)
 try{localStorage.setItem(KEY,JSON.stringify([v,...readStarts()].slice(0,KEEP)))}catch{}
 for(const f of listeners)try{f()}catch{}
 return v}
export function readStarts():VideoStart[]{try{const l=JSON.parse(localStorage.getItem(KEY)||'[]');return Array.isArray(l)?l.filter((x:any)=>x&&typeof x.total==='number'&&typeof x.at==='number'):[]}catch{return[]}}
export const lastStart=()=>last
export function onStarts(f:()=>void){listeners.add(f);return()=>{listeners.delete(f)}}
export function clearStarts(){try{localStorage.removeItem(KEY)}catch{};last=null;for(const f of listeners)try{f()}catch{}}
/** 2.4 s (2,4 s in French; the number stays with its unit). */
export const secs=(ms:number)=>{const n=Math.max(0,ms)/1000;try{return new Intl.NumberFormat(getLang(),{minimumFractionDigits:1,maximumFractionDigits:1}).format(n)+'\u00a0s'}catch{return n.toFixed(1)+'\u00a0s'}}
const en=(ms:number)=>(Math.max(0,ms)/1000).toFixed(1)+' s'
/** The line written in the console and in problem reports (English, like the rest of the logs). */
export function startLine(v:VideoStart,videoTitle=''){
 const tries=v.tries.map(x=>x.why==='slow'?x.source+' (slow, '+en(x.ms)+')':x.source+' (failed after '+en(x.ms)+': '+x.why+')')
 return 'video start: '+en(v.total)+' (source '+en(v.find)+', servers '+en(v.servers)+(v.before?', found before the click':'')+', picture '+en(v.picture)+')'+(v.source?' · '+v.source:'')+(videoTitle?' · '+String(videoTitle).slice(0,70):'')+(tries.length?' — also tried: '+tries.join(', '):'')}
/** The middle value (the typical one). */
export function median(list:number[]){const s=[...list].sort((a,b)=>a-b);if(!s.length)return 0;const m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2}
