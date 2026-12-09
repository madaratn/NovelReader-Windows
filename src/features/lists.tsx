// Your own lists ("Marvel", "To watch with my cousin"): films, series, anime and novels together,
// on every device (synced) and for your friends (a link). The rules and the link are in
// src/lib/lists.ts; this file has the pages (My lists, one list), the "Add to a list" sheet and
// what happens when a friend's list arrives (novelreader://list?d=…, or its link pasted).
import React,{useEffect,useMemo,useRef,useState,useSyncExternalStore}from'react'
import{t,plural}from'../i18n'
import{Icon,Cover,EmptyState,MoreMenu,ViewToggle}from'../ui/common'
import{useCardView}from'../lib/card-view'
import{lsGet,lsSet,timeAgo}from'../lib/util'
import{mediaNorm,mediaCover}from'../lib/media'
import{onAppLink}from'../lib/app-links'
import{kidsBlock}from'./parental'
import{readLists,LISTS_EVENT,createList,renameList,deleteList,restoreList,addToList,removeFromList,putTitleBack,itemKey,inList,listById,listShareLink,importList,decodeList,canInflate,listLinkData,touchedAt,LIST_KINDS,type ListItem,type UserList,type SharedList,type ListKind}from'../lib/lists'

// ---- The lists, live ----------------------------------------------------------------------------
const subscribe=(f:()=>void)=>{window.addEventListener(LISTS_EVENT,f);window.addEventListener('storage',f);return()=>{window.removeEventListener(LISTS_EVENT,f);window.removeEventListener('storage',f)}}
export const useLists=()=>useSyncExternalStore(subscribe,readLists)

// Where "Open the list" goes (set by ListsLayer: the app's own navigation).
let goList:(id:string)=>void=()=>{}
let openId=''
const openSubs=new Set<()=>void>()
/** The list shown by the page "list". */
export const shownList=()=>openId
export function showList(id:string){if(openId===id)return;openId=id;openSubs.forEach(f=>f())}
const useShownList=()=>useSyncExternalStore(f=>{openSubs.add(f);return()=>{openSubs.delete(f)}},shownList)

// ---- Words ----------------------------------------------------------------------------------------
export const kindWord=(k:ListKind)=>k==='movie'?t('Movie'):k==='series'?t('TV series'):k==='anime'?t('Anime'):t('Novel')
const kindCount=(k:ListKind,n:number)=>k==='movie'?plural(n,'{n} movie','{n} movies'):k==='series'?plural(n,'{n} TV series','{n} series'):k==='anime'?plural(n,'{n} anime','{n} anime'):plural(n,'{n} novel','{n} novels')
const kindTab=(k:ListKind)=>k==='movie'?t('Movies'):k==='series'?t('Series'):k==='anime'?t('Anime'):t('Novels')
/** "12 titles · 5 movies, 4 series, 3 anime" (or "5 movies" when they are all of a kind). */
export function kindsLine(items:ListItem[]){
 if(!items.length)return t('Empty')
 const parts=LIST_KINDS.map(k=>[k,items.filter(i=>i.kind===k).length] as const).filter(([,n])=>n>0)
 if(parts.length===1)return kindCount(parts[0][0],parts[0][1])
 return plural(items.length,'{n} title','{n} titles')+' · '+parts.map(([k,n])=>kindCount(k,n)).join(', ')}
const visible=(items:ListItem[])=>items.filter(x=>!kidsBlock(x))

// ---- Sheets (the same as the music's: a card in the middle, from the bottom on a phone) ------------
type Sheet={title:string,body:()=>React.ReactNode}|null
let sheet:Sheet=null,sheetV=0
const sheetSubs=new Set<()=>void>()
const setSheet=(s:Sheet)=>{sheet=s;sheetV++;sheetSubs.forEach(f=>f())}
const closeSheet=()=>setSheet(null)
const useSheet=()=>{useSyncExternalStore(f=>{sheetSubs.add(f);return()=>{sheetSubs.delete(f)}},()=>sheetV);return sheet}
function Act({icon,label,small,onClick,danger,keep,pressed}:{icon:string,label:string,small?:string,onClick:()=>void,danger?:boolean,keep?:boolean,pressed?:boolean}){
 return <button className={'mu-act'+(danger?' danger':'')} aria-pressed={pressed} onClick={()=>{if(!keep)closeSheet();onClick()}}><Icon name={icon}/><span dir="auto">{label}{small&&<small>{small}</small>}</span></button>
}
function askName(title:string,value:string,label:string,done:(v:string)=>void,help=''){
 setSheet({title,body:()=><NameForm value={value} label={label} done={done} help={help}/>})
}
function NameForm({value,label,done,help}:{value:string,label:string,done:(v:string)=>void,help:string}){
 const[v,setV]=useState(value),ref=useRef<HTMLInputElement>(null)
 useEffect(()=>{ref.current?.focus();ref.current?.select()},[])
 const ok=()=>{const x=v.trim().replace(/\s+/g,' ');if(!x){ref.current?.focus();return}closeSheet();done(x)}
 return <form className="mu-form" onSubmit={e=>{e.preventDefault();ok()}}>{help&&<p className="mu-sheet-text">{help}</p>}<input ref={ref} value={v} maxLength={80} dir="auto" onChange={e=>setV(e.target.value)} placeholder={t('List name, e.g. Marvel')} aria-label={t('List name')} autoComplete="off"/>
  <div className="libraryactions"><button type="submit" className="primary">{label}</button><button type="button" onClick={closeSheet}>{t('Cancel')}</button></div></form>
}
function confirmSheet(title:string,text:string,label:string,done:()=>void){
 setSheet({title,body:()=><><p className="mu-sheet-text">{text}</p><div className="libraryactions"><button className="primary mu-danger" onClick={()=>{closeSheet();done()}}>{label}</button><button onClick={closeSheet}>{t('Cancel')}</button></div></>})
}
function SheetHost(){
 const s=useSheet(),box=useRef<HTMLDivElement>(null)
 // A new sheet takes the focus, unless one of its fields already has it (a list's name).
 useEffect(()=>{const b=box.current;if(b&&!b.contains(document.activeElement))b.focus()},[s])
 if(!s)return null
 return <div className="mu-sheet-backdrop ul-sheet-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)closeSheet()}} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();closeSheet()}}}>
  <div className="mu-sheet ul-sheet" role="dialog" aria-modal="true" aria-labelledby="ul-sheet-title" tabIndex={-1} ref={box}><div className="mu-sheet-head"><h2 id="ul-sheet-title" dir="auto">{s.title}</h2><button className="iconbtn" onClick={closeSheet} aria-label={t('Close')} title={t('Close')}><Icon name="x"/></button></div><div className="mu-sheet-body">{s.body()}</div></div></div>
}

// ---- A short message, with one action (Open the list, Undo) ---------------------------------------
type Toast={id:number,text:string,action?:{label:string,run:()=>void}}|null
let toast:Toast=null,toastV=0,toastTimer:any=0
const toastSubs=new Set<()=>void>()
const tellToast=()=>{toastV++;toastSubs.forEach(f=>f())}
export function listToast(text:string,action?:{label:string,run:()=>void}){
 toast={id:toastV+1,text,action};tellToast()
 clearTimeout(toastTimer);toastTimer=setTimeout(()=>{toast=null;tellToast()},action?7000:4000)}
function ToastHost(){
 useSyncExternalStore(f=>{toastSubs.add(f);return()=>{toastSubs.delete(f)}},()=>toastV)
 return <div className="mu-toast-wrap ul-toast-wrap" role="status" aria-live="polite">{toast&&<div className="mu-toast ul-toast" key={toast.id}><span dir="auto">{toast.text}</span>{toast.action&&<button className="undo-btn" onClick={()=>{const a=toast!.action!;toast=null;tellToast();a.run()}}>{toast.action.label}</button>}</div>}</div>
}
const openAction=(id:string)=>({label:t('Open the list'),run:()=>goList(id)})

// ---- "Add to a list" ------------------------------------------------------------------------------
function newListWith(item:ListItem|null,help=''){
 askName(t('New list'),'',t('Create'),name=>{const l=createList(name,item)
  // (Made from the page of My lists: it opens, so no button to open it.)
  if(item)listToast(t('List “{list}” created with “{name}”.',{list:l.name,name:item.name}),openAction(l.id))
  else{listToast(t('List “{list}” created.',{list:l.name}));goList(l.id)}},help)
}
/** The sheet to put a title in your lists (or take it out of them). */
export function openAddToList(item:ListItem|null){
 if(!item)return
 if(!readLists().length){newListWith(item,t('Give your first list a name. Then add other films, series, anime or novels from their page.'));return}
 setSheet({title:t('Add to a list'),body:()=><AddBody item={item}/>})
}
function AddBody({item}:{item:ListItem}){
 const lists=useLists(),k=itemKey(item)
 return <>
  <p className="mu-sheet-text ul-sheet-name" dir="auto">{item.name}</p>
  <div role="group" aria-label={t('Your lists')}>{lists.map(l=>{const on=inList(l,k);return <Act key={l.id} keep icon={on?'check':'list'} pressed={on} label={l.name} small={on?t('In this list'):plural(l.items.length,'{n} title','{n} titles')} onClick={()=>{if(on)removeFromList(l.id,k);else addToList(l.id,item)}}/>})}</div>
  <Act icon="plus" keep label={t('New list')} onClick={()=>newListWith(item)}/>
  <div className="libraryactions mu-sheet-foot"><button className="primary" onClick={closeSheet}>{t('Done')}</button></div>
 </>
}
/** On a title's page: "Add to a list", or the lists it is in. */
export function AddToListButton({item,className=''}:{item:ListItem|null,className?:string}){
 const lists=useLists()
 if(!item)return null
 const mine=lists.filter(l=>inList(l,itemKey(item)))
 return <button type="button" className={'ul-add'+(mine.length?' on':'')+(className?' '+className:'')} aria-haspopup="dialog" onClick={()=>openAddToList(item)} title={mine.length?mine.map(l=>l.name).join(', '):undefined}>{mine.length?<><Icon name="check" inline/><span className="ul-add-text">{mine.length===1?t('In “{list}”',{list:mine[0].name}):plural(mine.length,'In {n} list','In {n} lists')}</span></>:<><Icon name="listadd" inline/><span className="ul-add-text">{t('Add to a list')}</span></>}</button>
}

// ---- A friend's list -------------------------------------------------------------------------------
/** A list link was opened (or pasted): what it holds, and the choice to keep it. */
export async function receiveList(data:string){
 const s=data?await decodeList(data):null
 // (A very old Android System WebView cannot unpack the link: it is not the link's fault.)
 if(!s){const why=/^z\./.test(data)&&!canInflate()?t('This device cannot open this link: update “Android System WebView” from the Play Store, then open it again.'):t('This link is damaged or incomplete. Ask your friend to share the list again.')
  setSheet({title:t('A list for you'),body:()=><><p className="mu-sheet-text">{why}</p><div className="libraryactions"><button className="primary" onClick={closeSheet}>{t('Close')}</button></div></>});return}
 setSheet({title:t('A list for you'),body:()=><ImportBody s={s}/>})
}
function ImportBody({s}:{s:SharedList}){
 const mine=listById(s.id),shown=visible(s.items)
 const keep=()=>{const r=importList(s);closeSheet()
  listToast(r.isNew?t('“{list}” is in your lists.',{list:r.list.name}):r.added?plural(r.added,'{n} title added to “{list}”.','{n} titles added to “{list}”.').replace('{list}',r.list.name):t('“{list}” already had all these titles.',{list:r.list.name}))
  goList(r.list.id)}
 return <>
  <div className="ul-import-head"><Collage items={shown}/><div><b dir="auto">{s.name}</b><small>{kindsLine(shown)}</small></div></div>
  {shown.length>0&&<ul className="ul-import-list">{shown.slice(0,8).map(x=><li key={itemKey(x)}><span dir="auto">{x.name}</span><small>{[kindWord(x.kind),x.year].filter(Boolean).join(' · ')}</small></li>)}{shown.length>8&&<li className="ul-import-more">{plural(shown.length-8,'and {n} more','and {n} more')}</li>}</ul>}
  <p className="mu-sheet-text">{mine?t('You already have this list: the titles you do not have yet are added to it.'):t('It joins your lists. Open a title to watch or read it on your own sources.')}</p>
  <div className="libraryactions"><button className="primary" onClick={keep}>{mine?t('Update my list'):t('Add to my lists')}</button><button onClick={closeSheet}>{t('Cancel')}</button></div>
 </>
}
function PasteForm(){
 const[v,setV]=useState(''),[err,setErr]=useState(''),ref=useRef<HTMLInputElement>(null)
 useEffect(()=>{ref.current?.focus()},[])
 const ok=()=>{const d=listLinkData(v);if(!d){setErr(t('This is not the link of a NovelReader list.'));ref.current?.focus();return}closeSheet();receiveList(d)}
 return <form className="mu-form" onSubmit={e=>{e.preventDefault();ok()}}><p className="mu-sheet-text">{t('Paste here the link a friend sent you.')}</p><input ref={ref} value={v} onChange={e=>{setV(e.target.value);setErr('')}} placeholder="https://madaratn.github.io/NovelReader-Windows/list/#…" aria-label={t('Link of the list')} aria-invalid={!!err} aria-describedby={err?'ul-paste-err':undefined} autoComplete="off" spellCheck={false}/>
  {err&&<p className="ul-error" id="ul-paste-err" role="alert">{err}</p>}
  <div className="libraryactions"><button type="submit" className="primary" disabled={!v.trim()}>{t('Open')}</button><button type="button" onClick={closeSheet}>{t('Cancel')}</button></div></form>
}
async function shareList(l:UserList){
 const link=await listShareLink(l).catch(()=>'')
 if(!link){listToast(t('This list is too long to fit in a link. Share a shorter one.'));return}
 const text=t('My list “{list}” on NovelReader: {link}',{list:l.name,link}),nr:any=(window as any).novelReader;(window as any).__lastShare=text
 if(typeof nr?.shareText==='function'){try{await nr.shareText({text,title:l.name,chooserTitle:t('Share')});return}catch{}}
 try{await navigator.clipboard.writeText(text)}catch{}
 listToast(t('Link copied: send it to your friends. With NovelReader, they open the list in one tap.'))
}

/** The sheets and messages of the lists, and the list links: once, in the app. */
export function ListsLayer({go}:{go:(id:string)=>void}){
 goList=id=>{showList(id);go(id)}
 useEffect(()=>onAppLink(url=>{if(!/^novelreader:\/\/list\b/i.test(String(url||'')))return false;receiveList(listLinkData(url));return true}),[])
 return <><SheetHost/><ToastHost/></>
}

// ---- Covers of a list ----------------------------------------------------------------------------
function Collage({items,big}:{items:ListItem[],big?:boolean}){
 const four=items.slice(0,4)
 return <span className={'ul-collage'+(big?' big':'')} data-n={four.length} aria-hidden="true">{four.length?four.map(x=><Cover key={itemKey(x)} src={x.cover} name={x.name}/>):<Icon name="list"/>}</span>
}

// ---- Page: My lists --------------------------------------------------------------------------------
export function ListsPage({onOpen}:{onOpen:(id:string)=>void}){
 const lists=useLists()
 const ideas=[t('To watch'),t('Favourites'),'Marvel']
 return <div className="lists-page">
  <header><div><h1>{t('My lists')}</h1><p>{t('Films, series, anime and novels together, as you like. Share a list with your friends by a link.')}</p></div>
   <div className="libraryactions"><button className="primary" onClick={()=>newListWith(null)}><Icon name="plus" inline/>{t('New list')}</button><button onClick={()=>setSheet({title:t('Open a friend’s list'),body:()=><PasteForm/>})}><Icon name="link" inline/>{t('Open a link')}</button></div></header>
  {lists.length?<div className="ul-grid">{lists.map(l=>{const items=visible(l.items);return <button key={l.id} className="ul-card" onClick={()=>onOpen(l.id)}><Collage items={items}/><span className="ul-meta"><b dir="auto">{l.name}</b><small>{kindsLine(items)}</small><small className="ul-when">{t('Changed {when}',{when:timeAgo(touchedAt(l))})}</small></span></button>})}</div>
  :<><EmptyState icon="list" title={t('No list yet')} text={t('Make a list like “Marvel” or “To watch with my cousin”: films, series, anime and novels together, to share with your friends.')} action={t('New list')} onAction={()=>newListWith(null)}/>
   <div className="ul-ideas"><small>{t('Ideas:')}</small>{ideas.map(x=><button key={x} className="chip" onClick={()=>{const l=createList(x);onOpen(l.id)}}>{x}</button>)}</div></>}
 </div>
}

// ---- Page: one list ----------------------------------------------------------------------------------
type Libs={books:any[],anime:any[],series:any[],movies:any[]}
const libOf=(libs:Libs,k:ListKind)=>k==='book'?libs.books:k==='anime'?libs.anime:k==='series'?libs.series:libs.movies
/** The title of the library this item is (the same id, or the same name), or null. */
export function ownedTitle(libs:Libs,x:ListItem){const lib=libOf(libs,x.kind)||[],n=mediaNorm(x.name);return lib.find((a:any)=>String(a?.id)===x.id)||lib.find((a:any)=>n&&mediaNorm(a?.name||a?.title)===n)||null}

export function ListPage({libs,onOpenItem,onBack}:{libs:Libs,onOpenItem:(x:ListItem)=>void,onBack:()=>void}){
 const lists=useLists(),id=useShownList(),list=lists.find(l=>l.id===id)||null
 const posters=useCardView()[0]==='posters'
 const[kind,setKind]=useState<'all'|ListKind>('all'),[filter,setFilter]=useState(''),[sort,setSort]=useState<'order'|'title'|'year'>(()=>(['order','title','year'].includes(lsGet('listSort')||'')?lsGet('listSort'):'order') as any)
 useEffect(()=>{setKind('all');setFilter('')},[list?.id])
 const items=useMemo(()=>visible(list?.items||[]),[list])
 if(!list)return <div className="list-page"><button className="backbtn" onClick={onBack}>← {t('My lists')}</button><EmptyState icon="list" title={t('This list is gone')} text={t('It was deleted, here or on another of your devices.')} action={t('My lists')} onAction={onBack}/></div>
 const counts=LIST_KINDS.map(k=>[k,items.filter(i=>i.kind===k).length] as const).filter(([,n])=>n>0)
 const cur=kind!=='all'&&!counts.some(([k])=>k===kind)?'all':kind,q=mediaNorm(filter)
 const shown=items.filter(x=>cur==='all'||x.kind===cur).filter(x=>!q||mediaNorm(x.name+' '+(x.author||'')+' '+(x.year||'')).includes(q)).sort((a,b)=>sort==='title'?a.name.localeCompare(b.name):sort==='year'?(a.year||9999)-(b.year||9999)||a.pos-b.pos:a.pos-b.pos)
 const remove=(x:ListItem)=>{const it=removeFromList(list.id,itemKey(x));if(it)listToast(t('“{name}” taken out of the list.',{name:x.name}),{label:t('Undo'),run:()=>putTitleBack(list.id,it)})}
 const rename=()=>askName(t('Rename the list'),list.name,t('Rename'),name=>renameList(list.id,name))
 const del=()=>confirmSheet(t('Delete this list?'),t('“{list}” is deleted, here and on your other devices. The titles stay in your libraries and on your sources.',{list:list.name}),t('Delete'),()=>{const gone=deleteList(list.id);onBack();if(gone)listToast(t('List “{list}” deleted.',{list:gone.name}),{label:t('Undo'),run:()=>{restoreList(gone);goList(gone.id)}})})
 return <div className="list-page">
  <button className="backbtn" onClick={onBack}>← {t('My lists')}</button>
  <div className="ul-head"><Collage items={items} big/><div className="ul-head-meta"><span className="media-kicker">{t('LIST')}</span><h1 dir="auto">{list.name}</h1><p>{kindsLine(items)}</p>
   <div className="libraryactions"><button className="primary" onClick={()=>shareList(list)} disabled={!list.items.length}><Icon name="share" inline/>{t('Share')}</button><button onClick={rename}><Icon name="pen" inline/>{t('Rename')}</button><button className="removebtn" onClick={del}><Icon name="trash" inline/>{t('Delete')}</button></div></div></div>
  {items.length===0?<EmptyState icon="list" title={t('This list is empty')} text={t('On the page of a film, a series, an anime or a novel, “Add to a list” puts it here. In Discover › Genres too.')}/>:<>
   {counts.length>1&&<div className="shelftabs" role="tablist" aria-label={t('Kinds')}>{[['all',items.length] as const,...counts].map(([k,n])=><button key={k} role="tab" aria-selected={cur===k} className={'shelftab'+(cur===k?' on':'')} onClick={()=>setKind(k as any)}>{k==='all'?t('All'):kindTab(k as ListKind)} <small>{n}</small></button>)}</div>}
   <div className="lib-toolbar">{items.length>6&&<div className="searchbar"><input placeholder={t('Filter the list…')} value={filter} onChange={e=>setFilter(e.target.value)} aria-label={t('Filter the list…')}/></div>}<ViewToggle/><label className="lib-sort"><Icon name="sort"/><span className="lib-sort-label">{t('Sort')}</span><select value={sort} onChange={e=>{const v=e.target.value as any;setSort(v);lsSet('listSort',v)}}><option value="order">{t('Order added')}</option><option value="title">{t('Title A–Z')}</option><option value="year">{t('Year')}</option></select></label></div>
   {shown.length===0?<EmptyState icon="list" title={t('No title matches “{q}”.',{q:filter})} action={t('Clear the filter')} onAction={()=>setFilter('')}/>
   :<section className={'libgrid ul-items'+(posters?' posters':'')}>{shown.map(x=>{const owned=ownedTitle(libs,x),open=()=>onOpenItem(x),canOpen=!!owned||!!(x.sourceId&&x.url)
    return <article className="libcard ul-item" key={itemKey(x)} onClick={e=>{if(!(e.target as HTMLElement).closest('button,select,a,label,.more-menu'))open()}}>
     <button className="libcard-cover" onClick={open} aria-label={t('Open {name}',{name:x.name})}><Cover src={x.cover||(owned?mediaCover(owned):'')} name={x.name}/></button><span className={'ul-kind ul-kind-'+x.kind} aria-hidden="true">{kindWord(x.kind)}</span>
     <div className="libcard-meta"><h2 title={x.name}><button className="libtitle" dir="auto" onClick={open}>{x.name}</button></h2>
      <p>{[kindWord(x.kind),x.year,x.author].filter(Boolean).join(' · ')}</p>
      <small>{owned?'✓ '+t('In your library'):x.sourceName?t('On {source}',{source:x.sourceName}):t('To find on your sources')}</small>
      <div className="libraryactions"><button className="primary" onClick={open}>{canOpen?<><Icon name="playsolid" inline/>{t('Open')}</>:<><Icon name="search" inline/>{t('Find')}</>}</button>
       <MoreMenu><button onClick={()=>openAddToList(x)}><Icon name="listadd" inline/>{t('Other lists')}</button><button className="removebtn" onClick={()=>remove(x)}><Icon name="trash" inline/>{t('Take out of the list')}</button></MoreMenu></div></div>
    </article>})}</section>}
  </>}
 </div>
}
