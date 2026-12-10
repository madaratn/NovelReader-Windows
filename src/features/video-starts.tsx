// Settings › Video › Video starts: how long the last videos took to start (lib/start-log.ts), the
// step that takes the most time, and the last starts one by one (with the sources tried on the way).
import{useEffect,useState}from'react'
import{t,plural,getLang}from'../i18n'
import{readStarts,onStarts,clearStarts,secs,median,type VideoStart}from'../lib/start-log'
import{fastestSources}from'../lib/source-speed'

const when=(at:number)=>{const d=new Date(at),hm:Intl.DateTimeFormatOptions={hour:'2-digit',minute:'2-digit'}
 try{return d.toDateString()===new Date().toDateString()?d.toLocaleTimeString(getLang(),hm):d.toLocaleDateString(getLang(),{day:'numeric',month:'short'})+' '+d.toLocaleTimeString(getLang(),hm)}catch{return''}}
const triesText=(v:VideoStart)=>v.tries.map(x=>x.why==='slow'?t('{source} slow ({s})',{source:x.source,s:secs(x.ms)}):t('{source} failed ({s})',{source:x.source,s:secs(x.ms)})).join(', ')

export function VideoStartsSettings(){
 const[list,setList]=useState<VideoStart[]>(readStarts)
 useEffect(()=>onStarts(()=>setList(readStarts())),[])
 const recent=list.slice(0,10),fast=fastestSources()
 const find=median(recent.map(v=>v.find)),servers=median(recent.map(v=>v.servers)),picture=median(recent.map(v=>v.picture))
 const total=median(recent.map(v=>v.total)),most=Math.max(find,servers,picture)
 const advice=!recent.length?'':most===find?t('Most of the wait: finding a source that has the video. A slow or broken source tried first costs the most here; Settings › Sources shows which ones work.'):most===servers?t('Most of the wait: the servers of the episode, which the source’s site gives. It depends on the source; a faster one helps.'):t('Most of the wait: the first picture, once the server is chosen. It depends on your connection and on the server.')
 return <section className="panel settings-block video-starts"><h2>{t('Video starts')}</h2>
  {!recent.length?<p className="settings-help">{t('How long your videos take to start shows here after the first one: finding the source, its servers, then the first picture.')}</p>:<>
   <p className="vs-head">{plural(recent.length,'Your last video took {s} to start.','Your last {n} videos took {s} to start, usually.').replace('{s}',secs(total))}</p>
   <div className="vs-bar" aria-hidden="true"><span className="vs-find" style={{flexGrow:Math.max(find,1)}}/><span className="vs-servers" style={{flexGrow:Math.max(servers,1)}}/><span className="vs-picture" style={{flexGrow:Math.max(picture,1)}}/></div>
   <ul className="vs-legend">
    <li><i className="vs-find" aria-hidden="true"/>{t('Finding the source')} <b>{secs(find)}</b></li>
    <li><i className="vs-servers" aria-hidden="true"/>{t('Its servers')} <b>{secs(servers)}</b></li>
    <li><i className="vs-picture" aria-hidden="true"/>{t('First picture')} <b>{secs(picture)}</b></li>
   </ul>
   <p className="settings-help">{advice}</p>
   {fast.length>1?<><h3 className="settings-sub">{t('Your fastest sources')}</h3>
    <p className="settings-help">{t('Here, a title starts with its fastest source when it works.')}</p>
    <ol className="vs-fast">{fast.slice(0,5).map(([name,ms,n])=><li key={name}><span className="vs-src">{name}</span><b>{secs(ms)}</b><small>{plural(n,'{n} start','{n} starts')}</small></li>)}</ol></>:null}
   <h3 className="settings-sub">{t('The last starts')}</h3>
   <ol className="vs-list">{list.slice(0,6).map(v=><li key={v.at}>
    <span className="vs-when">{when(v.at)}</span><span className="vs-title">{v.title||'—'}</span><b className="vs-total">{secs(v.total)}</b>
    <small>{[v.source,v.before?t('found before the click'):'',v.tries.length?t('also tried: {list}',{list:triesText(v)}):''].filter(Boolean).join(' · ')}</small></li>)}</ol>
   <div className="libraryactions"><button onClick={()=>{clearStarts();setList([])}}>{t('Clear this list')}</button></div>
  </>}
 </section>}
