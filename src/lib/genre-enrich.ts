// Genres of library titles from public catalogues, so every film, series and anime can be
// classified even when its source gives no genre, or only its own words:
//  - films and series: Cinemeta (IMDb's genres), the title found by its name and year; those
//    on Wikidata's superhero lists (genre-catalog.ts superheroTitles) are also "Superhero";
//  - anime: AniList (its genres, and "Superhero" when its Superhero tag is strong).
// The result is kept on the title (catalogGenres, catalogId); a title is looked up once, again
// after 30 days when nothing matched. Names are compared as when looking for a title on
// another source (title-match.ts): same words, same sequel, same year when known; a name with
// a subtitle more ("Frieren" / "Frieren: Beyond Journey's End") counts only as the catalogue's
// first answer. A wrong match would put a title in the wrong genre.
import{cinemetaMeta,superheroTitles,timeoutSignal}from'./genre-catalog'
import{canonicalGenres,isCanonGenre}from'./genres'
import{titleInfo,matchScore}from'./title-match'

export type MediaKindName='Anime'|'Series'|'Movie'
export const RETRY_AFTER=30*86400e3
// A catalogue that asks to wait (HTTP 429): the lookups stop, the title is tried again later.
export class CatalogBusy extends Error{constructor(name:string){super(name+': too many requests');this.name='CatalogBusy'}}

const QUALITY=/\b(480p|720p|1080p|2160p|4k|uhd|hdr|hdrip|web-?dl|web-?rip|bluray|blu-ray|brrip|dvdrip|hdtv|hdcam|camrip|x264|x265|h\.?26[45]|hevc|10bit|aac|ddp?5\.1|hindi|english|tamil|telugu|malayalam|kannada|bengali|dual audio|multi audio|dubbed|dub|subbed|sub|org|esubs?|vostfr|vf|vff|truefrench|french|multi)\b/gi
// A season is not another title (all seasons have the same genres); a part or a sequel is.
const SEASON=/\b(season|saison|temporada|staffel|cour)\s*\d+\b|\b\d+(st|nd|rd|th)\s+season\b|\bS\d{1,2}(E\d{1,3})?\b/gi

// A source's title as a catalogue's search knows it: without brackets, quality, languages,
// season. The year, in brackets ("(2019)") or after the title ("… 2019 1080p"), is returned
// apart; `full` keeps a number that may belong to the name ("1917", "Blade Runner 2049").
export function cleanTitle(name:string):{title:string,year?:number,full:string}{
 const raw=String(name||''),inBrackets=/[(\[]\s*((?:19|20)\d{2})\s*[)\]]/.exec(raw)
 const full=raw.replace(/[\[(][^\])]*[\])]/g,' ').replace(QUALITY,' ').replace(SEASON,' ').replace(/[._]+/g,' ').replace(/\s+/g,' ').trim().replace(/\s*[-–|:]+$/,'').trim()
 if(inBrackets)return{title:full,year:Number(inBrackets[1]),full}
 const m=/^(.*\S)\s+((?:19|20)\d{2})$/.exec(full)
 if(m&&Number(m[2])<=new Date().getFullYear()+1)return{title:m[1],year:Number(m[2]),full}
 return{title:full,full}
}

// The catalogue entries that may be this title, the likeliest first, by the score of
// title-match.ts among their names: the same words and year (105), the same words (97 to 100:
// a namesake with no year is not likelier than the famous one with its year), or a subtitle on
// one side (67 to 75) for the catalogue's first entry only. `tier`: 3, 2, 1 for these; entries
// of the same tier keep the catalogue's order.
export function rankMatches<T extends{names:string[],year?:number}>(list:T[],title:string,year?:number):{c:T,tier:number}[]{
 const want=titleInfo(title,year);if(!want.words.length)return[]
 return list.map((c,i)=>{const s=Math.max(0,...c.names.map(n=>matchScore(want,titleInfo(n,c.year))));return{c,i,tier:s>=105?3:s>=97?2:s>=67&&i===0?1:0}}).filter(x=>x.tier>0).sort((a,b)=>b.tier-a.tier||a.i-b.i).map(({c,tier})=>({c,tier}))
}
export const bestMatch=<T extends{names:string[],year?:number}>(list:T[],title:string,year?:number):T|null=>rankMatches(list,title,year)[0]?.c||null

type Found={id:string,names:string[],year?:number}
async function cinemetaSearch(kind:'movie'|'series',q:string):Promise<Found[]>{
 const r=await fetch(`https://v3-cinemeta.strem.io/catalog/${kind}/top/search=${encodeURIComponent(q)}.json`,{headers:{Accept:'application/json'},signal:timeoutSignal(20000)})
 if(r.status===429)throw new CatalogBusy('Cinemeta')
 if(!r.ok)throw Error('Cinemeta: HTTP '+r.status)
 const j=await r.json()
 return(j?.metas||[]).map((m:any)=>({id:String(m.imdb_id||m.id||''),names:[String(m.name||'')],year:parseInt(String(m.releaseInfo||m.year||''),10)||undefined})).filter((m:Found)=>/^tt\d+$/.test(m.id))
}
/** A film's or a series' IMDb id from its name and year (the catalogue's best match), or null. */
export async function findImdbId(kind:'movie'|'series',item:any):Promise<string|null>{
 const c=cleanTitle(String(item?.name||item?.title||''));if(!c.full)return null
 const year=c.year||(parseInt(String(item?.year||''),10)||undefined)
 let ranked=rankMatches(await cinemetaSearch(kind,c.title),c.title,year)
 if(!ranked.length&&c.full!==c.title)ranked=rankMatches(await cinemetaSearch(kind,c.full),c.full)
 return ranked[0]?.c.id||null
}
async function cinemetaGenres(kind:'movie'|'series',item:any){
 const c=cleanTitle(String(item?.name||item?.title||''));if(!c.full)return null
 // First the superhero list (kept a week): when Wikidata cannot be reached, the title is
 // tried again later rather than classified without it.
 const heroes=await superheroTitles(kind)
 const year=c.year||(parseInt(String(item?.year||''),10)||undefined)
 let ranked=rankMatches(await cinemetaSearch(kind,c.title),c.title,year)
 if(!ranked.length&&c.full!==c.title)ranked=rankMatches(await cinemetaSearch(kind,c.full),c.full)
 if(!ranked.length)return null
 // The same name for several titles ("Daredevil": the 2015 series, "The Daredevil"…): the best
 // known one, which has a page, genres, a rating, and is on the superhero list when it is one.
 const tied=ranked.filter(x=>x.tier===ranked[0].tier).slice(0,4).map(x=>x.c)
 const metas=await Promise.all(tied.map(x=>cinemetaMeta(kind,x.id)))
 const known=(i:number)=>{const m=metas[i];return m?.title?(m.genres.length?2:0)+(m.score?1:0)+(heroes.some(h=>h.imdb===tied[i].id)?1:0):-1}
 let best=0;for(let i=1;i<tied.length;i++)if(known(i)>known(best))best=i
 const hit=tied[best],meta=metas[best];if(known(best)<0||!meta)return null
 const genres=canonicalGenres(meta.genres).filter(isCanonGenre)
 if(heroes.some(h=>h.imdb===hit.id))genres.unshift('Superhero')
 return{catalogGenres:[...new Set(genres)],catalogId:hit.id}
}

// AniList allows few requests a minute: the lookups of the library go one by one, a little
// apart, so Discover (same catalogue) keeps working meanwhile.
export const ANILIST_GAP=2200
let anilistNext=0
export async function anilistTurn(){const now=Date.now(),at=Math.max(now,anilistNext);anilistNext=at+ANILIST_GAP;if(at>now)await new Promise(r=>setTimeout(r,at-now))}
async function anilistGenres(item:any){
 const c=cleanTitle(String(item?.name||item?.title||''));if(!c.full)return null
 await anilistTurn()
 const query='query($s:String){Page(perPage:8){media(type:ANIME,search:$s,isAdult:false){id title{romaji english native} synonyms seasonYear genres tags{name rank}}}}'
 const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({query,variables:{s:c.title}}),signal:timeoutSignal(20000)})
 if(r.status===429)throw new CatalogBusy('AniList')
 if(!r.ok)throw Error('AniList: HTTP '+r.status)
 const list:{m:any,names:string[],year?:number}[]=((await r.json())?.data?.Page?.media||[]).map((m:any)=>({m,names:[m.title?.english,m.title?.romaji,...(m.synonyms||[])].filter(Boolean).map(String),year:Number(m.seasonYear)||undefined}))
 const hit=bestMatch(list,c.title,c.year)||(c.full!==c.title?bestMatch(list,c.full):null)
 if(!hit)return null
 const genres=canonicalGenres(hit.m.genres||[]).filter(isCanonGenre)
 if((hit.m.tags||[]).some((t:any)=>t?.name==='Superhero'&&Number(t?.rank)>=60))genres.unshift('Superhero')
 return{catalogGenres:[...new Set(genres)],catalogId:'al:'+hit.m.id}
}

// One title's catalogue genres; null when no catalogue entry is this title. Throws when the
// catalogue could not answer (CatalogBusy when it asks to wait).
export function catalogGenresOf(kind:MediaKindName,item:any):Promise<{catalogGenres:string[],catalogId:string}|null>{
 return kind==='Anime'?anilistGenres(item):cinemetaGenres(kind==='Series'?'series':'movie',item)
}
export const needsCatalogGenres=(x:any,now=Date.now())=>!Array.isArray(x?.catalogGenres)&&now-(Number(x?.catalogTried)||0)>RETRY_AFTER&&!!(x?.name||x?.title)
