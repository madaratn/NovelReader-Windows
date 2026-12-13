import{SubtitleSettings}from'./sub-finder'
import{EngineBoxSettings}from'./engine-box'
import{mobileQuality,onMobileData,tellsMobileData,watchMobileData}from'../lib/data-saver'
import{PcShareSettings}from'./pc-link'
import{deviceNotify,askNotifications,showDeviceNotification}from'../platform/android-notify'
import{party}from'./watch-party'
import React,{useEffect,useRef,useState}from'react'
import{SyncSettings}from'./sync'
import{getThemePref,setThemePref}from'../lib/theme'
import{fullLibraryJson,writeLibraryJson}from'../lib/chapter-store'
import type{ThemePref}from'../lib/theme'
import type{FolderSync}from'./sync'
import{t,plural,LANGS}from'../i18n'
import type{Lang}from'../i18n'
import{fmtDateTime,fmtUnit,lsGet,lsSet}from'../lib/util'
import{Help,NoticeText,Icon}from'../ui/common'
import{ReportPanel}from'./report'
import{ProfilesPanel,profilesSupported}from'./profiles'
import{VideoStartsSettings}from'./video-starts'
import{AudioLangSettings}from'./audio-lang'
import{AniListPanel}from'./anilist'
import{MALPanel}from'./mal'
import{TvSettings}from'./tv'

// ---- Backup helpers (renderer side) ------------------------------------------
// Everything the app keeps in localStorage is user data (library, progress,
// preferences) except cached plugin code, which is re-downloaded on demand.
export const BACKUP_SKIP=(k:string)=>k.startsWith('plugin:')||k.startsWith('bookPins')
export function collectBackup():BackupPayload{const data:Record<string,string>={};for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i)!;if(!BACKUP_SKIP(k)){const v=localStorage.getItem(k);if(v!=null)data[k]=v}}if(data.library!=null)data.library=fullLibraryJson();return{app:'NovelReader',version:1,exportedAt:Date.now(),data}}
// The person's own books (EPUB / TXT opened from a file, features/local-books.tsx): their text is in the
// chapter store, not in the saved data. A full backup carries it, so a restore elsewhere has the books.
const ownBooks=()=>{try{return(JSON.parse(fullLibraryJson()||'[]') as any[]).filter(n=>/^local:/.test(String(n?.id)))}catch{return[]}}
export async function collectFullBackup(withBooks:boolean):Promise<BackupPayload>{
 const p=collectBackup(),list=withBooks?ownBooks():[];if(!list.length)return p
 const books:NonNullable<BackupPayload['books']>={}
 for(const n of list){const id=String(n.id),chapters:Record<string,string>={}
  const paths:string[]=await window.novelReader.offlineList(id).catch(()=>[])||[]
  for(const path of paths){if(!/^c\d{1,6}$/.test(path))continue;const html=await window.novelReader.offlineGet(id,path).catch(()=>null);if(typeof html==='string')chapters[path]=html}
  if(Object.keys(chapters).length)books[id]={name:String(n.name||''),chapters}}
 return Object.keys(books).length?{...p,books}:p}
export async function applyBackup(payload:BackupPayload){
 // Safety copy of the current data first, so a restore can always be undone.
 try{await window.novelReader.backupAuto(collectBackup(),true)}catch{}
 // The books' text first, into the chapter store (kept by a later "clear the downloads").
 for(const[id,b]of Object.entries(payload.books||{}))for(const[path,html]of Object.entries(b.chapters||{})){try{await window.novelReader.offlineSave(id,path,html,b.name||'')}catch{}}
 const keep:Record<string,string>={};for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i)!;if(BACKUP_SKIP(k))keep[k]=localStorage.getItem(k)||''}
 localStorage.clear();for(const[k,v]of Object.entries(keep))localStorage.setItem(k,v);for(const[k,v]of Object.entries(payload.data)){if(k==='library')continue;try{localStorage.setItem(k,v)}catch{}}
 // The library last: its chapter lists go to their own store first (src/lib/chapter-store.ts).
 if(payload.data.library!=null){writeLibraryJson(payload.data.library);await new Promise(r=>setTimeout(r,400))}
 location.reload()
}

export type ImportResult={added:number,exists:number,skipped:number,unknown:string[]}
// Settings in sections (one shown at a time). The last section opened is kept.
// The sections of Settings, in the order a person looks for them: how the app looks, who uses it,
// where the books and videos come from, how videos play, what it tells you, your other devices,
// your data, and the app itself. On the PC they are tabs on the left; on the phone, a list first.
export const SETTINGS_TABS=[{id:'general',label:'General',icon:'gear'},{id:'profiles',label:'Profiles',icon:'users'},{id:'sources',label:'Sources',icon:'plug'},{id:'video',label:'Video',icon:'play'},{id:'notifications',label:'Notifications',icon:'bell'},{id:'sync',label:'Sync',icon:'swap'},{id:'data',label:'Backup & storage',icon:'archive'},{id:'about',label:'About',icon:'info'}] as const
export type SettingsTab=typeof SETTINGS_TABS[number]['id']
// What each section holds (the phone's list of sections says it under each name).
const tabSummary=(id:SettingsTab,android:boolean)=>id==='general'?t('Appearance, language, TV mode'):id==='profiles'?t('Who uses NovelReader, kids profile and parent code'):id==='sources'?t('Books, anime, series and films'):id==='video'?t('Quality, next episode, subtitles'):id==='notifications'?t('New chapters and episodes'):id==='sync'?(android?t('Your PC, AniList and MyAnimeList'):t('Your other PCs, your phone, AniList and MyAnimeList')):id==='data'?(android?t('Backup, offline chapters'):t('Backup, LNReader import, offline chapters')):t('Version, updates, report a problem')
const usePhone=()=>{const q='(max-width:600px)',[m,setM]=useState(()=>typeof matchMedia==='function'&&matchMedia(q).matches);useEffect(()=>{if(typeof matchMedia!=='function')return;const mq=matchMedia(q),f=()=>setM(mq.matches);f();mq.addEventListener?.('change',f);return()=>mq.removeEventListener?.('change',f)},[]);return m}
// Settings › Sources: the sources of the four sections in one place (the books' sources and the
// video sources of anime, series and films). What each one shows comes from the app (main.tsx).
export type SourcesKind='books'|'anime'|'series'|'movies'
export const SOURCES_KINDS:SourcesKind[]=['books','anime','series','movies']
export type SourcesTab={kind:SourcesKind,onKind:(k:SourcesKind)=>void,render:(k:SourcesKind)=>React.ReactNode}
const KIND_ICON:Record<SourcesKind,string>={books:'book',anime:'play',series:'tv',movies:'film'}
const kindLabel=(k:SourcesKind)=>k==='books'?t('Books'):k==='anime'?t('Anime'):k==='series'?t('Series'):t('Movies')
const kindIntro=(k:SourcesKind)=>k==='books'?t('The sites the search looks in. Nothing to install: here you see which ones work.'):k==='anime'?t('The sites your anime come from.'):k==='series'?t('The sites your series come from.'):t('The sites your films come from.')
function SourcesSettings({kind,onKind,render}:SourcesTab){
 return <>
  <div className="rs-seg settings-seg sources-kinds" role="tablist" aria-label={t('Sources by section')}>{SOURCES_KINDS.map(k=><button key={k} role="tab" id={'skind-'+k} aria-selected={kind===k} aria-controls="sources-kind-panel" className={kind===k?'on':''} onClick={()=>onKind(k)}><Icon name={KIND_ICON[k]} inline/>{kindLabel(k)}</button>)}</div>
  <div className="sources-kind-panel" id="sources-kind-panel" role="tabpanel" aria-labelledby={'skind-'+kind}>
   <p className="sources-intro">{kindIntro(kind)}</p>
   {render(kind)}
  </div>
 </>}
// nav (the phone): a section opened from the list is one step for the app's Back (main.tsx pushSub).
export type SettingsNav={enter:()=>void,back:()=>void,leave:()=>void}
export function SettingsPage({lang,onLang,onWelcome,onShortcuts,update,onImportLNReader,onShowLibrary,sync,sources,nav}:{lang:Lang,onLang:(l:Lang)=>void,onWelcome:()=>void,onShortcuts?:()=>void,update:UpdateStatus|null,onImportLNReader:()=>Promise<ImportResult|null>,onShowLibrary:()=>void,sync?:FolderSync,sources?:SourcesTab,nav?:SettingsNav}){
 const[imp,setImp]=useState<ImportResult|null>(null),[impBusy,setImpBusy]=useState(false),[usage,setUsage]=useState<{bytes:number,chapters:number,novels:number}|null>(null),[clearConfirm,setClearConfirm]=useState(false)
 useEffect(()=>{window.novelReader.offlineUsage?.().then(setUsage).catch(()=>{})},[])
 const[theme,setTheme]=useState<ThemePref>(getThemePref),version=useAppVersion(),[notify,setNotify]=useState(()=>lsGet('notifyNewChapters')!=='0'),[autoEp,setAutoEp]=useState(()=>lsGet('autoCheckEpisodes')!=='0'),[notifyEp,setNotifyEp]=useState(()=>lsGet('notifyNewEpisodes')!=='0'),[keepOn,setKeepOn]=useState(()=>lsGet('runInBackground')!=='0'),[atLogin,setAtLogin]=useState(()=>lsGet('startWithWindows')==='1')
 const[autos,setAutos]=useState<{name:string,novels:number,exportedAt:number}[]>([]),[msg,setMsg]=useState<{ok:boolean,text:string}|null>(null),[confirm,setConfirm]=useState<string|null>(null),[busy,setBusy]=useState(false)
 const[autoCheck,setAutoCheck]=useState(()=>lsGet('autoCheckUpdates')!=='0')
 const refresh=async()=>{try{setAutos(await window.novelReader.backupListAuto())}catch{}}
 useEffect(()=>{refresh()},[])
 useEffect(()=>{if(!confirm)return;const tm=setTimeout(()=>setConfirm(null),6000);return()=>clearTimeout(tm)},[confirm])
 const run=async(fn:()=>Promise<void>)=>{setBusy(true);setMsg(null);try{await fn()}catch(e:any){setMsg({ok:false,text:t(String(e?.message||e).replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/,''))})}finally{setBusy(false)}}
 const booksN=ownBooks().length,[withBooks,setWithBooks]=useState(()=>lsGet('backupBooks')!=='0')
 const doExport=()=>run(async()=>{const r=await window.novelReader.backupExport(await collectFullBackup(withBooks&&booksN>0));if(r.ok)setMsg({ok:true,text:t('Backup saved: {path}',{path:r.path||''})})})
 const doImport=()=>run(async()=>{const r=await window.novelReader.backupImport();if(!r.ok||!r.payload)return;const own=Object.keys(r.payload.books||{}).length
  if(!window.confirm(t('Replace your current library and settings with this backup ({n})?',{n:plural(r.novels||0,'{n} novel','{n} novels')+(own?', '+plural(own,'one of your own books, with its text','{n} of your own books, with their text'):'')})))return;await applyBackup(r.payload)})
 const doRestoreAuto=(name:string)=>{if(confirm!==name){setConfirm(name);return}run(async()=>{await applyBackup(await window.novelReader.backupReadAuto(name))})}
 const doBackupNow=()=>run(async()=>{const r=await window.novelReader.backupAuto(collectBackup(),true);setMsg({ok:true,text:r.saved?t('Automatic backup created.'):t('Nothing changed since the last backup.')});refresh()})
 // Android: no files to export there yet, no Windows notifications, no LNReader import.
 const android=document.documentElement.classList.contains('android'),ios=document.documentElement.classList.contains('ios')
 const[tab,setTabState]=useState<SettingsTab>(()=>{const v=lsGet('settingsTab');return(SETTINGS_TABS.some(x=>x.id===v)?v:'general') as SettingsTab})
 const setTab=(v:SettingsTab)=>{setTabState(v);lsSet('settingsTab',v)}
 // The phone shows the list of the sections first, unless the app asked for one (openSettings in
 // main.tsx: "Open Sources", "Manage profiles"…). A section chosen in the list is one step for Back.
 const phone=usePhone()
 const[open,setOpen]=useState(()=>{const go=sessionStorage.getItem('settingsGo');sessionStorage.removeItem('settingsGo');return !!go})
 const[viaList,setViaList]=useState(false)
 const pick=(v:SettingsTab)=>{setTab(v);if(phone){setOpen(true);setViaList(true);nav?.enter();window.scrollTo({top:0})}}
 const toList=()=>{if(viaList)nav?.back();else{setOpen(false);window.scrollTo({top:0})}}
 useEffect(()=>{const f=(e:Event)=>{if((e as CustomEvent).detail==='settings'){setOpen(false);setViaList(false)}};window.addEventListener('nr-sub-back',f);return()=>{window.removeEventListener('nr-sub-back',f);nav?.leave()}},[])
 // Another part of the app can open a section directly (e.g. "Settings › Sources").
 useEffect(()=>{const go=(e:Event)=>{const v=(e as CustomEvent).detail;if(SETTINGS_TABS.some(x=>x.id===v)){setTab(v);setOpen(true)}};window.addEventListener('nr-settings-tab',go);return()=>window.removeEventListener('nr-settings-tab',go)},[])
 const tabs=SETTINGS_TABS.filter(x=>x.id!=='profiles'||profilesSupported())
 // (A section kept from an older version, or one this device does not have: General.)
 const cur:SettingsTab=tabs.some(x=>x.id===tab)?tab:'general'
 const on=(v:SettingsTab)=>cur===v
 const label=(v:SettingsTab)=>t(SETTINGS_TABS.find(x=>x.id===v)!.label)
 if(phone&&!open)return <>
  <header><div><h1>{t('Settings')}</h1></div></header>
  <nav className="settings-home" aria-label={t('Settings')}>{tabs.map(x=><button key={x.id} className="settings-home-item" onClick={()=>pick(x.id)}><span className="sh-icon" aria-hidden="true"><Icon name={x.icon}/></span><span className="sh-text"><b>{t(x.label)}</b><small>{tabSummary(x.id,android)}</small></span><Icon name="chevright"/></button>)}</nav>
 </>
 return <>
  {phone?<header className="settings-section-head"><button className="backbtn" onClick={toList}>{'← '+t('Settings')}</button><h1>{label(cur)}</h1></header>:<header><div><h1>{t('Settings')}</h1></div></header>}
  <div className="settings-layout">
  {!phone&&<nav className="settings-tabs" role="tablist" aria-label={t('Settings')}>{tabs.map(x=><button key={x.id} role="tab" id={'stab-'+x.id} aria-selected={on(x.id)} aria-controls="settings-panel" className={on(x.id)?'on':''} onClick={()=>pick(x.id)}><Icon name={x.icon} inline/><span>{t(x.label)}</span></button>)}</nav>}
  <div className="settings-panel" id="settings-panel" role={phone?undefined:'tabpanel'} aria-labelledby={phone?undefined:'stab-'+cur}>
  {on('general')&&<>
  <section className="panel settings-block"><h2>{t('Appearance')}</h2>
   <div className="rs-seg settings-seg" role="radiogroup" aria-label={t('Appearance')}>{(['system','dark','light'] as ThemePref[]).map(v=><button key={v} role="radio" aria-checked={theme===v} className={theme===v?'on':''} onClick={()=>{setThemePref(v);setTheme(v)}}>{v==='system'?(android?t('Like the phone'):t('Like Windows')):v==='dark'?t('Dark'):t('Light')}</button>)}</div>
   <Help text={t('The reader has its own themes: open Aa while reading.')}/>
  </section>
  <section className="panel settings-block"><h2>{t('Language')}</h2>
   <div className="rs-seg settings-seg" role="radiogroup" aria-label={t('Language')}>{LANGS.map(l=><button key={l.id} role="radio" aria-checked={lang===l.id} className={lang===l.id?'on':''} onClick={()=>onLang(l.id)}>{l.label}</button>)}</div>
  </section>
  <TvSettings/>
  </>}
  {on('profiles')&&<ProfilesPanel/>}
  {on('sources')&&sources&&<SourcesSettings {...sources}/>}
  {on('data')&&<>
  {(!android||typeof (window.novelReader as any).backupExport==='function')&&<section className="panel settings-block backup-block"><h2>{t('Backup and restore')}</h2>
   <Help text={t('Your library, reading progress and preferences are stored on this PC. Export a backup file to keep them safe or to move them to another computer.')}/>
   {booksN>0&&<label className="settings-check backup-books"><input type="checkbox" checked={withBooks} onChange={e=>{setWithBooks(e.target.checked);lsSet('backupBooks',e.target.checked?'1':'0')}}/> {plural(booksN,'With the text of my own book (EPUB / TXT)','With the text of my {n} own books (EPUB / TXT)')}</label>}
   <div className="libraryactions"><button className="primary" disabled={busy} onClick={doExport}>{t('Export a backup…')}</button><button disabled={busy} onClick={doImport}>{t('Restore from a file…')}</button></div>
   {msg&&<div className={'anime-toast '+(msg.ok?'ok':'error')} role="status"><NoticeText text={msg.text}/><button aria-label={t('Dismiss')} onClick={()=>setMsg(null)}>×</button></div>}
   {!android&&<><h3 className="settings-sub">{t('Automatic backups')}</h3>
   <Help text={t('NovelReader keeps the last 10 versions of your data automatically. A copy of the current data is also saved before any restore.')}/>
   {autos.length===0?<Help text={t('No automatic backup yet.')}/>:<div className="scanlist">{autos.map(a=><div className="scanrow settings-row" key={a.name}><span>{fmtDateTime(a.exportedAt)}</span><small>{plural(a.novels,'{n} novel','{n} novels')}</small><button className={confirm===a.name?'danger':undefined} disabled={busy} onClick={()=>doRestoreAuto(a.name)}>{confirm===a.name?t('Confirm restore'):t('Restore')}</button></div>)}</div>}
   <div className="libraryactions"><button disabled={busy} onClick={doBackupNow}>{t('Back up now')}</button><button onClick={()=>window.novelReader.backupOpenFolder().catch(e=>setMsg({ok:false,text:String(e?.message||e)}))}>{t('Open backups folder')}</button></div></>}
  </section>}
  {!android&&<section className="panel settings-block"><h2>{t('Import from LNReader (Android)')}</h2>
   <Help text={t('In the LNReader app, open More > Backup and restore > Create backup, copy the .zip file to this PC, then import it here. Your novels and where you stopped reading are added to your library.')}/>
   <div className="libraryactions"><button className="primary" disabled={impBusy} onClick={async()=>{setImpBusy(true);setMsg(null);setImp(null);try{setImp(await onImportLNReader())}catch(e:any){setMsg({ok:false,text:t(String(e?.message||e).replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/,''))})}finally{setImpBusy(false)}}}>{impBusy?t('Importing…'):t('Import an LNReader backup…')}</button></div>
   {imp&&<div className="anime-toast ok" role="status"><span>{plural(imp.added,'{n} novel imported','{n} novels imported')}{imp.exists?' · '+plural(imp.exists,'{n} already in your library','{n} already in your library'):''}{imp.unknown.length?' · '+t('{n} skipped (source not available: {list})',{n:imp.unknown.length,list:imp.unknown.slice(0,4).join(', ')}):''}</span><button className="undo-btn" onClick={onShowLibrary}>{t('Open library')}</button></div>}
  </section>}
  <section className="panel settings-block"><h2>{t('Offline chapters')}</h2>
   <p className="settings-help">{usage&&usage.chapters?t('{chapters} for {novels} use {size} on this PC.',{chapters:plural(usage.chapters,'{n} chapter','{n} chapters'),novels:plural(usage.novels,'{n} novel','{n} novels'),size:fmtUnit(usage.bytes/1048576,1,'MB')}):t('No chapter downloaded yet. Use Download on a novel page to read without an internet connection.')}</p>
   {usage&&usage.chapters>0&&<div className="libraryactions"><button className={clearConfirm?'danger':undefined} onClick={async()=>{if(!clearConfirm){setClearConfirm(true);setTimeout(()=>setClearConfirm(false),6000);return}await window.novelReader.offlineClear?.();setClearConfirm(false);setUsage({bytes:0,chapters:0,novels:0})}}>{clearConfirm?t('Confirm: delete all downloads'):t('Delete all downloaded chapters')}</button></div>}
  </section>
  </>}
  {on('sync')&&<>
  {sync&&<SyncSettings sync={sync}/>}{!android&&<PcShareSettings/>}
  <AniListPanel onSearch={q=>window.dispatchEvent(new CustomEvent('nr-search-anime',{detail:q}))}/>
  <MALPanel onSearch={q=>window.dispatchEvent(new CustomEvent('nr-search-anime',{detail:q}))}/>
  </>}
  {on('notifications')&&<section className="panel settings-block"><h2>{t('New chapters and episodes')}</h2>
   <h3 className="settings-sub">{t('Books')}</h3>
   <label className="settings-check"><input type="checkbox" checked={autoCheck} onChange={e=>{setAutoCheck(e.target.checked);lsSet('autoCheckUpdates',e.target.checked?'1':'0')}}/> {t('Check my library for new chapters when NovelReader starts (at most every 12 hours)')}</label>
   {(!android||deviceNotify())&&<label className="settings-check"><input type="checkbox" checked={notify} onChange={e=>{setNotify(e.target.checked);lsSet('notifyNewChapters',e.target.checked?'1':'0');if(e.target.checked)askNotifications();window.dispatchEvent(new Event('nr-watchlist'))}}/> {t('Show a Windows notification when new chapters are found')}</label>}
   <h3 className="settings-sub">{t('Anime and series')}</h3>
   <label className="settings-check"><input type="checkbox" checked={autoEp} onChange={e=>{setAutoEp(e.target.checked);lsSet('autoCheckEpisodes',e.target.checked?'1':'0');window.dispatchEvent(new Event('nr-watchlist'))}}/> {t('Check my anime and series for new episodes in the background (every 6 hours)')}</label>
   {(!android||deviceNotify())&&<label className="settings-check"><input type="checkbox" checked={notifyEp} onChange={e=>{setNotifyEp(e.target.checked);lsSet('notifyNewEpisodes',e.target.checked?'1':'0');if(e.target.checked)askNotifications();window.dispatchEvent(new Event('nr-watchlist'))}}/> {t('Show a Windows notification when new episodes are found')}</label>}
   {!android&&typeof (window.novelReader as any)?.runInBackground==='function'&&<>
    <h3 className="settings-sub">{t('When the window is closed')}</h3>
    <label className="settings-check"><input type="checkbox" checked={keepOn} onChange={e=>{setKeepOn(e.target.checked);lsSet('runInBackground',e.target.checked?'1':'0');applyBackground()}}/> {t('Keep checking when I close the window (NovelReader stays near the clock; right-click its icon to quit)')}</label>
    <label className="settings-check"><input type="checkbox" checked={atLogin} disabled={!keepOn} onChange={e=>{setAtLogin(e.target.checked);lsSet('startWithWindows',e.target.checked?'1':'0');applyBackground()}}/> {t('Start with Windows, in the background, to be told about new episodes even before opening NovelReader')}</label>
   </>}
  </section>}
  {on('video')&&<><PlaybackSettings/><AudioLangSettings/><VideoStartsSettings/><SubtitleSettings/><EngineBoxSettings/></>}
  {on('about')&&<>
  <section className="panel settings-block about-block"><h2>NovelReader</h2><p className="settings-help">{android?(document.documentElement.classList.contains('ios')?'iPhone':'Android'):'Windows'} · {version?'v'+version:''}</p><div className="libraryactions"><button onClick={onWelcome}>{t('Show the welcome guide again')}</button>{onShortcuts&&!android&&<button onClick={onShortcuts}>{t('Keyboard shortcuts')+' (?)'}</button>}</div></section>
  <UpdateSettings status={update} version={version}/>
  <ReportPanel/>
  </>}
  </div></div>
 </>
}

// ---- App version, updates and notifications --------------------------------------
export function useAppVersion(){const[v,setV]=useState('');useEffect(()=>{window.novelReader.appVersion?.().then(setV).catch(()=>{})},[]);return v}
export function useUpdateStatus(){const[s,setS]=useState<UpdateStatus|null>(null);useEffect(()=>{let off:any;window.novelReader.updateStatus?.().then(setS).catch(()=>{});off=window.novelReader.onUpdateStatus?.(setS);return()=>{off&&off()}},[]);return s}
const autoIdleOn=()=>lsGet('updateAutoIdle')!=='0'
// Tells the app when something is playing or a watch party is on (no idle install then: it
// closes the app), every minute and when a party starts.
export function useUpdateBusyReport(){useEffect(()=>{const send=()=>{const busy=!!party.snap.role||[...document.querySelectorAll('video,audio')].some((v:any)=>!v.paused&&!v.ended);window.novelReader?.updateBusy?.({busy,auto:autoIdleOn()}).catch(()=>{})};send();const id=setInterval(send,60_000);let was=!!party.snap.role;const off=party.subscribe(()=>{const on=!!party.snap.role;if(on!==was){was=on;send()}});return()=>{clearInterval(id);off()}},[])}
// Interface updates without closing (electron/ui-update.cjs): applied by reloading the
// window when nothing is going on (no video playing, no watch party, app in the
// background or untouched for 2 minutes), or at once with the button.
const playingNow=()=>[...document.querySelectorAll('video,audio')].some((v:any)=>!v.paused&&!v.ended&&!v.dataset?.wpVoice)
export function useUiUpdate(){
 const[ui,setUi]=useState<UiStatus|null>(null)
 useEffect(()=>{const nr:any=window.novelReader;nr?.uiOk?.().catch(()=>{});nr?.uiStatus?.().then(setUi).catch(()=>{});return nr?.onUiStatus?.(setUi)},[])
 useEffect(()=>{if(ui?.state!=='ready')return
  let lastInput=Date.now();const touch=()=>{lastInput=Date.now()}
  for(const e of['pointerdown','keydown','wheel'])window.addEventListener(e,touch,{passive:true})
  const iv=setInterval(()=>{const calm=!playingNow()&&!party.snap.role&&!document.querySelector('.readertools')
   if(calm&&(document.hidden||Date.now()-lastInput>120000))window.novelReader?.uiApply?.().catch(()=>{})},15000)
  return()=>{clearInterval(iv);for(const e of['pointerdown','keydown','wheel'])window.removeEventListener(e,touch)}},[ui?.state])
 return ui
}
const onAndroid=()=>document.documentElement.classList.contains('android')
export function UpdateBanner({status}:{status:UpdateStatus|null}){
 const[dismissed,setDismissed]=useState(''),[version,setVersion]=useState('')
 // "Updated to x.y.z" once, after an update installed itself.
 const[updated,setUpdated]=useState('')
 useEffect(()=>{window.novelReader?.appVersion?.().then((v:string)=>{setVersion(v);const prev=lsGet('lastRunVersion');lsSet('lastRunVersion',v);if(prev&&v&&prev!==v)setUpdated(v)}).catch(()=>{})},[])
 useUpdateBusyReport()
 const ui=useUiUpdate()
 if(updated)return <div className="update-banner done" role="status"><span>{t('NovelReader has been updated to {v}.',{v:updated})}</span><div><button onClick={()=>setUpdated('')}>{t('OK')}</button></div></div>
 if(ui?.state==='ready'&&dismissed!=='ui'+ui.version)return <div className="update-banner" role="status"><span>{t('NovelReader {v} is ready. It applies by itself when you are not using the app, without closing it.',{v:ui.version||''})}</span><div><button className="primary" onClick={()=>window.novelReader?.uiApply?.()}>{t('Update now (1 second)')}</button><button onClick={()=>setDismissed('ui'+ui.version)}>{t('Later')}</button></div></div>
 if(status?.state==='installing')return <div className="update-banner" role="status"><span>{t('Installing the update… NovelReader will reopen by itself.')}</span></div>
 if(!status||status.state!=='ready'||dismissed===status.next)return null
 // The interface of this version is already running: the rest installs silently at closing.
 if(status.next&&(status.next===version||(ui&&(ui.state==='downloading'||ui.state==='ready')&&ui.version===status.next)))return null
 if(onAndroid())return <div className="update-banner" role="status"><span>{status.needsPermission?t('Allow NovelReader to install apps on the page that opened, then come back: the update continues.'):t('NovelReader {v} is downloaded. Tap Install and confirm: your library stays.',{v:status.next||''})}</span><div><button className="primary" onClick={()=>window.novelReader.updateInstall()}>{t('Install')}</button><button onClick={()=>setDismissed(status.next||'x')}>{t('Later')}</button></div></div>
 return <div className="update-banner" role="status"><span>{t('NovelReader {v} is ready. It installs by itself when you close the app.',{v:status.next||''})}</span><div><button className="primary" onClick={()=>window.novelReader.updateInstall()}>{t('Restart now')}</button><button onClick={()=>setDismissed(status.next||'x')}>{t('Later')}</button></div></div>
}
export function UpdateSettings({status,version}:{status:UpdateStatus|null,version:string}){
 const[busy,setBusy]=useState(false),[autoIdle,setAutoIdle]=useState(autoIdleOn)
 const[beta,setBeta]=useState(()=>lsGet('androidBetaUpdates')==='1')
 const st=status?.state,android=onAndroid()
 const text=st==='checking'?t('Checking for updates…'):st==='downloading'?t('Downloading version {v}… {p}%',{v:status?.next||'',p:status?.percent??0}):st==='ready'?(android?t('Version {v} is downloaded: tap Install, Android asks you to confirm.',{v:status?.next||''}):t('Version {v} is ready: it installs when you close NovelReader.',{v:status?.next||''})):st==='installing'?t('Installing the update…'):st==='up-to-date'?t('NovelReader is up to date.'):st==='error'?t('Could not check for updates:')+' '+(status?.error||''):st==='unsupported'?t('Automatic updates work in the installed app (not in development mode).'):t('Updates are checked automatically when NovelReader starts.')
 return <section className="panel settings-block"><h2>{t('Updates')}</h2>
  <p className="settings-help">{t('Installed version: {v}',{v:version||'—'})} · {text}</p>
  <p className="settings-help">{android?t('Updates download in the background. Android asks you to confirm the install with one tap; your library and settings stay.'):t('Updates download in the background and install silently: no installer to run, nothing to uninstall, your library and settings stay.')}</p>
  {android&&<><label className="settings-check"><input type="checkbox" checked={beta} onChange={e=>{const enabled=e.target.checked;setBeta(enabled);lsSet('androidBetaUpdates',enabled?'1':'0');(window.novelReader as any).updateSetBeta?.(enabled).catch(()=>{})}}/> {t('Receive beta versions (experimental updates)')}</label><Help text={t('Beta versions are for testing and may contain bugs. Leave this off to get stable releases only.')}/></>}
  {!android&&<label className="settings-check"><input type="checkbox" checked={autoIdle} onChange={e=>{setAutoIdle(e.target.checked);lsSet('updateAutoIdle',e.target.checked?'1':'0');window.novelReader?.updateBusy?.({busy:false,auto:e.target.checked}).catch(()=>{})}}/> {t('Also install when the PC has been idle for 15 minutes (never during a video); NovelReader reopens by itself')}</label>}
  {st==='error'&&(status as any)?.manual&&<p className="settings-help" role="alert">{t('This connection does not let the update through (it happens on some Wi-Fi networks). You can download the installer in your browser and run it: your library and settings stay.')} <a href={(status as any).manual} target="_blank" rel="noreferrer">{t('Download the latest version')}</a></p>}
  <div className="libraryactions">{st==='ready'?<button className="primary" onClick={()=>window.novelReader.updateInstall()}>{android?t('Install'):t('Restart now')}</button>:<button disabled={busy||st==='checking'||st==='downloading'} onClick={async()=>{setBusy(true);try{await window.novelReader.updateCheck?.()}finally{setBusy(false)}}}>{t('Check for updates')}</button>}</div>
 </section>
}
// Windows notification for new chapters (only when the window is not in front).
// PC: what happens when the window is closed (electron/background.cjs).
export function applyBackground(){const nr:any=window.novelReader;if(typeof nr?.runInBackground!=='function')return
 nr.runInBackground({on:lsGet('runInBackground')!=='0',startWithWindows:lsGet('startWithWindows')==='1',strings:{open:t('Open NovelReader'),quit:t('Quit NovelReader'),tip:t('NovelReader — checking for new episodes'),hiddenTitle:t('NovelReader keeps running'),hiddenBody:t('It will tell you about new episodes and chapters. Right-click its icon near the clock to quit.')}}).catch(()=>{})}
// Settings › Video › Playback: next episode and intro (media-player.tsx).
function PlaybackSettings(){
 const[next,setNext]=useState(()=>lsGet('autoNext')!=='0'),[skip,setSkip]=useState(()=>lsGet('autoSkip')==='1'),[ani,setAni]=useState(()=>lsGet('aniSkip')!=='0')
 const[quality,setQuality]=useState(()=>{const q=String(lsGet('videoQuality')||'auto');return['1080','720','480'].includes(q)?q:'auto'})
 // Phone: the quality on mobile data (src/lib/data-saver.ts), and which connection it is now.
 const[mobile,setMobile]=useState<string>(()=>mobileQuality()),[onData,setOnData]=useState(()=>onMobileData())
 useEffect(()=>watchMobileData(setOnData),[])
 return <section className="panel settings-block"><h2>{t('Playback')}</h2>
  <label className="settings-row video-quality"><span>{t('Preferred quality')}</span><select value={quality} onChange={e=>{setQuality(e.target.value);lsSet('videoQuality',e.target.value)}}>
   <option value="auto">{t('Automatic (720p, lower if it stalls)')}</option><option value="1080">1080p</option><option value="720">720p</option><option value="480">{t('480p (saves data)')}</option></select></label>
  {tellsMobileData()&&<><label className="settings-row mobile-quality"><span>{t('On mobile data')}</span><select value={mobile} onChange={e=>{setMobile(e.target.value);lsSet('mobileDataQuality',e.target.value)}}>
   <option value="480">{t('480p at most (saves data)')}</option><option value="720">{t('720p at most')}</option><option value="same">{t('Same as on Wi-Fi')}</option></select></label>
   <p className="settings-help mobile-data-now">{t('On mobile data, videos also keep less in advance, and the next episode is not prepared ahead.')} {onData?t('Now: mobile data.'):t('Now: Wi-Fi.')}</p></>}
  <label className="settings-check"><input type="checkbox" checked={next} onChange={e=>{setNext(e.target.checked);lsSet('autoNext',e.target.checked?'1':'0')}}/> {t('Play the next episode by itself (a 10 s countdown when the credits start, which you can cancel)')}</label>
  <label className="settings-check"><input type="checkbox" checked={skip} onChange={e=>{setSkip(e.target.checked);lsSet('autoSkip',e.target.checked?'1':'0')}}/> {t('Skip intros by themselves (when they are marked; “Watch it” brings it back)')}</label>
  <label className="settings-check"><input type="checkbox" checked={ani} onChange={e=>{setAni(e.target.checked);lsSet('aniSkip',e.target.checked?'1':'0')}}/> {t('Anime: intro, credits and recap times from AniSkip when the source has none')}<Help text={t('AniSkip is a free database where viewers mark these times. NovelReader sends it the anime (its MyAnimeList number) and the episode, nothing about you.')}/></label>
 </section>}
export function notifyNewEpisodes(found:number,names:string[],onClick:()=>void){
 if(lsGet('notifyNewEpisodes')==='0')return
 // NovelReader in front: a message in the app (a system notification would not show).
 if(typeof document!=='undefined'&&document.hasFocus()&&document.visibilityState==='visible'){window.dispatchEvent(new CustomEvent('nr-new-episodes',{detail:{found,names,onClick}}));return}
 if(showDeviceNotification(52,plural(found,'{n} title has new episodes.','{n} titles have new episodes.'),names.filter(Boolean).slice(0,3).join(', ')+(names.length>3?'…':'')))return
 if(typeof Notification==='undefined')return
 if(document.hasFocus())return
 try{const n=new Notification(plural(found,'{n} title has new episodes.','{n} titles have new episodes.'),{body:names.filter(Boolean).slice(0,3).join(', ')+(names.length>3?'…':''),silent:false});n.onclick=()=>{window.novelReader.focusWindow?.();onClick()}}catch{}
}
export function notifyNewChapters(found:number,names:string[],onClick:()=>void){
 if(lsGet('notifyNewChapters')==='0')return
 if(showDeviceNotification(53,plural(found,'{n} novel has new chapters.','{n} novels have new chapters.'),names.slice(0,3).join(', ')+(names.length>3?'…':'')))return
 if(typeof Notification==='undefined')return
 if(document.hasFocus())return
 try{const n=new Notification(plural(found,'{n} novel has new chapters.','{n} novels have new chapters.'),{body:names.slice(0,3).join(', ')+(names.length>3?'…':''),silent:false});n.onclick=()=>{window.novelReader.focusWindow?.();onClick()}}catch{}
}
