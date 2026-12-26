import React,{useEffect,useLayoutEffect,useMemo,useRef,useState}from'react'
import{t}from'../i18n'
import{lsGet,lsSet}from'../lib/util'
import{refererOf}from'../lib/comic'
import{READER_THEMES,ScreenRows,useFitPanel,type ReaderTheme,type ReaderPrefs}from'./reader'

// ---- Reading a chapter made of pictures (manhwa, manhua, manga, webtoons) ----------------
// Two ways, kept per title: one long strip that scrolls (webtoons, manhwa), or one page at a
// time (manga), left to right or right to left. Page by page, a page is shown whole (it fits
// what is left of the window) or at full width (it scrolls down); a picture much taller than a
// page, a piece of a long strip, is always at full width. A picture is first asked for without
// saying where the reader comes from (most sites allow that); when the site refuses, the app asks
// it as the site's own page would (main process on the PC, native requests on the phone).
export type ComicPrefs={mode:'strip'|'pages',rtl:boolean,width:number,fit:'screen'|'width'}
const WIDTHS=[480,600,720,820,960,1120,1280,0] // 0: the whole width
const DEF:ComicPrefs={mode:'strip',rtl:false,width:820,fit:'screen'}
// A Japanese manga (its genres say "Manga", not a long strip) is read page by page, right to left;
// the rest in one long strip. Until the person chooses otherwise: for a title, and then for the
// other titles of its kind: manga, long strips (manhwa, manhua, webtoons), or the titles whose
// source does not say which they are. (Up to 0.85.1 one choice stood for everything: a manga set
// page by page made every manhwa open page by page too.)
const genresOf=(genres:any):string[]=>(Array.isArray(genres)?genres:[]).map((x:any)=>String(x).toLowerCase())
const isStrip=(g:string[])=>g.some(x=>/long strip|webtoon|manhwa|manhua/.test(x))
const japanese=(genres:any)=>{const g=genresOf(genres);return g.includes('manga')&&!isStrip(g)}
const kindOf=(genres:any)=>japanese(genres)?'manga':isStrip(genresOf(genres))?'strip':'other'
const wayOf=(o:any):'pages'|'strip'|null=>o&&(o.mode==='pages'||o.mode==='strip')?o.mode:null
export function loadComicPrefs(novelId:string,genres?:any):ComicPrefs{
 let g:any={},own:any={}
 try{g=JSON.parse(lsGet('comicPrefs')||'{}')||{}}catch{}
 try{own=JSON.parse(lsGet('comicMode:'+novelId)||'{}')||{}}catch{}
 const kind=kindOf(genres),k=g[kind]&&typeof g[kind]==='object'?g[kind]:{}
 const mode=wayOf(own)||wayOf(k)||(kind==='manga'?'pages':'strip')
 const rtl=typeof own.rtl==='boolean'?own.rtl:typeof k.rtl==='boolean'?k.rtl:kind==='manga'
 const width=WIDTHS.includes(Number(g.width))?Number(g.width):DEF.width
 return{mode,rtl,width,fit:g.fit==='width'?'width':'screen'}}
export function saveComicPrefs(novelId:string,p:ComicPrefs,genres?:any){
 let g:any={}
 try{g=JSON.parse(lsGet('comicPrefs')||'{}')||{}}catch{}
 lsSet('comicPrefs',JSON.stringify({width:p.width,fit:p.fit,manga:g.manga,strip:g.strip,other:g.other,[kindOf(genres)]:{mode:p.mode,rtl:p.rtl}}))
 lsSet('comicMode:'+novelId,JSON.stringify({mode:p.mode,rtl:p.rtl}))}

// Pictures the site gave only to its own pages, kept for the session (at most 150).
const fetched=new Map<string,Promise<string>>()
function viaApp(url:string,referer:string):Promise<string>{
 let p=fetched.get(url)
 if(!p){
  p=(async()=>{const api:any=(window as any).novelReader;if(!api?.comicImage)throw Error('unavailable')
   const r=await api.comicImage(url,referer);return URL.createObjectURL(new Blob([r.data],{type:r.type||'image/jpeg'}))})()
  fetched.set(url,p);p.catch(()=>{if(fetched.get(url)===p)fetched.delete(url)})
  while(fetched.size>150){const k=fetched.keys().next().value as string;const old=fetched.get(k);fetched.delete(k);old?.then(u=>URL.revokeObjectURL(u)).catch(()=>{})}}
 return p}
// How tall each picture seen is for its width (kept for the session): a picture much taller than a
// page is a piece of a long strip, shown at full width whatever the page size chosen.
const shapes=new Map<string,number>()
const TALL=2.5
const noteShape=(url:string,im:HTMLImageElement)=>{if(!(im.naturalWidth>0&&im.naturalHeight>0))return;shapes.set(url,im.naturalHeight/im.naturalWidth);if(shapes.size>800)shapes.delete(shapes.keys().next().value as string)}
const isTall=(url:string)=>(shapes.get(url)||0)>TALL
/** A picture on its way before it is shown (its shape is known by then). */
function fetchAhead(u:string){if(!u||u.startsWith('data:'))return;const im=new Image();im.referrerPolicy='no-referrer';im.decoding='async';im.onload=()=>noteShape(u,im);im.src=u}
/** Warms the first pictures of the next chapter. */
export function warmPictures(urls:string[]){for(const u of urls.slice(0,3))fetchAhead(u)}

type PicState='loading'|'ok'|'retrying'|'failed'
function Pic({url,referer,eager,index,total,onLoad}:{url:string,referer:string,eager:boolean,index:number,total:number,onLoad?:(im:HTMLImageElement)=>void}){
 const[src,setSrc]=useState(url),[state,setState]=useState<PicState>('loading'),[tick,setTick]=useState(0)
 useEffect(()=>{setSrc(url);setState('loading')},[url,tick])
 const failed=()=>{
  if(state==='retrying'||src!==url){setState('failed');return}
  if(url.startsWith('data:')||url.startsWith('blob:')){setState('failed');return}
  setState('retrying');viaApp(url,referer).then(u=>setSrc(u)).catch(()=>setState('failed'))}
 return <div className={'comic-pic '+state} data-i={index}>
  {state!=='failed'&&<img src={src} alt={t('Page {n} of {total}',{n:index+1,total})} referrerPolicy="no-referrer" decoding="async" loading={eager?'eager':'lazy'} draggable={false}
   onLoad={e=>{noteShape(url,e.currentTarget);setState('ok');onLoad?.(e.currentTarget)}} onError={failed}/>}
  {state==='loading'&&<span className="spinner" aria-hidden="true"/>}
  {state==='failed'&&<div className="comic-pic-failed" role="status"><span>{t('This picture did not load.')}</span><button onClick={()=>{fetched.delete(url);setTick(x=>x+1)}}>{t('Try again')}</button></div>}
 </div>}

export function ComicReader({pages,source,novelId,chapterKey,start,prefs,onPrefs,onProgress,hasNext,hasPrev,onNext,onPrev,nextPages,onToggleBars}:{
 pages:string[],source:any,novelId:string,chapterKey:string,start:{img:number,y:number}|'end'|null,prefs:ComicPrefs,onPrefs:(p:ComicPrefs)=>void,
 onProgress:(img:number,y:number,ratio:number)=>void,hasNext:boolean,hasPrev:boolean,onNext:()=>void,onPrev:()=>void,nextPages?:()=>Promise<string[]|null>,onToggleBars:(show?:boolean)=>void}){
 const referer=useMemo(()=>refererOf(source),[source])
 const n=pages.length
 const first=start==='end'?n-1:Math.max(0,Math.min(n-1,start?.img||0))
 const warmed=useRef('')
 const warmNext=(ratio:number)=>{if(ratio<0.7||!nextPages||warmed.current===chapterKey)return;warmed.current=chapterKey;nextPages().then(p=>p&&warmPictures(p)).catch(()=>{})}
 return prefs.mode==='pages'
  ?<Pages key={chapterKey} {...{pages,referer,first,prefs,onPrefs,onProgress,hasNext,hasPrev,onNext,onPrev,onToggleBars,warmNext}}/>
  :<Strip key={chapterKey} {...{pages,referer,first,firstY:start&&start!=='end'?start.y:start==='end'?1:0,prefs,onPrefs,onProgress,warmNext}}/>}

// + and − (or Ctrl + wheel) make the pictures wider or narrower: the strip, and a page at full width.
function useWidthKeys(prefs:ComicPrefs,onPrefs:(p:ComicPrefs)=>void,on:boolean){
 useEffect(()=>{
  if(!on)return
  const step=(d:number)=>{const i=Math.max(0,WIDTHS.indexOf(prefs.width));const next=WIDTHS[Math.max(0,Math.min(WIDTHS.length-1,i+d))];if(next!==prefs.width)onPrefs({...prefs,width:next})}
  const onKey=(e:KeyboardEvent)=>{if(e.ctrlKey||e.metaKey||e.altKey||(e.target as HTMLElement)?.closest?.('input,textarea,select'))return
   if(e.key==='+'||e.key==='='){e.preventDefault();e.stopImmediatePropagation();step(1)}else if(e.key==='-'||e.key==='_'){e.preventDefault();e.stopImmediatePropagation();step(-1)}}
  const onWheel=(e:WheelEvent)=>{if(!e.ctrlKey)return;e.preventDefault();step(e.deltaY<0?1:-1)}
  window.addEventListener('keydown',onKey,true);window.addEventListener('wheel',onWheel,{passive:false})
  return()=>{window.removeEventListener('keydown',onKey,true);window.removeEventListener('wheel',onWheel)}},[prefs,on])}

// One long strip: the pictures one under the other, edge to edge, the page scrolls.
function Strip({pages,referer,first,firstY,prefs,onPrefs,onProgress,warmNext}:{pages:string[],referer:string,first:number,firstY:number,prefs:ComicPrefs,onPrefs:(p:ComicPrefs)=>void,onProgress:(img:number,y:number,ratio:number)=>void,warmNext:(r:number)=>void}){
 const box=useRef<HTMLDivElement>(null),restored=useRef(first===0&&!firstY)
 const n=pages.length
 // Back where the reader was: once that picture has its size (the ones before it keep the view still as they load).
 const restore=()=>{if(restored.current)return;const el=box.current?.querySelector<HTMLElement>('[data-i="'+first+'"]');if(!el)return
  restored.current=true;const r=el.getBoundingClientRect();window.scrollTo({top:Math.max(0,window.scrollY+r.top+r.height*Math.min(0.98,firstY)-70)})}
 useLayoutEffect(()=>{if(!restored.current){const tm=setTimeout(restore,1500);return()=>clearTimeout(tm)}},[])
 useEffect(()=>{
  let raf=0,save:any=null
  const measure=()=>{raf=0;const kids=box.current?.querySelectorAll<HTMLElement>('.comic-pic');if(!kids?.length)return
   const top=70;let i=0;for(;i<kids.length-1;i++){if(kids[i].getBoundingClientRect().bottom>top)break}
   const r=kids[i].getBoundingClientRect(),y=r.height>0?Math.max(0,Math.min(1,(top-r.top)/r.height)):0
   const end=window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-4
   const ratio=end?1:Math.max(0,Math.min(1,(i+y)/n))
   warmNext(ratio)
   clearTimeout(save);save=setTimeout(()=>{if(restored.current)onProgress(i,Math.round(y*1000)/1000,ratio)},300)}
  const onScroll=()=>{if(!raf)raf=requestAnimationFrame(measure)}
  window.addEventListener('scroll',onScroll,{passive:true})
  return()=>{window.removeEventListener('scroll',onScroll);cancelAnimationFrame(raf);clearTimeout(save)}},[n])
 useWidthKeys(prefs,onPrefs,true)
 return <div className="comic strip" ref={box} style={{'--comic-w':prefs.width?prefs.width+'px':'100%'} as React.CSSProperties}>
  {pages.map((u,i)=><Pic key={i+':'+u} url={u} referer={referer} index={i} total={n} eager={Math.abs(i-first)<=2} onLoad={i===first?()=>requestAnimationFrame(restore):undefined}/>)}
 </div>}

// One page at a time. A tap on the left or right edge (or a swipe) turns the page, a tap in the
// middle shows or hides the bars. After the last page: the end of the chapter.
// - Whole page: the picture fits the window; a double tap zooms where it was made, then the page
//   can be moved; two fingers zoom too.
// - Full width (chosen, or a picture much taller than a page): the picture takes the width and the
//   page scrolls down, by the wheel, a finger, or Space and the arrows, which turn the page once at
//   its end; so does the wheel pushed again there.
function Pages({pages,referer,first,prefs,onPrefs,onProgress,hasNext,hasPrev,onNext,onPrev,onToggleBars,warmNext}:{pages:string[],referer:string,first:number,prefs:ComicPrefs,onPrefs:(p:ComicPrefs)=>void,onProgress:(img:number,y:number,ratio:number)=>void,hasNext:boolean,hasPrev:boolean,onNext:()=>void,onPrev:()=>void,onToggleBars:(show?:boolean)=>void,warmNext:(r:number)=>void}){
 const n=pages.length
 const[p,setP]=useState(first),[zoom,setZoom]=useState({s:1,x:0,y:0}),[,setShapes]=useState(0)
 const stage=useRef<HTMLDivElement>(null),box=useRef<HTMLDivElement>(null),[height,setHeight]=useState(0)
 const atEnd=p>=n
 const scrolls=!atEnd&&(prefs.fit==='width'||isTall(pages[p]))
 // The page fills what is left of the window under the bar.
 useLayoutEffect(()=>{const fit=()=>{const el=box.current;if(!el)return;setHeight(Math.max(240,window.innerHeight-Math.max(0,el.getBoundingClientRect().top)))};fit();window.addEventListener('resize',fit);return()=>window.removeEventListener('resize',fit)},[])
 useEffect(()=>{setZoom({s:1,x:0,y:0});const ratio=Math.min(1,(Math.min(p,n-1)+1)/n);warmNext(ratio);if(p<n)onProgress(p,0,ratio);else onProgress(n-1,1,1)
  // The two next pages are on their way.
  for(const u of pages.slice(p+1,p+3))fetchAhead(u)},[p])
 // A new page starts at its top; a page that starts to scroll (or stops) is no longer zoomed.
 useLayoutEffect(()=>{const el=stage.current;if(el)el.scrollTop=0;setZoom(z=>z.s===1?z:{s:1,x:0,y:0})},[p,scrolls])
 useWidthKeys(prefs,onPrefs,scrolls)
 const go=(d:number)=>{
  if(d>0){if(p<n)setP(p+1);else if(hasNext)onNext()}
  else{if(p>0)setP(p-1);else if(hasPrev)onPrev()}}
 // Left and right follow the reading direction.
 const side=(where:'left'|'right')=>go((where==='right')!==prefs.rtl?1:-1)
 // Down and up: the rest of a page that scrolls first, then the page that way.
 const along=(d:number)=>{
  const el=stage.current
  if(scrolls&&el){const max=el.scrollHeight-el.clientHeight,by=Math.max(80,Math.round(el.clientHeight*0.85)),smooth=!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
   if(d>0?el.scrollTop<max-2:el.scrollTop>2){el.scrollBy({top:d*by,behavior:smooth?'smooth':'auto'});return}}
  go(d)}
 useEffect(()=>{
  const onKey=(e:KeyboardEvent)=>{if(e.ctrlKey||e.metaKey||e.altKey||(e.target as HTMLElement)?.closest?.('input,textarea,select,[role="dialog"]'))return
   const k=e.key
   if(k==='Home'){e.preventDefault();e.stopImmediatePropagation();setP(0);return}
   if(k==='End'){e.preventDefault();e.stopImmediatePropagation();setP(n-1);return}
   const turn=k==='ArrowRight'?(prefs.rtl?-1:1):k==='ArrowLeft'?(prefs.rtl?1:-1):0
   const move=k===' '?(e.shiftKey?-1:1):k==='PageDown'||k==='ArrowDown'?1:k==='PageUp'||k==='ArrowUp'?-1:0
   if(!turn&&!move)return
   e.preventDefault();e.stopImmediatePropagation();if(turn)go(turn);else along(move)}
  window.addEventListener('keydown',onKey,true);return()=>window.removeEventListener('keydown',onKey,true)},[p,prefs.rtl,hasNext,hasPrev,scrolls])
 // Pointers: taps, swipes, double taps, two-finger zoom, moving a zoomed page.
 const ptr=useRef<{down:Map<number,{x:number,y:number}>,start:{x:number,y:number,t:number}|null,pinch:{d:number,s:number}|null,pan:{x:number,y:number,zx:number,zy:number}|null,lastTap:number,tapTimer:any,moved:boolean,wheel:number}>({down:new Map(),start:null,pinch:null,pan:null,lastTap:0,tapTimer:null,moved:false,wheel:0})
 useEffect(()=>()=>clearTimeout(ptr.current.tapTimer),[])
 const dist=()=>{const v=[...ptr.current.down.values()];return v.length<2?0:Math.hypot(v[0].x-v[1].x,v[0].y-v[1].y)}
 const zoomAt=(cx:number,cy:number,s:number)=>{const r=stage.current!.getBoundingClientRect(),ox=cx-r.left-r.width/2,oy=cy-r.top-r.height/2;setZoom(z=>{const k=s/z.s;return s<=1?{s:1,x:0,y:0}:{s,x:ox-(ox-z.x)*k,y:oy-(oy-z.y)*k}})}
 const onDown=(e:React.PointerEvent)=>{const P=ptr.current,el=stage.current!
  // (Not the scroll bar of a page that scrolls: it is not a tap on the page's edge.)
  if(scrolls){const x=e.clientX-el.getBoundingClientRect().left-el.clientLeft;if(x<0||x>=el.clientWidth){P.start=null;return}}
  ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId);P.down.set(e.pointerId,{x:e.clientX,y:e.clientY})
  if(P.down.size===2){P.pinch=scrolls?null:{d:dist(),s:zoom.s};P.start=null;return}
  P.start={x:e.clientX,y:e.clientY,t:Date.now()};P.moved=false
  if(zoom.s>1)P.pan={x:e.clientX,y:e.clientY,zx:zoom.x,zy:zoom.y}}
 const onMove=(e:React.PointerEvent)=>{const P=ptr.current;if(!P.down.has(e.pointerId))return;P.down.set(e.pointerId,{x:e.clientX,y:e.clientY})
  if(P.pinch&&P.down.size>=2){const d=dist();if(P.pinch.d>0){const v=[...P.down.values()];zoomAt((v[0].x+v[1].x)/2,(v[0].y+v[1].y)/2,Math.max(1,Math.min(4,P.pinch.s*d/P.pinch.d)))}return}
  if(P.start&&Math.hypot(e.clientX-P.start.x,e.clientY-P.start.y)>10)P.moved=true
  if(P.pan&&zoom.s>1)setZoom(z=>({...z,x:P.pan!.zx+e.clientX-P.pan!.x,y:P.pan!.zy+e.clientY-P.pan!.y}))}
 // (The finger was taken over, by the page scrolling under it: nothing was tapped or swiped.)
 const onCancel=(e:React.PointerEvent)=>{const P=ptr.current;P.down.delete(e.pointerId);if(P.down.size<2)P.pinch=null;P.start=null;P.pan=null}
 const onUp=(e:React.PointerEvent)=>{const P=ptr.current;P.down.delete(e.pointerId);if(P.down.size<2)P.pinch=null
  const st=P.start;P.start=null;P.pan=null;if(!st||P.down.size)return
  const dx=e.clientX-st.x,dy=e.clientY-st.y,quick=Date.now()-st.t<600
  // A swipe (not zoomed): the page that way.
  if(zoom.s<=1&&quick&&Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy)*1.5){side(dx<0?'right':'left');return}
  if(P.moved)return
  const r=stage.current!.getBoundingClientRect(),fx=(e.clientX-r.left)/r.width,now=Date.now()
  // A double tap on a whole page: zoom there (or back).
  if(!scrolls&&now-P.lastTap<300){clearTimeout(P.tapTimer);P.lastTap=0;zoomAt(e.clientX,e.clientY,zoom.s>1?1:2.5);return}
  P.lastTap=now
  if(zoom.s>1)return
  if(fx<0.3){side('left');return}
  if(fx>0.7){side('right');return}
  clearTimeout(P.tapTimer);P.tapTimer=setTimeout(()=>onToggleBars(),scrolls?0:260)}
 const onWheel=(e:React.WheelEvent)=>{
  if(scrolls){
   // The page scrolls by itself (Ctrl and the wheel: its width, useWidthKeys). Once at its end,
   // the wheel pushed again turns it.
   const P=ptr.current,el=stage.current!,now=Date.now(),again=now-P.wheel>350;P.wheel=now
   if(e.ctrlKey||!again||Math.abs(e.deltaY)<20)return
   if(e.deltaY>0?el.scrollTop>=el.scrollHeight-el.clientHeight-2:el.scrollTop<=2)go(e.deltaY>0?1:-1)
   return}
  if(e.ctrlKey){zoomAt(e.clientX,e.clientY,Math.max(1,Math.min(4,zoom.s*(e.deltaY<0?1.2:1/1.2))));return}if(zoom.s>1)return;if(Math.abs(e.deltaY)>40)go(e.deltaY>0?1:-1)}
 return <div className={'comic pages'+(prefs.rtl?' rtl':'')+(zoom.s>1?' zoomed':'')+(scrolls?' scrolls':'')} ref={box} style={{...(height?{height}:{}),'--comic-w':prefs.width?prefs.width+'px':'100%'} as React.CSSProperties}>
  <div className="comic-stage" ref={stage} {...(scrolls?{tabIndex:0,role:'group','aria-label':t('Page {n} of {total}',{n:p+1,total:n})}:{})} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel} onWheel={onWheel}>
   {!atEnd&&<div className="comic-zoom" style={scrolls?undefined:{transform:`translate(${zoom.x}px,${zoom.y}px) scale(${zoom.s})`}}><Pic key={p} url={pages[p]} referer={referer} index={p} total={n} eager onLoad={()=>setShapes(x=>x+1)}/></div>}
   {atEnd&&<div className="comic-end"><b>{t('End of the chapter')}</b>{hasNext?<button className="primary" onClick={onNext}>{t('Next chapter')} →</button>:<span>{t('This is the last chapter for now.')}</span>}<button className="ghostbtn" onClick={()=>setP(n-1)}>{t('Back to the last page')}</button></div>}
  </div>
  <div className="comic-pagebar">
   <button className="iconbtn" onClick={()=>side('left')} aria-label={prefs.rtl?t('Next page'):t('Previous page')}>‹</button>
   <input type="range" min={1} max={n} value={Math.min(p+1,n)} dir={prefs.rtl?'rtl':'ltr'} onChange={e=>setP(Number(e.target.value)-1)} aria-label={t('Page')}/>
   <span className="comic-pageno">{Math.min(p+1,n)} / {n}</span>
   <button className="iconbtn" onClick={()=>side('right')} aria-label={prefs.rtl?t('Previous page'):t('Next page')}>›</button>
  </div>
 </div>}

// The settings of the picture reader (in place of the text ones): the same panel, the same theme.
export function ComicSettings({prefs,onChange,theme,onTheme,reader,onReader,onClose}:{prefs:ComicPrefs,onChange:(p:ComicPrefs)=>void,theme:ReaderTheme,onTheme:(t:ReaderTheme)=>void,reader?:ReaderPrefs,onReader?:(p:Partial<ReaderPrefs>)=>void,onClose:()=>void}){
 const ref=useRef<HTMLDivElement>(null)
 useFitPanel(ref)
 useEffect(()=>{ref.current?.querySelector<HTMLElement>('button')?.focus();const away=(e:MouseEvent)=>{if(ref.current&&!ref.current.contains(e.target as Node)&&!(e.target as HTMLElement).closest?.('.readersettings-btn'))onClose()};document.addEventListener('mousedown',away);return()=>document.removeEventListener('mousedown',away)},[])
 const wi=Math.max(0,WIDTHS.indexOf(prefs.width))
 const radio=(on:boolean,label:string,set:()=>void)=><button role="radio" aria-checked={on} className={on?'on':''} onClick={set}>{label}</button>
 return <div className="readersettings comic-settings" ref={ref} role="dialog" aria-label={t('Reading settings')}>
  <div className="rs-row"><span>{t('Theme')}</span><div className="rs-themes">{READER_THEMES.map(th=><button key={th.id} className={'rs-swatch sw-'+th.id+(theme===th.id?' on':'')} aria-pressed={theme===th.id} onClick={()=>onTheme(th.id)}>{t(th.label)}</button>)}</div></div>
  <div className="rs-row"><span>{t('Reading mode')}</span><div className="rs-seg" role="radiogroup" aria-label={t('Reading mode')}>{radio(prefs.mode==='strip',t('Long strip'),()=>onChange({...prefs,mode:'strip'}))}{radio(prefs.mode==='pages',t('Page by page'),()=>onChange({...prefs,mode:'pages'}))}</div></div>
  {prefs.mode==='pages'&&<div className="rs-row"><span>{t('Direction')}</span><div className="rs-seg" role="radiogroup" aria-label={t('Direction')}>{radio(!prefs.rtl,t('Left to right'),()=>onChange({...prefs,rtl:false}))}{radio(prefs.rtl,t('Right to left (manga)'),()=>onChange({...prefs,rtl:true}))}</div></div>}
  {prefs.mode==='pages'&&<div className="rs-row"><span>{t('Page size')}</span><div className="rs-seg" role="radiogroup" aria-label={t('Page size')}>{radio(prefs.fit!=='width',t('Whole page'),()=>onChange({...prefs,fit:'screen'}))}{radio(prefs.fit==='width',t('Full width'),()=>onChange({...prefs,fit:'width'}))}</div></div>}
  {(prefs.mode==='strip'||prefs.fit==='width')&&<div className="rs-row"><span>{t('Width')}</span><div className="rs-step"><button aria-label={t('Narrower')} disabled={wi<=0} onClick={()=>onChange({...prefs,width:WIDTHS[wi-1]})}>−</button><output className="comic-width">{prefs.width?prefs.width+' px':t('Whole width')}</output><button aria-label={t('Wider')} disabled={wi>=WIDTHS.length-1} onClick={()=>onChange({...prefs,width:WIDTHS[wi+1]})}>+</button></div></div>}
  {reader&&onReader&&<ScreenRows prefs={reader} onChange={onReader}/>}
  <div className="rs-foot"><small>{prefs.mode!=='pages'?t('+ − (or Ctrl and the wheel): width · ← → chapters'):prefs.fit==='width'?t('The page scrolls down. Tap the edges or swipe sideways to turn it; at its end, Space or ↓ goes on.'):t('Tap the edges or swipe to turn the page, the middle for the bars. Double tap to zoom.')}</small></div>
 </div>}
