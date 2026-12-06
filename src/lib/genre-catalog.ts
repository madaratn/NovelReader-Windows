// Browsing by genre (Discover › Genres) for videos. The video sources cannot be
// asked for a genre, so the lists come from public catalogues, and a title is then
// looked for on your sources:
//  - anime: AniList (popular titles of a genre),
//  - series and movies: Cinemeta, Stremio's public catalogue (IMDb data).
export type CatalogKind='Anime'|'Series'|'Movie'
export type CatalogTitle={id:string,title:string,alt:string[],year?:number,cover:string,score?:number,genres:string[]}

// "Superhero" is no catalogue's genre: AniList has it as a tag, and films and series come from
// Wikidata's superhero lists (superheroTitles below).
export const ANIME_GENRES=['Superhero','Action','Adventure','Comedy','Drama','Fantasy','Horror','Mahou Shoujo','Mecha','Music','Mystery','Psychological','Romance','Sci-Fi','Slice of Life','Sports','Supernatural','Thriller']
const COMMON=['Superhero','Action','Adventure','Animation','Biography','Comedy','Crime','Documentary','Drama','Family','Fantasy','History','Horror','Mystery','Romance','Sci-Fi','Sport','Thriller','War','Western']
export const MOVIE_GENRES=COMMON
export const SERIES_GENRES=[...COMMON,'Reality-TV','Talk-Show','Game-Show']
export const genresFor=(k:CatalogKind)=>k==='Anime'?ANIME_GENRES:k==='Series'?SERIES_GENRES:MOVIE_GENRES

const PER_PAGE=30
const cache=new Map<string,CatalogTitle[]>()

async function anilist(genre:string,page:number):Promise<CatalogTitle[]>{
 const query=`query($g:String,$p:Int){Page(page:$p,perPage:${PER_PAGE}){media(type:ANIME,${genre==='Superhero'?'tag_in:[$g],minimumTagRank:60':'genre:$g'},sort:POPULARITY_DESC,isAdult:false){id title{romaji english native} synonyms seasonYear coverImage{large} averageScore genres}}}`
 const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({query,variables:{g:genre,p:page}})})
 if(!r.ok)throw Error('AniList: HTTP '+r.status)
 const j=await r.json(),list=j?.data?.Page?.media||[]
 return list.map((m:any)=>({id:'al:'+m.id,title:m.title?.english||m.title?.romaji||'',alt:[m.title?.romaji,m.title?.english,...(m.synonyms||[])].filter(Boolean),year:m.seasonYear||undefined,cover:m.coverImage?.large||'',score:m.averageScore?m.averageScore/10:undefined,genres:m.genres||[]})).filter((x:CatalogTitle)=>x.title)}

async function cinemeta(kind:'movie'|'series',genre:string,page:number):Promise<CatalogTitle[]>{
 // Cinemeta pages hold 100 titles: page n of 30 is a slice of the matching one.
 const skip=Math.floor((page-1)*PER_PAGE/100)*100,url=`https://v3-cinemeta.strem.io/catalog/${kind}/top/genre=${encodeURIComponent(genre)}${skip?'&skip='+skip:''}.json`
 let all=cache.get(url)
 if(!all){const r=await fetch(url,{headers:{Accept:'application/json'}});if(!r.ok)throw Error('Cinemeta: HTTP '+r.status);const j=await r.json()
  all=(j?.metas||[]).map((m:any)=>({id:String(m.imdb_id||m.id||''),title:String(m.name||''),alt:[],year:parseInt(String(m.releaseInfo||m.year||''),10)||undefined,cover:String(m.poster||''),score:Number(m.imdbRating)||undefined,genres:Array.isArray(m.genres)?m.genres:(Array.isArray(m.genre)?m.genre:[])})).filter((x:CatalogTitle)=>x.title)
  cache.set(url,all!)}
 const from=((page-1)*PER_PAGE)%100
 return all!.slice(from,from+PER_PAGE)}

export async function catalogByGenre(kind:CatalogKind,genre:string,page=1):Promise<CatalogTitle[]>{
 const key=kind+'|'+genre+'|'+page;const hit=cache.get(key);if(hit)return hit
 const list=kind==='Anime'?await anilist(genre,page):genre==='Superhero'?await superheroPage(kind==='Series'?'series':'movie',page):await cinemeta(kind==='Series'?'series':'movie',genre,page)
 cache.set(key,list);return list}

// ---- Superhero films and series ------------------------------------------------------------
// Wikidata lists them (genre "superhero film" Q1535153, "superhero television series"
// Q141622854) with their IMDb id, the most linked (best known) first; the query takes a few
// seconds, so the list is kept a week on the device. Cinemeta then gives each title's poster,
// year and rating.
const WIKIDATA='https://query.wikidata.org/sparql?format=json&query='
// A request that gives up after `ms` (a catalogue that does not answer must not hold a list).
export function timeoutSignal(ms:number):AbortSignal{const a=new AbortController();setTimeout(()=>a.abort(),ms);return a.signal}
const SPARQL={
 movie:'SELECT ?imdb (SAMPLE(?l) AS ?label) (MIN(YEAR(?d)) AS ?year) (MAX(?sl) AS ?links) WHERE { ?f wdt:P31/wdt:P279* wd:Q11424; wdt:P136/wdt:P279* wd:Q1535153; wdt:P345 ?imdb; wikibase:sitelinks ?sl. OPTIONAL{?f wdt:P577 ?d} ?f rdfs:label ?l FILTER(LANG(?l)="en") } GROUP BY ?imdb ORDER BY DESC(?links) LIMIT 600',
 series:'SELECT ?imdb (SAMPLE(?l) AS ?label) (MIN(YEAR(?d)) AS ?year) (MAX(?sl) AS ?links) WHERE { VALUES ?genre { wd:Q141622854 wd:Q1535153 } ?f wdt:P31/wdt:P279* wd:Q5398426; wdt:P136 ?genre; wdt:P345 ?imdb; wikibase:sitelinks ?sl. OPTIONAL{?f wdt:P580 ?d} ?f rdfs:label ?l FILTER(LANG(?l)="en") } GROUP BY ?imdb ORDER BY DESC(?links) LIMIT 400',
}
export type HeroTitle={imdb:string,title:string,year?:number}
const heroLists=new Map<string,Promise<HeroTitle[]>>()
export function superheroTitles(kind:'movie'|'series'):Promise<HeroTitle[]>{
 let p=heroLists.get(kind)
 if(!p){
  p=(async()=>{
   const key='superheroList:'+kind
   try{const s=JSON.parse(localStorage.getItem(key)||'null');if(s&&Date.now()-s.at<7*86400e3&&Array.isArray(s.items)&&s.items.length)return s.items as HeroTitle[]}catch{}
   const r=await fetch(WIKIDATA+encodeURIComponent(SPARQL[kind]),{headers:{Accept:'application/sparql-results+json'},signal:timeoutSignal(60000)})
   if(!r.ok)throw Error('Wikidata: HTTP '+r.status)
   const j=await r.json()
   const items:HeroTitle[]=(j?.results?.bindings||[]).map((b:any)=>({imdb:String(b.imdb?.value||''),title:String(b.label?.value||''),year:parseInt(String(b.year?.value||''),10)||undefined})).filter((x:HeroTitle)=>/^tt\d+$/.test(x.imdb))
   try{localStorage.setItem(key,JSON.stringify({at:Date.now(),items}))}catch{}
   return items})()
  heroLists.set(kind,p);p.catch(()=>heroLists.delete(kind))}
 return p}
// A title's details on Cinemeta, by IMDb id (kept while the app runs): null when Cinemeta has
// no such title; throws when it could not be reached (then asked again next time).
const metas=new Map<string,Promise<CatalogTitle|null>>()
export function cinemetaMeta(kind:'movie'|'series',imdb:string):Promise<CatalogTitle|null>{
 const k=kind+':'+imdb;let p=metas.get(k)
 if(!p){p=fetch(`https://v3-cinemeta.strem.io/meta/${kind}/${encodeURIComponent(imdb)}.json`,{headers:{Accept:'application/json'},signal:timeoutSignal(20000)}).then(r=>{if(r.status===404)return null;if(!r.ok)throw Error('Cinemeta: HTTP '+r.status);return r.json()}).then((j:any)=>{const m=j?.meta;if(!m)return null
   return{id:imdb,title:String(m.name||''),alt:[],year:parseInt(String(m.year||m.releaseInfo||''),10)||undefined,cover:String(m.poster||''),score:Number(m.imdbRating)||undefined,genres:Array.isArray(m.genres)?m.genres.map(String):[]}})
  metas.set(k,p);p.catch(()=>metas.delete(k))}
 return p}
async function mapLimit<T,R>(list:T[],n:number,fn:(x:T)=>Promise<R>):Promise<R[]>{const out:R[]=new Array(list.length);let i=0;await Promise.all(Array.from({length:Math.min(n,list.length)},async()=>{while(i<list.length){const k=i++;out[k]=await fn(list[k])}}));return out}
async function superheroPage(kind:'movie'|'series',page:number):Promise<CatalogTitle[]>{
 const items=(await superheroTitles(kind)).slice((page-1)*PER_PAGE,page*PER_PAGE)
 const got=await mapLimit(items,6,x=>cinemetaMeta(kind,x.imdb).catch(()=>null).then(m=>m?.title?m:(x.title?{id:x.imdb,title:x.title,alt:[],year:x.year,cover:'',genres:[]}as CatalogTitle:null)))
 return got.filter(Boolean).map(m=>({...m!,genres:['Superhero',...m!.genres.filter(g=>g!=='Superhero')]}))}
