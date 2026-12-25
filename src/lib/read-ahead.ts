// The next chapter is fetched while the current one is read, so "Next" opens at once
// instead of after the time the site takes to answer. One chapter ahead and no more
// (one request per chapter read, as when reading without it), kept in memory; a
// chapter downloaded for offline reading is taken from the disk, and nothing is
// fetched without a connection.
// (Kept 10 minutes: the addresses of a manga chapter's pictures do not last much longer, and a
// chapter read so late is asked again anyway.)
const ahead=new Map<string,Promise<any>>(),when=new Map<string,number>(),MAX_AGE=10*60e3
const keyOf=(novelId:string,path:string)=>novelId+'\n'+path
const fresh=(k:string)=>{if(ahead.has(k)&&Date.now()-(when.get(k)||0)>MAX_AGE){ahead.delete(k);when.delete(k)}return ahead.get(k)||null}
/** The chapter fetched ahead, if it was (given once: a second opening asks the site again). */
export function takeAhead(novelId:string,path:string):Promise<any>|null{const k=keyOf(String(novelId),String(path)),p=fresh(k);ahead.delete(k);when.delete(k);return p}
/** The chapter fetched ahead, left for the opening (its first pictures can be warmed meanwhile). */
export function peekAhead(novelId:string,path:string):Promise<any>|null{return fresh(keyOf(String(novelId),String(path)))}
/** Fetches the chapter after `index` a moment after the current one is shown. */
export function readAhead(novel:any,index:number,load:(path:string)=>Promise<any>,delay=1500){
 const next=novel?.chapters?.[index+1],path=next&&(next.path||next.url)
 if(!path||(typeof navigator!=='undefined'&&navigator.onLine===false))return
 const k=keyOf(String(novel.id),String(path));if(ahead.has(k))return
 setTimeout(()=>{if(ahead.has(k)||(typeof navigator!=='undefined'&&navigator.onLine===false))return
  const p=load(String(path));ahead.set(k,p);when.set(k,Date.now());p.catch(()=>{if(ahead.get(k)===p)ahead.delete(k)})
  while(ahead.size>3){const o=ahead.keys().next().value as string;ahead.delete(o);when.delete(o)}},delay)}
export const _test={ahead}
