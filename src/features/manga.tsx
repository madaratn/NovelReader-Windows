// Books › Manga & manhwa: manga, manhwa, manhua and webtoons, in the language chosen, from
// MangaDex (lib/manga.ts) or from one of the sites the person added (lib/manga-ext.ts: the
// catalogue of sources, "More sources…"). What is popular or new, or a search; a title opens on its
// page, its chapters in the picture reader (features/comic.tsx), and it goes to the library like a novel.
import React,{useEffect,useMemo,useRef,useState}from'react'
import{t}from'../i18n'
import{lsGet,lsSet}from'../lib/util'
import{Cover,EmptyState,NoticeText,SkeletonCards,ViewToggle}from'../ui/common'
import{useCardView}from'../lib/card-view'
import{MANGA_LANGS,langName,mangaLang,mangaPlugin,mangaPopular,mangaSearch,myMangaSources,addMangaSource,removeMangaSource,extPlugin,type MangaPlugin}from'../lib/manga'
import{mangaCatalogue,ratingAllowed,pkgEnd,RECOMMENDED,type ExtSource}from'../lib/manga-ext'
import{onIos}from'../lib/engine'
import{Billboard}from'../ui/showcase'
import type{SearchHit}from'./search'

const hostOf=(u:string)=>{try{return new URL(u).hostname.replace(/^www\./,'')}catch{return''}}

/** The catalogue of sources for a language: add one (it becomes the page's source), or take one away. */
function MangaSources({code,onClose,onPick}:{code:string,onClose:()=>void,onPick:(p:MangaPlugin)=>void}){
 const[list,setList]=useState<ExtSource[]|null>(null),[err,setErr]=useState(''),[filter,setFilter]=useState(''),[tick,setTick]=useState(0)
 const box=useRef<HTMLDivElement>(null)
 const load=(force=false)=>{setErr('');setList(null);mangaCatalogue(force).then(setList).catch(e=>{setErr(String(e?.message||e));setList([])})}
 useEffect(()=>{load();box.current?.focus()},[])
 const mine=useMemo(()=>new Set(myMangaSources().map(p=>p.id)),[tick])
 const rows=useMemo(()=>{
  const best=RECOMMENDED[code]||[],rank=(s:ExtSource)=>{const i=best.indexOf(pkgEnd(s));return i<0?999:i},q=filter.trim().toLowerCase()
  return(list||[]).filter(s=>(s.lang===code||s.lang==='all')&&ratingAllowed(s.rating)&&(!q||(s.name+' '+s.site).toLowerCase().includes(q)))
   // (The recommended ones first, then the sites for everyone before the mixed ones.)
   .sort((a,b)=>rank(a)-rank(b)||a.rating-b.rating||Number(b.lang===code)-Number(a.lang===code)||a.name.localeCompare(b.name))},[list,code,filter])
 const add=(s:ExtSource)=>{const p=extPlugin(s,code);addMangaSource(p);setTick(x=>x+1);onPick(p)}
 const remove=(s:ExtSource)=>{removeMangaSource('kei.'+s.id);setTick(x=>x+1)}
 return <div className="qs-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}>
  <div className="qs move-panel manga-sources" role="dialog" aria-modal="true" aria-label={t('Manga and manhwa sources')} tabIndex={-1} ref={box} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose()}}}>
   <div className="home-head"><h2>{t('Sources in {lang}',{lang:langName(code).replace('\u200e','')})}</h2><button className="iconbtn" onClick={onClose} aria-label={t('Close')}>×</button></div>
   <div className="move-body">
    <p className="move-intro">{t('The sites themselves, read by the extensions the Mihon community keeps up. A site can be slow, change or close: if one does not answer, try another. Sites for adults only are not listed.')}</p>
    <input type="search" className="manga-sources-filter" value={filter} onChange={e=>setFilter(e.target.value)} placeholder={t('Find a source…')} aria-label={t('Find a source')}/>
    {err&&<div className="anime-toast error" role="alert"><NoticeText text={err}/><button onClick={()=>load(true)}>{t('Try again')}</button></div>}
    {list===null&&<p role="status"><span className="spinner" aria-hidden="true"/> {t('Loading…')}</p>}
    {list!==null&&!err&&rows.length===0&&<p className="move-empty">{filter.trim()?t('No source by that name in this language.'):t('No source in this language yet.')}</p>}
    <ul className="move-list">{rows.map(s=>{const added=mine.has('kei.'+s.id),best=(RECOMMENDED[code]||[]).includes(pkgEnd(s))
     return <li key={s.id} className="move-hit"><div className="move-row">
      <div className="move-meta"><b title={s.name}>{s.name}</b><small>{[hostOf(s.site),s.lang==='all'?t('several languages'):'',best?t('recommended'):'',s.rating>1?t('also has titles for adults'):''].filter(Boolean).join(' · ')}</small></div>
      {added?<><button className="primary" onClick={()=>{onPick(extPlugin(s,code))}}>{t('Open')}</button><button className="ghostbtn" onClick={()=>remove(s)} aria-label={t('Remove {name}',{name:s.name})}>{t('Remove')}</button></>
       :<button onClick={()=>add(s)} aria-label={t('Add {name}',{name:s.name})}>{'＋ '+t('Add')}</button>}
     </div></li>})}</ul>
   </div>
  </div>
 </div>}

type Tab='popular'|'latest'
const cache=new Map<string,{rows:any[],page:number,more:boolean}>()
const clean=(e:any)=>String(e?.message||e).replace(/^Error invoking remote method '[^']+': (Error: )?/,'')

export function MangaPage({library,onAdd,onPreview,onOpen}:{library:any[],onAdd:(h:SearchHit)=>Promise<any>,onPreview:(h:SearchHit)=>Promise<void>,onOpen:(item:any)=>void}){
 const posters=useCardView()[0]==='posters'
 const[code,setCode]=useState(mangaLang)
 // The source shown for this language: MangaDex, or one of the sites added for it (the last one used).
 const[sourceId,setSourceId]=useState(()=>String(lsGet('mangaSource:'+mangaLang())||'')),[picker,setPicker]=useState(false),[sourcesTick,setSourcesTick]=useState(0)
 const mine=useMemo(()=>myMangaSources().filter(p=>p.code===code),[code,sourcesTick,picker])
 const plugin:MangaPlugin=mine.find(p=>p.id===sourceId)||mangaPlugin(code),ext=plugin.provider==='kei'
 useEffect(()=>{const on=()=>setSourcesTick(x=>x+1);window.addEventListener('nr-manga-sources',on);return()=>window.removeEventListener('nr-manga-sources',on)},[])
 const pickLang=(c:string)=>{setCode(c);setSourceId(String(lsGet('mangaSource:'+c)||''))}
 const pickSource=(id:string)=>{setSourceId(id);lsSet('mangaSource:'+code,id)}
 const[tab,setTab]=useState<Tab>(()=>sessionStorage.getItem('mangaTab')==='latest'?'latest':'popular')
 const[query,setQuery]=useState(()=>sessionStorage.getItem('mangaQuery')||''),[searched,setSearched]=useState(()=>sessionStorage.getItem('mangaQuery')||'')
 const[rows,setRows]=useState<any[]>([]),[page,setPage]=useState(1),[more,setMore]=useState(false),[loading,setLoading]=useState(false),[err,setErr]=useState(''),[busy,setBusy]=useState('')
 const token=useRef(0),rowsRef=useRef<any[]>([])
 const key=plugin.id+'|'+(searched?'q:'+searched:tab)
 const load=async(first:number)=>{
  const my=++token.current
  if(first===1){const c=cache.get(key);if(c){rowsRef.current=c.rows;setRows(c.rows);setPage(c.page);setMore(c.more);setErr('');return}rowsRef.current=[];setRows([])}
  setLoading(true);setErr('')
  try{
   // The titles with nothing to read here are left out (lib/manga.ts): a short page is not the
   // last one, and a page that brought nothing is followed by the next (three at most).
   for(let pg=first;pg<first+3;pg++){
    const res:any[]=searched?await mangaSearch(plugin,searched,pg,{readable:true}):await mangaPopular(plugin,pg,tab==='latest')
    if(my!==token.current)return
    const base=pg===1?[]:rowsRef.current,seen=new Set(base.map(x=>x.path)),fresh=res.filter(x=>!seen.has(x.path)),all=[...base,...fresh],next=!!((res as any).more??res.length>=20)
    rowsRef.current=all;setRows(all);setPage(pg);setMore(next);cache.set(key,{rows:all,page:pg,more:next})
    if(fresh.length||!next)break}}
  catch(e){if(my===token.current)setErr(clean(e))}
  finally{if(my===token.current)setLoading(false)}}
 useEffect(()=>{lsSet('mangaLang',code);sessionStorage.setItem('mangaTab',tab);sessionStorage.setItem('mangaQuery',searched);load(1)},[key])
 const owned=(n:any)=>library.find(x=>x.id===plugin.id+':'+n.path)
 const act=async(k:string,f:()=>Promise<any>,what:string)=>{setBusy(k);setErr('');try{await f()}catch(e){setErr(what+' '+clean(e))}finally{setBusy('')}}
 const search=(e:React.FormEvent)=>{e.preventDefault();setSearched(query.trim())}
 // A title's buttons, on its card and in the spotlight.
 const actionsFor=(n:any)=>{const item=owned(n),k=n.path,h={plugin,novel:n};return item?<button className="inlib" onClick={()=>onOpen(item)}>{'✓ '+t('Open')}</button>:<>
  <button className="primary" disabled={!!busy} onClick={()=>act('r'+k,()=>onPreview(h),t('Could not open this title:'))}>{busy==='r'+k?t('Opening…'):t('Read')}</button>
  <button disabled={!!busy} onClick={()=>act('a'+k,()=>onAdd(h),t('Could not add novel:'))}>{busy==='a'+k?t('Adding…'):'＋ '+t('Add')}</button></>}
 // In the spotlight: the first popular titles that have a cover.
 const spot=useMemo(()=>rows.filter(n=>n.cover&&n.path).slice(0,5),[rows])
 return <div className="media-search-page media-discover books-search-ui manga-page">
  <header><div><h1>{t('Manga & manhwa')}</h1><p>{t('Manga, manhwa, manhua and webtoons, from MangaDex or from the sites you add, read in the picture reader: a long strip that scrolls, or page by page.')}</p></div></header>
  <form className="manga-search" role="search" onSubmit={search}>
   <input type="search" value={query} onChange={e=>{setQuery(e.target.value);if(!e.target.value)setSearched('')}} placeholder={t('Search a manga or a manhwa…')} aria-label={t('Search a manga or a manhwa')}/>
   <button className="primary" type="submit" disabled={!query.trim()}>{t('Search')}</button>
  </form>
  <div className="discover-bar">
   {searched?<p className="manga-searched" role="status">{t('Results for “{q}”',{q:searched})} <button className="linkbtn" onClick={()=>{setQuery('');setSearched('')}}>{t('Back to the lists')}</button></p>
    :<div className="shelftabs" role="tablist" aria-label={t('Lists')}>{(['popular','latest'] as const).map(x=><button key={x} role="tab" aria-selected={tab===x} className={'shelftab'+(tab===x?' on':'')} onClick={()=>setTab(x)}>{x==='popular'?t('Popular'):t('Latest')}</button>)}</div>}
   <label>{t('Language')}<select value={code} onChange={e=>pickLang(e.target.value)}>{MANGA_LANGS.map(c=><option key={c} value={c}>{langName(c).replace('\u200e','')}</option>)}</select></label>
   <label className="manga-source">{t('Source')}<select value={plugin.id} onChange={e=>pickSource(e.target.value)}><option value={mangaPlugin(code).id}>MangaDex</option>{mine.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
   {!onIos()&&<button className="ghostbtn manga-more-sources" onClick={()=>setPicker(true)}>{t('More sources…')}</button>}
   <ViewToggle/>
  </div>
  {picker&&<MangaSources code={code} onClose={()=>setPicker(false)} onPick={p=>{pickSource(p.id);setPicker(false)}}/>}
  {err&&<div className="anime-toast error" role="alert"><NoticeText text={err}/>{!loading&&<button onClick={()=>load(rows.length?page+1:1)}>{t('Try again')}</button>}</div>}
  {rows.length>0&&<h2 className="sr-only">{searched?t('Results for “{q}”',{q:searched}):tab==='latest'?t('Latest'):t('Popular')}</h2>}
  {!searched&&tab==='popular'&&spot.length>0&&<Billboard key={String(plugin.id)} kicker={t('Popular on {source}',{source:plugin.name})} items={spot.map(n=>({key:String(n.path),name:String(n.name),cover:n.cover,sub:t('Manga & manhwa')}))} actions={i=>actionsFor(spot[i])}/>}
  {rows.length>0&&<div className={'resultgrid'+(posters?' posters':'')}>{rows.map(n=><article className="resultcard" key={n.path}><Cover src={n.cover} name={n.name}/><div className="resultmeta"><h3>{n.name}</h3><small>{plugin.name}</small><div className="resultactions">{actionsFor(n)}</div></div></article>)}</div>}
  {loading&&<div className="searchstatus running" role="status"><div className="searchstatus-text"><span className="spinner"/>{t('Loading…')}</div></div>}
  {loading&&rows.length===0&&<SkeletonCards posters={posters}/>}
  {!loading&&!err&&rows.length===0&&(searched
   ?<EmptyState icon="search" title={t('Nothing found')} text={t('No manga or manhwa by that name in this language. Try another spelling, its English title, or another language.')}/>
   :<EmptyState icon="comics" title={t('Nothing here')} text={ext?t('{source} has nothing to show right now. Try again later, or another source.',{source:plugin.name}):t('MangaDex has nothing to show in this language right now. Try another language.')}/>)}
  {!loading&&more&&rows.length>0&&<div className="discover-more"><button onClick={()=>load(page+1)}>{t('Load more')}</button></div>}
 </div>
}
