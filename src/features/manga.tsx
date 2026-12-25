// Books › Manga & manhwa: manga, manhwa, manhua and webtoons from MangaDex (lib/manga.ts), in the
// language chosen. What is popular or new, or a search; a title opens on its page, its chapters in
// the picture reader (features/comic.tsx), and it goes to the library like a novel.
import React,{useEffect,useRef,useState}from'react'
import{t}from'../i18n'
import{lsSet}from'../lib/util'
import{Cover,EmptyState,NoticeText,SkeletonCards,ViewToggle}from'../ui/common'
import{useCardView}from'../lib/card-view'
import{MANGA_LANGS,langName,mangaLang,mangaPlugin,mangaPopular,mangaSearch}from'../lib/manga'
import type{SearchHit}from'./search'

type Tab='popular'|'latest'
const cache=new Map<string,{rows:any[],page:number,more:boolean}>()
const clean=(e:any)=>String(e?.message||e).replace(/^Error invoking remote method '[^']+': (Error: )?/,'')

export function MangaPage({library,onAdd,onPreview,onOpen}:{library:any[],onAdd:(h:SearchHit)=>Promise<any>,onPreview:(h:SearchHit)=>Promise<void>,onOpen:(item:any)=>void}){
 const posters=useCardView()[0]==='posters'
 const[code,setCode]=useState(mangaLang),plugin=mangaPlugin(code)
 const[tab,setTab]=useState<Tab>(()=>sessionStorage.getItem('mangaTab')==='latest'?'latest':'popular')
 const[query,setQuery]=useState(()=>sessionStorage.getItem('mangaQuery')||''),[searched,setSearched]=useState(()=>sessionStorage.getItem('mangaQuery')||'')
 const[rows,setRows]=useState<any[]>([]),[page,setPage]=useState(1),[more,setMore]=useState(false),[loading,setLoading]=useState(false),[err,setErr]=useState(''),[busy,setBusy]=useState('')
 const token=useRef(0),rowsRef=useRef<any[]>([])
 const key=code+'|'+(searched?'q:'+searched:tab)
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
 return <div className="media-search-page media-discover books-search-ui manga-page">
  <header><div><h1>{t('Manga & manhwa')}</h1><p>{t('Manga, manhwa, manhua and webtoons from MangaDex, read in the picture reader: a long strip that scrolls, or page by page.')}</p></div></header>
  <form className="manga-search" role="search" onSubmit={search}>
   <input type="search" value={query} onChange={e=>{setQuery(e.target.value);if(!e.target.value)setSearched('')}} placeholder={t('Search a manga or a manhwa…')} aria-label={t('Search a manga or a manhwa')}/>
   <button className="primary" type="submit" disabled={!query.trim()}>{t('Search')}</button>
  </form>
  <div className="discover-bar">
   {searched?<p className="manga-searched" role="status">{t('Results for “{q}”',{q:searched})} <button className="linkbtn" onClick={()=>{setQuery('');setSearched('')}}>{t('Back to the lists')}</button></p>
    :<div className="shelftabs" role="tablist" aria-label={t('Lists')}>{(['popular','latest'] as const).map(x=><button key={x} role="tab" aria-selected={tab===x} className={'shelftab'+(tab===x?' on':'')} onClick={()=>setTab(x)}>{x==='popular'?t('Popular'):t('Latest')}</button>)}</div>}
   <label>{t('Language')}<select value={code} onChange={e=>setCode(e.target.value)}>{MANGA_LANGS.map(c=><option key={c} value={c}>{langName(c).replace('\u200e','')}</option>)}</select></label>
   <ViewToggle/>
  </div>
  {err&&<div className="anime-toast error" role="alert"><NoticeText text={err}/>{!loading&&<button onClick={()=>load(rows.length?page+1:1)}>{t('Try again')}</button>}</div>}
  {rows.length>0&&<h2 className="sr-only">{searched?t('Results for “{q}”',{q:searched}):tab==='latest'?t('Latest'):t('Popular')}</h2>}
  {rows.length>0&&<div className={'resultgrid'+(posters?' posters':'')}>{rows.map(n=>{const item=owned(n),k=n.path,h={plugin,novel:n}
   return <article className="resultcard" key={k}><Cover src={n.cover} name={n.name}/><div className="resultmeta"><h3>{n.name}</h3><small>{plugin.name}</small><div className="resultactions">
    {item?<button className="inlib" onClick={()=>onOpen(item)}>{'✓ '+t('Open')}</button>:<>
     <button className="primary" disabled={!!busy} onClick={()=>act('r'+k,()=>onPreview(h),t('Could not open this title:'))}>{busy==='r'+k?t('Opening…'):t('Read')}</button>
     <button disabled={!!busy} onClick={()=>act('a'+k,()=>onAdd(h),t('Could not add novel:'))}>{busy==='a'+k?t('Adding…'):'＋ '+t('Add')}</button></>}
   </div></div></article>})}</div>}
  {loading&&<div className="searchstatus running" role="status"><div className="searchstatus-text"><span className="spinner"/>{t('Loading…')}</div></div>}
  {loading&&rows.length===0&&<SkeletonCards posters={posters}/>}
  {!loading&&!err&&rows.length===0&&(searched
   ?<EmptyState icon="search" title={t('Nothing found')} text={t('No manga or manhwa by that name in this language. Try another spelling, its English title, or another language.')}/>
   :<EmptyState icon="comics" title={t('Nothing here')} text={t('MangaDex has nothing to show in this language right now. Try another language.')}/>)}
  {!loading&&more&&rows.length>0&&<div className="discover-more"><button onClick={()=>load(page+1)}>{t('Load more')}</button></div>}
 </div>
}
