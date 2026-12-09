import React,{useEffect,useRef,useState}from'react'
import{t,LANGS}from'../i18n'
import type{Lang}from'../i18n'
import{useAppVersion}from'../features/settings'
import{lsGet,lsSet}from'../lib/util'
import{Icon}from'../ui/common'

// ---- App shell: navigation model, sidebar, shortcuts ---------------------
export type Mode='books'|'anime'|'series'|'movies'|'music'
export type NavItem={page:string,label:string,icon:string}
export const NAV:Record<Mode,{label:string,icon:string,items:NavItem[]}>={
 books:{label:'Books',icon:'book',items:[{page:'library',label:'Library',icon:'grid'},{page:'discover',label:'Discover',icon:'compass'},{page:'search',label:'Global Search',icon:'search'},{page:'notes',label:'Bookmarks & notes',icon:'bookmark'},{page:'sources',label:'Sources',icon:'plug'}]},
 anime:{label:'Anime',icon:'play',items:[{page:'anime',label:'Anime Library',icon:'grid'},{page:'animeDiscover',label:'Discover',icon:'compass'},{page:'animeSearch',label:'Global Search',icon:'search'},{page:'animeSources',label:'Sources',icon:'plug'},{page:'calendar',label:'Calendar',icon:'calendar'},{page:'downloads',label:'Downloads',icon:'download'},{page:'localVideos',label:'Local Videos',icon:'folder'},{page:'archive',label:'Internet Archive',icon:'archive'}]},
 series:{label:'Series',icon:'tv',items:[{page:'series',label:'Series Library',icon:'grid'},{page:'seriesDiscover',label:'Discover',icon:'compass'},{page:'seriesSearch',label:'Global Search',icon:'search'},{page:'seriesSources',label:'Sources',icon:'plug'},{page:'calendar',label:'Calendar',icon:'calendar'},{page:'downloads',label:'Downloads',icon:'download'}]},
 movies:{label:'Movies',icon:'film',items:[{page:'movies',label:'Movie Library',icon:'grid'},{page:'movieDiscover',label:'Discover',icon:'compass'},{page:'movieSearch',label:'Global Search',icon:'search'},{page:'movieSources',label:'Sources',icon:'plug'},{page:'downloads',label:'Downloads',icon:'download'}]},
 // Music (features/music.tsx): it keeps playing in the other sections, from the small player.
 music:{label:'Music',icon:'music',items:[{page:'music',label:'Stations',icon:'radio'},{page:'musicDiscover',label:'Discover',icon:'compass'},{page:'musicLibrary',label:'My music',icon:'grid'},{page:'musicLists',label:'Playlists',icon:'list'}]}
}
export const MODES=Object.keys(NAV) as Mode[]
// Detail pages highlight their parent entry in the sidebar.
export const PARENT:Record<string,string>={novel:'library',reader:'library',animeDetail:'anime',seriesDetail:'series',musicAlbum:'musicLibrary',musicList:'musicLists',musicShow:'musicDiscover'}
export const DETAIL_TITLES:Record<string,string>={novel:'Novel',reader:'Reader',animeDetail:'Episodes',seriesDetail:'Episodes',settings:'Settings',history:'History',musicAlbum:'Album',musicList:'Playlist',musicShow:'Concert',lists:'My lists',list:'My lists'}
// One search on the PC: the sidebar's Search button (Ctrl K) leads to each section's source search.
export const SEARCH_PAGES=new Set(['search','animeSearch','seriesSearch','movieSearch'])
// Downloads, Local Videos and Internet Archive share one "Files" entry on the PC
// sidebar, with a tab for each (FilesTabs).
export const FILE_PAGES=['downloads','localVideos','archive']
export const FILES_ENTRY='@files'
// Your own lists: the page of all of them, and one list.
export const LIST_PAGES=['lists','list']
export const filePages=(mode:Mode)=>navItems(mode).filter(i=>FILE_PAGES.includes(i.page))
export function lastFilesPage(mode:Mode){const all=filePages(mode).map(i=>i.page);const last=lsGet('filesTab')||'';return all.includes(last)?last:all[0]||'downloads'}
function sidebarItems(mode:Mode,oneSearch:boolean):NavItem[]{
 const items=navItems(mode).filter(it=>!oneSearch||!SEARCH_PAGES.has(it.page))
 if(filePages(mode).length<2)return items
 const out:NavItem[]=[];for(const it of items){if(!FILE_PAGES.includes(it.page)){out.push(it);continue}if(!out.some(x=>x.page===FILES_ENTRY))out.push({page:FILES_ENTRY,label:'Files',icon:'folder'})}
 return out
}
export function FilesTabs({mode,page,onPage}:{mode:Mode,page:string,onPage:(p:string)=>void}){
 const tabs=filePages(mode);if(tabs.length<2||!FILE_PAGES.includes(page))return null
 return <div className="files-tabs" role="tablist" aria-label={t('Files')}>{tabs.map(it=><button key={it.page} role="tab" aria-selected={page===it.page} className={page===it.page?'active':''} onClick={()=>{lsSet('filesTab',it.page);onPage(it.page)}}><Icon name={it.icon} inline/>{t(it.label)}</button>)}</div>
}
export const isMode=(m:any):m is Mode=>MODES.includes(m)
export const isTopPage=(mode:Mode,page:string)=>NAV[mode].items.some(i=>i.page===page)
export function startPage(mode:Mode){const last=lsGet('lastPage:'+mode)||'';return isTopPage(mode,last)?last:NAV[mode].items[0].page}
export function pageLabel(mode:Mode,page:string){const own=NAV[mode].items.find(i=>i.page===page);if(own)return t(own.label);for(const m of MODES){const i=NAV[m].items.find(x=>x.page===page);if(i)return t(i.label)}return DETAIL_TITLES[page]?t(DETAIL_TITLES[page]):'NovelReader'}
export const SHORTCUTS:[string,string][]=[['Ctrl+1 … 5','Switch mode (Books, Anime, Series, Movies, Music)'],['Ctrl+K','Search everywhere'],['/','Jump to the search field of the page'],['Alt+←','Go back to the previous page (mouse back button too)'],['Ctrl+B','Collapse or expand the sidebar'],['?','Show or hide this list'],['Esc','Close this list / leave a text field']]
export function ShortcutsDialog({onClose}:{onClose:()=>void}){const ref=useRef<HTMLDivElement>(null);useEffect(()=>{ref.current?.focus()},[]);return <div className="kbd-overlay" onClick={onClose}><div className="kbd-dialog" role="dialog" aria-modal="true" aria-labelledby="kbd-title" tabIndex={-1} ref={ref} onClick={e=>e.stopPropagation()}><h2 id="kbd-title">{t('Keyboard shortcuts')}</h2><dl>{SHORTCUTS.map(([k,v])=><React.Fragment key={k}><dt><kbd>{k}</kbd></dt><dd>{t(v)}</dd></React.Fragment>)}</dl><button className="primary" onClick={onClose}>{t('Close')}</button></div></div>}
export function Sidebar({mode,page,collapsed,onMode,onPage,onToggle,onHelp,onSearch,onHome,onLists,extra}:{mode:Mode,page:string,collapsed:boolean,onMode:(m:Mode)=>void,onPage:(p:string)=>void,onToggle:()=>void,onHelp:()=>void,onSearch?:()=>void,onHome?:()=>void,onLists?:()=>void,extra?:React.ReactNode}){
 const top=isTopPage(mode,page)?page:PARENT[page],current=FILE_PAGES.includes(top)&&filePages(mode).length>1?FILES_ENTRY:top,version=useAppVersion()
 return <aside className="sidebar" aria-label={t('Main navigation')}>
  <div className="brand-row"><button type="button" className="brand" aria-label={t('NovelReader: back to the library')} title={t('Back to the library')} onClick={()=>onPage(navItems(mode)[0].page)}><span className="brand-full">NOVEL<span>READER</span></span><span className="brand-short">N<span>R</span></span></button><button className="iconbtn collapse-btn" onClick={onToggle} title={t(collapsed?'Expand sidebar':'Collapse sidebar')+' (Ctrl+B)'} aria-label={t(collapsed?'Expand sidebar':'Collapse sidebar')} aria-expanded={!collapsed}><Icon name="sidebar"/></button></div>
  <div className="mode-switch" role="tablist" aria-label={t('Mode')}>{MODES.map((m,i)=><button key={m} role="tab" aria-selected={mode===m} className={mode===m?'active':''} onClick={()=>onMode(m)} title={t(NAV[m].label)+' (Ctrl+'+(i+1)+')'}><Icon name={NAV[m].icon}/><span className="label">{t(NAV[m].label)}</span></button>)}</div>
  {onHome&&<button className="home-open" onClick={onHome} title={t('Continue')+' (Ctrl+H)'} aria-label={t('Continue')}><Icon name="play"/><span className="label">{t('Continue')}</span></button>}
  {onSearch&&<button className={'qs-open'+(SEARCH_PAGES.has(page)?' active':'')} aria-current={SEARCH_PAGES.has(page)?'page':undefined} onClick={onSearch} title={t('Search everywhere')+' (Ctrl+K)'}><Icon name="search"/><span className="label">{t('Search')}</span><kbd className="label">Ctrl K</kbd></button>}
  <nav className="nav-list">{sidebarItems(mode,!!onSearch).map(it=><button key={it.page} className={'nav-item'+(current===it.page?' active':'')} aria-current={current===it.page?'page':undefined} onClick={()=>onPage(it.page===FILES_ENTRY?lastFilesPage(mode):it.page)} aria-label={t(it.label)} title={collapsed?t(it.label):undefined}><Icon name={it.icon}/><span className="label">{t(it.label)}</span></button>)}</nav>
  <div className="grow"/>
  {extra}
  {/* Your own lists (features/lists.tsx): films, series, anime and novels together, whatever the section. */}
  {onLists&&<button className={'nav-item subtle lists-open'+(LIST_PAGES.includes(page)?' active':'')} aria-current={LIST_PAGES.includes(page)?'page':undefined} onClick={onLists} aria-label={t('My lists')} title={t('My lists')}><Icon name="list"/><span className="label">{t('My lists')}</span></button>}
  <button className={'nav-item subtle'+(page==='settings'?' active':'')} aria-current={page==='settings'?'page':undefined} onClick={()=>onPage('settings')} title={t('Settings')}><Icon name="gear"/><span className="label">{t('Settings')}</span></button>
  {/* Keyboard shortcuts: "?" anywhere, and Settings › About. */}
  <div className="version">{version?(collapsed?'v'+version:(onAndroid()?'Android':'Windows')+' · v'+version):''}</div>
 </aside>
}

// ---- Phone layout (narrow screens, the Android app) ---------------------------------
export const onAndroid=()=>typeof document!=='undefined'&&document.documentElement.classList.contains('android')
export function useMedia(q:string){
 const[m,setM]=useState(()=>typeof matchMedia==='function'&&matchMedia(q).matches)
 useEffect(()=>{if(typeof matchMedia!=='function')return;const mq=matchMedia(q),f=()=>setM(mq.matches);f();mq.addEventListener?.('change',f);return()=>mq.removeEventListener?.('change',f)},[q])
 return m
}
export const PHONE_QUERY='(max-width:600px)'
// Pages that need the PC (torrents): not shown on Android.
const PC_ONLY=new Set(['archive'])
// iPhone: no access to the device's video folders either.
const onIosDevice=()=>typeof document!=='undefined'&&document.documentElement.classList.contains('ios')
export const navItems=(mode:Mode)=>NAV[mode].items.filter(i=>!(onAndroid()&&PC_ONLY.has(i.page))&&!(onIosDevice()&&i.page==='localVideos'))
// Short names for the bottom bar.
const SHORT:Record<string,string>={'Anime Library':'Library','Series Library':'Library','Movie Library':'Library','Global Search':'Search','Bookmarks & notes':'Notes'}
/** Phone: the modes on top, the 4 main pages at the bottom (thumb reach), the rest
 * under "More". Hidden while reading, which is full screen. */
export function MobileNav({mode,page,onMode,onPage,onSearch,onHome,onLists,extra}:{mode:Mode,page:string,onMode:(m:Mode)=>void,onPage:(p:string)=>void,onSearch?:()=>void,onHome?:()=>void,onLists?:()=>void,extra?:React.ReactNode}){
 const[more,setMore]=useState(false)
 // Height of the top bar, for what must stay visible just under it (update banner).
 const topRef=useRef<HTMLElement>(null)
 useEffect(()=>{const el=topRef.current;if(!el)return;const set=()=>document.documentElement.style.setProperty('--m-top-h',el.offsetHeight+'px');set();const ro=typeof ResizeObserver!=='undefined'?new ResizeObserver(set):null;ro?.observe(el);return()=>{ro?.disconnect();document.documentElement.style.removeProperty('--m-top-h')}},[page==='reader'])
 const current=isTopPage(mode,page)?page:PARENT[page]
 const items=navItems(mode),main=items.slice(0,4),rest=items.slice(4)
 useEffect(()=>{setMore(false)},[mode,page])
 // The watch party opens its own window: this sheet gets out of its way.
 useEffect(()=>{const f=()=>setMore(false);window.addEventListener('nr-party-open',f);return()=>window.removeEventListener('nr-party-open',f)},[])
 if(page==='reader')return null
 const go=(p:string)=>{setMore(false);onPage(p)}
 return <>
  <header className="m-top" ref={topRef}>
   <div className="m-modes" role="tablist" aria-label={t('Mode')}>{MODES.map(m=><button key={m} role="tab" aria-selected={mode===m} className={'m-mode-'+m+(mode===m?' active':'')} onClick={()=>onMode(m)} aria-label={m==='music'?t(NAV[m].label):undefined}><Icon name={NAV[m].icon}/><span>{t(NAV[m].label)}</span></button>)}</div>
   {onHome&&<button className="m-search m-home" onClick={onHome} aria-label={t('Continue')}><Icon name="play"/></button>}
   {onSearch&&<button className="m-search" onClick={onSearch} aria-label={t('Search everywhere')}><Icon name="search"/></button>}
  </header>
  <nav className="m-bottom" aria-label={t('Main navigation')}>
   {main.map(it=><button key={it.page} className={'m-tab'+(current===it.page?' active':'')} aria-current={current===it.page?'page':undefined} aria-label={t(it.label)} onClick={()=>go(it.page)}><Icon name={it.icon}/><span>{t(SHORT[it.label]||it.label)}</span></button>)}
   <button className={'m-tab'+(more||page==='settings'||LIST_PAGES.includes(page)||rest.some(i=>i.page===current)?' active':'')} aria-expanded={more} aria-label={t('More')} onClick={()=>setMore(m=>!m)}><Icon name="more"/><span>{t('More')}</span></button>
  </nav>
  {more&&<div className="m-sheet-backdrop" onClick={()=>setMore(false)}><div className="m-sheet" role="dialog" aria-modal="true" aria-label={t('More')} onClick={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();setMore(false)}}}>
   {rest.map(it=><button key={it.page} className={'m-sheet-item'+(current===it.page?' active':'')} aria-current={current===it.page?'page':undefined} onClick={()=>go(it.page)}><Icon name={it.icon}/><span>{t(it.label)}</span></button>)}
   {onLists&&<button className={'m-sheet-item'+(LIST_PAGES.includes(page)?' active':'')} aria-current={LIST_PAGES.includes(page)?'page':undefined} onClick={()=>{setMore(false);onLists()}}><Icon name="list"/><span>{t('My lists')}</span></button>}
   <button className={'m-sheet-item'+(page==='settings'?' active':'')} aria-current={page==='settings'?'page':undefined} onClick={()=>go('settings')}><Icon name="gear"/><span>{t('Settings')}</span></button>
   {extra&&<div className="m-sheet-extra">{extra}</div>}
  </div></div>}
 </>
}

// ---- Welcome guide (first launch) ------------------------------------------------
// First launch, three short steps: language, what you want to start with, and
// (for videos) the recommended sources in one click. Books need no install.
export function Welcome({lang,onLang,onClose,onStart,onInstall}:{lang:Lang,onLang:(l:Lang)=>void,onClose:()=>void,onStart:(mode:Mode,search:boolean)=>void,onInstall?:(mode:Mode)=>Promise<string|void>}){
 const[step,setStep]=useState(0),[choice,setChoice]=useState<Mode>('books'),[inst,setInst]=useState<{state:'idle'|'busy'|'done'|'error',text?:string}>({state:'idle'}),ref=useRef<HTMLDivElement>(null)
 useEffect(()=>{ref.current?.querySelector<HTMLElement>('.welcome-body button, .welcome-actions .primary')?.focus()},[step])
 const video=choice!=='books'&&choice!=='music'&&!!onInstall&&!onIosDevice()
 const install=async()=>{setInst({state:'busy'});try{const text=await onInstall!(choice);setInst({state:'done',text:text||''})}catch(e:any){setInst({state:'error',text:String(e?.message||e)})}}
 const WHAT:Record<Mode,string>={books:'Novels, manhwa and manga to read',anime:'Anime, subbed or dubbed',series:'TV series, season by season',movies:'Films',music:'Stations made on your device, and your own music'}
 const steps=[
  <><h1>{t('Welcome to NovelReader')}</h1><p>{t('Books, anime, series and films in one place, on your PC and your phone. First, choose your language:')}</p>
   <div className="rs-seg welcome-lang" role="radiogroup" aria-label={t('Language')}>{LANGS.map(l=><button key={l.id} role="radio" aria-checked={lang===l.id} className={lang===l.id?'on':''} onClick={()=>onLang(l.id)}>{l.label}</button>)}</div></>,
  <><h1>{t('What do you want to start with?')}</h1><p>{t('You can switch at any time with the tabs at the top.')}</p>
   <div className="welcome-choices" role="radiogroup" aria-label={t('Section')}>{MODES.map(m=><button key={m} role="radio" aria-checked={choice===m} className={choice===m?'on':''} onClick={()=>{setChoice(m);setInst({state:'idle'})}}><Icon name={NAV[m].icon}/><b>{t(NAV[m].label)}</b><span>{t(WHAT[m])}</span></button>)}</div></>,
  video?<><h1>{t('Get your sources')}</h1><p>{t('Videos come from sources (sites). Install the recommended ones in one click; you can add or remove some later in Sources.')}</p>
   <div className="welcome-install">{inst.state==='done'?<p className="welcome-ok" role="status"><Icon name="check" inline/>{inst.text||t('Sources installed. You are ready.')}</p>:<button className="primary" disabled={inst.state==='busy'} onClick={install}>{inst.state==='busy'?t('Installing…'):t('Install the recommended sources')}</button>}
   {inst.state==='error'&&<p className="welcome-err" role="alert">{t('The sources could not be installed now. You can do it later from Sources.')}</p>}</div></>
  :choice==='music'?<><h1>{t('You are ready')}</h1><ol className="welcome-steps">
   <li><span>1</span>{t('Start a station: its music is composed on your device.')}</li>
   <li><span>2</span>{t('Add your own audio files in My music.')}</li>
   <li><span>3</span>{t('The music keeps playing while you read or browse.')}</li></ol></>
  :<><h1>{t('You are ready')}</h1><ol className="welcome-steps">
   <li><span>1</span>{t('Search a title: the book sources are already included.')}</li>
   <li><span>2</span>{t('Pick a result: NovelReader adds it to your library.')}</li>
   <li><span>3</span>{t('Click Continue in your library to start reading.')}</li></ol></>
 ]
 const last=step===steps.length-1
 return <div className="kbd-overlay welcome-overlay"><div className="welcome" role="dialog" aria-modal="true" aria-label={t('Welcome to NovelReader')} ref={ref}>
  <div className="welcome-dots" aria-hidden="true">{steps.map((_,i)=><span key={i} className={i===step?'on':''}/>)}</div>
  <div className="welcome-body">{steps[step]}</div>
  <div className="welcome-actions">
   <button className="welcome-skip" onClick={onClose}>{t('Skip')}</button>
   <div>{step>0&&<button onClick={()=>setStep(step-1)}>{t('Back')}</button>}
    {last?<><button onClick={()=>{onClose();onStart(choice,false)}}>{t('Explore on my own')}</button><button className="primary" onClick={()=>{onClose();onStart(choice,true)}}>{choice==='music'?t('Start a station'):t('Search a title')}</button></>:<button className="primary" onClick={()=>setStep(step+1)}>{t('Next')}</button>}</div>
  </div>
 </div></div>
}

