// A title's page, before anything plays: the audio of the episode its main button plays, server by
// server (the servers are the ones looked for before the click, features/media-player.tsx; their
// audio: lib/audio-lang.ts, read from the streams by lib/audio-probe.ts, not on mobile data).
// "Episode 3 · audio: English (3 servers), Hindi (2), not stated (1)". Several languages and none
// chosen yet: a way to choose them here.
import React,{useEffect,useState}from'react'
import{t,plural}from'../i18n'
import{fetchVideosProgressive,normalizeRemoteVideos}from'./media-player'
import{onMobileData}from'../lib/data-saver'
import{AUDIO_CHOICES,audioLangName,audioWanted,guessAudio,serverLabel,setAudioWanted}from'../lib/audio-lang'
import{isPlaylist,probeAudio}from'../lib/audio-probe'
import{titleKeyOf}from'../lib/source-choice'

// One server's qualities are one server ("Hindi - 1080p" and "Hindi - 720p"; alpha's 1080p and 720p).
const serverKey=(v:any)=>String(v?.hosterName||'')||serverLabel(v).replace(/\s*[-–·|,]?\s*\(?\b\d{3,4}p\b\)?.*$/i,'').replace(/\(\d+x\d+\)/g,'').trim()||serverLabel(v)

export function EpisodeAudio({media,kind,ep,label}:{media:any,kind:'anime'|'series'|'movie',ep:any,label:string}){
 const[list,setList]=useState<any[]|null>(null),[,tick]=useState(0),[choose,setChoose]=useState(false)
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
   const seen=new Set<string>(),title=titleKeyOf(media)
   for(const v of l){const k=serverKey(v);if(seen.has(k))continue;seen.add(k);if(seen.size<=8&&isPlaylist(String(v.streamUrl||''))&&!guessAudio(v,{title,kind}))probeAudio(String(v.streamUrl)).catch(()=>{})}}).catch(()=>{})},1200)
  return()=>{alive=false;clearTimeout(id)}},[sid,url])
 if(!list?.length)return null
 // Server by server (its name, else each stream): the languages it has.
 const title=titleKeyOf(media),servers=new Map<string,Set<string>>()
 list.forEach((v:any,i:number)=>{const key=serverKey(v)||String(i),g=guessAudio(v,{title,kind})
  const set=servers.get(key)||new Set<string>();for(const l of[g?.lang||'',...(g?.langs||[])])if(l)set.add(l);servers.set(key,set)})
 const counts=new Map<string,number>();let unknown=0
 for(const langs of servers.values()){if(!langs.size)unknown++;for(const l of langs)counts.set(l,(counts.get(l)||0)+1)}
 const wanted=audioWanted(),known=[...counts.entries()].sort((a,b)=>Number(wanted.includes(b[0]))-Number(wanted.includes(a[0]))||b[1]-a[1])
 const parts=[...known.map(([l,n])=>plural(n,'{lang} ({n} server)','{lang} ({n} servers)').replace('{lang}',audioLangName(l))),...(unknown?[plural(unknown,'not stated ({n} server)','not stated ({n} servers)')]:[])]
 const toggle=(l:string)=>setAudioWanted(wanted.includes(l)?wanted.filter(x=>x!==l):[...wanted,l])
 return <div className="episode-audio" role="status">
  <p><b>{label}</b> · {t('audio: {list}',{list:parts.join(', ')})}
   {known.length>1&&!wanted.length&&<button className="linkbtn" aria-expanded={choose} onClick={()=>setChoose(c=>!c)}>{t('Choose my languages')}</button>}</p>
  {choose&&<div className="ap-langs" role="group" aria-label={t('Languages you want to hear')}>{AUDIO_CHOICES.slice(0,8).map(l=><button key={l} aria-pressed={wanted.includes(l)} className={wanted.includes(l)?'on':''} onClick={()=>toggle(l)}>{audioLangName(l,true)}</button>)}</div>}
 </div>}
