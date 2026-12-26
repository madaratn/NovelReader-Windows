import React,{useEffect,useLayoutEffect,useRef,useState}from'react'
import{t,plural}from'../i18n'
import{ReadingStats}from'../features/stats'
import{lsGet,lsSet,timeAgo}from'../lib/util'
import{HeroBand,EmptyState,Cover,Icon,MoreMenu,GenreFilter,useShowMore,useShowAround,ViewToggle}from'../ui/common'
import{SpotArt}from'../ui/showcase'
import{landCover}from'../lib/motion'
import{useCardView}from'../lib/card-view'
import{useAnnotations}from'./annotations'
import{novelTrouble,troubleDays}from'../lib/book-status'
import{keepPictures}from'../lib/comic'
import{isLocalBook,LocalBookBar,useEpubExport}from'./local-books'
import{useMedia,PHONE_QUERY}from'../ui/shell'
import{novelShareLink}from'../lib/app-links'
import{AddToListButton,openAddToList}from'./lists'
import{itemFromNovel}from'../lib/lists'
import{NovelSearch}from'./novel-search'
import{parseBookChapter}from'../lib/book-api'
import{isManga}from'../lib/manga'

// ---- Novel library ----------------------------------------------------------
export type ReadingState={index:number,path?:string,scroll?:number,at?:number}
export const readingOf=(id:string):ReadingState|null=>{try{const r=JSON.parse(localStorage.getItem('reading:'+id)||'null');return r&&Number.isInteger(r.index)?r:null}catch{return null}}
export type Shelf='reading'|'plan'|'completed'|'dropped'
export const SHELVES:{id:Shelf,label:string}[]=[{id:'reading',label:'Reading'},{id:'plan',label:'Plan to read'},{id:'completed',label:'Completed'},{id:'dropped',label:'Dropped'}]
// Explicit choice wins; otherwise inferred from reading progress.
export function shelfOf(n:any,r:ReadingState|null,total:number):Shelf{if(SHELVES.some(x=>x.id===n.shelf))return n.shelf;if(!r)return 'plan';return total>0&&r.index+1>=total?'completed':'reading'}
export type LibSort='recent'|'added'|'title'|'unread'
export type Removed={novel:any,position:number,reading:string|null}
export type UpdateState={running:boolean,done:number,total:number,found:number,failed:number,at:number}
export function NovelLibrary({library,updates,onCheckUpdates,onOpen,onDetails,onRemove,onRestore,onSearch,onShelf,onMove,onImport}:{library:any[],updates:UpdateState,onCheckUpdates:()=>void,onShelf:(n:any,shelf:Shelf)=>void,onMove?:(n:any)=>void,onOpen:(n:any)=>void,onDetails:(n:any)=>void,onRemove:(n:any)=>Removed,onRestore:(r:Removed)=>void,onSearch:()=>void,onImport?:()=>void}){
 const[shelf,setShelf]=useState<'all'|Shelf>(()=>{const v=lsGet('libraryShelf');return v&&SHELVES.some(x=>x.id===v)?v as Shelf:'all'}),[filter,setFilter]=useState(''),[sort,setSort]=useState<LibSort>(()=>(lsGet('librarySort') as LibSort)||'recent'),[undo,setUndo]=useState<Removed|null>(null)
 useEffect(()=>{if(!undo)return;const t=setTimeout(()=>setUndo(null),7000);return()=>clearTimeout(t)},[undo])
 const rows=library.map(n=>{const r=readingOf(n.id),total=Number(n.chapterCount)||n.chapters?.length||0,done=r?r.index+1:0;return{n,r,total,done,left:Math.max(0,total-done),shelf:shelfOf(n,r,total)}})
 const q=filter.trim().toLowerCase(),posters=useCardView()[0]==='posters'
 const[genre,setGenre]=useState(()=>lsGet('libraryGenre')||'')
 const pickGenre=(g:string)=>{setGenre(g);lsSet('libraryGenre',g)}
 const counts=Object.fromEntries(SHELVES.map(x=>[x.id,rows.filter(r=>r.shelf===x.id).length])) as Record<Shelf,number>
 const shown=rows.filter(x=>shelf==='all'||x.shelf===shelf).filter(x=>!genre||(x.n.genres||[]).includes(genre)).filter(x=>!q||(x.n.name+' '+(x.n.author||'')+' '+(x.n.source?.name||'')).toLowerCase().includes(q)).sort((a,b)=>sort==='title'?String(a.n.name).localeCompare(String(b.n.name)):sort==='added'?(b.n.addedAt||0)-(a.n.addedAt||0):sort==='unread'?b.left-a.left:((Number(b.n.newChapters)>0?1:0)-(Number(a.n.newChapters)>0?1:0))||((b.r?.at||0)-(a.r?.at||0))||((b.n.addedAt||0)-(a.n.addedAt||0)))
 const showMore=useShowMore(shown.length,{reset:[shelf,q,genre,sort],keep:'books'})
 const last=rows.filter(x=>x.r?.at).sort((a,b)=>(b.r!.at!)-(a.r!.at!))[0]
 const lastTitle=(x:typeof rows[number])=>{const c=x.n.chapters?.[x.r!.index];return c?.name||c?.title||t('Chapter {n}',{n:x.r!.index+1})}
 return <>
  <header><div><h1>{t('Your Library')}</h1><p>{plural(library.length,'{n} novel saved locally.','{n} novels saved locally.')}</p></div>{onImport&&<button className="lib-import" onClick={onImport} title={t('Open an EPUB or TXT file of your own')}><Icon name="book" inline/>{t('Open a file')}</button>}</header>
  {library.length===0?<EmptyState icon="book" title={t('Your library is empty')} text={t('Search a title, pick a result: it is saved here.')} action={t('Search a title')} onAction={onSearch}/>:<>
   {last&&!q&&<section className="lib-resume" onClick={()=>onOpen(last.n)}>
    <div className="lib-resume-meta"><small>{t('Continue where you left off')} · {timeAgo(last.r!.at)}</small><h2>{last.n.name}</h2><p>{lastTitle(last)}</p><div className="libbar"><span style={{width:(last.total?Math.min(100,last.done/last.total*100):0)+'%'}}/></div></div>
    <button className="primary" onClick={e=>{e.stopPropagation();onOpen(last.n)}}>{t('Continue · Ch. {n}',{n:last.r!.index+1})}</button>
    <SpotArt className="lib-resume-art" src={last.n.cover} name={last.n.name}/>
   </section>}
   {!q&&<ReadingStats/>}
   <div className="shelftabs" role="tablist" aria-label={t('Shelves')}>{([['all',t('All'),rows.length]] as [string,string,number][]).concat(SHELVES.map(x=>[x.id,t(x.label),counts[x.id]] as [string,string,number])).map(([id,label,n])=><button key={id} role="tab" aria-selected={shelf===id} className={'shelftab'+(shelf===id?' on':'')} onClick={()=>{setShelf(id as any);lsSet('libraryShelf',id)}}>{label} <small>{n}</small></button>)}</div>
   <GenreFilter lists={library.map(n=>n.genres||[])} value={genre} onChange={pickGenre}/>
   <div className="lib-toolbar"><div className="searchbar"><input placeholder={t('Filter by title or author…')} value={filter} onChange={e=>setFilter(e.target.value)} aria-label={t('Filter by title, author or source…')}/></div><ViewToggle/>
    <button className="lib-update" disabled={updates.running} onClick={onCheckUpdates} title={updates.at?t('Last check: {when}',{when:timeAgo(updates.at)}):undefined}>{updates.running?t('Checking {done}/{total}…',{done:updates.done,total:updates.total}):t('Check for new chapters')}</button>
    <label className="lib-sort"><Icon name="sort"/><span className="lib-sort-label">{t('Sort')}</span><select value={sort} onChange={e=>{const v=e.target.value as LibSort;setSort(v);lsSet('librarySort',v)}}><option value="recent">{t('Recently read')}</option><option value="added">{t('Recently added')}</option><option value="title">{t('Title A–Z')}</option><option value="unread">{t('Most unread')}</option></select></label></div>
   {!updates.running&&updates.at>0&&updates.total>0&&<p className="lib-update-status" role="status">{updates.failed>=updates.total&&!updates.found?t('Could not check: none of the sources answered. Check your internet connection and try again.'):<>{updates.found?plural(updates.found,'{n} novel has new chapters.','{n} novels have new chapters.'):t('Everything is up to date.')}{updates.failed?' '+plural(updates.failed,'{n} source did not answer.','{n} sources did not answer.'):''}</>}</p>}
   {shown.length===0?<EmptyState icon="grid" title={q?t('No novel matches “{q}”.',{q:filter}):t('No novel on this shelf yet.')} action={q?t('Clear the filter'):undefined} onAction={()=>setFilter('')}/>:<><section className={'libgrid'+(posters?' posters':'')}>{shown.slice(0,showMore.limit).map(({n,r,total,done,left,shelf:sh})=><article className="libcard" key={n.id} onClick={e=>{if(!(e.target as HTMLElement).closest('button,select,a,label,.more-menu'))onDetails(n)}}>
    <button className="libcard-cover" onClick={()=>onDetails(n)} aria-label={n.name+' · '+t('Show chapters')} title={t('Show chapters')}><Cover src={n.cover} name={n.name}/></button>
    <div className="libcard-meta">
     <h2 title={n.name}><button className="libtitle" onClick={()=>onDetails(n)}>{n.name}</button></h2>
     {Number(n.newChapters)>0&&<span className="newbadge">{t('+{n} new',{n:n.newChapters})}</span>}
     <p>{[n.author,n.source?.name].filter(Boolean).join(' · ')}</p>
     {(()=>{const tr=onMove?novelTrouble(n):null;return tr&&<p className="lib-trouble" role="note"><Icon name="alert" inline/>{plural(troubleDays(tr),'Source silent for {n} day','Source silent for {n} days')}<button className="linkbtn" onClick={e=>{e.stopPropagation();onMove!(n)}}>{t('Change source')}</button></p>})()}
     <div className="libbar" title={t('{done} of {total} chapters',{done,total})}><span style={{width:(total?Math.min(100,done/total*100):0)+'%'}}/></div>
     <small>{r?`${done} / ${total} · ${t('{n} left',{n:left})}${r.at?' · '+timeAgo(r.at):''}`:plural(total,'{n} chapter','{n} chapters')+' · '+t('not started')}</small>
     <div className="libraryactions"><button className="primary" onClick={()=>onOpen(n)} aria-label={posters&&r?t('Continue · Ch. {n}',{n:r.index+1}):undefined}>{posters?<><Icon name="playsolid" inline/>{r?t('Ch. {n}',{n:r.index+1}):t('Read')}</>:r?t('Continue · Ch. {n}',{n:r.index+1}):t('Start reading')}</button><MoreMenu><label className="more-field"><span>{t('Shelf')}</span><select className="shelfselect" value={sh} aria-label={t('Shelf')} onChange={e=>onShelf(n,e.target.value as Shelf)}>{SHELVES.map(x=><option key={x.id} value={x.id}>{t(x.label)}</option>)}</select></label><button onClick={()=>openAddToList(itemFromNovel(n))}><Icon name="listadd" inline/>{t('Add to a list')}</button><button className="removebtn" onClick={()=>setUndo(onRemove(n))}><Icon name="trash" inline/>{t('Remove from the library')}</button></MoreMenu></div>
    </div></article>)}</section>{showMore.more}</>}
  </>}
  {undo&&<div className="anime-toast ok lib-undo" role="status"><span>{t('Removed “{name}”.',{name:undo.novel.name})}</span><div><button className="undo-btn" onClick={()=>{onRestore(undo);setUndo(null)}}>{t('Undo')}</button><button aria-label={t('Dismiss')} onClick={()=>setUndo(null)}>×</button></div></div>}
 </>
}

// ---- Novel detail (chapter list) ---------------------------------------------
// onAdd: the title is not in the library (opened from a search): it can be read as
// it is, and added with one button.
// What the source says of the title: three lines, the rest on request.
function Summary({text}:{text:string}){
 const[open,setOpen]=useState(false),long=text.length>260||text.split('\n').length>3
 return <div className="novel-summary"><p className={open||!long?'open':''}>{text}</p>{long&&<button className="linkbtn" aria-expanded={open} onClick={()=>setOpen(o=>!o)}>{open?t('Less'):t('More')}</button>}</div>}
export function NovelDetail({novel,filter,setFilter,loading,onBack,onOpenChapter,onOpenAt,onContinue,onShowNotes,onAdd,onMove,onOpenFile,backLabel}:{novel:any,filter:string,setFilter:(v:string)=>void,loading:boolean,onBack:()=>void,onOpenChapter:(c:any,i:number)=>void,onOpenAt?:(c:any,i:number,at:{q:string,n:number})=>void,onContinue:()=>void,onShowNotes?:()=>void,onAdd?:()=>void,onMove?:()=>void,onOpenFile?:()=>void,backLabel?:string}){
 const[textSearch,setTextSearch]=useState(false),[textQuery,setTextQuery]=useState('')
 // (A manga: its chapters are pictures, without text to search or to put in an EPUB.)
 const pictures=isManga(novel.source)
 useEffect(()=>{setTextSearch(false);setTextQuery('')},[novel.id])
 const notesCount=useAnnotations().filter(a=>a.novelId===novel.id).length
 const chapters:any[]=novel.chapters||[],total=chapters.length||Number(novel.chapterCount)||0
 const r=readingOf(novel.id),current=r?r.index:-1,done=r?r.index+1:0
 const[newestFirst,setNewestFirst]=useState(()=>lsGet('chapterOrder')==='desc'),[hideRead,setHideRead]=useState(()=>lsGet('chapterHideRead')==='1'),[clicked,setClicked]=useState(-1)
 const listRef=useRef<HTMLDivElement>(null)
 // Offline downloads
 const[offline,setOffline]=useState<Set<string>>(new Set()),[dl,setDl]=useState<{done:number,total:number,failed:number}|null>(null),[dlCount,setDlCount]=useState(()=>lsGet('offlineBatch')||'10')
 const dlToken=useRef(0)
 const local=isLocalBook(novel),[offlineLoaded,setOfflineLoaded]=useState(false)
 useEffect(()=>{setOfflineLoaded(false);window.novelReader.offlineList?.(novel.id).then(l=>{setOffline(new Set(l));setOfflineLoaded(true)}).catch(()=>setOfflineLoaded(true));return()=>{dlToken.current++}},[novel.id,novel.chapterCount,novel.local?.openedAt])
 const download=async()=>{
  const start=Math.max(0,current),targets=chapters.slice(start).filter(c=>!offline.has(c.path||c.url)).slice(0,dlCount==='all'?undefined:Number(dlCount))
  if(!targets.length)return
  const token=++dlToken.current,queue=[...targets];let done=0,failed=0;setDl({done,total:targets.length,failed})
  const worker=async()=>{while(queue.length&&token===dlToken.current){const c=queue.shift()!,cp=c.path||c.url
   try{const d:any=await parseBookChapter(novel.source,cp,novel);const html=typeof d==='string'?d:(d?.text||d?.content||d?.html||d?.body||'');await window.novelReader.offlineSave(novel.id,cp,await keepPictures(String(html),novel.source,()=>token===dlToken.current),novel.name);if(token!==dlToken.current)return;setOffline(prev=>{const n=new Set(prev);n.add(cp);return n})}catch{failed++}
   if(token!==dlToken.current)return;done++;setDl({done,total:targets.length,failed})}}
  await Promise.all([worker(),worker()])
  if(token===dlToken.current)setDl(st=>st&&{...st,done:st.total})
 }
 const removeDownloads=async()=>{dlToken.current++;setDl(null);await window.novelReader.offlineRemove?.(novel.id).catch(()=>{});setOffline(new Set())}
 const q=filter.trim().toLowerCase()
 const rows=chapters.map((c,i)=>({c,i,label:String(c.name||c.title||t('Chapter {n}',{n:i+1}))}))
  .filter(x=>!q||x.label.toLowerCase().includes(q)||String(x.i+1)===q||String(x.i+1).startsWith(q)&&/^\d+$/.test(q))
  .filter(x=>!hideRead||x.i>=current)
 if(newestFirst)rows.reverse()
 // Long novels: the rows around the current chapter at once (not the thousands before
 // it), the rest while scrolling.
 const curPos=rows.findIndex(r=>r.i===current)
 const win=useShowAround(rows.length,{around:Math.max(0,curPos),reset:[novel.id,q,hideRead,newestFirst],label:t('Earlier chapters')})
 // The current chapter in the middle of the list. The list has its own scroll bar on a
 // PC; on a phone the page scrolls, and it only moves when asked ("Show current chapter"):
 // opening a novel leaves its cover and "Continue" on screen.
 const jumpToCurrent=(smooth=true,page=false)=>{const el=listRef.current?.querySelector<HTMLElement>('.chapterrow.current'),box=listRef.current;if(!el||!box)return
  // (In the middle of what shows of the list: on a short window its lower part is under the edge.)
  if(getComputedStyle(box).overflowY!=='visible'){const seen=Math.max(el.clientHeight*2,Math.min(box.clientHeight,window.innerHeight-Math.max(0,box.getBoundingClientRect().top)));box.scrollTo({top:el.offsetTop-box.offsetTop-seen/2+el.clientHeight/2,behavior:smooth?'smooth':'auto'})}
  else if(page)el.scrollIntoView({block:'center',behavior:smooth?'smooth':'auto'})}
 useLayoutEffect(()=>{jumpToCurrent(false)},[novel.id,q,hideRead,newestFirst])
 useEffect(()=>{requestAnimationFrame(()=>jumpToCurrent(false))},[novel.id])
 useEffect(()=>{if(!loading)setClicked(-1)},[loading])
 const open=(c:any,i:number)=>{setClicked(i);onOpenChapter(c,i)}
 // On a phone the first action stays in sight and the others go under "⋯": the chapters start higher.
 const phone=useMedia(PHONE_QUERY)
 const epub=useEpubExport({novel,offline,onSaved:paths=>setOffline(prev=>{const n=new Set(prev);for(const x of paths)n.add(x);return n})})
 // Sharing with a friend: a link to a small web page that opens the novel in NovelReader (lib/app-links.ts).
 // The phone's share sheet when there is one; otherwise the text is copied.
 const canShare=!local&&!!novel.source?.id&&!!novel.path,[shared,setShared]=useState(false)
 useEffect(()=>{setShared(false)},[novel.id])
 const share=async()=>{const link=novelShareLink({source:String(novel.source.id),sourceName:String(novel.source.name||''),path:String(novel.path),name:String(novel.name||''),author:novel.author||'',cover:novel.cover||''}),text=t('Read “{name}” with me on NovelReader: {link}',{name:String(novel.name||''),link})
  const nr:any=window.novelReader;(window as any).__lastShare=text
  if(typeof nr?.shareText==='function'){try{await nr.shareText({text,title:String(novel.name||''),chooserTitle:t('Share')});return}catch{}}
  try{await navigator.clipboard.writeText(text)}catch{}
  setShared(true);setTimeout(()=>setShared(false),3500)}
 const showCurrent=()=>{if(hideRead){setHideRead(false);lsSet('chapterHideRead','0')}if(filter)setFilter('');requestAnimationFrame(()=>requestAnimationFrame(()=>jumpToCurrent(true,true)))}
 return <>
  <header><div><button className="backbtn" onClick={onBack}>← {backLabel||t('Library')}</button></div></header>
  <section className="novelhead">
   <HeroBand src={novel.cover} name={novel.name}/>
   <div className="novelhead-cover" ref={landCover}><Cover src={novel.cover} name={novel.name}/></div>
   <div className="novelhead-meta">
    <h1>{novel.name}</h1>
    {onAdd&&<div className="preview-bar" role="status"><span>{t('Not in your library: you can read it as it is.')}</span><button className="primary" onClick={onAdd}>{'＋ '+t('Add to library')}</button></div>}
    <p>{[novel.author||t('Unknown author'),novel.source?.name].filter(Boolean).join(' · ')}</p>
    {Array.isArray(novel.genres)&&novel.genres.length>0&&<ul className="novel-genres" aria-label={t('Genres')}>{novel.genres.slice(0,8).map((g:string)=><li key={g}>{g}</li>)}</ul>}
    {novel.summary&&<Summary text={String(novel.summary)}/>}
    {(()=>{const tr=onMove?novelTrouble(novel):null;return tr&&<div className="trouble-bar" role="status"><span>{plural(troubleDays(tr),'{source} has not answered for {n} day: its chapters may not open any more.','{source} has not answered for {n} days: its chapters may not open any more.').replace('{source}',String(novel.source?.name||'?'))}</span><button className="primary" onClick={onMove}>{t('Find it on another source')}</button></div>})()}
    <div className="libbar"><span style={{width:(total?Math.min(100,done/total*100):0)+'%'}}/></div>
    <small>{r?`${t('{done} / {total} read',{done,total})} · ${t('{n} left',{n:Math.max(0,total-done)})}${r.at?' · '+t('last read {when}',{when:timeAgo(r.at)}):''}`:plural(total,'{n} chapter','{n} chapters')+' · '+t('not started')}</small>
    {local?<LocalBookBar novel={novel} hasText={offlineLoaded?offline.size>0:null} onOpenFile={()=>onOpenFile?.()} onGotText={()=>window.novelReader.offlineList?.(novel.id).then(l=>setOffline(new Set(l))).catch(()=>{})}/>:<div className="offlinebar">{dl&&dl.done<dl.total?<><span className="spinner" aria-hidden="true"/><span>{t('Downloading chapters {done} / {total}…',{done:dl.done,total:dl.total})}</span><button onClick={()=>{dlToken.current++;setDl(null)}}>{t('Stop')}</button></>:<>
      <span className={'offline-label'+(offline.size?'':' none')}>{offline.size?'⤓ '+plural(offline.size,'{n} chapter available offline','{n} chapters available offline'):t('No chapter offline yet')}{dl&&dl.failed>0?' · '+plural(dl.failed,'{n} failed','{n} failed'):''}</span>
      <select value={dlCount} aria-label={t('How many chapters to download')} onChange={e=>{setDlCount(e.target.value);lsSet('offlineBatch',e.target.value)}}><option value="10">{t('Next {n} chapters',{n:10})}</option><option value="50">{t('Next {n} chapters',{n:50})}</option><option value="all">{t('All remaining chapters')}</option></select>
      <button onClick={download} disabled={!chapters.length}>{t('Download')}</button>
      {offline.size>0&&!phone&&<button className="ghostbtn" onClick={removeDownloads}>{t('Delete downloads')}</button>}</>}</div>}
     <div className="libraryactions">{r?<button className="primary" disabled={loading} onClick={()=>{setClicked(-2);onContinue()}}>{loading&&clicked===-2?t('Loading…'):t('Continue · Ch. {n}',{n:current+1})}</button>:<button className="primary" disabled={loading||!chapters.length} onClick={()=>open(chapters[0],0)}>{t('Start reading')}</button>}{phone?<MoreMenu className="novel-more">
       {r&&<button onClick={showCurrent}><Icon name="list" inline/>{t('Show current chapter')}</button>}
       {notesCount>0&&onShowNotes&&<button onClick={onShowNotes}><Icon name="bookmark" inline/>{plural(notesCount,'{n} saved passage','{n} saved passages')}</button>}
       {onMove&&!local&&!pictures&&<button className="move-btn" onClick={onMove}><Icon name="swap" inline/>{t('Change source')}</button>}
       {canShare&&<button onClick={share}><Icon name="share" inline/>{t('Share')}</button>}
       <button onClick={()=>openAddToList(itemFromNovel(novel))}><Icon name="listadd" inline/>{t('Add to a list')}</button>
       {!pictures&&<button disabled={epub.disabled} onClick={epub.start}><Icon name="download" inline/>{t('Export as EPUB')}</button>}
       {!local&&offline.size>0&&<button className="removebtn" onClick={removeDownloads}><Icon name="trash" inline/>{t('Delete downloads')}</button>}
      </MoreMenu>:<>
       {r&&<button onClick={showCurrent}>{t('Show current chapter')}</button>}{notesCount>0&&onShowNotes&&<button onClick={onShowNotes}><Icon name="bookmark" inline/>{plural(notesCount,'{n} saved passage','{n} saved passages')}</button>}{onMove&&!local&&!pictures&&<button className="move-btn" onClick={onMove}><Icon name="swap" inline/>{t('Change source')}</button>}{canShare&&<button className="share-btn" onClick={share}><Icon name="share" inline/>{shared?t('Link copied'):t('Share')}</button>}<AddToListButton item={itemFromNovel(novel)}/>{!pictures&&<button className="epub-export-btn" disabled={epub.disabled} onClick={epub.start}><Icon name="download" inline/>{t('Export as EPUB')}</button>}</>}{epub.panel}{shared&&phone&&<p className="share-copied" role="status">{t('Link copied: send it to a friend.')}</p>}</div>
   </div>
  </section>
  <section className="chapterarea">
   {textSearch?<NovelSearch novel={novel} offline={offline} local={local} initialQuery={textQuery} onClose={()=>{setTextSearch(false);setTextQuery('')}} onOpen={(c,i,at)=>{setClicked(i);(onOpenAt||((c2:any,i2:number)=>onOpenChapter(c2,i2)))(c,i,at)}}/>:<>
   <div className="chaptertools"><div className="searchbar"><input placeholder={t('Filter by title or chapter number…')} value={filter} onChange={e=>setFilter(e.target.value)} aria-label={t('Filter by title or chapter number…')}/></div>
    {!pictures&&<button className="textsearch-btn" onClick={()=>{setTextQuery('');setTextSearch(true)}} disabled={!offline.size} title={offline.size?t('Search a name, a place or a sentence in the chapters on this device'):t('Only downloaded chapters can be searched: download some first.')}><Icon name="search" inline/>{t('Search the text')}</button>}
    <div className="rs-seg chapter-order" role="radiogroup" aria-label={t('Order')}><button role="radio" aria-checked={!newestFirst} className={!newestFirst?'on':''} onClick={()=>{setNewestFirst(false);lsSet('chapterOrder','asc')}} aria-label={phone?t('Oldest first'):undefined} title={phone?t('Oldest first'):undefined}>{phone?'1 → '+Math.max(1,total):t('Oldest first')}</button><button role="radio" aria-checked={newestFirst} className={newestFirst?'on':''} onClick={()=>{setNewestFirst(true);lsSet('chapterOrder','desc')}} aria-label={phone?t('Newest first'):undefined} title={phone?t('Newest first'):undefined}>{phone?Math.max(1,total)+' → 1':t('Newest first')}</button></div>
    <label className="hideread"><input type="checkbox" checked={hideRead} onChange={e=>{setHideRead(e.target.checked);lsSet('chapterHideRead',e.target.checked?'1':'0')}}/> {t('Hide read')}</label></div>
   <small className="chaptercount">{rows.length===total?plural(total,'{n} chapter','{n} chapters'):t('{done} of {total} chapters',{done:rows.length,total})}</small>
   {rows.length===0?<><p className="chapterempty">{t('No chapter matches.')}</p>{filter.trim().length>=2&&offline.size>0&&<button className="linkbtn chapterempty-text" onClick={()=>{setTextQuery(filter.trim());setTextSearch(true)}}><Icon name="search" inline/>{t('Search “{q}” in the text of the chapters',{q:filter.trim()})}</button>}</>:<div className="chapterlist" ref={listRef}>{win.before}{rows.slice(win.from,win.to).map(({c,i,label})=>{const state=i<current?'read':i===current?'current':'';return <button className={'chapterrow '+state} disabled={loading} onClick={()=>open(c,i)} key={(c.path||c.url||'chapter')+i} aria-current={state==='current'?'true':undefined}>
    <span className="chaptername">{state==='read'&&<span className="chaptercheck" aria-label={t('Already read')}>✓</span>}{label}</span>{!local&&offline.has(c.path||c.url)&&<span className="offline-mark" title={t('Available offline')} aria-label={t('Available offline')}>⤓</span>}
    <small>{loading&&clicked===i?t('Loading…'):state==='current'?t('Reading · Ch. {n}',{n:i+1}):t('Ch. {n}',{n:i+1})}</small></button>})}{win.after}</div>}
  </>}
  </section>
 </>
}
