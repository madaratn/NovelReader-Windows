// Remote video playback: stream normalisation (engine proxy, subtitles, audio),
// video-list cache, remembered server, and the <AnimeVideo> player component.
import{useSubtitleLang,SubLangPicker}from'./sub-finder'
import{useDoubleTapSeek,nativePlayer,androidMiniPlayer}from'./player-touch'
import{togglePlayerFull,usePlayerFull}from'./player-full'
import{useSubFinder,type SubInfo}from'./sub-finder'
import{useAudioLang}from'./audio-lang'
import{audioLangName,guessAudio,pickTrack}from'../lib/audio-lang'
import{useMediaSession}from'./media-session'
import{useCast}from'./cast'
import{useAudioFix}from'./audio-fix'
import{party}from'./watch-party'
import{capturable}from'./party-stream'
import{findTiming}from'./sub-sync-run'
import{vttCues}from'../lib/sub-sync'
import React,{useEffect,useRef,useState}from'react'
import type HlsT from'hls.js'
// hls.js (about a third of the app's code) is loaded when a video needs it, not at start.
let Hls:any=null
export const loadHls=():Promise<any>=>Hls?Promise.resolve(Hls):import('hls.js').then(m=>(Hls=m.default))
import{t,plural}from'../i18n'
import{lsGet,lsSet}from'../lib/util'
import{onMobileData,watchMobileData,mobileQuality,firstBytes}from'../lib/data-saver'
import{Help,NoticeText,Icon,MoreMenu}from'../ui/common'
import{ReportButton,noteForReport}from'./report'
import{startPicture,startLine,secs,type VideoStart}from'../lib/start-log'
import{playerKeys,rememberVolume,restoreVolume,useVideoShortcuts}from'./videos'
import{translateVtt}from'../lib/subtitles'
import{TRANSLATE_LANGS,translateTarget,translationMessage,translateTexts}from'./translate'
import{mediaPosKey,readMediaPos,orderedEpisodes,bumpWatch}from'../lib/media'
import{engineFetch,engineBase}from'../lib/engine'
import{aniSkipTimes,type SkipTime}from'../lib/aniskip'
export type RemoteMediaMode='anime'|'series'|'movies'
export const REMOTE_PLAYER_CONFIG:Record<RemoteMediaMode,{positionPrefix:string;fallback:boolean;blocked:string[]}>= {
 anime:{positionPrefix:'anime',fallback:false,blocked:[]},
 series:{positionPrefix:'series',fallback:true,blocked:['streamingunity','streamingcommunity']},
 movies:{positionPrefix:'movie',fallback:true,blocked:['streamingunity','streamingcommunity']}
}
export function remoteMode(v:any):RemoteMediaMode{return v==='series'?'series':v==='movies'?'movies':'anime'}
// Episode video lists are cached for 10 minutes and the next episode is fetched in
// the background, so "Next" and episode re-clicks start without re-extracting.
export const videoListCache=new Map<string,{at:number,p:Promise<any>}>()
// "Still watching?": episodes started by the countdown in a row while nobody touched the app.
// From the third, the next one waits for a click: a season would otherwise play, and
// download, for a viewer who fell asleep.
let autoChain=0
const AUTO_CHAIN=3
if(typeof window!=='undefined'){for(const ev of['pointerdown','keydown','touchstart','wheel'])window.addEventListener(ev,()=>{autoChain=0},{capture:true,passive:true});(window as any).__autoChainForTest=(n:number)=>{autoChain=n}}
export function fetchVideosCached(sourceId:string,episodeUrl:string,fresh=false,name=''){const key=sourceId+'|'+episodeUrl;const hit=fresh?undefined:videoListCache.get(key);if(hit&&Date.now()-hit.at<10*60e3)return hit.p;const p=engineFetch('/api/v1/anime/'+encodeURIComponent(sourceId)+'/videos?url='+encodeURIComponent(episodeUrl)+(name?'&name='+encodeURIComponent(name):''));videoListCache.set(key,{at:Date.now(),p});p.then((d:any)=>{const n=Array.isArray(d)?d.length:(d?.videos||[]).length;if(!n)videoListCache.delete(key)},()=>videoListCache.delete(key));return p}
// (Not on mobile data: the next episode may never be watched.)
export function prefetchNextEpisode(media:any,ep:any,sourceId:string){if(onMobileData())return;try{const list=orderedEpisodes(media?.episodes||[]);const cur=String(ep?.url||ep?.path||'');const i=list.findIndex((x:any)=>String(x?.url||x?.path||'')===cur);const next=i>=0?list[i+1]:null;const url=next&&(next.url||next.path);if(!url||!sourceId)return;setTimeout(()=>prefetchEpisodeLinks(sourceId,next,media),4000)}catch{}}
// ---- Before the click -------------------------------------------------------------------
// Finding an episode's servers (the source's pages, then each server's) is most of the wait
// before a video starts. It is done before the click for the episode a viewer is about to play:
// the main button of a title's page, an episode the mouse rests on, "Next" while one plays. Only
// those pages are read (a few small ones), never the video. A click during that search joins it
// (linkRuns) instead of starting a second one.
const linkRuns=new Map<string,{last:{videos:any[],left:number}|null,listeners:Set<(videos:any[],left:number)=>void>,p:Promise<any>}>()
export const linksReady=(sourceId:string,episodeUrl:string)=>{const k=sourceId+'|'+episodeUrl,hit=videoListCache.get(k);return!!(hit&&Date.now()-hit.at<10*60e3)||linkRuns.has(k)}
export function prefetchEpisodeLinks(sourceId:string,ep:any,media?:any){
 const url=String(ep?.url||ep?.path||'')
 if(!sourceId||!url||linksReady(sourceId,url)||(typeof navigator!=='undefined'&&navigator.onLine===false))return
 loadHls().catch(()=>{})
 fetchVideosProgressive(sourceId,url,{name:String(ep?.name||'')}).then((d:any)=>warmStream(normalizeRemoteVideos(Array.isArray(d)?d:(d?.videos||[]),sourceId,''),media)).catch(()=>{})}
// Then the stream the player will most likely take (the remembered server, else the preferred
// quality) is opened just enough for the engine to connect to its server (name lookup, secure
// connection, redirections), which it keeps a few minutes: the playlist of an HLS stream, two
// bytes of a file. The video itself is not downloaded.
const warmed=new Set<string>()
export function warmStream(list:any[],media?:any){
 const ranked=preferRemembered([...list].filter((v:any)=>/^https?:/.test(String(v?.streamUrl||''))).sort((a:any,b:any)=>qualityScore(String(b?.videoTitle||b?.title||''))-qualityScore(String(a?.videoTitle||a?.title||''))),media)
 const u=String(ranked[0]?.streamUrl||'')
 if(!u||warmed.has(u))return
 warmed.add(u);if(warmed.size>50)warmed.clear()
 const ctl=new AbortController(),stop=setTimeout(()=>ctl.abort(),15000)
 const done=()=>clearTimeout(stop)
 if(u.includes('/api/v1/hls?'))fetch(u,{signal:ctl.signal}).then(r=>r.text()).then(text=>{
  // A master playlist: the first variant's playlist too (often on another server).
  const variant=text.split(/\r?\n/).find(l=>l&&!l.startsWith('#'))
  if(variant&&/#EXT-X-STREAM-INF/.test(text))return fetch(new URL(variant,u).href,{signal:ctl.signal}).then(r=>r.text())}).catch(()=>{}).finally(done)
 else fetch(u,{headers:{Range:'bytes=0-1'},signal:ctl.signal}).then(r=>r.arrayBuffer()).catch(()=>{}).finally(done)}
// The videos' sleep timer (the player's ⋯ menu): in some minutes, or at the end of this video.
// Kept outside the player so that the next episode keeps it; the end-of-video one stops the
// next episode from starting.
export const videoSleep={until:0,min:0,end:false}
const sleepSubs=new Set<()=>void>()
export function setVideoSleep(v:number|'end'){videoSleep.end=v==='end';videoSleep.min=typeof v==='number'&&v>0?v:0;videoSleep.until=videoSleep.min?Date.now()+videoSleep.min*60000:0;sleepSubs.forEach(f=>f())}
function useVideoSleep(){const[,force]=useState(0);useEffect(()=>{const f=()=>force(x=>x+1);sleepSubs.add(f);const id=setInterval(f,20000);return()=>{sleepSubs.delete(f);clearInterval(id)}},[]);return videoSleep}
// Where a video resumes (its saved position), or -1 for the beginning: an HLS stream then loads
// from there at once instead of loading its first seconds before the jump.
export const resumeAt=(p:{t:number,d:number,done?:boolean}|null)=>p&&!p.done&&p.t>5&&(!p.d||p.t<p.d-10)?p.t:-1
// "Source 0.4 s · Servers 1.2 s · Picture 0.8 s" (found before the click: said).
export const startSteps=(v:VideoStart)=>[t('Source {s}',{s:secs(v.find)}),t('Servers {s}',{s:secs(v.servers)})+(v.before?' ('+t('found before the click')+')':''),t('Picture {s}',{s:secs(v.picture)})].join(' · ')
// ---- The servers of an episode as they answer ------------------------------------------
// The engine (NovelReader 0.52 and later) gives the list of servers of an episode (/hosters),
// then each server's videos alone (POST /hosterVideos), six at a time: the player can start
// with the first good server instead of waiting for the slowest (up to 25 s). onPartial gets
// the videos found so far, in the order of the source's list, and how many servers are still
// to answer. An older engine, a source without a list of servers, or a list already fetched
// (videoListCache, "Next" fetched in advance) answer all at once, as before.
export async function fetchVideosProgressive(sourceId:string,episodeUrl:string,opts:{name?:string,onPartial?:(videos:any[],left:number)=>void}={}):Promise<any>{
 const key=sourceId+'|'+episodeUrl,hit=videoListCache.get(key),name=String(opts.name||'')
 if(hit&&Date.now()-hit.at<10*60e3)return hit.p
 // Already being looked for (before the click): this caller gets what was found so far, then the rest.
 const run=linkRuns.get(key)
 if(run){if(opts.onPartial){run.listeners.add(opts.onPartial);if(run.last)try{opts.onPartial(run.last.videos,run.last.left)}catch(e){console.warn('[novelreader] servers',e)}}return run.p}
 const entry={last:null as{videos:any[],left:number}|null,listeners:new Set<(videos:any[],left:number)=>void>(),p:null as any}
 if(opts.onPartial)entry.listeners.add(opts.onPartial)
 entry.p=findServers(sourceId,episodeUrl,name,key,entry).finally(()=>{if(linkRuns.get(key)===entry)linkRuns.delete(key)})
 linkRuns.set(key,entry)
 return entry.p}
async function findServers(sourceId:string,episodeUrl:string,name:string,key:string,entry:{last:{videos:any[],left:number}|null,listeners:Set<(videos:any[],left:number)=>void>}):Promise<any>{
 const sid=encodeURIComponent(sourceId)
 let h:any=null
 try{h=await engineFetch('/api/v1/anime/'+sid+'/hosters?url='+encodeURIComponent(episodeUrl)+(name?'&name='+encodeURIComponent(name):''))}catch{}
 const hosters:any[]=Array.isArray(h?.hosters)?h.hosters.filter(Boolean):[]
 // (An older engine does not say "legacy"; a source of the older kind has no list of servers.)
 if(typeof h?.legacy!=='boolean'||h.legacy||!hosters.length)return fetchVideosCached(sourceId,episodeUrl,false,name)
 // (Each video keeps its server's name: shown in the list of servers, and its audio noted by server.)
 const named=(list:any[],x:any)=>list.map((v:any)=>v&&typeof v==='object'&&x?.hosterName?{...v,hosterName:String(x.hosterName)}:v)
 const slots:(any[]|null)[]=hosters.map((x:any)=>Array.isArray(x.videoList)?named(x.videoList,x):null)
 const flat=()=>slots.flatMap(x=>x||[]),todo=slots.map((x,i)=>x?-1:i).filter(i=>i>=0)
 let left=todo.length,next=0
 const tell=()=>{const videos=flat();entry.last={videos,left};for(const f of entry.listeners)try{f(videos,left)}catch(e){console.warn('[novelreader] servers',e)}}
 if(flat().length)tell()
 const one=async()=>{while(next<todo.length){const i=todo[next++],x=hosters[i]
  try{const r=await engineFetch('/api/v1/anime/'+sid+'/hosterVideos','POST',{url:String(x.hosterUrl||''),name:String(x.hosterName||''),data:String(x.internalData||''),lazy:!!x.lazy});slots[i]=named(Array.isArray(r)?r:(r?.videos||[]),x)}
  catch(e:any){slots[i]=[];console.warn('[novelreader] server failed',String(x.hosterName||''),String(e?.message||e).slice(0,160))}
  left--;if(slots[i]!.length||!left)tell()}}
 await Promise.all(Array.from({length:Math.min(6,todo.length)},one))
 const out={videos:flat()}
 if(out.videos.length)videoListCache.set(key,{at:Date.now(),p:Promise.resolve(out)})
 return out}
// The stream (server + quality) that last played for a title is remembered and
// tried first next time, so playback starts on a server known to work.
export const serverKey=(media:any)=>'prefServer:'+String(media?.id||media?.url||media?.name||'')
// The server and the quality chosen for a title are kept, and the next episodes
// start with the same ones. A stream's name changes from one episode to the next
// ("HubCloud [2160] [20.96 GB]" / "HubCloud [2160] [19.40 GB]"), so it is compared
// by its parts: server, resolution, sub/dub. Without a choice for this title, the
// last resolution chosen anywhere is used.
export function rememberServer(media:any,video:any){try{const title=String(video?.videoTitle||video?.title||video?.quality||'');if(media&&title)lsSet(serverKey(media),title);if(title)lsSet('novelreader:player:quality',title)}catch{}}
export function streamParts(title:string){
 const raw=String(title||''),low=raw.toLowerCase()
 const server=low.replace(/\[[^\]]*\]|\([^)]*\)|\{[^}]*\}/g,' ').split(/\s+-\s+|\s*[|•·]\s*/)[0].replace(/\b(\d{3,4}p|4k|uhd|fhd|hd|sd|sub|dub|h-sub|s-sub|a-dub|multi|vf|vostfr)\b/g,' ').replace(/[^a-z0-9]+/g,' ').trim()
 const m=low.match(/\b(2160|1440|1080|720|576|480|360|240)p?\b/)||(/\b(4k|uhd)\b/.test(low)?['2160','2160']:null)
 const res=m?Number(m[1]):0
 const kind=(low.match(/\b(h-sub|s-sub|a-dub|sub|dub|vostfr|vf)\b/)?.[1]||'')
 return{server,res,kind}}
// The preferred quality (Settings › Video): which picture height comes first among the servers.
// "auto": 720p, then 1080p, then 480p (480p first when the phone asks to save data).
export type VideoQuality='auto'|'1080'|'720'|'480'
export const videoQuality=():VideoQuality=>{const q=String(lsGet('videoQuality')||'auto');return(q==='1080'||q==='720'||q==='480')?q:'auto'}
// The quality used now: the preferred one, or on mobile data the one chosen for it (the lower
// of the two; src/lib/data-saver.ts).
export function effectiveQuality():VideoQuality{const q=videoQuality();if(!onMobileData())return q;const m=mobileQuality();if(m==='same')return q;return q==='auto'||Number(q)>Number(m)?m:q}
// The highest picture of a stream that offers several (HLS): "auto" is 720p, as the setting says.
export const qualityCapHeight=()=>{const q=effectiveQuality();return q==='auto'?720:Number(q)}
// Of a stream's levels (lowest first), the index of the highest one allowed: -1 = all of them.
export function capLevelIndex(levels:{height?:number}[],height:number){if(levels.length<2)return-1;let i=0;levels.forEach((l,k)=>{if(!l?.height||l.height<=height)i=k});return i>=levels.length-1?-1:i}
const QUALITY_ORDER:Record<VideoQuality,number[]>={auto:[720,1080,480],'1080':[1080,720,480],'720':[720,480,1080],'480':[480,360,720]}
export function qualityScore(title:string):number{
 const order=QUALITY_ORDER[effectiveQuality()]
 const res=streamParts(title).res;const i=order.indexOf(res);return i<0?0:40-i*10}
export function preferRemembered(list:any[],media:any){
 if(list.length<2)return list
 const own=String(lsGet(serverKey(media))||''),want=own||String(lsGet('novelreader:player:quality')||'');if(!want)return list
 // A quality chosen in the settings wins over the one remembered (the server is still remembered).
 const chosen=effectiveQuality(),w0=streamParts(want),w=chosen==='auto'?w0:{...w0,res:Number(chosen)},name=(v:any)=>String(v?.videoTitle||v?.title||v?.quality||'')
 const score=(v:any)=>{const tt=name(v);if(tt===want&&(chosen==='auto'||streamParts(tt).res===w.res||!streamParts(tt).res))return 1000;const p=streamParts(tt);let sc=0
  if(own&&w.server&&p.server===w.server)sc+=400            // same server first (only for this title's own choice)
  if(w.res&&p.res)sc+=p.res===w.res?200:Math.max(0,150-Math.abs(p.res-w.res)/8)   // then the same quality, or the nearest
  if(w.kind&&p.kind===w.kind)sc+=100                         // same sub / dub
  return sc}
 return list.map((v,i)=>({v,i,s:score(v)})).sort((a,b)=>b.s-a.s||a.i-b.i).map(x=>x.v)}
// Is the server remembered for this title among these (at the quality chosen in the settings)?
// Then the player starts with it without waiting for the other servers.
export function hasRemembered(list:any[],media:any){
 const own=String(lsGet(serverKey(media))||'');if(!own||!list.length)return false
 const w=streamParts(own),chosen=effectiveQuality(),res=chosen==='auto'?w.res:Number(chosen)
 return list.some((v:any)=>{const p=streamParts(String(v?.videoTitle||v?.title||v?.quality||''));return!!w.server&&p.server===w.server&&(!res||!p.res||p.res===res)})}
// The video source a title played from last (when its own source failed and another one worked).
export const sourceKey=(media:any)=>'prefSource:'+String(media?.id||media?.url||media?.name||'')
// Route extension subtitle files through the Miwayomi proxy (source headers / Referer).
export function proxySubtitleTracks(tracks:any,sourceId:string,headers:any){return (Array.isArray(tracks)?tracks:[]).map((t:any)=>{const su=String(t?.url||t?.file||t?.src||'');if(!/^https?:\/\//i.test(su))return t;const sh=Object.entries(t?.headers||headers||{}).map(([k,val])=>k+': '+String(val)).join('\n');return {...t,streamUrl:engineBase()+'/api/v1/proxy?sourceId='+encodeURIComponent(sourceId)+'&url='+encodeURIComponent(su)+'&headers='+encodeURIComponent(sh)}})}
// Sources that just failed with a dead host / timeout / block are skipped by the
// fallback search for 15 minutes instead of being waited on every time.
export const brokenSources=new Map<string,number>()
// Result of the last full source check (Video sources › Test my sources), by source id.
// A source found dead there is skipped by the fallback search for 24 h.
// 0.5.0 stored the video check under the books' 'sourceHealth' key: move it out.
;(()=>{try{const h=JSON.parse(localStorage.getItem('sourceHealth')||'{}'),v:any={};let moved=false;for(const k of Object.keys(h)){if(h[k]&&typeof h[k].state==='string'){v[k]=h[k];delete h[k];moved=true}}if(moved){localStorage.setItem('sourceHealth',JSON.stringify(h));if(!localStorage.getItem('videoSourceHealth'))localStorage.setItem('videoSourceHealth',JSON.stringify(v))}const at=localStorage.getItem('sourceHealthAt');if(at){if(!localStorage.getItem('videoSourceHealthAt'))localStorage.setItem('videoSourceHealthAt',at);localStorage.removeItem('sourceHealthAt')}}catch{}})()
export function isSourceDead(sid:string){try{const h=JSON.parse(localStorage.getItem('videoSourceHealth')||'{}');return Object.values(h).some((x:any)=>x&&x.state==='dead'&&Date.now()-(x.at||0)<24*3600e3&&(x.sourceIds||[]).map(String).includes(String(sid)))}catch{return false}}
export const BROKEN_SOURCE_RE=/timed out|inconnu|unknown ?host|connection timed out|HTTP error 4\d\d|Cloudflare|ECONNREFUSED/i
// A YouTube watch / embed link: played by YouTube's own player.
export function youtubeVideo(v:any,sourceName:string){const raw=String(v?.videoUrl||v?.url||v?.link||'');const lv=/youtube\.com\/embed\/live_stream\?channel=([\w-]+)/i.exec(raw);if(lv)return{...v,youtube:'live:'+lv[1],streamUrl:'youtube:live:'+lv[1],sourceName,subtitleTracks:[],audioTracks:[],unsupportedScheme:''};const yt=/(?:youtube(?:-nocookie)?\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([\w-]{11})/i.exec(raw);return yt?{...v,youtube:yt[1],streamUrl:'youtube:'+yt[1],sourceName,subtitleTracks:[],audioTracks:[],unsupportedScheme:''}:null}
// An HLS playlist: ".m3u8" in its address, or "m3u8" as a part of it (".../getstream/m3u8?…"), or
// a "/playlist" path. Asked through the engine's /hls, which sends its pieces through it as well
// (a playlist read through /proxy fetches them from their site: on the phone it plays, but cannot be
// sent to a watch party, its pictures coming from another site).
export const isHlsLink=(raw:string)=>/\.m3u8|(^|[\/=?&_-])m3u8([\/?&#._-]|$)/i.test(raw)||/\/playlist(?:\/|\?|$)/i.test(raw)||/vixcloud\.co\/playlist/i.test(raw)
export function normalizeRemoteVideos(videos:any[],sourceId:string,sourceName:string){const out:any[]=[];const preferred=videos.find((v:any)=>v?.preferred)||videos[0];for(const v of videos){const raw=String(v?.videoUrl||v?.url||v?.link||'');const yv=youtubeVideo(v,sourceName);if(yv){out.push(yv);continue}const headers=v?.headers||{};const lower=raw.toLowerCase();let stream='';if(/^https?:\/\//i.test(raw)){const headerText=Object.entries(headers).map(([k,val])=>k+': '+String(val)).join('\n');const qs='sourceId='+encodeURIComponent(sourceId)+'&url='+encodeURIComponent(raw)+'&headers='+encodeURIComponent(headerText);const hls=isHlsLink(raw);stream=engineBase()+'/api/v1/'+(hls?'hls':lower.includes('.mpd')?'dash':'proxy')+'?'+qs}else if(/^magnet:\?/i.test(raw)&&v===preferred){continue}if(!stream)continue;const audioTracks=(Array.isArray(v?.audioTracks)?v.audioTracks:[]).map((t:any)=>{const au=String(t?.url||t?.audioUrl||t?.src||'');if(!/^https?:\/\//i.test(au))return t;const ah=Object.entries(t?.headers||headers||{}).map(([k,val])=>k+': '+String(val)).join('\n');return {...t,streamUrl:engineBase()+'/api/v1/hls?sourceId='+encodeURIComponent(sourceId)+'&url='+encodeURIComponent(au)+'&headers='+encodeURIComponent(ah)}});const subtitleTracks=proxySubtitleTracks(v?.subtitleTracks,sourceId,headers);out.push({...v,audioTracks,subtitleTracks,streamUrl:stream,sourceName,sourceId,unsupportedScheme:''})}return out}

type PlayerProps={video:any,mediaKey?:string,info?:SubInfo,onPlaying?:()=>void,onNext?:()=>void,onPrev?:()=>void,onUnsupported?:(reason?:string)=>boolean|void,variants?:any[],onVariant?:(v:any)=>void,pending?:number,onWrongAudio?:()=>void,titleId?:string}
// Videos published on YouTube (Tunisian TV source) play in YouTube's own player.
export function AnimeVideo(props:PlayerProps){return props.video?.youtube?<YouTubeVideo {...props}/>:<RemoteVideo {...props}/>}
function YouTubeVideo({video,onNext,onPrev,onPlaying}:PlayerProps){
 const id=String(video.youtube),frame=useRef<HTMLIFrameElement>(null),[ended,setEnded]=useState(false)
 useEffect(()=>{onPlaying?.()
  // The embedded player tells its state when asked to (enablejsapi): 0 = ended.
  const onMsg=(e:MessageEvent)=>{if(!/youtube(-nocookie)?\.com$/.test(new URL(e.origin||'http://x').hostname))return;let d:any=e.data;try{if(typeof d==='string')d=JSON.parse(d)}catch{return}const st=d?.event==='onStateChange'?d.info:d?.info?.playerState;if(st===0)setEnded(true)}
  window.addEventListener('message',onMsg);return()=>window.removeEventListener('message',onMsg)},[id])
 const listen=()=>{try{frame.current?.contentWindow?.postMessage(JSON.stringify({event:'listening',id:1,channel:'widget'}),'*')}catch{}}
 const origin=encodeURIComponent(location.origin.startsWith('http')?location.origin:'https://novelreader.app')
 // A channel's live stream ("live:<channel id>") or one video.
 const src=id.startsWith('live:')?'https://www.youtube.com/embed/live_stream?channel='+encodeURIComponent(id.slice(5))+'&autoplay=1&playsinline=1&origin='+origin:'https://www.youtube-nocookie.com/embed/'+encodeURIComponent(id)+'?autoplay=1&rel=0&playsinline=1&enablejsapi=1&origin='+origin
 return <div className="remote-player youtube-player">
  <div className="player-stage"><iframe ref={frame} src={src} title={String(video.videoTitle||'YouTube')} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" onLoad={listen} style={{width:'100%',aspectRatio:'16/9',border:0,background:'#000',display:'block'}}/></div>
  <Help text={t('Played by YouTube (the channel\'s own video): casting and Watch together are not available for it.')}/>
  <div className="player-actions"><button disabled={!onPrev} onClick={()=>onPrev?.()}>{'← '+t('Previous')}</button><button className={ended?'primary':''} disabled={!onNext} onClick={()=>onNext?.()}>{t('Next')+' →'}</button></div>
 </div>
}
// Intro, credits and recap times from AniSkip, for an anime whose source marks none (asked once
// the video's length is known; the first season only, or a title that names its season).
function useAniSkip(info:SubInfo|undefined,stream:string|undefined,dur:number,own:boolean):SkipTime[]{
 const[list,setList]=useState<SkipTime[]>([]),asked=useRef('')
 const on=!own&&lsGet('aniSkip')!=='0'&&info?.kind==='anime'&&!!info.title&&Number(info.episode)>0&&!(Number(info.season)>1)
 const k=on?String(stream)+'|'+info!.title+'|'+info!.episode:''
 useEffect(()=>{setList([]);asked.current=''},[stream])
 useEffect(()=>{if(!on||!(dur>60)||asked.current===k)return;asked.current=k
  aniSkipTimes(info!.title,Number(info!.episode),dur,info!.year).then(x=>{if(asked.current===k)setList(x)}).catch(e=>console.warn('[novelreader] aniskip',String(e?.message||e)))},[k,dur>60])
 return on?list:[]}
function RemoteVideo({video,mediaKey,onNext,onPrev,onUnsupported,variants,onVariant,onPlaying,info,pending,onWrongAudio,titleId}:PlayerProps){
 const ref=useRef<HTMLVideoElement>(null),audioChosen=useRef(''),audioRef=useRef<HTMLAudioElement>(null),hlsRef=useRef<HlsT|null>(null),audioHlsRef=useRef<HlsT|null>(null),externalAudioStarted=useRef(false),lastSave=useRef(0),[playError,setPlayError]=useState(''),[adNotice,setAdNotice]=useState(''),[started,setStarted]=useState<VideoStart|null>(null),sleep=useVideoSleep(),[slept,setSlept]=useState(false)
 const watchTick=useRef({t:0,acc:0}),[subStyle,setSubStyle]=useState<{size:string,color:string,bg:string,offset:number}>(()=>{try{const saved=JSON.parse(localStorage.getItem('subStyle')||'{}');return{size:'m',color:'white',bg:'shadow',...saved,offset:0}}catch{return{size:'m',color:'white',bg:'shadow',offset:0}}}),[subPanel,setSubPanel]=useState(false),[hlsAudios,setHlsAudios]=useState<any[]>([]),[nowT,setNowT]=useState(0),[nextIn,setNextIn]=useState<number|null>(null),[elAudios,setElAudios]=useState<any[]>([]),[extSubs,setExtSubs]=useState<any[]>([]),[hlsSubs,setHlsSubs]=useState<any[]>([]),[audioIndex,setAudioIndex]=useState(0),[subIndex,setSubIndex]=useState(-1),[rate,setRate]=useState(()=>Number(localStorage.getItem('novelreader:player:rate')||'1'))
 const sourceAudios=Array.isArray(video?.audioTracks)?video.audioTracks:Array.isArray(video?.audio)?video.audio:[],sourceSubs=Array.isArray(video?.subtitleTracks)?video.subtitleTracks:Array.isArray(video?.subtitles)?video.subtitles:Array.isArray(video?.tracks)?video.tracks:[]
 const key=mediaKey||String(video?.streamUrl||'')
 const fix=useAudioFix(ref,String(video?.streamUrl||''),String(video?.videoTitle||video?.title||info?.title||''))
 // A slow connection (the video still arrives, slowly): said, not treated as a broken server.
 const[slow,setSlow]=useState(false)
 useEffect(()=>{setSlow(false)},[video?.streamUrl])
 // Subtitles found online or written by AI are added like the source's own.
 const addSub=(id:string,name:string,lang:string,text:string,select=true)=>{const src=URL.createObjectURL(new Blob([text],{type:'text/vtt'}));setExtSubs(list=>{const old=list.find((x:any)=>x.id===id);if(old)URL.revokeObjectURL(old.src);const entry={id,src,name,label:name+' #'+id,lang:String(lang).slice(0,2),text,found:true};const next=old?list.map((x:any)=>x.id===id?entry:x):[...list,entry];if(select&&!old)setTimeout(()=>setSubIndex(next.indexOf(entry)),0);return next})}
 const finder=useSubFinder({ref,streamUrl:String(video?.streamUrl||''),info,haveSubs:hlsSubs.length>0||extSubs.length>0,addSub})
 const cast=useCast(ref,video,typeof document!=='undefined'?(document.querySelector('.media-player-top h2')?.textContent||document.title):'NovelReader')
 // Streams whose length is not known yet (some HLS servers) still keep their position.
 const save=(el:HTMLVideoElement,done=false)=>{if(!key||!el.duration||(!Number.isFinite(el.duration)&&!(el.currentTime>5)))return;const finite=Number.isFinite(el.duration),wasDone=!!readMediaPos(key)?.done,nowDone=done||(finite&&el.currentTime>el.duration-30);if(nowDone&&!wasDone){bumpWatch({e:1});setTimeout(()=>window.dispatchEvent(new CustomEvent('nr-watched',{detail:{key}})),0)}localStorage.setItem(mediaPosKey(key),JSON.stringify({t:done?0:el.currentTime,d:finite?el.duration:0,done:nowDone,at:Date.now()}))}
 // Another server by itself (main.tsx decides: each once, 3 changes at most, never away from a
 // server picked by hand); when none is taken, a word on what to do instead of "Trying…" for ever.
 const tryAnother=(reason:string,trying:string,el?:HTMLVideoElement|null)=>{if(el)save(el);setPlayError(trying);setTimeout(()=>{if(!onUnsupported||onUnsupported(reason)===false)setPlayError(t('This server does not play right now. Pick another one in the list of servers, or try again.'))},250)}
 // Audio tracks embedded in a direct file (e.g. multi-audio MKV/MP4), exposed by the
 // AudioVideoTracks Blink feature enabled in electron/main.cjs.
 const elTrackList=(el:any)=>{const at=el?.audioTracks;return at?[...at].map((t:any,i:number)=>({name:t.label||'',lang:t.language||'',label:t.label||t.language||('Audio '+(i+1))})):[]}
 const enableElAudio=(el:any,i:number)=>{const at=el?.audioTracks;if(!at||!at[i])return;for(let n=0;n<at.length;n++)at[n].enabled=n===i;if(Number.isFinite(el.currentTime))el.currentTime=el.currentTime}
 const syncElementAudio=(el:any)=>{const list=elTrackList(el);if(list.length<2){setElAudios([]);return}setElAudios(list);const pick=pickTrack(list,-1,String(localStorage.getItem('novelreader:player:audio')||''));if(pick>=0){enableElAudio(el,pick);setAudioIndex(pick)}else{const cur=[...el.audioTracks].findIndex((t:any)=>t.enabled);setAudioIndex(Math.max(0,cur))}console.log('[novelreader] embedded-audio-tracks',{tracks:list,selected:pick})}
 // External subtitle files provided by the extension (e.g. MegaPlay VTT tracks).
 // Fetched through the Miwayomi proxy (source headers) and served as blob URLs.
 useEffect(()=>{setExtSubs([]);const list=sourceSubs.filter((x:any)=>x?.streamUrl);if(!list.length)return;let alive=true;const urls:string[]=[]
  Promise.all(list.map(async(t:any,i:number)=>{try{const r=await fetch(String(t.streamUrl));if(!r.ok)throw Error('HTTP '+r.status);let text=(await r.text()).replace(/^\uFEFF/,'').replace(/\r/g,'');if(/^\s*\[Script Info\]/i.test(text))return null;if(!/^\s*WEBVTT/.test(text))text='WEBVTT\n\n'+text.replace(/(\d\d:\d\d:\d\d),(\d\d\d)/g,'$1.$2');const src=URL.createObjectURL(new Blob([text],{type:'text/vtt'}));urls.push(src);const name=String(t?.lang||t?.label||t?.language||('Subtitle '+(i+1)));return {src,name,label:name+' #'+(i+1),lang:name.slice(0,2).toLowerCase(),text}}catch(e:any){console.warn('[novelreader] subtitle load failed',t?.lang,e?.message||String(e));return null}}))
   .then(res=>{if(!alive)return;const ok=res.filter(Boolean) as any[];setExtSubs(ok);console.log('[novelreader] external-subtitles',ok.map(x=>x.name));const saved=String(localStorage.getItem('novelreader:player:subtitle')||'');if(saved==='off'||!ok.length){setSubIndex(-1);return}const want=(saved||'english').toLowerCase();const pick=Math.max(0,ok.findIndex(x=>x.name.toLowerCase().includes(want)));setSubIndex(pick)})
  return()=>{alive=false;urls.forEach(u=>URL.revokeObjectURL(u))}
 },[video?.streamUrl,sourceSubs.map((x:any)=>String(x?.streamUrl||'')).join('|')])
 // Subtitle translation (into the reader's translation language).
 const[subTr,setSubTr]=useState<{busy:boolean,auto:boolean,error:string}>(()=>({busy:false,auto:localStorage.getItem('subAutoTranslate')==='1',error:''}))
 const subLang=useSubtitleLang(),trLang=()=>subLang,trLangName=()=>(TRANSLATE_LANGS.find(([c])=>c===trLang())||['',trLang()])[1]
 const translateSubs=async(i:number)=>{const src=extSubs[i];if(!src||subTr.busy)return;setSubTr(x=>({...x,busy:true,error:''}))
  try{const vtt=String(src.srcText||src.text||'');if(!vtt)throw new Error(t('No subtitle text'));const out=await translateVtt(vtt,trLang(),(o:{texts:string[],to:string})=>translateTexts(o.texts,o.to));const url=URL.createObjectURL(new Blob([out],{type:'text/vtt'}));const name=trLangName()+' ('+t('translated')+')'
   // (The translation keeps the times of the lines it comes from, and so their timing.)
   const entry={src:url,name,label:name+' #auto',lang:trLang().slice(0,2),auto:true,text:out,srcText:vtt,base:src.base||src.id||('#'+i)}
   setExtSubs(list=>{const next=[...list.filter((x:any)=>!x.auto),entry];setTimeout(()=>setSubIndex(next.length-1),0);return next})}
  catch(e:any){setSubTr(x=>({...x,error:translationMessage(e)}))}
  finally{setSubTr(x=>({...x,busy:false}))}}
 // Automatic: when the episode has subtitles but none in the chosen language.
 useEffect(()=>{if(!subTr.auto||!extSubs.length||extSubs.some((x:any)=>x.auto&&x.lang===trLang().slice(0,2))||!window.novelReader.translate)return;const want=trLang().slice(0,2),names:Record<string,RegExp>={fr:/fr|fran/i,en:/^en|engl/i,es:/^es|spa|espa/i,de:/^de|germ|deut/i,it:/^it|ital/i,pt:/^pt|portu/i,ar:/^ar|arab/i};const re=names[want]||new RegExp('^'+want,'i');if(extSubs.some((x:any)=>re.test(String(x.name||x.lang))))return;const base=Math.max(0,extSubs.findIndex((x:any)=>/^en|engl/i.test(String(x.name))));translateSubs(base)},[extSubs.length,subTr.auto,subLang])
 const showExtSub=(list:any[],i:number)=>{const el=ref.current;if(!el)return;const want=i>=0?list[i]?.label:null;for(let n=0;n<el.textTracks.length;n++){const t=el.textTracks[n];if(list.some(x=>x.label===t.label))t.mode=t.label===want?'showing':'disabled'}}
 useEffect(()=>{if(extSubs.length&&!hlsSubs.length)showExtSub(extSubs,subIndex)},[extSubs,subIndex,hlsSubs.length])
 // Subtitles found online: put back in time once, by themselves, as soon as the film plays.
 useEffect(()=>{const entry:any=extSubs[subIndex],el=ref.current;if(!el||!entry||!String(entry.id||'').startsWith('online:')||lsGet('subAutoSync')==='0')return
  const sid=String(video?.streamUrl||'')+'|'+entry.id;if(syncedSubs.current.has(sid))return;syncedSubs.current.add(sid)
  const go=()=>{runSync(true)}
  if(el.readyState>=2){const id=setTimeout(go,300);return()=>clearTimeout(id)}
  el.addEventListener('loadeddata',go,{once:true});return()=>el.removeEventListener('loadeddata',go)},[extSubs,subIndex])
 // Intro/outro markers from the source (Video.timestamps: Opening / Ending), or, for an anime
 // whose source has none, from AniSkip (lib/aniskip.ts; Settings › Video).
 const[dur,setDur]=useState(0)
 const own=(Array.isArray(video?.timestamps)?video.timestamps:[]).filter((x:any)=>Number(x?.end)>Number(x?.start))
 const ani=useAniSkip(info,video?.streamUrl,dur,own.length>0)
 const stamps:any[]=own.length?own:ani
 const seg=stamps.find((x:any)=>nowT>=Number(x.start)&&nowT<Number(x.end)-1)
 const segLabel=seg?(/open|intro/i.test(String(seg.type)+' '+String(seg.name))?t('Skip intro'):/end|outro|credit/i.test(String(seg.type)+' '+String(seg.name))?t('Skip credits'):/recap/i.test(String(seg.type)+' '+String(seg.name))?t('Skip recap'):t('Skip')):''
 // Credits and intro (Settings › Video):
 //  - autoNext (on by default): the countdown to the next episode starts when the
 //    credits begin (source markers), or when the video ends;
 //  - autoSkip (off by default): the intro is skipped by itself, with a way back.
 //  Without markers, a "Next episode" button shows in the last minute.
 const autoNext=lsGet('autoNext')!=='0',autoSkip=lsGet('autoSkip')==='1'
 const isOpening=(x:any)=>/open|intro/i.test(String(x?.type)+' '+String(x?.name)),isEnding=(x:any)=>/end|outro|credit/i.test(String(x?.type)+' '+String(x?.name))
 const handled=useRef(new Set<string>()),[skipped,setSkipped]=useState<{from:number,to:number}|null>(null)
 useEffect(()=>{handled.current=new Set();setSkipped(null)},[video?.streamUrl])
 useEffect(()=>{if(!seg)return;const k=String(seg.start)+'-'+String(seg.end);if(handled.current.has(k))return;handled.current.add(k);const el=ref.current;if(!el)return
  // (Skipping by itself is still this person's choice, Settings › Video: a watch party shares it.)
  if(isOpening(seg)&&autoSkip){const from=el.currentTime;window.dispatchEvent(new Event('nr-user-input'));el.currentTime=Number(seg.end);setSkipped({from,to:Number(seg.end)});setTimeout(()=>setSkipped(x=>x&&x.to===Number(seg.end)?null:x),6000)}
  else if(isEnding(seg)&&autoNext&&onNext&&nextIn==null&&!videoSleep.end)countDown(10)},[seg?.start,seg?.end])
 // The sleep timer's time: the video pauses (the position is kept), and says so.
 useEffect(()=>{if(!sleep.until)return;const id=setInterval(()=>{if(!videoSleep.until||Date.now()<videoSleep.until)return;setVideoSleep(0);const el=ref.current;if(el&&!el.paused)el.pause();setNextIn(null);setSlept(true)},1000);return()=>clearInterval(id)},[sleep.until])
 const nearEnd=!!onNext&&nextIn==null&&!stamps.some(isEnding)&&dur>120&&dur-nowT<60&&dur-nowT>1
 // Auto-play the next episode after a short, cancellable countdown (or, after AUTO_CHAIN
 // episodes started this way with nobody touching the app, the question "Still watching?").
 const[askStill,setAskStill]=useState(false)
 useEffect(()=>{setAskStill(false)},[video?.streamUrl])
 const countDown=(n:number)=>{if(autoChain>=AUTO_CHAIN){setAskStill(true);return}setNextIn(n)}
 useEffect(()=>{if(nextIn==null)return;if(nextIn<=0){setNextIn(null);autoChain++;onNext?.();return}const id=setTimeout(()=>setNextIn(n=>n==null?null:n-1),1000);return()=>clearTimeout(id)},[nextIn])
 useEffect(()=>()=>{if(watchTick.current.acc>=1)bumpWatch({s:watchTick.current.acc});watchTick.current.acc=0},[video?.streamUrl])
 // Subtitle style (size / colour / background) and timing offset.
 const updSub=(patch:any)=>setSubStyle(x=>{const n={...x,...patch};try{localStorage.setItem('subStyle',JSON.stringify({...n,offset:0}))}catch{}return n})
 const cueBase=useRef(new WeakMap<any,[number,number]>())
 // (Subtitles made for the film at another speed are also stretched: scale, found by the automatic timing.)
 const[subScale,setSubScale]=useState(1)
 useEffect(()=>{const apply=()=>{const el=ref.current;if(!el)return;for(let i=0;i<el.textTracks.length;i++){const cues=el.textTracks[i].cues;if(!cues)continue;for(let j=0;j<cues.length;j++){const c:any=cues[j];let b=cueBase.current.get(c);if(!b){b=[c.startTime,c.endTime];cueBase.current.set(c,b)}const st=Math.max(0,b[0]*subScale+subStyle.offset),en=Math.max(st+0.05,b[1]*subScale+subStyle.offset);if(Math.abs(c.startTime-st)>0.001||Math.abs(c.endTime-en)>0.001){c.startTime=st;c.endTime=en}}}};apply();if(!subStyle.offset&&subScale===1)return;const id=setInterval(apply,1000);return()=>clearInterval(id)},[subStyle.offset,subScale,video?.streamUrl])
 // ---- Subtitles put back in time by themselves (features/sub-sync-run.ts) ----
 // On demand ("Auto"), and by itself for subtitles found online (they are often made for
 // another cut of the film). The change can be undone.
 const[sync,setSync]=useState<{state:'idle'|'busy'|'done'|'fail',text:string,undo:{offset:number,scale:number}|null,auto?:boolean}>({state:'idle',text:'',undo:null})
 const syncAbort=useRef<AbortController|null>(null),syncedSubs=useRef(new Set<string>())
 // A timing found for one subtitle file is for that file only (a translation of it shares it):
 // other subtitles put back the timing there was before it (or the one found for them), coming
 // back to the file brings its timing back, another video starts again. Turning subtitles off
 // changes nothing.
 type Timing={offset:number,scale:number}
 const syncFor=useRef<{key:string,before:Timing}|null>(null),syncMemo=useRef(new Map<string,Timing&{before:Timing}>()),lastKey=useRef('')
 const curSub:any=subIndex>=0?extSubs[subIndex]:null
 const subKey=curSub?String(video?.streamUrl||'')+'|'+String(curSub.base||curSub.id||('#'+subIndex)):''
 const putTiming=(x:Timing)=>{updSub({offset:x.offset});setSubScale(x.scale)}
 useEffect(()=>{syncAbort.current?.abort();setSync({state:'idle',text:'',undo:null});lastKey.current='';syncMemo.current.clear();const s=syncFor.current;if(!s)return;syncFor.current=null;putTiming(s.before)},[video?.streamUrl])
 useEffect(()=>{if(!subKey||subKey===lastKey.current)return;const prev=lastKey.current;lastKey.current=subKey;if(!prev)return
  syncAbort.current?.abort();setSync({state:'idle',text:'',undo:null})
  const s=syncFor.current,memo=syncMemo.current.get(subKey),now={offset:subStyle.offset,scale:subScale}
  if(s&&s.key===prev){syncMemo.current.set(prev,{...now,before:s.before});if(memo){syncFor.current={key:subKey,before:memo.before};putTiming(memo)}else{syncFor.current=null;putTiming(s.before)}}
  else if(memo){syncFor.current={key:subKey,before:now};putTiming(memo)}},[subKey])
 const runSync=async(auto=false)=>{
  const el=ref.current,entry:any=extSubs[subIndex];if(!el||!entry?.text)return
  const cues=vttCues(entry.text);if(cues.length<8){if(!auto)setSync({state:'fail',text:t('Not enough subtitle lines to compare.'),undo:null});return}
  syncAbort.current?.abort();const ac=new AbortController();syncAbort.current=ac
  const key=subKey,before=syncFor.current?.key===key?syncFor.current.before:{offset:subStyle.offset,scale:subScale}
  setSync({state:'busy',text:t('Reading the sound of the film…'),undo:null,auto})
  const r=await findTiming(el,String(video?.streamUrl||el.currentSrc||''),cues,(step,done,total)=>{if(!ac.signal.aborted)setSync({state:'busy',text:step==='reading'?t('Reading the sound of the film…'):t('Listening to the film… {n} / {total} s',{n:done||0,total:total||0}),undo:null,auto})},ac.signal,auto).catch(()=>null)
  if(ac.signal.aborted)return
  const fail=(text:string)=>setSync({state:'fail',text,undo:null,auto})
  if(!r)return fail(t('The sound of this video cannot be read here: set the timing by hand.'))
  if(!r.ok)return fail(r.why==='no-speech'?t('No speech heard here: try again during a dialogue.'):r.why==='few-lines'?t('Not enough subtitle lines here to compare: try again a bit further in the film.'):t('The right timing could not be found for sure: set it by hand.'))
  putTiming(r);syncFor.current={key,before};syncMemo.current.set(key,{offset:r.offset,scale:r.scale,before})
  const moved=Math.abs(r.offset-before.offset)>0.05||r.scale!==before.scale,n=(r.offset>0?'+':'')+r.offset.toFixed(1).replace('.',',')
  setSync({state:'done',text:moved?t('Subtitles moved by {n} s.',{n})+(r.scale!==1?' '+t('Speed adjusted to the film.'):''):t('The subtitles were already in time.'),undo:moved?before:null,auto})
 }
 const undoSync=()=>{const u=sync.undo;if(!u)return;putTiming(u);syncFor.current=null;syncMemo.current.delete(subKey);setSync({state:'idle',text:'',undo:null})}
 const cancelSync=()=>{syncAbort.current?.abort();setSync({state:'idle',text:'',undo:null})}
 // (A result found by itself shows over the film for a few seconds, with a way back.)
 useEffect(()=>{if(!sync.auto||sync.state==='busy'||sync.state==='idle')return;const id=setTimeout(()=>setSync(s=>s.auto?{...s,auto:false}:s),8000);return()=>clearTimeout(id)},[sync.auto,sync.state])
 const tapSeek=useDoubleTapSeek(ref,video?.streamUrl);const[mini,setMini]=useState(false)
 // Full screen is the whole player (features/player-full.ts); the phone keeps the system's.
 const shell=!nativePlayer(),{full,idle}=usePlayerFull(ref)
 // PC: the window itself becomes a small video window above the other programs (electron/mini-window.cjs),
 // so the subtitles stay (Chromium's own picture-in-picture shows no subtitles).
 const setMiniMode=async(on:boolean)=>{const api=(window as any).novelReader;try{await api?.miniWindow?.(on)}catch{};document.documentElement.classList.toggle('mini-mode',on);setMini(on);if(!on)setTimeout(()=>ref.current?.scrollIntoView({block:'center'}),80)}
 useEffect(()=>{if(!mini)return;const k=(e:KeyboardEvent)=>{if(e.key==='Escape')setMiniMode(false)};window.addEventListener('keydown',k);return()=>{window.removeEventListener('keydown',k)}},[mini])
 useEffect(()=>()=>{if(document.documentElement.classList.contains('mini-mode')){document.documentElement.classList.remove('mini-mode');(window as any).novelReader?.miniWindow?.(false)}},[])
 const pip=async()=>{const el:any=ref.current;if(!nativePlayer()&&typeof (window as any).novelReader?.miniWindow==='function'){setMiniMode(!mini);return}try{if(nativePlayer()){if(!await androidMiniPlayer(el))throw Error('pip')}else if((document as any).pictureInPictureElement)await (document as any).exitPictureInPicture();else if(el?.requestPictureInPicture)await el.requestPictureInPicture()}catch(e:any){setPlayError(t('The mini player is not available for this video.'))}}
 useVideoShortcuts(ref,!!video?.streamUrl,{onNext,onPrev})
 useMediaSession(ref,!!video?.streamUrl,{title:info?.title||String(video?.videoTitle||'NovelReader'),artist:info?.kind==='movie'||!info?.episode?'NovelReader':(info.season&&info.kind==='series'?t('Season {s} · Episode {n}',{s:info.season,n:info.episode}):t('Episode {n}',{n:info.episode})),art:info?.cover},{onNext,onPrev})
 // Some hosts give an HLS playlist under an address without ".m3u8": when such a
 // "file" cannot be decoded, its first bytes are checked and it is played as HLS.
 const[asHls,setAsHls]=useState('')
 const hlsProbe=useRef('')
 const refused=useRef('')
 const sniffHls=async()=>{const u=String(video?.streamUrl||'');refused.current='';if(!u.includes('/api/v1/proxy?')||hlsProbe.current===u)return false;hlsProbe.current=u;try{const r=await fetch(u,{headers:{Range:'bytes=0-1023'}});const text=new TextDecoder().decode(await firstBytes(r,1024)).replace(/^\uFEFF/,'').trimStart();if(text.startsWith('#EXTM3U')){console.log('[novelreader] stream is an HLS playlist without .m3u8, switching');setAsHls(u);return true}if(r.status>=400||/^<(!doctype|html)/i.test(text))refused.current=r.status>=400?String(r.status):'HTML'}catch{}return false}
 // Watch party, "send my video": a video loaded without permission to capture it is loaded
 // again with it, at the same position (the party says so with 'nr-party-capture').
 const[capture,setCapture]=useState(0)
 useEffect(()=>{const f=(e:Event)=>{const el=ref.current,u=String(video?.streamUrl||'');if(!el||hlsRef.current||el.crossOrigin||!capturable(u))return;const d=(e as CustomEvent).detail;if(d)d.ok=true;save(el);setCapture(n=>n+1)};window.addEventListener('nr-party-capture',f);return()=>window.removeEventListener('nr-party-capture',f)},[video?.streamUrl])
 // Loaded in the background as soon as a player shows; the video waits for it only when it is an HLS stream.
 const[hlsWaited,setHlsWaited]=useState(0)
 useEffect(()=>{loadHls().catch(()=>{})},[])
 useEffect(()=>{const el=ref.current;if(!el||!video?.streamUrl)return;{const u=String(video.streamUrl).toLowerCase(),r=String(video.videoUrl||video.url||video.link||'').toLowerCase();if(!Hls&&(r.includes('.m3u8')||r.includes('/playlist')||u.includes('/api/v1/hls?')||asHls)){loadHls().then(()=>setHlsWaited(n=>n+1)).catch(()=>{});return}}window.dispatchEvent(new Event('nr-player-reload'));externalAudioStarted.current=false;setPlayError('');setStarted(null);setNowT(0);setNextIn(null);setHlsAudios([]);setElAudios([]);setHlsSubs([]);setAudioIndex(0);setSubIndex(-1);const url0=String(video.streamUrl),url=asHls===url0?url0.replace('/api/v1/proxy?','/api/v1/hls?'):url0;const raw=String(video.videoUrl||video.url||video.link||'').toLowerCase();const streamRaw=url.toLowerCase();let hls:HlsT|null=null;let netFails=0,mediaFails=0,mediaAt=0
  // The highest level allowed (Settings › Video, or the quality for mobile data), and lower
  // when the connection proved too slow for it (lowerQuality).
  let slowCap=-1
  const capQuality=()=>{if(!hls)return;const lv:any[]=(hls as any).levels||[];let cap=capLevelIndex(lv,qualityCapHeight());if(slowCap>=0)cap=cap<0?slowCap:Math.min(cap,slowCap);if(lv.length>1&&hls.autoLevelCapping!==cap){hls.autoLevelCapping=cap;console.log('[novelreader] quality-cap',{height:qualityCapHeight(),level:cap,levels:lv.map((l:any)=>l?.height||0)})}}
  const ready=()=>{restoreVolume(el);syncElementAudio(el);const p=readMediaPos(key);if(p&&!p.done&&p.t>5&&p.t<(el.duration||Infinity)-10&&Math.abs(el.currentTime-p.t)>1)el.currentTime=p.t;if(!externalAudioStarted.current&&sourceAudios.some((x:any)=>x?.streamUrl)){const preferred=Math.max(0,sourceAudios.findIndex((x:any)=>/english/i.test(String(x?.lang||x?.language||x?.name||x?.label||''))));externalAudioStarted.current=true;console.log('[novelreader] external-audio-autostart',{preferred,lang:sourceAudios[preferred]?.lang||sourceAudios[preferred]?.language||''});setTimeout(()=>setAudio(preferred),0)}}
  const syncTracks=()=>{if(!hls)return;const aa=[...(hls.audioTracks||[])],ss=[...(hls.subtitleTracks||[])];setHlsAudios(aa);setHlsSubs(ss);const cur=hls.audioTrack>=0?hls.audioTrack:0,ai=!aa.length?-1:audioChosen.current===String(video?.streamUrl||'')?cur:pickTrack(aa,cur,String(localStorage.getItem('novelreader:player:audio')||''));if(ai>=0&&hls.audioTrack!==ai)hls.audioTrack=ai;setAudioIndex(ai>=0?ai:0);setSubIndex(hls.subtitleTrack??-1);console.log('[novelreader] hls-tracks',{audioTrack:hls.audioTrack,audioTracks:aa.map((x:any,i:number)=>({i,name:x?.name,lang:x?.lang,default:x?.default,groupId:x?.groupId,url:x?.url})),subtitleTrack:hls.subtitleTrack,subtitleTracks:ss.map((x:any,i:number)=>({i,name:x?.name,lang:x?.lang,default:x?.default,groupId:x?.groupId,url:x?.url}))})}
  const logHlsManifest=async()=>{if(!import.meta.env.DEV)return;try{const r=await fetch(url);const body=await r.text();const all=body.split(/\r?\n/).filter(Boolean),lines=all.slice(0,80);const tags=lines.filter(x=>x.startsWith('#EXT-X-STREAM-INF')||x.startsWith('#EXT-X-MEDIA')||x.startsWith('#EXT-X-MAP')||x.startsWith('#EXT-X-KEY'));const media=all.filter(x=>!x.startsWith('#')).slice(0,3);console.log('[novelreader] hls-manifest',{status:r.status,type:r.headers.get('content-type'),tags,media,preview:lines.slice(0,30)});const codecs=tags.flatMap(x=>Array.from(x.matchAll(/CODECS="([^"]+)"/g)).map(m=>m[1]));console.log('[novelreader] hls-codecs',{codecs:[...new Set(codecs)]});console.log('[novelreader] media-capabilities',{aac:el.canPlayType('audio/mp4; codecs="mp4a.40.2"'),ac3:el.canPlayType('audio/mp4; codecs="ac-3"'),eac3:el.canPlayType('audio/mp4; codecs="ec-3"'),mp3:el.canPlayType('audio/mpeg')})}catch(e:any){console.warn('[novelreader] hls-manifest probe failed',e?.message||String(e))}}
  el.addEventListener('loadedmetadata',ready)
  // How long the video took to start, step by step (lib/start-log.ts): shown under the player, in
  // Settings › Video and in problem reports.
  const firstPicture=()=>{el.removeEventListener('playing',firstPicture);const title=String(video?.videoTitle||video?.title||''),v=startPicture(title);if(!v)return
   const line=startLine(v,title);console.log('[novelreader] '+line);noteForReport(line);setStarted(v)}
  el.addEventListener('playing',firstPicture)
  if((raw.includes('.m3u8')||raw.includes('/playlist')||streamRaw.includes('/api/v1/hls?'))&&Hls.isSupported()){hls=new Hls({startFragPrefetch:true,startPosition:resumeAt(readMediaPos(key)),maxBufferLength:onMobileData()?30:60,maxMaxBufferLength:onMobileData()?60:120,fragLoadPolicy:{default:{maxTimeToFirstByteMs:20000,maxLoadTimeMs:90000,timeoutRetry:{maxNumRetry:4,retryDelayMs:500,maxRetryDelayMs:4000},errorRetry:{maxNumRetry:6,retryDelayMs:1000,maxRetryDelayMs:8000}}}});hlsRef.current=hls;(window as any).__hlsForTest?.(hls);hls.on(Hls.Events.FRAG_LOADED,()=>{netFails=0});hls.loadSource(url);hls.attachMedia(el);hls.on(Hls.Events.MANIFEST_PARSED,()=>{capQuality();syncTracks();logHlsManifest();el.muted=false;if(el.volume===0)el.volume=.8;el.play().catch(()=>{})});hls.on(Hls.Events.AUDIO_TRACKS_UPDATED,syncTracks);hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED,syncTracks);hls.on(Hls.Events.BUFFER_CODECS,(_e,data:any)=>{const audio=data?.audio,videoTrack=data?.video;console.log('[novelreader] hls-buffer-codecs',{audio:audio?{codec:audio.codec,container:audio.container,levelCodec:audio.levelCodec,metadata:audio.metadata}:null,video:videoTrack?{codec:videoTrack.codec,container:videoTrack.container,levelCodec:videoTrack.levelCodec}:null});if(!audio){console.warn('[novelreader] hls-no-audio',{message:'No audio elementary stream was found in the HLS media segments.',videoCodec:videoTrack?.codec||null,sourceAudioMetadata:sourceAudios});setPlayError(t('This stream contains video but no audio stream. Trying another quality/source may provide audio.'))}if(audio?.codec){const c=String(audio.codec).toLowerCase();const unsupported=(c.includes('ac-3')||c.includes('ac3')||c.includes('ec-3')||c.includes('eac3'))&&!el.canPlayType('audio/mp4; codecs="'+audio.codec+'"');if(unsupported)setPlayError('Audio codec '+audio.codec+' is not supported by this Electron build. Video can play, but this stream needs local audio transcoding.') }});
  hls.on(Hls.Events.AUDIO_TRACK_SWITCHED,(_e,d:any)=>{setAudioIndex(Number(d?.id??hls?.audioTrack??0))});hls.on(Hls.Events.SUBTITLE_TRACK_SWITCH,(_e,d:any)=>{setSubIndex(Number(d?.id??hls?.subtitleTrack??-1))});hls.on(Hls.Events.ERROR,(_evt,data:any)=>{if(!data.fatal)return;if(data.type===Hls.ErrorTypes.NETWORK_ERROR){netFails++;const code=data?.response?.code;console.warn('[novelreader] hls-network-error',{details:data?.details,code,attempt:netFails});if(netFails>=2&&onUnsupported){setPlayError(t('This video server is not responding{code}. Trying another stream…',{code:code?' (HTTP '+code+')':''}));hls?.destroy();setTimeout(()=>onUnsupported(),250);return}if(netFails>=2){setPlayError(t('This video server is not responding{code}. Pick another quality or server.',{code:code?' (HTTP '+code+')':''}));hls?.destroy();return}hls?.startLoad()}else if(data.type===Hls.ErrorTypes.MEDIA_ERROR){
     // A decoding error is repaired in steps: reset the decoder; if it comes back within 20 s,
     // reset it with the other audio format; a third time, this stream is given up (another
     // one is tried at the same position) instead of resetting for ever on a frozen picture.
     const at=Date.now();if(at-mediaAt>20000)mediaFails=0;mediaAt=at;mediaFails++;console.warn('[novelreader] hls-media-error',{details:data?.details,attempt:mediaFails})
     if(mediaFails===1)hls?.recoverMediaError()
     else if(mediaFails===2){hls?.swapAudioCodec();hls?.recoverMediaError()}
     else{hls?.destroy();if(onUnsupported)tryAnother('decoding error',t('This stream cannot be decoded on this device. Trying another stream…'),el);else setPlayError(t('This stream cannot be decoded on this device. Pick another quality or server.'))}
    }else{setPlayError(t('The video stream stopped because the HLS player could not recover.'));hls?.destroy()}})}
  else{hlsRef.current=null
   // Watch party: this video can be sent to a friend only when it was loaded with permission
   // to capture it. Asked for when a party is on, or when the party asks later (below).
   if(capturable(url)&&(capture>0||party.snap.status==='ready'))el.crossOrigin='anonymous';else if(el.hasAttribute('crossorigin'))el.removeAttribute('crossorigin')
   el.src=url;el.play().catch(()=>{})}
  // Stall watchdog: if playback should be running but the time has not moved for a
  // while (segment request stuck, buffer hole), nudge the loader, skip the hole,
  // then move to another server at the same position.
  // No picture: the time runs but no frame is ever shown (a video format this PC
  // cannot decode, e.g. HEVC / x265 or AV1). Another quality is tried by itself.
  // (Counted only while the video is on screen in a window in front: a hidden video is not drawn,
  // and would look like one without a picture.)
  const onScreen=()=>{if(document.visibilityState!=='visible')return false;const r=el.getBoundingClientRect();return r.width>40&&r.height>30&&r.bottom>0&&r.right>0&&r.top<innerHeight&&r.left<innerWidth}
  let npSeen=0,npLast=-1;const npWatch=window.setInterval(()=>{if(el.paused||el.seeking||el.readyState<2||!onScreen()){npLast=-1;return}if(npLast>=0&&el.currentTime>npLast)npSeen+=el.currentTime-npLast;npLast=el.currentTime;if(npSeen<4)return;window.clearInterval(npWatch)
   const q=(el as any).getVideoPlaybackQuality?.(),frames=q?Number(q.totalVideoFrames):Number((el as any).webkitDecodedFrameCount)
   if(!((window as any).__forceNoPicture||el.videoWidth===0||frames===0))return
   console.warn('[novelreader] no-picture',{frames,width:el.videoWidth,video:video?.videoTitle})
   // (Not stopped before another one is taken: if none is, this one goes on, in case the picture is there after all.)
   if(onUnsupported){save(el);setPlayError(t('This PC cannot show the picture of this quality (video format not supported). Trying another quality…'));setTimeout(()=>{if(onUnsupported('no picture')===false)setPlayError(t('This PC cannot show the picture of this quality (video format not supported). Pick another quality.'))},250)}else setPlayError(t('This PC cannot show the picture of this quality (video format not supported). Pick another quality.'))},500)
  // Still receiving the video, only slowly (the buffer grows): a slow connection, not a broken
  // server. A lower quality and some patience (up to a minute) instead of another server.
  let lastT=-1,stalled=0,lastBuf=-1,dataAt=Date.now(),slowWaits=0
  const bufEnd=()=>{const b=el.buffered;let end=0;for(let i=0;i<b.length;i++)end=Math.max(end,b.end(i));return end}
  const lowerQuality=()=>{const lv:any[]=(hls as any)?.levels||[];if(!hls||lv.length<2)return;const cur=hls.currentLevel>=0?hls.currentLevel:lv.length-1;if(cur>0){slowCap=cur-1;hls.nextLevel=cur-1;hls.autoLevelCapping=cur-1;console.warn('[novelreader] playback-slow: lower quality',{level:cur-1})}}
  const watch=window.setInterval(()=>{const be=bufEnd();if(be>lastBuf+0.05){lastBuf=be;dataAt=Date.now()}
   if(el.paused||el.ended||el.seeking){stalled=0;lastT=el.currentTime;return}if(el.readyState>=3&&el.currentTime!==lastT){stalled=0;slowWaits=0;setSlow(false);lastT=el.currentTime;return}if(el.currentTime!==lastT){lastT=el.currentTime;stalled=0;return}stalled++
   if(stalled===3){console.warn('[novelreader] playback-stall: restarting segment loader',{t:el.currentTime});hls?.startLoad(el.currentTime)}
   else if(stalled===5){const b=el.buffered;for(let i=0;i<b.length;i++){if(b.start(i)>el.currentTime&&b.start(i)-el.currentTime<3){console.warn('[novelreader] playback-stall: skipping buffer hole');el.currentTime=b.start(i)+0.05;return}}el.currentTime=el.currentTime+0.1;hls?.recoverMediaError()}
   else if(stalled>=10){stalled=0
    if(Date.now()-dataAt<12000&&slowWaits<3){slowWaits++;lowerQuality();setSlow(true);console.warn('[novelreader] playback-slow: still loading, waiting',{wait:slowWaits});return}
    save(el)
    if(onUnsupported){console.warn('[novelreader] playback-stall: switching server');setPlayError(t('This server stopped sending the video. Switching to another server at the same position…'));setTimeout(()=>{if(onUnsupported('stall')===false)setPlayError(t('The video is stuck. Pick another quality or server.'))},250)}
    else{setPlayError(t('The video is stuck. Pick another quality or server.'))}}},2000)
  const kick=()=>{if(el.readyState<3)hls?.startLoad(el.currentTime)};el.addEventListener('play',kick)
  // Mobile data comes or goes while it plays: the highest quality and what is kept in advance follow.
  const offData=watchMobileData(m=>{if(!hls)return;hls.config.maxBufferLength=m?30:60;hls.config.maxMaxBufferLength=m?60:120;capQuality()})
  // The app is closed while it plays: the position is kept to the second.
  const bye=()=>save(el);window.addEventListener('pagehide',bye)
  return()=>{offData();window.clearInterval(watch);window.clearInterval(npWatch);el.removeEventListener('play',kick);el.removeEventListener('playing',firstPicture);window.removeEventListener('pagehide',bye);save(el);el.removeEventListener('loadedmetadata',ready);hls?.destroy();hlsRef.current=null;el.removeAttribute('src');el.load()}
 },[video?.streamUrl,key,asHls,hlsWaited,capture])
 const choices=(variants||[]).filter(Boolean),label=(v:any,i:number)=>String(v.videoTitle||v.title||v.quality||v.resolution||('Stream '+(i+1)))
 // In the list: the server's name when there are several (and its own name does not say it), and
 // the languages of its audio once known from something else than its name (lib/audio-lang.ts).
 const hosterCount=new Set(choices.map((v:any)=>String(v?.hosterName||'')).filter(Boolean)).size
 const optionText=(v:any,i:number)=>{const l=label(v,i),h=String(v?.hosterName||''),g=guessAudio(v,{title:titleId||'',kind:info?.kind})
  const langs=g&&g.how!=='label'?[g.lang,...(g.langs||[])].filter((x,k,a)=>x&&a.indexOf(x)===k).map(x=>audioLangName(x,true)).join(', '):''
  return(hosterCount>1&&h&&!l.toLowerCase().includes(h.toLowerCase())?h+' · ':'')+l+(langs?' · '+langs:'')}
 // Sources like Anichi publish sub and dub as separate streams ("HD-1 - Sub - 1080p" /
 // "HD-1 - Dub - 1080p"); offer them as an Audio choice that switches stream.
 const AUDIO_KIND=/(?:^|[\s\-\[(|])(H-Sub|S-Sub|SoftSub|A-Dub|Sub|Dub)(?=$|[\s\-\])|])/i
 const kindOf=(v:any,i:number)=>{const m=label(v,i).match(AUDIO_KIND);return m?m[1]:''}
 const kinds=[...new Set(choices.map((v:any,i:number)=>kindOf(v,i)).filter(Boolean))] as string[]
 const kindName=(k:string)=>/dub/i.test(k)?t('{kind} (dubbed audio)',{kind:k}):t('{kind} (original audio)',{kind:k})
 const currentKind=kindOf(video,choices.indexOf(video))
 const switchKind=(k:string)=>{const cur=label(video,choices.indexOf(video));const target=cur.replace(AUDIO_KIND,(m:string,g:string)=>m.replace(g,k));const v=choices.find((x:any,i:number)=>label(x,i)===target)||choices.find((x:any,i:number)=>kindOf(x,i)===k);if(!v||v===video)return;localStorage.setItem('novelreader:player:quality',label(v,choices.indexOf(v)));onVariant?.(v)}
 const audios=hlsAudios.length?hlsAudios:sourceAudios,subs=hlsSubs.length?hlsSubs:sourceSubs,trackName=(x:any,fallback:string)=>String(x?.name||x?.label||x?.lang||x?.language||fallback)
 const useElAudio=!hlsAudios.length&&!sourceAudios.some((x:any)=>x?.streamUrl)&&elAudios.length>1
 const setAudio=(i:number)=>{setAudioIndex(i);audioChosen.current=String(video?.streamUrl||'');if(useElAudio){const chosen=elAudios[i];const l=String(chosen?.name||chosen?.lang||'');if(l)localStorage.setItem('novelreader:player:audio',l);enableElAudio(ref.current,i);return}const chosen=sourceAudios[i]||hlsAudios[i];const chosenLang=String(chosen?.lang||chosen?.language||chosen?.name||chosen?.label||'');if(chosenLang)localStorage.setItem('novelreader:player:audio',chosenLang);const el=ref.current as any;if(el){el.muted=false;if(el.volume===0)el.volume=.8}const h=hlsRef.current;if(h&&hlsAudios.length){h.audioTrack=i;h.startLoad();return}if(sourceAudios[i]?.streamUrl){const ae=audioRef.current;if(!ae)return;externalAudioStarted.current=true;console.log('[novelreader] external-audio-start',{index:i,lang:sourceAudios[i]?.lang||sourceAudios[i]?.language||'',url:sourceAudios[i]?.streamUrl});audioHlsRef.current?.destroy();audioHlsRef.current=null;ae.pause();ae.removeAttribute('src');const au=String(sourceAudios[i].streamUrl);if(Hls.isSupported()){const ah=new Hls({maxBufferLength:60});audioHlsRef.current=ah;ah.loadSource(au);ah.attachMedia(ae);ah.on(Hls.Events.MANIFEST_PARSED,()=>{if(ref.current){ae.currentTime=ref.current.currentTime;ae.volume=ref.current.volume;ae.muted=false;ref.current.muted=true;console.log('[novelreader] external-audio-ready',{index:i,lang:sourceAudios[i]?.lang||sourceAudios[i]?.language||'',url:au});if(!ref.current.paused)ae.play().catch((e:any)=>console.warn('[novelreader] external-audio-play failed',e?.message||String(e)))}});ah.on(Hls.Events.ERROR,(_e,d:any)=>{console[d?.fatal?'error':'warn']('[novelreader] external-audio-hls-error',{fatal:d?.fatal,type:d?.type,details:d?.details,response:d?.response,reason:d?.reason})})}else{ae.src=au;ae.currentTime=el.currentTime;el.muted=true;ae.play().catch(()=>{})}return}if(el?.audioTracks)for(let n=0;n<el.audioTracks.length;n++)el.audioTracks[n].enabled=n===i}
 const setSubtitle=(i:number)=>{setSubIndex(i);if(i<0)localStorage.setItem('novelreader:player:subtitle','off');else{const chosen=(hlsSubs.length?hlsSubs:extSubs.length?extSubs:sourceSubs)[i];localStorage.setItem('novelreader:player:subtitle',String(chosen?.name||chosen?.lang||chosen?.language||chosen?.label||i))}const h=hlsRef.current;if(h&&hlsSubs.length){h.subtitleTrack=i;return}if(extSubs.length){showExtSub(extSubs,i);return}const el=ref.current;if(!el)return;for(let n=0;n<el.textTracks.length;n++)el.textTracks[n].mode=n===i?'showing':'disabled'}
 const selectableAudios=hlsAudios.length?audios:useElAudio?elAudios:sourceAudios.filter((x:any)=>x?.streamUrl),selectableSubs=hlsSubs.length?subs:extSubs
 // The language of the audio (features/audio-lang.tsx): the chip, its panel, and a word when it is
 // not one wanted (another track of this stream in one of them, else onWrongAudio: main.tsx).
 const audioLang=useAudioLang({video,tracks:selectableAudios,trackIndex:audioIndex,kind:info?.kind,title:titleId||'',onTrack:setAudio,onWrongAudio})
 useEffect(()=>{if(!video?.streamUrl||hlsAudios.length||externalAudioStarted.current)return;const preferred=Math.max(0,pickTrack(sourceAudios,0,localStorage.getItem('novelreader:player:audio')||'English'));if(sourceAudios[preferred]?.streamUrl){externalAudioStarted.current=true;console.log('[novelreader] external-audio-autostart',{preferred,lang:sourceAudios[preferred]?.lang||sourceAudios[preferred]?.language||''});setAudio(preferred)}},[video?.streamUrl,hlsAudios.length,sourceAudios.map((x:any)=>String(x?.streamUrl||'')).join('|')])
 useEffect(()=>()=>{audioHlsRef.current?.destroy();audioHlsRef.current=null},[])

 // A provider can return a playable advertisement as if it were the episode.
 // There is no reliable way to recognise that from HTMLVideoElement metadata.
 // Give the viewer an explicit escape hatch; never pretend an ad was detected.
 const reportAdvertisement=()=>{
  const hasAlternative=choices.some((v:any)=>v&&String(v.streamUrl)!==String(video?.streamUrl))
  if(hasAlternative&&onUnsupported&&onUnsupported('advertisement')!==false)return
  setAdNotice(t('This server is showing an advertisement instead of the episode. No other stream is available here. Try a different video source.'))
 }
 useEffect(()=>{setAdNotice('')},[video?.streamUrl])
 const showKinds=!selectableAudios.length&&kinds.length>1
 return <div className={'remote-player'+(shell?' shell':'')+(mini?' mini-on':'')+(full?' full':'')+(full&&idle?' idle':'')}>{true?<div className="player-trackbar">{showKinds&&<label>{t('Audio')}<select value={currentKind} onChange={e=>switchKind(e.target.value)}>{kinds.map(k=><option key={k} value={k}>{kindName(k)}</option>)}</select></label>}{choices.length>1&&<label>{t('Quality')}<select value={choices.indexOf(video)} onChange={e=>{const v=choices[Number(e.target.value)];localStorage.setItem('novelreader:player:quality',label(v,Number(e.target.value)));onVariant?.(v)}}>{choices.map((v:any,i:number)=><option key={i} value={i}>{optionText(v,i)}</option>)}</select></label>}{audioLang.button}{pending?<span className="servers-coming" role="status"><span className="spinner" aria-hidden="true"/>{plural(pending,'{n} more server on its way…','{n} more servers on their way…')}</span>:null}{selectableAudios.length>0&&<label>{t('Audio')}<select value={Math.min(audioIndex,selectableAudios.length-1)} onChange={e=>setAudio(Number(e.target.value))}>{selectableAudios.map((x:any,i:number)=><option key={i} value={i}>{trackName(x,'Audio '+(i+1))}</option>)}</select></label>}{selectableSubs.length>0&&<label>{t('Subtitles')}<select value={subIndex} onChange={e=>setSubtitle(Number(e.target.value))}><option value={-1}>{t('Off')}</option>{selectableSubs.map((x:any,i:number)=><option key={i} value={i}>{trackName(x,'Subtitle '+(i+1))}</option>)}</select></label>}{finder.button}{cast.button}{shell&&!mini&&<button className="trackbtn player-full" onClick={()=>togglePlayerFull(ref.current)} title={full?t('Exit fullscreen')+' (F)':t('Fullscreen')+' (F)'}><Icon name={full?'minimize':'maximize'} inline/><span className="tb-label">{full?t('Exit fullscreen'):t('Fullscreen')}</span></button>}{started&&!pending?<span className="start-time" title={startSteps(started)}>{t('Started in {s}',{s:secs(started.total)})}<span className="sr-only"> ({startSteps(started)})</span></span>:null}<MoreMenu className={"player-more"+(sleep.until||sleep.end?" sleeping":"")} label={sleep.until||sleep.end?t('More player options (sleep timer on)'):t('More player options')}><label className="more-field"><span>{t('Speed')}</span><select value={rate} onChange={e=>{const r=Number(e.target.value);setRate(r);localStorage.setItem('novelreader:player:rate',String(r));if(ref.current)ref.current.playbackRate=r;if(audioRef.current)audioRef.current.playbackRate=r}}><option value={0.5}>0.5×</option><option value={0.75}>0.75×</option><option value={1}>1×</option><option value={1.25}>1.25×</option><option value={1.5}>1.5×</option><option value={1.75}>1.75×</option><option value={2}>2×</option></select></label>{selectableSubs.length>0&&<button aria-expanded={subPanel} onClick={()=>setSubPanel(!subPanel)} title={t('Subtitle style')}><b aria-hidden="true">Aa</b>{t('Subtitle style')}</button>}{typeof document!=='undefined'&&((document as any).pictureInPictureEnabled||nativePlayer()||typeof (window as any).novelReader?.miniWindow==='function')&&<button onClick={pip} title={t('Keep watching in a small window')}><Icon name="minimize" inline/>{t('Mini player')}</button>}<label className="more-field"><span>{t('Sleep timer')}</span><select value={sleep.end?'end':sleep.until?String(sleep.min):'0'} onChange={e=>{const v=e.target.value;setVideoSleep(v==='end'?'end':Number(v));setSlept(false)}}><option value="0">{t('No timer')}</option><option value="end">{t('At the end of this video')}</option>{[15,30,45,60,90].map(n=><option key={n} value={n}>{n===60?t('In 1 hour'):n===90?t('In 1 h 30'):t('In {n} minutes',{n})}</option>)}</select></label>{sleep.until?<p className="more-note sleep-left">{t('Pauses in {n} min',{n:Math.max(1,Math.ceil((sleep.until-Date.now())/60000))})}</p>:sleep.end?<p className="more-note sleep-left">{t('Pauses at the end of this video, without the next episode.')}</p>:null}{started?<p className="start-note">{t('Started in {s}',{s:secs(started.total)})}<small>{startSteps(started)}</small></p>:null}</MoreMenu></div>:null}
  {finder.panel}
  {audioLang.panel}{audioLang.banner}
  {subPanel&&selectableSubs.length>0&&<div className="sub-panel" role="group" aria-label={t('Subtitle style')}>
   <span>{t('Size')}</span><div className="rs-seg">{[['s','S'],['m','M'],['l','L'],['xl','XL']].map(([v,l])=><button key={v} className={subStyle.size===v?'on':''} onClick={()=>updSub({size:v})}>{l}</button>)}</div>
   <span>{t('Colour')}</span><div className="rs-seg">{[['white',t('White')],['yellow',t('Yellow')]].map(([v,l])=><button key={v} className={subStyle.color===v?'on':''} onClick={()=>updSub({color:v})}>{l}</button>)}</div>
   <span>{t('Background')}</span><div className="rs-seg">{[['none',t('None')],['shadow',t('Shadow')],['box',t('Box')]].map(([v,l])=><button key={v} className={subStyle.bg===v?'on':''} onClick={()=>updSub({bg:v})}>{l}</button>)}</div>
   {extSubs.length>0&&window.novelReader.translate&&<><span>{t('Translate')}</span><div className="sub-translate"><SubLangPicker label=""/>{subTr.busy?<span>{t('Translating the subtitles…')}</span>:extSubs[subIndex]?.auto?<span>{'✓ '+t('Translated subtitles shown')}</span>:<button disabled={subIndex<0} onClick={()=>translateSubs(subIndex)}>{t('Translate into {lang}',{lang:trLangName()})}</button>}<label className="sub-auto"><input type="checkbox" checked={subTr.auto} onChange={e=>{localStorage.setItem('subAutoTranslate',e.target.checked?'1':'0');setSubTr(x=>({...x,auto:e.target.checked}))}}/> {t('Always, when there is no subtitle in this language')}</label>{subTr.error&&<small className="sub-err" title={subTr.error.split(' — ').slice(1).join(' — ')||undefined}>{subTr.error.split(' — ')[0]}</small>}</div></>}
   <span>{t('Timing')}</span><div className="sub-timing"><div className="sub-offset"><button onClick={()=>updSub({offset:Math.round((subStyle.offset-0.5)*10)/10})}>−0,5 s</button><b>{(subStyle.offset>0?'+':'')+subStyle.offset.toFixed(1).replace('.',',')+' s'}{subScale!==1?' · ×'+subScale.toFixed(3).replace('.',','):''}</b><button onClick={()=>updSub({offset:Math.round((subStyle.offset+0.5)*10)/10})}>+0,5 s</button>{(subStyle.offset!==0||subScale!==1)&&<button onClick={()=>{putTiming({offset:0,scale:1});syncFor.current=null;syncMemo.current.delete(subKey);setSync({state:'idle',text:'',undo:null})}}>{t('Reset')}</button>}{extSubs[subIndex]?.text&&!hlsSubs.length&&<button className="sub-sync-btn" disabled={sync.state==='busy'} aria-label={t('Auto: put the subtitles in time by themselves')} title={t('Put the subtitles in time by themselves: the sound of the film is compared with the lines')} onClick={()=>runSync()}>{t('Auto')}</button>}</div>
    {sync.state!=='idle'&&<div className={'sub-sync '+sync.state} role="status">{sync.state==='busy'&&<span className="spinner" aria-hidden="true"/>}<span>{sync.text}</span>{sync.undo&&<button onClick={undoSync}>{t('Undo')}</button>}{sync.state==='busy'&&<button onClick={cancelSync}>{t('Cancel')}</button>}</div>}
    {extSubs.some((x:any)=>String(x.id||'').startsWith('online:'))&&<label className="sub-auto-sync"><input type="checkbox" defaultChecked={lsGet('subAutoSync')!=='0'} onChange={e=>lsSet('subAutoSync',e.target.checked?'1':'0')}/> {t('Put subtitles found online in time by themselves')}</label>}</div>
  </div>}<audio ref={audioRef} style={{display:'none'}}/>{fix.node}<div className={'player-stage'+(cast.panel&&!mini?' casting':'')+' cue-'+subStyle.size+' cue-'+subStyle.color+' cue-bg-'+subStyle.bg}>{mini&&<div className="mini-bar"><span className="mini-drag">{info?.title||video?.videoTitle||''}</span><button onClick={()=>setMiniMode(false)} title={t('Back to the app (Esc)')}>{'⤢ '+t('Back to the app')}</button></div>}{cast.panel}{sync.auto&&sync.state==='done'&&sync.undo&&<div className="sub-sync-note" role="status"><span>{sync.text}</span><button onClick={undoSync}>{t('Undo')}</button></div>}{tapSeek}<video ref={ref} controls autoPlay playsInline {...(shell?{controlsList:'nofullscreen',onDoubleClick:(e:React.MouseEvent)=>{e.preventDefault();togglePlayerFull(ref.current)}}:{})} style={{width:'100%',maxHeight:'70vh',background:'#000'}}
  onLoadedMetadata={e=>{e.currentTarget.playbackRate=rate;if(audioRef.current)audioRef.current.playbackRate=rate}} onVolumeChange={e=>{rememberVolume(e.currentTarget);if(audioRef.current)audioRef.current.volume=e.currentTarget.volume}}
  onTimeUpdate={e=>{setNowT(e.currentTarget.currentTime);{const el=e.currentTarget,now=el.currentTime,dt=now-watchTick.current.t;watchTick.current.t=now;if(!el.paused&&!el.seeking&&dt>0&&dt<2.5){watchTick.current.acc+=dt/(el.playbackRate||1);if(watchTick.current.acc>=15){bumpWatch({s:watchTick.current.acc});watchTick.current.acc=0}}}const ae=audioRef.current;if(ae&&audioHlsRef.current&&Math.abs(ae.currentTime-e.currentTarget.currentTime)>.5)ae.currentTime=e.currentTarget.currentTime;const now=Date.now();if(now-lastSave.current>4000){lastSave.current=now;save(e.currentTarget)}}}
  onPlaying={()=>onPlaying?.()} onPlay={()=>{const ae=audioRef.current;if(ae&&audioHlsRef.current){ae.currentTime=ref.current?.currentTime||0;ae.play().catch(()=>{})}}} onPause={e=>{audioRef.current?.pause();save(e.currentTarget)}}
  onEnded={e=>{save(e.currentTarget,true);if(videoSleep.end){setVideoSleep(0);setNextIn(null);setSlept(true)}else if(onNext&&autoNext&&nextIn==null)countDown(5)}} onDurationChange={e=>setDur(Number.isFinite(e.currentTarget.duration)?e.currentTarget.duration:0)}
  onError={async e=>{const c=e.currentTarget.error?.code;if((c===4||c===3)&&await sniffHls())return;if(c===4&&onUnsupported){tryAnother(refused.current?'refused ('+refused.current+')':'not supported',refused.current?t('The server of this quality refused to send the video ({code}). Trying another stream…',{code:refused.current}):t('This quality is not supported by the built-in player. Trying another stream…'),e.currentTarget);return}setPlayError(c===4?t('This stream uses a video or audio format that the built-in player cannot decode.'):t('The video stream could not be played. Try another source or quality.'))}}>{extSubs.map((t:any)=><track key={t.src} kind="subtitles" src={t.src} label={t.label} srcLang={t.lang}/>)}</video>
  {seg&&nextIn==null&&<button className="player-skip" title={seg.from==='aniskip'?t('Times from AniSkip'):undefined} onClick={()=>{const el=ref.current;if(el)el.currentTime=Number(seg.end)}}>{segLabel+' ⏭'}</button>}
  {skipped&&<div className="player-skipped" role="status"><span>{t('Intro skipped')}</span><button onClick={()=>{const el=ref.current;if(el)el.currentTime=skipped.from;setSkipped(null)}}>{t('Watch it')}</button></div>}
  {nearEnd&&!seg&&<button className="player-skip" onClick={()=>onNext?.()}>{t('Next episode')+' ⏭'}</button>}
  {nextIn!=null&&<div className="player-next" role="status"><span>{t('Next episode in {n} s',{n:nextIn})}</span><button className="primary" onClick={()=>{setNextIn(null);onNext?.()}}>{t('Play now')}</button><button onClick={()=>setNextIn(null)}>{t('Cancel')}</button></div>}
  {slept&&<div className="player-next player-still player-slept" role="status"><span>{t('Sleep timer: the video is paused. Good night!')}</span><button className="primary" onClick={()=>{setSlept(false);ref.current?.play().catch(()=>{})}}>{t('Resume')}</button><button onClick={()=>setSlept(false)}>{t('Close')}</button></div>}
  {askStill&&nextIn==null&&<div className="player-next player-still" role="status"><span>{t('Still watching? The next episode waits for you.')}</span><button className="primary" onClick={()=>{autoChain=0;setAskStill(false);onNext?.()}}>{t('Next episode')}</button><button onClick={()=>setAskStill(false)}>{t('Close')}</button></div>}</div>
  {playError&&<div className="anime-toast error player-error"><NoticeText text={playError}/><ReportButton context={playError}/><button aria-label={t('Dismiss')} onClick={()=>setPlayError('')}>×</button></div>}{slow&&!playError&&<div className="anime-toast player-slow" role="status"><span className="spinner" aria-hidden="true"/><span>{t('Slow connection: the video is still loading, in a lighter quality if there is one…')}</span></div>}
  {adNotice&&<div className="anime-toast error" role="status"><NoticeText text={adNotice}/><button aria-label={t('Dismiss')} onClick={()=>setAdNotice('')}>×</button></div>}
  <div className="player-row"><div className="libraryactions"><button disabled={!onPrev} onClick={()=>onPrev?.()}>{'← '+t('Previous')}</button><button disabled={!onNext} onClick={()=>onNext?.()}>{t('Next')+' →'}</button><button onClick={reportAdvertisement} title={t('If an ad replaces the episode, try the next stream')}><><Icon name="alert" inline/>{t('Ad instead of episode?')}</></button></div><small className="player-hint">{playerKeys()} · {t('N/P next/previous')}</small></div>
 </div>
}

