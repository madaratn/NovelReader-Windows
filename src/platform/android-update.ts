// In-app updates on Android (native part: android/app/.../UpdaterPlugin.java).
// Same status shape as the PC updater (electron/app-shell.cjs), so the banner and the
// Settings block work: checks the GitHub releases at start and every 6 hours,
// downloads a newer NovelReader-<v>.apk in the background, then "Install" opens
// Android's installer (Android always asks to confirm; the library stays).
const RELEASES='https://api.github.com/repos/madaratn/NovelReader-Windows/releases?per_page=15'
type Status={state:string,version:string,next?:string,percent?:number,error?:string|null,checkedAt?:number,android?:true,needsPermission?:boolean}

const BETA_KEY='androidBetaUpdates'
export function androidBetaEnabled(){
 try{return localStorage.getItem(BETA_KEY)==='1'}catch{return false}
}
const FROM_RELEASES=/^https:\/\/github\.com\/madaratn\/NovelReader-Windows\/releases\/download\//
export function selectAndroidRelease(list:any,installed:string,includeBeta:boolean){
 let best:{v:string,url:string,size:number,name:string,sums:string}|null=null
 for(const rel of Array.isArray(list)?list:[]){
  if(!rel||rel.draft||(!includeBeta&&rel.prerelease))continue
  const assets=Array.isArray(rel.assets)?rel.assets:[]
  const apk=assets.find((a:any)=>/^NovelReader-[\d.]+\.apk$/.test(a?.name))
  if(!apk||typeof apk.browser_download_url!=='string'||!FROM_RELEASES.test(apk.browser_download_url))continue
  // (The checksums published with the APK: the download is checked against them before installing.)
  const sums=assets.find((a:any)=>a?.name==='SHA256SUMS-android.txt'&&typeof a.browser_download_url==='string'&&FROM_RELEASES.test(a.browser_download_url))
  const v=apk.name.replace(/^NovelReader-|\.apk$/g,'')
  if(newer(v,installed)&&(!best||newer(v,best.v)))best={v,url:apk.browser_download_url,size:Number(apk.size)||0,name:apk.name,sums:sums?.browser_download_url||''}
 }
 return best
}
/** The SHA-256 of an APK in a published SHA256SUMS file ("<hash>  <name>"), or ''. */
export function apkChecksum(sums:string,name:string){
 for(const line of String(sums||'').split(/\r?\n/)){const m=/^([0-9a-f]{64})\s+\*?(\S+)\s*$/i.exec(line.trim());if(m&&m[2]===name)return m[1].toLowerCase()}
 return''}

const plugin=()=>(window as any).Capacitor?.Plugins?.Updater
const parts=(v:string)=>String(v).replace(/^v/,'').split(/[.-]/).slice(0,3).map(x=>parseInt(x)||0)
export function newer(a:string,b:string){const x=parts(a),y=parts(b);for(let i=0;i<3;i++){if(x[i]!==y[i])return x[i]>y[i]}return false}

export function createAndroidUpdater(version:string){
 let status:Status={state:'idle',version,android:true}
 const subs=new Set<(s:Status)=>void>()
 const set=(s:Partial<Status>)=>{status={...status,...s};for(const f of subs)try{f(status)}catch{}}
 let busy:Promise<Status>|null=null
 let listening=false
 let channelEpoch=0
 async function check():Promise<Status>{
  if(busy)return busy
  const thisEpoch=channelEpoch
  busy=(async()=>{
   const up=plugin()
   if(!up){set({state:'unsupported'});return status}
   if(status.state==='ready')return status
   set({state:'checking',error:null})
   try{
    const r=await fetch(RELEASES,{headers:{Accept:'application/vnd.github+json'}})
    if(!r.ok)throw Error('GitHub HTTP '+r.status)
    const list=await r.json()
    if(thisEpoch!==channelEpoch)return status
    const best=selectAndroidRelease(list,version,androidBetaEnabled())
    if(!best){set({state:'up-to-date',checkedAt:Date.now(),next:undefined,percent:undefined});return status}
    // Installed only if it matches the checksum published with it (and, checked by the native
    // side, if it is signed with the same key as this app).
    const sums=best.sums?await fetch(best.sums).then(r=>r.ok?r.text():'').catch(()=>''):''
    const sha256=apkChecksum(sums,best.name)
    if(!sha256)throw Error('This update has no published checksum: it is not installed.')
    set({state:'downloading',next:best.v,percent:0})
    if(!listening){listening=true;up.addListener?.('progress',(p:any)=>{if(status.state==='downloading')set({percent:Number(p?.percent)||0})})}
    await up.download({url:best.url,size:best.size,sha256})
    if(thisEpoch!==channelEpoch)return status
    set({state:'ready',percent:100,checkedAt:Date.now()})
   }catch(e:any){if(thisEpoch===channelEpoch)set({state:'error',error:String(e?.message||e),checkedAt:Date.now()})}
   return status
  })()
  try{return await busy}finally{busy=null}
 }
 async function install(){
  const up=plugin()
  if(!up||status.state!=='ready')return status
  const r=await up.install()
  set({needsPermission:!!r?.needsPermission})
  return status
 }
 // Changing channels also clears any downloaded beta from the active install
 // action. A stale download may finish, but its result cannot become "ready".
 async function updateSetBeta(enabled:boolean){
  try{localStorage.setItem(BETA_KEY,enabled?'1':'0')}catch{}
  channelEpoch++
  set({state:'idle',next:undefined,percent:undefined,needsPermission:false,error:null})
  const previous=busy
  if(previous)await previous.catch(()=>{})
  return check()
 }
 // When coming back from Android's "allow installing apps" page, continue.
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&status.needsPermission&&status.state==='ready'){plugin()?.canInstall?.().then((c:any)=>{if(c?.allowed){set({needsPermission:false});install().catch(()=>{})}}).catch(()=>{})}})
 setTimeout(()=>{check().catch(()=>{})},8000)
 setInterval(()=>{if(status.state!=='ready'&&status.state!=='downloading')check().catch(()=>{})},6*3600_000)
 return{
  updateStatus:async()=>status,
  onUpdateStatus:(cb:(s:Status)=>void)=>{subs.add(cb);return()=>{subs.delete(cb)}},
  updateCheck:()=>check(),
  updateSetBeta,
  updateInstall:()=>install(),
 }
}
