// Intro, credits and recap times for anime episodes whose source does not mark them, from
// AniSkip (api.aniskip.com: times sent in by the people who watch, used by many players).
// AniSkip knows an anime by its MyAnimeList number: it is found on AniList from the title
// (kept 30 days), and only when AniList knows this very title (same season, same sequel
// number) and the episode exists there. The times are asked for the episode and its length
// (AniSkip leaves out those sent for another cut of it) and kept for this session.
import{titleInfo,matchScore}from'./title-match'

export type SkipTime={start:number,end:number,name:string,type:'Opening'|'Ending'|'Recap',from:'aniskip'}

const KEY='malIds',TTL=30*24*3600e3
type Hit={at:number,mal:number,episodes:number}
const read=():Record<string,Hit>=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}')||{}}catch{return{}}}
const write=(c:Record<string,Hit>)=>{try{const now=Date.now();for(const k of Object.keys(c))if(now-c[k].at>TTL)delete c[k];localStorage.setItem(KEY,JSON.stringify(c))}catch{}}
const asked=new Map<string,Promise<Hit>>(),times=new Map<string,Promise<SkipTime[]>>()

// The MyAnimeList number of an anime (0: not found, or not surely this one).
export function malIdFor(title:string,year?:number):Promise<Hit>{
 const k=String(title||'').trim().toLowerCase()+'|'+(year||'')
 const c=read()[k];if(c&&Date.now()-c.at<TTL)return Promise.resolve(c)
 const p=asked.get(k);if(p)return p
 const q=(async():Promise<Hit>=>{
  const query='query($s:String){Media(search:$s,type:ANIME,sort:SEARCH_MATCH){idMal episodes seasonYear title{romaji english native} synonyms}}'
  const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({query,variables:{s:title}})})
  if(!r.ok)throw Error('AniList HTTP '+r.status) // (not kept: tried again next time)
  const m=(await r.json())?.data?.Media
  const names=[m?.title?.english,m?.title?.romaji,m?.title?.native,...(m?.synonyms||[])].filter(Boolean).map(String)
  const mine=titleInfo(title,year)
  const same=!!m?.idMal&&names.some(n=>matchScore(mine,titleInfo(n))>=70)&&(!year||!m.seasonYear||Math.abs(Number(m.seasonYear)-year)<=1)
  const hit={at:Date.now(),mal:same?Number(m.idMal):0,episodes:same?Number(m.episodes)||0:0}
  const all=read();all[k]=hit;write(all);return hit})()
 asked.set(k,q);q.catch(()=>{}).finally(()=>asked.delete(k))
 return q}

const TYPE:Record<string,{type:SkipTime['type'],name:string}>={op:{type:'Opening',name:'Intro'},'mixed-op':{type:'Opening',name:'Intro'},ed:{type:'Ending',name:'Credits'},'mixed-ed':{type:'Ending',name:'Credits'},recap:{type:'Recap',name:'Recap'}}

/** The times of one episode (none when AniSkip does not know it). length: the video's, in seconds. */
export function aniSkipTimes(title:string,episode:number,length:number,year?:number):Promise<SkipTime[]>{
 if(!title||!(episode>0)||!(length>60))return Promise.resolve([])
 const k=title+'|'+(year||'')+'|'+episode+'|'+Math.round(length/5)
 const hit=times.get(k);if(hit)return hit
 const p=(async()=>{
  const m=await malIdFor(title,year)
  if(!m.mal||(m.episodes&&episode>m.episodes))return[]
  const r=await fetch('https://api.aniskip.com/v2/skip-times/'+m.mal+'/'+Math.floor(episode)+'?types[]=op&types[]=ed&types[]=mixed-op&types[]=mixed-ed&types[]=recap&episodeLength='+Math.round(length),{headers:{Accept:'application/json'}})
  if(r.status===404)return[] // (AniSkip says "not found" this way)
  if(!r.ok)throw Error('AniSkip HTTP '+r.status)
  const j=await r.json()
  const out:SkipTime[]=[]
  for(const x of Array.isArray(j?.results)?j.results:[]){
   const t=TYPE[String(x?.skipType||'')],s=Number(x?.interval?.startTime),e=Math.min(Number(x?.interval?.endTime),length)
   if(!t||!Number.isFinite(s)||!Number.isFinite(e)||e-s<5||s<0)continue
   // One of each kind (AniSkip may send a mixed and a plain one).
   if(out.some(o=>o.type===t.type))continue
   out.push({start:s,end:e,name:t.name,type:t.type,from:'aniskip'})
  }
  return out.sort((a,b)=>a.start-b.start)})()
 times.set(k,p);p.catch(()=>times.delete(k))
 return p}
