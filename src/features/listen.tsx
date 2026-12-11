// The audio language listener (lib/listen.ts) in the interface: the offer to download it (on a
// title's page and in the player, where a server says nothing of its audio), its progress, and its
// place in Settings › Video › Audio language.
import React,{useEffect,useState}from'react'
import{t}from'../i18n'
import{installListen,listenBytes,listenState,listenSupport,listenSupported,removeListen,type ListenState}from'../lib/listen'

export const mb=(bytes:number)=>t('{n} MB',{n:Math.max(1,Math.round((bytes||0)/1e6))})
export function useListen():ListenState{
 const[s,setS]=useState(listenState())
 useEffect(()=>{const f=()=>setS({...listenState()});window.addEventListener('nr-listen',f);f();return()=>window.removeEventListener('nr-listen',f)},[])
 return s}

const unsupported=()=>listenSupport()==='memory'?t('Not available on this device: it does not have enough memory.'):t('Not available on this device: its web engine is too old.')
function Progress({s}:{s:ListenState}){
 return <div className="listen-progress" role="status">
  <span>{t('Downloading the listener… {done} of {total}',{done:mb(s.done||0),total:mb(s.total||listenBytes())})}</span>
  <progress max={s.total||listenBytes()} value={s.done||0}/></div>}

/** Why and what it costs, and the button (nothing once it is here). */
export function ListenOffer(){
 const s=useListen()
 if(s.phase==='ready')return null
 if(!listenSupported())return <p className="listen-offer"><small>{unsupported()}</small></p>
 if(s.phase==='downloading')return <div className="listen-offer"><Progress s={s}/></div>
 const size=mb(listenBytes())
 return <div className="listen-offer">
  <p>{t('An AI on this device listens to a few seconds of each server that says nothing of its audio, and tells its language. One download of {size}; it listens only on Wi-Fi, and the sound stays on the device.',{size})}</p>
  {s.phase==='error'&&<p className="listen-error" role="alert">{t('The download failed: {error}',{error:String(s.error||'')})}</p>}
  <button className="primary" onClick={()=>{installListen().catch(()=>{})}}>{t('Download ({size})',{size})}</button>
 </div>}

// Settings › Video › Audio language.
export function ListenSettings(){
 const s=useListen(),size=mb(listenBytes())
 return <div className="listen-settings">
  <span className="settings-label">{t('Recognize the language by listening')}</span>
  <p className="settings-help">{t('When a server says nothing of its audio, an AI on this device listens to a few seconds of it and tells its language: before you press Play on a title’s page, and in the player. Never on mobile data; the sound stays on the device.')}</p>
  {!listenSupported()?<p className="settings-help">{unsupported()}</p>
   :s.phase==='ready'?<div className="settings-row"><span>{t('Ready: {size} on this device.',{size})}</span><button onClick={()=>{removeListen().catch(()=>{})}}>{t('Remove')}</button></div>
   :s.phase==='downloading'?<Progress s={s}/>
   :<div className="settings-row">{s.phase==='error'?<span className="listen-error" role="alert">{t('The download failed: {error}',{error:String(s.error||'')})}</span>:<span>{t('Not downloaded.')}</span>}<button className="primary" onClick={()=>{installListen().catch(()=>{})}}>{t('Download ({size})',{size})}</button></div>}
 </div>}
