// Which video sources belong to Anime, Series and Movies, and whether a title
// from a source that has both is a movie or a series.
// Order of decision: the user's choice (Video sources page) > the known list
// below > the source name > all three (unknown sources stay visible everywhere).
export type VideoSection='anime'|'series'|'movies'
export const SECTIONS:VideoSection[]=['anime','series','movies']
const BOTH:VideoSection[]=['series','movies']

// Known sources (name without the "Aniyomi: " prefix, lower case, letters and digits only).
const KNOWN:Record<string,VideoSection[]>={
 // movies and series
 moviesmod:BOTH,uhdmovies:BOTH,castletv:BOTH,'4khdhub':BOTH,fboxtv:BOTH,movies2watch:BOTH,watchroo:BOTH,moviebox:BOTH,netmirror:BOTH,netmovie:BOTH,movix:BOTH,nepu:BOTH,
 cinemacity:BOTH,cinemaos:BOTH,flixer:BOTH,flixhub:BOTH,vegamovies:BOTH,zinkmovies:BOTH,gnula:BOTH,lamovie:BOTH,hexawatch:BOTH,mapple:BOTH,cinejoy:BOTH,
 streamingcommunity:BOTH,streamingunity:BOTH,torrentio:BOTH,torrentiotorrentdebrid:BOTH,empirestreaming:BOTH,wiflix:BOTH,hds:BOTH,movy:BOTH,stremio:BOTH,jellyfin:['anime','series','movies'],
 vidbox:BOTH,bingr:BOTH,moviewala:BOTH,oneshows:BOTH,yomovies:BOTH,pinoymoviepedia:BOTH,dflix:BOTH,dhakaflix2:BOTH,cineplexbd:BOTH,fojik:BOTH,roarzone:BOTH,ftpbd:BOTH,
 // Arabic and Turkish film / series sites (Turkish series with Arabic subtitles)
 tunisiantvyoutube:BOTH,egydead:['anime','series','movies'],cimaleek:BOTH,faselhd:['anime','series','movies'],tuktukcinema:BOTH,arabseed:BOTH,akwam:BOTH,mycima:BOTH,xsmovie:BOTH,hdfilmcehennemi:BOTH,asia2tv:['series'],
 // series only (dramas, shows)
 onetouchtv:['series'],dramanice:['series'],myasiantv:['series'],kisskh:['series'],asiaflix:['series'],'1mindrama':['series'],mykdrama:['series'],myrunningman:['series'],
 shuttletv:['series'],kimoitv:['series','anime'],fullraces:['series'],
 // anime (some names do not say it)
 subsplease:['anime'],nyaa:['anime'],torrentioanime:['anime'],torrentioanimetorrentdebrid:['anime'],gogoanime:['anime'],zorotv:['anime'],hianimes:['anime'],lunar:['anime'],'2dhive':['anime'],
 reanime:['anime'],xanime:['anime'],zanix:['anime'],itachi:['anime'],senshi:['anime'],gotaku:['anime'],uniquestream:['anime'],kickassanime:['anime'],'123anime':['anime'],
 vostfree:['anime'],otakufr:['anime'],jetanime:['anime'],voiranime:['anime'],voircartoon:['anime'],frenchanime:['anime'],animesama:['anime'],franime:['anime'],
 luciferdonghua:['anime'],donghuastream:['anime'],chineseanime:['anime'],animexin:['anime'],animeonsen:['anime'],lmanime:['anime'],yfantasy:['anime'],seanime:['anime'],
}
const key=(name:string)=>String(name||'').replace(/^Aniyomi:\s*/i,'').toLowerCase().replace(/[^a-z0-9]/g,'')
/** A source's name as the lists of this file keep it ("Aniyomi: Anime-Sama" -> "animesama"). */
export const nameKey=key

const overrides=():Record<string,VideoSection[]>=>{try{return JSON.parse(localStorage.getItem('sourceSections')||'{}')||{}}catch{return{}}}
export function setSourceSections(name:string,sections:VideoSection[]){const o=overrides();if(sections.length)o[key(name)]=sections;else delete o[key(name)];localStorage.setItem('sourceSections',JSON.stringify(o));window.dispatchEvent(new Event('nr-source-sections'))}
export const hasOverride=(name:string)=>!!overrides()[key(name)]

export function sourceSections(name:string):VideoSection[]{
 const k=key(name);const o=overrides()[k];if(o&&o.length)return o
 if(KNOWN[k])return KNOWN[k]
 for(const[kk,v]of Object.entries(KNOWN))if(k.startsWith(kk)&&kk.length>=5)return v
 const n=String(name||'').replace(/^Aniyomi:\s*/i,'')
 if(/anime|^ani|ani$|ani\.me|donghua|hentai|toon|cartoon|animation|otaku|manga|sub\s*dub|vostfr|jav|hanime|^wco|monoschinos|av1encodes/i.test(n))return['anime']
 if(/drama|dorama|novela|asia|kdrama|tv\s*show|series|kissa/i.test(n))return['series']
 if(/movie|film|flix|cine|pel[ií]s|pelicula|cuevana|latino|hackstore|zonaleros|stream|tv\b|hd\b|4k|torrent/i.test(n))return BOTH
 return SECTIONS
}
// A source set aside (broken for a while, see below) is left out of searches and Discover.
export const sourceFits=(name:string,section:VideoSection)=>sourceSections(name).includes(section)&&!setAside(name)

// A title from a source that has movies and series: which one is it?
// '' = unknown (kept in both sections).
export function titleKind(a:any):'movie'|'series'|''{
 const url=String(a?.url||a?.path||'').toLowerCase(),title=String(a?.title||a?.name||'').toLowerCase()
 if(/\/(tv|tvshows?|tv-shows?|series|serie|shows?|seasons?|dramas?|web-?series|episodes?)(\/|-|$)/.test(url))return'series'
 if(/\/(movies?|films?|peliculas?|pelicula)(\/|-|$)/.test(url))return'movie'
 if(/\b(season|saison|temporada|staffel)\s*\d|\bs\d{1,2}(e\d{1,3})?\b|\b(complete series|web[- ]?series|tv series|all episodes|episodes? \d)/i.test(title))return'series'
 if(/\b(movie|film)\b/i.test(title)&&!/\bseries\b/i.test(title))return'movie'
 const type=String(a?.type||a?.kind||a?.format||'').toLowerCase()
 if(/movie|film/.test(type))return'movie'
 if(/tv|series|show/.test(type))return'series'
 return''
}
// Should this search / discover result appear in this section?
export function resultFits(a:any,section:VideoSection){
 if(section==='anime')return true
 const k=titleKind(a)
 return section==='movies'?k!=='series':k!=='movie'
}

// ---- Weekly source check (published by the "Video source scan" workflow) -------
// "blocked": refused to the test servers (a Cloudflare check, "forbidden", no answer in time). Many
// sites turn data centres away and still answer at home: not counted as broken, never set aside.
export type ScanRow={name:string,pkg:string,lang:string,repo:string,version?:string,state:'ok'|'partial'|'blocked'|'dead',detail:string}
export type ScanStatus={at:string,results:ScanRow[]}
let scanCache:ScanStatus|null=null
export function cachedScan():ScanStatus|null{if(scanCache)return scanCache;try{return scanCache=JSON.parse(localStorage.getItem('sourceScan')||'null')}catch{return null}}
// Fetched at most every 12 h; an old copy is kept when offline.
export async function loadScan(force=false):Promise<ScanStatus|null>{
 const cur=cachedScan(),fetchedAt=Number(localStorage.getItem('sourceScanFetched'))||0
 if(!force&&cur&&Date.now()-fetchedAt<12*3600e3)return cur
 const nr:any=(window as any).novelReader;if(!nr?.sourceStatus)return cur
 try{const s=await nr.sourceStatus();if(s&&Array.isArray(s.results)){scanCache=s;trackDead(s);localStorage.setItem('sourceScan',JSON.stringify(s));localStorage.setItem('sourceScanFetched',String(Date.now()));window.dispatchEvent(new Event('nr-source-scan'))}return scanCache}catch{return cur}
}
// Best result for a package or a name (an extension can be in several repositories).
export function scanFor(pkgOrName:string):ScanRow|null{
 const s=cachedScan();if(!s)return null
 const k=key(pkgOrName),rows=s.results.filter(r=>r.pkg===pkgOrName||key(r.name)===k)
 return rows.find(r=>r.state==='ok')||rows.find(r=>r.state==='partial')||rows.find(r=>r.state==='blocked')||rows[0]||null
}

// ---- Sources broken for a while are set aside --------------------------------
// The weekly check says "not working" for a source: the day it is first seen that way
// is kept. After DEAD_DAYS it is left out of searches and Discover (it stays installed
// and listed in Sources, where "Use anyway" brings it back). Working again = forgotten.
export const DEAD_DAYS=5
const readJson=(k:string,d:any)=>{try{return JSON.parse(localStorage.getItem(k)||'null')??d}catch{return d}}
export function trackDead(s:ScanStatus,now=Date.now()){
 const seen:Record<string,number>=readJson('deadSources',{}),state=new Map<string,boolean>()
 // An extension can be in several repositories: dead only when none of its rows works.
 for(const r of s.results){const k=key(r.name);state.set(k,(state.get(k)??true)&&r.state==='dead')}
 for(const[k,dead]of state){if(dead){if(!seen[k])seen[k]=now}else delete seen[k]}
 localStorage.setItem('deadSources',JSON.stringify(seen))}
// The person's own test (Sources › Installed sources › Test, features/media.tsx) found it working
// on their connection: the weekly check, run from data centres that many sites turn away, does not
// set it aside for HOME_DAYS after that.
export const HOME_DAYS=14
// A video that played from it lately on this device counts the same (lib/source-health.ts).
export function workedHere(name:string,now=Date.now()):boolean{
 const k=key(name),h=readJson('videoSourceHealth',{}),run=readJson('videoSourceRuns',{})?.[k]
 if(run&&Number(run.ok)>0&&now-Number(run.ok)<HOME_DAYS*86400e3&&!(Number(run.n)>=2&&Number(run.fail)>Number(run.ok)))return true
 return Object.values<any>(h&&typeof h==='object'?h:{}).some(x=>x&&x.state==='ok'&&key(String(x.name||''))===k&&now-(Number(x.at)||0)<HOME_DAYS*86400e3)}
export function setAside(name:string,now=Date.now()):boolean{
 const k=key(name),since=readJson('deadSources',{})[k]
 return!!since&&now-since>=DEAD_DAYS*86400e3&&!readJson('deadKeep',[]).includes(k)&&!workedHere(name,now)}
export function keepSource(name:string){const k=key(name),l:string[]=readJson('deadKeep',[]);if(!l.includes(k))localStorage.setItem('deadKeep',JSON.stringify([...l,k]));window.dispatchEvent(new Event('nr-sources-changed'))}
