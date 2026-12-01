// PC: the permission box of the video sources (electron/engine-box.cjs). Video sources are
// programs from the repositories the person added; in the box they keep the internet, their
// own folder and the temporary folder, and cannot read the person's files or start programs.
// - EngineBoxSettings: the switch in Settings › Video, with what the box is doing.
// - EngineBoxNotice: said once when the engine could not start in the box (it then runs
//   without it until NovelReader starts again).
import React,{useEffect,useState}from'react'
import{t,plural}from'../i18n'
import{Help}from'../ui/common'
import{lsGet,lsSet}from'../lib/util'

function useEngineBox():[EngineBoxStatus|null,(s:EngineBoxStatus)=>void]{
 const[st,setSt]=useState<EngineBoxStatus|null>(null)
 useEffect(()=>{const nr=window.novelReader;if(typeof nr?.engineBox!=='function')return
  let live=true;nr.engineBox().then(s=>{if(live)setSt(s)}).catch(()=>{})
  const off=nr.onEngineBox?.(s=>{if(live)setSt(s)})
  return()=>{live=false;off&&off()}},[])
 return[st,setSt]
}

export function EngineBoxSettings(){
 const[st,setSt]=useEngineBox(),[busy,setBusy]=useState(false)
 if(!st||!st.available)return null
 // The switch moves at once; the engine restarts behind it (a few seconds).
 const toggle=async(on:boolean)=>{const was=st;setSt({...st,on});setBusy(true);try{setSt(await window.novelReader.engineSetBox!(on))}catch{setSt(was)}finally{setBusy(false)}}
 const n=st.refusals.reduce((a,r)=>a+r.count,0)
 const state=busy?t('The video engine is restarting…')
  :st.fellBack?t('The video engine stopped when it started in the box, so it runs without it until NovelReader restarts. If it happens again, send a problem report (Settings › About).')
  :!st.on?t('Off: video sources have the same rights as NovelReader on this PC.')
  :!st.active?t('On: the box applies when the video engine starts.')
  :n?plural(n,'On. The box refused {n} request of a source since NovelReader started (listed in the problem report).','On. The box refused {n} requests of sources since NovelReader started (listed in the problem report).')
  :t('On: the video sources run in the box.')
 return <section className="panel settings-block engine-box"><h2>{t('Video sources')}</h2>
  <label className="settings-check"><input type="checkbox" checked={st.on} disabled={busy} onChange={e=>toggle(e.target.checked)}/> {t('Keep video sources in a box (recommended)')}</label>
  <Help text={t('Video sources are programs from the repositories you added. In the box, a source keeps the internet, its own folder and the temporary folder, but cannot read your files or start other programs. Switching it restarts the video engine. If a source works only with the box off, send a problem report.')}/>
  <p className={'settings-help engine-box-state'+(st.fellBack?' warn':'')} role={st.fellBack?'alert':'status'}>{state}</p>
 </section>
}

export function EngineBoxNotice(){
 const[st]=useEngineBox(),[seen,setSeen]=useState(()=>lsGet('engineBoxNoticeSeen')||'')
 const at=st?.fellBack?String(st.fellBack.at):''
 if(!at||seen===at)return null
 return <div className="update-banner engine-box-notice" role="alert"><span>{t('The video engine could not start in the box that protects your PC from video sources: it runs without it until NovelReader restarts.')}</span><div><button onClick={()=>{lsSet('engineBoxNoticeSeen',at);setSeen(at)}}>{t('OK')}</button></div></div>
}
