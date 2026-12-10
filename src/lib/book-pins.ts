// Checked code of the book sources (docs/PLUGIN-SECURITY.md, "Checked code"). A source's code
// runs only when its SHA-256 is in the list of approved versions published by this repository's
// workflow "Book source check" (scripts/book-pins.mjs): a new version waits there 3 days unchanged
// (7 when it reaches a new address or uses a new browser feature). While a newer version waits,
// the last approved one runs, from the copy published beside the list. Without any list (never
// reached), nothing runs. The PC runs its sources with the same rules (electron/book-pins.cjs).
import{fetchBookPinsText,fetchCheckedBookCopy,fetchTrustedBookPlugin,trustedBookPluginUrl,TRUSTED_BOOK_PLUGIN_PREFIX}from'./book-plugin-policy'
import{lsGet,lsSet}from'./util'
import{getLang,t}from'../i18n'

export type BookWait={h:string,since:string,until:string,why?:string[]}
export type BookPins={v:1,at:string,ok:Record<string,string[]>,wait:Record<string,BookWait>,hold?:{normal:number,flagged:number}}
const HEX=/^[0-9a-f]{64}$/
const KEY='bookPins',FETCHED='bookPinsFetched'
// Asked again after 6 hours; after 10 minutes when a source's current code is not in the list
// (it may have just been approved); not again for 2 minutes after a failure.
const REFRESH=6*3600e3,RECHECK=10*60e3,RETRY=120e3

// A list as published; anything else is left out.
export function readPins(x:any):BookPins|null{
 if(!x||typeof x!=='object'||x.v!==1||typeof x.at!=='string'||!Number.isFinite(Date.parse(x.at))||!x.ok||typeof x.ok!=='object')return null
 const ok:Record<string,string[]>={},wait:Record<string,BookWait>={}
 for(const[k,v]of Object.entries(x.ok))if(Array.isArray(v)){const l=v.filter(h=>typeof h==='string'&&HEX.test(h));if(l.length)ok[k]=l}
 for(const[k,v]of Object.entries(x.wait&&typeof x.wait==='object'?x.wait:{})){const w:any=v
  if(w&&typeof w.h==='string'&&HEX.test(w.h)&&Number.isFinite(Date.parse(w.until)))wait[k]={h:w.h,since:String(w.since||''),until:String(w.until),...(Array.isArray(w.why)?{why:w.why.map(String).slice(0,8)}:{})}}
 const hold=x.hold&&Number(x.hold.normal)>0&&Number(x.hold.flagged)>0?{normal:Number(x.hold.normal),flagged:Number(x.hold.flagged)}:undefined
 return{v:1,at:x.at,ok,wait,...(hold?{hold}:{})}}

let cur:BookPins|null|undefined,failedAt=0,asking:Promise<BookPins|null>|null=null
const stored=():BookPins|null=>{if(cur===undefined){try{cur=readPins(JSON.parse(lsGet(KEY)||'null'))}catch{cur=null}}return cur}
// The list: the one kept here, or the published one when it is due (the newest of the two:
// an older copy served by a cache never replaces a newer list).
export async function bookPins(fresh=false,fetcher:typeof fetch=fetch):Promise<BookPins|null>{
 const have=stored(),age=Date.now()-(Number(lsGet(FETCHED))||0)
 if(have&&age>=0&&age<(fresh?RECHECK:REFRESH))return have
 if(failedAt&&Date.now()-failedAt<RETRY)return have
 if(!asking)asking=(async()=>{
  try{
   const got=readPins(JSON.parse(await fetchBookPinsText(fetcher)))
   if(!got)throw Error('unknown list format')
   lsSet(FETCHED,String(Date.now()));failedAt=0
   const was=stored()
   if(!was||Date.parse(got.at)>=Date.parse(was.at)){cur=got;lsSet(KEY,JSON.stringify(got))}
   if(typeof window!=='undefined')window.dispatchEvent(new Event('nr-book-scan'))
  }catch(e){failedAt=Date.now();console.warn('[books] the list of checked code could not be read',e)}
  return stored()})().finally(()=>{asking=null})
 return asking}

export const bookPinsKept=()=>stored()
export const bookPinsFetchedAt=()=>Number(lsGet(FETCHED))||0
const pathOf=(url:string)=>trustedBookPluginUrl(url).slice(TRUSTED_BOOK_PLUGIN_PREFIX.length)

export type BookCodeState={state:'ok'|'update'|'new'|'unknown',until?:number,why?:string[]}
// Where a source's code stands in the list kept here (no request): 'new' (no approved version
// yet: it does not run), 'update' (a newer version waits: the approved one runs), 'ok', or
// 'unknown' (no list yet: the source's first use asks for it).
export function bookCodeState(url:string,pins=stored()):BookCodeState{
 let rel='';try{rel=pathOf(url)}catch{return{state:'new'}}
 if(!pins)return{state:'unknown'}
 const w=pins.wait[rel],until=w?Date.parse(w.until):undefined
 if(!pins.ok[rel]?.length)return{state:'new',until,why:w?.why}
 return w?{state:'update',until,why:w.why}:{state:'ok'}}
export const bookCodeUsable=(url:string)=>bookCodeState(url).state!=='new'

export async function codeHash(code:string){
 const d=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code))
 return[...new Uint8Array(d)].map(b=>b.toString(16).padStart(2,'0')).join('')}
const dayText=(iso:string)=>{try{return new Date(iso).toLocaleDateString(getLang(),{day:'numeric',month:'long'})}catch{return iso.slice(0,10)}}

// A book source's code, approved: its current version when the list has it, otherwise the last
// approved version's copy. Throws (with the reason, for the person) when none can run.
export async function checkedBookCode(url:string,fetcher:typeof fetch=fetch):Promise<string>{
 const rel=pathOf(url)
 let pins=await bookPins(false,fetcher),code='',h=''
 try{code=await fetchTrustedBookPlugin(url,fetcher);h=await codeHash(code)}catch(e){console.warn('[books] source code not downloaded',e)}
 if(code&&!pins?.ok[rel]?.includes(h))pins=await bookPins(true,fetcher)
 if(!pins)throw Error(t('The code of this book source cannot be checked now: the list of checked versions cannot be reached. Try again later.'))
 const ok=pins.ok[rel]||[]
 if(code&&ok.includes(h))return code
 for(const want of ok){
  try{const copy=await fetchCheckedBookCopy(want,fetcher);if(await codeHash(copy)===want){console.log('[books] '+rel+': a newer version is being checked, the approved one runs');return copy}}
  catch(e){console.warn('[books] approved copy not downloaded',e)}}
 const w=pins.wait[rel]
 if(!ok.length)throw Error(w?t('This book source is new: its code is being checked until {date}.',{date:dayText(w.until)}):t('This book source is not in the list of checked versions yet: its code is being checked.'))
 throw Error(t('The checked version of this book source cannot be downloaded right now. Try again later.'))}
