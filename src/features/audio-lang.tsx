// The language of a video's audio, in the player (the "Audio" chip under the video) and in
// Settings › Video (lib/audio-lang.ts): what is known of it and from where; which language the
// person hears (noted for this source and title); the languages they want to hear; and, when the
// audio is in another one, a way to find it in theirs (main.tsx: another server of the same source,
// else another source).
import React,{useEffect,useState}from'react'
import{t,plural}from'../i18n'
import{Icon}from'../ui/common'
import{AUDIO_CHOICES,audioFromTracks,audioLangName,audioOk,audioWanted,forgetNoted,guessAudio,loadSiteLangs,notedAudio,notedCount,noteAudio,serverLabel,setAudioWanted,siteLangOf}from'../lib/audio-lang'
import{canListen,isListening,listenTo}from'../lib/listen'
import{ListenOffer,ListenSettings,useListen}from'./listen'

const useAudioTick=()=>{const[,tick]=useState(0);useEffect(()=>{const f=()=>tick(x=>x+1);window.addEventListener('nr-audio-lang',f);return()=>window.removeEventListener('nr-audio-lang',f)},[])}
const toggleWanted=(l:string)=>{const w=audioWanted();setAudioWanted(w.includes(l)?w.filter(x=>x!==l):[...w,l])}
function LangButtons({langs,on,pick}:{langs:string[],on:(l:string)=>boolean,pick:(l:string)=>void}){
 return <div className="ap-langs">{langs.map(l=><button key={l} aria-pressed={on(l)} className={on(l)?'on':''} onClick={()=>pick(l)}>{l==='other'?t('Another'):audioLangName(l,true)}</button>)}</div>}

export function useAudioLang({video,tracks,trackIndex,kind,title,onTrack,onWrongAudio}:{video:any,tracks:any[],trackIndex:number,kind?:string,title:string,onTrack?:(i:number)=>void,onWrongAudio?:()=>void}){
 const[open,setOpen]=useState(false),[hidden,setHidden]=useState('')
 useAudioTick()
 const listen=useListen()
 const[,siteTick]=useState(0)
 useEffect(()=>{loadSiteLangs().then(()=>siteTick(x=>x+1)).catch(()=>{})},[])
 useEffect(()=>{setOpen(false)},[video?.streamUrl])
 const sid=String(video?.sourceId||''),label=serverLabel(video)
 const local=!sid||!title||video?.offline
 const guess=local?null:guessAudio(video,{tracks,trackIndex,title,kind})
 // A server that says nothing: the listener hears it once it has played a little (8 s: the start
 // of the video comes first).
 const unknown=!local&&!guess?.lang
 useEffect(()=>{if(!unknown||listen.phase!=='ready')return;const id=setTimeout(()=>{if(canListen())listenTo(video,{title}).catch(()=>{})},8000);return()=>clearTimeout(id)},[video?.streamUrl,unknown,listen.phase])
 // (A file on this device, a YouTube video: nothing to say.)
 if(local)return{button:null,panel:null,banner:null}
 const wanted=audioWanted(),site=siteLangOf(sid)
 const mismatch=!!guess?.lang&&!audioOk(guess.lang,wanted)
 const name=guess?.lang?audioLangName(guess.lang,true):guess?.original?t('Original version'):t('Not stated')
 const how=!guess?(site&&site!=='all'&&site!=='multi'?t('This source does not say the language of its audio. Its site is in {lang}: the audio may be in another one.',{lang:audioLangName(site)}):t('This source does not say the language of its audio.'))
  :guess.how==='track'?t('Said by the stream itself (its audio tracks).')
  :guess.how==='stream'?t('Written in the video itself (read before it played).')
  :guess.how==='noted'?(guess.often?t('Noted by you for other titles of this source.'):t('Noted by you for this title.'))
  :guess.how==='heard'?t('Recognized by listening (an AI on this device, {p} % sure).',{p:Math.round((guess.p||0)*100)})
  :guess.original?t('Said by the server’s name: the original version, with subtitles.')
  :t('Said by the server’s name: “{label}”.',{label})
 const noted=notedAudio(sid,title,label),heard=noted&&!noted.often?noted.lang:''
 const langsText=wanted.map(l=>audioLangName(l)).join(', ')
 // Another audio track of this stream in a language wanted: that one; else another server or source.
 const better=(tracks||[]).findIndex((_x:any,i:number)=>{const l=audioFromTracks(tracks,i)?.lang||'';return!!l&&wanted.includes(l)})
 const find=better>=0&&onTrack?()=>onTrack(better):onWrongAudio
 // (On a phone: the icon and the language's code, "EN"; the words stay for screen readers.)
 const button=<button className={'trackbtn audio-lang'+(mismatch?' warn':'')} data-short={guess?.lang?guess.lang.toUpperCase():'?'} aria-expanded={open} onClick={()=>setOpen(o=>!o)} title={how}><Icon name={mismatch?'alert':'volume'} inline/><span className="tb-label">{t('Audio: {lang}',{lang:name})}</span></button>
 const panel=open?<div className="audio-panel" role="group" aria-label={t('Audio language')}>
  <p className="ap-how">{how}</p>
  {unknown&&(isListening(video)?<p className="ap-listening" role="status">{t('Listening to find its language…')}</p>:listen.phase!=='ready'?<ListenOffer/>:null)}
  <span>{t('Which language do you hear?')}</span>
  <LangButtons langs={[...AUDIO_CHOICES.slice(0,8),'other']} on={l=>heard===l} pick={l=>noteAudio(sid,title,heard===l?'':l,label)}/>
  <span>{t('Languages you want to hear')}</span>
  <LangButtons langs={AUDIO_CHOICES.slice(0,8)} on={l=>wanted.includes(l)} pick={toggleWanted}/>
  {mismatch&&find?<button className="primary ap-find" onClick={()=>{setOpen(false);find()}}>{t('Find it in {langs}',{langs:langsText})}</button>
   :!wanted.length?<small>{t('Choose the languages you want: the servers and sources known to be in another language then come last.')}</small>:null}
 </div>:null
 const banner=mismatch&&!open&&hidden!==String(video?.streamUrl)?<div className="audio-mismatch" role="status"><span>{t('Audio in {lang} here.',{lang:audioLangName(guess!.lang)})}</span>
  {find&&<button onClick={()=>find()}>{t('Find it in {langs}',{langs:langsText})}</button>}
  <button aria-label={t('Dismiss')} onClick={()=>setHidden(String(video?.streamUrl))}>×</button></div>:null
 return{button,panel,banner}}

// Settings › Video.
export function AudioLangSettings(){
 useAudioTick()
 const wanted=audioWanted(),n=notedCount()
 return <section className="panel settings-block audio-langs"><h2>{t('Audio language')}</h2>
  <p className="settings-help">{t('Sources rarely say the language of their audio, and an English site may give Hindi dubs. The player says what is known (“Audio” under the video), and you can tell it which language you hear.')}</p>
  <span className="settings-label">{t('Languages you want to hear')}</span>
  <LangButtons langs={AUDIO_CHOICES} on={l=>wanted.includes(l)} pick={toggleWanted}/>
  <p className="settings-help">{wanted.length?t('Servers and sources known to be in another language come last; the player offers to find the video in {langs}.',{langs:wanted.map(l=>audioLangName(l)).join(', ')}):t('No preference: every language plays.')}</p>
  {n>0&&<div className="settings-row audio-noted"><span>{plural(n,'{n} title noted with the language you heard.','{n} titles noted with the language you heard.')}</span><button onClick={()=>forgetNoted()}>{t('Forget them')}</button></div>}
  <ListenSettings/>
 </section>}
