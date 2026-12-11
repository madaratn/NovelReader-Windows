// The video source of a title (Source, on its page): "Automatic", where the app chooses (the first
// time, the source clearly the fastest here among the ones whose site is in the same language as the
// title's source; after that, the one that played last), or a source picked by hand, which is always
// tried first and given time. Another source is only taken when the one chosen does not play, the
// ones in the same language first, and the ones known to give an audio language the person does not
// want (lib/audio-lang.ts) last.
import{fastestFirst}from'./source-speed'

export const titleKeyOf=(media:any)=>String(media?.id||media?.url||media?.name||'')
const PICK='pickedSource:'
/** The source picked by hand for this title ('' : Automatic). */
export function pickedSource(media:any):string{try{return localStorage.getItem(PICK+titleKeyOf(media))||''}catch{return''}}
export function setPickedSource(media:any,sourceId:string){try{if(sourceId)localStorage.setItem(PICK+titleKeyOf(media),String(sourceId));else localStorage.removeItem(PICK+titleKeyOf(media))}catch{}
 if(typeof window!=='undefined')window.dispatchEvent(new Event('nr-source-pick'))}

export type Candidate={sourceId:string,sourceName:string}
export type Ordering<T>={
 picked:string,               // the source picked by hand ('' none)
 last:string|null,            // the source that played last ('' its own source; null: never played here)
 broken:(c:T)=>boolean,       // not working now
 health:(c:T)=>number,        // 0 works … 5 failing here
 speed:(c:T)=>number|null,    // its usual time here (ms)
 lang:(c:T)=>string,          // the language of its site ('' unknown)
 unwanted:(c:T)=>boolean}     // known to give an audio language the person does not want
const stable=<T>(list:T[],rank:(c:T)=>number)=>list.map((c,i)=>({c,i,r:rank(c)})).sort((a,b)=>a.r-b.r||a.i-b.i).map(x=>x.c)
const moveFirst=<T>(list:T[],k:number)=>{if(k>0)list.unshift(...list.splice(k,1))}

/** The order in which the sources are tried. [fast]: the source put first because it is the
 *  fastest here; [ownSkipped]: the title's source, left for later because it does not work now. */
export function orderSources<T extends Candidate>(given:T[],o:Ordering<T>):{list:T[],fast:string,ownSkipped:string}{
 let list=given.filter(c=>c&&c.sourceId)
 if(!list.length)return{list,fast:'',ownSkipped:''}
 const own=list[0]
 // Known to be in a language the person does not want: last (unless picked by hand).
 list=stable(list,c=>String(c.sourceId)!==o.picked&&o.unwanted(c)?1:0)
 const same=(c:T)=>{const a=o.lang(c),b=o.lang(list[0]);return!!a&&a===b}
 const sameFirst=()=>{const head=list[0];list=[head,...stable(list.slice(1),c=>same(c)?0:1)]}
 if(o.picked){
  moveFirst(list,list.findIndex(c=>String(c.sourceId)===o.picked))
  sameFirst()
  return{list,fast:'',ownSkipped:''}}
 let ownSkipped=''
 // The title's source does not work now and another one that works has it: that one first.
 if(list[0]===own&&o.broken(own)){const ok=list.slice(1).filter(c=>o.health(c)<=1);if(ok.length){list.splice(0,1);list.splice(ok.length,0,own);ownSkipped=String(own.sourceName||'')}}
 // The source that played last (unless its audio is known not to be wanted).
 if(o.last)moveFirst(list,list.findIndex((c,i)=>i>0&&String(c.sourceId)===o.last&&!o.unwanted(c)))
 sameFirst()
 // Never played here: the fastest source in the same language, if it is clearly faster.
 let fast=''
 if(o.last===null&&!ownSkipped&&o.lang(list[0])){
  const ordered=fastestFirst(list,c=>!same(c)&&c!==list[0]||o.unwanted(c)?9:o.health(c),o.speed)
  if(ordered[0]!==list[0]){fast=String(ordered[0].sourceName||'');list=ordered}}
 return{list,fast,ownSkipped}}
