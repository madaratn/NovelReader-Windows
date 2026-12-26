import{LangBar,useLangChoice}from'./ui/lang-bar'
import{logHistory}from'./lib/history'
import{readAhead,takeAhead,peekAhead}from'./lib/read-ahead'
import{comicPages}from'./lib/comic'
import{ComicReader,ComicSettings,loadComicPrefs,saveComicPrefs,type ComicPrefs}from'./features/comic'
import{usePaged,PageFooter,AutoScroll,useVolumeKeys}from'./features/paged'
import{useBookImport,ImportToast,DropOverlay,isLocalBook}from'./features/local-books'
import{installModalFocus}from'./lib/modal-focus'
import{handleBack}from'./platform/tv'
import{HomePanel,HistoryPage,continueItems,homeAtStart,usePcInbox,type HomeItem,type Incoming}from'./features/home'
import{WhatsNew}from'./features/whats-new'
import{onAppLink,parseNovelLink,type SharedNovel}from'./lib/app-links'
import{ListsLayer,ListsPage,ListPage,showList,AddToListButton,ownedTitle}from'./features/lists'
import{itemFromMedia,type ListItem}from'./lib/lists'
import{byHealth,noteSourceRun,sourceBroken,sourceHealth}from'./lib/source-health'
import{deviceNotify,askNotifications,syncWatchlist}from'./platform/android-notify'
import React,{useEffect,useLayoutEffect,useMemo,useRef,useState}from'react'
import{createRoot}from'react-dom/client'
import'@fontsource-variable/inter'
import'./style.css'
import'./reader-fonts.css'
import'./lib/theme'
import{t,plural,getLang,setLang,LANGS,type Lang}from'./i18n'
import{NovelDetail,NovelLibrary,readingOf}from'./features/library'
import type{Removed,Shelf,UpdateState}from'./features/library'
import{NotesPage,ChapterHighlights,SelectionToolbar,BookmarkButton,moveAnnotations,putAnnotations,readAnnotations}from'./features/annotations'
import{MoveSource}from'./features/migrate'
import{landing,sameChapters,type Landing}from'./lib/migrate'
import type{Annotation}from'./features/annotations'
import{readableBlocks}from'./features/reader'
import{useFolderSync}from'./features/sync'
import{FindBar,readerFont,READER_WIDTHS,ReaderSettings,ReaderTTS,chapterHtml,loadReaderPrefs,useReadingAwake,useReaderBrightness}from'./features/reader'
import type{ReaderPrefs}from'./features/reader'
import{NovelDiscover,NovelSearch,SourcesPage,normTitle}from'./features/search'
import{ReportButton,captureUiLogs,noteForReport}from'./features/report'
import{scheduleHomeCheck}from'./features/home-check'
import{loadScan,scanFor,sourceFits,sourceSections,setAside}from'./lib/source-kinds'
import{ProfileSwitcher}from'./features/profiles'
import{CalendarPage,NextAiring}from'./features/calendar'
import{PinHost,PinGate,useParental,kidsBlock}from'./features/parental'
import{ResumeElsewhere}from'./features/resume'
import{startLinkRelay}from'./features/link-remote'
import{YearPage}from'./features/year'
import{saveLibrary,loadLibrary,hydrateLibrary,withChapters}from'./lib/chapter-store'
import{WatchPartyBridge,party,videoSources,knownSourcePkg,type PartyMedia,type PartyOpen}from'./features/watch-party'
import{WatchPartyButton,WatchPartyPanel,PartyOverlay,PartyCams,PartyReturn,PartyMiniBar}from'./features/party-ui'
import{PartyTheater}from'./features/party-theater'
import{anilistOnWatched}from'./features/anilist'
import{malOnWatched}from'./features/mal'
import{useTvAndGamepad}from'./features/tv'
import{TranslateControl,autoTranslateFor,translateChapterHtml,translateTarget,isRateLimited,translationMessage,lastTranslation,megabytes}from'./features/translate'
import{QuickSearch,type QuickKind}from'./features/quick-search'
import{ExtUpdateBanner,ExtensionUpdates,backgroundExtensionCheck}from'./features/ext-updates'
import{applyDownloadSettings,BatchDownload,DownloadsPage,EpisodeDownload,flushAutoDeletes,noteWatched,offlineVideoFor,useDownloads}from'./features/downloads'
import{SettingsPage,UpdateBanner,applyBackground,collectBackup,notifyNewChapters,notifyNewEpisodes,useUpdateStatus,SOURCES_KINDS,type SourcesKind}from'./features/settings'
import{EngineBoxNotice}from'./features/engine-box'
import{startDataWatch,onMobileData}from'./lib/data-saver'
// Mobile data or not, known before the first video (src/lib/data-saver.ts).
startDataWatch()
import type{ImportResult}from'./features/settings'
import{bumpStats,lastActivity,markActivity}from'./features/stats'
import{ArchivePage,LocalVideos,playerKeys,rememberVolume,restoreVolume,useVideoShortcuts}from'./features/videos'
import type{Plugin}from'./lib/types'
import{isTrustedBookPluginUrl}from'./lib/book-plugin-policy'
import{bookCodeUsable,bookPins,checkedBookCode}from'./lib/book-pins'
import{clamp,focusPageSearch,isTyping,lsGet,lsSet,timeAgo}from'./lib/util'
import{Help,Cover,ErrorBoundary,NoticeText,Icon}from'./ui/common'
import{FilesTabs,MODES,MobileNav,PHONE_QUERY,ShortcutsDialog,Sidebar,Welcome,isMode,isTopPage,pageLabel,startPage,useMedia}from'./ui/shell'
import type{Mode}from'./ui/shell'
const MANIFEST='https://raw.githubusercontent.com/LNReader/lnreader-plugins/plugins/v3.0.0/.dist/plugins.min.json'
// (The manga sources, lib/manga.ts: MangaDex in every language and the sites the person added, are
// searched with the novel sources, by the same language choice: mangaSources() where they are listed.)
// The video repositories NovelReader starts with (and knows). Any other one is added only once the
// person agrees, and stays marked as added by them: its extensions are programs no one here checked.
// Checked Nov 2026: Yūzōnō and salmanbappi publish the code of their extensions and build them
// automatically from it (salmanbappi also signs them); MSR has three sources in Hindi, little
// updated, and is off unless turned on. The other repositories around were abandoned or archived
// (Kohi-den, hollow FR, punpunsx, Kholbi, Sadwhy): their extensions no longer get fixes.
const KNOWN_REPO_LIST=[{name:'Yūzōnō',url:'https://raw.githubusercontent.com/yuzono/anime-repo/repo/index.min.json'},{name:'MSR',url:'https://raw.githubusercontent.com/msrofficial/anime-repo/repo/index.min.json'},{name:'salmanbappi',url:'https://raw.githubusercontent.com/salmanbappi/extensions-repo/main/index.min.json'}]
const repoNote=(url:string)=>/yuzono\/anime-repo/.test(url)?t('About 250 sources, the most in French and Arabic. Its code is public and built automatically.'):/salmanbappi\/extensions-repo/.test(url)?t('About 100 sources, mostly in English. Its code is public, built automatically and signed.'):/msrofficial\/anime-repo/.test(url)?t('Three sources in Hindi, rarely updated. Off unless you need them.'):''
const KNOWN_REPOS=KNOWN_REPO_LIST.map(r=>r.url)
import{titleInfo,matchScore,yearOf}from'./lib/title-match'
import{mediaPosKey,readMediaPos,mediaNorm,mediaCover,enrichMediaCover,episodeNo,seasonNo,seasonHasName,episodeCode,episodePlace,orderedEpisodes,fetchEpisodes,fetchDetails,missingSeasons,cleanEngineError,type MediaKind}from'./lib/media'
import{prefetchEpisodeLinks,linksReady,isHlsLink}from'./features/media-player'
import{startBegin,startCancel,startTrying,startServers,startFailed,startChosen}from'./lib/start-log'
import{TitleExtras,MoreLikeThis}from'./features/title-extras'
import{EpisodeAudio}from'./features/episode-audio'
import{speedOf}from'./lib/source-speed'
import{orderSources,pickedSource,setPickedSource,titleKeyOf}from'./lib/source-choice'
import{audioFit,audioLangName,audioWanted,byAudio,guessAudio,loadSiteLangs,notedAudio,noteAudio,serverLabel,siteLangOf,unwantedSource}from'./lib/audio-lang'
import{probeAudio,probedAudio}from'./lib/audio-probe'
import{catalogGenresOf,needsCatalogGenres,RETRY_AFTER,CatalogBusy}from'./lib/genre-enrich'
import{bookPageUrl,isSiteCheckError}from'./lib/book-url'
import{youtubeVideo,qualityScore,fetchVideosProgressive,hasRemembered,REMOTE_PLAYER_CONFIG,remoteMode,fetchVideosCached,prefetchNextEpisode,rememberServer,preferRemembered,sourceKey,serverKey,proxySubtitleTracks,brokenSources,isSourceDead,BROKEN_SOURCE_RE,normalizeRemoteVideos,AnimeVideo,type RemoteMediaMode}from'./features/media-player'
import{SourcePicker,titleRef,genreList,continueTarget,nextSeasonQuery,SetAsideNotice,CloudflarePanel,EpisodeGrid,applyEpisodeCounts,scanNewEpisodes,MEDIA_STATUS,MediaDiscover,MediaFacts,MediaHero,MediaLibrary,MediaSearch,VideoSourceHealth,WatchStats,factLabel,lastEpisodeIndex,parseMediaDescription}from'./features/media'
import{engineFetch,engineBase,onIos}from'./lib/engine'
import{PcLinkSettings}from'./features/pc-link'
import{TntvSetup}from'./features/tn-tv-setup'
import{MusicStations,MusicDiscover,MusicShow,MusicLibrary,MusicLists,MusicDetail,MusicMini,MusicBar,MusicLayer,openMusicDetail,detailPage,useMusicActive,type DetailKind}from'./features/music'
import{music,suggest as musicSuggest}from'./lib/music'
import{bookSetAside,loadBookStatus}from'./lib/book-status'
import{searchBooks,parseBook,parseBookChapter}from'./lib/book-api'
import{isManga,mangaSources,extPlugin,mangaLang}from'./lib/manga'
import{mangaCatalogue,ratingAllowed}from'./lib/manga-ext'
import{MangaPage}from'./features/manga'
// How well a video source works now (0 works … 5 failing here): lib/source-health.ts.
const healthScore=(c:{sourceName?:any,sourceId?:any})=>sourceHealth(String(c.sourceName||''),String(c.sourceId||'')).score
// The sources of a section (Settings › Sources); Music has none.
const kindOfMode=(m:Mode):SourcesKind|null=>m==='books'||m==='anime'||m==='series'||m==='movies'?m:null
// Sources page, third block: engine, Cloudflare, repositories. Closed by default;
// remembered once opened.
function SourcesAdvanced({children}:{children:React.ReactNode}){const[open,setOpen]=useState(()=>lsGet('sourcesAdvanced')==='1');return <details className="sources-advanced" open={open} onToggle={e=>{const o=(e.currentTarget as HTMLDetailsElement).open;setOpen(o);lsSet('sourcesAdvanced',o?'1':'0')}}><summary><span>{t('Advanced')}</span><small>{t('Video engine, Cloudflare, extension repositories')}</small></summary><div className="sources-advanced-body">{children}</div></details>}
function App(){
 const[selectedAnime,setSelectedAnime]=useState<any>(null),[selectedEpisode,setSelectedEpisode]=useState<any>(null),[animeVideos,setAnimeVideos]=useState<any[]>([]),[selectedVideo,setSelectedVideo]=useState<any>(null),[animeVideoLoading,setAnimeVideoLoading]=useState(false),[animeDetailLoading,setAnimeDetailLoading]=useState(false),[page,setPageState]=useState<string>(()=>{const m=lsGet('mode');return startPage(isMode(m)?m:'books')}),[mode,setModeState]=useState<Mode>(()=>{const m=lsGet('mode');return isMode(m)?m:'books'}),[animeRepoUrl,setAnimeRepoUrl]=useState(()=>localStorage.getItem('animeRepoUrl')||'https://raw.githubusercontent.com/yuzono/anime-repo/repo/index.min.json'),[repoAsk,setRepoAsk]=useState(''),[animeRepos,setAnimeRepos]=useState<any[]>(()=>{const defaults=[{name:'Yūzōnō',url:'https://raw.githubusercontent.com/yuzono/anime-repo/repo/index.min.json',enabled:true},{name:'MSR',url:'https://raw.githubusercontent.com/msrofficial/anime-repo/repo/index.min.json',enabled:false},{name:'salmanbappi',url:'https://raw.githubusercontent.com/salmanbappi/extensions-repo/main/index.min.json',enabled:true}];try{const saved=JSON.parse(localStorage.getItem('animeRepos')||'null');if(!Array.isArray(saved)){localStorage.setItem('repoMsrOff','1');return defaults}// Kohi-den was archived in May 2026 and its server no longer answers.
const merged=saved.map((r:any)=>/kohiden\.xyz/i.test(String(r?.url||''))?{...r,enabled:false}:r)
// MSR (three sources in Hindi) is off by default since 0.55: turned off once, and kept as the
// person sets it after that.
if(!localStorage.getItem('repoMsrOff')){localStorage.setItem('repoMsrOff','1');for(let i=0;i<merged.length;i++)if(/msrofficial\/anime-repo/i.test(String(merged[i]?.url||'')))merged[i]={...merged[i],enabled:false};localStorage.setItem('animeRepos',JSON.stringify(merged))}
for(const d of defaults)if(!merged.some((r:any)=>r.url===d.url))merged.push(d);return merged}catch{return defaults}}),[animeSources,setAnimeSources]=useState<any[]>([]),[animeCatalogFilter,setAnimeCatalogFilter]=useState(''),[selectedAnimeSource,setSelectedAnimeSource]=useState<any>(null),[animeEngine,setAnimeEngine]=useState<any>(null),[animeDebug,setAnimeDebug]=useState<any>(null),[animeNotice,setAnimeNotice]=useState<any>(null),[animeResults,setAnimeResults]=useState<any[]>([]),[animeSearchLog,setAnimeSearchLog]=useState<any[]>([]),[animeSearching,setAnimeSearching]=useState(false),[animeSourceLoading,setAnimeSourceLoading]=useState(false),[animeQuery,setAnimeQuery]=useState(''),[movieQuery,setMovieQuery]=useState(''),[movieSearching,setMovieSearching]=useState(false),[movieResults,setMovieResults]=useState<any[]>([]),[selectedMovie,setSelectedMovie]=useState<any>(null),[movieLoading,setMovieLoading]=useState(false),[movieLibrary,setMovieLibrary]=useState<any[]>(()=>{try{return JSON.parse(localStorage.getItem('movieLibrary')||'[]')}catch{return []}}),[seriesQuery,setSeriesQuery]=useState(''),[seriesSearching,setSeriesSearching]=useState(false),[seriesResults,setSeriesResults]=useState<any[]>([]),[selectedSeries,setSelectedSeries]=useState<any>(null),[seriesLoading,setSeriesLoading]=useState(false),[seriesLibrary,setSeriesLibrary]=useState<any[]>(()=>{try{return JSON.parse(localStorage.getItem('seriesLibrary')||'[]')}catch{return []}}),[animeLibrary,setAnimeLibrary]=useState<any[]>(()=>{try{return JSON.parse(localStorage.getItem('animeLibrary')||'[]')}catch{return []}}),[comicTab,setComicTab]=useState<'all'|'manhwa'|'manhua'|'manga'>('all'),[comicQuery,setComicQuery]=useState(''),[comics,setComics]=useState<any[]>(()=>{try{return JSON.parse(localStorage.getItem('comicsLibrary')||'[]')}catch{return []}}),[readerTheme,setReaderTheme]=useState<'dark'|'light'>(()=>(localStorage.getItem('readerTheme') as 'dark'|'light')||'dark'),[reader,setReader]=useState<any>(null),[readerLoading,setReaderLoading]=useState(false),[selectedNovel,setSelectedNovel]=useState<any>(null),[chapterFilter,setChapterFilter]=useState(''),[library,setLibrary]=useState<any[]>(()=>loadLibrary()),[plugins,setPlugins]=useState<Plugin[]>([]),[filter,setFilter]=useState(''),[novelQuery,setNovelQuery]=useState(''),[matches,setMatches]=useState<{plugin:Plugin,novel:any}[]>([]),[scan,setScan]=useState<{plugin:Plugin,status:string}[]>([]),[loading,setLoading]=useState(false),[error,setError]=useState(''),[installed,setInstalled]=useState<Record<string,Plugin>>(()=>{try{return JSON.parse(localStorage.getItem('installedSources')||'{}')}catch{return {}}})
 // Language chips for the catalog of video sources, as in Books.
 const catalogLangs=useLangChoice('videoCatalogLangs',animeSources)
 // Navigation: every page change goes through setPage so we can keep a back
 // stack, remember the last page per mode and reset scroll.
 // Language (re-renders the whole tree; strings are looked up at render time).
 const[lang,setLangState]=useState<Lang>(getLang())
 const changeLang=(l:Lang)=>{setLang(l);setLangState(l)}
 const navStack=useRef<{mode:Mode,page:string,y:number,sub?:string}[]>([]),restoreY=useRef<number|null>(null),modeRef=useRef(mode),pageRef=useRef(page)
 modeRef.current=mode;pageRef.current=page
 const[homeOpen,setHomeOpen]=useState(false)
 // Android: the Back button / gesture / TV remote (MainActivity fires "nrBack").
 useEffect(()=>{const onBack=()=>{if(!handleBack(()=>goBackRef.current()))(window as any).Capacitor?.Plugins?.Player?.leave?.()};window.addEventListener('nrBack',onBack);return()=>window.removeEventListener('nrBack',onBack)},[])
 const[collapsed,setCollapsed]=useState(()=>lsGet('sidebarCollapsed')==='1'),[showKeys,setShowKeys]=useState(false),[qsOpen,setQsOpen]=useState(false)
 // Each step remembers how far the page was scrolled: going back returns to the same
 // place in the list, not to its top. Choosing the page you are already on goes to its top.
 // The place is noted when the click or key press starts: by the time the page
 // changes, the list may already have shrunk (the title is loading) and moved.
 const intent=useRef({y:0,at:0})
 useEffect(()=>{const note=()=>{intent.current={y:window.scrollY||0,at:Date.now()}};window.addEventListener('pointerdown',note,true);window.addEventListener('keydown',note,true);return()=>{window.removeEventListener('pointerdown',note,true);window.removeEventListener('keydown',note,true)}},[])
 const here=()=>({mode:modeRef.current,page:pageRef.current,y:Date.now()-intent.current.at<8000?intent.current.y:window.scrollY||0})
 const setPage=(next:string)=>{if(next===pageRef.current){window.scrollTo({top:0,behavior:'smooth'});return}navStack.current.push(here());if(navStack.current.length>50)navStack.current.shift();setPageState(next)}
 const switchMode=(m:Mode)=>{if(m===modeRef.current){setPage(startPage(m));return}navStack.current.push(here());setModeState(m);lsSet('mode',m);setPageState(startPage(m))}
 // Music: an album, artist or playlist opened from anywhere (the player is on every page).
 const musicGo=(type:DetailKind,key:string)=>{openMusicDetail(type,key);const p=detailPage(type);if(modeRef.current!=='music'){navStack.current.push(here());setModeState('music');lsSet('mode','music');setPageState(p)}else setPage(p)}
 const musicOn=useMusicActive()
 const kidsState=useParental()
 const kidsGate=kidsState.kids&&!kidsState.unlocked&&page==='settings'
 // Settings › Sources shows the sources of the section in use, or of the one asked for (openSources).
 const[sourcesKind,setSourcesKind]=useState<SourcesKind>(()=>kindOfMode(mode)||(SOURCES_KINDS.includes(lsGet('sourcesKind') as SourcesKind)?lsGet('sourcesKind') as SourcesKind:'books'))
 useEffect(()=>{const k=kindOfMode(mode);if(k)setSourcesKind(k)},[mode])
 // A section of Settings asked for by another part of the app: it opens directly (on the phone too).
 const openSettings=(tab:string)=>{lsSet('settingsTab',tab);sessionStorage.setItem('settingsGo','1');window.dispatchEvent(new CustomEvent('nr-settings-tab',{detail:tab}));setPage('settings')}
 const openSources=(k:SourcesKind)=>{setSourcesKind(k);lsSet('sourcesKind',k);openSettings('sources')}
 // A step inside a page (a section of Settings opened from the phone's list): Back comes back to the
 // page as it was before that step ('nr-sub-back'), without leaving it.
 const pushSub=(sub:string)=>{navStack.current.push({...here(),sub});if(navStack.current.length>50)navStack.current.shift()}
 const dropSub=(sub:string)=>{navStack.current=navStack.current.filter(x=>x.sub!==sub)}
 const goBack=()=>{const prev=navStack.current.pop();if(!prev)return false
  if(prev.sub){if(prev.page===pageRef.current){window.dispatchEvent(new CustomEvent('nr-sub-back',{detail:prev.sub}));return true}return goBack()}
  restoreY.current=prev.y;if(prev.mode!==modeRef.current){setModeState(prev.mode);lsSet('mode',prev.mode)}setPageState(prev.page);return true}
 const toggleSidebar=()=>setCollapsed(c=>{lsSet('sidebarCollapsed',c?'0':'1');return !c})
 // Choosing an episode further down the page brings the video (at the top) into view.
 useEffect(()=>{if(selectedEpisode&&['animeDetail','seriesDetail','movieDetail'].includes(page))window.scrollTo({top:0})},[selectedEpisode])
 useEffect(()=>{if(isTopPage(mode,page))lsSet('lastPage:'+mode,page);document.title=pageLabel(mode,page)+' · NovelReader';if(page==='reader')return
  const y=restoreY.current;restoreY.current=null
  if(!y){window.scrollTo({top:0});return}
  // Back: the list may still be filling in, so the place is looked for during a short while.
  let tries=0,stop=false;const go=()=>{if(stop)return;if(Math.abs((window.scrollY||0)-y)>4)window.scrollTo({top:y,behavior:'instant' as ScrollBehavior});if(++tries<14)setTimeout(go,60)};go()
  // Any action of the user ends it: the page is theirs again.
  const cancel=()=>{stop=true},evs=['wheel','touchstart','pointerdown','keydown'];for(const e of evs)window.addEventListener(e,cancel,{once:true,passive:true})
  return()=>{stop=true;for(const e of evs)window.removeEventListener(e,cancel)}},[mode,page,lang])
 useEffect(()=>{
  const onKey=(e:KeyboardEvent)=>{
   const typing=isTyping(e.target),ctrl=e.ctrlKey||e.metaKey
   if(e.key==='Escape'){if(showKeysRef.current){setShowKeys(false);e.preventDefault()}else if(typing)(e.target as HTMLElement).blur();return}
   if(ctrl&&!e.altKey&&/^[1-5]$/.test(e.key)){e.preventDefault();switchModeRef.current(MODES[Number(e.key)-1]);return}
   if(ctrl&&e.key.toLowerCase()==='k'){e.preventDefault();setQsOpen(o=>!o);return}
   if(ctrl&&e.key.toLowerCase()==='h'){e.preventDefault();setHomeOpen(o=>!o);return}
   if(ctrl&&e.key.toLowerCase()==='b'){e.preventDefault();toggleSidebar();return}
   if(e.altKey&&e.key==='ArrowLeft'&&!typing){e.preventDefault();goBackRef.current();return}
   if(typing||ctrl||e.altKey)return
   if(e.key==='/'){if(focusPageSearch())e.preventDefault()}
   else if(e.key==='?'){e.preventDefault();setShowKeys(v=>!v)}
  }
  const onMouse=(e:MouseEvent)=>{if(e.button===3){e.preventDefault();goBackRef.current()}}
  window.addEventListener('keydown',onKey);window.addEventListener('mouseup',onMouse)
  return()=>{window.removeEventListener('keydown',onKey);window.removeEventListener('mouseup',onMouse)}
 },[])
 const showKeysRef=useRef(showKeys),switchModeRef=useRef(switchMode),goBackRef=useRef(goBack)
 showKeysRef.current=showKeys;switchModeRef.current=switchMode;goBackRef.current=goBack
 // Reader: preferences, auto-hiding toolbar, progress, exact resume position.
 const[readerPrefs,setReaderPrefs]=useState<ReaderPrefs>(loadReaderPrefs),[readerSettingsOpen,setReaderSettingsOpen]=useState(false),[readerBarHidden,setReaderBarHidden]=useState(false),[readProgress,setReadProgress]=useState(0)
 const updateReaderPrefs=(patch:Partial<ReaderPrefs>)=>setReaderPrefs(prev=>{const next={...prev,...patch};lsSet('readerPrefs',JSON.stringify(next));return next})
 // Chapters made of pictures (manhwa, manga, webtoons) open in the picture reader (features/comic.tsx),
 // its settings kept per title; where to start: the picture and the place in it, saved while reading.
 const[comicPrefs,setComicPrefs]=useState<ComicPrefs>(()=>loadComicPrefs(''))
 const comicStartRef=useRef<{key:string,start:{img:number,y:number}|'end'|null}|null>(null),isComicRef=useRef(false),pagedRef=useRef(false)
 const updateComicPrefs=(p:ComicPrefs)=>{setComicPrefs(p);const r=readerRef.current;if(r)saveComicPrefs(String(r.novel.id),p,r.novel.genres)}
 const[anchorTick,setAnchorTick]=useState(0)
 const pendingScrollRef=useRef(0),pendingAnchorRef=useRef<number|null>(null),ignoreScroll=useRef<{until:number,target:number}|null>(null),moveChapterRef=useRef<(d:number)=>void>(()=>{}),readerRef=useRef<any>(null)
 useEffect(()=>{
  if(page!=='reader')return
  let lastY=window.scrollY,saveTimer:any=null,lastSave=0
  const onScroll=()=>{if(pagedRef.current)return // (page by page keeps its own place: features/paged.tsx)
   const y=window.scrollY,max=document.documentElement.scrollHeight-window.innerHeight;const ratio=max>0?clamp(y/max,0,1):1;setReadProgress(ratio)
   const ig=ignoreScroll.current;if(ig&&Date.now()<ig.until&&Math.abs(y-ig.target)<4){lastY=y;ignoreScroll.current=null}else if(Math.abs(y-lastY)>6){setReaderBarHidden(y>lastY&&y>140);lastY=y}
   // (Saved once the page rests, and every 1.5 s while it keeps moving: a chapter scrolling by itself.)
   const save=()=>{lastSave=Date.now();const r=readerRef.current;if(!r)return;try{const key='reading:'+r.novel.id;const cur=JSON.parse(localStorage.getItem(key)||'{}')||{};if(cur.index===r.index)localStorage.setItem(key,JSON.stringify({...cur,scroll:Math.round(ratio*1000)/1000}))}catch{}}
   clearTimeout(saveTimer);if(Date.now()-lastSave>1500)save();else saveTimer=setTimeout(save,400)}
  const onKey=(e:KeyboardEvent)=>{markActivity();if(((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f')||e.key==='F3'){if(isComicRef.current)return;e.preventDefault();setFindOpen(true);return}
   if(isTyping(e.target)||e.ctrlKey||e.metaKey||e.altKey)return
   if(e.key==='ArrowRight'){e.preventDefault();moveChapterRef.current(1)}
   else if(e.key==='ArrowLeft'){e.preventDefault();moveChapterRef.current(-1)}
   else if(e.key==='+'||e.key==='='){e.preventDefault();setReaderPrefs(p=>{const n={...p,size:clamp(p.size+1,14,32)};lsSet('readerPrefs',JSON.stringify(n));return n})}
   else if(e.key==='-'||e.key==='_'){e.preventDefault();setReaderPrefs(p=>{const n={...p,size:clamp(p.size-1,14,32)};lsSet('readerPrefs',JSON.stringify(n));return n})}
   else if(e.key==='Escape')setReaderSettingsOpen(false)}
  const onAct=()=>markActivity()
  // Reading time: count 20 s slices while the reader is visible, focused and recently used.
  const tick=setInterval(()=>{if(document.visibilityState==='visible'&&document.hasFocus()&&Date.now()-lastActivity<120000)bumpStats({s:20})},20000)
  window.addEventListener('scroll',onScroll,{passive:true});window.addEventListener('keydown',onKey);window.addEventListener('scroll',onAct,{passive:true});window.addEventListener('mousemove',onAct,{passive:true});onScroll()
  return()=>{window.removeEventListener('scroll',onScroll);window.removeEventListener('keydown',onKey);window.removeEventListener('scroll',onAct);window.removeEventListener('mousemove',onAct);clearInterval(tick);clearTimeout(saveTimer)}
 },[page])
 useEffect(()=>{if(page!=='reader'||!reader)return;const key=reader.novel.id+'#'+reader.index;if(lsGet('lastCountedChapter')!==key){lsSet('lastCountedChapter',key);bumpStats({c:1})}const ch=reader.novel.chapters?.[reader.index];logHistory({kind:'books',id:String(reader.novel.id),name:String(reader.novel.name||''),sub:String(ch?.name||ch?.title||t('Chapter {n}',{n:reader.index+1}))})},[page,reader?.novel?.id,reader?.index])
 useEffect(()=>{readerRef.current=reader;if(page!=='reader'||!reader)return;setReaderBarHidden(false);const ratio=pendingScrollRef.current;pendingScrollRef.current=0;const anchorPara=pendingAnchorRef.current;pendingAnchorRef.current=null
  if(isComicRef.current){ignoreScroll.current={until:Date.now()+600,target:0};window.scrollTo({top:0});return}
  requestAnimationFrame(()=>{if(anchorPara!=null){const el=readableBlocks(readerArticleRef.current)[anchorPara];if(el){el.scrollIntoView({block:'center'});el.classList.add('flash');setTimeout(()=>el.classList.remove('flash'),1800)}ignoreScroll.current={until:Date.now()+600,target:Math.round(window.scrollY)};return}const max=document.documentElement.scrollHeight-window.innerHeight;const top=Math.round(ratio>0?ratio*max:0);ignoreScroll.current={until:Date.now()+600,target:top};window.scrollTo({top})})},[page,reader?.novel?.id,reader?.index,anchorTick])
 // Automatic backups: shortly after any library change, and every 15 minutes.
 useEffect(()=>{const tm=setTimeout(()=>{window.novelReader.backupAuto?.(collectBackup()).catch(()=>{})},8000);return()=>clearTimeout(tm)},[library])
 useEffect(()=>{const iv=setInterval(()=>{window.novelReader.backupAuto?.(collectBackup()).catch(()=>{})},15*60*1000);return()=>clearInterval(iv)},[])
 // New chapter checks: re-read each novel's chapter list from its source.
 const[updateState,setUpdateState]=useState<UpdateState>({running:false,done:0,total:0,found:0,failed:0,at:Number(lsGet('lastUpdateCheck'))||0})
 const libraryRef=useRef<any[]>([]),checkingRef=useRef(false)
 libraryRef.current=library
 const checkUpdates=async()=>{
  if(checkingRef.current)return
  const list=libraryRef.current.filter(n=>n&&n.source&&n.path);if(!list.length)return
  checkingRef.current=true
  let done=0,found=0,failed=0;const updates:Record<string,any>={},misses:Record<string,any>={},queue=[...list]
  setUpdateState({running:true,done,total:list.length,found,failed,at:updateState.at})
  const worker=async()=>{while(queue.length){const n=queue.shift()!
   try{const detail:any=await Promise.race([parseBook(n.source,n.path,n),new Promise((_,rej)=>setTimeout(()=>rej(Error('timeout')),30000))])
    const chs=Array.isArray(detail?.chapters)?detail.chapters:[],old=n.chapters?.length||Number(n.chapterCount)||0
    const g=genreList(detail?.genres??detail?.genre);const gp=g.length?{genres:g}:{}
    const ok=n.fails?{fails:0,failSince:0}:{}
    if(chs.length>old){updates[n.id]={chapters:chs,chapterCount:chs.length,newChapters:(Number(n.newChapters)||0)+(chs.length-old),checkedAt:Date.now(),...gp,...ok};found++}
    else updates[n.id]={checkedAt:Date.now(),...gp,...ok}
   }catch{failed++;misses[n.id]={fails:(Number(n.fails)||0)+1,failSince:Number(n.failSince)||Date.now()}}
   done++;setUpdateState(st=>({...st,done,found,failed}))}}
  try{await Promise.all([worker(),worker(),worker()])}finally{
   // A title whose checks keep failing is shown with a way to move it (lib/book-status.ts),
   // unless this device was offline (every title failing, from several sources).
   const offline=(failed>=list.length&&new Set(list.map(n=>n.source?.id)).size>1)||(typeof navigator!=='undefined'&&navigator.onLine===false)
   if(!offline)Object.assign(updates,misses)
   setLibrary(prev=>{const next=prev.map(x=>updates[x.id]?{...x,...updates[x.id]}:x);saveLibrary(next);return next})
   const at=Date.now();lsSet('lastUpdateCheck',String(at));setUpdateState({running:false,done,total:list.length,found,failed,at});checkingRef.current=false
   if(found>0)notifyNewChapters(found,list.filter(n=>updates[n.id]?.newChapters).map(n=>n.name),()=>{setModeState('books');lsSet('mode','books');setPageState('library')})}
 }
 useEffect(()=>{const last=Number(lsGet('lastUpdateCheck'))||0;if(lsGet('autoCheckUpdates')==='0'||Date.now()-last<12*3600*1000||!libraryRef.current.length)return;const tm=setTimeout(()=>{checkUpdates()},4000);return()=>clearTimeout(tm)},[])
 // Welcome guide: first launch only (existing users with a library skip it).
 const[showWelcome,setShowWelcome]=useState(()=>{if(lsGet('onboarded'))return false;try{if(JSON.parse(localStorage.getItem('library')||'[]').length){lsSet('onboarded','1');return false}}catch{}return true})
 const closeWelcome=()=>{lsSet('onboarded','1');setShowWelcome(false)}
 // Read aloud panel in the reader.
 const[notesNovel,setNotesNovel]=useState('')
 const[ttsOpen,setTtsOpen]=useState(false),[trans,setTrans]=useState<{key:string,html:string}|null>(null),[transBusy,setTransBusy]=useState(false),[findOpen,setFindOpen]=useState(false),readerArticleRef=useRef<HTMLElement>(null)
 useEffect(()=>{if(page!=='reader'){setTtsOpen(false);setFindOpen(false)}},[page])
 // Removal tombstones let folder sync know a novel was removed on purpose.
 const markRemoved=(id:string,removed:boolean)=>{let m:Record<string,number>={};try{m=JSON.parse(lsGet('libraryRemoved')||'{}')||{}}catch{}if(removed)m[id]=Date.now();else delete m[id];lsSet('libraryRemoved',JSON.stringify(m))}
 // A match found in the whole novel (features/novel-search.tsx): its chapter opens, then the Find bar on it.
 const openSharedRef=useRef<(n:SharedNovel)=>void>(()=>{}),[sharedOpening,setSharedOpening]=useState('')
 useEffect(()=>onAppLink(url=>{const n=parseNovelLink(url);if(!n)return false;openSharedRef.current(n);return true}),[])
 const pendingFind=useRef<{q:string,n:number}|null>(null),[findInitial,setFindInitial]=useState<{q:string,n:number}|undefined>(),[findKey,setFindKey]=useState(0)
 useEffect(()=>{if(page!=='reader'||!reader||!pendingFind.current)return;const at=pendingFind.current;pendingFind.current=null;setFindInitial(at);setFindKey(k=>k+1);setFindOpen(true)},[page,reader?.novel?.id,reader?.index])
 // Books from the person's own files (features/local-books.tsx): added at the top of the library,
 // or in place when the book was already there (synced from another device without its text).
 const openBook=(n:any)=>{if(modeRef.current!=='books')switchMode('books');setSelectedNovel(n);setChapterFilter('');setPage('novel')}
 const bookImport=useBookImport({library,dropEnabled:true,onOpen:openBook,onReady:(novel:any,existed:boolean)=>{
  if(existed)return
  markRemoved(novel.id,false)
  setLibrary(prev=>{const next=prev.some(x=>x.id===novel.id)?prev.map(x=>x.id===novel.id?novel:x):[novel,...prev];saveLibrary(next);return next})
  setSelectedNovel((cur:any)=>cur&&cur.id===novel.id?novel:cur)}})
 // A book from a file gone from the library (removed here, or on another device through the sync):
 // its text goes too, once the moment to undo it has passed.
 const localIds=useRef<Set<string>>(new Set())
 useEffect(()=>{const now=new Set(library.filter(isLocalBook).map((n:any)=>String(n.id)))
  for(const id of localIds.current)if(!now.has(id))setTimeout(()=>{if(!libraryRef.current.some((x:any)=>String(x.id)===id))window.novelReader.offlineRemove?.(id)?.catch?.(()=>{})},20000)
  localIds.current=now},[library])
 const setShelfOf=(n:any,shelf:Shelf)=>setLibrary(prev=>{const next=prev.map(x=>x.id===n.id?{...x,shelf,shelfAt:Date.now()}:x);saveLibrary(next);return next})
 const updateStatus=useUpdateStatus()
 const phone=useMedia(PHONE_QUERY)
 // A tab chosen in a row that scrolls sideways (shelves, settings, lists…) comes fully into view,
 // not left half under the row's edge.
 useEffect(()=>{const f=(e:MouseEvent)=>{const tab=(e.target as Element|null)?.closest?.('[role=tab]'),row=tab?.parentElement;if(tab&&row&&row.scrollWidth>row.clientWidth+1)tab.scrollIntoView?.({inline:'center',block:'nearest',behavior:'smooth'})};document.addEventListener('click',f);return()=>document.removeEventListener('click',f)},[])
 // "Pass the site check": a chapter refused because its site checks for robots (lib/book-url.ts).
 const[checkOffer,setCheckOffer]=useState<{url:string,retry:()=>void}|null>(null)
 // "Change source": a chapter of a novel of the library that did not load: the novel moves to
 // another source (features/migrate.tsx) and that chapter opens there.
 const[moveOffer,setMoveOffer]=useState<{novel:any,index:number}|null>(null),moveThen=useRef<number|null>(null)
 useEffect(()=>{setError('');setCheckOffer(null);setMoveOffer(null)},[page])
 const sync=useFolderSync({library,onLibrary:(lib:any[])=>setLibrary(withChapters(lib))})
 useEffect(()=>{if(page!=='notes')setNotesNovel('')},[page])
 const openAnnotation=(a:Annotation)=>{const n=library.find(x=>x.id===a.novelId);if(!n)return;let idx=(n.chapters||[]).findIndex((c:any)=>(c.path||c.url)===a.chapterPath);if(idx<0)idx=Math.min(a.chapterIndex,(n.chapters||[]).length-1);if(idx<0)return;pendingAnchorRef.current=a.para;setAnchorTick(x=>x+1);setSelectedNovel(n);openChapter(n,n.chapters[idx],idx)}
 // Import an LNReader (Android) backup: match each novel to its LNReader source.
 const importLNReader=async():Promise<ImportResult|null>=>{
  const r=await window.novelReader.importLNReader();if(!r.ok||!r.novels)return null
  const list=await ensurePlugins(),byId=new Map(list.map(pl=>[pl.id,pl]))
  try{await window.novelReader.backupAuto(collectBackup(),true)}catch{}
  const current=libraryRef.current,items:any[]=[],unknown=new Set<string>();let exists=0
  for(const n of r.novels){const plugin=byId.get(n.pluginId);if(!plugin){unknown.add(n.pluginId);continue}
   const id=plugin.id+':'+n.path;if(current.some(x=>x.id===id)||items.some(x=>x.id===id)){exists++;continue}
   items.push({id,name:n.name,cover:n.cover,author:n.author,path:n.path,source:plugin,chapterCount:n.chapters.length,chapters:n.chapters,addedAt:Date.now()})
   if(n.reading)lsSet('reading:'+id,JSON.stringify(n.reading))}
  if(items.length)setLibrary(prev=>{const next=[...items,...prev];saveLibrary(next);return next})
  return{added:items.length,exists,skipped:r.skipped||0,unknown:[...unknown]}
 }
 const clearNew=(n:any)=>{if(!n?.newChapters)return;setLibrary(prev=>{const next=prev.map(x=>x.id===n.id?{...x,newChapters:0}:x);saveLibrary(next);return next})}
 // ---- A novel moved to another source (features/migrate.tsx) ----
 // It takes the place of the old one in the library, with its reading place (the chapter
 // with the same number), its notes and its downloaded chapters. Undo puts everything back
 // for a few seconds; the old downloads are deleted after that.
 const[moveOf,setMoveOf]=useState<any>(null),[moved,setMoved]=useState<null|{text:string,undo:()=>void,done:()=>void}>(null)
 useEffect(()=>{if(!moved)return;const tm=setTimeout(()=>{moved.done();setMoved(null)},12000);return()=>clearTimeout(tm)},[moved])
 const checkMove=async(h:{plugin:Plugin,novel:any})=>{await install(h.plugin);return parseBook(h.plugin,h.novel.path,h.novel)}
 const moveNovel=async(old:any,h:{plugin:Plugin,novel:any},detail:any)=>{
  const chapters:any[]=Array.isArray(detail?.chapters)?detail.chapters:[];if(!chapters.length)throw Error(t('No chapters on this source.'))
  const id=h.plugin.id+':'+h.novel.path;if(id===old.id)return
  if(libraryRef.current.some(x=>x.id===id))throw Error(t('This title from that source is already in your library.'))
  await install(h.plugin)
  const now=Date.now(),oldChapters:any[]=old.chapters||[],same=sameChapters(oldChapters,chapters)
  const genres=[...new Set([...(Array.isArray(old.genres)?old.genres:[]),...genreList(detail.genres)])]
  const item={...old,id,path:h.novel.path,source:h.plugin,cover:detail.cover||h.novel.cover||old.cover||'',author:old.author||detail.author||'',chapters,chapterCount:chapters.length,newChapters:0,checkedAt:now,fails:0,failSince:0,movedFrom:{id:old.id,source:old.source?.name||'',at:now},...(genres.length?{genres}:{})}
  // Where the reader was: the same chapter number there (else the closest before it, or the same place).
  const reading=readingOf(old.id),oldReading=localStorage.getItem('reading:'+old.id);let land:Landing|null=null
  if(reading){land=landing(oldChapters,reading.index,chapters);const c=chapters[land.index];lsSet('reading:'+id,JSON.stringify({...reading,index:land.index,path:c?.path||c?.url||'',at:now,...(land.how==='number'?{}:{scroll:0})}));try{localStorage.removeItem('reading:'+old.id)}catch{}}
  const notes=readAnnotations().filter(a=>a.novelId===old.id)
  moveAnnotations(old.id,id,item.name,(path,index)=>{const m=same.get(path);if(m)return m;const l=landing(oldChapters,index,chapters),c=chapters[l.index];return c?{index:l.index,path:String(c.path||c.url||'')}:null})
  setLibrary(prev=>{const next=prev.map(x=>x.id===old.id?item:x);saveLibrary(next);return next});markRemoved(old.id,true);markRemoved(id,false)
  setSelectedNovel((cur:any)=>cur?.id===old.id?item:cur)
  // The chapters downloaded from the old source, under their chapter there.
  const api:any=window.novelReader;let copied=0
  try{for(const p of (await api.offlineList?.(old.id))||[]){const m=same.get(p);if(!m?.path)continue;const html=await api.offlineGet?.(old.id,p);if(html&&await api.offlineSave?.(id,m.path,html,item.name))copied++}}catch{}
  setMoveOf(null)
  const at=land?String(chapters[land.index]?.name||chapters[land.index]?.title||t('Chapter {n}',{n:land.index+1})):''
  let undone=false
  setMoved({text:(at?t('“{name}” is now read on {source}. You continue at “{chapter}”.',{name:item.name,source:h.plugin.name,chapter:at}):t('“{name}” is now read on {source}.',{name:item.name,source:h.plugin.name}))+(copied?' '+plural(copied,'{n} downloaded chapter came along.','{n} downloaded chapters came along.'):''),
   undo:()=>{undone=true
    setLibrary(prev=>{const next=prev.map(x=>x.id===id?old:x);saveLibrary(next);return next});markRemoved(id,true);markRemoved(old.id,false)
    if(oldReading)lsSet('reading:'+old.id,oldReading);try{localStorage.removeItem('reading:'+id)}catch{}
    putAnnotations(notes);api.offlineRemove?.(id)?.catch?.(()=>{})
    setSelectedNovel((cur:any)=>cur?.id===id?old:cur)},
   done:()=>{if(!undone)api.offlineRemove?.(old.id)?.catch?.(()=>{})}})
  return item
 }
 // Book sources set aside by the automatic check are left out of search and Discover.
 const[bookScanTick,setBookScanTick]=useState(0)
 useEffect(()=>{const f=()=>setBookScanTick(x=>x+1);window.addEventListener('nr-book-scan',f);loadBookStatus().catch(()=>{})
  // (Copies of the sources' code that earlier versions kept and never read again.)
  try{for(const k of Object.keys(localStorage))if(k.startsWith('plugin:'))localStorage.removeItem(k)}catch{}
  return()=>window.removeEventListener('nr-book-scan',f)},[])
 // The list of checked code (lib/book-pins.ts) once the sources are known: a source whose code is
 // still being checked is left out of search and Discover (Sources shows it, with its date).
 useEffect(()=>{if(plugins.length)bookPins().catch(()=>{})},[plugins.length])
 const activePlugins=useMemo(()=>plugins.filter(p=>!bookSetAside(p.id)&&bookCodeUsable(p.url)),[plugins,bookScanTick,page])
 const comic=useMemo(()=>reader?comicPages(String(reader.content||''),String(reader.novel?.source?.site||'')):null,[reader?.content])
 isComicRef.current=!!comic
 useEffect(()=>{if(reader?.novel?.id)setComicPrefs(loadComicPrefs(String(reader.novel.id),reader.novel.genres))},[reader?.novel?.id])
 // Where the picture reader left off (its own place: the ratio of a long strip means nothing before its pictures load).
 const saveComicPlace=(img:number,y:number,ratio:number)=>{setReadProgress(ratio);const r=readerRef.current;if(!r)return;try{const key='reading:'+r.novel.id;const cur=JSON.parse(localStorage.getItem(key)||'{}')||{};if(cur.index===r.index)localStorage.setItem(key,JSON.stringify({...cur,img,imgY:y,scroll:Math.round(ratio*1000)/1000}))}catch{}}
 const nextComicPages=async()=>{const r=readerRef.current,c=r?.novel?.chapters?.[r.index+1];if(!c)return null;const p=peekAhead(String(r.novel.id),String(c.path||c.url));if(!p)return null;const d=await p;return comicPages(typeof d==='string'?d:String(d?.text||d?.content||d?.html||d?.body||''),String(r.novel?.source?.site||''))}
 const ensureActivePlugins=async()=>{const list=await ensurePlugins();await bookPins().catch(()=>null);return list.filter(p=>!bookSetAside(p.id)&&bookCodeUsable(p.url))}
 const ensurePlugins=async():Promise<Plugin[]>=>{if(plugins.length)return plugins;const r=await fetch(MANIFEST);if(!r.ok)throw Error('HTTP '+r.status);const j=await r.json();const list=(Array.isArray(j)?j:(j.plugins||[])).filter((p:any)=>isTrustedBookPluginUrl(p?.url));setPlugins(list);return list};const load=async()=>{setLoading(true);setError('');try{const r=await fetch(MANIFEST);if(!r.ok)throw Error('HTTP '+r.status);const j=await r.json();setPlugins((Array.isArray(j)?j:(j.plugins||[])).filter((p:any)=>isTrustedBookPluginUrl(p?.url)))}catch(e){setError(String(e))}finally{setLoading(false)}}
 const save=(x:Record<string,Plugin>)=>{setInstalled(x);localStorage.setItem('installedSources',JSON.stringify(x))};const install=async(p:Plugin)=>{if(isManga(p))return;try{const code=await checkedBookCode(p.url);if(!code||code.length<50)throw Error('Invalid plugin bundle');save({...installed,[p.id]:p})}catch(e){setError('Install '+p.name+': '+String(e));throw e}};const uninstall=(p:Plugin)=>{const x={...installed};delete x[p.id];save(x)}
 const shown=plugins.filter(p=>(p.name+' '+p.lang).toLowerCase().includes(filter.toLowerCase()));const discover=async()=>{const q=novelQuery.trim();if(!q)return;setError('');setMatches([]);let pool=plugins;if(!pool.length){try{const r=await fetch(MANIFEST);const j=await r.json();pool=(Array.isArray(j)?j:(j.plugins||[])).filter((p:any)=>isTrustedBookPluginUrl(p?.url));setPlugins(pool)}catch(e){setError(String(e));return}}setScan(pool.map(plugin=>({plugin,status:'queued'})));const found:{plugin:Plugin,novel:any}[]=[];const batch=6;for(let i=0;i<pool.length;i+=batch){const part=pool.slice(i,i+batch);setScan(x=>x.map(r=>part.some(p=>p.id===r.plugin.id)?{...r,status:'checking'}:r));await Promise.all(part.map(async plugin=>{try{const results=await searchBooks(plugin,q);const exact=results.filter((n:any)=>n.name?.toLowerCase().includes(q.toLowerCase()));if(exact.length){exact.forEach((novel:any)=>found.push({plugin,novel}));setMatches([...found]);setScan(x=>x.map(v=>v.plugin.id===plugin.id?{...v,status:'found'}:v))}else setScan(x=>x.map(v=>v.plugin.id===plugin.id?{...v,status:'no-match'}:v))}catch{setScan(x=>x.map(v=>v.plugin.id===plugin.id?{...v,status:'error'}:v))}}))}};// Read without adding: the title page opens as it is; nothing is saved until "Add".
const previewNovel=async(m:{plugin:Plugin,novel:any})=>{const id=m.plugin.id+':'+m.novel.path;const owned=library.find(x=>x.id===id);if(owned){setSelectedNovel(owned);setChapterFilter('');setPage('novel');return}
 await install(m.plugin);const detail=await parseBook(m.plugin,m.novel.path,m.novel)
 // (A title its source has nothing to read of, and says why: that is said, not an empty page shown.)
 if(!detail?.chapters?.length&&detail?.notice)throw Error(String(detail.notice))
 setSelectedNovel({id,genres:genreList(detail.genres),name:detail.name||m.novel.name,cover:detail.cover||m.novel.cover||'',author:detail.author||'',path:m.novel.path,source:m.plugin,chapterCount:detail.chapters?.length||0,chapters:detail.chapters||[],summary:detail.summary||'',preview:true});setChapterFilter('');setPage('novel')}
// A novel a friend shared (lib/app-links.ts): its page opens, ready to read or to add. Its source is
// one of the trusted book sources; it is put in place when this device does not have it yet.
const openShared=async(n:SharedNovel)=>{
 setError('');setSharedOpening(n.name)
 try{if(modeRef.current!=='books')switchMode('books')
  let plugin:any=[...await ensurePlugins(),...mangaSources()].find(p=>p.id===n.source)
  // (A manga site this device has not used yet: from the catalogue, lib/manga-ext.ts.)
  if(!plugin&&/^kei\.\d+$/.test(String(n.source))){const s=(await mangaCatalogue()).find(x=>'kei.'+x.id===n.source);if(s&&ratingAllowed(s.rating))plugin=extPlugin(s,mangaLang())}
  if(!plugin)throw Error(t('NovelReader does not know the source of this novel ({source}).',{source:n.source}))
  await previewNovel({plugin,novel:{path:n.path,name:n.name,cover:n.cover||''}})}
 catch(e:any){setError(t('The shared novel could not be opened:')+' '+String(e?.message||e).replace(/^Error invoking remote method '[^']+': (Error: )?/,''))}
 finally{setSharedOpening('')}}
openSharedRef.current=openShared
const addPreviewNovel=()=>{const n=selectedNovel;if(!n)return;const{preview,...rest}=n as any;const item={...rest,addedAt:Date.now()};const next=[item,...library.filter(x=>x.id!==item.id)];setLibrary(next);saveLibrary(next);setSelectedNovel(item)}
const choose=async(m:{plugin:Plugin,novel:any})=>{await install(m.plugin);const detail=await parseBook(m.plugin,m.novel.path,m.novel);if(!detail?.chapters?.length&&detail?.notice)throw Error(String(detail.notice));const item={id:m.plugin.id+':'+m.novel.path,genres:genreList(detail.genres),name:detail.name||m.novel.name,cover:detail.cover||m.novel.cover||'',author:detail.author||'',path:m.novel.path,source:m.plugin,chapterCount:detail.chapters?.length||0,chapters:detail.chapters||[],summary:String(detail.summary||'').slice(0,4000),addedAt:Date.now()};const next=[item,...library.filter(x=>x.id!==item.id)];setLibrary(next);saveLibrary(next);return item};
;const openChapter=async(n:any,c:any,i:number)=>{{const no=kidsBlock(n,library.find((x:any)=>x.id===n?.id));if(no){setError(no);return}}setReaderLoading(true);setError('');setCheckOffer(null);setMoveOffer(null);try{const cpath=c.path||c.url;const cached=await window.novelReader.offlineGet?.(n.id,cpath).catch(()=>null);if(!cached&&isLocalBook(n))throw Error(t('The text of this book is not on this device. Open the same file here to read it: your place will follow.'));if(!cached&&typeof navigator!=='undefined'&&navigator.onLine===false)throw Error(t('You are offline and this chapter is not downloaded.'));const pre=cached?null:takeAhead(n.id,cpath);const d=cached||(pre?await pre.catch(()=>null):null)||await parseBookChapter(n.source,cpath,n);const content=typeof d==='string'?d:(d?.text||d?.content||d?.html||d?.body||'');if(!String(content).trim())throw Error('The source returned an empty chapter');setReader({novel:n,chapter:c,index:i,content});localStorage.setItem('reading:'+n.id,JSON.stringify({index:i,path:c.path||c.url,at:Date.now()}));setPage('reader');readAhead(n,i,async(p:string)=>(await window.novelReader.offlineGet?.(n.id,p).catch(()=>null))||(isLocalBook(n)?null:parseBookChapter(n.source,p,n)))}catch(e:any){const msg=String(e?.message||e),url=isManga(n.source)?'':bookPageUrl(n.source,c.path||c.url);setError(t('Could not load chapter:')+' '+msg);if(url&&isSiteCheckError(msg)&&typeof window.novelReader.siteCheck==='function')setCheckOffer({url,retry:()=>openChapter(n,c,i)})
  const own=libraryRef.current.find((x:any)=>x.id===n?.id);if(own&&!isLocalBook(n)&&!isManga(n.source)&&!(typeof navigator!=='undefined'&&navigator.onLine===false))setMoveOffer({novel:own,index:i})}finally{setReaderLoading(false)}}
 // The site's page in a check window (PC: a window; phone: over the app); the chapter again once passed.
 ;const passSiteCheck=async()=>{const o=checkOffer;if(!o)return;setCheckOffer(null);setError('');setReaderLoading(true);let ok=false;try{ok=!!await window.novelReader.siteCheck?.(o.url)}catch{}finally{setReaderLoading(false)}if(ok)o.retry();else setError(t('The site check did not pass. Try again in a moment, or read this novel from another source.'))};const moveChapter=async(delta:number)=>{if(!reader||readerLoading)return;const i=reader.index+delta;if(i<0||i>=reader.novel.chapters.length)return;await openChapter(reader.novel,reader.novel.chapters[i],i)};const removeNovel=(n:any)=>{if(!confirm('Remove “'+n.name+'” from your Library?'))return;const next=library.filter(x=>x.id!==n.id);setLibrary(next);saveLibrary(next);localStorage.removeItem('reading:'+n.id)};const resumeNovel=(n:any)=>{setSelectedNovel(n);setChapterFilter('');try{const saved=JSON.parse(localStorage.getItem('reading:'+n.id)||'null');if(saved&&Number.isInteger(saved.index)&&n.chapters?.[saved.index]){pendingScrollRef.current=Number(saved.scroll)||0;comicStartRef.current=Number.isInteger(saved.img)?{key:n.id+':'+saved.index,start:{img:saved.img,y:Number(saved.imgY)||0}}:null;openChapter(n,n.chapters[saved.index],saved.index);return}}catch{}setPage('novel')};
// ---- The servers of an episode shown as they answer (fetchVideosProgressive) ----
// Every episode started is one play (playGen): what a slower, older one finds later is dropped.
// The player starts with the server remembered for this title as soon as it is there, or one
// already at the preferred quality (good), otherwise two seconds after the first answer (better
// ones are often on their way), or when all servers have answered. Servers that come later join
// the list without changing what plays.
const playGen=useRef(0),[serversPending,setServersPending]=useState(0)
// The episode the main button of a title's page plays: its servers are looked for as soon as the
// page has been open a moment (features/media-player.tsx prefetchEpisodeLinks), so it starts at once.
// (A movie: its one "episode". Otherwise the episode of the main button: Continue, Start.)
const playBlocked=(media:any,mode:'series'|'movies'|'anime')=>REMOTE_PLAYER_CONFIG[mode].blocked.some(b=>String(media?.sourceName||'').toLowerCase().includes(b))
const heroEpisode=(media:any,mode:'series'|'movies'|'anime'):{ep:any,label:string}|null=>{
 const eps=orderedEpisodes(media?.episodes||[]);if(!eps.length)return null
 if(mode==='movies')return{ep:eps[0],label:t('This film')}
 const ct=continueTarget(mode==='series'?'series:':'anime:',media,eps);if(ct.kind==='done'||!eps[ct.index])return null
 return{ep:eps[ct.index],label:t('Episode {n}',{n:episodeNo(eps[ct.index],ct.index+1)})}}
useEffect(()=>{
 const media=page==='seriesDetail'?selectedSeries:page==='animeDetail'?selectedAnime:page==='movieDetail'?selectedMovie:null
 const mode=page==='seriesDetail'?'series':page==='movieDetail'?'movies':'anime'
 if(!media?.sourceId||playBlocked(media,mode))return
 const target=heroEpisode(media,mode)?.ep;if(!target)return
 const id=setTimeout(()=>prefetchEpisodeLinks(String(media.sourceId),target,media),800)
 return()=>clearTimeout(id)},[page,selectedSeries,selectedAnime,selectedMovie])
// The weekly test of the sources from this connection (features/home-check.ts): never while a
// video is open (it stops, and tries again later).
const videoOpen=useRef(false);useEffect(()=>{videoOpen.current=!!selectedVideo},[selectedVideo])
useEffect(()=>scheduleHomeCheck(()=>videoOpen.current),[])
// Watched downloads whose days are over go away a little after the start (features/downloads.tsx).
useEffect(()=>{const id=setTimeout(()=>{flushAutoDeletes().catch(()=>{})},8000);return()=>clearTimeout(id)},[])
// The home panel open: the first video to continue has its servers found before the click (as on
// a title's page), so "Continue" starts at once. Not on mobile data: it may not be clicked.
useEffect(()=>{if(!homeOpen||onMobileData())return
 const id=setTimeout(()=>{try{
  const x=continueItems({books:library,anime:animeLibrary,series:seriesLibrary,movies:movieLibrary},3).find(i=>i.kind!=='books'&&i.resume&&i.item?.sourceId)
  if(!x||!x.resume)return
  const media=x.item,eps=orderedEpisodes(media.episodes||[])
  if(sourceBroken(String(media.sourceName||''),String(media.sourceId))||REMOTE_PLAYER_CONFIG[x.kind==='movies'?'movies':x.kind==='series'?'series':'anime'].blocked.some(b=>String(media.sourceName||'').toLowerCase().includes(b)))return
  let i=eps.findIndex((e:any)=>String(e?.url||e?.path||'')===x.resume.url)
  if(i>=0&&x.resume.next)i++
  const ep=i>=0?eps[i]:x.kind==='movies'?eps[0]:null
  if(ep)prefetchEpisodeLinks(String(media.sourceId),ep,media)}catch{}},1200)
 return()=>clearTimeout(id)},[homeOpen])
// (Two sources looking at once, playAnimeEpisode: [slot] keeps the first one that shows something;
// the other one's servers are not used.)
// Languages wanted (lib/audio-lang.ts): when no server is known to be in one of them yet, the ones whose
// audio is not known are read first (lib/audio-probe.ts, 3 s at most), so that the first server played
// is in one of them when one is.
const audioWait=(title:string,kind:string)=>(l:any[])=>{
 if(!audioWanted().length)return null
 const g=(v:any)=>guessAudio(v,{title,kind})
 if(l.some((v:any)=>audioFit(g(v))===0))return null
 const unknown=l.filter((v:any)=>audioFit(g(v))===1&&probedAudio(String(v?.streamUrl||''))===undefined).slice(0,onMobileData()?3:6)
 if(!unknown.length)return null
 return Promise.race([Promise.allSettled(unknown.map((v:any)=>probeAudio(String(v.streamUrl)))),new Promise(r=>setTimeout(r,3000))])}
// [wait]: before the first server plays, what to wait for (the audio of the servers, audioWait),
// once; null when nothing.
const progressiveShow=(gen:number,media:any,rank:(l:any[])=>any[],onStart?:()=>void,good?:(l:any[])=>boolean,slot?:{owner:any},wait?:(l:any[])=>Promise<any>|null)=>{
 let started=false,timer:any=0,latest:any[]=[],waiting:Promise<any>|null=null,waited=!wait
 const live=()=>gen===playGen.current&&(!slot?.owner||slot.owner===api)
 const commit=()=>{clearTimeout(timer);timer=0;if(!live()||!latest.length)return
  if(!started&&!waited){if(!waiting){const w=wait!(latest);if(!w)waited=true;else waiting=w.catch(()=>{}).finally(()=>{waited=true;waiting=null;commit()})}if(waiting)return}
  if(!started){started=true;if(slot)slot.owner=api;const ord=rank(latest);setAnimeVideos(ord);setSelectedVideo(ord[0]);setAnimeVideoLoading(false);onStart?.();return}
  const add=latest;setAnimeVideos(prev=>{const have=new Set(prev.map((v:any)=>String(v?.streamUrl)));const extra=add.filter((v:any)=>!have.has(String(v?.streamUrl)));return extra.length?[...prev,...rank(extra)]:prev})}
 const api={
  partial:(list:any[],left:number)=>{if(!live())return;setServersPending(left);latest=list;if(!list.length)return;if(started||!left||hasRemembered(list,media)||good?.(list)){commit();return}if(!timer)timer=setTimeout(commit,2000)},
  done:(list:any[])=>{if(!live())return;setServersPending(0);latest=list;commit()}}
 return api}
// The notice "playing from another source": one tap plays the episode from the title's own source
// again, picked by hand from then on (lib/source-choice.ts; Source on the page says the same).
const backToOwn=(media:any,ep:any,ownName:string)=>ownName&&media?.sourceId?{label:t('Play from {source}',{source:ownName}),run:()=>{setPickedSource(media,String(media.sourceId));playAnimeEpisode(ep,media)}}:undefined
const playAnimeEpisode=async(ep:any,mediaOverride?:any)=>{const media=mediaOverride||selectedAnime;if(!media)return;{const no=kidsBlock(media,[...animeLibrary,...seriesLibrary,...movieLibrary].find((x:any)=>String(x.id||x.url||x.name)===String(media.id||media.url||media.name)));if(no){setAnimeNotice({ok:false,scope:'detail',text:no});return}}const gen=++playGen.current;setServersPending(0);startBegin(String(media.name||media.title||'')+(ep&&remoteMode(mode)!=='movies'?' · '+String(ep.name||ep.title||''):''));try{if(ep){const mid=String(media.id||media.url||media.name),eu=String(ep.url||ep.path||ep.name||'');lsSet('lastEp:'+mid,eu);logHistory({kind:mode==='series'?'series':mode==='movies'?'movies':'anime',id:mid,name:String(media.name||media.title||''),sub:mode==='movies'?'':String(ep.name||ep.title||'')});lsSet('lastEpInfo:'+mid,JSON.stringify({url:eu,name:String(ep.name||ep.title||''),n:episodeNo(ep,0),at:Date.now(),...episodePlace(media,ep)}))}}catch{}flushAutoDeletes().catch(()=>{});if(ep){const off=await offlineVideoFor(media,ep).catch(()=>null);if(off){startCancel();setSelectedEpisode(ep);setAnimeNotice(null);setAnimeVideoLoading(false);setAnimeVideos([off]);setSelectedVideo(off);return}}const playbackMode=remoteMode(mode);const playbackConfig=REMOTE_PLAYER_CONFIG[playbackMode];if(playbackMode==='anime'){setAnimeVideoLoading(true);setAnimeNotice(null);setSelectedEpisode(ep);setAnimeVideos([]);setSelectedVideo(null);loadSiteLangs().catch(()=>{});try{const sourceId=String(media.sourceId||'');const episodeUrl=ep&&(ep.url||ep.path);if(!sourceId||!episodeUrl)throw Error('Anime episode is missing its source ID or URL');const srcName=media.sourceName||media.source||'Current source',ready=linksReady(sourceId,String(episodeUrl)),audioTitle=titleKeyOf(media),rank=(l:any[])=>preferRemembered(byAudio(l,(v:any)=>guessAudio(v,{title:audioTitle,kind:'anime'})),media),shown=progressiveShow(gen,media,rank,()=>startChosen(srcName,ready),(l:any[])=>{const first=rank(l)[0];return qualityScore(String(first?.videoTitle||first?.title||first?.quality||''))>=40&&!first?.unsupportedScheme},undefined,audioWait(audioTitle,'anime'));startTrying(srcName);startServers(srcName);const data=await fetchVideosProgressive(sourceId,episodeUrl,{name:String(ep?.name||''),onPartial:(vs,left)=>shown.partial(normalizeRemoteVideos(vs,sourceId,srcName),left)});if(gen!==playGen.current)return;const videos=Array.isArray(data)?data:(data.videos||data.items||data.list||[]);console.log('[novelreader] anime-video-metadata',videos);const normalized=normalizeRemoteVideos(videos,sourceId,srcName);if(!normalized.length)throw Error(t('This anime source returned no playable stream for this episode.'));shown.done(normalized);prefetchNextEpisode(media,ep,sourceId);return}catch(e:any){if(gen===playGen.current)setAnimeNotice({ok:false,scope:'detail',text:t('Could not load video:')+' '+(e.message||String(e))});return}finally{if(gen===playGen.current){setAnimeVideoLoading(false);setServersPending(0)}}}setAnimeVideoLoading(true);setAnimeNotice(null);setSelectedEpisode(ep);setAnimeVideos([]);setSelectedVideo(null);try{
 const episodeNumber=String(episodeNo(ep,0)||'');const wantSeason=seasonNo(ep);
 const blockedPlayback=playbackConfig.blocked;const candidates=[{sourceId:String(media.sourceId||''),sourceName:media.sourceName||media.source||'Current source',url:media.url||media.path,episode:ep},...byHealth((media.alternates||[]) as any[],(x:any)=>String(x.sourceName||''),(x:any)=>String(x.sourceId||'')).map((x:any)=>({...x,episode:null}))].filter((x:any)=>!blockedPlayback.some(b=>String(x.sourceName||'').toLowerCase().includes(b)));
 // The order of the sources (lib/source-choice.ts): the one picked by hand in Source first;
 // otherwise the one that played last, or, the first time, the fastest here among the sources whose
 // site is in the same language (lib/source-speed.ts); the title's source later when it does not
 // work now (lib/source-health.ts); the ones known to give an audio language the person does not
 // want (lib/audio-lang.ts) last.
 await loadSiteLangs().catch(()=>{})
 const titleKey=titleKeyOf(media),picked=pickedSource(media)
 const order=orderSources(candidates,{picked,last:lsGet(sourceKey(media)),broken:(c:any)=>!!sourceBroken(String(c.sourceName||''),String(c.sourceId)),health:healthScore,speed:(c:any)=>speedOf(String(c.sourceName||'')),lang:(c:any)=>siteLangOf(String(c.sourceId)),unwanted:(c:any)=>unwantedSource(String(c.sourceId),titleKey)})
 if(order.fast)console.log('[novelreader] fastest-first',{source:order.fast,before:candidates[0]?.sourceName})
 candidates.splice(0,candidates.length,...order.list)
 const ownSkipped=order.ownSkipped,fastPick=order.fast
 // What is said when another source than the title's plays, and (unless the title's source failed or
 // is known to be in a language not wanted) a tap to play from the title's source again.
 const ownId=String(media.sourceId||''),ownName=String(media.sourceName||media.source||''),ownHeard=unwantedSource(ownId,titleKey)?notedAudio(ownId,titleKey)?.lang||'':''
 const otherSourceNote=(candidate:any,main:string)=>{const name=String(candidate.sourceName||'')
  const text=unwantedSource(String(candidate.sourceId),titleKey)?t('Not found in {langs} on the other sources: playing from {source}.',{langs:audioWanted().map(l=>audioLangName(l)).join(', '),source:name})
   :fastPick&&fastPick===name?t('Playing from {source}: the fastest source here for this title.',{source:name})
   :ownSkipped?t('{source} is not working now: playing from {other}.',{source:ownSkipped,other:name})
   :ownHeard?t('{source} is in {lang} here: playing from {other}.',{source:ownName,lang:audioLangName(ownHeard),other:name})
   :looking.has(main)&&main!==name?t('{source} was slow to answer: playing from {other}.',{source:main,other:name})
   :t('Primary source failed. Playing from {source}.',{source:name})
  return{ok:true,scope:'detail',text,action:ownHeard||ownSkipped||failures.some(f=>f.startsWith((ownName||'Current source')+': '))?undefined:backToOwn(media,ep,ownName)}}
const isMoviePlayback=playbackMode==='movies';
 let lastError:any=null;const failures:string[]=[];const failedHere:string[]=[];const fail=(name:string,why:any)=>{const msg=String(why?.message||why||'unknown error');failures.push(name+': '+friendlyFailure(msg));console.warn('[novelreader] playback-source-failed',{source:name,error:msg});startFailed(name,friendlyFailure(msg));lastError=why
  // (A title or an episode a source does not have says nothing about the source itself.)
  if(!/^(no episode found in this source|matched ")/i.test(msg))failedHere.push(name)}
 // What this device saw (lib/source-health.ts): the sources that failed count only when another one
 // worked in the same try; when they all fail, the connection or the engine may be the cause.
 const worked=(name:string)=>{for(const n of new Set(failedHere))if(n!==name)noteSourceRun(n,false);failedHere.length=0;noteSourceRun(name,true)}
 // One source: true when it gave something to play (or this play was replaced by another).
 const slot={owner:null as any},looking=new Set<string>()
 const trySource=async(candidate:any):Promise<boolean>=>{
  try{
   if(!candidate.sourceId)return false;
   startTrying(String(candidate.sourceName||''));looking.add(String(candidate.sourceName||''))
   if(!slot.owner&&looking.size<2)setAnimeNotice({ok:true,scope:'detail',text:t('Looking for a stream on {source}…',{source:candidate.sourceName})});
   let targetEp=candidate.episode;
   if(!targetEp&&candidate.url){
    const epData=await engineFetch('/api/v1/anime/'+encodeURIComponent(candidate.sourceId)+'/episodes?url='+encodeURIComponent(candidate.url));
    const eps=Array.isArray(epData)?epData:(epData.episodes||epData.items||epData.list||[]);
    targetEp=isMoviePlayback?(eps[0]||null):eps.find((x:any)=>String(x.number||String(x.name||x.title||'').match(/\d+(?:\.\d+)?/)?.[0]||'')===episodeNumber);
   }
   const episodeUrl=targetEp&&(targetEp.url||targetEp.path);
   if(!episodeUrl){fail(candidate.sourceName,'no episode found in this source');return false}
   const videoScore=(v:any)=>{const t=String(v.videoTitle||v.quality||v.resolution||v.url||v.videoUrl||'').toLowerCase();let n=qualityScore(t);if(/x264|h\.264|avc|mp4/.test(t))n+=35;if(/x265|h\.265|hevc|10bit|10-bit/.test(t))n-=60;return n};
   const isMain=candidate.sourceId===String(media.sourceId||'');
   // (Found before the click: the page of the title or the mouse on the episode, prefetchEpisodeLinks.)
   const ready=linksReady(candidate.sourceId,String(episodeUrl))
   // A server at the preferred quality, in a format every device decodes: no need to wait for others.
   const good=(l:any[])=>l.some((v:any)=>videoScore(v)>=40&&!v?.unsupportedScheme)
   const shown=progressiveShow(gen,media,(l:any[])=>preferRemembered(byAudio([...l].sort((a:any,b:any)=>videoScore(b)-videoScore(a)),(v:any)=>guessAudio(v,{title:titleKey,kind:isMoviePlayback?'movie':'series'})),media),()=>{startChosen(String(candidate.sourceName||''),ready);lsSet(sourceKey(media),isMain?'':candidate.sourceId);worked(String(candidate.sourceName||''));const main=String(candidates[0]?.sourceName||'');if(!isMain)setAnimeNotice(otherSourceNote(candidate,main));else setAnimeNotice(null)},good,slot,audioWait(titleKey,isMoviePlayback?'movie':'series'));
   startServers(String(candidate.sourceName||''));const data=await fetchVideosProgressive(candidate.sourceId,episodeUrl,{name:String(targetEp?.name||''),onPartial:(vs,left)=>shown.partial(normalizeRemoteVideos(vs,candidate.sourceId,candidate.sourceName),left)});
   if(gen!==playGen.current)return true;
   const videos=Array.isArray(data)?data:(data.videos||data.items||data.list||[]);console.log('[novelreader] video-metadata',videos.map((v:any)=>({title:v.videoTitle||v.title||'',quality:v.quality||v.resolution||'',audio:v.audio||v.audioTrack||v.audioTracks||v.language||v.lang||null,subtitles:v.subtitles||v.subtitleTracks||v.tracks||v.captions||null,keys:Object.keys(v||{})})));if(import.meta.env.DEV)console.log('[novelreader] external-tracks',videos.map((v:any)=>({title:v.videoTitle||v.title||'',audioTracks:(Array.isArray(v.audioTracks)?v.audioTracks:[]).map((x:any,i:number)=>({i,...x})),subtitleTracks:(Array.isArray(v.subtitleTracks)?v.subtitleTracks:[]).map((x:any,i:number)=>({i,...x}))})));if(import.meta.env.DEV&&localStorage.getItem('debugStreamProbe')==='1'){for(const v of videos.slice(0,6)){const probeUrl=String(v.videoUrl||v.url||v.link||'');if(/^https?:\/\//i.test(probeUrl)){fetch(probeUrl,{method:'GET',headers:v.headers||{},redirect:'follow'}).then(async r=>{let magic='';try{const b=new Uint8Array(await r.clone().arrayBuffer());magic=Array.from(b.slice(0,24)).map(x=>x.toString(16).padStart(2,'0')).join(' ')}catch{}const safe=(u:string)=>{try{const x=new URL(u);return x.origin+x.pathname}catch{return '[invalid url]'}};console.log('[novelreader] stream-probe',{title:v.videoTitle||v.title||'',status:r.status,type:r.headers.get('content-type'),length:r.headers.get('content-length'),acceptRanges:r.headers.get('accept-ranges'),finalUrl:safe(r.url),magic})}).catch(e=>console.warn('[novelreader] stream-probe failed',v.videoTitle||v.title||'',e?.message||String(e)))}}}
   const normalized=[] as any[];const preferred=videos.find((v:any)=>v.preferred)||videos[0];for(const v of videos){{const yv=youtubeVideo(v,candidate.sourceName);if(yv){normalized.push(yv);continue}}const raw=v.videoUrl||v.url||v.link||'';const headers=v.headers||{};const lower=String(raw).toLowerCase();let stream='';let torrentSessionId='';if(/^https?:\/\//i.test(String(raw))){const headerText=Object.entries(headers).map(([k,val])=>k+': '+String(val)).join('\n');const qs='sourceId='+encodeURIComponent(candidate.sourceId)+'&url='+encodeURIComponent(raw)+'&headers='+encodeURIComponent(headerText);const looksHls=isHlsLink(String(raw));const route=looksHls?'hls':lower.includes('.mpd')?'dash':'proxy';stream=engineBase()+'/api/v1/'+route+'?'+qs}if(stream){const externalAudioTracks=(Array.isArray(v.audioTracks)?v.audioTracks:[]).map((t:any)=>{const au=String(t?.url||t?.audioUrl||t?.src||'');if(!/^https?:\/\//i.test(au))return t;const ah=Object.entries(t?.headers||headers||{}).map(([k,val])=>k+': '+String(val)).join('\n');const aq='sourceId='+encodeURIComponent(candidate.sourceId)+'&url='+encodeURIComponent(au)+'&headers='+encodeURIComponent(ah);return {...t,streamUrl:engineBase()+'/api/v1/hls?'+aq}});normalized.push({...v,audioTracks:externalAudioTracks,streamUrl:stream,torrentSessionId,sourceName:candidate.sourceName,sourceId:candidate.sourceId,unsupportedScheme:''})}}
     if(!normalized.length&&!(slot.owner&&slot.owner!==shown)){const magnets=rankMagnets(videos);for(let mi=0;mi<Math.min(3,magnets.length);mi++){const mv=magnets[mi];setAnimeNotice({ok:true,scope:'player',text:t('Connecting to the torrent ({n}/{total})… This can take up to 30 seconds.',{n:mi+1,total:Math.min(3,magnets.length)})});try{const info=await window.novelReader.torrentStartMagnet(String(mv.videoUrl||mv.url));normalized.push({...mv,audioTracks:[],streamUrl:info.streamUrl,torrentSessionId:info.sessionId,sourceName:candidate.sourceName,sourceId:candidate.sourceId,unsupportedScheme:''});setAnimeNotice(null);break}catch(e){lastError=e}}}
   normalized.forEach((v:any)=>{v.subtitleTracks=proxySubtitleTracks(v.subtitleTracks,candidate.sourceId,v.headers)});
   normalized.sort((a:any,b:any)=>videoScore(b)-videoScore(a));
   if(normalized.length){shown.done(normalized);if(isMain&&!isMoviePlayback&&slot.owner===shown)prefetchNextEpisode(media,ep,candidate.sourceId);return true}
   fail(candidate.sourceName,videos.length?videos.length+' stream(s) returned but none playable (unsupported link type)':'the source returned 0 streams');return false
  }catch(e){fail(candidate.sourceName,e);return false}
  finally{looking.delete(String(candidate.sourceName||''))}}
 // The sources in order. One that has given nothing to play after a few seconds keeps looking
 // while the next one starts too (two at a time at most): a slow or dead site no longer holds the
 // video for up to a minute and a half. The first one with something to play plays; the other
 // one's answer is not used.
 // (8 s for a source that worked lately, 6 s for one not known yet, 4 s for one that failed.)
 // (25 s for a source picked by hand: another one is only asked when it is really stuck.)
 const headStart=(c:any)=>{if(picked&&String(c.sourceId)===picked)return 25000;const h=healthScore(c);return h<=1?8000:h===2?6000:4000}
 const played=await new Promise<boolean>(resolve=>{
  let next=0,active=0,over=false,timer:any=0
  const end=(v:boolean)=>{if(over)return;over=true;clearTimeout(timer);resolve(v)}
  const launch=()=>{
   if(over)return
   if(gen!==playGen.current){end(true);return}
   while(next<candidates.length&&!candidates[next].sourceId)next++
   if(next>=candidates.length){if(!active)end(!!slot.owner);return}
   const c=candidates[next++];active++
   clearTimeout(timer)
   timer=setTimeout(()=>{if(over||slot.owner||active>1||gen!==playGen.current)return;let k=next;while(k<candidates.length&&!candidates[k].sourceId)k++;if(k>=candidates.length)return
    console.log('[novelreader] head-start',{slow:c.sourceName,next:candidates[k].sourceName})
    setAnimeNotice({ok:true,scope:'detail',text:t('{source} is slow to answer. Also looking on {other}…',{source:c.sourceName,other:candidates[k].sourceName})});launch()},headStart(c))
   trySource(c).then(ok=>{active--;if(over)return;if(ok||slot.owner||gen!==playGen.current){if(slot.owner||gen!==playGen.current||!active)end(true);return}launch()})}
  launch()})
 if(played||gen!==playGen.current)return
 // Saved alternates can become stale as extensions/sites change. Refresh the
 // global search once and try matching sources that were not in the saved set.
 try{
  const rawMediaTitle=String(media.name||media.title||'');const cleanMediaTitle=(rawMediaTitle.replace(/\s*\(\d{4}\)/g,' ').replace(/\{[^}]*\}|\[[^\]]*\]/g,' ').replace(/\b(?:dual audio|multi audio|bluray|web-?dl|webrip|hdrip|brrip|dvdrip|x26[45]|hevc|10bit|480p|720p|1080p|2160p)\b/gi,' ').replace(/\b\d+(?:\.\d+)?\s*(?:mb|gb)\b/gi,' ').split('||')[0].replace(/\s+/g,' ').trim()||rawMediaTitle);const query=encodeURIComponent(cleanMediaTitle);console.log('[novelreader] fallback-search',{rawTitle:rawMediaTitle,query:cleanMediaTitle});
  const sourcesData=await engineFetch('/api/v1/sources');
  const rawSources=Array.isArray(sourcesData)?sourcesData:(sourcesData.sources||sourcesData.items||sourcesData.anime||[]);
  const blockedFallback=playbackConfig.blocked;
  // Try sources in the viewer's languages first (English, multi-language, UI/OS
  // language, and languages named in the title such as "Hindi-English") so a
  // Spanish-only site is used only when nothing else has the title.
  const LANG_WORDS:Record<string,string>={english:'en',hindi:'hi',french:'fr',francais:'fr',spanish:'es',espanol:'es',japanese:'ja',korean:'ko',german:'de',italian:'it',portuguese:'pt'};
  const titleLangs=Object.entries(LANG_WORDS).filter(([w])=>new RegExp('\\b'+w+'\\b','i').test(rawMediaTitle)).map(([,c])=>c);
  const preferredLangs=new Set(['en','all','multi','',...titleLangs,...((navigator.languages||[navigator.language]) as string[]).map(l=>String(l||'').slice(0,2).toLowerCase())]);
  const langRank=(x:any)=>preferredLangs.has(String(x?.lang||'').toLowerCase().slice(0,2))||String(x?.lang||'').toLowerCase()==='all'?0:1;
  const sources=(Array.isArray(rawSources)?rawSources:[]).filter((x:any)=>!blockedFallback.some(b=>String(x.name||'').toLowerCase().includes(b))&&sourceFits(String(x.name||''),playbackMode)).map((x:any,i:number)=>({x,i,h:healthScore({sourceName:x.name,sourceId:x.id})})).sort((a:any,b:any)=>langRank(a.x)-langRank(b.x)||a.h-b.h||a.i-b.i).map((r:any)=>r.x);
  const seen=new Set(candidates.map((x:any)=>String(x.sourceId||'')));
  // Search every fallback source in parallel (8 at a time) instead of one by one,
  // so dead sites that time out no longer add 8 s each.
  const searchJobs=new Map<string,Promise<any>>();let searchDone=0;const showSearchProgress=()=>setAnimeNotice({ok:true,scope:'detail',text:t('Searching your other sources… {done}/{total}',{done:searchDone,total:searchJobs.size})});{const limit=8;let active=0;const waiting:(()=>void)[]=[];const run=(sid:string)=>new Promise<any>((res,rej)=>{const go=()=>{active++;engineFetch('/api/v1/anime/'+encodeURIComponent(sid)+'/search?query='+query+'&page=1').then(res,rej).finally(()=>{active--;waiting.shift()?.()})};if(active<limit)go();else waiting.push(go)});for(const src of sources){const sid=String(src.id||src.sourceId||'');if(!sid||seen.has(sid)||searchJobs.has(sid))continue;if(Date.now()-(brokenSources.get(sid)||0)<15*60e3||isSourceDead(sid)){console.log('[novelreader] fallback-skip-broken',src.name||sid);continue}const job=run(sid);job.catch(()=>{}).finally(()=>{searchDone++;showSearchProgress()});searchJobs.set(sid,job)}showSearchProgress()}
  for(const src of sources){
   const sid=String(src.id||src.sourceId||'');if(!sid||seen.has(sid))continue;
   seen.add(sid);
   if(!searchJobs.has(sid))continue;
   try{
    const foundData=await searchJobs.get(sid);
    const found=Array.isArray(foundData)?foundData:(foundData.animes||foundData.items||foundData.results||[]);console.log('[novelreader] fallback-source-search',{source:src.name||sid,count:found.length,query:cleanMediaTitle});
    // Same title only (src/lib/title-match.ts): another year, season or sequel is never taken.
    const want=titleInfo(rawMediaTitle,titleRef(media).year);
    const ranked=found.map((x:any)=>{const got=titleInfo(String(x.title||x.name||''),yearOf(x.year,x.releaseDate));const score=matchScore(want,got);return{x,score,sure:score>=100||!!(want.year&&got.year)}}).filter((r:any)=>r.score>0&&r.sure).sort((a:any,b:any)=>b.score-a.score);
    let hits=ranked.slice(0,3).map((r:any)=>r.x);let hit=hits[0];if(!hit)continue;console.log('[novelreader] fallback-source-hit',{source:src.name||sid,title:hit.title||hit.name||'',url:hit.url||hit.path||''});
    // Several titles can have the same name (a film and a series…): the first that has this episode.
    // The episode is found by season and number (sources often send -1 as the number).
    startTrying(String(src.name||sid));let targetEp:any=null,eps:any[]=[];for(const h of hits){const animeUrl=h.url||h.path;if(!animeUrl)continue;try{eps=orderedEpisodes(await fetchEpisodes(sid,animeUrl,{title:h.title||h.name}))}catch{eps=[]}
     const n=Number(episodeNumber);targetEp=isMoviePlayback?(eps[0]||null):(eps.find((x:any,i:number)=>seasonNo(x)===wantSeason&&episodeNo(x,i+1)===n)||(new Set(eps.map(seasonNo)).size===1&&wantSeason===1?eps.find((x:any,i:number)=>episodeNo(x,i+1)===n):null)||null);if(targetEp){hit=h;break}}
    const episodeUrl=targetEp&&(targetEp.url||targetEp.path);if(!episodeUrl){fail(src.name||sid,eps.length?'matched "'+(hit.title||hit.name||'')+'" but not season '+wantSeason+' episode '+episodeNumber+' ('+eps.length+' episodes)':'matched "'+(hit.title||hit.name||'')+'" but it has no episode');continue}
    startServers(String(src.name||sid));const data=await fetchVideosCached(sid,episodeUrl);
    const videos=Array.isArray(data)?data:(data.videos||data.items||data.list||[]);console.log('[novelreader] video-metadata',videos.map((v:any)=>({title:v.videoTitle||v.title||'',quality:v.quality||v.resolution||'',audio:v.audio||v.audioTrack||v.audioTracks||v.language||v.lang||null,subtitles:v.subtitles||v.subtitleTracks||v.tracks||v.captions||null,keys:Object.keys(v||{})})));if(import.meta.env.DEV&&localStorage.getItem('debugStreamProbe')==='1')for(const v of videos.slice(0,6)){const probeUrl=String(v.videoUrl||v.url||v.link||'');if(/^https?:\/\//i.test(probeUrl)){fetch(probeUrl,{method:'GET',headers:v.headers||{},redirect:'follow'}).then(async r=>{let magic='';try{const b=new Uint8Array(await r.clone().arrayBuffer());magic=Array.from(b.slice(0,24)).map(x=>x.toString(16).padStart(2,'0')).join(' ')}catch{}const safe=(u:string)=>{try{const x=new URL(u);return x.origin+x.pathname}catch{return '[invalid url]'}};console.log('[novelreader] stream-probe',{title:v.videoTitle||v.title||'',status:r.status,type:r.headers.get('content-type'),length:r.headers.get('content-length'),acceptRanges:r.headers.get('accept-ranges'),finalUrl:safe(r.url),magic})}).catch(e=>console.warn('[novelreader] stream-probe failed',v.videoTitle||v.title||'',e?.message||String(e)))}}
    const normalized=[] as any[];const preferred=videos.find((v:any)=>v.preferred)||videos[0];for(const v of videos){{const yv=youtubeVideo(v,src.name||sid);if(yv){normalized.push(yv);continue}}const raw=v.videoUrl||v.url||v.link||'';const headers=v.headers||{};const lower=String(raw).toLowerCase();let stream='';let torrentSessionId='';if(/^https?:\/\//i.test(String(raw))){const headerText=Object.entries(headers).map(([k,val])=>k+': '+String(val)).join('\n');const qs='sourceId='+encodeURIComponent(sid)+'&url='+encodeURIComponent(raw)+'&headers='+encodeURIComponent(headerText);const looksHls=isHlsLink(String(raw));const route=looksHls?'hls':lower.includes('.mpd')?'dash':'proxy';stream=engineBase()+'/api/v1/'+route+'?'+qs}if(stream){const externalAudioTracks=(Array.isArray(v.audioTracks)?v.audioTracks:[]).map((t:any)=>{const au=String(t?.url||t?.audioUrl||t?.src||'');if(!/^https?:\/\//i.test(au))return t;const ah=Object.entries(t?.headers||headers||{}).map(([k,val])=>k+': '+String(val)).join('\n');const aq='sourceId='+encodeURIComponent(sid)+'&url='+encodeURIComponent(au)+'&headers='+encodeURIComponent(ah);return {...t,streamUrl:engineBase()+'/api/v1/hls?'+aq}});normalized.push({...v,audioTracks:externalAudioTracks,streamUrl:stream,torrentSessionId,sourceName:src.name||'alternate source',sourceId:sid})}}
     // Torrents (Torrentio…): the best few are tried in turn (seeders, a size and a
     // format this PC can show), each with the right file of a season pack.
     if(!normalized.length){const magnets=rankMagnets(videos);for(let mi=0;mi<Math.min(3,magnets.length);mi++){const mv=magnets[mi];setAnimeNotice({ok:true,scope:'player',text:t('Connecting to the torrent ({n}/{total})… This can take up to 30 seconds.',{n:mi+1,total:Math.min(3,magnets.length)})});try{const info=await window.novelReader.torrentStartMagnet(String(mv.videoUrl||mv.url));normalized.push({...mv,audioTracks:[],streamUrl:info.streamUrl,torrentSessionId:info.sessionId,sourceName:src.name||'alternate source',sourceId:sid});setAnimeNotice(null);break}catch(e){lastError=e}}}
    normalized.forEach((v:any)=>{v.subtitleTracks=proxySubtitleTracks(v.subtitleTracks,sid,v.headers)});
    if(normalized.length){const score=(v:any)=>{const t=String(v.videoTitle||v.quality||v.resolution||v.url||v.videoUrl||'').toLowerCase();return qualityScore(t)+(/x264|h\.264|avc|mp4/.test(t)?35:0)-(/x265|h\.265|hevc|10bit|10-bit/.test(t)?60:0)};normalized.sort((a:any,b:any)=>score(b)-score(a));if(gen!==playGen.current)return;startChosen(String(src.name||sid),false);worked(String(src.name||''));setAnimeVideos(normalized);setSelectedVideo(normalized[0]);setAnimeNotice({ok:true,scope:'detail',text:t('Saved sources failed. Playing from {source}.',{source:src.name||'?'})+(src.lang&&langRank(src)?' '+t('Note: {lang} source, the audio may be in another language.',{lang:String(src.lang).toUpperCase()}):'')});return}
    fail(src.name||sid,videos.length?videos.length+' stream(s) returned but none playable (unsupported link type)':'the source returned 0 streams');
   }catch(e){fail(src.name||sid,e);if(BROKEN_SOURCE_RE.test(String((e as any)?.message||e)))brokenSources.set(sid,Date.now())}
  }
 }catch(e){lastError=e}
 throw Error((isMoviePlayback?t('No source could play this movie.'):t('No source could play episode {n}.',{n:episodeNumber}))+(failures.length?'\n\n'+t('Why each source failed:')+'\n- '+failures.join('\n- '):''))
}catch(e:any){if(gen===playGen.current)setAnimeNotice({ok:false,scope:'detail',text:t('Could not load video:')+' '+(e.message||String(e))})}finally{if(gen===playGen.current){setAnimeVideoLoading(false);setServersPending(0)}}};
const[pendingResume,setPendingResume]=useState<{id:string,url:string,next?:boolean}|null>(null)
// Watch party: the title page whose film goes on in a small window while the person looks at
// another page (its title's id in miniTitle).
const[miniOf,setMiniOf]=useState('');const miniTitle=useRef('')
// Folder sync merged video data from another PC: reload the libraries from storage.
useEffect(()=>{const load=(k:string)=>{try{return JSON.parse(localStorage.getItem(k)||'[]')}catch{return[]}};const f=()=>{setAnimeLibrary(load('animeLibrary'));setSeriesLibrary(load('seriesLibrary'));setMovieLibrary(load('movieLibrary'))};window.addEventListener('nr-media-synced',f);return()=>window.removeEventListener('nr-media-synced',f)},[])
// Any change to the video libraries schedules a sync (debounced in useFolderSync).
// Background check for new episodes (anime + series): 20 s after start, then every 6 h.
// Android: the titles to check for new episodes while the app is closed (and Android's
// permission, asked once the library has something to watch).
useEffect(()=>{if(!deviceNotify())return;const push=()=>syncWatchlist([animeLibrary,seriesLibrary]);push()
 if((animeLibrary.length&&lsGet('notifyNewEpisodes')!=='0'||seriesLibrary.length&&lsGet('notifyNewEpisodes')!=='0'||library.length&&lsGet('notifyNewChapters')!=='0')&&!lsGet('notifyAsked')){lsSet('notifyAsked','1');askNotifications()}
 window.addEventListener('nr-watchlist',push);return()=>window.removeEventListener('nr-watchlist',push)},[animeLibrary,seriesLibrary,library.length])
useEffect(()=>{applyBackground()},[lang])
// New episodes found while NovelReader is in front: a message in the app.
const[newEps,setNewEps]=useState<{found:number,names:string[],onClick:()=>void}|null>(null)
useEffect(()=>{const f=(e:any)=>setNewEps(e.detail);window.addEventListener('nr-new-episodes',f);return()=>window.removeEventListener('nr-new-episodes',f)},[])
// Waits for the video engine; respects the setting; notifies (system notification in the background, a message in the app otherwise).
const videoLibsRef=useRef<{anime:any[],series:any[]}>({anime:[],series:[]});videoLibsRef.current={anime:animeLibrary,series:seriesLibrary}
useEffect(()=>{let stopped=false,timer:any
 const run=async()=>{if(stopped)return;let delay=30*60*1000
  try{if(lsGet('autoCheckEpisodes')!=='0'&&Date.now()-(Number(lsGet('lastEpisodeCheck'))||0)>=6*3600*1000){const st:any=await window.novelReader.miwayomiStatus().catch(()=>null)
   if(!st?.online)delay=2*60*1000
   else{const names:string[]=[];let found=0,where:'anime'|'series'|'' =''
    for(const [key,set,store] of [['anime',setAnimeLibrary,'animeLibrary'],['series',setSeriesLibrary,'seriesLibrary']] as const){const list=videoLibsRef.current[key].filter((a:any)=>a.shelf!=='dropped');if(!list.length)continue;const r=await scanNewEpisodes(list);if(stopped)return;if(r.found&&!where)where=key;found+=r.found;names.push(...r.names);if(r.counts.size)(set as any)((prev:any[])=>{const next=applyEpisodeCounts(prev,r.counts);localStorage.setItem(store,JSON.stringify(next));return next})}
    lsSet('lastEpisodeCheck',String(Date.now()))
    if(found>0&&where)notifyNewEpisodes(found,names,()=>{setModeState(where as Mode);lsSet('mode',where);setPageState(where)})}}}catch{}
  if(!stopped)timer=setTimeout(run,delay)}
 timer=setTimeout(run,Number(lsGet('episodeCheckDelay'))||20000);return()=>{stopped=true;clearTimeout(timer)}},[])
useEffect(()=>{applyDownloadSettings()},[])
useEffect(()=>{const on=(e:any)=>{const key=String(e?.detail?.key||'');noteWatched(key);anilistOnWatched(key,videoLibsRef.current.anime,(next:any[])=>{videoLibsRef.current.anime=next;setAnimeLibrary(next);localStorage.setItem('animeLibrary',JSON.stringify(next))}).catch(()=>{}).then(()=>malOnWatched(key,videoLibsRef.current.anime,(next:any[])=>{videoLibsRef.current.anime=next;setAnimeLibrary(next);localStorage.setItem('animeLibrary',JSON.stringify(next))})).catch(()=>{})};window.addEventListener('nr-watched',on);const tm=setTimeout(()=>{flushAutoDeletes()},10000);return()=>{window.removeEventListener('nr-watched',on);clearTimeout(tm)}},[])
useEffect(()=>{const tm=setTimeout(()=>{backgroundExtensionCheck().catch(()=>{})},60000);return()=>clearTimeout(tm)},[])
const downloads=useDownloads(),dlError=(msg:string)=>setAnimeNotice({ok:false,scope:'detail',text:t('Could not download:')+' '+msg})
// Chapter translation: re-done for each chapter when "Always translate this novel" is on.
const trKey=reader?reader.novel.id+':'+reader.index:''
// When Google keeps refusing (it limits each connection), the same chapter is tried again a
// minute later, twice at most, while it stays open.
const trKeyRef=useRef(''),trRetry=useRef<{key:string,n:number,timer:any}>({key:'',n:0,timer:0})
trKeyRef.current=trKey
// The offline translator: its progress (download, then the chapter), the offer to download it
// when Google refuses, and a word the first time it takes over by itself.
const[trProgress,setTrProgress]=useState<{phase:'download'|'translate',done:number,total:number}|null>(null),[trOffer,setTrOffer]=useState<{size:number,lang:string}|null>(null),[trNote,setTrNote]=useState(''),trTold=useRef(false)
useEffect(()=>{if(!trNote)return;const id=setTimeout(()=>setTrNote(''),9000);return()=>clearTimeout(id)},[trNote])
const doTranslate=async(lang:string,opts:{offline?:boolean}={})=>{if(!reader)return;const key=trKey;clearTimeout(trRetry.current.timer);setTrOffer(null);if(opts.offline)setError('');setTransBusy(true);try{const html=await translateChapterHtml(chapterHtml(reader.content).__html,lang,{offline:opts.offline,onProgress:p=>{if(trKeyRef.current===key)setTrProgress(p)}});setTrans({key,html});if(trRetry.current.key===key||opts.offline)setError('');trRetry.current={key:'',n:0,timer:0}
 if(lastTranslation().fellBack&&!trTold.current){trTold.current=true;setTrNote(t('Google refused, so this chapter was translated by the offline translator on this device.'))}}catch(e:any){
 if(e?.offline?.size>0)setTrOffer({size:e.offline.size,lang})
 if(isRateLimited(e)){const r=trRetry.current,n=r.key===key?r.n+1:1,again=n<=2
  setError(translationMessage(e,again))
  trRetry.current={key,n,timer:again?setTimeout(()=>{if(trKeyRef.current===key)doTranslate(lang)},60000):0}}
 else setError(translationMessage(e))}finally{setTransBusy(false);setTrProgress(null)}}
useEffect(()=>()=>clearTimeout(trRetry.current.timer),[])
useEffect(()=>{if(!reader)return;const lang=autoTranslateFor(reader.novel.id);if(lang)doTranslate(lang)},[trKey])
// A novel page by page (features/paged.tsx): its place is the same ratio as when it scrolls.
const pagedOn=page==='reader'&&!!reader&&!comic&&readerPrefs.flow==='pages'
const[endNote,setEndNote]=useState(0) // (the last page of the last chapter: "that's all for now")
pagedRef.current=pagedOn
const barHidden=readerBarHidden&&!readerSettingsOpen&&!findOpen
useEffect(()=>{if(pagedOn)setReaderBarHidden(false)},[pagedOn]) // (just switched to pages: the bar is there)
const readerFirst=!reader||reader.index<=0,readerLast=!reader||reader.index>=(reader.novel.chapters?.length||1)-1
const paging=usePaged({on:pagedOn,articleRef:readerArticleRef,contentKey:trKey+(trans&&trans.key===trKey?':t':''),layoutKey:[readerPrefs.size,readerPrefs.leading,readerPrefs.width,readerPrefs.font,barHidden].join(','),
 takeStart:()=>{const r=readerRef.current;let ratio=pendingScrollRef.current;pendingScrollRef.current=0;const ap=pendingAnchorRef.current;pendingAnchorRef.current=null
  if(!ratio&&r){try{const cur=JSON.parse(localStorage.getItem('reading:'+r.novel.id)||'{}')||{};if(cur.index===r.index)ratio=Number(cur.scroll)||0}catch{}}
  const anchor=ap!=null?readableBlocks(readerArticleRef.current)[ap]||null:null
  if(anchor){anchor.classList.add('flash');setTimeout(()=>anchor.classList.remove('flash'),1800)}
  return{ratio,anchor}},
 onProgress:ratio=>{setReadProgress(ratio);const r=readerRef.current;if(!r)return;try{const key='reading:'+r.novel.id;const cur=JSON.parse(localStorage.getItem(key)||'{}')||{};if(cur.index===r.index)localStorage.setItem(key,JSON.stringify({...cur,scroll:Math.round(ratio*1000)/1000}))}catch{}},
 onEdge:d=>{if(d>0){if(!readerLast)moveChapter(1);else setEndNote(n=>n+1)}else if(!readerFirst){pendingScrollRef.current=1;moveChapter(-1)}},
 onToggleBars:()=>{if(!ttsOpen)setReaderBarHidden(h=>!h)}}) // (reading aloud: a tap on the text reads from there)
// Back to scrolling: the chapter is where the page was (its first words at the top).
const wasPaged=useRef(false)
useLayoutEffect(()=>{const was=wasPaged.current;wasPaged.current=pagedOn;if(!was||pagedOn||page!=='reader'||comic)return
 const r=paging.firstWords(),rs=r&&readerArticleRef.current?.contains(r.startContainer)?r.getClientRects():null
 const bar=document.querySelector('.readerbar')?.getBoundingClientRect().height||70
 const top=rs&&rs.length?Math.max(0,Math.round(rs[0].top+window.scrollY-bar-16)):0
 ignoreScroll.current={until:Date.now()+600,target:top};window.scrollTo({top})},[pagedOn])
// Scrolling by itself (a chapter that scrolls), and the volume buttons on the phone.
const[autoOn,setAutoOn]=useState(false)
useEffect(()=>{if(page!=='reader'||pagedOn||comic)setAutoOn(false)},[page,pagedOn,!!comic])
// (While reading aloud, the volume buttons are the volume again.)
// While a book is open: the screen stays on and bright for a while after each touch, at the
// brightness chosen for reading on the phone (features/reader.tsx).
useReadingAwake(page==='reader'&&!!reader,readerPrefs.awake)
useReaderBrightness(page==='reader'&&!!reader,readerPrefs.brightness)
useVolumeKeys(page==='reader'&&!!reader&&readerPrefs.volumeKeys&&!ttsOpen,d=>{if(pagedOn)paging.go(d);else if(comic&&comicPrefs.mode==='pages')window.dispatchEvent(new KeyboardEvent('keydown',{key:d>0?'PageDown':'PageUp'}));else window.scrollBy({top:d*(window.innerHeight-90),behavior:'smooth'})})
useTvAndGamepad(()=>goBackRef.current(),()=>setQsOpen(true))
useEffect(()=>{const f=(e:any)=>{const q=String(e?.detail||'');if(!q)return;sessionStorage.setItem('autoSearch','anime');setAnimeQuery(q);switchMode('anime');setPage('animeSearch')};window.addEventListener('nr-search-anime',f);return()=>window.removeEventListener('nr-search-anime',f)},[])
// Watch party: what this window plays, and how to follow what the others play.
// What the subtitle search needs to know about the video being played.
const subInfo=(kind:'anime'|'series'|'movie',m:any)=>({kind,title:String(m?.name||m?.title||'').replace(/\s*\((?:19|20)\d\d\)\s*$/,''),year:Number(/\((19|20)\d\d\)/.exec(String(m?.name||m?.title||''))?.[0]?.slice(1,5))||Number(m?.year)||undefined,season:selectedEpisode&&!seasonHasName(selectedEpisode)?(seasonNo(selectedEpisode)||undefined):undefined,episode:selectedEpisode?(episodeNo(selectedEpisode,0)||undefined):undefined,cover:String(m?.thumbnail||m?.thumbnail_url||m?.cover||'')||undefined})
// The episode already playing, chosen again (its card, "Continue"): back to the player instead of
// loading it again, which restarted it and, in a watch party, put this player out of step with the
// others. A stream that failed (or none yet) is loaded again.
const alreadyOn=(ep:any)=>{const k=(e:any)=>String(e?.url||e?.path||e?.name||'');if(!ep||!selectedEpisode||!selectedVideo||k(ep)!==k(selectedEpisode))return false
 const v=document.querySelector('.media-player-top video') as HTMLVideoElement|null;if(!v||v.error||v.readyState<1)return false
 v.closest('.media-player-top')?.scrollIntoView({block:'nearest',behavior:'smooth'});return true}
// A quality that cannot play here: the next one not tried yet (in the list order, wrapping around).
// The servers of one episode (features/media-player.tsx asks for another when one fails): each is
// tried once at most, and only 3 changes happen by themselves; a server picked by hand is not left
// by itself (unless this device cannot show it at all). A slow connection or a broken film is not
// chased from server to server for ever.
// Each change and its reason go into the problem report (Settings › About).
const triedVariants=useRef<{key:string,tried:Set<string>,auto:number,manual:boolean}>({key:'',tried:new Set(),auto:0,manual:false})
// (One count per episode started: the list of servers grows while they answer, and stays the same play.)
const variantsOf=()=>{const r=triedVariants.current,k=String(playGen.current);if(r.key!==k){r.key=k;r.tried=new Set();r.auto=0;r.manual=false}return r}
const nextVariant=(reason?:string)=>{const r=variantsOf(),why=reason||'failure',from=String(selectedVideo?.videoTitle||selectedVideo?.title||'')
 if(selectedVideo)r.tried.add(String(selectedVideo.streamUrl))
 // (Except when this device cannot show it at all: no picture, a stream it cannot decode.)
 if(r.manual&&!/^(no picture|decoding error)/.test(why)){noteForReport('[player] '+why+' on a server picked by hand ('+from+'): not changed by itself');return false}
 if(r.auto>=3){noteForReport('[player] '+why+' ('+from+'): already changed 3 times by itself, stopping');return false}
 const i=Math.max(0,animeVideos.indexOf(selectedVideo));for(let k=1;k<=animeVideos.length;k++){const v=animeVideos[(i+k)%animeVideos.length];if(v&&!r.tried.has(String(v.streamUrl))){r.auto++;const to=String(v.videoTitle||v.title||'');noteForReport('[player] '+why+': '+from+' → '+to);console.warn('[novelreader] auto-switch',{reason:why,from,to});setSelectedVideo(v);return true}}
 noteForReport('[player] '+why+' ('+from+'): no other server left');return false}
const pickVariant=(v:any)=>{variantsOf().manual=true;setSelectedVideo(v)}
// The audio is not in a language the person wants (the player's "Audio" chip, features/audio-lang.tsx):
// another server of this source known to be in one of them; else the episode again from the other
// sources, the ones noted in another language last (lib/source-choice.ts). What the server's name
// said is noted too, and a source picked by hand that gives this language goes back to Automatic.
const wrongAudio=(media:any)=>()=>{
 const title=titleKeyOf(media),kind=mode==='anime'?'anime':mode==='movies'?'movie':'series',wanted=audioWanted(),cur=selectedVideo,sid=String(cur?.sourceId||'')
 const other=animeVideos.find((v:any)=>v!==cur&&audioFit(guessAudio(v,{title,kind}),wanted)===0)
 if(other){pickVariant(other);setAnimeNotice({ok:true,scope:'detail',text:t('Another server of this source is in {lang}: playing it.',{lang:audioLangName(guessAudio(other,{title,kind})?.lang||'')})});return}
 const g=guessAudio(cur,{title,kind})
 if(sid&&g?.lang&&g.how!=='noted')noteAudio(sid,title,g.lang,serverLabel(cur))
 if(pickedSource(media)===sid)setPickedSource(media,'')
 const pool=[{sourceId:String(media?.sourceId||'')},...(media?.alternates||[])].filter((a:any)=>a.sourceId&&String(a.sourceId)!==sid&&!unwantedSource(String(a.sourceId),title))
 if(mode==='anime'||!pool.length){setAnimeNotice({ok:false,scope:'detail',text:t('No other source known for this title in {langs}: look with “Find on other sources” above.',{langs:wanted.map(l=>audioLangName(l)).join(', ')||t('another language')})});return}
 if(selectedEpisode)playAnimeEpisode(selectedEpisode,media)}
// Order of torrent streams: many seeders, 1080p/720p, not HEVC/4K/HDR (often not
// shown on PCs), not huge files. Torrentio titles carry "👤 seeders" and "💾 size".
const rankMagnets=(videos:any[])=>videos.filter((v:any)=>/^magnet:\?/i.test(String(v.videoUrl||v.url||''))).map((v:any,i:number)=>{const title=String(v.videoTitle||v.title||'');const seeds=Number(/👤\s*(\d+)/.exec(title)?.[1])||0;const m=/💾\s*([\d.]+)\s*(GB|MB)/i.exec(title);const gb=m?Number(m[1])/(m[2].toUpperCase()==='MB'?1024:1):0;let score=Math.min(seeds,200);if(/2160p|\b4k\b|\bhdr\b|dolby ?vision|\bdv\b/i.test(title))score-=120;if(/x265|hevc|h\.?265|10.?bit/i.test(title))score-=60;if(/1080p/i.test(title))score+=30;else if(/720p/i.test(title))score+=20;if(gb>8)score-=40;if(seeds===0)score-=500;return{v,score,i}}).sort((a:any,b:any)=>b.score-a.score||a.i-b.i).map((x:any)=>x.v)
// Why a source failed, in plain words (the raw message stays in the log).
const friendlyFailure=(msg:string)=>/Pending Cloudflare challenge/i.test(msg)?t('protected by Cloudflare: install or start FlareSolverr in Settings › Sources › Cloudflare protection, then try again'):/HTTP error 451/.test(msg)?t('blocked in your country (HTTP 451)'):/HTTP error (403|441)|HTTP_PROXY_AUTH|\(407\)/.test(msg)?t('the site refuses the app for now (blocked)'):/returned 0 streams/i.test(msg)?t('no video for this episode'):/Name or service not known|UnknownHost/i.test(msg)?t('the site no longer exists'):msg.replace(/^Miwayomi HTTP \d+ — /,'').slice(0,200)
// Watch party: the film goes on in a small window while the person looks at another page (not
// another title: one player at a time); its title page brings it back as it was, without loading
// it again. Closed, or left for another title: the party goes on, the bar at the top of every page
// takes the person back to the group's film (features/party-ui.tsx PartyReturn).
const isDetail=(p:string)=>p==='animeDetail'||p==='seriesDetail'||p==='movieDetail'
const itemOfDetail=(p:string)=>p==='animeDetail'?selectedAnime:p==='seriesDetail'?selectedSeries:p==='movieDetail'?selectedMovie:null
const titleIdOf=(m:any)=>String(m?.id||m?.url||m?.name||'')
const isPartyTitle=(m:any)=>{const st=party.snap.state;return!!st?.media&&!!m&&String(m.sourceId)===st.media.sourceId&&String(m.url||m.path)===st.media.url}
// (Decided while rendering, from the page of the last render: the page left keeps its player from
// the very first render of the next page; a page that unmounted would have stopped the film.)
const prevPage=useRef(page)
const leavingFilm=!isDetail(page)&&!miniOf&&isDetail(prevPage.current)&&party.snap.status==='ready'&&!!selectedEpisode&&(!!selectedVideo||animeVideoLoading)&&isPartyTitle(itemOfDetail(prevPage.current))
const keptDetail=miniOf||(leavingFilm?prevPage.current:'')
const shownDetail=isDetail(page)?page:keptDetail
const closeMini=()=>{setMiniOf('');party.setFollow(false)}
const expandMini=()=>{if(!miniOf)return;const m:Mode=miniOf==='animeDetail'?'anime':miniOf==='seriesDetail'?'series':'movies';if(mode!==m){setModeState(m);lsSet('mode',m)}setPage(miniOf);setTimeout(()=>document.querySelector('.media-player-top')?.scrollIntoView({block:'start'}),60)}
const partyCurrent=():PartyOpen|null=>{const m=itemOfDetail(shownDetail);const kind=shownDetail==='animeDetail'?'anime':shownDetail==='seriesDetail'?'series':'movie';if(!m||!selectedEpisode||!m.sourceId)return null;return{media:{kind,sourceId:String(m.sourceId),sourceName:m.sourceName||'',sourcePkg:knownSourcePkg(String(m.sourceId)),url:String(m.url||m.path||''),name:String(m.name||m.title||''),cover:mediaCover(m)||'',id:String(m.id||m.url||m.name)},episodeUrl:String(selectedEpisode.url||selectedEpisode.path||''),episodeName:String(selectedEpisode.name||selectedEpisode.title||''),episodeNumber:episodeNo(selectedEpisode,0)||undefined}}
const partyOpen=async(o:PartyOpen)=>{const{media,episodeUrl}=o;const lib=media.kind==='anime'?animeLibrary:media.kind==='series'?seriesLibrary:movieLibrary;const found=lib.find((x:any)=>String(x.sourceId)===media.sourceId&&String(x.url||x.path)===media.url);const item=found||{id:media.id||media.url,name:media.name,title:media.name,sourceId:media.sourceId,sourceName:media.sourceName,url:media.url,thumbnail:media.cover};const id=String(item.id||item.url||item.name);const cur=media.kind==='anime'?selectedAnime:media.kind==='series'?selectedSeries:selectedMovie;const detail=media.kind==='anime'?'animeDetail':media.kind==='series'?'seriesDetail':'movieDetail';const here=shownDetail===detail&&cur&&String(cur.id||cur.url||cur.name)===id
 // (The film is in the small window and the group went on to another title: the person stays where
 // they are; the bar at the top offers the new film.)
 if(miniOf&&!isDetail(page)&&!here){closeMini();return}
 setPendingResume({id,url:episodeUrl});if(here)return;
 // No such source on this PC: show the episode anyway; playback looks for it in the other sources (and the party panel offers to install the source).
 const have=found?true:await videoSources().then(m=>m.has(media.sourceId),()=>true);party.setMissing(have?null:media)
 if(!have){const ep={url:episodeUrl,path:episodeUrl,name:o.episodeName,title:o.episodeName,number:o.episodeNumber};const it={...item,episodes:[ep],episodeCount:1};switchMode(media.kind==='movie'?'movies':media.kind);setSelectedEpisode(null);setAnimeVideos([]);setSelectedVideo(null);setAnimeNotice(null);if(media.kind==='anime')setSelectedAnime(it);else if(media.kind==='series')setSelectedSeries(it);else setSelectedMovie(it);setPage(detail);return}
 switchMode(media.kind==='movie'?'movies':media.kind);if(media.kind==='anime')openAnime(item);else if(media.kind==='series')openSeries(item);else openMovie(item)}
useEffect(()=>{const tm=setTimeout(()=>{loadScan().catch(()=>{})},15000);return()=>clearTimeout(tm)},[])
const mediaFirst=useRef(true)
useEffect(()=>{if(mediaFirst.current){mediaFirst.current=false;return}window.dispatchEvent(new Event('nr-media-changed'))},[animeLibrary,seriesLibrary,movieLibrary])
// "Continue watching": once the detail page of the resumed title is loaded, play its episode.
useEffect(()=>{if(!pendingResume)return;const same=(m:any)=>m&&String(m.id||m.url||m.name)===pendingResume.id;const pick=(m:any)=>{const eps=orderedEpisodes(m.episodes||[]);const i=eps.findIndex((e:any)=>String(e.url||e.path||e.name||'')===pendingResume.url);if(i<0)return eps[0];return pendingResume.next&&eps[i+1]?eps[i+1]:eps[i]}
 if(shownDetail==='animeDetail'&&same(selectedAnime)&&Array.isArray(selectedAnime.episodes)){const ep=pick(selectedAnime);setPendingResume(null);if(ep)playAnimeEpisode(ep,selectedAnime)}
 else if(shownDetail==='seriesDetail'&&same(selectedSeries)&&Array.isArray(selectedSeries.episodes)){const ep=pick(selectedSeries);setPendingResume(null);if(ep){setSelectedAnime({...selectedSeries,sourceId:selectedSeries.sourceId,url:selectedSeries.url||selectedSeries.path});playAnimeEpisode(ep,selectedSeries)}}
 else if(shownDetail==='movieDetail'&&same(selectedMovie)&&Array.isArray(selectedMovie.episodes)){const ep=pick(selectedMovie);setPendingResume(null);if(ep)playAnimeEpisode(ep,selectedMovie)}
},[pendingResume,page,miniOf,selectedAnime,selectedSeries,selectedMovie])
// Watch party: leaving the group's film for another page keeps it going in the small window;
// opening another title stops it (one player at a time) and this window no longer follows the
// group until it goes back to the film.
useEffect(()=>{const prev=prevPage.current;prevPage.current=page;if(prev===page)return
 const inParty=party.snap.status==='ready'
 if(isDetail(page)){
  if(miniOf){const same=page===miniOf&&titleIdOf(itemOfDetail(page))===miniTitle.current;setMiniOf('')
   if(!same){setSelectedEpisode(null);setSelectedVideo(null);setAnimeVideos([]);setAnimeVideoLoading(false)}}
  if(inParty&&party.snap.state?.media&&!isPartyTitle(itemOfDetail(page)))party.setFollow(false)
  return}
 if(leavingFilm){miniTitle.current=titleIdOf(itemOfDetail(prev));setMiniOf(prev);return}
 if(inParty&&!miniOf&&isDetail(prev)&&isPartyTitle(itemOfDetail(prev)))party.setFollow(false)
},[page])
// Add a title found in search or Discover; functional update so quick successive adds are all kept.
const addToMediaLib=async(a:any,key:string,set:(f:(p:any[])=>any[])=>void,idOf:(e:any)=>any)=>{const e=await enrichMediaCover(a);const item={...e,thumbnail:mediaCover(e),id:idOf(e),name:e.title||e.name,addedAt:Date.now()};set(prev=>{const next=[item,...prev.filter((x:any)=>x.id!==item.id)];localStorage.setItem(key,JSON.stringify(next));return next})}
// Watch without adding: the title page opens with the same id it would have in the
// library (so what is watched is kept if it is added later); "Add" is on that page.
const mediaIdOf={movie:(e:any)=>'movie:'+(e.sourceId||'')+':'+(e.url||e.path||''),series:(e:any)=>'series:'+(e.sourceId||'')+':'+(e.url||e.path||''),anime:(e:any)=>e.id||e.url||e.path}
const watchMedia=(kind:'movie'|'series'|'anime',a:any)=>{const lib=kind==='movie'?movieLibrary:kind==='series'?seriesLibrary:animeLibrary;const id=mediaIdOf[kind](a);const owned=lib.find((x:any)=>x.id===id);const item=owned||{...a,id,name:a.title||a.name,thumbnail:mediaCover(a),preview:true};return kind==='movie'?openMovie(item):kind==='series'?openSeries(item):openAnime(item)}
// A title of one of your lists (features/lists.tsx): its page when it is in the library; else its
// page on its source, when this device has that source and it is not set aside; else a search for
// it on your sources (a friend's sources are not always yours).
// (The section changes, not the page: "Back" comes back to the list.)
const enterMode=(m:Mode)=>{if(m!==modeRef.current){setModeState(m);lsSet('mode',m)}}
const openListItem=async(x:ListItem)=>{
 const owned=ownedTitle({books:library,anime:animeLibrary,series:seriesLibrary,movies:movieLibrary},x)
 if(x.kind==='book'){
  if(owned){enterMode('books');setSelectedNovel(owned);setChapterFilter('');setPage('novel');return}
  const plugin=x.sourceId&&x.url?(await ensurePlugins().catch(()=>[] as any[])).find((p:any)=>p.id===x.sourceId):null
  if(plugin){setError('');setSharedOpening(x.name);try{enterMode('books');await previewNovel({plugin,novel:{path:x.url,name:x.name,cover:x.cover||''}});return}catch(e:any){console.warn('[novelreader] list-open',String(e?.message||e))}finally{setSharedOpening('')}}
  enterMode('books');setNovelQuery(x.name);sessionStorage.setItem('autoSearch','books');setPage('search');return
 }
 const kind=x.kind,m:Mode=kind==='movie'?'movies':kind
 if(owned){enterMode(m);return kind==='movie'?openMovie(owned):kind==='series'?openSeries(owned):openAnime(owned)}
 let have=false
 if(x.sourceId&&x.url){try{const sr:any=await engineFetch('/api/v1/sources'),all:any[]=Array.isArray(sr)?sr:(sr?.anime||sr?.sources||sr?.items||[]),src=all.find((y:any)=>String(y?.id)===x.sourceId);have=!!src&&!setAside(String(src.name||x.sourceName||''))}catch{}}
 enterMode(m)
 if(have)return watchMedia(kind,{title:x.name,name:x.name,sourceId:x.sourceId,sourceName:x.sourceName,url:x.url,thumbnail:x.cover||'',genres:x.genres,year:x.year})
 if(kind==='movie'){setMovieQuery(x.name);sessionStorage.setItem('autoSearch','movies');setPage('movieSearch')}
 else if(kind==='series'){setSeriesQuery(x.name);sessionStorage.setItem('autoSearch','series');setPage('seriesSearch')}
 else{setAnimeQuery(x.name);sessionStorage.setItem('autoSearch','anime');setPage('animeSearch')}
}
const inMediaLib=(kind:'movie'|'series'|'anime',item:any)=>!!item&&(kind==='movie'?movieLibrary:kind==='series'?seriesLibrary:animeLibrary).some((x:any)=>x.id===item.id)
const addFromPage=async(kind:'movie'|'series'|'anime')=>{const it=kind==='movie'?selectedMovie:kind==='series'?selectedSeries:selectedAnime;if(!it)return;const{preview,episodes,...rest}=it as any;const base={...rest,episodes:Array.isArray(episodes)?episodes.length:episodes}
 if(kind==='movie')await addMovie(base);else if(kind==='series')await addSeries(base);else await addAnime(base)}
const addMovie=(a:any)=>addToMediaLib(a,'movieLibrary',setMovieLibrary as any,e=>String(e.id||'').startsWith('movie:')?e.id:'movie:'+(e.sourceId||'')+':'+(e.url||e.path||Date.now()))
const addSeries=(a:any)=>addToMediaLib(a,'seriesLibrary',setSeriesLibrary as any,e=>String(e.id||'').startsWith('series:')?e.id:'series:'+(e.sourceId||'')+':'+(e.url||e.path||Date.now()))
const addAnime=(a:any)=>addToMediaLib(a,'animeLibrary',setAnimeLibrary as any,e=>e.id||e.url||Date.now())
// The main button of a series / anime page.
const continueLabel=(kind:string,n:any)=>kind==='start'?t('Start · Ep. {n}',{n}):kind==='next'?t('Next · Ep. {n}',{n}):t('Continue · Ep. {n}',{n})
// All watched: look for the next season (a separate title on most anime sites).
function NextSeasonButton({name,eps,onSearch}:{name:string,eps:any[],onSearch:(q:string)=>void}){const q=nextSeasonQuery(String(name||''),eps);return <><span className="media-done">{'✓ '+t('All watched')}</span><button className="primary" onClick={()=>onSearch(q)}>{t('Look for the next season')}</button></>}
// Genres of video titles added before genres were kept: read from their source's
// details, a few at a time, when a video library is shown (at most once a week each).
const genreEnrichBusy=useRef(false)
useEffect(()=>{if(!['anime','series','movies'].includes(page)||genreEnrichBusy.current)return
 const [lib,set,store]=page==='anime'?[animeLibrary,setAnimeLibrary,'animeLibrary']:page==='series'?[seriesLibrary,setSeriesLibrary,'seriesLibrary']:[movieLibrary,setMovieLibrary,'movieLibrary'] as const
 // (titles without a cover are done by the library's cover fill, which reads the same details)
 const todo=(lib as any[]).filter(a=>!Array.isArray(a.genres)&&mediaCover(a)&&a.sourceId&&(a.url||a.path)&&Date.now()-(Number(a.genresTried)||0)>7*86400e3).slice(0,24);if(!todo.length)return
 genreEnrichBusy.current=true;let stopped=false
 ;(async()=>{const st:any=await window.novelReader.miwayomiStatus().catch(()=>null);if(!st?.online||stopped)return;const got:Record<string,any>={};const queue=[...todo];await Promise.all([0,1,2].map(async()=>{while(queue.length&&!stopped){const a=queue.shift()!;try{const d=await engineFetch('/api/v1/anime/'+encodeURIComponent(String(a.sourceId))+'/details?url='+encodeURIComponent(a.url||a.path));got[a.id]={genres:genreList(d?.genre??d?.genres)}}catch{got[a.id]={genresTried:Date.now()}}}}))
  ;(set as any)((prev:any[])=>{const next=prev.map(x=>got[x.id]?{...x,...got[x.id]}:x);localStorage.setItem(store,JSON.stringify(next));return next})})().finally(()=>{genreEnrichBusy.current=false})
 return()=>{stopped=true}},[page,animeLibrary.length,seriesLibrary.length,movieLibrary.length])
// Then a public catalogue's genres (lib/genre-enrich.ts): every title can be classified,
// "Superhero" included, even when its source gives no genre. Done in the background once a
// video library is shown, saved as it goes; each title is looked up once (again after 30 days
// when nothing matched, the next day when the catalogue could not answer). A catalogue that
// does not answer, or asks to wait, stops the lookups until the next visit.
const catalogBusy=useRef(false),[catalogRound,setCatalogRound]=useState(0)
useEffect(()=>{if(!['anime','series','movies'].includes(page)||catalogBusy.current||navigator.onLine===false)return
 const kind=page==='anime'?'Anime':page==='series'?'Series':'Movie'
 const [lib,set,store]=page==='anime'?[animeLibrary,setAnimeLibrary,'animeLibrary']:page==='series'?[seriesLibrary,setSeriesLibrary,'seriesLibrary']:[movieLibrary,setMovieLibrary,'movieLibrary'] as const
 const queue=(lib as any[]).filter(x=>x?.id&&needsCatalogGenres(x));if(!queue.length)return
 catalogBusy.current=true
 let got:Record<string,any>={},stop=false,fails=0,done=0
 const flush=()=>{const g=got;got={};if(!Object.keys(g).length)return
  ;(set as any)((prev:any[])=>{const next=prev.map(x=>g[x.id]?{...x,...g[x.id]}:x);try{localStorage.setItem(store,JSON.stringify(next))}catch{}return next})}
 ;(async()=>{await Promise.all(Array.from({length:kind==='Anime'?1:3},async()=>{while(queue.length&&!stop){const a=queue.shift()!
   try{got[a.id]=(await catalogGenresOf(kind,a))||{catalogTried:Date.now()};fails=0}
   catch(e){if(e instanceof CatalogBusy){stop=true;break}got[a.id]={catalogTried:Date.now()-RETRY_AFTER+86400e3};if(++fails>=3)stop=true}
   if(++done%6===0)flush()}}))
  flush()})().finally(()=>{catalogBusy.current=false;if(!stop)setCatalogRound(r=>r+1)})
},[page,animeLibrary.length,seriesLibrary.length,movieLibrary.length,catalogRound])
// Choosing the source of a title (SourcePicker): the chosen one becomes its source,
// the old one an alternate; same id, so progress and library place stay.
const libOf=(kind:'movie'|'series'|'anime')=>kind==='movie'?[movieLibrary,setMovieLibrary,'movieLibrary']:kind==='series'?[seriesLibrary,setSeriesLibrary,'seriesLibrary']:[animeLibrary,setAnimeLibrary,'animeLibrary']
const saveMediaItem=(kind:'movie'|'series'|'anime',id:string,patch:any)=>{const[,set,store]=libOf(kind) as any;set((prev:any[])=>{if(!prev.some(x=>x.id===id))return prev;const next=prev.map(x=>x.id===id?{...x,...patch}:x);localStorage.setItem(store,JSON.stringify(next));return next})}
const pickSource=(kind:'movie'|'series'|'anime',item:any,alt:any)=>{const old={sourceId:String(item.sourceId||''),sourceName:item.sourceName||item.source||'',url:item.url||item.path}
 const alternates=[old,...(item.alternates||[]).filter((x:any)=>!(String(x.sourceId)===alt.sourceId&&x.url===alt.url)&&String(x.sourceId)!==old.sourceId)]
 const patch={sourceId:alt.sourceId,sourceName:alt.sourceName,url:alt.url,path:alt.url,alternates,thumbnail:item.thumbnail}
 saveMediaItem(kind,item.id,patch);lsSet(sourceKey(item),'');lsSet(serverKey(item),'')
 // (Picked by hand: played first from now on, lib/source-choice.ts.)
 setPickedSource(item,alt.sourceId)
 const{episodes,...rest}=item;const next={...rest,...patch};return kind==='movie'?openMovie(next):kind==='series'?openSeries(next):openAnime(next)}
const addAlternates=(kind:'movie'|'series'|'anime',item:any,found:any[])=>{if(!found.length)return;const alternates=[...(item.alternates||[]),...found.filter(f=>!(item.alternates||[]).some((x:any)=>String(x.sourceId)===f.sourceId))]
 saveMediaItem(kind,item.id,{alternates});const set=kind==='movie'?setSelectedMovie:kind==='series'?setSelectedSeries:setSelectedAnime;(set as any)((cur:any)=>cur&&cur.id===item.id?{...cur,alternates}:cur)}
// A source that lists its seasons one by one is asked for each: said while it lasts,
// and said too when some of them did not come.
const loadingSeasons=(done:number,total:number)=>{if(total>2)setAnimeNotice({ok:true,scope:'library',text:t('Loading the seasons… {done}/{total}',{done,total})})}
const seasonsNote=(episodes:any[])=>{const n=missingSeasons(episodes);return n?{ok:false,scope:'detail',text:plural(n,'One season could not be loaded: open the title again in a moment.','{n} seasons could not be loaded: open the title again in a moment.')}:null}
// Opening a title: when its source gives no episode list (site down, changed…), the
// same title is opened from the other sources it was found on (saved "alternates").
const episodesFromAlternates=async(a:any)=>{for(const alt of byHealth(Array.isArray(a.alternates)?a.alternates:[],(x:any)=>String(x.sourceName||''),(x:any)=>String(x.sourceId||''))){const sid=String(alt.sourceId||''),url=alt.url||alt.path;if(!sid||!url)continue
  try{const episodes=await fetchEpisodes(sid,url,{title:a.name||a.title});if(!episodes.length)continue
   let detail:any={};try{detail=await fetchDetails(sid,url,a.name||a.title)}catch{}
   return{sourceId:sid,sourceName:alt.sourceName||'',url,detail,episodes}}catch{}}
 return null}
const[switchNote,setSwitchNote]=useState('')
const switchedSource=(name:string)=>setSwitchNote(t('The usual source did not answer: opened from {source}.',{source:name||t('Video source')}))
const openMovie=async(a:any)=>{setSwitchNote('');setMovieLoading(true);setAnimeNotice(null);setSelectedEpisode(null);setAnimeVideos([]);setSelectedVideo(null);setAnimeVideoLoading(false);try{const sid=String(a.sourceId||'');const url=a.url||a.path;if(!sid||!url)throw Error('Movie source is missing');const title=a.name||a.title;let detail:any={};try{detail=await fetchDetails(sid,url,title)}catch(e){console.warn('[movie] details unavailable',e)}let epData:any=null,epErr:any=null;for(const candidate of [url,detail?.url,a.path].filter((v:any,i:number,x:any[])=>v&&x.indexOf(v)===i)){try{epData=await fetchEpisodes(sid,candidate,{title});break}catch(e){epErr=e}}const episodes:any[]=epData||[];const item={...a,...detail,sourceId:sid,url:detail?.url||url,name:detail?.title||detail?.name||a.name||a.title,thumbnail:mediaCover(detail)||mediaCover(a),episodes,loadError:epData?'':String(epErr?.message||epErr||'')};setSelectedMovie(item);{const g=genreList(detail?.genre??detail?.genres);saveMediaItem('movie',a.id,{...(mediaCover(item)?{thumbnail:mediaCover(item)}:{}),...(g.length?{genres:g}:{}),newEpisodes:0})}setPage('movieDetail')}catch(e:any){setAnimeNotice({ok:false,scope:'detail',text:t('Could not open movie:')+' '+(e.message||String(e))})}finally{setMovieLoading(false)}}
const openSeries=async(a:any)=>{setSwitchNote('');setSeriesLoading(true);setAnimeNotice(null);setSelectedEpisode(null);setAnimeVideos([]);setSelectedVideo(null);setAnimeVideoLoading(false);try{const sid=String(a.sourceId||'');const url=a.url||a.path;if(!sid||!url)throw Error('Series source is missing');const title=a.name||a.title;let detail:any={};try{detail=await fetchDetails(sid,url,title)}catch(e){console.warn('[series] details unavailable, continuing with search result',e)}let epData:any=null;let usedUrl=url;let epErr:any=null;const episodeUrls=[url,detail?.url,a.path].filter((v:any,i:number,x:any[])=>v&&x.indexOf(v)===i);for(const candidate of episodeUrls){try{epData=await fetchEpisodes(sid,candidate,{title,names:[detail?.title,a.title],onSeasons:loadingSeasons});usedUrl=candidate;break}catch(e){epErr=e}}let switched:any=null;if(!epData||!epData.length){switched=await episodesFromAlternates(a);if(!switched&&!epData)throw epErr||Error('No episode list returned by this source');if(switched){epData=switched.episodes;usedUrl=switched.url;detail={...detail,...switched.detail}}}const episodes:any[]=epData||[];setAnimeNotice(seasonsNote(episodes));{const enriched={...a,...detail,...(switched?{sourceId:switched.sourceId,sourceName:switched.sourceName||a.sourceName,alternates:[{sourceId:String(a.sourceId||''),sourceName:a.sourceName||'',url:a.url||a.path},...(a.alternates||[]).filter((x:any)=>String(x.sourceId)!==switched.sourceId)]}:{}),url:usedUrl,name:detail?.title||detail?.name||a.name||a.title,thumbnail:mediaCover(detail)||mediaCover(a),episodes};setSelectedSeries(enriched);{const g=genreList(detail?.genre??detail?.genres);saveMediaItem('series',a.id,{...(mediaCover(enriched)?{thumbnail:mediaCover(enriched)}:{}),...(g.length?{genres:g}:{}),...(switched?{sourceId:enriched.sourceId,sourceName:enriched.sourceName,url:enriched.url,alternates:enriched.alternates}:{}),newEpisodes:0})}}if(switched)switchedSource(switched.sourceName);setPage('seriesDetail')}catch(e:any){setAnimeNotice({ok:false,scope:'library',text:t('Could not open series:')+' '+(e.message||String(e))})}finally{setSeriesLoading(false)}}
// "Continue" panel: go straight back into the chapter / the episode.
const openFromHome=(x:HomeItem)=>{const item=x.item;if(x.kind==='books'){switchMode('books');setSelectedNovel(item);setChapterFilter('');setPage('novel')}else if(x.kind==='anime'){switchMode('anime');openAnime(item)}else if(x.kind==='series'){switchMode('series');openSeries(item)}else{switchMode('movies');openMovie(item)}}
const continueFromHome=(x:HomeItem)=>{const item=x.item
 if(x.kind==='books'){switchMode('books');resumeNovel(item);return}
 if(x.resume)setPendingResume({id:String(item.id||item.url||item.name),url:x.resume.url,next:x.resume.next})
 openFromHome(x)}
// The PC sent something to continue here: synchronise first (the position comes with it), then offer it.
const[incoming,setIncoming]=useState<Incoming|null>(null)
usePcInbox(x=>{setIncoming(x);sync.syncNow?.()})
const openIncoming=()=>{const x=incoming;if(!x)return;const libs:any={books:library,anime:animeLibrary,series:seriesLibrary,movies:movieLibrary},item=(libs[x.kind]||[]).find((a:any)=>String(x.kind==='books'?a.id:(a.id||a.url||a.name))===x.id)
 if(!item){setIncoming({...x,sub:t('It is not in the library of this device yet. Sync, then try again.')});return}
 setIncoming(null);continueFromHome({kind:x.kind,item,name:x.name,sub:x.sub,at:x.at,progress:0,cover:'',resume:x.url?{url:x.url,next:x.next}:undefined})}
useEffect(()=>{if(homeAtStart()&&lsGet('onboarded')&&continueItems({books:library,anime:animeLibrary,series:seriesLibrary,movies:movieLibrary}).length>0)setHomeOpen(true)},[])
const openAnime=async(a:any)=>{setSwitchNote('');setAnimeDetailLoading(true);setAnimeNotice(null);try{const sourceId=String(a.sourceId??a.source?.id??'');const url=a.url||a.path;if(!sourceId||!url)throw Error('Saved anime is missing its source ID or URL');const title=a.name||a.title;let detail:any={},epData:any=null,firstErr:any=null;try{detail=await fetchDetails(sourceId,url,title)}catch(e){firstErr=e}try{epData=await fetchEpisodes(sourceId,url,{title,names:[detail?.title,a.title],onSeasons:loadingSeasons})}catch(e){firstErr=firstErr||e}let episodes:any[]=epData||[];setAnimeNotice(seasonsNote(episodes));let switched:any=null;if(!episodes.length){switched=await episodesFromAlternates(a);if(switched){episodes=switched.episodes;detail={...detail,...switched.detail}}else if(!epData)throw firstErr||Error('No episode list returned by this source')}const item={...a,...detail,...(switched?{sourceId:switched.sourceId,sourceName:switched.sourceName||a.sourceName,url:switched.url,alternates:[{sourceId,sourceName:a.sourceName||'',url},...(a.alternates||[]).filter((x:any)=>String(x.sourceId)!==switched.sourceId)]}:{}),id:a.id||url,name:detail?.title||detail?.name||a.name||a.title,...(switched?{}:{sourceId,url}),thumbnail:mediaCover(detail)||mediaCover(a),episodes,episodeCount:episodes.length};setSelectedAnime(item);{const g=genreList(detail?.genre??detail?.genres);saveMediaItem('anime',a.id,{episodes:episodes.length,...(g.length?{genres:g}:{}),...(switched?{sourceId:item.sourceId,sourceName:item.sourceName,url:item.url,alternates:item.alternates}:{}),newEpisodes:0})}if(switched)switchedSource(switched.sourceName);setPage('animeDetail')}catch(e:any){setAnimeNotice({ok:false,scope:'library',text:t('Could not open anime:')+' '+(e.message||String(e))})}finally{setAnimeDetailLoading(false)}};
const installMediaSource=async(src:any)=>{try{const pkg=src.pkg||src.package||src.packageName;const already=await engineFetch('/api/v1/extensions/installed');const installedList=Array.isArray(already)?already:(already.extensions||already.items||[]);if(installedList.some((x:any)=>[x.pkg,x.package,x.packageName].includes(pkg)||String(x.name||'')===String(src.name||'')))return true;const repoUrl=src.repoUrl;const repoData=await engineFetch('/api/v1/extensions/repo?url='+encodeURIComponent(repoUrl));const list=Array.isArray(repoData)?repoData:(repoData.extensions||repoData.plugins||repoData.items||[]);const hit=list.find((x:any)=>(pkg&&[x.pkg,x.package,x.packageName].includes(pkg))||String(x.name||'')===String(src.name||''));if(!hit)return false;const apk=hit.apk||hit.apkName||hit.file||hit.url;if(!apk)return false;await engineFetch('/api/v1/extensions/install','POST',{repoUrl,apk});return true}catch(e){console.warn('[novelreader] media-source install failed',src?.name,e);return false}}
const installMovieSeriesPack=async()=>{setAnimeNotice(null);setAnimeSourceLoading(true);try{// Checked end to end by the source scan (.github/workflows/source-scan.yml), Nov 2026.
const wanted=/(?:^|:\s*)(MovieBox|MoviesMod|Gnula|Castle TV|4KHDHub|FboxTV|Movies2Watch|OneTouch TV|Watchroo|UHDMovies|HexaWatch|Mapple)$/i;const scan=await loadScan();const okNames=new Set((scan?.results||[]).filter((r:any)=>r.state==='ok'&&sourceSections(r.name).some((x:string)=>x!=='anime')&&!sourceSections(r.name).includes('anime')).map((r:any)=>String(r.name).toLowerCase()));const isWanted=(n:string)=>wanted.test(n)||okNames.has(n.replace(/^Aniyomi:\s*/i,'').toLowerCase());const validRepoUrl=(u:string)=>!/(?:kohiden\.xyz|raw\.githubusercontent\.com\/(?:Kohi-den\/extensions|Sadwhy\/aniyomi-extensions))/i.test(u);const repos=animeRepos.filter((r:any)=>r.enabled&&validRepoUrl(String(r.url||'')));const settled=await Promise.allSettled(repos.map(async(repo:any)=>{const r=await fetch(repo.url);if(!r.ok)throw Error(repo.name+' HTTP '+r.status);const data=await r.json();const list=Array.isArray(data)?data:(data.extensions||data.plugins||data.items||[]);return list.filter((x:any)=>isWanted(String(x.name||'').replace(/^Aniyomi:\s*/i,''))).map((x:any)=>({...x,repoUrl:repo.url,repoName:repo.name}))}));const pool=settled.flatMap((r:any)=>r.status==='fulfilled'?r.value:[]);const unique=pool.filter((x:any,i:number,a:any[])=>a.findIndex(y=>String(y.pkg||y.package||y.name)===String(x.pkg||x.package||x.name))===i);let ok=0;for(const src of unique)if(await installMediaSource(src))ok++;setAnimeNotice({ok:ok>0,scope:'moviepack',text:ok>0?plural(ok,'Source pack ready: {n} source installed or already available.','Source pack ready: {n} sources installed or already available.'):t('No source from the recommended pack could be installed.')});return ok>0}catch(e:any){setAnimeNotice({ok:false,scope:'moviepack',text:t('Source pack failed:')+' '+(e.message||String(e))})}finally{setAnimeSourceLoading(false)}};
const installAnimePack=async()=>{setAnimeNotice(null);setAnimeSourceLoading(true);try{// Checked end to end by the source scan (.github/workflows/source-scan.yml), Nov 2026.
const wanted=/(?:^|:\s*)(AnimeKai \(Unoriginal\)|Hianimes|Gogoanime|AniWaves\.ru|KickAssAnime|Anikage|AnimeHeaven|Anikoto|AnimeParadise|LuciferDonghua|AnimeXin|Vostfree)$/i;const scan=await loadScan();const scanState=new Map<string,string>();for(const r of (scan?.results||[]) as any[]){const k=String(r.name).toLowerCase()+'|'+r.lang;if(scanState.get(k)!=='ok')scanState.set(k,r.state)}const langs=new Set(['en','all',getLang()]);const isWanted=(n:string,lang:string)=>wanted.test(n)&&langs.has(String(lang))&&(scanState.get(n.replace(/^Aniyomi:\s*/i,'').toLowerCase()+'|'+lang)??'ok')==='ok';const validRepoUrl=(u:string)=>!/(?:kohiden\.xyz|raw\.githubusercontent\.com\/(?:Kohi-den\/extensions|Sadwhy\/aniyomi-extensions))/i.test(u);const repos=animeRepos.filter((r:any)=>r.enabled&&validRepoUrl(String(r.url||'')));const settled=await Promise.allSettled(repos.map(async(repo:any)=>{const r=await fetch(repo.url);if(!r.ok)throw Error(repo.name+' HTTP '+r.status);const data=await r.json();const list=Array.isArray(data)?data:(data.extensions||data.plugins||data.items||[]);return list.filter((x:any)=>isWanted(String(x.name||'').replace(/^Aniyomi:\s*/i,''),String(x.lang||''))).map((x:any)=>({...x,repoUrl:repo.url,repoName:repo.name}))}));const pool=settled.flatMap((r:any)=>r.status==='fulfilled'?r.value:[]);const unique=pool.filter((x:any,i:number,a:any[])=>a.findIndex(y=>String(y.pkg||y.package||y.name)===String(x.pkg||x.package||x.name))===i);let ok=0;for(const src of unique)if(await installMediaSource(src))ok++;setAnimeNotice({ok:ok>0,scope:'pack',text:ok>0?plural(ok,'Source pack ready: {n} source installed or already available.','Source pack ready: {n} sources installed or already available.'):t('No source from the recommended pack could be installed.')});return ok>0}catch(e:any){setAnimeNotice({ok:false,scope:'pack',text:t('Source pack failed:')+' '+(e.message||String(e))})}finally{setAnimeSourceLoading(false)}};
// Installs the extensions whose names match, from the enabled repositories.
const installNamedPack=async(wanted:RegExp,langList:string[],scope:string)=>{setAnimeNotice(null);setAnimeSourceLoading(true);try{const langs=new Set(langList);const isWanted=(n:string,lang:string)=>wanted.test(n)&&langs.has(String(lang));const validRepoUrl=(u:string)=>!/(?:kohiden\.xyz|raw\.githubusercontent\.com\/(?:Kohi-den\/extensions|Sadwhy\/aniyomi-extensions))/i.test(u);const repos=animeRepos.filter((r:any)=>r.enabled&&validRepoUrl(String(r.url||'')));const settled=await Promise.allSettled(repos.map(async(repo:any)=>{const r=await fetch(repo.url);if(!r.ok)throw Error(repo.name+' HTTP '+r.status);const data=await r.json();const list=Array.isArray(data)?data:(data.extensions||data.plugins||data.items||[]);return list.filter((x:any)=>isWanted(String(x.name||'').replace(/^Aniyomi:\s*/i,''),String(x.lang||''))).map((x:any)=>({...x,repoUrl:repo.url,repoName:repo.name}))}));const pool=settled.flatMap((r:any)=>r.status==='fulfilled'?r.value:[]);const unique=pool.filter((x:any,i:number,a:any[])=>a.findIndex(y=>String(y.pkg||y.package||y.name)===String(x.pkg||x.package||x.name))===i);let ok=0;for(const src of unique)if(await installMediaSource(src))ok++;setAnimeNotice({ok:ok>0,scope,text:ok>0?plural(ok,'Source pack ready: {n} source installed or already available.','Source pack ready: {n} sources installed or already available.'):t('No source from the recommended pack could be installed.')})}catch(e:any){setAnimeNotice({ok:false,scope,text:t('Source pack failed:')+' '+(e.message||String(e))})}finally{setAnimeSourceLoading(false)}};
// Checked end to end by the source scan (.github/workflows/source-scan.yml), Nov 2026.
const installTurkishPack=()=>installNamedPack(/(?:^|:\s*)(OneTouch TV|Torrentio \(Torrent \/ Debrid\)|HexaWatch|Mapple|Cinemaos|FboxTV|Flixer|Vidbox|Watchroo|MoviesMod|Egy Dead|Cimaleek|FASELHD|Tuktuk Cinema|asia2tv|Arab Seed|HDFilmCehennemi)$/i,['en','all','tr','ar'],'turkish')
// Arabic film and series sites (Egyptian, Gulf, Maghreb). Arab Seed, FaselHD and Tuktuk are behind Cloudflare.
const installArabicPack=()=>installNamedPack(/(?:^|:\s*)(Arab Seed|FASELHD|Tuktuk Cinema|Cimaleek|Egy Dead)$/i,['ar','all'],'arabic')
const addRepo=(url:string)=>{if(animeRepos.some((r:any)=>r.url===url))return;const known=KNOWN_REPO_LIST.find(r=>r.url===url);const next=[...animeRepos,{name:known?known.name:t('Custom repository'),url,enabled:true}];setAnimeRepos(next);localStorage.setItem('animeRepos',JSON.stringify(next))}
const installAnimeSource=async(src:any)=>{setAnimeNotice(null);try{const pkg=src.pkg||src.package||src.packageName;const already=await engineFetch('/api/v1/extensions/installed');const installedList=Array.isArray(already)?already:(already.extensions||already.items||[]);const existing=installedList.find((x:any)=>[x.pkg,x.package,x.packageName].includes(pkg)||String(x.name||'')===String(src.name||''));if(existing){localStorage.setItem('selectedAnimeSource',JSON.stringify(src));setSelectedAnimeSource(src);setAnimeNotice({ok:true,scope:'sources',text:t('{name} is already installed.',{name:src.name||pkg})});return}const st=await window.novelReader.miwayomiStatus();setAnimeEngine(st);if(!st.online)throw Error('Anime engine is not ready');const repoUrl=src.repoUrl||animeRepoUrl;const repoData=await engineFetch('/api/v1/extensions/repo?url='+encodeURIComponent(repoUrl));const list=Array.isArray(repoData)?repoData:(repoData.extensions||repoData.plugins||repoData.items||[]);const hit=list.find((x:any)=>(pkg&&[x.pkg,x.package,x.packageName].includes(pkg))||String(x.name||'')===String(src.name||''));if(!hit)throw Error('Extension not found in its Miwayomi repository index');const apk=hit.apk||hit.apkName||hit.file||hit.url;if(!apk)throw Error('Repository entry has no APK filename');const enabledRepos=animeRepos.filter((r:any)=>r.enabled).map((r:any)=>r.url);if(!enabledRepos.includes(repoUrl))enabledRepos.push(repoUrl);await engineFetch('/api/v1/extensions/repos','POST',{repos:enabledRepos});await engineFetch('/api/v1/extensions/install','POST',{repoUrl,apk});const installed=await engineFetch('/api/v1/extensions/installed');const installedList2=Array.isArray(installed)?installed:(installed.extensions||installed.items||[]);const registered=installedList2.find((x:any)=>[x.pkg,x.package,x.packageName].includes(pkg)||String(x.name||'')===String(src.name||''));if(!registered)throw Error('Miwayomi did not register the extension after install');if(Number(registered.anime??registered.sourceCount??0)<=0)throw Error((src.name||pkg)+' installed, but Miwayomi loaded 0 Anime sources from this extension.');localStorage.setItem('selectedAnimeSource',JSON.stringify(src));setSelectedAnimeSource(src);setAnimeNotice({ok:true,scope:'sources',text:t('{name} installed and ready.',{name:src.name||pkg})})}catch(e:any){setAnimeNotice({ok:false,scope:'sources',text:t('Could not install source:')+' '+e.message})}}; moveChapterRef.current=(d:number)=>{moveChapter(d)}
 const removeFromLibrary=(n:any):Removed=>{const position=library.findIndex(x=>x.id===n.id);const reading=lsGet('reading:'+n.id);const next=library.filter(x=>x.id!==n.id);setLibrary(next);saveLibrary(next);try{localStorage.removeItem('reading:'+n.id)}catch{}markRemoved(n.id,true);return{novel:n,position,reading}}
 const restoreToLibrary=(r:Removed)=>{setLibrary(prev=>{if(prev.some(x=>x.id===r.novel.id))return prev;const next=[...prev];next.splice(r.position<0?0:Math.min(r.position,next.length),0,r.novel);saveLibrary(next);return next});if(r.reading)lsSet('reading:'+r.novel.id,r.reading);markRemoved(r.novel.id,false)}
// Home-screen widget "Continue" (Android, WidgetPlugin.java): what is in progress,
// sent when it changes and when the app goes to the background; a tap opens it here.
const widgetLibs={books:library,anime:animeLibrary,series:seriesLibrary,movies:movieLibrary}
const widgetRef=useRef<{libs:any,go:(x:HomeItem)=>void}>({libs:widgetLibs,go:continueFromHome});widgetRef.current={libs:widgetLibs,go:continueFromHome}
useEffect(()=>{const W=(window as any).Capacitor?.Plugins?.Widget;if(!W?.update)return
 const idOf=(m:any)=>String(m?.id||m?.url||m?.name||'')
 const send=()=>{const top=continueItems(widgetRef.current.libs,1)[0];W.update(top?{title:top.name,sub:top.sub,kind:top.kind,id:idOf(top.item),cover:top.cover||''}:{title:'',sub:'',kind:'',id:'',cover:''}).catch(()=>{})}
 const open=(r:any)=>{if(!r?.kind)return;const x=continueItems(widgetRef.current.libs,50).find(i=>i.kind===r.kind&&idOf(i.item)===String(r.id));if(x){setHomeOpen(false);widgetRef.current.go(x)}}
 const hidden=()=>{if(document.visibilityState==='hidden')send()}
 send();W.take?.().then(open).catch(()=>{})
 const sub=W.addListener?.('open',open)
 document.addEventListener('visibilitychange',hidden)
 return()=>{document.removeEventListener('visibilitychange',hidden);Promise.resolve(sub).then((h:any)=>h?.remove?.())}},[])
useEffect(()=>{const W=(window as any).Capacitor?.Plugins?.Widget;if(!W?.update)return;const id=setTimeout(()=>{const top=continueItems(widgetRef.current.libs,1)[0];W.update(top?{title:top.name,sub:top.sub,kind:top.kind,id:String(top.item?.id||top.item?.url||top.item?.name||''),cover:top.cover||''}:{title:'',sub:'',kind:'',id:'',cover:''}).catch(()=>{})},1500);return()=>clearTimeout(id)},[library,animeLibrary,seriesLibrary,movieLibrary,page])
 // Settings › Sources (features/settings.tsx): the sources of each section, in one place. The three video
 // sections have the same parts: what to add (the packs of the section), my sources (updates, the
 // installed sources of the section), and Advanced (engine, Cloudflare, repositories and their catalogue).
 const catalogFor=(k:SourcesKind)=>animeSources.filter((x:any)=>k==='books'||sourceSections(String(x.name||x.pkg||'')).includes(k))
 const renderSources=(k:SourcesKind)=>k==='books'?<SourcesPage embedded plugins={plugins} ensurePlugins={ensurePlugins} onRefresh={load} refreshing={loading} error={error}/>
  :<><h2 className="sources-block">{t('Add sources')}</h2>{k==='anime'?<><section className="panel anime-pack"><div className="engine-row"><div><h2>{t('Recommended anime sources')}</h2><p>{t('Installs anime sources that worked in this week\'s check (One Piece, Naruto, Solo Leveling… and Chinese anime). Your other sources are not changed.')}</p></div><button className="primary" disabled={animeSourceLoading} onClick={installAnimePack}>{animeSourceLoading?t('Installing…'):t('Install the anime pack')}</button></div>{animeNotice&&animeNotice.scope==='pack'&&<div className={'anime-toast '+(animeNotice.ok?'ok':'error')}><NoticeText text={animeNotice.text}/><button aria-label={t('Dismiss')} onClick={()=>setAnimeNotice(null)}>×</button></div>}</section></>:<><section className="panel"><div className="engine-row"><div><h2>{t('Recommended source pack')}</h2><p>{t('Installs a selection of movie and series extensions in one click. Your anime sources are not changed.')}</p></div><button className="primary" disabled={animeSourceLoading} onClick={installMovieSeriesPack}>{animeSourceLoading?t('Installing…'):t('Install the pack')}</button></div><div className="engine-row"><div><h2><Icon name="globe" inline/>{t('Turkish series and films')}</h2><Help className="" text={t('Installs the sources that have Turkish series (Kuruluş Osman, Kara Sevda, Hudutsuz Sevda…): international sources with English subtitles, Arabic sites and a Turkish site. Add French or Arabic subtitles with 💬 Subtitles in the player.')}/></div><button className="primary" disabled={animeSourceLoading} onClick={installTurkishPack}>{animeSourceLoading?t('Installing…'):t('Install the Turkish pack')}</button></div>{animeNotice&&animeNotice.scope==='turkish'&&<div className={'anime-toast '+(animeNotice.ok?'ok':'error')}><NoticeText text={animeNotice.text}/><button aria-label={t('Dismiss')} onClick={()=>setAnimeNotice(null)}>×</button></div>}<div className="engine-row"><div><h2><Icon name="globe" inline/>{t('Arabic films and series')}</h2><Help className="" text={t('Installs the Arabic sites (Arab Seed, FaselHD, Tuktuk Cinema, Cimaleek, Egy Dead): Egyptian, Gulf and Maghreb films and series. Some are protected by Cloudflare: NovelReader gets through it by itself, which can take a few seconds the first time.')}/></div><button className="primary" disabled={animeSourceLoading} onClick={installArabicPack}>{animeSourceLoading?t('Installing…'):t('Install the Arabic pack')}</button></div>{animeNotice&&animeNotice.scope==='arabic'&&<div className={'anime-toast '+(animeNotice.ok?'ok':'error')}><NoticeText text={animeNotice.text}/><button aria-label={t('Dismiss')} onClick={()=>setAnimeNotice(null)}>×</button></div>}<TntvSetup/>{animeNotice&&animeNotice.scope==='moviepack'&&<div className={'anime-toast '+(animeNotice.ok?'ok':'error')}><NoticeText text={animeNotice.text}/>{!animeNotice.ok&&<ReportButton context={animeNotice.text}/>}<button aria-label={t('Dismiss')} onClick={()=>setAnimeNotice(null)}>×</button></div>}</section></>}<h2 className="sources-block">{t('My sources')}</h2><SetAsideNotice section={k}/><ExtensionUpdates/><VideoSourceHealth section={k}/><SourcesAdvanced><section className={'panel anime-status '+(animeEngine?.online?'engine-online':animeEngine?'engine-offline':'')}><div className="engine-row"><div><h2>{t('Video engine')}</h2><p>{animeEngine==null?t('Not checked yet'):animeEngine.online?'✓ '+t('Engine running'):'✕ '+t('Engine offline')+' — '+animeEngine.baseUrl}</p></div><button onClick={async()=>setAnimeEngine(await window.novelReader.miwayomiStatus())}>{t('Check engine')}</button></div></section><CloudflarePanel/><section className="panel"><div className="engine-row"><div><h2>{t('Extension repositories')}</h2><p>{t('Enabled repositories are merged into one source catalogue.')}</p></div><button className="primary" disabled={animeSourceLoading} onClick={async()=>{setAnimeSourceLoading(true);setAnimeNotice(null);try{const repos=animeRepos.filter((x:any)=>x.enabled&&x.url);if(!repos.length)throw Error(t('Enable at least one repository'));await engineFetch('/api/v1/extensions/repos','POST',{repos:repos.map((x:any)=>x.url)});const settled=await Promise.allSettled(repos.map(async(repo:any)=>{const r=await fetch(repo.url);if(!r.ok)throw Error(repo.name+' HTTP '+r.status);const data=await r.json();const list=Array.isArray(data)?data:(data.extensions||data.plugins||data.items||[]);return list.map((x:any)=>({...x,repoUrl:repo.url,repoName:repo.name}))}));const blocked=/hentai|jav|missav|xvideos|xnxx|myreadingmanga|debrid|nyaa|jable/i;const merged=settled.flatMap((r:any)=>r.status==='fulfilled'?r.value:[]).filter((x:any)=>!blocked.test(String(x.name||x.pkg||'')));const seen=new Set<string>();setAnimeSources(merged.filter((x:any)=>{const k=String(x.pkg||x.package||x.packageName||x.name||'').toLowerCase();if(!k||seen.has(k))return false;seen.add(k);return true}));const failed=settled.filter((r:any)=>r.status==='rejected').length;setAnimeNotice({ok:true,scope:'sources',text:t('Loaded {n} extensions from {repos} repositories.',{n:merged.length,repos:repos.length})+(failed?' '+plural(failed,'{n} repository failed.','{n} repositories failed.'):'')})}catch(e:any){setAnimeNotice({ok:false,scope:'sources',text:e.message})}finally{setAnimeSourceLoading(false)}}}>{animeSourceLoading?t('Loading…'):t('Load all sources')}</button></div><div className="repo-list">{animeRepos.map((r:any,i:number)=><div className="repo-row" key={r.url+i}><label><input type="checkbox" checked={!!r.enabled} onChange={e=>{const next=animeRepos.map((x:any,j:number)=>j===i?{...x,enabled:e.target.checked}:x);setAnimeRepos(next);localStorage.setItem('animeRepos',JSON.stringify(next))}}/><span><b>{r.name}</b><small>{r.url}</small>{KNOWN_REPOS.includes(String(r.url))?(repoNote(String(r.url))&&<em className="repo-note">{repoNote(String(r.url))}</em>):<em className="repo-custom">{t('Added by you · not checked by NovelReader')}</em>}</span></label><button className="removebtn" onClick={()=>{const next=animeRepos.filter((_:any,j:number)=>j!==i);setAnimeRepos(next);localStorage.setItem('animeRepos',JSON.stringify(next))}}>{t('Remove')}</button></div>)}</div><div className="repo-add"><input className="repo-input" placeholder={t('Repository URL (index.min.json)')} aria-label={t('Repository URL (index.min.json)')} value={animeRepoUrl} onChange={e=>{setAnimeRepoUrl(e.target.value);setRepoAsk('')}}/><button onClick={()=>{const url=animeRepoUrl.trim();if(!url||animeRepos.some((r:any)=>r.url===url))return
   // (Only an https address of a repository index; one NovelReader does not know is added only once the person agrees.)
   if(!/^https:\/\/[^\s/?#]+\/\S+\.json(\?\S*)?$/i.test(url)){setRepoAsk('bad');return}
   if(!KNOWN_REPOS.includes(url)){setRepoAsk(url);return}
   addRepo(url)}}>{t('Add repository')}</button></div>
  {repoAsk==='bad'&&<div className="anime-toast error" role="alert"><span>{t('This is not the address of a repository: it starts with https:// and ends with .json.')}</span></div>}
  {repoAsk&&repoAsk!=='bad'&&<div className="repo-consent" role="alertdialog" aria-label={t('A repository NovelReader does not know')}><p><b>{t('A repository NovelReader does not know')}</b></p><p>{t('Its extensions are programs that run on this device, in the video engine, with access to the internet. NovelReader has not checked them: add it only if you trust where it comes from.')}</p><code>{repoAsk}</code><div className="libraryactions"><button className="danger" onClick={()=>{addRepo(repoAsk);setRepoAsk('')}}>{t('I trust it, add it')}</button><button onClick={()=>setRepoAsk('')}>{t('Cancel')}</button></div></div>}{catalogFor(k).length>0&&<><div className="source-catalog-head"><p>{plural(catalogFor(k).length,'{n} compatible extension','{n} compatible extensions')}</p><input className="repo-input" placeholder={t('Filter sources…')} value={animeCatalogFilter} onChange={e=>setAnimeCatalogFilter(e.target.value)}/></div><LangBar choice={catalogLangs} noun="catalog"/><div className="anime-source-list">{catalogFor(k).filter((x:any)=>catalogLangs.fits(x)).filter((x:any)=>{const q=animeCatalogFilter.toLowerCase();return !q||String(x.name||x.pkg||'').toLowerCase().includes(q)||String(x.lang||'').toLowerCase().includes(q)||String(x.repoName||'').toLowerCase().includes(q)}).slice(0,160).map((x:any,i:number)=><button className="anime-source-chip" key={(x.pkg||x.name||'source')+i} onClick={()=>installAnimeSource(x)} title={t('Repository: {name}',{name:x.repoName||t('Custom repository')})}>{(()=>{const sc=scanFor(String(x.pkg||x.name||''));return sc?<span className={'scan-badge '+sc.state} title={t('Weekly check: {state}',{state:sc.state==='ok'?t('plays videos'):sc.state==='partial'?t('partly works'):t('not responding')})+(sc.detail?' — '+sc.detail:'')}>{sc.state==='ok'?'✓':sc.state==='partial'?'~':'✗'}</span>:null})()}{x.name||x.pkg}{x.lang?' · '+x.lang:''}<small>{x.repoName?' · '+x.repoName:''}</small></button>)}</div></>}{animeNotice&&animeNotice.scope==='sources'&&<div className={'anime-toast '+(animeNotice.ok?'ok':'error')}><NoticeText text={animeNotice.text}/>{!animeNotice.ok&&<ReportButton context={animeNotice.text}/>}<button aria-label={t('Dismiss')} onClick={()=>setAnimeNotice(null)}>×</button></div>}</section>{onIos()&&<PcLinkSettings/>}</SourcesAdvanced></>
 return <div className={"app"+(collapsed?" collapsed":"")+(phone?" phone":"")+(phone&&page==='reader'?" immersive":"")+(phone&&musicOn&&page!=='reader'?" has-music":"")}><PinHost/><WhatsNew/>{bookImport.inputEl}{bookImport.dragging&&<DropOverlay/>}<ImportToast status={bookImport.status} onOpen={openBook} onDismiss={bookImport.dismiss}/>{newEps&&<div className="anime-toast ok new-eps-toast" role="status"><span><b>{plural(newEps.found,'{n} title has new episodes.','{n} titles have new episodes.')}</b> {newEps.names.filter(Boolean).slice(0,3).join(', ')+(newEps.names.length>3?'…':'')}</span><div><button className="primary" onClick={()=>{newEps.onClick();setNewEps(null)}}>{t('See')}</button><button className="iconbtn" aria-label={t('Close')} onClick={()=>setNewEps(null)}>×</button></div></div>}{phone?<MobileNav mode={mode} page={page} onMode={switchMode} onPage={setPage} onHome={()=>setHomeOpen(true)} onSearch={()=>setQsOpen(true)} onLists={()=>setPage('lists')} extra={<>{mode!=='books'&&mode!=='music'&&<WatchPartyButton/>}<ProfileSwitcher collapsed={false} onManage={()=>openSettings('profiles')}/></>}/>:<Sidebar mode={mode} page={page} collapsed={collapsed} onMode={switchMode} onPage={setPage} onHome={()=>setHomeOpen(true)} onToggle={toggleSidebar} onHelp={()=>setShowKeys(true)} onSearch={()=>setQsOpen(true)} onLists={()=>setPage('lists')} extra={<><MusicMini/>{mode!=='books'&&mode!=='music'&&<WatchPartyButton/>}<ProfileSwitcher collapsed={collapsed} onManage={()=>openSettings('profiles')}/></>}/>}{incoming&&<div className="incoming-toast" role="alertdialog" aria-label={t('Sent from your PC')}><span><small>{t('Sent from your PC')}</small><b>{incoming.name}</b>{incoming.sub&&<em>{incoming.sub}</em>}</span><button className="primary" onClick={openIncoming}>{t('Continue')}</button><button onClick={()=>setIncoming(null)} aria-label={t('Close')}>×</button></div>}{homeOpen&&<HomePanel libs={{books:library,anime:animeLibrary,series:seriesLibrary,movies:movieLibrary}} onClose={()=>setHomeOpen(false)} onContinue={continueFromHome} onOpen={openFromHome} onHistory={()=>setPage('history')}/>}{qsOpen&&<QuickSearch libs={{books:library,anime:animeLibrary,series:seriesLibrary,movies:movieLibrary}} onClose={()=>setQsOpen(false)} onOpen={(kind:QuickKind,item:any)=>{if(kind==='books'){switchMode('books');setSelectedNovel(item);setChapterFilter('');setPage('novel')}else if(kind==='anime'){switchMode('anime');openAnime(item)}else if(kind==='series'){switchMode('series');openSeries(item)}else{switchMode('movies');openMovie(item)}}} mode={(mode==='music'?'books':mode) as QuickKind} onSearchSources={(kind:QuickKind,q:string)=>{if(q)sessionStorage.setItem('autoSearch',kind);const keep=!q;if(kind==='books'){if(!keep)setNovelQuery(q);switchMode('books');setPage('search')}else if(kind==='anime'){if(!keep)setAnimeQuery(q);switchMode('anime');setPage('animeSearch')}else if(kind==='series'){if(!keep)setSeriesQuery(q);switchMode('series');setPage('seriesSearch')}else{if(!keep)setMovieQuery(q);switchMode('movies');setPage('movieSearch')}}}/>}<WatchPartyBridge current={partyCurrent} open={partyOpen}/><PartyTheater/><WatchPartyPanel/><PartyOverlay/><PartyCams/><main id="main">{<><UpdateBanner status={updateStatus}/><PartyReturn/><EngineBoxNotice/><ResumeElsewhere libs={{books:library,anime:animeLibrary,series:seriesLibrary,movies:movieLibrary}} onResume={x=>{setHomeOpen(false);continueFromHome(x)}}/><ErrorBoundary resetKey={mode+':'+page} onHome={()=>{setModeState('books');lsSet('mode','books');setPageState('library')}}>
 {page==='movies'&&<><ExtUpdateBanner onOpen={()=>openSources('movies')}/><MediaLibrary kind="Movie" items={movieLibrary} onChange={setMovieLibrary} onResumeIntent={(a:any,url:string,next?:boolean)=>setPendingResume({id:String(a.id||a.url||a.name),url,next})} onSearch={()=>setPage('movieSearch')} onOpen={openMovie} loading={movieLoading}/>{animeNotice&&animeNotice.scope==='library'&&<div className={'anime-toast '+(animeNotice.ok?'ok':'error')}><NoticeText text={animeNotice.text}/>{!animeNotice.ok&&<ReportButton context={animeNotice.text}/>}<button aria-label={t('Dismiss')} onClick={()=>setAnimeNotice(null)}>×</button></div>}</>}
 {(page==='movieDetail'||keptDetail==='movieDetail')&&selectedMovie&&(()=>{const eps=orderedEpisodes(selectedMovie.episodes||[]),ep=eps[0];return <div className={'media-detail-page'+(page!=='movieDetail'?' party-mini':'')}>{page!=='movieDetail'&&<PartyMiniBar title={String(selectedMovie.name||selectedMovie.title||'')+(selectedEpisode?' · '+String(selectedEpisode.name||selectedEpisode.title||''):'')} onExpand={expandMini} onClose={closeMini}/>}<header className="series-detail-head"><button className="backbtn" onClick={()=>{if(inMediaLib('movie',selectedMovie)||!goBack())setPage('movies')}}>{'← '+(inMediaLib('movie',selectedMovie)?t('Movie Library'):t('Back'))}</button>{!inMediaLib('movie',selectedMovie)&&<div className="preview-bar" role="status"><span>{t('Not in your library: you can watch it as it is.')}</span><button className="primary" onClick={()=>addFromPage('movie')}>{'＋ '+t('Add to library')}</button></div>}{switchNote&&<p className="switch-note" role="status">{switchNote}</p>}<SourcePicker kind="Movie" item={selectedMovie} onPick={alt=>pickSource('movie',selectedMovie,alt)} onFound={f=>addAlternates('movie',selectedMovie,f)}/>{(()=>{const h=selectedEpisode||playBlocked(selectedMovie,'movies')?null:heroEpisode(selectedMovie,'movies');return h&&<EpisodeAudio media={selectedMovie} kind="movie" ep={h.ep} label={h.label}/>})()}</header><MediaHero item={selectedMovie} kicker={t('MOVIE')} subtitle={selectedMovie.sourceName||t('Video source')} actions={<>{ep&&<>{!selectedVideo&&<button className="primary" disabled={animeVideoLoading} onClick={()=>playAnimeEpisode(ep,selectedMovie)}>{'▶ '+t('Play movie')}</button>}<EpisodeDownload wide kind="movie" media={selectedMovie} ep={ep} index={0} list={downloads} onError={dlError}/></>}<AddToListButton item={itemFromMedia('movie',selectedMovie)}/></>}/><MediaFacts item={selectedMovie}/><TitleExtras kind="Movie" item={selectedMovie}/>{(animeVideoLoading||selectedVideo||!ep||(animeNotice&&animeNotice.scope==='detail'))&&<section className="panel media-player-top"><div className="media-player-title"><div><span className="media-kicker">{t('PLAYER')}</span><h2>{selectedMovie.name||selectedMovie.title}</h2></div></div>{animeVideoLoading?<p className="player-loading"><span className="spinner"/> {animeNotice&&animeNotice.scope==='player'?animeNotice.text:t('Extracting video streams…')}</p>:selectedVideo?<AnimeVideo key={selectedVideo.streamUrl} video={selectedVideo} variants={animeVideos} onVariant={pickVariant} pending={serversPending} info={subInfo('movie',selectedMovie)} onWrongAudio={wrongAudio(selectedMovie)} titleId={titleKeyOf(selectedMovie)} onPlaying={()=>rememberServer(selectedMovie,selectedVideo)} mediaKey={'movie:'+(selectedMovie.id||selectedMovie.url||selectedMovie.name)} onUnsupported={nextVariant}/>:ep?null:selectedMovie.loadError?<div className="anime-toast error"><NoticeText text={t('Could not load the movie:')+' '+selectedMovie.loadError}/></div>:<p>{t('This source did not return a playable movie entry.')}</p>}{animeNotice&&animeNotice.scope==='detail'&&<div className={'anime-toast '+(animeNotice.ok?'ok':'error')}><NoticeText text={animeNotice.text}/>{animeNotice.action&&<button className="notice-action" onClick={animeNotice.action.run}>{animeNotice.action.label}</button>}{!animeNotice.ok&&<ReportButton context={animeNotice.text}/>}<button aria-label={t('Dismiss')} onClick={()=>setAnimeNotice(null)}>×</button></div>}</section>}{page==='movieDetail'&&<MoreLikeThis kind="Movie" item={selectedMovie} library={movieLibrary} onOpen={openMovie} onFind={(q:string)=>{setMovieQuery(q);sessionStorage.setItem('autoSearch','movies');setPage('movieSearch')}}/>}</div>})()}
 {page==='movieDiscover'&&<MediaDiscover kind="Movie" onSources={()=>openSources('movies')} onWatch={(a:any)=>watchMedia('movie',a)} onFind={(q:string)=>{setMovieQuery(q);sessionStorage.setItem('autoSearch','movies');setPage('movieSearch')}} library={movieLibrary} onAdd={addMovie} onLibrary={()=>setPage('movies')}/>}
 {page==='movieSearch'&&<MediaSearch kind="Movie" onWatch={(a:any)=>watchMedia('movie',a)} query={movieQuery} setQuery={setMovieQuery} library={movieLibrary} onAdd={addMovie} onSources={()=>openSources('movies')}/>}
 {page==='series'&&<><ExtUpdateBanner onOpen={()=>openSources('series')}/><MediaLibrary kind="Series" items={seriesLibrary} onChange={setSeriesLibrary} onResumeIntent={(a:any,url:string,next?:boolean)=>setPendingResume({id:String(a.id||a.url||a.name),url,next})} onSearch={()=>setPage('seriesSearch')} onOpen={openSeries} loading={seriesLoading}/>{animeNotice&&animeNotice.scope==='library'&&<div className={'anime-toast '+(animeNotice.ok?'ok':'error')}><NoticeText text={animeNotice.text}/>{!animeNotice.ok&&<ReportButton context={animeNotice.text}/>}<button aria-label={t('Dismiss')} onClick={()=>setAnimeNotice(null)}>×</button></div>}</>}
 {(page==='seriesDetail'||keptDetail==='seriesDetail')&&selectedSeries&&(()=>{const eps=orderedEpisodes(selectedSeries.episodes||[]),idx=selectedEpisode?eps.indexOf(selectedEpisode):-1,prev=idx>0?()=>{setSelectedAnime({...selectedSeries,sourceId:selectedSeries.sourceId,url:selectedSeries.url||selectedSeries.path});playAnimeEpisode(eps[idx-1],selectedSeries)}:undefined,next=idx>=0&&idx<eps.length-1?()=>{setSelectedAnime({...selectedSeries,sourceId:selectedSeries.sourceId,url:selectedSeries.url||selectedSeries.path});playAnimeEpisode(eps[idx+1],selectedSeries)}:undefined;return <div className={'media-detail-page'+(page!=='seriesDetail'?' party-mini':'')}>{page!=='seriesDetail'&&<PartyMiniBar title={String(selectedSeries.name||selectedSeries.title||'')+(selectedEpisode?' · '+String(selectedEpisode.name||selectedEpisode.title||''):'')} onExpand={expandMini} onClose={closeMini}/>}<header className="series-detail-head"><button className="backbtn" onClick={()=>{if(inMediaLib('series',selectedSeries)||!goBack())setPage('series')}}>{'← '+(inMediaLib('series',selectedSeries)?t('Series Library'):t('Back'))}</button>{!inMediaLib('series',selectedSeries)&&<div className="preview-bar" role="status"><span>{t('Not in your library: you can watch it as it is.')}</span><button className="primary" onClick={()=>addFromPage('series')}>{'＋ '+t('Add to library')}</button></div>}{switchNote&&<p className="switch-note" role="status">{switchNote}</p>}<SourcePicker kind="Series" item={selectedSeries} onPick={alt=>pickSource('series',selectedSeries,alt)} onFound={f=>addAlternates('series',selectedSeries,f)}/>{(()=>{const h=selectedEpisode||playBlocked(selectedSeries,'series')?null:heroEpisode(selectedSeries,'series');return h&&<EpisodeAudio media={selectedSeries} kind="series" ep={h.ep} label={h.label}/>})()}</header><NextAiring kind="series" item={selectedSeries}/>{(()=>{const li=lastEpisodeIndex(selectedSeries,eps),ct=continueTarget('series:',selectedSeries,eps),target=eps[ct.index];return <MediaHero item={selectedSeries} kicker={t('SERIES')} subtitle={(selectedSeries.sourceName||t('Video source'))+' · '+plural(eps.length,'{n} episode','{n} episodes')} progress={eps.length?(li+1)/eps.length*100:undefined} note={li>=0?t('Last watched: episode {n} of {total}',{n:eps.some((e:any)=>seasonNo(e)!==seasonNo(eps[0]))?li+1:episodeNo(eps[li],li+1),total:eps.length}):t('Not started')} actions={<>{ct.kind==='done'?<NextSeasonButton name={selectedSeries.name||selectedSeries.title} eps={eps} onSearch={q=>{setSeriesQuery(q);sessionStorage.setItem('autoSearch','series');setPage('seriesSearch')}}/>:target?<button className="primary" disabled={animeVideoLoading} onClick={()=>{if(alreadyOn(target))return;setSelectedAnime({...selectedSeries,sourceId:selectedSeries.sourceId,url:selectedSeries.url||selectedSeries.path});playAnimeEpisode(target,selectedSeries)}}>{continueLabel(ct.kind,episodeNo(target,ct.index+1))}</button>:null}<AddToListButton item={itemFromMedia('series',selectedSeries)}/></>}/>})()}<MediaFacts item={selectedSeries}/><TitleExtras kind="Series" item={selectedSeries}/>{selectedEpisode&&<section className="panel media-player-top"><div className="media-player-title"><div><span className="media-kicker">{t('NOW PLAYING')}</span><h2><span className="media-fs-name">{(selectedSeries.name||selectedSeries.title||'')+' · '}</span>{selectedEpisode.name||selectedEpisode.title||'Episode'}</h2></div>{idx>=0&&<small>{t('Episode')} {episodeNo(selectedEpisode,idx+1)} · {idx+1} / {eps.length}</small>}</div>{animeVideoLoading?<p className="player-loading"><span className="spinner"/> {animeNotice&&animeNotice.scope==='player'?animeNotice.text:t('Extracting video streams…')}</p>:selectedVideo?<AnimeVideo key={selectedVideo.streamUrl} video={selectedVideo} variants={animeVideos} onVariant={pickVariant} pending={serversPending} info={subInfo('series',selectedSeries)} onWrongAudio={wrongAudio(selectedSeries)} titleId={titleKeyOf(selectedSeries)} onUnsupported={nextVariant} onPlaying={()=>rememberServer(selectedSeries,selectedVideo)} mediaKey={'series:'+(selectedSeries.id||selectedSeries.url||selectedSeries.name)+':'+(selectedEpisode.url||selectedEpisode.path||selectedEpisode.number||idx)} onPrev={prev} onNext={next}/>:(animeNotice&&!animeNotice.ok&&animeNotice.scope==='detail'?<div className="anime-toast error"><NoticeText text={animeNotice.text}/>{<ReportButton context={animeNotice.text}/>}</div>:<p>{t('Select an episode below to start watching.')}</p>)}</section>}<section className="panel media-episodes"><div className="episode-heading"><div><h2>{t('Episodes')}</h2><p>{t('Oldest to newest')}</p></div><span>{plural(eps.length,'{n} episode','{n} episodes')}</span></div>{!eps.length?<p>{t('No episodes returned by this source.')}</p>:<><BatchDownload kind="series" media={selectedSeries} eps={eps} list={downloads} onError={dlError}/><EpisodeGrid eps={eps} prefix="series:" title={{kind:'Series',item:selectedSeries}} mediaId={String(selectedSeries.id||selectedSeries.url||selectedSeries.name)} selected={selectedEpisode} onHint={(ep:any)=>prefetchEpisodeLinks(String(selectedSeries.sourceId||''),ep,selectedSeries)} renderExtra={(ep:any,i:number)=><EpisodeDownload kind="series" media={selectedSeries} ep={ep} index={i} list={downloads} onError={dlError}/>} onPlay={(ep:any)=>{if(alreadyOn(ep))return;setSelectedAnime({...selectedSeries,sourceId:selectedSeries.sourceId,url:selectedSeries.url||selectedSeries.path});playAnimeEpisode(ep,selectedSeries)}}/></>}{/* (Errors are shown in the player; what went well here: "playing from another source".) */}{animeNotice&&animeNotice.ok&&animeNotice.scope==='detail'&&<div className="anime-toast ok"><NoticeText text={animeNotice.text}/>{animeNotice.action&&<button className="notice-action" onClick={animeNotice.action.run}>{animeNotice.action.label}</button>}<button aria-label={t('Dismiss')} onClick={()=>setAnimeNotice(null)}>×</button></div>}</section>{page==='seriesDetail'&&<MoreLikeThis kind="Series" item={selectedSeries} library={seriesLibrary} onOpen={openSeries} onFind={(q:string)=>{setSeriesQuery(q);sessionStorage.setItem('autoSearch','series');setPage('seriesSearch')}}/>}</div>})()}
 {page==='seriesDiscover'&&<MediaDiscover kind="Series" onSources={()=>openSources('series')} onWatch={(a:any)=>watchMedia('series',a)} onFind={(q:string)=>{setSeriesQuery(q);sessionStorage.setItem('autoSearch','series');setPage('seriesSearch')}} library={seriesLibrary} onAdd={addSeries} onLibrary={()=>setPage('series')}/>}
 {page==='seriesSearch'&&<MediaSearch kind="Series" onWatch={(a:any)=>watchMedia('series',a)} query={seriesQuery} setQuery={setSeriesQuery} library={seriesLibrary} onAdd={addSeries} onSources={()=>openSources('series')}/>}
 {page==='library'&&<NovelLibrary library={library} updates={updateState} onCheckUpdates={checkUpdates} onShelf={setShelfOf} onMove={(n:any)=>setMoveOf(n)} onOpen={(n:any)=>{clearNew(n);if(n.shelf==='plan')setShelfOf(n,'reading');if(!readingOf(n.id)&&n.chapters?.length){setSelectedNovel(n);setChapterFilter('');openChapter(n,n.chapters[0],0)}else resumeNovel(n)}} onDetails={(n:any)=>{clearNew(n);setSelectedNovel(n);setChapterFilter('');setPage('novel')}} onRemove={removeFromLibrary} onRestore={restoreToLibrary} onSearch={()=>setPage('search')} onImport={bookImport.pick}/>}
 {sharedOpening&&<div className="anime-toast search-toast shared-opening" role="status"><span className="spinner" aria-hidden="true"/><span>{t('Opening “{name}”…',{name:sharedOpening})}</span></div>}
 {page==='reader'&&trProgress&&<div className="anime-toast search-toast translate-progress" role="status"><span>{trProgress.phase==='download'?t('Downloading the offline translator… {done} / {total}',{done:megabytes(trProgress.done),total:megabytes(trProgress.total)}):t('Translating on this device… {n}%',{n:Math.round(100*trProgress.done/Math.max(1,trProgress.total))})}</span><progress max={trProgress.total} value={trProgress.done}/></div>}
 {page==='reader'&&trNote&&!error&&<div className="anime-toast ok search-toast translate-note" role="status"><span>{trNote}</span><button aria-label={t('Dismiss')} onClick={()=>setTrNote('')}>×</button></div>}
 {(page==='novel'||page==='reader'||page==='library')&&error&&<div className="anime-toast error search-toast book-toast" role="alert"><NoticeText text={error}/>{page==='reader'&&trOffer&&<button className="translate-offline-offer" onClick={()=>{clearTimeout(trRetry.current.timer);doTranslate(trOffer.lang,{offline:true})}}>{t('Translate offline (downloads {size}, once)',{size:megabytes(trOffer.size)})}</button>}{(checkOffer||moveOffer)&&<div className="toast-offers">{checkOffer&&<button className="translate-offline-offer site-check-offer" onClick={passSiteCheck}>{t('Pass the site check')}</button>}{moveOffer&&<button className="translate-offline-offer move-offer" onClick={()=>{const o=moveOffer;setMoveOffer(null);setCheckOffer(null);setError('');moveThen.current=o.index;setMoveOf(o.novel)}}>{t('Change source')}</button>}</div>}<button aria-label={t('Dismiss')} onClick={()=>{setError('');setTrOffer(null);setCheckOffer(null);setMoveOffer(null)}}>×</button></div>}
 {moved&&<div className="anime-toast ok search-toast move-toast" role="status"><span>{moved.text}</span><div><button className="undo-btn" onClick={()=>{moved.undo();setMoved(null)}}>{t('Undo')}</button><button aria-label={t('Dismiss')} onClick={()=>{moved.done();setMoved(null)}}>×</button></div></div>}
 {moveOf&&<MoveSource novel={moveOf} plugins={activePlugins} ensurePlugins={ensureActivePlugins} onCheck={checkMove} onMove={async(h,d)=>{const item=await moveNovel(moveOf,h,d),then=moveThen.current;moveThen.current=null
  // (Moved from a chapter that did not load: that chapter, there.)
  if(item&&then!=null){const l=landing(moveOf.chapters||[],then,item.chapters||[]),c=item.chapters?.[l.index];if(c)openChapter(item,c,l.index)}}} onClose={()=>{moveThen.current=null;setMoveOf(null)}}/>}
{page==='novel'&&selectedNovel&&<NovelDetail onShowNotes={()=>{setNotesNovel(selectedNovel.id);setPage('notes')}} novel={selectedNovel} filter={chapterFilter} setFilter={setChapterFilter} loading={readerLoading} onAdd={library.some(x=>x.id===selectedNovel.id)?undefined:addPreviewNovel} onOpenAt={(c:any,i:number,at:{q:string,n:number})=>{pendingFind.current=at;pendingScrollRef.current=0;pendingAnchorRef.current=null;openChapter(selectedNovel,c,i)}} onMove={library.some(x=>x.id===selectedNovel.id)&&!isLocalBook(selectedNovel)?()=>setMoveOf(library.find(x=>x.id===selectedNovel.id)):undefined} onOpenFile={bookImport.pick} backLabel={library.some(x=>x.id===selectedNovel.id)?undefined:t('Back')} onBack={()=>{const prev=navStack.current[navStack.current.length-1];if(library.some(x=>x.id===selectedNovel.id)){if(prev?.page==='library')goBack();else setPage('library')}else if(!goBack())setPage('library')}} onOpenChapter={(c,i)=>openChapter(selectedNovel,c,i)} onContinue={()=>resumeNovel(selectedNovel)}/>}
 {page==='reader'&&reader&&(()=>{const total=reader.novel.chapters.length,title=reader.chapter.name||reader.chapter.title||t('Chapter {n}',{n:reader.index+1}),first=reader.index===0,last=reader.index>=total-1
 return <section className={'readerpage rtheme-'+readerPrefs.theme+(comic?' comic-mode comic-'+comicPrefs.mode:'')+(pagedOn?' flow-pages':'')} style={{'--r-size':readerPrefs.size+'px','--r-leading':String(readerPrefs.leading),'--r-width':READER_WIDTHS[readerPrefs.width],'--r-font':readerFont(readerPrefs)} as React.CSSProperties}>
  <div className={'readerbar'+(barHidden?' hidden':'')}>
   <button className="backbtn" onClick={()=>setPage('novel')}>← {t('Chapters')}</button>
   <div className="readerbar-title"><b>{reader.novel.name}</b><small>{title}</small></div>
   <div className="readertools">{!comic&&<><BookmarkButton rootRef={readerArticleRef} ctx={{novelId:reader.novel.id,novelName:reader.novel.name,chapterPath:reader.chapter.path||reader.chapter.url,chapterIndex:reader.index,chapterTitle:title}}/><button className={'themebtn tts-toggle'+(ttsOpen?' on':'')} aria-pressed={ttsOpen} title={t('Read aloud')} aria-label={t('Read aloud')} onClick={()=>setTtsOpen(o=>!o)}><Icon name="volume"/></button><TranslateControl novelId={reader.novel.id} active={!!trans&&trans.key===trKey} busy={transBusy} onTranslate={doTranslate} onOriginal={()=>setTrans(null)}/><button className="themebtn find-toggle" title={t('Find in chapter…')+' (Ctrl+F)'} aria-label={t('Find in chapter…')} onClick={()=>setFindOpen(o=>!o)}><Icon name="search"/></button></>}{!comic&&!pagedOn&&<button className={'themebtn autoscroll-toggle'+(autoOn?' on':'')} aria-pressed={autoOn} title={t('Scroll by itself')} aria-label={t('Scroll by itself')} onClick={()=>setAutoOn(o=>!o)}><Icon name="autoscroll"/></button>}<span className="readerpos" title={t('Chapter position')}>{reader.index+1} / {total}</span><button className="themebtn readersettings-btn" aria-expanded={readerSettingsOpen} title={t('Reading settings')} onClick={()=>setReaderSettingsOpen(o=>!o)}>Aa</button></div>
   <div className="readprogress" aria-hidden="true"><span style={{width:(readProgress*100).toFixed(1)+'%'}}/></div>
   {readerSettingsOpen&&(comic?<ComicSettings prefs={comicPrefs} onChange={updateComicPrefs} theme={readerPrefs.theme} onTheme={th=>updateReaderPrefs({theme:th})} reader={readerPrefs} onReader={updateReaderPrefs} onClose={()=>setReaderSettingsOpen(false)}/>:<ReaderSettings arabic={/[\u0600-\u06ff]/.test(String(reader?.content||'').slice(0,20000))} prefs={readerPrefs} onChange={updateReaderPrefs} onAutoScroll={()=>{setReaderSettingsOpen(false);setAutoOn(true)}} onClose={()=>setReaderSettingsOpen(false)}/>)}
   {findOpen&&<FindBar key={findKey} initial={findInitial} rootRef={readerArticleRef} chapterKey={reader.novel.id+':'+reader.index} onClose={()=>{setFindOpen(false);setFindInitial(undefined)}}/>}
  </div>
  {comic&&<ComicReader pages={comic} source={reader.novel.source} novelId={String(reader.novel.id)} chapterKey={reader.novel.id+':'+reader.index} start={comicStartRef.current?.key===reader.novel.id+':'+reader.index?comicStartRef.current.start:null} prefs={comicPrefs} onPrefs={updateComicPrefs} onProgress={saveComicPlace} hasNext={!last} hasPrev={!first} onNext={()=>moveChapter(1)} onPrev={()=>{comicStartRef.current={key:reader.novel.id+':'+(reader.index-1),start:'end'};moveChapter(-1)}} nextPages={nextComicPages} onToggleBars={()=>setReaderBarHidden(h=>!h)}/>}
  {!comic&&<article className={'readercontent'+(trans&&trans.key===trKey?' translated':'')} ref={readerArticleRef}><h1>{title}</h1>{trans&&trans.key===trKey?<div lang={translateTarget()} dangerouslySetInnerHTML={chapterHtml(trans.html)} />:<div dangerouslySetInnerHTML={chapterHtml(reader.content)} />}</article>}
  {!comic&&!(trans&&trans.key===trKey)&&<><ChapterHighlights rootRef={readerArticleRef} novelId={reader.novel.id} chapterPath={reader.chapter.path||reader.chapter.url} contentKey={reader.novel.id+':'+reader.index}/><SelectionToolbar rootRef={readerArticleRef} ctx={{novelId:reader.novel.id,novelName:reader.novel.name,chapterPath:reader.chapter.path||reader.chapter.url,chapterIndex:reader.index,chapterTitle:title}}/></>}
  {ttsOpen&&!comic&&<ReaderTTS rootRef={readerArticleRef} chapterKey={reader.novel.id+':'+reader.index} hasNext={!last} onNext={()=>moveChapter(1)} onClose={()=>setTtsOpen(false)}/>}
  {pagedOn&&<PageFooter page={paging.page} pages={paging.pages} rtl={paging.rtl} onGo={paging.go} onShow={paging.show} atEnd={readerLast&&paging.page>=paging.pages-1} noteTick={endNote}/>}
  {autoOn&&!pagedOn&&!comic&&<AutoScroll chapterKey={trKey} speed={readerPrefs.autoSpeed} onSpeed={n=>updateReaderPrefs({autoSpeed:n})} hasNext={!last} onNext={()=>moveChapter(1)} onClose={()=>setAutoOn(false)}/>}
  {!(comic&&comicPrefs.mode==='pages')&&!pagedOn&&<><div className="readerend"><small>{t('End of chapter {n} of {total}',{n:reader.index+1,total})}</small></div>
  <div className="readernav"><button disabled={first||readerLoading} onClick={()=>moveChapter(-1)}>← {t('Previous')}</button><button className="readernext" disabled={last||readerLoading} onClick={()=>moveChapter(1)}>{readerLoading?t('Loading…'):last?t('Last chapter'):t('Next chapter')+' →'}</button></div></>}
 </section>})()}
 {page==='animeDiscover'&&<MediaDiscover kind="Anime" onSources={()=>openSources('anime')} onWatch={(a:any)=>watchMedia('anime',a)} onFind={(q:string)=>{setAnimeQuery(q);sessionStorage.setItem('autoSearch','anime');setPage('animeSearch')}} library={animeLibrary} onAdd={addAnime} onLibrary={()=>setPage('anime')}/>}
 {page==='animeSearch'&&<MediaSearch kind="Anime" onWatch={(a:any)=>watchMedia('anime',a)} query={animeQuery} setQuery={setAnimeQuery} library={animeLibrary} onAdd={addAnime} onSources={()=>openSources('anime')}/>}
 {page==='anime'&&<><ExtUpdateBanner onOpen={()=>openSources('anime')}/><MediaLibrary kind="Anime" items={animeLibrary} onChange={setAnimeLibrary} onResumeIntent={(a:any,url:string,next?:boolean)=>setPendingResume({id:String(a.id||a.url||a.name),url,next})} onSearch={()=>setPage('animeSearch')} onOpen={openAnime} loading={animeDetailLoading}/>{animeNotice&&animeNotice.scope==='library'&&<div className={'anime-toast '+(animeNotice.ok?'ok':'error')}><NoticeText text={animeNotice.text}/>{!animeNotice.ok&&<ReportButton context={animeNotice.text}/>}<button aria-label={t('Dismiss')} onClick={()=>setAnimeNotice(null)}>×</button></div>}</>}
{(page==='animeDetail'||keptDetail==='animeDetail')&&selectedAnime&&(()=>{const eps=orderedEpisodes(selectedAnime.episodes||[]),idx=selectedEpisode?eps.indexOf(selectedEpisode):-1,prev=idx>0?()=>playAnimeEpisode(eps[idx-1],selectedAnime):undefined,next=idx>=0&&idx<eps.length-1?()=>playAnimeEpisode(eps[idx+1],selectedAnime):undefined;return <div className={'media-detail-page'+(page!=='animeDetail'?' party-mini':'')}>{page!=='animeDetail'&&<PartyMiniBar title={String(selectedAnime.name||selectedAnime.title||'')+(selectedEpisode?' · '+String(selectedEpisode.name||selectedEpisode.title||''):'')} onExpand={expandMini} onClose={closeMini}/>}<header className="series-detail-head"><button className="backbtn" onClick={()=>{if(inMediaLib('anime',selectedAnime)||!goBack())setPage('anime')}}>{'← '+(inMediaLib('anime',selectedAnime)?t('Anime Library'):t('Back'))}</button>{!inMediaLib('anime',selectedAnime)&&<div className="preview-bar" role="status"><span>{t('Not in your library: you can watch it as it is.')}</span><button className="primary" onClick={()=>addFromPage('anime')}>{'＋ '+t('Add to library')}</button></div>}{switchNote&&<p className="switch-note" role="status">{switchNote}</p>}<SourcePicker kind="Anime" item={selectedAnime} onPick={alt=>pickSource('anime',selectedAnime,alt)} onFound={f=>addAlternates('anime',selectedAnime,f)}/>{(()=>{const h=selectedEpisode||playBlocked(selectedAnime,'anime')?null:heroEpisode(selectedAnime,'anime');return h&&<EpisodeAudio media={selectedAnime} kind="anime" ep={h.ep} label={h.label}/>})()}</header><NextAiring kind="anime" item={selectedAnime}/>{(()=>{const li=lastEpisodeIndex(selectedAnime,eps),ct=continueTarget('anime:',selectedAnime,eps),target=eps[ct.index];return <MediaHero item={selectedAnime} kicker={t('ANIME')} subtitle={(selectedAnime.sourceName||selectedAnime.source||t('Video source'))+' · '+plural(eps.length,'{n} episode','{n} episodes')} progress={eps.length?(li+1)/eps.length*100:undefined} note={li>=0?t('Last watched: episode {n} of {total}',{n:eps.some((e:any)=>seasonNo(e)!==seasonNo(eps[0]))?li+1:episodeNo(eps[li],li+1),total:eps.length}):t('Not started')} actions={<>{ct.kind==='done'?<NextSeasonButton name={selectedAnime.name||selectedAnime.title} eps={eps} onSearch={q=>{setAnimeQuery(q);sessionStorage.setItem('autoSearch','anime');setPage('animeSearch')}}/>:target?<button className="primary" disabled={animeVideoLoading} onClick={()=>{if(!alreadyOn(target))playAnimeEpisode(target,selectedAnime)}}>{continueLabel(ct.kind,episodeNo(target,ct.index+1))}</button>:null}<AddToListButton item={itemFromMedia('anime',selectedAnime)}/></>}/>})()}<MediaFacts item={selectedAnime}/><TitleExtras kind="Anime" item={selectedAnime}/>{selectedEpisode&&<section className="panel media-player-top"><div className="media-player-title"><div><span className="media-kicker">{t('NOW PLAYING')}</span><h2><span className="media-fs-name">{(selectedAnime.name||selectedAnime.title||'')+' · '}</span>{selectedEpisode.name||selectedEpisode.title||'Episode'}</h2></div>{idx>=0&&<small>{episodeCode(selectedEpisode,idx+1)} · {idx+1} / {eps.length}</small>}</div>{animeVideoLoading?<p className="player-loading"><span className="spinner"/> {animeNotice&&animeNotice.scope==='player'?animeNotice.text:t('Extracting video streams…')}</p>:selectedVideo?<><AnimeVideo key={selectedVideo.streamUrl} video={selectedVideo} variants={animeVideos} onVariant={pickVariant} pending={serversPending} info={subInfo('anime',selectedAnime)} onWrongAudio={wrongAudio(selectedAnime)} titleId={titleKeyOf(selectedAnime)} onUnsupported={nextVariant} onPlaying={()=>rememberServer(selectedAnime,selectedVideo)} mediaKey={'anime:'+(selectedAnime.id||selectedAnime.url||selectedAnime.name)+':'+(selectedEpisode?.url||selectedEpisode?.path||selectedEpisode?.number||selectedEpisode?.name||'episode')} onPrev={prev} onNext={next}/></>:(animeNotice&&!animeNotice.ok&&animeNotice.scope==='detail'?<div className="anime-toast error"><NoticeText text={animeNotice.text}/>{<ReportButton context={animeNotice.text}/>}</div>:<p>{t('Select an episode below to start watching.')}</p>)}</section>}<section className="panel media-episodes"><div className="episode-heading"><div><h2>{t('Episodes')}</h2><p>{t('Oldest to newest')}</p></div><span>{plural(eps.length,'{n} episode','{n} episodes')}</span></div>{!eps.length?<p>{t('No episodes returned by this source.')}</p>:<><BatchDownload kind="anime" media={selectedAnime} eps={eps} list={downloads} onError={dlError}/><EpisodeGrid eps={eps} prefix="anime:" mediaId={String(selectedAnime.id||selectedAnime.url||selectedAnime.name)} selected={selectedEpisode} onHint={(ep:any)=>prefetchEpisodeLinks(String(selectedAnime.sourceId||''),ep,selectedAnime)} renderExtra={(ep:any,i:number)=><EpisodeDownload kind="anime" media={selectedAnime} ep={ep} index={i} list={downloads} onError={dlError}/>} disabled={animeVideoLoading} onPlay={(ep:any)=>{if(!alreadyOn(ep))playAnimeEpisode(ep,selectedAnime)}}/></>}{animeNotice&&animeNotice.scope==='detail'&&<div className={'anime-toast '+(animeNotice.ok?'ok':'error')}><NoticeText text={animeNotice.text}/>{animeNotice.action&&<button className="notice-action" onClick={animeNotice.action.run}>{animeNotice.action.label}</button>}{!animeNotice.ok&&<ReportButton context={animeNotice.text}/>}<button aria-label={t('Dismiss')} onClick={()=>setAnimeNotice(null)}>×</button></div>}</section>{page==='animeDetail'&&<MoreLikeThis kind="Anime" item={selectedAnime} library={animeLibrary} onOpen={openAnime} onFind={(q:string)=>{setAnimeQuery(q);sessionStorage.setItem('autoSearch','anime');setPage('animeSearch')}}/>}</div>})()}
{page==='notes'&&<NotesPage key={notesNovel} initialNovel={notesNovel} onOpen={openAnnotation} inLibrary={(id:string)=>library.some((n:any)=>n.id===id)}/>}
{kidsGate&&<PinGate onBack={()=>{if(!goBack())setPage(mode==='books'?'library':mode)}}/>}{page==='calendar'&&<CalendarPage libs={{anime:animeLibrary,series:seriesLibrary}} onOpen={(k,item)=>{if(k==='anime'){if(mode!=='anime')switchMode('anime');openAnime(item)}else{if(mode!=='series')switchMode('series');openSeries(item)}}}/>}{page==='lists'&&<ListsPage onOpen={id=>{showList(id);setPage('list')}}/>}{page==='list'&&<ListPage libs={{books:library,anime:animeLibrary,series:seriesLibrary,movies:movieLibrary}} onOpenItem={openListItem} onBack={()=>setPage('lists')}/>}{page==='history'&&<HistoryPage libs={{books:library,anime:animeLibrary,series:seriesLibrary,movies:movieLibrary}} onOpen={openFromHome} onYear={()=>setPage('year')} onBack={()=>{if(!goBack())setPage(startPage(mode))}}/>}{page==='year'&&<YearPage libs={{books:library,anime:animeLibrary,series:seriesLibrary,movies:movieLibrary}} onOpen={(x,item)=>openFromHome({kind:x.kind,item,name:x.name,sub:x.sub,at:x.at,progress:0,cover:''})} onBack={()=>{if(!goBack())setPage(startPage(mode))}}/>}{page==='settings'&&!kidsGate&&<SettingsPage nav={{enter:()=>pushSub('settings'),back:()=>{goBack()},leave:()=>dropSub('settings')}} sources={{kind:sourcesKind,onKind:k=>{setSourcesKind(k);lsSet('sourcesKind',k)}, render:renderSources}} sync={sync} lang={lang} onLang={changeLang} onWelcome={()=>setShowWelcome(true)} onShortcuts={()=>setShowKeys(true)} update={updateStatus} onImportLNReader={importLNReader} onShowLibrary={()=>{setModeState('books');lsSet('mode','books');setPageState('library')}}/>}
{!phone&&<FilesTabs mode={mode} page={page} onPage={setPage}/>}{page==='localVideos'&&<LocalVideos/>}
{page==='downloads'&&<DownloadsPage/>}
{page==='archive'&&<ArchivePage/>}
{page==='music'&&<MusicStations/>}{page==='musicDiscover'&&<MusicDiscover go={musicGo}/>}{page==='musicShow'&&<MusicShow go={musicGo} onBack={()=>{if(!goBack())setPage('musicDiscover')}}/>}{page==='musicLibrary'&&<MusicLibrary go={musicGo}/>}{page==='musicLists'&&<MusicLists go={musicGo}/>}{(page==='musicAlbum'||page==='musicList')&&<MusicDetail go={musicGo} onBack={()=>{if(!goBack())setPage(page==='musicAlbum'?'musicLibrary':'musicLists')}}/>}

  {page==='manga'&&<MangaPage library={library} onAdd={choose} onPreview={previewNovel} onOpen={(n:any)=>{setSelectedNovel(n);setChapterFilter('');setPage('novel')}}/>}
  {page==='discover'&&<NovelDiscover plugins={activePlugins} ensurePlugins={ensureActivePlugins} library={library} onAdd={choose} onPreview={previewNovel} onOpen={(n:any)=>{setSelectedNovel(n);setChapterFilter('');setPage('novel')}}/>}
  {page==='search'&&<NovelSearch query={novelQuery} setQuery={setNovelQuery} plugins={plugins.length?[...activePlugins,...mangaSources()]:[]} ensurePlugins={async()=>[...await ensureActivePlugins(),...mangaSources()]} library={library} onAdd={choose} onPreview={previewNovel} onOpen={(n:any)=>{setSelectedNovel(n);setChapterFilter('');setPage('novel')}}/>}
 </ErrorBoundary></>}</main>{phone&&page!=='reader'&&<MusicBar/>}<MusicLayer go={musicGo}/><ListsLayer go={()=>setPage('list')}/>{showKeys&&<ShortcutsDialog onClose={()=>setShowKeys(false)}/>}{showWelcome&&<Welcome lang={lang} onLang={changeLang} onClose={closeWelcome} onStart={(m,search)=>{switchMode(m);if(search&&m==='music'){music.playStation(musicSuggest());return}if(search){setPage(({books:'search',anime:'animeSearch',series:'seriesSearch',movies:'movieSearch'} as any)[m]);setTimeout(()=>focusPageSearch(),80)}}} onInstall={async m=>{const ok=await(m==='anime'?installAnimePack():installMovieSeriesPack());if(!ok)throw Error('not installed')}}/>}</div>
}
// Android, step 1: videos are not there yet.
// Android (Capacitor): the PC side is replaced by src/platform/android.ts.
const DEVICE=(window as any).Capacitor?.isNativePlatform?.()?(window as any).Capacitor?.getPlatform?.():''
;(async()=>{
 // Android, app closed: the hidden page that looks for new chapters (ChapterCheck.java).
 if(location.hash==='#bg-chapters'&&(window as any).NRBackground){(await import('./platform/bg-chapters')).runBackgroundChapters();return}
 if(DEVICE==='android'||DEVICE==='ios'){const m=await import('./platform/android');m.installAndroidBridge(__APP_VERSION__,DEVICE==='ios')}
 captureUiLogs()
 // The chapter lists of the library, before the first screen (src/lib/chapter-store.ts).
 await hydrateLibrary().catch(()=>{})
 // Build-time self-test (CI, iPhone simulator): only YouTube's player, to see on a
 // screenshot that an embedded video is accepted from inside the app.
 if(import.meta.env.VITE_SELFTEST==='yt'){const{AnimeVideo}=await import('./features/media-player');createRoot(document.getElementById('root')!).render(<div style={{padding:'60px 0'}}><p id="selftest">selftest origin: {location.origin}</p><AnimeVideo video={{youtube:'jNQXAC9IVRw',streamUrl:'youtube:jNQXAC9IVRw',videoTitle:'YouTube'}} mediaKey="selftest"/></div>);return}
 installModalFocus()
 // On a PC: the phone link also reachable through the internet (features/link-remote.ts).
 startLinkRelay()
 createRoot(document.getElementById('root')!).render(<ErrorBoundary full><App/></ErrorBoundary>)
})()
