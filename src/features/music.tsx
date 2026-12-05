// Music section: stations composed on the device, online sources (radios, Audius, concerts:
// Discover), the person's own audio files, liked pieces and playlists, and a small player that keeps
// the music going on every page (in the sidebar on the PC, above the bottom bar on a phone). The
// player, the files and the lists are in src/lib/music.ts; the composer in src/lib/music-engine.ts;
// the online sources in src/lib/music-online.ts.
import React,{useEffect,useRef,useState,useSyncExternalStore}from'react'
import{t,plural,getLang}from'../i18n'
import{Icon}from'../ui/common'
import{lsGet,lsSet}from'../lib/util'
import{music,desc,coverNow,coverOf,stationCover,stationName,suggest,STATION_IDS,fmtTime,fmtLong,norm,rememberOnline,onlineFallback,artistOf,type Ctx,type Desc,type Track}from'../lib/music'
import{searchRadios,audiusTrending,audiusSearch,searchShows,showTracks,homeCountry,countryName,AUDIUS_GENRES,type Show,type OnlineItem}from'../lib/music-online'

// ---- Hooks ----------------------------------------------------------------------------------
export const useMusic=()=>{useSyncExternalStore(music.subscribe,music.snapshot);return music}
const useTime=()=>{useSyncExternalStore(music.subscribeTime,music.timeSnapshot);return{at:music.time(),dur:music.duration()}}
/** Something is loaded in the player (the App gives room to the phone's music bar). */
export const useMusicActive=()=>useSyncExternalStore(music.subscribe,()=>!!music.cur())
const usePhone=()=>{const q='(max-width:600px)',[m,setM]=useState(()=>typeof matchMedia==='function'&&matchMedia(q).matches);useEffect(()=>{if(typeof matchMedia!=='function')return;const mq=matchMedia(q),f=()=>setM(mq.matches);mq.addEventListener?.('change',f);return()=>mq.removeEventListener?.('change',f)},[]);return m}
const onPhoneApp=()=>typeof document!=='undefined'&&/\b(android|ios)\b/.test(document.documentElement.className)
// Android keeps the music going with the screen off (MediaPlugin.PlaybackService).
const onAndroidApp=()=>typeof document!=='undefined'&&/\bandroid\b/.test(document.documentElement.className)
const cmp=(a:string,b:string)=>new Intl.Collator(getLang(),{sensitivity:'base',numeric:true}).compare(a,b)

// ---- Words for the stations (and their pieces) -----------------------------------------------
const STATION_DESC:Record<string,()=>string>={lofi:()=>t('68 to 86 BPM, keys and vinyl hiss'),piano:()=>t('Felt piano, waltzes and preludes'),guitar:()=>t('Fingerpicking, open chords'),ambient:()=>t('No tempo, pads and bells'),synth:()=>t('96 to 112 BPM, 80s arpeggios'),house:()=>t('118 to 124 BPM, four on the floor'),rain:()=>t('Steady rain, sometimes a storm'),ocean:()=>t('Slow surf, a wave every 7 to 10 s')}
const subOf=(k:string)=>{const d=desc(k);return d.gen?t('{station} station',{station:stationName(d.gen.st)})+' · '+d.sub:d.sub}
const ctxLabel=(c:Ctx|null)=>!c?'':c.type==='station'?t('{station} station',{station:stationName(c.id)}):c.type==='src'?t(c.name):c.type==='album'||c.type==='artist'||c.type==='show'?c.name:c.type==='list'?music.list(c.id)?.name||t('Playlist'):c.type==='liked'?t('Liked'):c.type==='lib'?t('My music'):t('Queue')

// ---- Covers ------------------------------------------------------------------------------------
// Pictures appear as their row comes near the screen (a library can hold thousands of files).
let io:IntersectionObserver|null=null
const seen=new WeakMap<Element,()=>void>()
function useNear(ref:React.RefObject<HTMLElement|null>){
 const[near,setNear]=useState(false)
 useEffect(()=>{const el=ref.current;if(!el||near)return;if(typeof IntersectionObserver==='undefined'){setNear(true);return}
  if(!io)io=new IntersectionObserver(es=>{for(const e of es)if(e.isIntersecting){seen.get(e.target)?.();io!.unobserve(e.target);seen.delete(e.target)}},{rootMargin:'600px 0px'})
  seen.set(el,()=>setNear(true));io.observe(el);return()=>{io?.unobserve(el);seen.delete(el)}},[near])
 return near
}
// eager: shown at once (the players), not when it comes near the screen (the lists).
// An online picture is shown once it is known to load (and is not a tiny icon); until then, and when
// it does not, a drawn cover. A radio's logo sits whole on a light tile.
const artOk=new Map<string,boolean>()
function useArtOk(u:string){
 const[,setN]=useState(0)
 useEffect(()=>{if(!u||artOk.has(u))return;let live=true;const im=new Image(),done=(ok:boolean)=>{artOk.set(u,ok);if(live)setN(n=>n+1)}
  im.onload=()=>done(im.naturalWidth>=32);im.onerror=()=>done(false);im.src=u;return()=>{live=false}},[u])
 return u?artOk.get(u):undefined
}
function Cover({k,big,eager,className,children}:{k:string,big?:boolean,eager?:boolean,className?:string,children?:React.ReactNode}){
 const ref=useRef<HTMLSpanElement>(null),comes=useNear(ref),near=eager||comes,[url,setUrl]=useState<string|null|undefined>(undefined)
 useEffect(()=>{if(!near)return;let live=true;const now=coverNow(k,!!big);if(now!==undefined){setUrl(now);return}coverOf(k,!!big).then(u=>{if(live)setUrl(u)});return()=>{live=false}},[k,big,near])
 const o=/^https?:/.test(url||'')?desc(k).online:undefined,ok=useArtOk(o?url!:''),shown=o&&!ok?onlineFallback(o,!!big):url
 return <span ref={ref} className={'mu-cov'+(o&&ok&&o.src==='radio'?' mu-cov-logo':'')+(className?' '+className:'')} style={shown?{backgroundImage:'url("'+shown+'")'}:undefined} aria-hidden="true">{children}</span>
}

// ---- Sheets: menus and small windows over the page ----------------------------------------------
type Sheet={title:string,body:()=>React.ReactNode,wide?:boolean}|null
let sheet:Sheet=null,sheetV=0
const sheetSubs=new Set<()=>void>()
const setSheet=(s:Sheet)=>{sheet=s;sheetV++;sheetSubs.forEach(f=>f())}
const closeSheet=()=>setSheet(null)
const useSheet=()=>{useSyncExternalStore(f=>{sheetSubs.add(f);return()=>{sheetSubs.delete(f)}},()=>sheetV);return sheet}
function Act({icon,label,small,onClick,danger,keep,pressed}:{icon:string,label:string,small?:string,onClick:()=>void,danger?:boolean,keep?:boolean,pressed?:boolean}){
 return <button className={'mu-act'+(danger?' danger':'')} aria-pressed={pressed} onClick={()=>{if(!keep)closeSheet();onClick()}}><Icon name={icon}/><span>{label}{small&&<small>{small}</small>}</span></button>
}
function askName(title:string,value:string,label:string,done:(v:string)=>void){
 setSheet({title,body:()=><NameForm value={value} label={label} done={done}/>})
}
function NameForm({value,label,done}:{value:string,label:string,done:(v:string)=>void}){
 const[v,setV]=useState(value),ref=useRef<HTMLInputElement>(null)
 useEffect(()=>{ref.current?.focus();ref.current?.select()},[])
 const ok=()=>{const x=v.trim().replace(/\s+/g,' ');if(!x){ref.current?.focus();return}closeSheet();done(x)}
 return <form className="mu-form" onSubmit={e=>{e.preventDefault();ok()}}><input ref={ref} id="mu-name" value={v} maxLength={80} onChange={e=>setV(e.target.value)} placeholder={t('Playlist name')} aria-label={t('Playlist name')} autoComplete="off"/>
  <div className="libraryactions"><button type="submit" className="primary">{label}</button><button type="button" onClick={closeSheet}>{t('Cancel')}</button></div></form>
}
function confirmSheet(title:string,text:string,label:string,done:()=>void){
 setSheet({title,body:()=><><p className="mu-sheet-text">{text}</p><div className="libraryactions"><button className="primary mu-danger" onClick={()=>{closeSheet();done()}}>{label}</button><button onClick={closeSheet}>{t('Cancel')}</button></div></>})
}
const newList=(then?:(id:string)=>void)=>askName(t('New playlist'),'',t('Create'),name=>{const l=music.newList(name);if(then)then(l.id);else music.say(t('Playlist “{name}” created.',{name}))})
function addToListSheet(k:string){
 setSheet({title:t('Add to a playlist'),body:()=><>{music.lists().map(l=><Act key={l.id} icon="list" label={l.name} small={l.items.includes(k)?t('Already in it'):plural(l.items.length,'{n} piece','{n} pieces')} onClick={()=>music.addToList(l.id,k)}/>)}<Act icon="plus" label={t('New playlist')} keep onClick={()=>newList(id=>music.addToList(id,k))}/></>})
}
/** The actions of one piece. `inList`: the playlist it is shown in, with its place there. */
function trackMenu(k:string,go:Go,inList?:{id:string,i:number}){
 const d=desc(k),list=inList?music.list(inList.id):undefined
 setSheet({title:d.title,body:()=>{const liked=music.isLiked(k);return <>
  {!d.gone&&<><Act icon="skipnext" label={t('Play next')} onClick={()=>music.playNext(k)}/><Act icon="queue" label={t('Add to the queue')} onClick={()=>music.enqueue(k)}/><Act icon="list" label={t('Add to a playlist')} keep onClick={()=>addToListSheet(k)}/><Act icon="heart" label={liked?t('Remove from Liked'):t('Like')} pressed={liked} onClick={()=>music.toggleLike(k)}/></>}
  {list&&inList&&<>{inList.i>0&&<Act icon="up" label={t('Move up')} onClick={()=>music.moveInList(list.id,inList.i,-1)}/>}{inList.i<list.items.length-1&&<Act icon="down" label={t('Move down')} onClick={()=>music.moveInList(list.id,inList.i,1)}/>}<Act icon="x" label={t('Remove from this playlist')} onClick={()=>music.removeFromList(list.id,inList.i)}/></>}
  {d.gone&&!list&&music.isLiked(k)&&<Act icon="x" label={t('Remove from Liked')} onClick={()=>music.toggleLike(k)}/>}
  {d.track?.album&&<Act icon="disc" label={t('Go to the album')} onClick={()=>{music.setNp(false);go('album',albumKey(d.track!))}}/>}
  {d.online?.src==='ia'&&<Act icon="disc" label={t('Go to the concert')} onClick={()=>{music.setNp(false);go('show',k.slice(3).split('/')[0])}}/>}
  {d.online?.page&&<a className="mu-act" href={d.online.page} target="_blank" rel="noreferrer" onClick={closeSheet}><Icon name="globe"/><span>{d.online.src==='audius'?t('Open on Audius'):d.online.src==='ia'?t('Open on archive.org'):t('The radio\'s website')}</span></a>}
  {d.gen&&<Act icon="radio" label={t('Start the {station} station',{station:stationName(d.gen.st)})} onClick={()=>music.playStation(d.gen!.st)}/>}
  {d.track&&<Act icon="trash" danger keep label={t('Remove from my music')} onClick={()=>confirmSheet(t('Remove this piece?'),t('“{title}” leaves your music, your playlists and the queue. The original file, where you picked it, is not touched.',{title:d.title}),t('Remove'),()=>music.removeTrack(d.track!.id))}/>}
 </>}})
}
function queueSheet(){
 setSheet({title:t('Queue'),wide:true,body:()=>{const{items,at}=music.queue(),cur=music.cur(),station=music.ctx()?.type==='station',up=items.slice(at+1)
  if(!cur)return <p className="mu-sheet-text">{t('Nothing is playing.')}</p>
  return <>
   <p className="mu-sheet-text">{station?t('The station composes the next piece while you listen. “Play next”, in the menu of a piece, slips others in.'):up.length?t('After “{title}”:',{title:cur.title}):t('Nothing after “{title}”. The menu of a piece adds some.',{title:cur.title})}</p>
   {up.length>0&&<div className="mu-rows">{up.slice(0,200).map((k,j)=>{const d=desc(k);return <div className="mu-row" key={k+j}><button className="mu-row-main" onClick={()=>{closeSheet();music.jump(at+1+j)}}><Cover k={k}/><span className="mu-meta"><span className="mu-t" dir="auto">{d.title}</span><span className="mu-s" dir="auto">{subOf(k)}</span></span></button>{!(station&&j===up.length-1)&&<button className="iconbtn" aria-label={t('Remove “{title}” from the queue',{title:d.title})} title={t('Remove from the queue')} onClick={()=>music.removeFromQueue(at+1+j)}><Icon name="x"/></button>}</div>})}</div>}
   {up.length>1&&!station&&<div className="libraryactions mu-sheet-foot"><button onClick={()=>music.clearUpcoming()}>{t('Clear what comes next')}</button></div>}
  </>}})
}
function sleepSheet(){
 setSheet({title:t('Sleep timer'),body:()=>{const s=music.sleep(),left=s.at?Math.max(1,Math.ceil((s.at-Date.now())/60000)):0
  return <>
   <p className="mu-sheet-text">{s.track?t('The music stops at the end of this piece.'):s.at?t('The music stops in {n} min. Pick another time to change it.',{n:left}):t('The music fades out, then pauses by itself.')}</p>
   {[15,30,45,60].map(n=><Act key={n} icon="moon" label={n===60?t('In 1 hour'):t('In {n} minutes',{n})} onClick={()=>{music.setSleep(n);music.say(n===60?t('The music stops in 1 hour.'):t('The music stops in {n} minutes.',{n}))}}/>)}
   {!music.live()&&<Act icon="disc" label={t('At the end of this piece')} pressed={s.track} onClick={()=>{music.setSleep(0,true);music.say(t('The music stops at the end of this piece.'))}}/>}
   {(s.at>0||s.track)&&<Act icon="x" label={t('Cancel the sleep timer')} onClick={()=>{music.setSleep(0);music.say(t('Sleep timer cancelled.'))}}/>}
  </>}})
}

// ---- Albums and artists ------------------------------------------------------------------------
type Group={key:string,name:string,artist:string,tracks:Track[]}
const albumKey=(x:Track)=>norm(x.album)+'|'+norm(x.aa)
function albumsOf(arr:Track[]):Group[]{
 const m=new Map<string,Group>()
 for(const x of arr){if(!x.album)continue;const key=albumKey(x);let a=m.get(key);if(!a)m.set(key,a={key,name:x.album,artist:'',tracks:[]});a.tracks.push(x)}
 for(const a of m.values()){a.tracks.sort((p,q)=>(p.no||999)-(q.no||999)||cmp(p.title,q.title));const f=a.tracks[0],same=a.tracks.every(x=>norm(x.artist)===norm(f.artist));a.artist=f.aa||(same?f.artist||t('Unknown artist'):t('Various artists'))}
 return[...m.values()].sort((p,q)=>cmp(p.name,q.name))
}
function artistsOf(arr:Track[]):Group[]{
 const m=new Map<string,Group>()
 for(const x of arr){const name=x.artist||t('Unknown artist'),key=norm(x.artist);let a=m.get(key);if(!a)m.set(key,a={key,name,artist:'',tracks:[]});a.tracks.push(x)}
 for(const a of m.values())a.tracks.sort((p,q)=>cmp(p.album,q.album)||(p.no||999)-(q.no||999)||cmp(p.title,q.title))
 return[...m.values()].sort((p,q)=>cmp(p.name,q.name))
}
const totalDur=(keys:string[])=>keys.reduce((s,k)=>s+(desc(k).dur||0),0)
const tkeys=(arr:Track[])=>arr.map(x=>'t:'+x.id)

// ---- Opened album, artist or playlist (pages musicAlbum / musicList) -------------------------------
export type DetailKind='album'|'artist'|'list'|'liked'|'show'
type Go=(type:DetailKind,key:string)=>void
let detail:{type:DetailKind,key:string}=(()=>{try{const d=JSON.parse(lsGet('music:detail')||'null');if(d&&typeof d.type==='string'&&typeof d.key==='string')return d}catch{}return{type:'liked',key:''}})(),detailV=0
const detailSubs=new Set<()=>void>()
export function openMusicDetail(type:DetailKind,key:string){detail={type,key};detailV++;lsSet('music:detail',JSON.stringify(detail));detailSubs.forEach(f=>f())}
/** The page that shows an album or artist (musicAlbum), a concert (musicShow) or a playlist (musicList). */
export const detailPage=(type:DetailKind)=>type==='album'||type==='artist'?'musicAlbum':type==='show'?'musicShow':'musicList'

// ---- One piece in a list ----------------------------------------------------------------------------
function Row({k,onPlay,num,go,inList}:{k:string,onPlay:()=>void,num?:string,go:Go,inList?:{id:string,i:number}}){
 const m=useMusic(),d=desc(k),cur=m.cur()?.k===k,liked=m.isLiked(k)
 return <div className={'mu-row'+(cur?' cur':'')+(d.gone?' gone':'')}>
  <button className="mu-row-main" onClick={onPlay}>{num!=null&&<span className="mu-num">{num}</span>}<Cover k={k}>{cur&&<span className="mu-cov-on"><Icon name={m.state()==='playing'?'pause':'playsolid'}/></span>}</Cover><span className="mu-meta"><span className="mu-t" dir="auto">{d.title}</span><span className="mu-s" dir="auto">{subOf(k)}</span></span></button>
  {d.dur>0?<span className="mu-dur">{fmtTime(d.dur)}</span>:d.online?.live&&<span className="mu-dur mu-live-tag">{t('Live')}</span>}
  <button className="iconbtn mu-like" aria-pressed={liked} aria-label={liked?t('Remove “{title}” from Liked',{title:d.title}):t('Like “{title}”',{title:d.title})} title={liked?t('Remove from Liked'):t('Like')} onClick={()=>m.toggleLike(k)}><Icon name="heart"/></button>
  <button className="iconbtn" aria-label={t('Actions for “{title}”',{title:d.title})} title={t('More')} onClick={()=>trackMenu(k,go,inList)}><Icon name="more"/></button>
 </div>
}
function Rows({keys,ctx,go,num,inList}:{keys:string[],ctx:Ctx,go:Go,num?:(k:string,i:number)=>string,inList?:string}){
 const m=useMusic()
 const play=(i:number)=>{const k=keys[i],c=m.ctx(),same=!!c&&JSON.stringify(c)===JSON.stringify(ctx);if(m.cur()?.k===k&&same&&m.state()!=='loading'){m.toggle();return}if(desc(k).gone){m.say(t('This file is no longer on this device. Add it again to find it back.'));return}m.playKeys(keys,i,ctx)}
 return <div className="mu-rows">{keys.map((k,i)=><Row key={k+'#'+i} k={k} onPlay={()=>play(i)} num={num?.(k,i)} go={go} inList={inList?{id:inList,i}:undefined}/>)}</div>
}

// ---- Page: Stations ---------------------------------------------------------------------------------
export function MusicStations(){
 const m=useMusic()
 useEffect(()=>{m.start();const id=setTimeout(()=>m.prewarm(),1500);return()=>clearTimeout(id)},[])
 const c=m.ctx(),on=c?.type==='station'&&m.cur()?c.id:'',state=m.state(),first=suggest()
 return <div className="mu-page">
  <header><div><h1>{t('Stations')}</h1><p>{t('Music composed on your device as you listen: no artist, no recording, a new piece each time. It keeps playing while you read.')}</p></div></header>
  <div className="mu-stations">{[first,...STATION_IDS.filter(x=>x!==first)].map(id=>{const mine=on===id,play=mine&&state==='playing',busy=mine&&state==='loading'
   return <button key={id} className={'mu-st'+(mine?' on':'')} aria-pressed={mine} onClick={()=>mine?m.toggle():m.playStation(id)} aria-busy={busy||undefined}>
    <span className="mu-st-art" style={{backgroundImage:'url("'+stationCover(id)+'")'}}><span className="mu-st-go">{busy?<span className="mu-spin"/>:<Icon name={play?'pause':'playsolid'}/>}</span>{id===first&&!mine&&<span className="mu-st-tag">{t('Suggested now')}</span>}</span>
    <b>{stationName(id)}</b><small>{STATION_DESC[id]()}</small></button>})}</div>
  <p className="mu-note">{onAndroidApp()?t('The music keeps playing with the screen off. Its controls are in the notifications; a video that starts pauses it.'):onPhoneApp()?t('The music also has its controls in the notifications. A video that starts pauses it.'):t('The media keys of the keyboard, and the media panel of Windows, control the music. A video that starts pauses it.')}</p>
 </div>
}

// ---- Online data: asked once, kept 10 minutes (switching tabs or pages does not ask again) -----------
const fetched=new Map<string,{at:number,data:any}>()
const known=(items:OnlineItem[])=>{rememberOnline(items);return items}
const showArt=(x:Show,big=false)=>'url("'+x.art+'"), url("'+onlineFallback({src:'ia',title:x.title,artist:x.artist} as OnlineItem,big)+'")'
function useFetched<T>(key:string,load:()=>Promise<T>){
 const[st,setSt]=useState<{key:string,data?:T,error?:boolean,busy:boolean}>({key,busy:true}),[n,setN]=useState(0)
 useEffect(()=>{let live=true;const c=fetched.get(key);if(c&&Date.now()-c.at<600000){setSt({key,data:c.data,busy:false});return}
  setSt({key,busy:true});load().then(d=>{fetched.set(key,{at:Date.now(),data:d});if(live)setSt({key,data:d,busy:false})},()=>{if(live)setSt({key,error:true,busy:false})})
  return()=>{live=false}},[key,n])
 const cur=st.key===key?st:{key,busy:true}
 return{...cur,retry:()=>{fetched.delete(key);setN(x=>x+1)}}
}
// What is typed, once the person stops typing for a moment.
function useSettled(v:string,ms=450){const[x,setX]=useState(v);useEffect(()=>{const id=setTimeout(()=>setX(v),v.trim()?ms:0);return()=>clearTimeout(id)},[v]);return x.trim()}
function Loading({busy,busyText,error,retry,none,empty}:{busy:boolean,busyText?:string,error?:boolean,retry:()=>void,none:boolean,empty:string}){
 if(busy)return <p className="mu-none mu-wait" role="status"><span className="mu-spin" aria-hidden="true"/>{busyText||t('Searching…')}</p>
 if(error)return <div className="mu-none" role="alert"><p>{t('The source does not answer. Check the connection, then try again.')}</p><button onClick={retry}>{t('Try again')}</button></div>
 return none?<p className="mu-none">{empty}</p>:null
}
function Chips({items,value,onPick,label}:{items:{id:string,label:string}[],value:string,onPick:(id:string)=>void,label:string}){
 return <div className="mu-chips" role="group" aria-label={label}>{items.map(c=><button key={c.id} aria-pressed={value===c.id} className={value===c.id?'on':''} onClick={()=>onPick(value===c.id&&c.id!==items[0].id?items[0].id:c.id)}>{c.label}</button>)}</div>
}

// ---- Page: Discover (radios, Audius, concerts) -------------------------------------------------------
type SrcTab='radio'|'audius'|'ia'
const SRC_TABS:{id:SrcTab,label:string}[]=[{id:'radio',label:'Radios'},{id:'audius',label:'Audius'},{id:'ia',label:'Concerts'}]
const RADIO_TAGS:{id:string,label:string}[]=[{id:'',label:'All'},{id:'pop',label:'Pop'},{id:'rock',label:'Rock'},{id:'jazz',label:'Jazz'},{id:'classical',label:'Classical'},{id:'hiphop',label:'Hip-hop'},{id:'arabic',label:'Arabic'},{id:'chillout',label:'Chill'},{id:'news',label:'News'}]
const GENRE_LABELS:Record<string,string>={Electronic:'Electronic','Hip-Hop/Rap':'Hip-hop','Lo-Fi':'Lo-fi',Pop:'Pop','R&B/Soul':'R&B',Rock:'Rock',Jazz:'Jazz',Ambient:'Ambient',World:'World music',Classical:'Classical',Latin:'Latin',Reggae:'Reggae'}
export function MusicDiscover({go}:{go:Go}){
 const m=useMusic()
 useEffect(()=>{m.start()},[])
 const[tab,setTab]=useState<SrcTab>(()=>(['radio','audius','ia'].includes(lsGet('music:src')||'')?lsGet('music:src'):'radio') as SrcTab)
 const pick=(x:SrcTab)=>{setTab(x);lsSet('music:src',x)}
 return <div className="mu-page">
  <header><div><h1>{t('Discover')}</h1><p>{t('Radios of the whole world, tracks of independent artists (Audius) and concert recordings (Internet Archive). Free, online.')}</p></div></header>
  <div className="mu-tabs mu-src-tabs" role="tablist" aria-label={t('Sources')}>{SRC_TABS.map(x=><button key={x.id} role="tab" id={'mu-src-'+x.id} aria-selected={tab===x.id} aria-controls="mu-src-panel" className={tab===x.id?'active':''} onClick={()=>pick(x.id)}>{t(x.label)}</button>)}</div>
  <div id="mu-src-panel" role="tabpanel" aria-labelledby={'mu-src-'+tab}>{tab==='radio'?<RadioTab go={go}/>:tab==='audius'?<AudiusTab go={go}/>:<ShowsTab go={go}/>}</div>
  <p className="mu-note">{tab==='radio'?t('Radio Browser, the free directory of internet radios, lists them. A radio plays its own adverts.'):tab==='audius'?t('Audius is free and has no adverts; its artists chose to share their tracks. Their names stay with them.'):t('The Live Music Archive keeps concerts recorded with the bands\' consent.')}</p>
 </div>
}
function Search({value,onChange,label,hint}:{value:string,onChange:(v:string)=>void,label:string,hint:string}){
 return <input className="mu-filter mu-src-search" type="search" value={value} onChange={e=>onChange(e.target.value)} placeholder={hint} aria-label={label} enterKeyHint="search"/>
}
function RadioTab({go}:{go:Go}){
 const home=homeCountry(),[q,setQ]=useState(''),query=useSettled(q)
 const[where,setWhere]=useState(()=>lsGet('music:radioWhere')||(home?'home':'world')),[tag,setTag]=useState(()=>lsGet('music:radioTag')||'')
 // A name is looked for in the whole world, of every kind; the place and the kind are for browsing.
 const country=!query&&where==='home'&&home?home:'',kind=query?'':tag
 const r=useFetched<OnlineItem[]>('radio|'+country+'|'+kind+'|'+query,()=>searchRadios({name:query,country,tag:kind}).then(known))
 const items=r.data||[]
 const places=[{id:'home',label:countryName(home)||home},{id:'world',label:t('Whole world')}]
 return <>
  <div className="mu-tools"><Search value={q} onChange={setQ} label={t('Search a radio')} hint={t('Name of the radio')}/></div>
  {!query&&home&&<Chips items={places} value={where} label={t('Where')} onPick={x=>{setWhere(x);lsSet('music:radioWhere',x)}}/>}
  {!query&&<Chips items={RADIO_TAGS.map(x=>({id:x.id,label:t(x.label)}))} value={tag} label={t('Kind')} onPick={x=>{setTag(x);lsSet('music:radioTag',x)}}/>}
  {query&&<h2 className="mu-sub">{t('Results')}</h2>}
  <Loading busy={r.busy} error={r.error} retry={r.retry} none={!items.length} empty={t('No radio found. Try another name or kind.')}/>
  {!r.busy&&items.length>0&&<Rows keys={items.map(x=>x.k)} ctx={{type:'src',name:'Radios'}} go={go}/>}
 </>
}
function AudiusTab({go}:{go:Go}){
 const[q,setQ]=useState(''),query=useSettled(q),[genre,setGenre]=useState(()=>lsGet('music:genre')||'')
 const r=useFetched<OnlineItem[]>(query?'audius|q|'+query:'audius|top|'+genre,()=>(query?audiusSearch(query):audiusTrending(genre)).then(known))
 const items=r.data||[]
 return <>
  <div className="mu-tools"><Search value={q} onChange={setQ} label={t('Search Audius')} hint={t('Title or artist')}/></div>
  {!query&&<Chips items={[{id:'',label:t('All')},...AUDIUS_GENRES.map(g=>({id:g,label:t(GENRE_LABELS[g]||g)}))]} value={genre} label={t('Kind')} onPick={x=>{setGenre(x);lsSet('music:genre',x)}}/>}
  <h2 className="mu-sub">{query?t('Results'):t('Trending this week')}</h2>
  <Loading busy={r.busy} error={r.error} retry={r.retry} none={!items.length} empty={t('Nothing found on Audius.')}/>
  {!r.busy&&items.length>0&&<Rows keys={items.map(x=>x.k)} ctx={{type:'src',name:'Audius'}} go={go}/>}
 </>
}
function ShowsTab({go}:{go:Go}){
 const[q,setQ]=useState(''),query=useSettled(q)
 const r=useFetched<Show[]>('ia|'+query,()=>searchShows(query))
 const shows=r.data||[]
 return <>
  <div className="mu-tools"><Search value={q} onChange={setQ} label={t('Search a concert')} hint={t('Band, city or year')}/></div>
  <h2 className="mu-sub">{query?t('Results'):t('Most listened to')}</h2>
  <Loading busy={r.busy} error={r.error} retry={r.retry} none={!shows.length} empty={t('No concert found.')}/>
  {!r.busy&&shows.length>0&&<div className="mu-rows">{shows.map(x=><button key={x.id} className="mu-group" onClick={()=>go('show',x.id)}><span className="mu-cov" aria-hidden="true" style={{backgroundImage:showArt(x)}}/><span className="mu-meta"><span className="mu-t" dir="auto">{x.artist||x.title}</span><span className="mu-s" dir="auto">{[x.date,x.place].filter(Boolean).join(' · ')||x.title}</span></span></button>)}</div>}
 </>
}

// ---- Page: a concert of the Live Music Archive -------------------------------------------------------
export function MusicShow({go,onBack}:{go:Go,onBack:()=>void}){
 const m=useMusic();useSyncExternalStore(f=>{detailSubs.add(f);return()=>{detailSubs.delete(f)}},()=>detailV)
 useEffect(()=>{m.start()},[])
 const id=detail.type==='show'?detail.key:''
 const r=useFetched<{show:Show,tracks:OnlineItem[]}|null>('show|'+id,()=>id?showTracks(id).then(x=>{if(x)known(x.tracks);return x}):Promise.resolve(null))
 const show=r.data?.show,keys=(r.data?.tracks||[]).map(x=>x.k),name=show?show.artist||show.title:''
 const ctx:Ctx={type:'show',id,name}
 const playAll=(shuffle:boolean)=>{if(!keys.length)return;if(m.shuffle()!==shuffle)m.setShuffle(shuffle);m.playKeys(keys,shuffle?Math.floor(Math.random()*keys.length):0,ctx)}
 return <div className="mu-page">
  <button className="backbtn" onClick={onBack}>← {t('Discover')}</button>
  {show?<div className="mu-head"><span className="mu-cov mu-cov-big" aria-hidden="true" style={{backgroundImage:showArt(show,true)}}/>
   <div><h1 dir="auto">{name}</h1><p dir="auto">{[show.date,show.place].filter(Boolean).join(' · ')}{keys.length>0&&<><br/>{plural(keys.length,'{n} piece','{n} pieces')+' · '+fmtLong(totalDur(keys))}</>}</p>
    <div className="libraryactions"><button className="primary" disabled={!keys.length} onClick={()=>playAll(false)}><Icon name="playsolid" inline/>{t('Play')}</button><button disabled={keys.length<2} onClick={()=>playAll(true)}><Icon name="shuffle" inline/>{t('Shuffle')}</button></div></div></div>
  :<div className="mu-head"><span className="mu-cov mu-cov-big mu-cov-empty" aria-hidden="true"><Icon name="disc"/></span><div><h1>{r.busy?t('Opening the concert…'):t('Not found')}</h1></div></div>}
  {show?(keys.length?<Rows keys={keys} ctx={ctx} go={go} num={(_k,i)=>String(i+1)}/>:<p className="mu-none">{t('This concert has no piece that can be played here.')}</p>)
   :<Loading busy={r.busy} busyText={t('Opening…')} error={r.error} retry={r.retry} none={!id} empty={t('This concert can no longer be found.')}/>}
  {show&&<p className="mu-note">{t('A recording of the Live Music Archive, shared with the band\'s consent.')} <a href={'https://archive.org/details/'+encodeURIComponent(id)} target="_blank" rel="noreferrer">{t('Open on archive.org')}</a></p>}
 </div>
}

// ---- Page: My music -------------------------------------------------------------------------------
type LibTab='titles'|'albums'|'artists'
const SORTS=[{id:'recent',label:'Recently added'},{id:'title',label:'Title A–Z'},{id:'artist',label:'Artist'}]
const TABS:{id:LibTab,label:string}[]=[{id:'titles',label:'Titles'},{id:'albums',label:'Albums'},{id:'artists',label:'Artists'}]
export function MusicLibrary({go}:{go:Go}){
 const m=useMusic(),input=useRef<HTMLInputElement>(null)
 useEffect(()=>{m.start()},[])
 const[tab,setTab]=useState<LibTab>(()=>(['titles','albums','artists'].includes(lsGet('music:tab')||'')?lsGet('music:tab'):'titles') as LibTab),[q,setQ]=useState(''),[sort,setSort]=useState(()=>SORTS.some(x=>x.id===lsGet('music:sort'))?lsGet('music:sort')!:'recent')
 const all=m.tracks(),imp=m.importing(),words=norm(q).split(/\s+/).filter(Boolean)
 const shown=words.length?all.filter(x=>{const s=norm(x.title+' '+x.artist+' '+x.album);return words.every(w=>s.includes(w))}):all
 const pick=()=>{const el=input.current;if(!el)return;el.value='';el.click()}
 const size=all.reduce((s,x)=>s+(x.size||0),0)
 const sorted=tab!=='titles'?shown:sort==='title'?[...shown].sort((a,b)=>cmp(a.title,b.title)):sort==='artist'?[...shown].sort((a,b)=>cmp(a.artist||'￿',b.artist||'￿')||cmp(a.album,b.album)||(a.no||999)-(b.no||999)):shown
 return <div className="mu-page">
  <header><div><h1>{t('My music')}</h1><p>{t('Your audio files (MP3, M4A, FLAC, OGG, WAV), copied to this device. Nothing is sent online.')}</p></div>{all.length>0&&<div className="libraryactions"><button className="primary" onClick={pick}><Icon name="plus" inline/>{t('Add files')}</button></div>}</header>
  <input ref={input} className="mu-file" type="file" multiple hidden accept="audio/*,.mp3,.m4a,.aac,.flac,.ogg,.oga,.opus,.wav,.weba" onChange={e=>{const fs=Array.from(e.target.files||[]);e.target.value='';if(fs.length)m.importFiles(fs)}}/>
  {imp&&<div className="mu-import" role="status"><div><b>{t('Adding {n} of {total}',{n:Math.min(imp.done+1,imp.total),total:imp.total})}</b><span dir="auto">{imp.name}</span><span className="mu-bar"><span style={{width:(100*imp.done/Math.max(1,imp.total))+'%'}}/></span></div><button onClick={m.cancelImport}>{t('Stop')}</button></div>}
  {!all.length?!imp&&<section className="panel lib-empty mu-empty"><h2>{m.ready()?t('No music yet'):t('Opening your music…')}</h2><p>{t('Add MP3, M4A, FLAC, OGG or WAV files. They are copied to this device and stay there; nothing is sent online. Their title, artist, album and cover are read from the files.')}</p><button className="primary" onClick={pick}><Icon name="plus" inline/>{t('Add files')}</button></section>:<>
   <div className="mu-tools">
    <div className="mu-tabs" role="tablist" aria-label={t('Show')}>{TABS.map(({id,label})=><button key={id} role="tab" aria-selected={tab===id} className={tab===id?'active':''} onClick={()=>{setTab(id);lsSet('music:tab',id)}}>{t(label)}</button>)}</div>
    <input className="mu-filter" type="search" value={q} onChange={e=>setQ(e.target.value)} placeholder={t('Title, artist or album')} aria-label={t('Search your music')} enterKeyHint="search"/>
    {tab==='titles'&&<select value={sort} onChange={e=>{setSort(e.target.value);lsSet('music:sort',e.target.value)}} aria-label={t('Sort')}>{SORTS.map(({id,label})=><option key={id} value={id}>{t(label)}</option>)}</select>}
   </div>
   {!shown.length?<p className="mu-none">{t('Nothing matches “{q}”.',{q:q.trim()})}</p>
   :tab==='titles'?<><p className="mu-count">{plural(sorted.length,'{n} piece','{n} pieces')+' · '+fmtLong(totalDur(tkeys(sorted)))}</p><Rows keys={tkeys(sorted)} ctx={{type:'lib'}} go={go}/></>
   :tab==='albums'?(()=>{const al=albumsOf(shown);return al.length?<div className="mu-albums">{al.map(a=><button key={a.key} className="mu-album" onClick={()=>go('album',a.key)}><Cover k={'t:'+a.tracks[0].id} big/><b dir="auto">{a.name}</b><small dir="auto">{a.artist}</small></button>)}</div>:<p className="mu-none">{t('None of these files says which album it belongs to. They are all under Titles.')}</p>})()
   :<div className="mu-rows">{artistsOf(shown).map(a=><button key={a.key} className="mu-group" onClick={()=>go('artist',a.key)}><Cover k={'t:'+a.tracks[0].id}/><span className="mu-meta"><span className="mu-t" dir="auto">{a.name}</span><span className="mu-s">{plural(a.tracks.length,'{n} piece','{n} pieces')}</span></span></button>)}</div>}
   <div className="mu-foot"><span>{t('{count} on this device ({size})',{count:plural(all.length,'{n} file','{n} files'),size:t('{n} MB',{n:Math.max(1,Math.round(size/1e6))})})}{!m.storageOk()&&' · '+t('this device has no storage for them: they stay until the app is closed')}</span>
    <button className="removebtn" onClick={()=>confirmSheet(t('Remove all your music files?'),plural(all.length,'{n} file leaves this device’s storage. The original file, where you picked it, is not touched. Your playlists and liked pieces stay.','{n} files leave this device’s storage. The original files, where you picked them, are not touched. Your playlists and liked pieces stay.'),t('Remove all'),()=>m.clearLibrary())}>{t('Remove all files')}</button></div>
  </>}
 </div>
}

// ---- Page: Playlists ------------------------------------------------------------------------------
export function MusicLists({go}:{go:Go}){
 const m=useMusic()
 useEffect(()=>{m.start()},[])
 const liked=m.liked(),lists=m.lists()
 return <div className="mu-page">
  <header><div><h1>{t('Playlists')}</h1><p>{t('Your liked pieces and your own lists. A list can mix your files and pieces from the stations.')}</p></div><div className="libraryactions"><button className="primary" onClick={()=>newList()}><Icon name="plus" inline/>{t('New playlist')}</button></div></header>
  <div className="mu-rows">
   <button className="mu-group" onClick={()=>go('liked','')}><span className="mu-cov mu-cov-liked" aria-hidden="true"><Icon name="heart"/></span><span className="mu-meta"><span className="mu-t">{t('Liked')}</span><span className="mu-s">{liked.length?plural(liked.length,'{n} piece','{n} pieces'):t('The heart of a piece puts it here')}</span></span></button>
   {lists.map(l=><button key={l.id} className="mu-group" onClick={()=>go('list',l.id)}>{l.items.length?<Cover k={l.items[0]}/>:<span className="mu-cov mu-cov-empty" aria-hidden="true"><Icon name="list"/></span>}<span className="mu-meta"><span className="mu-t" dir="auto">{l.name}</span><span className="mu-s">{l.items.length?plural(l.items.length,'{n} piece','{n} pieces')+' · '+fmtLong(totalDur(l.items)):t('Empty')}</span></span></button>)}
  </div>
  {!lists.length&&<p className="mu-note">{t('Create a playlist, then add pieces to it with the ⋯ button of each piece.')}</p>}
 </div>
}

// ---- Page: an album, an artist, a playlist, the liked pieces -----------------------------------
export function MusicDetail({go,onBack}:{go:Go,onBack:()=>void}){
 const m=useMusic();useSyncExternalStore(f=>{detailSubs.add(f);return()=>{detailSubs.delete(f)}},()=>detailV)
 useEffect(()=>{m.start()},[])
 const{type,key}=detail
 let title='',sub='',keys:string[]=[],ctx:Ctx={type:'queue'},cover:string|null=null,num:((k:string,i:number)=>string)|undefined,empty='',list=type==='list'?m.list(key):undefined
 if(type==='album'||type==='artist'){
  const g=(type==='album'?albumsOf(m.tracks()):artistsOf(m.tracks())).find(x=>x.key===key)
  if(g){title=g.name;keys=tkeys(g.tracks);ctx={type,name:g.name,key};cover=keys[0];sub=(type==='album'?g.artist+' · ':'')+plural(keys.length,'{n} piece','{n} pieces')+' · '+fmtLong(totalDur(keys));if(type==='album')num=(k,i)=>String(m.track(k.slice(2))?.no||i+1)}
  else{title=m.ready()?t('Not found'):t('Opening your music…');empty=m.ready()?t('This album or artist is no longer in your music.'):''}
 }else if(type==='list'){
  if(list){title=list.name;keys=list.items;ctx={type:'list',id:list.id};cover=keys[0]||null;sub=keys.length?plural(keys.length,'{n} piece','{n} pieces')+' · '+fmtLong(totalDur(keys)):'';empty=t('This playlist is empty. The ⋯ button of a piece, then “Add to a playlist”, puts it here.')}
  else{title=t('Not found');empty=t('This playlist was deleted.')}
 }else{title=t('Liked');keys=m.liked();ctx={type:'liked'};sub=keys.length?plural(keys.length,'{n} piece','{n} pieces')+' · '+fmtLong(totalDur(keys)):'';empty=t('Nothing here yet. The heart of a piece, in a list or in the player, puts it here.')}
 const playable=keys.filter(k=>!desc(k).gone)
 const playAll=(shuffle:boolean)=>{if(!playable.length)return;if(m.shuffle()!==shuffle)m.setShuffle(shuffle);m.playKeys(playable,shuffle?Math.floor(Math.random()*playable.length):0,ctx)}
 return <div className="mu-page">
  <button className="backbtn" onClick={onBack}>← {type==='album'||type==='artist'?t('My music'):t('Playlists')}</button>
  <div className="mu-head">{type==='liked'?<span className="mu-cov mu-cov-big mu-cov-liked" aria-hidden="true"><Icon name="heart"/></span>:cover?<Cover k={cover} big className="mu-cov-big"/>:<span className="mu-cov mu-cov-big mu-cov-empty" aria-hidden="true"><Icon name={type==='list'?'list':'music'}/></span>}
   <div><h1 dir="auto">{title}</h1>{sub&&<p dir="auto">{sub}</p>}
    <div className="libraryactions"><button className="primary" disabled={!playable.length} onClick={()=>playAll(false)}><Icon name="playsolid" inline/>{t('Play')}</button><button disabled={playable.length<2} onClick={()=>playAll(true)}><Icon name="shuffle" inline/>{t('Shuffle')}</button>
     {list&&<button aria-label={t('Rename “{name}”',{name:list.name})} onClick={()=>askName(t('Rename the playlist'),list.name,t('Rename'),name=>m.renameList(list!.id,name))}><Icon name="pen" inline/>{t('Rename')}</button>}
     {list&&<button className="removebtn" onClick={()=>confirmSheet(t('Delete this playlist?'),t('“{name}” is deleted. Its pieces stay in your music and in the stations.',{name:list!.name}),t('Delete'),()=>{m.deleteList(list!.id);onBack()})}>{t('Delete')}</button>}</div></div></div>
  {keys.length?<Rows keys={keys} ctx={ctx} go={go} num={num} inList={list?.id}/>:<p className="mu-none">{empty}</p>}
 </div>
}

// ---- The player in the sidebar (PC) -----------------------------------------------------------------
function Progress(){const{at,dur}=useTime();return <span className="mu-mini-bar" aria-hidden="true"><span style={{width:(dur?Math.min(100,100*at/dur):0)+'%'}}/></span>}
function PlayIcon({big}:{big?:boolean}){const m=useMusic(),s=m.state();return s==='loading'?<span className={'mu-spin'+(big?' big':'')}/>:<Icon name={s==='playing'?'pause':'playsolid'}/>}
const playLabel=()=>music.state()==='playing'?t('Pause'):music.state()==='loading'?(music.cur()?.gen?t('Composing…'):t('Loading…')):t('Play')
// Under the title in the small players: the artist (or station, or radio's country), or the composing.
const statusOf=(c:Desc)=>music.state()==='loading'&&c.gen?t('Composing… {n}%',{n:Math.round(music.progress()*100)}):music.live()&&music.state()==='playing'?t('Live')+' · '+artistOf(c):artistOf(c)
export function MusicMini(){
 const m=useMusic(),c=m.cur()
 if(!c)return null
 const status=statusOf(c)
 return <div className="mu-mini" role="group" aria-label={t('Music')}>
  <button className="mu-mini-open" onClick={()=>m.setNp(true)} title={c.title}><span className="sr-only">{t('Open the player:')} </span><Cover k={c.k} eager/><span className="mu-mini-text"><b dir="auto">{c.title}</b>{' '}<small dir="auto">{status}</small></span></button>
  <div className="mu-mini-ctl"><button className="iconbtn" onClick={m.toggle} aria-label={playLabel()} title={playLabel()}><PlayIcon/></button><button className="iconbtn label" onClick={m.next} aria-label={t('Next piece')} title={t('Next piece')}><Icon name="skipnext"/></button></div>
  <Progress/>
 </div>
}

// ---- The player above the bottom bar (phone) ------------------------------------------------------
export function MusicBar(){
 const m=useMusic(),c=m.cur()
 if(!c)return null
 const status=statusOf(c)
 return <section className="mu-bar-phone" aria-label={t('Music')}>
  <Progress/>
  <button className="mu-mini-open" onClick={()=>m.setNp(true)}><span className="sr-only">{t('Open the player:')} </span><Cover k={c.k} eager/><span className="mu-mini-text"><b dir="auto">{c.title}</b>{' '}<small dir="auto">{status}</small></span></button>
  <button className="iconbtn" onClick={m.toggle} aria-label={playLabel()}><PlayIcon/></button>
  <button className="iconbtn" onClick={m.next} aria-label={t('Next piece')}><Icon name="skipnext"/></button>
 </section>
}

// ---- The record: from the edge to the centre, each groove is a moment of the piece; the brighter, the louder.
function Disc(){
 const m=useMusic(),c=m.cur(),ref=useRef<HTMLCanvasElement>(null),{at,dur}=useTime(),key=useRef('')
 const p=dur?Math.min(1,at/dur):0
 useEffect(()=>{
  const cv=ref.current;if(!cv||!c)return;const w=cv.clientWidth;if(!w)return
  const dpr=Math.min(2,window.devicePixelRatio||1),S0=Math.round(w*dpr),R=S0/2,r1=R*0.965,r0=R*0.41,N=Math.max(36,Math.round((r1-r0)/(2.3*dpr))),ring=Math.round(p*N)
  const k=c.k+'|'+S0+'|'+ring+'|'+(c.peaks?1:0);if(k===key.current)return;key.current=k
  if(cv.width!==S0)cv.width=cv.height=S0
  const g=cv.getContext('2d');if(!g)return
  const hot=getComputedStyle(cv).getPropertyValue('--accent').trim()||'#8b7cff',pk=c.peaks
  g.clearRect(0,0,S0,S0);g.fillStyle='#0a0a0c';g.beginPath();g.arc(R,R,R-0.5,0,7);g.fill()
  for(let i=0;i<N;i++){const f=i/(N-1),lv=pk?Math.pow(pk[Math.min(pk.length-1,Math.floor(f*pk.length))]/255,1.5):0.4,played=i<ring
   g.globalAlpha=played?0.45+0.55*lv:0.05+0.3*lv;g.strokeStyle=played?hot:'#fff';g.lineWidth=dpr*(0.6+0.8*lv);g.beginPath();g.arc(R,R,r1-(r1-r0)*f,0,7);g.stroke()}
  g.globalAlpha=1
  const rp=r1-(r1-r0)*p,an=-Math.PI/4,x=R+rp*Math.cos(an),y=R+rp*Math.sin(an)
  g.fillStyle='#fff';g.beginPath();g.arc(x,y,4.6*dpr,0,7);g.fill();g.fillStyle=hot;g.beginPath();g.arc(x,y,3*dpr,0,7);g.fill()
 })
 if(!c)return null
 return <div className={'mu-disc'+(m.state()==='playing'?' spin':'')}><canvas ref={ref} role="img" aria-label={t('The record: each groove is a moment of the piece, the brighter the louder; the coloured part has been played')}/><Cover k={c.k} big eager className="mu-label"/></div>
}
function Seek(){
 const m=useMusic(),{at,dur}=useTime(),[drag,setDrag]=useState<number|null>(null),ref=useRef<HTMLInputElement>(null),live=m.live()
 useEffect(()=>{const el=ref.current;if(!el)return;const f=()=>{m.seek(Number(el.value)/1000*music.duration());setDrag(null)};el.addEventListener('change',f);return()=>el.removeEventListener('change',f)},[live])
 const v=drag??(dur?Math.round(1000*at/dur):0),shown=drag!=null?drag/1000*dur:at
 if(live)return <div className="mu-seek mu-seek-live"><span className={'mu-live'+(m.state()==='playing'?' on':'')}><span aria-hidden="true"/>{t('Live')}</span><span className="mu-times-live">{m.state()==='playing'?t('Listening for {time}',{time:fmtTime(at)}):''}</span></div>
 return <div className="mu-seek"><input ref={ref} type="range" min={0} max={1000} value={v} onChange={e=>setDrag(Number(e.target.value))} aria-label={t('Position in the piece')} aria-valuetext={t('{at} of {dur}',{at:fmtTime(shown),dur:fmtTime(dur)})} style={{'--p':(v/10)+'%'} as any}/><div className="mu-times"><span>{fmtTime(shown)}</span><span>{dur?'-'+fmtTime(Math.max(0,dur-shown)):''}</span></div></div>
}
function NowPlaying({go}:{go:Go}){
 const m=useMusic(),c=m.cur(),phone=usePhone(),box=useRef<HTMLDivElement>(null)
 useEffect(()=>{box.current?.focus()},[!!c])
 if(!c)return null
 const close=()=>m.setNp(false),liked=m.isLiked(c.k),rep=m.repeat(),station=m.ctx()?.type==='station',s=m.sleep()
 const facts=m.state()==='loading'?(c.gen?t('Composing the piece… {n}%',{n:Math.round(m.progress()*100)}):c.online?.live?t('Tuning in…'):t('Loading…')):c.gen?t('Composed on this device, number {seed}.',{seed:c.gen.seed}):c.online?c.online.facts:[c.track?.year||'',c.track?.name.split('.').pop()?.toUpperCase()||''].filter(Boolean).join(' · ')
 return <div className="mu-np-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)close()}} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();close()}}}>
  <div className="mu-np" role="dialog" aria-modal="true" aria-label={t('Now playing')} tabIndex={-1} ref={box}>
   <div className="mu-np-top"><button className="iconbtn" onClick={close} aria-label={t('Close the player')} title={t('Close the player')}><Icon name="chevdown"/></button><div className="mu-np-ctx"><small>{t('Playing from')}</small><b dir="auto">{ctxLabel(m.ctx())}</b></div><button className="iconbtn" onClick={()=>trackMenu(c.k,go)} aria-label={t('Actions for “{title}”',{title:c.title})} title={t('More')}><Icon name="more"/></button></div>
   <Disc/>
   <div className="mu-np-meta"><div><h2 dir="auto">{c.title}</h2><p dir="auto">{c.track?[c.track.artist||t('Unknown artist'),c.track.album].filter(Boolean).join(', '):c.online?c.online.sub||c.online.artist:c.gen?t('{station} station',{station:stationName(c.gen.st)})+' · '+c.gen.sub:''}</p></div>
    <button className="iconbtn mu-like" aria-pressed={liked} onClick={()=>m.toggleLike(c.k)} aria-label={liked?t('Remove from Liked'):t('Like')} title={liked?t('Remove from Liked'):t('Like')}><Icon name="heart"/></button></div>
   <p className="mu-np-facts">{facts}</p>
   <Seek/>
   <div className="mu-np-ctl">
    <button className="iconbtn mu-tog" disabled={station} aria-pressed={m.shuffle()&&!station} onClick={()=>m.setShuffle(!m.shuffle())} aria-label={station?t('Shuffle (not for a station)'):m.shuffle()?t('Shuffle on'):t('Shuffle off')} title={t('Shuffle')}><Icon name="shuffle"/></button>
    <button className="iconbtn" onClick={m.prev} aria-label={t('Previous piece')} title={t('Previous piece')}><Icon name="skipprev"/></button>
    <button className="mu-play" onClick={m.toggle} aria-label={playLabel()}><PlayIcon big/></button>
    <button className="iconbtn" onClick={m.next} aria-label={t('Next piece')} title={t('Next piece')}><Icon name="skipnext"/></button>
    <button className="iconbtn mu-tog" aria-pressed={rep!=='off'} onClick={m.cycleRepeat} aria-label={rep==='all'?t('Repeat: the whole queue'):rep==='one'?t('Repeat: this piece'):t('Repeat off')} title={t('Repeat')}><Icon name={rep==='one'?'repeatone':'repeat'}/></button>
   </div>
   <div className="mu-np-row"><button onClick={queueSheet}><Icon name="queue" inline/>{t('Queue')}</button><button onClick={sleepSheet}><Icon name="moon" inline/>{s.track?t('Stops after this piece'):s.at?t('Stops in {n} min',{n:Math.max(1,Math.ceil((s.at-Date.now())/60000))}):t('Sleep timer')}</button></div>
   {!phone&&<label className="mu-vol"><Icon name="volume" inline/><span className="sr-only">{t('Volume')}</span><input type="range" min={0} max={100} value={Math.round(m.volume()*100)} onChange={e=>m.setVolume(Number(e.target.value)/100)} aria-label={t('Volume')}/></label>}
  </div></div>
}

// ---- What floats over every page: the player window, menus and messages ------------------------
function SheetHost(){
 const s=useSheet(),box=useRef<HTMLDivElement>(null);useMusic()
 // A new menu takes the focus, unless one of its fields already has it (the name of a playlist).
 useEffect(()=>{const b=box.current;if(b&&!b.contains(document.activeElement))b.focus()},[s])
 if(!s)return null
 return <div className="mu-sheet-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)closeSheet()}} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();closeSheet()}}}>
  <div className={'mu-sheet'+(s.wide?' wide':'')} role="dialog" aria-modal="true" aria-labelledby="mu-sheet-title" tabIndex={-1} ref={box}><div className="mu-sheet-head"><h2 id="mu-sheet-title" dir="auto">{s.title}</h2><button className="iconbtn" onClick={closeSheet} aria-label={t('Close')} title={t('Close')}><Icon name="x"/></button></div><div className="mu-sheet-body">{s.body()}</div></div></div>
}
function Toast(){const m=useMusic(),x=m.toast();return <div className="mu-toast-wrap" role="status" aria-live="polite">{x&&<div className="mu-toast" key={x.id}>{x.text}</div>}</div>}
export function MusicLayer({go}:{go:Go}){
 const m=useMusic()
 // What was playing at the last close comes back, paused, in the player.
 useEffect(()=>{if(lsGet('music'))m.start()},[])
 return <>{m.npOpen()&&<NowPlaying go={go}/>}<SheetHost/><Toast/></>
}
