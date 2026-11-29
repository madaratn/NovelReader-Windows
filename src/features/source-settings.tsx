// Settings of a video source: its extension's own (language VF / VOSTFR, quality, preferred
// server, the site's address…), read and saved by the engine (/api/v1/sources/{id}/prefs, on
// the PC and on the phone). Opened under the source in Sources › Installed sources. A change is
// used for the next search or episode (the episodes' servers fetched before are forgotten).
import React,{useEffect,useState}from'react'
import{t}from'../i18n'
import{engineFetch}from'../lib/engine'
import{cleanEngineError}from'../lib/media'
import{videoListCache}from'./media-player'

type Pref={key:string|null,title:string|null,summary:string|null,type:string,value?:string|null,values?:string[]|null,labels?:string[]|null}
type Loaded={busy:boolean,error:string,prefs:Pref[]}
export type SettingsSource={id:string,name?:string,lang?:string}

/** The servers already fetched for this source's episodes (they may change with its settings). */
export function forgetSourceVideos(sourceId:string){for(const k of[...videoListCache.keys()])if(k.startsWith(String(sourceId)+'|'))videoListCache.delete(k)}

export function SourceSettings({name,sources,onClose}:{name:string,sources:SettingsSource[],onClose:()=>void}){
 const[pick,setPick]=useState(String(sources[0]?.id||''))
 return <div className="source-settings" role="group" aria-label={t('Settings of {name}',{name})}>
  <div className="source-settings-head"><b>{t('Settings of {name}',{name})}</b>
   {sources.length>1&&<label>{t('Source')}<select value={pick} onChange={e=>setPick(e.target.value)}>{sources.map(s=><option key={s.id} value={s.id}>{String(s.name||s.id)+(s.lang?' ('+String(s.lang).toUpperCase()+')':'')}</option>)}</select></label>}
   <button className="source-settings-close" onClick={onClose}>{t('Close')}</button></div>
  {pick&&<PrefsOf key={pick} id={pick}/>}
 </div>}

function PrefsOf({id}:{id:string}){
 const[st,setSt]=useState<Loaded>({busy:true,error:'',prefs:[]}),[saved,setSaved]=useState('')
 useEffect(()=>{let alive=true
  engineFetch('/api/v1/sources/'+encodeURIComponent(id)+'/prefs').then((d:any)=>{if(!alive)return
   const prefs=(Array.isArray(d?.prefs)?d.prefs:[]).filter((p:Pref)=>p&&p.key&&p.type!=='unknown')
   setSt({busy:false,prefs,error:d?.error?t('This source could not show its settings: {error}',{error:String(d.error).slice(0,200)}):''})})
  .catch((e:any)=>{if(alive)setSt({busy:false,prefs:[],error:/\b404\b|not found/i.test(String(e?.message||e))?t('The settings of sources need the latest version of the app on this device.'):cleanEngineError(e)})})
  return()=>{alive=false}},[id])
 const save=async(p:Pref,value:string|boolean)=>{const key=String(p.key)
  try{const r:any=await engineFetch('/api/v1/sources/'+encodeURIComponent(id)+'/prefs','POST',{[key]:value});if(r&&r.ok===false)throw Error(String(r.error||'error'))
   setSt(s=>({...s,error:'',prefs:s.prefs.map(x=>x.key===key?{...x,value:String(value)}:x)}));forgetSourceVideos(id);setSaved(key)}
  catch(e:any){setSt(s=>({...s,error:t('Not saved: {error}',{error:cleanEngineError(e)})}))}}
 if(st.busy)return <p className="source-settings-note"><span className="spinner" aria-hidden="true"/>{t('Loading the settings…')}</p>
 return <>{st.error&&<p className="source-settings-error" role="alert">{st.error}</p>}
  {!st.error&&!st.prefs.length&&<p className="source-settings-note">{t('This source has no settings.')}</p>}
  {st.prefs.length>0&&<div className="pref-list">{st.prefs.map(p=><PrefRow key={String(p.key)} p={p} saved={saved===p.key} onSave={v=>save(p,v)}/>)}</div>}
  {st.prefs.length>0&&<p className="source-settings-note">{t('A change is used for the next search or episode. A new address for the site may need the app to be restarted.')}</p>}</>}

function PrefRow({p,saved,onSave}:{p:Pref,saved:boolean,onSave:(v:string|boolean)=>void}){
 const values=(p.values||[]).map(String),labels=(p.labels||[]).map(String),cur=String(p.value??'')
 const title=String(p.title||p.key)
 // (Android summaries say "%s" for the choice made: it is shown in the list itself.)
 const sum=String(p.summary||'').includes('%s')?'':String(p.summary||'')
 const text=<span className="pref-text">{title}{sum&&<small>{sum}</small>}</span>
 const tick=saved?<span className="pref-saved" role="status">{'✓ '+t('Saved')}</span>:null
 if(p.type==='switch')return <label className="pref-row pref-switch"><input type="checkbox" checked={cur==='true'} onChange={e=>onSave(e.target.checked)}/>{text}{tick}</label>
 if(p.type==='list')return <label className="pref-row">{text}<select value={cur} onChange={e=>onSave(e.target.value)}>
  {!values.includes(cur)&&<option value={cur}>{cur||'—'}</option>}
  {values.map((v,i)=><option key={v+'#'+i} value={v}>{labels[i]||v}</option>)}</select>{tick}</label>
 if(p.type==='text')return <TextPref p={p} text={text} tick={tick} onSave={onSave}/>
 // Several choices at once: shown as they are (changed in the source's own screen only).
 return <div className="pref-row">{text}<small className="pref-multi">{cur?cur.split(',').join(', '):'—'}</small></div>}

function TextPref({p,text,tick,onSave}:{p:Pref,text:React.ReactNode,tick:React.ReactNode,onSave:(v:string)=>void}){
 const was=String(p.value??''),[v,setV]=useState(was)
 useEffect(()=>{setV(was)},[was])
 const changed=v.trim()!==was.trim()
 return <div className="pref-row pref-input">{text}<span className="pref-edit"><input aria-label={String(p.title||p.key)} value={v} onChange={e=>setV(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&changed)onSave(v.trim())}}/>{changed&&<button className="primary" onClick={()=>onSave(v.trim())}>{t('Save')}</button>}</span>{tick}</div>}
