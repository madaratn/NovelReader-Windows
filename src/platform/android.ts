// NovelReader on Android (Capacitor): the same interface, with this file standing
// in for the PC side (electron/preload.cjs). Books (sources, reading, offline
// chapters, translation) and videos (the engine in android/engine).
// The book sources' runtime (cheerio, htmlparser2…: a third of the app's code) is loaded the
// first time a book source is used, not when the app opens.
let runtime:Promise<typeof import('./plugin-runtime')>|null=null
const plugins=()=>runtime||(runtime=import('./plugin-runtime'))
import{translateTexts}from'../lib/translate-service'
import{t}from'../i18n'
import{streamBase}from'../lib/pc-link'
import{androidProfiles}from'./android-profiles'
import{offline}from'./offline-idb'
import{createAndroidUpdater}from'./android-update'
import{subsSearch,subsFetch}from'./android-subs'
import{androidSync}from'./android-sync'
import{installAndroidTts}from'./android-tts'

export const isAndroidApp=()=>!!(window as any).Capacitor?.isNativePlatform?.()&&(window as any).Capacitor?.getPlatform?.()==='android'

// Chapter translation: src/lib/translate-service.ts (the same rules as electron/translate.cjs).
const translate=(o:{texts:string[],to:string,from?:string})=>translateTexts(o)
const later=(what:string)=>async()=>{throw Error(what+': not available on Android yet')}

// Video engine: runs inside the app (android/engine), same API and address as on the PC.
const ENGINE='http://127.0.0.1:4567'
function engineTimeout(path:string){const p=String(path).split('?')[0]
 // (Manga sources: a long list of chapters, a chapter's pages worked out one by one.)
 if(p.startsWith('/api/v1/manga/'))return /\/(chapters|pages)$/.test(p)?60000:30000
 if(/\/(videos|hosters|hosterVideos)$/.test(p))return 90000
 if(/\/(episodes|seasons|details)$/.test(p))return 30000
 if(/\/(search|popular|latest)$/.test(p))return 20000
 if(/\/extensions\/(install|repo)/.test(p))return 90000
 if(/\/cast\/(scan|start)$/.test(p))return 45000
 return 10000}
// iPhone: the engine of the linked PC (electron/engine-share.cjs), or none.
let engineOf=()=>ENGINE
async function miwayomiFetch(path:string,method='GET',body?:any){
 if(typeof path!=='string'||!path.startsWith('/'))throw Error('Invalid Miwayomi path')
 const ENGINE=engineOf();if(!ENGINE)throw Error('Link your PC in Settings to watch anime, series and movies on this iPhone.')
 const ms=engineTimeout(path),ctl=new AbortController(),started=Date.now();let timer:any,done=false
 // A Cloudflare check under way (android/engine/src/main/kotlin/nr/engine/cf/WebViewSolver.kt) runs
 // up to 45 s on its own, and up to 100 s when shown to the person for a tap: its answer is waited
 // for (up to 2 minutes) instead of being given up at the usual limit.
 const arm=(d:number)=>{timer=setTimeout(async()=>{
  if(done)return
  if(Date.now()-started<115000){try{const st=await fetch(ENGINE+'/api/v1/sitecheck',{signal:AbortSignal.timeout?.(3000)}).then(r=>r.json());if(st?.busy&&!done){arm(4000);return}}catch{}}
  if(!done)ctl.abort()},d)}
 arm(ms)
 try{const r=await fetch(ENGINE+path,{method,signal:ctl.signal,headers:{'Content-Type':'application/json'},body:body==null?undefined:JSON.stringify(body)})
  const ct=r.headers.get('content-type')||''
  if(!r.ok){let d='';try{d=(await r.text()).trim()}catch{}if(d.length>2000)d=d.slice(0,2000)+'…';throw Error('Miwayomi HTTP '+r.status+(d?' — '+d:''))}
  return ct.includes('json')?await r.json():await r.text()}
 catch(e:any){if(e?.name==='AbortError')throw Error('Miwayomi request timed out after '+Math.round((Date.now()-started)/1000)+' s ('+path.split('?')[0]+')');throw e}
 finally{done=true;clearTimeout(timer)}}
// Cast to a TV (android/engine/.../cast): same calls as on the PC, served by the engine.
async function castCall(path:string,method='POST',body?:any){
 try{return await miwayomiFetch('/api/v1/cast/'+path,method,body)}
 catch(e:any){const m=/ — (\{.*\})$/s.exec(String(e?.message||''));let msg='';try{msg=m?JSON.parse(m[1]).error:''}catch{}throw Error(msg||String(e?.message||e))}}
const cast={
 castScan:()=>castCall('scan','POST',{}),
 castStart:(o:any)=>castCall('start','POST',o),
 castControl:(action:string,value?:number)=>castCall('control','POST',{action,value:value??null}),
 castStatus:()=>castCall('status','GET'),
 castStop:()=>castCall('stop','POST',{}),
 castDiag:()=>miwayomiFetch('/api/v1/cast/diag').then(String).catch(()=>''),
}
// Offline videos (android/engine/.../dl): same calls and answers as on the PC.
async function dlCall(path:string,method='GET',body?:any){
 try{return await miwayomiFetch('/api/v1/dl/'+path,method,body)}
 catch(e:any){const m=/ — (\{.*\})$/s.exec(String(e?.message||''));let msg='';try{msg=m?JSON.parse(m[1]).error:''}catch{}throw Error(msg||String(e?.message||e))}}
const downloads={
 dlStart:(p:any)=>dlCall('start','POST',{...p,episodeNo:Number(p?.episodeNo)||0}),
 dlList:()=>dlCall('list'),
 dlCancel:(id:string)=>dlCall('cancel','POST',{id:String(id||'')}),
 dlRemove:(id:string)=>dlCall('remove','POST',{id:String(id||'')}),
 dlClear:()=>dlCall('clear','POST',{}),
 dlConfigure:(o:any)=>dlCall('configure','POST',{maxHeight:Math.round(Number(o?.maxHeight)||0),limit:Math.round(Number(o?.limit)||0)}),
 dlUsage:()=>dlCall('usage'),
 dlBase:async()=>ENGINE+'/api/v1/dl/file',
 // The engine counts its changes; the interface looks every 2 s while it is shown.
 onDownloadsChanged:(cb:()=>void)=>{let last=-1;const iv=setInterval(async()=>{if(document.visibilityState!=='visible')return;try{const v=(await dlCall('version')).version;if(last>=0&&v!==last)cb();last=v}catch{}},2000);return()=>clearInterval(iv)},
}
// The words of the engine's Cloudflare check page, in the app's language (once the engine answers).
let checkTexts=false
const sendCheckTexts=()=>{checkTexts=true;fetch(ENGINE+'/api/v1/sitecheck/texts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:t('Site check: {site}',{site:'{site}'}),hint:t('This site checks that you are not a robot. Tick the box if one appears; this window closes by itself afterwards.'),cancel:t('Cancel')})}).then(r=>{if(!r.ok)checkTexts=false}).catch(()=>{checkTexts=false})}
async function miwayomiStatus(){try{const health=await miwayomiFetch('/api/v1/health');if(!checkTexts&&engineOf()===ENGINE)sendCheckTexts();return{online:true,android:true,baseUrl:engineOf(),health}}catch(e:any){return{online:false,starting:engineOf()===ENGINE,android:true,baseUrl:engineOf(),error:String(e?.message||e)}}}

// Weekly source check: the PC scan, corrected by the phone sweep (run on an Android
// emulator): a source that fails on a phone is shown as failing here (a time-out of
// the test is not counted as a failure).
const STATUS='https://github.com/madaratn/NovelReader-Windows/releases/download/source-status/'
export function mergePhoneStatus(pc:any,phone:any){
 if(!pc||!Array.isArray(pc.results)||!phone||!Array.isArray(phone.results))return pc
 const by=new Map<string,any>(phone.results.map((x:any)=>[String(x.pkg),x]))
 // (A Cloudflare check on the phone is not a failure either: the person can pass it in the app,
 // where it opens by itself. Shown as "blocked", never set aside.)
 return{...pc,phoneAt:phone.at,results:pc.results.map((r:any)=>{const a=by.get(String(r.pkg));if(!a||a.state==='ok'||r.state==='dead'||/timeout|timed out|no answer/i.test(String(a.detail||'')))return r
  const detail='On Android: '+String(a.detail||'not working');return/cloudflare|challenge|check not passed/i.test(String(a.detail||''))?{...r,state:'blocked',detail}:{...r,state:'dead',detail}})}}
async function sourceStatus(){
 const get=async(f:string)=>{try{const r=await fetch(STATUS+f);return r.ok?await r.json():null}catch{return null}}
 const[pc,phone]=await Promise.all([get('source-status.json'),get('source-status-android.json')])
 return mergePhoneStatus(pc,phone)}

// iPhone / iPad: the same phone interface. Apple does not let an app run the video
// extensions (Android code), so there is no video engine in the app there: books,
// and the sources the interface serves itself (Tunisian TV).
// Streams of the engine are asked directly, not through Capacitor's native relay:
// Android's WebView applies a byte range a second time to relayed answers (bytes 2-5
// came back as bytes 4-5), which broke streams read in pieces (HLS with byte ranges).
// The engine allows these direct requests (ApiRoutes.kt).
const STREAM=/^http:\/\/127\.0\.0\.1:4567\/api\/v1\/(hls|proxy|dash|dl\/file)[/?]/
export function directStreams(w:any=window){
 const orig=w.CapacitorWebXMLHttpRequest,P=w.XMLHttpRequest?.prototype
 if(orig?.open&&P&&!P.__nrDirect){const patched=P.open;P.__nrDirect=true
  P.open=function(this:any,method:string,url:any,...rest:any[]){if(String(method).toUpperCase()==='GET'&&STREAM.test(String(url))){this._method='GET';this._url='';return orig.open.call(this,method,url,...rest)}return patched.call(this,method,url,...rest)}}
 if(w.CapacitorWebFetch&&!w.__nrDirectFetch){const relayed=w.fetch;w.__nrDirectFetch=true
  w.fetch=(r:any,o?:any)=>{const url=typeof r==='string'?r:r?.url,m=String(o?.method||(typeof r==='string'?'':r?.method)||'GET').toUpperCase();return m==='GET'&&STREAM.test(String(url))?w.CapacitorWebFetch(r,o):relayed(r,o)}}}
// Backup file (FilesPlugin.java): saved where the person chooses, restored from a
// file they pick. Same checks and answers as the PC (electron/backup.cjs).
const files=()=>(window as any).Capacitor?.Plugins?.Files
let openedBook:{path:string,name:string}|null=null // (a book opened with the app while it ran: LinkPlugin "file")
export function checkBackup(payload:any){
 if(!payload||typeof payload!=='object'||payload.app!=='NovelReader'||payload.version!==1)throw Error('This file is not a NovelReader backup.')
 const data=payload.data;if(!data||typeof data!=='object'||Array.isArray(data))throw Error('The backup is damaged (no data).')
 for(const[k,v]of Object.entries(data))if(typeof k!=='string'||typeof v!=='string')throw Error('The backup is damaged (invalid entry).')
 // The text of the person's own books (local:<hash>, chapters c1..cN), as on the PC (electron/backup.cjs).
 const books:Record<string,{name:string,chapters:Record<string,string>}>={}
 if(payload.books&&typeof payload.books==='object'&&!Array.isArray(payload.books))for(const[id,b]of Object.entries<any>(payload.books)){
  if(!/^local:[0-9a-f]{8,64}$/.test(id)||!b||typeof b!=='object'||!b.chapters||typeof b.chapters!=='object')continue
  const chapters:Record<string,string>={};for(const[p,html]of Object.entries<any>(b.chapters))if(/^c\d{1,6}$/.test(p)&&typeof html==='string')chapters[p]=html
  if(Object.keys(chapters).length)books[id]={name:String(b.name||'').slice(0,300),chapters}}
 return{app:'NovelReader',version:1,exportedAt:Number(payload.exportedAt)||0,data,...(Object.keys(books).length?{books}:{})}}
const backup={
 backupExport:async(payload:any)=>{const clean=checkBackup(payload),r=await files().save({name:'NovelReader-backup-'+new Date().toISOString().slice(0,10)+'.json',type:'application/json',text:JSON.stringify(clean,null,1)});return r?.ok?{ok:true,path:r.path||''}:{ok:false,canceled:true}},
 backupImport:async()=>{const r=await files().open();if(!r?.ok)return{ok:false,canceled:true}
  let x:any;try{x=JSON.parse(r.text)}catch{throw Error('This file is not a NovelReader backup.')}
  const payload=checkBackup(x);let novels=0;try{novels=JSON.parse(payload.data.library||'[]').length}catch{}
  return{ok:true,payload,novels,keys:Object.keys(payload.data).length,exportedAt:payload.exportedAt}},
}
// Videos stored on the device (FilesPlugin.java): folders the person chose once; the
// files are played through the app's own address for content (Capacitor).
const localVideos={
 localFolders:async()=>(await files().folders()).folders||[],
 localAddFolder:async()=>(await files().addFolder()).folders||[],
 localRemoveFolder:async(folder:string)=>(await files().removeFolder({folder})).folders||[],
 localListVideos:async()=>((await files().listVideos()).videos||[]).map((v:any)=>({name:v.name,folder:v.folder,relPath:v.relPath,size:v.size,mtime:v.mtime,url:(window as any).Capacitor?.convertFileSrc?.(v.uri)||v.uri}))
  .sort((a:any,b:any)=>(a.folder+'/'+a.relPath).localeCompare(b.folder+'/'+b.relPath,undefined,{numeric:true})),
}
export function installAndroidBridge(version:string,ios=false){
 document.documentElement.classList.add('android')
 if(!ios)directStreams()
 // Read aloud: the phone's voices behind the browser's speechSynthesis (the WebView has none).
 if(!ios)installAndroidTts((window as any).Capacitor?.Plugins?.Tts)
 // A television: remote-control navigation (platform/tv.ts).
 if(!ios)(window as any).Capacitor?.Plugins?.Player?.device?.().then((d:any)=>{if(d?.tv)import('./tv').then(m=>m.enableTv())}).catch(()=>{})
 if(ios){document.documentElement.classList.add('ios');engineOf=()=>{try{return localStorage.getItem('pcStream')||''}catch{return''}}
  // Linked before 0.42: the stream token is derived once from the link kept here.
  try{const link=localStorage.getItem('pcEngine')||'';if(link&&!localStorage.getItem('pcStream'))streamBase(link).then(s=>{if(s){localStorage.setItem('pcStream',s);window.dispatchEvent(new Event('nr-engine-changed'))}}).catch(()=>{})}catch{}}
 const impl:Record<string,any>={
  platform:'android',
  searchPlugin:async(p:any,q:string)=>(await plugins()).search(p,q),
  popularPlugin:async(p:any,page:number,latest:boolean,genre?:any)=>(await plugins()).popular(p,page,latest,genre),
  pluginGenres:async(p:any)=>(await plugins()).genres(p),
  parseNovel:async(p:any,path:string)=>(await plugins()).parseNovel(p,path),
  parseChapter:async(p:any,path:string)=>(await plugins()).parseChapter(p,path),
  // "Pass the site check": the site's page in the app's check window, at once (plugin-runtime.ts).
  siteCheck:async(url:string)=>(await plugins()).openSiteCheck(url),
  translate,
  appVersion:async()=>version,
  // A picture of a manhwa or manga chapter that the site gives only to its own pages: asked for
  // natively (CapacitorHttp: any header), saying it comes from the source's site.
  comicImage:async(url:string,referer:string)=>{
   if(!/^https?:\/\//i.test(String(url))||!(await plugins()).allowedBookUrl(String(url)))throw Error('This address is not allowed.')
   const r=await fetch(String(url),{headers:{Accept:'image/avif,image/webp,image/*,*/*;q=0.8',...(/^https?:\/\//i.test(String(referer||''))?{Referer:String(referer)}:{})}})
   if(!r.ok)throw Error('HTTP '+r.status)
   const b=await r.blob();if(b.size>25*1024*1024)throw Error('This picture is too large.')
   return{type:/^image\//.test(b.type)&&b.type!=='image/svg+xml'?b.type:'image/jpeg',data:new Uint8Array(await b.arrayBuffer())}},
  // A chapter scrolling by itself: the screen stays on meanwhile.
  // A file the person saves (a novel exported as EPUB): where to is asked by the system.
  saveFile:async(o:{name:string,type:string,data:Uint8Array})=>{let b='';for(let i=0;i<o.data.length;i+=0x8000)b+=String.fromCharCode.apply(null,Array.from(o.data.subarray(i,i+0x8000)));const r=await files()?.save?.({name:o.name,type:o.type||'application/octet-stream',data:btoa(b)});return r?.ok?{ok:true,path:String(r.path||o.name)}:{ok:false,canceled:!!r?.canceled}},
  keepAwake:async(on:boolean)=>{await (window as any).Capacitor?.Plugins?.Player?.keepAwake?.({on:!!on});return !!on},
  // The literature voices (VoicesPlugin.java): the model downloaded once into the app's files, run
  // natively; the sound comes back as 16-bit samples in base64. While one reads, the app is kept
  // going with the screen off (the read-aloud service of TtsPlugin.java, with its Stop button).
  voicesModel:async()=>{const r=await (window as any).Capacitor?.Plugins?.Voices?.model?.();return{ready:!!r?.ready,engine:!!r?.engine}},
  voicesInstall:async(file:{url:string,sha256:string,size:number})=>{const V=(window as any).Capacitor?.Plugins?.Voices;if(!V?.install)return{ok:false,error:'engine'};return V.install(file)},
  onVoicesProgress:(cb:(p:{done:number})=>void)=>{let h:any=null,off=false;const V=(window as any).Capacitor?.Plugins?.Voices;if(!V?.addListener)return()=>{};Promise.resolve(V.addListener('progress',(p:any)=>cb(p))).then((x:any)=>{h=x;if(off)h?.remove?.()}).catch(()=>{});return()=>{off=true;h?.remove?.()}},
  voicesSynth:async(o:{ids:number[],style:number[],speed:number})=>{
   const r=await (window as any).Capacitor.Plugins.Voices.synth(o),bin=atob(String(r?.pcm||'')),n=bin.length>>1,out=new Float32Array(n)
   for(let i=0;i<n;i++){let v=bin.charCodeAt(2*i)|bin.charCodeAt(2*i+1)<<8;if(v&0x8000)v-=0x10000;out[i]=v/32768}
   return out},
  voicesRelease:async()=>{await (window as any).Capacitor?.Plugins?.Voices?.release?.()},
  voicesRemove:async()=>{await (window as any).Capacitor?.Plugins?.Voices?.remove?.()},
  readingHold:async(on:boolean)=>{await (window as any).Capacitor?.Plugins?.Tts?.hold?.({on:!!on})},
  // The screen's brightness while reading, for this app only (0.05 to 1; below 0: the phone's own again).
  screenBrightness:async(value:number)=>{await (window as any).Capacitor?.Plugins?.Player?.brightness?.({value:Number(value)})},
  // In a watch party: the screen stays on in the app, and the app keeps going out of it (PartyService.java),
  // whose notification has a button to leave.
  partyAlive:async(on:boolean,o?:{title?:string,text?:string,leave?:string})=>{await (window as any).Capacitor?.Plugins?.Player?.party?.({on:!!on,...(o||{})});return !!on},
  onPartyLeave:(cb:()=>void)=>{let h:any=null,off=false;const p=(window as any).Capacitor?.Plugins?.Player;if(!p?.addListener)return()=>{};Promise.resolve(p.addListener('partyLeave',()=>cb())).then((x:any)=>{h=x;if(off)h?.remove?.()}).catch(()=>{});return()=>{off=true;h?.remove?.()}},
  offlineSave:offline.save,offlineGet:offline.get,offlineList:offline.list,offlineRemove:offline.remove,offlineUsage:offline.usage,offlineClear:offline.clear,
  miwayomiStatus,miwayomiFetch,
  ...androidSync,
  ...(ios?{syncChoose:undefined}:{...createAndroidUpdater(version),...downloads,...cast,...backup,...localVideos}),
  subsSearch,subsFetch,
  // Invitations to a watch party (novelreader://party/CODE, LinkPlugin.java): the link the app was
  // opened with, and the ones opened while it runs. The invitation itself is a small web page.
  // A book opened with the app from elsewhere (LinkPlugin.java copies it into the app's cache).
  takeOpenedBook:async()=>{try{const L=(window as any).Capacitor?.Plugins?.Link,r=openedBook||await L?.takeFile?.();openedBook=null;if(!r?.path)return null
   const C=(window as any).Capacitor,res=await fetch(C?.convertFileSrc?C.convertFileSrc('file://'+r.path):'file://'+r.path);if(!res.ok)return null
   return{name:String(r.name||'book.epub'),data:new Uint8Array(await res.arrayBuffer())}}catch{return null}},
  onOpenedBook:(cb:()=>void)=>{let h:any=null,off=false;const p=(window as any).Capacitor?.Plugins?.Link;if(!p?.addListener)return()=>{};Promise.resolve(p.addListener('file',(e:any)=>{openedBook=e;try{cb()}catch{}})).then(x=>{h=x;if(off)x?.remove?.()});return()=>{off=true;h?.remove?.()}},
  // "Report a problem" (features/report.tsx): versions and the app's own recent logs
  // (DiagnosticsPlugin.java); copied or sent with the share sheet. Secrets are hidden by the report.
  reportCollect:async()=>{const D=(window as any).Capacitor?.Plugins?.Diagnostics;let r:any={};try{if(D?.collect)r=await D.collect();else r={error:'diagnostics not in this app version'}}catch(e:any){r={error:String(e?.message||e)}}
   let running=false;try{running=!!(await miwayomiStatus())?.online}catch{}
   return{...r,android:true,app:r.app||version,engine:{running,tag:'built in'}}},
  reportRedact:async(text:string)=>String(text||''),
  reportCopy:async(text:string)=>{const D=(window as any).Capacitor?.Plugins?.Diagnostics;if(D?.copy){await D.copy({text:String(text||'')});return true}await navigator.clipboard.writeText(String(text||''));return true},
  reportShare:async(text:string)=>{const L=(window as any).Capacitor?.Plugins?.Link;if(!L?.shareText)throw Error('Sharing is not available');await L.shareText({text:String(text||''),title:'NovelReader problem report',chooserTitle:'NovelReader'})},
  // A novel's link to a friend: the phone's share sheet (LinkPlugin.java).
  shareText:async(o:{text:string,title?:string,chooserTitle?:string})=>{const L=(window as any).Capacitor?.Plugins?.Link;if(!L?.shareText)throw Error('Sharing is not available');await L.shareText(o)},
  takeDeepLink:async()=>{try{return String((await (window as any).Capacitor?.Plugins?.Link?.take?.())?.url||'')}catch{return''}},
  inviteBase:async()=>'https://madaratn.github.io/NovelReader-Windows/party/#',
  onDeepLink:(cb:(url:string)=>void)=>{let h:any=null,off=false;const p=(window as any).Capacitor?.Plugins?.Link;if(!p?.addListener)return()=>{};Promise.resolve(p.addListener('open',(e:any)=>{try{cb(String(e?.url||''))}catch{}})).then(x=>{h=x;if(off)h?.remove?.()}).catch(()=>{});return()=>{off=true;h?.remove?.()}},
  sourceStatus:ios?async()=>null:sourceStatus,
  bookStatus:async()=>{const r=await fetch(STATUS+'book-status.json');return r.ok?r.json():null},
  backupAuto:async()=>({ok:false}),
  ...androidProfiles,
 }
 // Anything else (PC-only features: cast, downloads, AniList windows…) is absent, so the
 // interface hides it; direct calls give a clear message.
 const DIRECT=new Set(['importLNReader','archiveSearch','archiveFiles','torrentStart','torrentStartMagnet','torrentStatus','torrentStop','backupListAuto','backupReadAuto','backupOpenFolder'])
 ;(window as any).novelReader=new Proxy(impl,{get:(t,p:string)=>p in t?t[p]:DIRECT.has(p)?later(p):undefined,has:(t,p:string)=>p in t})
}
