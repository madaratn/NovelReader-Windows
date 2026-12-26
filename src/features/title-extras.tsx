// On a film's, a series' or an anime's page: its rating, year, length and cast, and its trailer,
// played here (lib/title-details.ts finds them). Nothing shows until something is found.
import{useEffect,useRef,useState}from'react'
import{t,getLang}from'../i18n'
import{Icon}from'../ui/common'
import{titleDetails,keptDetails,lengthText,type DetailsKind,type TitleDetails}from'../lib/title-details'
import{likeThis,likeKept}from'../lib/recommend'
import type{CatalogTitle}from'../lib/genre-catalog'
import{mediaNorm}from'../lib/media'
import{PosterRow}from'../ui/showcase'
import{kidsBlock}from'./parental'

/** The details of a title: what is kept at once, then what the catalogue answers. */
export function useTitleDetails(kind:DetailsKind|undefined,item:any):TitleDetails|null{
 const id=kind&&item?kind+':'+String(item.catalogId||'')+':'+String(item.name||item.title||'')+':'+String(item.year||''):''
 const[d,setD]=useState<TitleDetails|null>(()=>kind&&item?keptDetails(kind,item)??null:null)
 useEffect(()=>{if(!kind||!item){setD(null);return}let live=true;setD(keptDetails(kind,item)??null);titleDetails(kind,item).then(x=>{if(live)setD(x)},()=>{});return()=>{live=false}},[id])
 return d}

const rating=(n:number)=>{try{return new Intl.NumberFormat(getLang(),{minimumFractionDigits:1,maximumFractionDigits:1}).format(n)}catch{return n.toFixed(1)}}

/** "More like this", at the foot of a title's page: titles close to it (lib/recommend.ts), as a
 *  row of covers. One that is in the library opens from there; another is looked for on the
 *  sources. Nothing shows until something is found. */
export function MoreLikeThis({kind,item,library,onFind,onOpen}:{kind:DetailsKind,item:any,library:any[],onFind:(title:string)=>void,onOpen:(own:any)=>void}){
 const name=String(item?.name||item?.title||''),[list,setList]=useState<CatalogTitle[]>(()=>likeKept(kind,name)||[])
 useEffect(()=>{let live=true;const kept=likeKept(kind,name);setList(kept||[]);if(!name||kept)return;likeThis(kind,name).then(l=>{if(live)setList(l)},()=>{});return()=>{live=false}},[kind,name])
 const shown=list.filter(x=>!kidsBlock(x))
 const own=(x:CatalogTitle)=>{const names=[x.title,...x.alt].map(mediaNorm).filter(Boolean);return library.find(m=>names.includes(mediaNorm(m.name||m.title||'')))}
 return <PosterRow title={t('More like this')} items={shown.map(x=>({key:x.id,name:x.title,cover:x.cover,sub:own(x)?'✓ '+t('In your library'):[x.year,x.score?'★ '+rating(x.score):''].filter(Boolean).join(' · ')}))} onOpen={i=>{const mine=own(shown[i]);if(mine)onOpen(mine);else onFind(shown[i].title)}}/>}

export function TitleExtras({kind,item}:{kind:DetailsKind,item:any}){
 const d=useTitleDetails(kind,item),[trailer,setTrailer]=useState(false),btn=useRef<HTMLButtonElement>(null)
 if(!d)return null
 const facts=[d.year?String(d.year):'',lengthText(d.minutes)?(kind==='Movie'?lengthText(d.minutes):t('{n} per episode',{n:lengthText(d.minutes)})):''].filter(Boolean)
 const people=[d.cast.length?t('With {names}',{names:d.cast.join(', ')}):'',d.makers.length?(kind==='Anime'?t('Studio: {names}',{names:d.makers.join(', ')}):t('By {names}',{names:d.makers.join(', ')})):''].filter(Boolean)
 if(!d.rating&&!facts.length&&!people.length&&!d.trailer)return null
 return <section className="panel title-extras">
  <div className="te-row">
   {d.rating?<span className="te-rating" title={t('Rating on {site}',{site:d.from})}><span aria-hidden="true">★</span> <b>{rating(d.rating)}</b><small>{d.from==='AniList'?'/ 10 · AniList':'/ 10 · IMDb'}</small></span>:null}
   {facts.map(f=><span key={f} className="te-fact">{f}</span>)}
   {d.trailer?<button ref={btn} className="te-trailer" onClick={()=>setTrailer(true)}><Icon name="play" inline/>{t('Trailer')}</button>:null}
  </div>
  {people.length>0&&<p className="te-people">{people.join(' · ')}</p>}
  {trailer&&d.trailer&&<TrailerDialog id={d.trailer} title={String(item?.name||item?.title||'')} onClose={()=>{setTrailer(false);setTimeout(()=>btn.current?.focus(),0)}}/>}
 </section>}

/** The trailer, played by YouTube in a window over the page (Escape or the button closes it). */
export function TrailerDialog({id,title,onClose}:{id:string,title:string,onClose:()=>void}){
 const close=useRef<HTMLButtonElement>(null)
 useEffect(()=>{close.current?.focus();const k=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose()}};window.addEventListener('keydown',k,true);return()=>window.removeEventListener('keydown',k,true)},[])
 const origin=encodeURIComponent(location.origin.startsWith('http')?location.origin:'https://novelreader.app')
 const name=t('Trailer: {title}',{title})
 return <div className="trailer-backdrop" onClick={e=>{if(e.target===e.currentTarget)onClose()}}>
  <div className="trailer-box" role="dialog" aria-modal="true" aria-label={name}>
   <div className="trailer-head"><b>{name}</b><button ref={close} onClick={onClose}>{t('Close')}</button></div>
   <iframe src={'https://www.youtube-nocookie.com/embed/'+encodeURIComponent(id)+'?autoplay=1&rel=0&playsinline=1&origin='+origin} title={name} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>
  </div>
 </div>}

// The episodes' summaries come in English: shown in English, with a button to translate them
// into the app's language (Google Translate, like the chapters). Once asked, the summaries of
// every title are translated by themselves (epTranslate); kept per title.
const trKey=(id:string)=>'epTr:'+getLang()+':'+id
const hashOf=(s:string)=>{let h=0;for(let i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))|0;return String(h>>>0)}
const esc=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
const unesc=(s:string)=>{try{return new DOMParser().parseFromString(s,'text/html').documentElement.textContent||s}catch{return s}}
export function useSummaryTranslation(texts:(string|undefined)[]|null,id:string|undefined){
 const lang=getLang(),wanted=lang!=='en'&&!!texts&&texts.some(Boolean)&&!!id
 const read=()=>{try{return JSON.parse(localStorage.getItem(trKey(String(id)))||'{}')||{}}catch{return{}}}
 const[done,setDone]=useState<Record<string,string>>(()=>wanted?read():{})
 const[state,setState]=useState<'idle'|'busy'|'failed'>('idle')
 const[auto,setAuto]=useState(()=>localStorage.getItem('epTranslate')==='1')
 useEffect(()=>{if(wanted)setDone(read())},[id,lang])
 const missing=wanted?[...new Set((texts||[]).filter((x):x is string=>!!x&&!done[hashOf(x)]))]:[]
 const run=async()=>{if(!missing.length||state==='busy')return;setState('busy')
  // (Google is asked in its HTML mode, as for the chapters: the text goes escaped and comes back decoded.)
  try{const{translateTexts}=await import('../lib/translate-service');const list=missing.slice(0,120),out=await translateTexts({texts:list.map(esc),to:lang,from:'en'})
   const next={...read()};list.forEach((x,i)=>{const v=out[i]?unesc(String(out[i])).trim():'';if(v)next[hashOf(x)]=v});try{localStorage.setItem(trKey(String(id)),JSON.stringify(next))}catch{};setDone(next);setState('idle')}
  catch{setState('failed')}}
 useEffect(()=>{if(auto&&missing.length&&state==='idle')run()},[auto,id,missing.length])
 return{
  /** The summary in the app's language when it was translated, else as it came. */
  text:(x?:string)=>x?(done[hashOf(x)]||x):'',
  /** The line above the summaries: null when there is nothing to say. */
  offer:!wanted?null:state==='busy'?'busy':state==='failed'?'failed':missing.length&&!auto?'offer':null,
  translate:()=>{localStorage.setItem('epTranslate','1');setAuto(true);setState('idle')},
  original:()=>{localStorage.removeItem('epTranslate');setAuto(false)}}
}
