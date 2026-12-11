// A title's page, before anything plays: the audio of the episode its main button plays, server by
// server (the servers are the ones looked for before the click, features/media-player.tsx; their
// audio: lib/audio-lang.ts, read from the streams by lib/audio-probe.ts, not on mobile data).
// "Episode 3 · audio: English (3 servers), Hindi (2), not stated (1)". Several languages and none
// chosen yet: a way to choose them here. Servers that say nothing: the listener (lib/listen.ts) hears
// three of them, once it is downloaded (offered here); playlists only, like the reading above (a
// file is heard when it plays: features/audio-lang.tsx).
import React,{useEffect,useRef,useState}from'react'
import{t,plural}from'../i18n'
import{fetchVideosProgressive,normalizeRemoteVideos}from'./media-player'
import{onMobileData}from'../lib/data-saver'
import{AUDIO_CHOICES,audioLangName,audioWanted,guessAudio,listenedTo,serverKey,serverLabel,setAudioWanted}from'../lib/audio-lang'
import{isPlaylist,probeAudio}from'../lib/audio-probe'
import{canListen,isListening,listenSupported,listenTo}from'../lib/listen'
import{titleKeyOf}from'../lib/source-choice'
import{ListenOffer,useListen}from'./listen'

// Each server's lightest stream first ("360p" before "1080p"): the one listened to.
const height=(v:any)=>Number(/\b(\d{3,4})p\b/i.exec(serverLabel(v))?.[1]||9999)
const lightestFirst=(l:any[])=>l.map((v,i)=>({v,i})).sort((a,b)=>height(a.v)-height(b.v)||a.i-b.i).map(x=>x.v)


export function EpisodeAudio({media,kind,ep,label}:{media:any,kind:'anime'|'series'|'movie',ep:any,label:string}){
 const[list,setList]=useState<any[]|null>(null),[,tick]=useState(0),[choose,setChoose]=useState(false),[offer,setOffer]=useState(false)
 const probed=useRef<Promise<unknown>>(Promise.resolve()),listen=useListen()
 const sid=String(media?.sourceId||''),url=String(ep?.url||ep?.path||'')
 useEffect(()=>{const f=()=>tick(x=>x+1);window.addEventListener('nr-audio-lang',f);return()=>window.removeEventListener('nr-audio-lang',f)},[])
 useEffect(()=>{setList(null);setChoose(false);if(!sid||!url||(typeof navigator!=='undefined'&&navigator.onLine===false))return
  let alive=true
  // (After the page's own look for the servers has started: this one joins it.)
  const id=setTimeout(()=>{fetchVideosProgressive(sid,url,{name:String(ep?.name||'')}).then((d:any)=>{
   if(!alive)return
   const l=normalizeRemoteVideos(Array.isArray(d)?d:(d?.videos||[]),sid,String(media?.sourceName||''))
   setList(l)
   // The servers whose names and track lists say nothing: one stream of each is read, before the
   // click only when it is a playlist (HLS, DASH: its playlists and the start of one segment, a few
   // kB), not on mobile data. (A file is read when it plays, lib/audio-probe.ts.)
   if(onMobileData())return
   const seen=new Set<string>(),title=titleKeyOf(media),asked:Promise<unknown>[]=[]
   for(const v of l){const k=serverKey(v);if(seen.has(k))continue;seen.add(k);if(seen.size<=8&&isPlaylist(String(v.streamUrl||''))&&!guessAudio(v,{title,kind}))asked.push(probeAudio(String(v.streamUrl)).catch(()=>{}))}
   probed.current=Promise.all(asked)}).catch(()=>{})},1200)
  return()=>{alive=false;clearTimeout(id)}},[sid,url])
 // Then the servers still unknown are listened to (three at most, one at a time), when it can.
 useEffect(()=>{
  if(!list?.length||listen.phase!=='ready')return
  let alive=true
  probed.current.then(async()=>{
   const title=titleKeyOf(media),seen=new Set<string>(),todo:any[]=[]
   for(const v of lightestFirst(list)){const k=serverKey(v);if(seen.has(k))continue;seen.add(k);if(isPlaylist(String(v.streamUrl||''))&&!guessAudio(v,{title,kind})?.lang&&!listenedTo(v,title))todo.push(v)}
   for(const v of todo.slice(0,3)){if(!alive||!canListen())return;await listenTo(v,{title})}})
  return()=>{alive=false}},[list,listen.phase])
 if(!list?.length)return null
 // Server by server (its name, else each stream): the languages it has.
 const title=titleKeyOf(media),servers=new Map<string,Set<string>>(),playlists=new Set<string>()
 list.forEach((v:any,i:number)=>{const key=serverKey(v)||String(i),g=guessAudio(v,{title,kind})
  const set=servers.get(key)||new Set<string>();for(const l of[g?.lang||'',...(g?.langs||[])])if(l)set.add(l);servers.set(key,set)
  if(isPlaylist(String(v.streamUrl||'')))playlists.add(key)})
 const hearing=list.some(v=>isListening(v))
 // (The listener is offered here for the servers it can hear before Play: playlists.)
 const counts=new Map<string,number>();let unknown=0,canHear=0
 for(const[key,langs]of servers){if(!langs.size){unknown++;if(playlists.has(key))canHear++}for(const l of langs)counts.set(l,(counts.get(l)||0)+1)}
 const wanted=audioWanted(),known=[...counts.entries()].sort((a,b)=>Number(wanted.includes(b[0]))-Number(wanted.includes(a[0]))||b[1]-a[1])
 const parts=[...known.map(([l,n])=>plural(n,'{lang} ({n} server)','{lang} ({n} servers)').replace('{lang}',audioLangName(l))),...(unknown?[plural(unknown,'not stated ({n} server)','not stated ({n} servers)')]:[])]
 const toggle=(l:string)=>setAudioWanted(wanted.includes(l)?wanted.filter(x=>x!==l):[...wanted,l])
 return <div className="episode-audio" role="status">
  <p><b>{label}</b> · {t('audio: {list}',{list:parts.join(', ')})}{hearing&&<span className="ea-listening"> · {t('listening…')}</span>}
   {known.length>1&&!wanted.length&&<button className="linkbtn" aria-expanded={choose} onClick={()=>setChoose(c=>!c)}>{t('Choose my languages')}</button>}
   {canHear>0&&listen.phase!=='ready'&&listenSupported()&&!onMobileData()&&<button className="linkbtn" aria-expanded={offer} onClick={()=>setOffer(o=>!o)}>{t('Find out by listening')}</button>}</p>
  {offer&&listen.phase!=='ready'&&<ListenOffer/>}
  {choose&&<div className="ap-langs" role="group" aria-label={t('Languages you want to hear')}>{AUDIO_CHOICES.slice(0,8).map(l=><button key={l} aria-pressed={wanted.includes(l)} className={wanted.includes(l)?'on':''} onClick={()=>toggle(l)}>{audioLangName(l,true)}</button>)}</div>}
 </div>}
