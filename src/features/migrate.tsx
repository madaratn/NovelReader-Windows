import React,{useEffect,useRef,useState}from'react'
import{t,plural}from'../i18n'
import{Cover}from'../ui/common'
import{sameTitle,searchQuery}from'../lib/title-match'
import{landing,type Landing}from'../lib/migrate'
import{recordHealth,preferredLang}from'./search'
import{readingOf}from'./library'
import{searchBooks}from'../lib/book-api'

// ---- Moving a novel to another source -------------------------------------------------
// The same title is looked for on the other sources (its language and the usual ones,
// or all of them); each one found can be opened to see its chapters and where the reader
// would land, then the novel moves there with its place, notes and downloads.
type Hit={plugin:any,novel:any,score:number}
type Seen={state:'loading'}|{state:'error',error:string}|{state:'ok',detail:any,chapters:any[],land:Landing|null}
const HOW:Record<Landing['how'],()=>string>={number:()=>t('Same chapter number.'),nearest:()=>t('That chapter is not there: the closest one before it.'),position:()=>t('No chapter numbers: the same place in the list.')}
const keyOf=(h:{plugin:any,novel:any})=>h.plugin.id+':'+h.novel.path

export function MoveSource({novel,plugins,ensurePlugins,onCheck,onMove,onClose}:{novel:any,plugins:any[],ensurePlugins:()=>Promise<any[]>,onCheck:(h:{plugin:any,novel:any})=>Promise<any>,onMove:(h:{plugin:any,novel:any},detail:any)=>Promise<void>,onClose:()=>void}){
 const[all,setAll]=useState(false),[hits,setHits]=useState<Hit[]>([]),[seen,setSeen]=useState<Record<string,Seen>>({}),[open,setOpen]=useState('')
 const[status,setStatus]=useState({running:true,checked:0,total:0,errors:0}),[moving,setMoving]=useState(''),[err,setErr]=useState('')
 const token=useRef(0),box=useRef<HTMLDivElement>(null)
 const lang=String(novel.source?.lang||''),reading=readingOf(novel.id)
 const run=async(allLangs:boolean)=>{
  const my=++token.current;setHits([]);setOpen('');setErr('')
  let list=plugins;if(!list.length){try{list=await ensurePlugins()}catch(e:any){if(my===token.current){setErr(t('Could not load the source list:')+' '+String(e?.message||e));setStatus(s=>({...s,running:false}))}return}}
  const targets=list.filter(p=>p.id!==novel.source?.id&&(allLangs||String(p.lang||'')===lang||preferredLang(String(p.lang||''))))
  let checked=0,errors=0;const found:Hit[]=[],queue=[...targets],q=searchQuery(novel.name)
  setStatus({running:true,checked,total:targets.length,errors})
  // Same title first, then a source in the novel's language, then by name.
  const sorted=()=>[...found].sort((a,b)=>b.score-a.score||(String(b.plugin.lang)===lang?1:0)-(String(a.plugin.lang)===lang?1:0)||String(a.plugin.name).localeCompare(String(b.plugin.name),undefined,{numeric:true}))
  const worker=async()=>{while(queue.length&&my===token.current){const plugin=queue.shift()!,t0=Date.now()
   try{const res=await searchBooks(plugin,q);recordHealth(plugin.id,true,Date.now()-t0);if(my!==token.current)return
    for(const n of res||[]){const score=sameTitle(novel.name,n?.name);if(score>=70&&n?.path&&!found.some(f=>keyOf(f)===plugin.id+':'+n.path))found.push({plugin,novel:n,score})}
    setHits(sorted())}
   catch{errors++;recordHealth(plugin.id,false)}
   if(my!==token.current)return
   checked++;setStatus(s=>({...s,checked,errors}))}}
  await Promise.all(Array.from({length:6},worker))
  if(my===token.current)setStatus(s=>({...s,running:false}))}
 useEffect(()=>{run(false);box.current?.focus();return()=>{token.current++}},[])
 const check=async(h:Hit)=>{const k=keyOf(h);setOpen(k);if(seen[k]&&seen[k].state!=='error')return
  setSeen(s=>({...s,[k]:{state:'loading'}}))
  try{const detail=await onCheck(h),chapters:any[]=Array.isArray(detail?.chapters)?detail.chapters:[]
   if(!chapters.length)throw Error(t('No chapters on this source.'))
   setSeen(s=>({...s,[k]:{state:'ok',detail,chapters,land:reading&&novel.chapters?.length?landing(novel.chapters,reading.index,chapters):null}}))}
  catch(e:any){setSeen(s=>({...s,[k]:{state:'error',error:String(e?.message||e)}}))}}
 const move=async(h:Hit,detail:any)=>{const k=keyOf(h);setMoving(k);setErr('')
  try{await onMove(h,detail)}catch(e:any){setErr(t('Could not move it:')+' '+String(e?.message||e));setMoving('')}}
 const toggleAll=(v:boolean)=>{setAll(v);run(v)}
 const pct=status.total?Math.round(status.checked/status.total*100):0
 return <div className="qs-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!moving)onClose()}}>
  <div className="qs move-panel" role="dialog" aria-modal="true" aria-label={t('Move to another source')} tabIndex={-1} ref={box} onKeyDown={e=>{if(e.key==='Escape'&&!moving){e.preventDefault();e.stopPropagation();onClose()}}}>
   <div className="home-head"><h2>{t('Move to another source')}</h2><button className="iconbtn" onClick={onClose} disabled={!!moving} aria-label={t('Close')}>×</button></div>
   <div className="move-body">
    <p className="move-intro">{t('“{name}” is read on {source}. Pick the same title on another source: your place, your notes and your downloads follow.',{name:novel.name,source:novel.source?.name||'?'})}</p>
    <div className={'searchstatus'+(status.running?' running':'')} role="status" aria-live="polite">
     <div className="searchstatus-text">{status.running?<><span className="spinner" aria-hidden="true"/>{t('Searching {checked} / {total} sources…',{checked:status.checked,total:status.total})}</>:<b>{plural(hits.length,'{n} source has this title','{n} sources have this title')}</b>}{status.errors>0&&<small>{plural(status.errors,'{n} source did not answer.','{n} sources did not answer.')}</small>}</div>
     <div className="libbar"><span style={{width:(status.running?pct:100)+'%'}}/></div>
    </div>
    <label className="settings-check move-all"><input type="checkbox" checked={all} disabled={status.running&&!all} onChange={e=>toggleAll(e.target.checked)}/> {t('Search the sources of every language')}</label>
    {err&&<div className="anime-toast error" role="alert"><span>{err}</span><button aria-label={t('Dismiss')} onClick={()=>setErr('')}>×</button></div>}
    {!status.running&&!hits.length&&<p className="move-empty">{all?t('No other source has this title. It may be written another way there: try Search with a shorter title.'):t('No other source in these languages has this title. Search the sources of every language, above.')}</p>}
    <ul className="move-list">{hits.map(h=>{const k=keyOf(h),s=seen[k],isOpen=open===k
     return <li key={k} className={'move-hit'+(isOpen?' open':'')}>
      <div className="move-row"><Cover src={h.novel.cover} name={h.novel.name}/>
       <div className="move-meta"><b title={h.novel.name}>{h.novel.name}</b><small>{h.plugin.name} · {h.plugin.lang}</small></div>
       {!isOpen&&<button onClick={()=>check(h)} disabled={!!moving}>{t('See')}</button>}</div>
      {isOpen&&<div className="move-detail">
       {(!s||s.state==='loading')&&<p><span className="spinner" aria-hidden="true"/> {t('Loading…')}</p>}
       {s?.state==='error'&&<p className="move-error">{t('Could not open this title:')+' '+s.error} <button className="linkbtn" onClick={()=>{setSeen(x=>{const y={...x};delete y[k];return y});check(h)}}>{t('Try again')}</button></p>}
       {s?.state==='ok'&&<>
        <p>{plural(s.chapters.length,'{n} chapter','{n} chapters')} · {t('the last one: “{name}”',{name:String(s.chapters[s.chapters.length-1]?.name||s.chapters[s.chapters.length-1]?.title||'')})}</p>
        {s.land&&<p className="move-land"><b>{t('You continue at “{name}”.',{name:String(s.chapters[s.land.index]?.name||s.chapters[s.land.index]?.title||t('Chapter {n}',{n:s.land.index+1}))})}</b> <small>{HOW[s.land.how]()}</small></p>}
        <div className="move-actions"><button className="primary" disabled={!!moving} onClick={()=>move(h,s.detail)}>{moving===k?<><span className="spinner" aria-hidden="true"/>{t('Moving…')}</>:t('Move here')}</button><button className="ghostbtn" disabled={!!moving} onClick={()=>setOpen('')}>{t('Cancel')}</button></div></>}
      </div>}
     </li>})}</ul>
   </div>
  </div>
 </div>}
