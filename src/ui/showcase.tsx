// What a Discover page opens on (videos; manga): a title in the spotlight, with its cover for
// decor, and rows of covers that scroll sideways, in the manner of the big streaming sites. The
// words never sit on a picture: the spotlight's text has its own plain ground beside the art, so
// it reads the same whatever the cover.
import React,{useEffect,useRef,useState}from'react'
import{t}from'../i18n'
import{Cover}from'./common'
import{hueOf}from'../lib/util'

export type Shown={key:string,name:string,cover?:string,sub?:string}

/** A cover on a glow of its own colours (without a cover, or with one that does not load, the
 *  colours its name gives). Decoration: it is beside the words, never under them. */
export function SpotArt({src,name,className}:{src?:string,name:string,className:string}){
 const[bad,setBad]=useState('')
 const art=src&&bad!==src?src:'',h=hueOf(name)
 return <div className={'spot-art '+className} aria-hidden="true" style={{background:`linear-gradient(115deg,hsl(${h} 52% 34%),hsl(${(h+48)%360} 55% 24%))`}}>
  {art&&<img className="spot-glow" src={art} alt="" referrerPolicy="no-referrer" decoding="async" draggable={false} onError={()=>setBad(art)}/>}
  <div className="spot-poster"><Cover src={art||undefined} name={name}/></div>
 </div>}

/** A title in the spotlight (the first of `items`; the arrows show the next ones, by hand: nothing
 *  moves by itself). `actions`: its buttons, by its place in `items`. */
export function Billboard({items,kicker,actions}:{items:Shown[],kicker:string,actions:(i:number)=>React.ReactNode}){
 const n=items.length,[at,setAt]=useState(0),i=Math.min(at,Math.max(0,n-1)),it=items[i]
 if(!it)return null
 return <section className="billboard" aria-label={t('In the spotlight')}>
  <div className="billboard-text">
   <span className="media-kicker">{kicker}</span>
   <h2 title={it.name}>{it.name}</h2>
   {it.sub&&<p>{it.sub}</p>}
   <div className="resultactions billboard-actions">{actions(i)}</div>
   {n>1&&<div className="billboard-nav" role="group" aria-label={t('Titles in the spotlight')}>
    <button type="button" className="iconbtn" aria-label={t('Previous title')} onClick={()=>setAt((i+n-1)%n)}>‹</button>
    <span aria-live="polite">{i+1} / {n}</span>
    <button type="button" className="iconbtn" aria-label={t('Next title')} onClick={()=>setAt((i+1)%n)}>›</button>
   </div>}
  </div>
  <SpotArt className="billboard-art" key={it.key} src={it.cover} name={it.name}/>
 </section>}

/** A row of covers that scrolls sideways: by the arrows, the wheel or a finger, or by going
 *  through it with Tab. `loading`: its place is kept (the shapes of the covers that are coming,
 *  with a second line under the names when `subs` says the titles will have one), so that what
 *  is under it does not move when they arrive; an empty row that is not loading shows nothing. */
export function PosterRow({title,items,onOpen,onMore,loading,subs}:{title:string,items:Shown[],onOpen:(i:number)=>void,onMore?:()=>void,loading?:boolean,subs?:boolean}){
 const track=useRef<HTMLDivElement>(null),[edge,setEdge]=useState({left:false,right:false})
 const look=()=>{const el=track.current;if(!el)return;const left=el.scrollLeft>4,right=el.scrollLeft<el.scrollWidth-el.clientWidth-4;setEdge(e=>e.left===left&&e.right===right?e:{left,right})}
 useEffect(()=>{look();window.addEventListener('resize',look);return()=>window.removeEventListener('resize',look)},[items.length])
 const by=(d:number)=>{const el=track.current;if(!el)return;el.scrollBy({left:d*Math.max(160,el.clientWidth*0.85),behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}
 if(!items.length&&!loading)return null
 if(!items.length)return <section className="posterrow" aria-label={title} aria-busy="true">
  <div className="posterrow-head"><h2>{title}</h2>{onMore&&<button type="button" className="linkbtn posterrow-more-coming" disabled tabIndex={-1} aria-hidden="true">{t('See all')}</button>}</div>
  <div className="posterrow-wrap"><div className="posterrow-track posterrow-coming" aria-hidden="true">{Array.from({length:10},(_,i)=><div className="row-card" key={i}><div className="row-coming"><div className="skeleton row-coming-cover"/><span className="row-card-name"><span className="skeleton row-coming-name"/></span>{subs&&<small>&nbsp;</small>}</div></div>)}</div></div>
 </section>
 return <section className="posterrow" aria-label={title}>
  <div className="posterrow-head"><h2>{title}</h2>{onMore&&<button type="button" className="linkbtn" onClick={onMore}>{t('See all')}</button>}</div>
  <div className="posterrow-wrap">
   {edge.left&&<button type="button" className="posterrow-arrow left" aria-label={t('Earlier in the row')} onClick={()=>by(-1)}>‹</button>}
   <div className="posterrow-track" ref={track} onScroll={look} role="list">{items.map((it,i)=><div role="listitem" className="row-card" key={it.key}>
    <button type="button" onClick={()=>onOpen(i)}><Cover src={it.cover} name={it.name}/><span className="row-card-name">{it.name}</span>{it.sub&&<small>{it.sub}</small>}</button>
   </div>)}</div>
   {edge.right&&<button type="button" className="posterrow-arrow right" aria-label={t('Further in the row')} onClick={()=>by(1)}>›</button>}
  </div>
 </section>}
