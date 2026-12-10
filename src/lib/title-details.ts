// More about a film, a series or an anime, for its page: the rating, the trailer, the year, the
// length, the cast, and for a series each episode's title, summary and picture.
//  - films and series: Cinemeta (IMDb's data), found by the title's IMDb id when the library
//    knows it (catalogId, lib/genre-enrich.ts), else by its name and year;
//  - anime: AniList (its score, trailer, studio), by its AniList id or its name.
// Kept a week on this device (a title not found: three days). Nothing personal is sent: the
// title's name or id, as for the genres.
import{findImdbId,anilistTurn,cleanTitle,bestMatch}from'./genre-enrich'
import{timeoutSignal}from'./genre-catalog'

export type DetailsKind='Anime'|'Series'|'Movie'
export type EpisodeInfo={title?:string,overview?:string,thumb?:string,aired?:string}
export type TitleDetails={from:'IMDb'|'AniList',id:string,rating?:number,year?:number,minutes?:number,cast:string[],makers:string[],trailer?:string,episodes:Record<string,EpisodeInfo>}
const KEY='titleDetails:',TTL=7*86400e3,MISS=3*86400e3,MAX_EPISODES=500
const yt=(v:any)=>/^[\w-]{11}$/.test(String(v||''))?String(v):undefined
const clip=(v:any,n:number)=>{const s=String(v||'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();return s.length>n?s.slice(0,n-1).replace(/\s+\S*$/,'')+'…':s}

// The title's own key, to keep what was found (by its catalogue id, or its name and year).
function keyOf(kind:DetailsKind,item:any){const id=String(item?.catalogId||'');if(/^(tt\d+|al:\d+)$/.test(id))return kind+':'+id;return kind+':'+cleanTitle(String(item?.name||item?.title||'')).full.toLowerCase()+':'+String(item?.year||'')}
function readKept(k:string):{at:number,d:TitleDetails|null}|null{try{const v=JSON.parse(localStorage.getItem(KEY+k)||'null');if(!v||typeof v.at!=='number')return null;if(Date.now()-v.at>(v.d?TTL:MISS))return null;return v}catch{return null}}
function keep(k:string,d:TitleDetails|null){try{localStorage.setItem(KEY+k,JSON.stringify({at:Date.now(),d}))}catch{
 // Full: the oldest kept details go first.
 try{const ks=Object.keys(localStorage).filter(x=>x.startsWith(KEY));ks.sort((a,b)=>{const t=(x:string)=>{try{return JSON.parse(localStorage.getItem(x)||'{}').at||0}catch{return 0}};return t(a)-t(b)});for(const x of ks.slice(0,Math.ceil(ks.length/2)))localStorage.removeItem(x);localStorage.setItem(KEY+k,JSON.stringify({at:Date.now(),d}))}catch{}}}

async function fromCinemeta(type:'movie'|'series',imdb:string):Promise<TitleDetails|null>{
 const r=await fetch(`https://v3-cinemeta.strem.io/meta/${type}/${encodeURIComponent(imdb)}.json`,{headers:{Accept:'application/json'},signal:timeoutSignal(20000)})
 if(r.status===404)return null
 if(!r.ok)throw Error('Cinemeta: HTTP '+r.status)
 const m=(await r.json())?.meta;if(!m||!m.name)return null
 const episodes:Record<string,EpisodeInfo>={}
 for(const v of(Array.isArray(m.videos)?m.videos:[]).slice(0,MAX_EPISODES)){
  const s=Number(v?.season),e=Number(v?.episode??v?.number);if(!Number.isFinite(s)||!Number.isFinite(e))continue
  const info:EpisodeInfo={title:clip(v.name||v.title,120)||undefined,overview:clip(v.overview||v.description,420)||undefined,thumb:/^https:\/\//.test(String(v.thumbnail||''))?String(v.thumbnail):undefined,aired:/^\d{4}-\d\d-\d\d/.test(String(v.released||''))?String(v.released).slice(0,10):undefined}
  if(info.overview||info.thumb||info.title)episodes[s+':'+e]=info}
 const minutes=parseInt(String(m.runtime||'').match(/(\d+)\s*min/i)?.[1]||'',10)||undefined
 const trailer=yt((Array.isArray(m.trailers)?m.trailers:[]).find((x:any)=>/trailer/i.test(String(x?.type||'')))?.source)||yt(m.trailerStreams?.[0]?.ytId)||yt(m.trailers?.[0]?.source)
 return{from:'IMDb',id:imdb,rating:Number(m.imdbRating)||undefined,year:parseInt(String(m.year||m.releaseInfo||''),10)||undefined,minutes,cast:(Array.isArray(m.cast)?m.cast:[]).slice(0,4).map(String),makers:(Array.isArray(m.director)?m.director:[]).slice(0,2).map(String),trailer,episodes}
}

async function fromAniList(item:any):Promise<TitleDetails|null>{
 const fields='id averageScore seasonYear duration trailer{id site} studios(isMain:true){nodes{name}}'
 let id=Number(String(item?.catalogId||'').replace(/^al:/,''))||0,media:any=null
 await anilistTurn()
 if(id){const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({query:`query($id:Int){Media(id:$id,type:ANIME){${fields}}}`,variables:{id}}),signal:timeoutSignal(20000)});if(!r.ok)throw Error('AniList: HTTP '+r.status);media=(await r.json())?.data?.Media}
 else{
  const c=cleanTitle(String(item?.name||item?.title||''));if(!c.full)return null
  const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({query:`query($s:String){Page(perPage:8){media(type:ANIME,search:$s,isAdult:false){${fields} title{romaji english} synonyms}}}`,variables:{s:c.title}}),signal:timeoutSignal(20000)})
  if(!r.ok)throw Error('AniList: HTTP '+r.status)
  const list:{m:any,names:string[],year?:number}[]=((await r.json())?.data?.Page?.media||[]).map((m:any)=>({m,names:[m.title?.english,m.title?.romaji,...(m.synonyms||[])].filter(Boolean).map(String),year:Number(m.seasonYear)||undefined}))
  media=bestMatch(list,c.title,c.year)?.m||null}
 if(!media)return null
 const tr=media.trailer?.site==='youtube'?yt(media.trailer.id):undefined
 return{from:'AniList',id:'al:'+media.id,rating:media.averageScore?Math.round(Number(media.averageScore))/10:undefined,year:Number(media.seasonYear)||undefined,minutes:Number(media.duration)||undefined,cast:[],makers:(media.studios?.nodes||[]).slice(0,2).map((x:any)=>String(x.name||'')).filter(Boolean),trailer:tr,episodes:{}}
}

const running=new Map<string,Promise<TitleDetails|null>>()
/** The details of a title (kept a week), or null when no catalogue knows it. */
export function titleDetails(kind:DetailsKind,item:any):Promise<TitleDetails|null>{
 if(!item||!(item.name||item.title))return Promise.resolve(null)
 const k=keyOf(kind,item),kept=readKept(k);if(kept)return Promise.resolve(kept.d)
 let p=running.get(k)
 if(!p){p=(async()=>{
   let d:TitleDetails|null
   if(kind==='Anime')d=await fromAniList(item)
   else{const type=kind==='Movie'?'movie':'series',cat=String(item?.catalogId||''),imdb=/^tt\d+$/.test(cat)?cat:await findImdbId(type,item);d=imdb?await fromCinemeta(type,imdb):null}
   keep(k,d);return d})().finally(()=>running.delete(k))
  running.set(k,p)}
 return p}
/** What was already found for this title (no request), or undefined. */
export function keptDetails(kind:DetailsKind,item:any):TitleDetails|null|undefined{const v=item&&(item.name||item.title)?readKept(keyOf(kind,item)):null;return v?v.d:undefined}

/** An episode of the source matched with the catalogue's: by its season and number, or, for a
 *  source that counts the episodes from the first one on, by its place when the counts agree. */
export function episodeInfoOf(d:TitleDetails|null|undefined,season:number,number:number,place:number,total:number):EpisodeInfo|null{
 if(!d)return null
 const direct=d.episodes[(season||1)+':'+number];if(direct)return direct
 const all=Object.entries(d.episodes).filter(([k])=>!k.startsWith('0:')).map(([k,v])=>{const[s,e]=k.split(':').map(Number);return{s,e,v}}).sort((a,b)=>a.s-b.s||a.e-b.e)
 return all.length===total&&place>=0&&place<all.length?all[place].v:null}
/** "2 h 01" / "45 min". */
export const lengthText=(min?:number)=>!min?'':min>=60?Math.floor(min/60)+' h '+String(min%60).padStart(2,'0'):min+' min'
