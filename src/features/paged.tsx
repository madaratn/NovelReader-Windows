import React,{useEffect,useLayoutEffect,useRef,useState}from'react'
import{t}from'../i18n'
import{Icon}from'../ui/common'

// ---- A novel page by page, or scrolling by itself -----------------------------------------
// Pages: the chapter is laid out in columns as tall as the window, one shown at a time (the
// article scrolls sideways, so finding a word or reading aloud still brings its page). A tap on
// the edge or a swipe turns the page, the middle shows or hides the bars; ← →, Space and Page
// Up/Down turn it too, and on the phone the volume buttons if asked. A text written right to
// left (Arabic, Hebrew) turns its pages the other way. After the last page: the next chapter.
const GAP=48,FOOTER=46
// A tap or swipe that turned the page is not also a click on the text (reading aloud from there).
const swallowClick=()=>{const f=(ev:Event)=>{ev.stopPropagation();ev.preventDefault()};window.addEventListener('click',f,{capture:true,once:true});setTimeout(()=>window.removeEventListener('click',f,{capture:true}),400)}
const rtlText=(el:HTMLElement)=>{const s=(el.textContent||'').slice(0,4000);const r=(s.match(/[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefe]/g)||[]).length,l=(s.match(/[A-Za-z\u00c0-\u024f\u0400-\u04ff]/g)||[]).length;return r>l}

// The chapter shown in pages, if any: finding a word or reading aloud turns to the page it is on.
let activePaged:{reveal:(r:DOMRect)=>void}|null=null
/** In pages, turns to the page where this text starts (true); when the chapter scrolls, false. */
export const revealPaged=(target:Range|Element|null|undefined)=>{if(!activePaged||!target)return false
 const rs=target.getClientRects(),r=rs.length?rs[0]:target.getBoundingClientRect();activePaged.reveal(r);return true}

export function usePaged({on,articleRef,contentKey,layoutKey,takeStart,onProgress,onEdge,onToggleBars}:{
 on:boolean,articleRef:React.RefObject<HTMLElement|null>,contentKey:string,layoutKey:string,
 takeStart:()=>{ratio:number,anchor:HTMLElement|null},onProgress:(ratio:number)=>void,onEdge:(dir:1|-1)=>void,onToggleBars:()=>void}){
 const[pos,setPos]=useState({page:0,pages:1,rtl:false})
 const geo=useRef({step:1,pages:1,rtl:false,padStart:0}),posRef=useRef(pos),lastContent=useRef(''),wasOn=useRef(false),anim=useRef(0),topAnchor=useRef<Range|null>(null)
 posRef.current=pos
 // (Known at once, not at the next render: a scroll ending meanwhile must not take it for someone else's.)
 const commit=(next:{page:number,pages:number,rtl:boolean})=>{posRef.current=next;setPos(next)}
 // (The listeners stay for the whole chapter: they always call this render's callbacks.)
 const cb=useRef({takeStart,onProgress,onEdge,onToggleBars});cb.current={takeStart,onProgress,onEdge,onToggleBars}
 const scrollOf=(el:HTMLElement)=>Math.abs(el.scrollLeft)
 // The page a piece of text is on (from where it starts on the screen).
 const pageOf=(r:DOMRect)=>{const el=articleRef.current;if(!el)return 0;const b=el.getBoundingClientRect(),g=geo.current
  const x=(g.rtl?b.right-r.right:r.left-b.left)+scrollOf(el)-g.padStart;return Math.max(0,Math.min(g.pages-1,Math.floor((x+1)/g.step)))}
 // The first words on the page: laid out again (a bigger text, the bars hidden, the phone
 // turned, a font arriving), the chapter shows the page that has them, not "about the same page".
 const remember=()=>{const el=articleRef.current,at=(document as any).caretRangeFromPoint;if(!el||!at)return;const b=el.getBoundingClientRect(),g=geo.current
  const x=g.rtl?b.right-g.padStart-6:b.left+g.padStart+6
  for(const dy of[4,24,48,96]){const r:Range|null=at.call(document,x,b.top+dy);if(!r||!el.contains(r.startContainer))continue
   const n=r.startContainer;if(n.nodeType===3&&r.startOffset<(n as Text).length)r.setEnd(n,r.startOffset+1)
   topAnchor.current=r;return}}
 const rangePage=(r:Range|null)=>{if(!r||!articleRef.current?.contains(r.startContainer))return null;const rs=r.getClientRects();return rs.length?pageOf(rs[0]):null}
 // The next or previous page slides in (quickly: 220 ms); a page further away is shown at once.
 const scrollToX=(x:number,smooth:boolean,done?:()=>void)=>{const el=articleRef.current;if(!el)return;const sign=geo.current.rtl?-1:1
  if(anim.current){cancelAnimationFrame(anim.current);anim.current=0}
  const from=scrollOf(el)
  if(!smooth||from===x||matchMedia('(prefers-reduced-motion: reduce)').matches){el.scrollLeft=sign*x;done?.();return}
  const t0=performance.now(),D=220
  const tick=(now:number)=>{const k=Math.min(1,(now-t0)/D),e=1-Math.pow(1-k,3);el.scrollLeft=sign*(k<1?from+(x-from)*e:x);anim.current=k<1?requestAnimationFrame(tick):0;if(k>=1)done?.()}
  anim.current=requestAnimationFrame(tick)}
 const show=(p:number,smooth=true)=>{const el=articleRef.current;if(!el)return;const g=geo.current,page=Math.max(0,Math.min(g.pages-1,p)),cur=posRef.current.page
  topAnchor.current=null // (until the new page is there: laid out meanwhile, it is the page asked for)
  scrollToX(page*g.step,smooth&&Math.abs(page-cur)===1,remember)
  if(page!==cur)commit({...posRef.current,page})
  cb.current.onProgress(g.pages>1?page/(g.pages-1):1)}
 const go=(d:1|-1)=>{const{page,pages}=posRef.current;if(d>0?page>=pages-1:page<=0){cb.current.onEdge(d);return}show(page+d)}
 // The pages, measured again when the chapter, the text size, the width or the window change.
 const layout=(ratio:number|null,anchor:HTMLElement|null,words:Range|null=null)=>{
  const el=articleRef.current;if(!el)return
  if(anim.current){cancelAnimationFrame(anim.current);anim.current=0}
  const rtl=rtlText(el)
  el.style.direction=rtl?'rtl':''
  // (Measured in the page, not on the screen: the window may be scrolled while the reading
  // settings are open, and their panel hanging below is not part of the page.)
  const foot=el.parentElement?.querySelector('.pagedfoot') as HTMLElement|null
  let h=Math.max(220,Math.floor(window.innerHeight-(el.getBoundingClientRect().top+window.scrollY)-(foot?foot.offsetHeight:FOOTER)))
  el.style.height=h+'px'
  // (A margin still between the pages and the bottom is taken off: the page itself never scrolls.)
  if(foot){const over=Math.ceil(foot.getBoundingClientRect().bottom+window.scrollY-window.innerHeight);if(over>0&&h-over>=220){h-=over;el.style.height=h+'px'}}
  const cs=getComputedStyle(el),pl=parseFloat(cs.paddingLeft)||0,pr=parseFloat(cs.paddingRight)||0,w=el.clientWidth-pl-pr
  el.style.columnWidth=w+'px';el.style.columnGap=GAP+'px'
  const step=w+GAP,pages=Math.max(1,Math.round((el.scrollWidth-pl-pr+GAP)/step))
  geo.current={step,pages,rtl,padStart:rtl?pr:pl}
  let page=posRef.current.page
  const kept=rangePage(words)
  if(anchor){const rs=anchor.getClientRects();page=pageOf(rs.length?rs[0]:anchor.getBoundingClientRect())}
  else if(kept!=null)page=kept
  else if(ratio!=null)page=Math.round(ratio*(pages-1))
  commit({page:Math.max(0,Math.min(pages-1,page)),pages,rtl})
  scrollToX(Math.max(0,Math.min(pages-1,page))*step,false)
  if(!topAnchor.current)remember() // (a new chapter, or a page that had not finished sliding in)
  cb.current.onProgress(pages>1?Math.min(page,pages-1)/(pages-1):1)}
 useLayoutEffect(()=>{
  const el=articleRef.current;if(!el)return
  if(!on){wasOn.current=false;for(const k of['height','columnWidth','columnGap','direction'] as const)(el.style as any)[k]='';return}
  const fresh=lastContent.current!==contentKey||!wasOn.current;lastContent.current=contentKey;wasOn.current=true
  const ratioNow=()=>posRef.current.pages>1?posRef.current.page/(posRef.current.pages-1):0
  if(fresh){topAnchor.current=null;const s=cb.current.takeStart();layout(s.ratio,s.anchor)}else layout(ratioNow(),null,topAnchor.current)
  // (Fonts and pictures still arriving change the layout: measured again once they are there.)
  const again=()=>layout(ratioNow(),null,topAnchor.current)
  const tm=setTimeout(again,400)
  let rz:any=null;const onResize=()=>{clearTimeout(rz);rz=setTimeout(again,150)}
  window.addEventListener('resize',onResize)
  el.querySelectorAll('img').forEach(i=>{if(!(i as HTMLImageElement).complete)i.addEventListener('load',onResize,{once:true})})
  return()=>{clearTimeout(tm);clearTimeout(rz);window.removeEventListener('resize',onResize)}},[on,contentKey,layoutKey])
 // Moved by something else (a word found, reading aloud): back on a page boundary, and that page noted.
 // (Its own turning of pages is left alone while it slides.)
 useEffect(()=>{if(!on)return;const el=articleRef.current;if(!el)return;let tm:any=null
  const settle=()=>{if(anim.current)return;const x=scrollOf(el)
   const g=geo.current,p=Math.max(0,Math.min(g.pages-1,Math.round(x/g.step)));if(Math.abs(x-p*g.step)>2)el.scrollTo({left:(g.rtl?-1:1)*p*g.step})
   if(p!==posRef.current.page){commit({...posRef.current,page:p});cb.current.onProgress(g.pages>1?p/(g.pages-1):1);remember()}}
  const ends='onscrollend' in window
  const onScroll=()=>{clearTimeout(tm);tm=setTimeout(settle,ends?600:160)}
  const onEnd=()=>{clearTimeout(tm);settle()}
  el.addEventListener('scroll',onScroll,{passive:true});if(ends)el.addEventListener('scrollend',onEnd)
  return()=>{el.removeEventListener('scroll',onScroll);el.removeEventListener('scrollend',onEnd);clearTimeout(tm);if(anim.current){cancelAnimationFrame(anim.current);anim.current=0}}},[on,contentKey])
 // Keys (before the reader's own: ← → turn pages here, not chapters).
 useEffect(()=>{if(!on)return
  const onKey=(e:KeyboardEvent)=>{if(e.ctrlKey||e.metaKey||e.altKey)return;const tg=e.target as HTMLElement;if(tg?.closest?.('input,textarea,select,[contenteditable="true"],[role="dialog"]'))return
   const rtl=geo.current.rtl,k=e.key;let d:0|1|-1=0
   if(k==='ArrowRight')d=rtl?-1:1;else if(k==='ArrowLeft')d=rtl?1:-1;else if(k==='PageDown'||k==='ArrowDown'||(k===' '&&!e.shiftKey))d=1;else if(k==='PageUp'||k==='ArrowUp'||(k===' '&&e.shiftKey))d=-1
   else if(k==='Home'){e.preventDefault();e.stopImmediatePropagation();show(0);return}else if(k==='End'){e.preventDefault();e.stopImmediatePropagation();show(geo.current.pages-1);return}
   if(!d)return;e.preventDefault();e.stopImmediatePropagation();go(d)}
  window.addEventListener('keydown',onKey,true);return()=>window.removeEventListener('keydown',onKey,true)},[on])
 // Taps and swipes on the page (a long press or a selection is left to the text).
 useEffect(()=>{if(!on)return;const el=articleRef.current;if(!el)return
  let st:{x:number,y:number,t:number,dbl:boolean}|null=null,timer:any=null
  const down=(e:PointerEvent)=>{if(e.button!==0)return;st={x:e.clientX,y:e.clientY,t:Date.now(),dbl:!!timer};if(timer){clearTimeout(timer);timer=null}}
  const up=(e:PointerEvent)=>{const s=st;st=null;if(!s)return
   if(String(window.getSelection?.()||'').trim())return
   const dx=e.clientX-s.x,dy=e.clientY-s.y,dt=Date.now()-s.t,rtl=geo.current.rtl
   if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy)*1.5&&dt<700){swallowClick();go(((dx<0)!==rtl)?1:-1);return}
   if(Math.hypot(dx,dy)>10||dt>450)return
   if((e.target as HTMLElement)?.closest?.('a,button,input,mark,.annot-mark'))return
   const r=el.getBoundingClientRect(),fx=(e.clientX-r.left)/r.width
   if(fx<0.25){swallowClick();go(rtl?1:-1);return}
   if(fx>0.75){swallowClick();go(rtl?-1:1);return}
   if(s.dbl)return
   timer=setTimeout(()=>{timer=null;cb.current.onToggleBars()},250)}
  el.addEventListener('pointerdown',down);el.addEventListener('pointerup',up)
  return()=>{el.removeEventListener('pointerdown',down);el.removeEventListener('pointerup',up);clearTimeout(timer)}},[on,contentKey])
 useEffect(()=>{if(!on)return;const me={reveal:(r:DOMRect)=>{const p=pageOf(r);if(p!==posRef.current.page)show(p)}};activePaged=me
  return()=>{if(activePaged===me)activePaged=null}},[on])
 return{page:pos.page,pages:pos.pages,rtl:pos.rtl,go,show,firstWords:()=>topAnchor.current}}

/** Under the pages: where the reader is, and the way to the others. After the last page of the
 *  last chapter there is nothing more: the way forward is greyed, and trying it says so a moment. */
export function PageFooter({page,pages,rtl,onGo,onShow,atEnd=false,noteTick=0}:{page:number,pages:number,rtl:boolean,onGo:(d:1|-1)=>void,onShow:(p:number)=>void,atEnd?:boolean,noteTick?:number}){
 const[note,setNote]=useState(false)
 useEffect(()=>{if(!noteTick)return;setNote(true);const tm=setTimeout(()=>setNote(false),2500);return()=>clearTimeout(tm)},[noteTick])
 useEffect(()=>{if(!atEnd)setNote(false)},[atEnd])
 const back=<button className="iconbtn" onClick={()=>onGo(-1)} aria-label={t('Previous page')}>‹</button>
 const fwd=<button className="iconbtn" disabled={atEnd} onClick={()=>onGo(1)} aria-label={t('Next page')}>›</button>
 return <div className="pagedfoot">
  {rtl?fwd:back}
  <input type="range" min={1} max={Math.max(1,pages)} value={page+1} dir={rtl?'rtl':'ltr'} onChange={e=>onShow(Number(e.target.value)-1)} aria-label={t('Page')}/>
  <span className={'pagedfoot-no'+(note?' note':'')} role="status">{note?t('This is the last chapter for now.'):t('Page {n} of {total}',{n:page+1,total:pages})}</span>
  {rtl?back:fwd}
 </div>}

// ---- Scrolling by itself (a chapter that scrolls) -----------------------------------------
// At the chosen speed, until the end of the chapter, then on into the next one. Scrolling by
// hand, a key or a tap pauses it; the bar at the bottom starts it again, changes its speed or
// closes it.
const LINES=[8,11,15,20,26,33,41,50,60,72] // lines a minute (so the pace is the same whatever the text size)
const lineHeight=()=>{const el=document.querySelector('.readerpage .readercontent');if(!el)return 34;const cs=getComputedStyle(el),lh=parseFloat(cs.lineHeight);return lh>0?lh:(parseFloat(cs.fontSize)||20)*1.5}
/** The screen stays on (the phone would turn it off with nobody touching it). */
export const keepAwake=(on:boolean)=>{try{(window as any).novelReader?.keepAwake?.(on)?.catch?.(()=>{})}catch{}}
export function AutoScroll({chapterKey,speed,onSpeed,hasNext,onNext,onClose}:{chapterKey:string,speed:number,onSpeed:(n:number)=>void,hasNext:boolean,onNext:()=>void,onClose:()=>void}){
 const[paused,setPaused]=useState(false)
 const speedRef=useRef(speed);speedRef.current=speed
 useEffect(()=>{if(paused)return
  keepAwake(true)
  let raf=0,last=0,acc=0,ending:any=null,lh=lineHeight(),lhAt=0
  const step=(now:number)=>{raf=requestAnimationFrame(step);if(!last){last=now;return}const dt=Math.min(100,now-last);last=now
   const max=document.documentElement.scrollHeight-window.innerHeight
   if(window.scrollY>=max-2){if(!ending){ending=setTimeout(()=>{if(hasNext)onNext();else setPaused(true)},1500)}return}
   if(ending){clearTimeout(ending);ending=null} // (the chapter grew: a picture arrived)
   if(now-lhAt>1000){lh=lineHeight();lhAt=now}
   acc+=LINES[Math.max(0,Math.min(9,speedRef.current-1))]*lh/60*dt/1000
   if(acc>=1){const d=Math.floor(acc);acc-=d;window.scrollBy(0,d)}}
  raf=requestAnimationFrame(step)
  const mine=(e:Event)=>!!(e.target as HTMLElement)?.closest?.('.autoscroll-bar')
  const stop=(e:Event)=>{if(!mine(e))setPaused(true)}
  const onKey=(e:KeyboardEvent)=>{if(['ArrowUp','ArrowDown','PageUp','PageDown',' ','Home','End'].includes(e.key)&&!mine(e))setPaused(true)}
  const onDown=(e:MouseEvent)=>{if(e.target===document.documentElement)setPaused(true)} // (the page's scroll bar)
  window.addEventListener('wheel',stop,{passive:true});window.addEventListener('touchstart',stop,{passive:true});window.addEventListener('keydown',onKey);window.addEventListener('mousedown',onDown)
  return()=>{cancelAnimationFrame(raf);clearTimeout(ending);keepAwake(false);window.removeEventListener('wheel',stop);window.removeEventListener('touchstart',stop);window.removeEventListener('keydown',onKey);window.removeEventListener('mousedown',onDown)}},[paused,chapterKey,hasNext])
 return <div className="autoscroll-bar" role="toolbar" aria-label={t('Scrolling by itself')}>
  <button className="iconbtn" onClick={()=>setPaused(p=>!p)} aria-label={paused?t('Go on'):t('Pause')} title={paused?t('Go on'):t('Pause')}><Icon name={paused?'playsolid':'pause'}/></button>
  <button className="iconbtn" disabled={speed<=1} onClick={()=>onSpeed(speed-1)} aria-label={t('Slower')}>−</button>
  <span className="autoscroll-speed" aria-live="polite">{paused?t('Paused'):t('Speed {n}',{n:speed})}</span>
  <button className="iconbtn" disabled={speed>=10} onClick={()=>onSpeed(speed+1)} aria-label={t('Faster')}>+</button>
  <button className="iconbtn" onClick={onClose} aria-label={t('Stop scrolling by itself')}>×</button>
 </div>}

/** The phone's volume buttons turn the pages (or scroll a screen) while the reader is open, if asked. */
export function useVolumeKeys(on:boolean,go:(d:1|-1)=>void){
 const goRef=useRef(go);goRef.current=go
 useEffect(()=>{const P=(window as any).Capacitor?.Plugins?.Player;if(!P?.volumeKeys)return
  P.volumeKeys({on}).catch(()=>{})
  if(!on)return
  const onVol=(e:any)=>goRef.current(Number(e?.dir)>0?1:-1)
  window.addEventListener('nrVolume',onVol)
  return()=>{window.removeEventListener('nrVolume',onVol);P.volumeKeys({on:false}).catch(()=>{})}},[on])}
