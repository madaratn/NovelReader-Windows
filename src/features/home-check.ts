// Your sources tested from your own connection. Many sites turn away the data centres the weekly
// check runs from (GitHub), and some show other things depending on the country: only a test from
// home says what works for you. Once a week, when the app is open and no video plays (on the
// phone: on Wi-Fi only), each installed video source is tried as a person would: its list, a
// title's episodes, the first server that gives a video, and the first bytes of that video.
// The results are what Sources › Installed sources shows; a source that works here is not set
// aside (lib/source-kinds.ts workedHere), and the sources that work here are tried first when
// one fails (main.tsx).
import{t}from'../i18n'
import{engineFetch}from'../lib/engine'
import{cleanEngineError,orderedEpisodes}from'../lib/media'
import{lsGet,lsSet}from'../lib/util'
import{firstBytes}from'../lib/data-saver'
import{normalizeRemoteVideos}from'./media-player'

export type HomeRow={pkg:string,name:string,sources:any[]}
export type HomeResult={state:'ok'|'warn'|'dead',detail:string,error:string}
export const HOME_EVERY_DAYS=7
const asList=(d:any,...keys:string[]):any[]=>Array.isArray(d)?d:(keys.map(k=>d?.[k]).find(Array.isArray)||[])

/** The installed video sources, one row per extension (with its sources' ids). */
export async function loadInstalled():Promise<HomeRow[]>{
 const[inst,src]=await Promise.all([engineFetch('/api/v1/extensions/installed'),engineFetch('/api/v1/sources')])
 const exts=Array.isArray(inst)?inst:(inst?.extensions||inst?.items||[]),anime=Array.isArray(src)?src:(src?.anime||src?.sources||[])
 return exts.filter((e:any)=>e&&e.pkg).map((e:any)=>({pkg:String(e.pkg),name:String(e.name||e.pkg).replace(/^Aniyomi:\s*/i,''),sources:anime.filter((s:any)=>String(s.pkg||'')===String(e.pkg))}))}

// The first server of an episode that gives a video (as the player asks: each server alone,
// three at a time; an older engine or a source without a list of servers: all at once).
async function firstVideos(sid:string,episodeUrl:string,name=''):Promise<any[]>{
 const s=encodeURIComponent(sid)
 let h:any=null;try{h=await engineFetch('/api/v1/anime/'+s+'/hosters?url='+encodeURIComponent(episodeUrl)+(name?'&name='+encodeURIComponent(name):''))}catch{}
 const hosters:any[]=Array.isArray(h?.hosters)?h.hosters.filter(Boolean):[]
 if(typeof h?.legacy!=='boolean'||h.legacy||!hosters.length)return asList(await engineFetch('/api/v1/anime/'+s+'/videos?url='+encodeURIComponent(episodeUrl)+(name?'&name='+encodeURIComponent(name):'')),'videos','items','list')
 const ready=hosters.flatMap((x:any)=>Array.isArray(x.videoList)?x.videoList:[]);if(ready.length)return ready
 return new Promise<any[]>(resolve=>{let next=0,left=hosters.length,done=false
  const go=()=>{if(done||next>=hosters.length)return;const x=hosters[next++]
   engineFetch('/api/v1/anime/'+s+'/hosterVideos','POST',{url:String(x.hosterUrl||''),name:String(x.hosterName||''),data:String(x.internalData||''),lazy:!!x.lazy})
    .then((r:any)=>{const v=Array.isArray(r)?r:(r?.videos||[]);if(v.length&&!done){done=true;resolve(v)}}).catch(()=>{})
    .finally(()=>{left--;if(!done&&!left)resolve([]);else go()})}
  for(let i=0;i<Math.min(3,hosters.length);i++)go()})}

/** Do the first bytes of this video come, and are they a video (not a page)? */
export async function streamPlays(video:any,sourceId:string,name:string):Promise<{ok:boolean,why:string}>{
 const raw=String(video?.videoUrl||video?.url||'')
 if(/^magnet:\?/i.test(raw))return{ok:true,why:'torrent'}
 const v=normalizeRemoteVideos([video],sourceId,name)[0]
 if(!v)return{ok:false,why:t('the link is not a video')}
 if(v.youtube||!/^https?:/i.test(String(v.streamUrl||'')))return{ok:true,why:''}
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),20000)
 try{
  const r=await fetch(String(v.streamUrl),{headers:{Range:'bytes=0-4095'},signal:ctl.signal})
  if(!r.ok&&r.status!==206)return{ok:false,why:'HTTP '+r.status}
  // (The first bytes only: a server that ignores the range would send the whole video.)
  const head=await firstBytes(r,4096),text=new TextDecoder('latin1').decode(head)
  if(/^\s*#EXTM3U/.test(text)||/<MPD[\s>]/i.test(text))return{ok:true,why:''}
  if(/^\s*(<!doctype html|<html|<head|<body|\{"error)/i.test(text))return{ok:false,why:t('a web page instead of the video')}
  return{ok:head.length>0,why:head.length?'':t('nothing came')}
 }catch(e:any){return{ok:false,why:e?.name==='AbortError'?t('too slow'):String(e?.message||e).slice(0,120)}}
 finally{clearTimeout(timer)}}

/** One extension: its list, a title's episodes, the first server's video, its first bytes. */
export async function checkHere(r:HomeRow,onStep?:(s:string)=>void,stop?:()=>boolean):Promise<HomeResult>{
 if(!r.sources.length)return{state:'dead',detail:'',error:t('No video source in this extension')}
 let best:HomeResult={state:'dead',detail:'',error:''}
 for(const s of r.sources.slice(0,2)){
  if(stop?.())break
  const sid=String(s.id),steps:string[]=[]
  try{
   onStep?.(t('Loading the list…'));const items=asList(await engineFetch('/api/v1/anime/'+encodeURIComponent(sid)+'/popular?page=1'),'animes','results','items','list')
   // An empty list does not prove the source is down (search may still work): partly.
   if(!items.length){if(best.state==='dead')best={state:'warn',detail:t('List')+' ✗',error:t('The list is empty')};continue}
   steps.push(t('List')+' ✓')
   let epOk=false,found=0,plays:{ok:boolean,why:string}|null=null,err=''
   for(const a of items.slice(0,2)){
    if(stop?.())break
    try{onStep?.(t('Loading episodes…'));const eps=asList(await engineFetch('/api/v1/anime/'+encodeURIComponent(sid)+'/episodes?url='+encodeURIComponent(a.url||a.path)),'episodes','items')
     if(!eps.length){err=t('No episode');continue}
     epOk=true;const ep=orderedEpisodes(eps)[0]
     onStep?.(t('Looking for streams…'));const vids=await firstVideos(sid,String(ep.url||ep.path),String(ep.name||''))
     if(!vids.length){err=t('No stream found');continue}
     found=vids.length
     onStep?.(t('Trying the video…'));plays=await streamPlays(vids[0],sid,String(s.name||r.name))
     if(plays.ok)break
     err=t('The video does not come: {why}',{why:plays.why})
    }catch(e:any){err=cleanEngineError(e).slice(0,160)}
   }
   steps.push(t('Episodes')+(epOk?' ✓':' ✗'))
   steps.push(found?t('Streams')+' ✓':t('Streams')+' ✗')
   if(found)steps.push(plays?.ok?t('Plays')+' ✓':t('Plays')+' ✗')
   const res:HomeResult={state:plays?.ok?'ok':'warn',detail:steps.join(' · '),error:plays?.ok?'':err}
   if(res.state==='ok')return res
   best=res
  }catch(e:any){if(best.state==='dead')best={state:'dead',detail:'',error:cleanEngineError(e).slice(0,160)}}
 }
 return best}

// ---- The test of all installed sources (by hand, or by itself every week) --------------------
let running:Promise<void>|null=null,progress={done:0,total:0,auto:false}
export const homeCheckRunning=()=>running?{...progress}:null
const tell=()=>window.dispatchEvent(new CustomEvent('nr-home-check',{detail:homeCheckRunning()}))

/** Tests every installed source; results are kept per extension in videoSourceHealth. */
export function runHomeCheck(o:{auto?:boolean,busy?:()=>boolean,onRow?:(pkg:string,patch:any)=>void,rows?:HomeRow[]}={}):Promise<void>{
 if(running)return running
 running=(async()=>{
  const list=o.rows||await loadInstalled()
  progress={done:0,total:list.length,auto:!!o.auto};tell()
  const saved:any=(()=>{try{return JSON.parse(lsGet('videoSourceHealth')||'{}')||{}}catch{return{}}})(),queue=[...list]
  let stopped=false
  const stop=()=>{if(!stopped&&o.busy?.())stopped=true;return stopped}
  await Promise.all(Array.from({length:o.auto?2:4},async()=>{while(queue.length&&!stop()){const r=queue.shift()!
   o.onRow?.(r.pkg,{state:'testing',step:''})
   const res=await checkHere(r,step=>o.onRow?.(r.pkg,{step}),stop)
   if(stopped)break // (a video started: what this source did is not a verdict)
   saved[r.pkg]={name:r.name,state:res.state,detail:res.detail,error:res.error,at:Date.now(),sourceIds:r.sources.map((x:any)=>String(x.id)),...(o.auto?{auto:true}:{})}
   lsSet('videoSourceHealth',JSON.stringify(saved))
   o.onRow?.(r.pkg,{...res,step:''});progress.done++;tell()}}))
  // Uninstalled sources leave the results; the week counts only when every source was tried.
  for(const k of Object.keys(saved))if(!list.some(r=>r.pkg===k))delete saved[k]
  lsSet('videoSourceHealth',JSON.stringify(saved))
  if(!stopped){lsSet('videoSourceHealthAt',String(Date.now()));lsSet('videoSourceHealthAuto',o.auto?'1':'0')}
  window.dispatchEvent(new Event('nr-sources-changed'))
 })().finally(()=>{running=null;tell()})
 return running}

/** Is the weekly test due (and allowed)? */
export function homeCheckDue(now=Date.now()){
 if(lsGet('homeCheck')==='0')return false
 return now-(Number(lsGet('videoSourceHealthAt'))||0)>=HOME_EVERY_DAYS*86400e3}

/** Started once with the app: the weekly test when it is due, the app open and no video playing. */
export function scheduleHomeCheck(busy:()=>boolean){
 const tryNow=async()=>{
  if(running||!homeCheckDue()||busy())return
  // On the phone: Wi-Fi only (the test fetches a few pages and the first bytes of a video per source).
  const C=(window as any).Capacitor
  if(C?.isNativePlatform?.()){try{const n=await C.Plugins?.Net?.status?.();if(!n||!(n.wifi||n.unmetered))return}catch{return}}
  try{const s:any=await (window as any).novelReader?.miwayomiStatus?.();if(!s?.online)return}catch{return}
  runHomeCheck({auto:true,busy}).catch(e=>console.warn('[novelreader] home check',String(e?.message||e)))}
 const first=setTimeout(tryNow,3*60e3),again=setInterval(tryNow,6*3600e3)
 return()=>{clearTimeout(first);clearInterval(again)}}

/** Sources that worked here lately first, those that failed here last (others in between). */
export function byHomeHealth<T>(list:T[],nameOf:(x:T)=>string):T[]{
 let h:any={};try{h=JSON.parse(lsGet('videoSourceHealth')||'{}')||{}}catch{}
 const now=Date.now(),score=(x:T)=>{const n=String(nameOf(x)||'').toLowerCase();const r:any=Object.values(h).find((v:any)=>String(v?.name||'').toLowerCase()===n);if(!r||now-(Number(r.at)||0)>21*86400e3)return 1;return r.state==='ok'?0:r.state==='dead'?3:2}
 return list.map((x,i)=>({x,i,s:score(x)})).sort((a,b)=>a.s-b.s||a.i-b.i).map(y=>y.x)}
