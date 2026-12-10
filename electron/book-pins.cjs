// PC counterpart of src/lib/book-pins.ts (docs/PLUGIN-SECURITY.md, "Checked code"): a book
// source's code runs only in a version approved by the workflow "Book source check"
// (scripts/book-pins.mjs). While a newer version waits, the approved copy published beside the
// list runs. Without any list (never reached), nothing runs. The list is kept in the app's
// folder (file) so that it survives a restart.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {TRUSTED_BOOK_PLUGIN_PREFIX,trustedBookPluginUrl,fetchTrustedBookPlugin,fetchCheckedBookCopy,fetchBookPinsText}=require('./book-plugin-policy.cjs')
const HEX=/^[0-9a-f]{64}$/
// Asked again after 6 hours; after 10 minutes when a source's current code is not in the list;
// not again for 2 minutes after a failure.
const REFRESH=6*3600e3,RECHECK=10*60e3,RETRY=120e3

function readPins(x){
 if(!x||typeof x!=='object'||x.v!==1||typeof x.at!=='string'||!Number.isFinite(Date.parse(x.at))||!x.ok||typeof x.ok!=='object')return null
 const ok={},wait={}
 for(const[k,v]of Object.entries(x.ok))if(Array.isArray(v)){const l=v.filter(h=>typeof h==='string'&&HEX.test(h));if(l.length)ok[k]=l}
 for(const[k,w]of Object.entries(x.wait&&typeof x.wait==='object'?x.wait:{}))
  if(w&&typeof w.h==='string'&&HEX.test(w.h)&&Number.isFinite(Date.parse(w.until)))wait[k]={h:w.h,since:String(w.since||''),until:String(w.until),...(Array.isArray(w.why)?{why:w.why.map(String).slice(0,8)}:{})}
 return{v:1,at:x.at,ok,wait}}
const codeHash=code=>crypto.createHash('sha256').update(code,'utf8').digest('hex')
const pathOf=url=>trustedBookPluginUrl(url).slice(TRUSTED_BOOK_PLUGIN_PREFIX.length)

function createBookPins({file=null,fetcher=(...a)=>globalThis.fetch(...a),now=()=>Date.now()}={}){
 let cur,fetchedAt=0,failedAt=0,asking=null
 const stored=()=>{if(cur===undefined){cur=null;if(file)try{const j=JSON.parse(fs.readFileSync(file,'utf8'));cur=readPins(j.pins);fetchedAt=Number(j.fetchedAt)||0}catch{}}return cur}
 const save=()=>{if(!file)return;try{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify({fetchedAt,pins:cur}))}catch(e){console.warn('[books] list of checked code not saved:',e.message)}}
 // The list kept here, or the published one when it is due (never replaced by an older copy).
 async function pins(fresh=false){
  const have=stored(),age=now()-fetchedAt
  if(have&&age>=0&&age<(fresh?RECHECK:REFRESH))return have
  if(failedAt&&now()-failedAt<RETRY)return have
  if(!asking)asking=(async()=>{
   try{
    const got=readPins(JSON.parse(await fetchBookPinsText(fetcher)))
    if(!got)throw Error('unknown list format')
    fetchedAt=now();failedAt=0
    const was=stored()
    if(!was||Date.parse(got.at)>=Date.parse(was.at))cur=got
    save()
   }catch(e){failedAt=now();console.warn('[books] the list of checked code could not be read:',String(e&&e.message||e))}
   return stored()})().finally(()=>{asking=null})
  return asking}
 // 'new' (no approved version: it does not run), 'update' (a newer version waits), 'ok', 'unknown' (no list yet).
 function state(url){
  let rel='';try{rel=pathOf(url)}catch{return{state:'new'}}
  const p=stored();if(!p)return{state:'unknown'}
  const w=p.wait[rel],until=w?Date.parse(w.until):undefined
  if(!(p.ok[rel]||[]).length)return{state:'new',until,why:w&&w.why}
  return w?{state:'update',until,why:w.why}:{state:'ok'}}
 // The code to run: the current version when approved, otherwise the last approved version's copy.
 async function code(url){
  const rel=pathOf(url)
  let p=await pins(),text='',h=''
  try{text=await fetchTrustedBookPlugin(url,fetcher);h=codeHash(text)}catch(e){console.warn('[books] source code not downloaded:',String(e&&e.message||e))}
  if(text&&!((p&&p.ok[rel])||[]).includes(h))p=await pins(true)
  if(!p)throw Error('The code of this book source cannot be checked now: the list of checked versions cannot be reached. Try again later.')
  const ok=p.ok[rel]||[]
  if(text&&ok.includes(h))return text
  for(const want of ok){
   try{const copy=await fetchCheckedBookCopy(want,fetcher);if(codeHash(copy)===want){console.log('[books] '+rel+': a newer version is being checked, the approved one runs');return copy}}
   catch(e){console.warn('[books] approved copy not downloaded:',String(e&&e.message||e))}}
  const w=p.wait[rel]
  if(!ok.length)throw Error(w?'This book source is new: its code is being checked until '+w.until.slice(0,10)+'.':'This book source is not in the list of checked versions yet: its code is being checked.')
  throw Error('The checked version of this book source cannot be downloaded right now. Try again later.')}
 return{pins,state,code}}

module.exports={createBookPins,readPins,codeHash}
