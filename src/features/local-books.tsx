import React,{useEffect,useRef,useState}from'react'
import{t,plural}from'../i18n'
import{Icon}from'../ui/common'
// (Reading a book file and writing an EPUB are loaded when first used: not needed to start the app.)
import type{ExportPicture}from'../lib/epub-export'
let bookFile:typeof import('../lib/book-file')|null=null
const loadBookFile=async()=>bookFile||(bookFile=await import('../lib/book-file'))
import{keepPictures,refererOf}from'../lib/comic'
import{parseBookChapter}from'../lib/book-api'

// ---- Books from the person's own files (EPUB, TXT) ------------------------------------------
// A book read from a file lives on the device: its chapters are kept like downloaded ones
// (offline store) under an id made from the file's content, "local:<hash>". So the same file
// opened on the PC and on the phone is the same book, and the reading place follows. Such a
// book has no source to ask: no checks for new chapters, no "source silent" notice, nothing
// to download. Synced to a device that does not have the file, it says so and offers to open it.
export const isLocalBook=(n:any)=>String(n?.id||'').startsWith('local:')
const BOOK_FILE=/\.(epub|kepub|txt)$/i
const api=()=>(window as any).novelReader

/** A small copy of the cover for the library (it is kept with the library itself). */
async function coverThumb(c:{type:string,data:Uint8Array}|null):Promise<string>{
 if(!c||!c.data.length)return ''
 const url=URL.createObjectURL(new Blob([c.data as Uint8Array<ArrayBuffer>],{type:c.type}))
 try{const img=new Image();img.src=url;await img.decode()
  const h=Math.min(420,img.naturalHeight||420),w=Math.max(1,Math.round((img.naturalWidth||300)*h/(img.naturalHeight||420)))
  const cv=document.createElement('canvas');cv.width=w;cv.height=h;const g=cv.getContext('2d');if(!g)return ''
  g.fillStyle='#fff';g.fillRect(0,0,w,h);g.drawImage(img,0,0,w,h);return cv.toDataURL('image/jpeg',0.82)}
 catch{return ''}finally{URL.revokeObjectURL(url)}}

const importMessage=(e:any)=>{const c=bookFile&&e instanceof bookFile.BookFileError?e.code:''
 return c==='drm'?t('This EPUB is protected against copying (DRM): it only opens in the app it was bought for.')
  :c==='not-a-book'?t('This file is neither an EPUB nor a text file.')
  :c==='empty'?t('This file has no text to read.')
  :c==='too-large'?t('This file is too large (200 MB at most).')
  :t('This file could not be opened:')+' '+String(e?.message||e).replace(/^Error invoking remote method '[^']+': (Error: )?/,'')}

export type ImportStatus=null|{state:'working',name:string,pct:number}|{state:'done',name:string,novel:any,existed:boolean}|{state:'error',name:string,message:string}

/** Opening book files: the picker, the progress, and the book added to the library. */
export function useBookImport({library,onReady,onOpen,dropEnabled}:{library:any[],onReady:(novel:any,existed:boolean)=>void,onOpen?:(novel:any)=>void,dropEnabled:boolean}){
 const[status,setStatus]=useState<ImportStatus>(null),[dragging,setDragging]=useState(false)
 const libRef=useRef(library);libRef.current=library
 const readyRef=useRef(onReady);readyRef.current=onReady
 const openRef=useRef(onOpen);openRef.current=onOpen
 const busy=useRef(false),input=useRef<HTMLInputElement>(null)
 const importOne=async(f:File,open=false)=>{
  setStatus({state:'working',name:f.name,pct:0})
  try{
   const{MAX_BOOK_BYTES,BookFileError,fileKey,readBookFile}=await loadBookFile()
   if(f.size>MAX_BOOK_BYTES)throw new BookFileError('too-large','')
   const bytes=new Uint8Array(await f.arrayBuffer()),id='local:'+await fileKey(bytes)
   // Already there (with its text): nothing to do but open it.
   const known=libRef.current.find(n=>n.id===id)
   if(known){const have:string[]=await api()?.offlineList?.(id).catch(()=>[])||[];if(have.length>=Math.max(1,known.chapters?.length||0)){setStatus({state:'done',name:f.name,novel:known,existed:true});readyRef.current(known,true);if(open)openRef.current?.(known);return}}
   const book=await readBookFile(f.name,bytes,(d,n)=>setStatus({state:'working',name:f.name,pct:Math.round(d/Math.max(1,n)*50)}))
   const n=book.chapters.length
   if(book.pagesRtl){try{if(!localStorage.getItem('comicMode:'+id))localStorage.setItem('comicMode:'+id,JSON.stringify({mode:'pages',rtl:true}))}catch{}}
   for(let i=0;i<n;i++){await api().offlineSave(id,'c'+(i+1),book.chapters[i].html,book.title)
    if(i%8===0||i===n-1)setStatus({state:'working',name:f.name,pct:50+Math.round((i+1)/n*50)})}
   const novel={...(known||{}),id,name:book.title,author:book.author,cover:await coverThumb(book.cover)||known?.cover||'',description:book.description,
    source:{id:'local',name:book.format==='epub'?'EPUB':'TXT',lang:book.language,local:true},
    chapters:book.chapters.map((c,i)=>({name:c.title,path:'c'+(i+1)})),chapterCount:n,
    local:{file:f.name,size:f.size,format:book.format,language:book.language,rtl:book.rtl,openedAt:Date.now()},addedAt:known?.addedAt||Date.now()}
   // (Known but without its text — synced from another device —: now with it, so not "already there".)
   setStatus({state:'done',name:f.name,novel,existed:false});readyRef.current(novel,false);if(open)openRef.current?.(novel)
  }catch(e:any){setStatus({state:'error',name:f.name,message:importMessage(e)})}}
 const importFiles=async(files:File[],open=false)=>{
  const list=files.filter(f=>BOOK_FILE.test(f.name)||/^(application\/epub\+zip|text\/plain)$/i.test(f.type))
  if(!list.length){if(files.length)setStatus({state:'error',name:files[0].name,message:t('Only EPUB and TXT files can be opened.')});return}
  if(busy.current)return;busy.current=true
  try{for(const f of list)await importOne(f,open&&list.length===1)}finally{busy.current=false}}
 // A book opened with the app from elsewhere (Windows "Open with", a file shared on the phone): added, then shown.
 useEffect(()=>{const a=api();if(!a?.takeOpenedBook)return
  const take=async()=>{const b=await a.takeOpenedBook().catch(()=>null);if(b&&b.data&&b.data.length)importFiles([new File([b.data],String(b.name||'book.epub'))],true)}
  take();const off=a.onOpenedBook?.(()=>{take()});return()=>{try{off?.()}catch{}}},[])
 // Dropping files on the window (PC): the book is opened, nothing else happens to the file.
 useEffect(()=>{if(!dropEnabled)return
  const files=(e:DragEvent)=>Array.from(e.dataTransfer?.types||[]).includes('Files')
  let depth=0
  const enter=(e:DragEvent)=>{if(!files(e))return;depth++;setDragging(true)}
  const over=(e:DragEvent)=>{if(!files(e))return;e.preventDefault();if(e.dataTransfer)e.dataTransfer.dropEffect='copy'}
  const leave=(e:DragEvent)=>{if(!files(e))return;depth=Math.max(0,depth-1);if(!depth)setDragging(false)}
  // (Other files dropped are simply not taken: nothing opens them either.)
  const drop=(e:DragEvent)=>{if(!files(e))return;e.preventDefault();depth=0;setDragging(false);const fs=Array.from(e.dataTransfer?.files||[]).filter(f=>BOOK_FILE.test(f.name));if(fs.length)importFiles(fs)}
  window.addEventListener('dragenter',enter);window.addEventListener('dragover',over);window.addEventListener('dragleave',leave);window.addEventListener('drop',drop)
  return()=>{window.removeEventListener('dragenter',enter);window.removeEventListener('dragover',over);window.removeEventListener('dragleave',leave);window.removeEventListener('drop',drop);setDragging(false)}},[dropEnabled])
 // (On the phone, files are not always labelled as books: every file can be picked, the wrong ones are refused.)
 const phone=typeof document!=='undefined'&&document.documentElement.classList.contains('android')
 const inputEl=<input ref={input} type="file" multiple hidden className="book-file-input" accept={phone?undefined:'.epub,.kepub,.txt,application/epub+zip,text/plain'} onChange={e=>{const fs=Array.from(e.target.files||[]);e.target.value='';importFiles(fs)}}/>
 return{status,dismiss:()=>setStatus(null),pick:()=>input.current?.click(),importFiles,inputEl,dragging}}

/** The opening of a file, at the bottom of the screen. */
export function ImportToast({status,onOpen,onDismiss}:{status:ImportStatus,onOpen:(n:any)=>void,onDismiss:()=>void}){
 useEffect(()=>{if(status?.state!=='done')return;const tm=setTimeout(onDismiss,9000);return()=>clearTimeout(tm)},[status])
 if(!status)return null
 return <div className={'anime-toast book-import '+(status.state==='error'?'error':'ok')} role={status.state==='error'?'alert':'status'}>
  {status.state==='working'&&<><span className="spinner" aria-hidden="true"/><span>{t('Opening “{name}”… {pct}%',{name:status.name,pct:status.pct})}</span></>}
  {status.state==='done'&&<><span>{status.existed?t('“{title}” is already in your library.',{title:status.novel.name}):t('“{title}” is in your library.',{title:status.novel.name})}</span><div><button className="undo-btn" onClick={()=>{onOpen(status.novel);onDismiss()}}>{t('Read')}</button><button aria-label={t('Dismiss')} onClick={onDismiss}>×</button></div></>}
  {status.state==='error'&&<><span><b>{status.name}</b> — {status.message}</span><div><button aria-label={t('Dismiss')} onClick={onDismiss}>×</button></div></>}
 </div>}

export function DropOverlay(){return <div className="book-drop" aria-hidden="true"><div><Icon name="book"/><b>{t('Drop an EPUB or TXT file')}</b><span>{t('It is added to your library, and stays on this device.')}</span></div></div>}

/** On the page of a book read from a file: where it comes from, or that its text is elsewhere. */
export function LocalBookBar({novel,hasText,onOpenFile,onGotText}:{novel:any,hasText:boolean|null,onOpenFile:()=>void,onGotText?:()=>void}){
 const kind=novel.local?.format==='txt'?t('Text file'):'EPUB'
 // A phone linked to the PC (Settings › Phone link): the text comes from the PC, sealed as the
 // library sync is (electron/engine-share.cjs, "book-get"), a few chapters at a time.
 const pc=(()=>{try{return localStorage.getItem('pcEngine')||''}catch{return''}})()
 const[getting,setGetting]=useState<null|{done:number,total:number}|{error:string}>(null),alive=useRef(true)
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[novel.id])
 const fromPc=async()=>{
  setGetting({done:0,total:0})
  try{
   const{pcAsk}=await import('../lib/pc-link')
   let from=0,total=0
   do{const d:any=await pcAsk(pc,'book-get',{id:novel.id,from},60000)
    total=Number(d?.total)||0;const list:any[]=Array.isArray(d?.chapters)?d.chapters:[]
    if(!list.length)break
    for(const c of list)if(/^c\d{1,6}$/.test(String(c?.path))&&typeof c?.html==='string')await api().offlineSave(novel.id,c.path,c.html,novel.name)
    from+=list.length;if(alive.current)setGetting({done:from,total})}while(from<total)
   if(!total)throw Error(t('Your PC does not have the text of this book either.'))
   if(alive.current){setGetting(null);onGotText?.()}
  }catch(e:any){if(!alive.current)return;const kind=e?.kind
   setGetting({error:kind==='away'?t('Your PC is not reachable right now: it must be on, with NovelReader open.'):kind==='refused'?t('The PC did not recognise this phone. Link it again in Settings.'):String(e?.message||e)})}}
 if(hasText===false)return <div className="trouble-bar local-missing" role="status"><span>{pc?t('The text of this book is not on this device (it was opened on another one). Get it from your PC, or open the same file here: your place will follow.'):t('The text of this book is not on this device (it was opened on another one). Open the same file here to read it: your place will follow.')}</span>
  <div className="local-missing-actions">{pc&&<button className="primary" disabled={!!getting&&!('error' in getting)} onClick={fromPc}>{getting&&'done' in getting?(getting.total?t('Getting it from your PC… {done} / {total}',{done:getting.done,total:getting.total}):t('Getting it from your PC…')):t('Get it from my PC')}</button>}<button className={pc?'':'primary'} onClick={onOpenFile}>{t('Open the file')}</button></div>
  {getting&&'error' in getting&&<p className="local-missing-err" role="alert">{getting.error}</p>}</div>
 return <p className="local-origin"><Icon name="book" inline/>{t('From your file “{file}” ({kind}) · kept on this device',{file:String(novel.local?.file||novel.name),kind})}</p>}

// ---- A novel as an EPUB file --------------------------------------------------------------------
type ExportState=null|{step:'ask',missing:number,have:number}|{step:'download',done:number,total:number,failed:number}|{step:'build',done:number,total:number}|{step:'save'}|{step:'done',name:string,path:string,left:number}|{step:'error',message:string}
const toBase64=(b:Uint8Array)=>{let s='';for(let i=0;i<b.length;i+=0x8000)s+=String.fromCharCode.apply(null,Array.from(b.subarray(i,i+0x8000)));return btoa(s)}
export async function saveBookFile(name:string,data:Uint8Array):Promise<{ok:boolean,path?:string,canceled?:boolean}>{
 const a=api()
 if(a?.saveFile)return a.saveFile({name,type:'application/epub+zip',data})
 // (A plain browser: the file is downloaded.)
 const url=URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>],{type:'application/epub+zip'})),el=document.createElement('a');el.href=url;el.download=name;document.body.appendChild(el);el.click();el.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)
 return{ok:true,path:name}}
export{toBase64}

/** "Export as EPUB" on a novel's page: missing chapters downloaded first if wanted. The action
 * (a button on a PC, an entry of the "⋯" menu on a phone) and the panel that follows it. */
export function useEpubExport({novel,offline,onSaved}:{novel:any,offline:Set<string>,onSaved:(paths:string[])=>void}){
 const[st,setSt]=useState<ExportState>(null),token=useRef(0)
 useEffect(()=>()=>{token.current++},[novel.id])
 const chapters:any[]=novel.chapters||[],pathOf=(c:any)=>String(c.path||c.url||''),local=isLocalBook(novel)
 const missing=chapters.filter(c=>!offline.has(pathOf(c)))
 const run=async(downloadFirst:boolean)=>{
  const me=++token.current,live=()=>me===token.current,saved:string[]=[]
  try{
   const[{buildEpub,dataUrlBytes,epubName},{guessLanguage,isRtlText}]=await Promise.all([import('../lib/epub-export'),loadBookFile()])
   if(downloadFirst&&missing.length&&!local){
    const queue=[...missing];let done=0,failed=0;setSt({step:'download',done,total:missing.length,failed})
    const worker=async()=>{while(queue.length&&live()){const c=queue.shift()!,cp=pathOf(c)
     try{const d:any=await parseBookChapter(novel.source,cp,novel);const html=typeof d==='string'?d:(d?.text||d?.content||d?.html||d?.body||'')
      if(!String(html).trim())throw Error('empty');await api().offlineSave(novel.id,cp,await keepPictures(String(html),novel.source,live),novel.name);saved.push(cp)}catch{failed++}
     if(!live())return;done++;setSt({step:'download',done,total:missing.length,failed})}}
    await Promise.all([worker(),worker()]);if(!live())return
    if(saved.length)onSaved(saved)}
   // The chapters, from the device.
   const have=new Set<string>([...offline,...saved]),list=chapters.filter(c=>have.has(pathOf(c)))
   if(!list.length)throw Error(t('No chapter of this novel is on this device yet.'))
   setSt({step:'build',done:0,total:list.length})
   const book:{title:string,html:string}[]=[]
   for(let i=0;i<list.length;i++){if(!live())return;const html=await api().offlineGet(novel.id,pathOf(list[i])).catch(()=>null)
    if(html)book.push({title:String(list[i].name||list[i].title||t('Chapter {n}',{n:chapters.indexOf(list[i])+1})),html:String(html)})
    if(i%20===0)setSt({step:'build',done:Math.round(i/2),total:list.length})}
   const sample=book.slice(0,3).map(c=>c.html.replace(/<[^>]*>/g,' ')).join(' ')
   const referer=refererOf(novel.source)
   const fetchPicture=async(url:string):Promise<ExportPicture|null>=>{try{const r=await api()?.comicImage?.(url,referer);return r&&r.data?{type:r.type||'image/jpeg',data:new Uint8Array(r.data)}:null}catch{return null}}
   const cover=novel.cover?String(novel.cover).startsWith('data:')?dataUrlBytes(String(novel.cover)):await fetchPicture(String(novel.cover)):null
   const bytes=await buildEpub({id:String(novel.id),title:String(novel.name||t('Untitled')),author:String(novel.author||''),language:novel.local?.language||guessLanguage(sample),rtl:novel.local?.rtl??isRtlText(sample),description:String(novel.description||novel.summary||''),cover,chapters:book},
    {fetchPicture,stillWanted:live,onProgress:(d,n)=>{if(live()&&(d%10===0||d===n))setSt({step:'build',done:Math.round(n/2+d/2),total:n})}})
   if(!live())return
   setSt({step:'save'})
   const name=epubName(String(novel.name||'book')),r=await saveBookFile(name,bytes)
   if(!live())return
   if(r?.canceled){setSt(null);return}
   if(!r?.ok)throw Error(t('The file could not be saved.'))
   setSt({step:'done',name,path:String(r.path||name),left:chapters.length-book.length})
  }catch(e:any){if(live()&&String(e?.message)!=='cancelled')setSt({step:'error',message:String(e?.message||e).replace(/^Error invoking remote method '[^']+': (Error: )?/,'')})}}
 const start=()=>{if(!chapters.length)return;if(!local&&missing.length)setSt({step:'ask',missing:missing.length,have:chapters.length-missing.length});else run(false)}
 const stop=()=>{token.current++;setSt(null)}
 const busy=st&&(st.step==='download'||st.step==='build'||st.step==='save')
 const disabled=!!busy||!chapters.length||(local&&offline.size===0)
 const panel=st&&<div className={'epub-export'+(st.step==='error'?' err':'')} role={st.step==='error'?'alert':'status'}>
   {st.step==='ask'&&<><span>{st.have?plural(st.missing,'{n} chapter is not downloaded yet.','{n} chapters are not downloaded yet.'):t('The chapters are downloaded first, then put in the book.')}</span>
    <div className="epub-export-actions"><button className="primary" onClick={()=>run(true)}>{st.have?t('Download them and export'):plural(st.missing,'Download the chapter and export','Download the {n} chapters and export')}</button>
     {st.have>0&&<button onClick={()=>run(false)}>{plural(st.have,'Export the downloaded chapter','Export the {n} downloaded chapters')}</button>}
     <button className="ghostbtn" onClick={()=>setSt(null)}>{t('Cancel')}</button></div></>}
   {st.step==='download'&&<><span className="spinner" aria-hidden="true"/><span>{t('Downloading chapters {done} / {total}…',{done:st.done,total:st.total})}{st.failed?' · '+plural(st.failed,'{n} failed','{n} failed'):''}</span><button onClick={stop}>{t('Stop')}</button></>}
   {st.step==='build'&&<><span className="spinner" aria-hidden="true"/><span>{t('Making the book… {pct}%',{pct:Math.min(100,Math.round(st.done/Math.max(1,st.total)*100))})}</span><button onClick={stop}>{t('Stop')}</button></>}
   {st.step==='save'&&<><span className="spinner" aria-hidden="true"/><span>{t('Saving the file…')}</span></>}
   {st.step==='done'&&<><span>{t('Saved: {name}',{name:st.name})}{st.left>0?' · '+plural(st.left,'{n} chapter not included (not downloaded).','{n} chapters not included (not downloaded).'):''}</span>
    <div className="epub-export-actions">{api()?.revealFile&&<button onClick={()=>api().revealFile(st.path)}>{t('Show in the folder')}</button>}<button aria-label={t('Dismiss')} onClick={()=>setSt(null)}>×</button></div></>}
   {st.step==='error'&&<><span>{t('The book could not be made:')} {st.message}</span><button aria-label={t('Dismiss')} onClick={()=>setSt(null)}>×</button></>}
  </div>
 return{start,disabled,panel}}
export function EpubExport(props:{novel:any,offline:Set<string>,onSaved:(paths:string[])=>void}){
 const e=useEpubExport(props)
 return <><button className="epub-export-btn" disabled={e.disabled} onClick={e.start}><Icon name="download" inline/>{t('Export as EPUB')}</button>{e.panel}</>}
