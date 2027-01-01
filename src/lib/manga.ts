// Manga, manhwa, manhua and webtoons in Books. One source is built in: MangaDex
// (api.mangadex.org), read in the language chosen, each language being a book source of its own
// ("MangaDex" in English, in French…). Search, popular and new lists, a title and its chapters, the
// pictures of a chapter (MangaDex@Home): a chapter comes back as a page of pictures, which the
// picture reader shows (features/comic.tsx). Only what MangaDex rates safe or suggestive; safe only
// on a child's profile.
// The other sources are the sites themselves, through the engine's extensions (lib/manga-ext.ts):
// the ones the person added are book sources too, and what is asked of them goes there from here.
// MangaDex refuses whatever calls itself a browser ("Bot challenge not passed"), its API and its
// pictures alike: everything is asked in the app's own name, by the app and not by the page (PC:
// electron/manga-fetch.cjs for the API, electron/page-headers.cjs for the pictures; phone:
// android/.../MangaDexRequests.java for both).
import{comicHtml,comicPages}from'./comic'
import{lsGet}from'./util'
import{onMobileData}from'./data-saver'
import{parental}from'../features/parental'
import{t,getLang}from'../i18n'
import type{Plugin}from'./types'
import{isExtManga,extSearch,extPopular,extDetails,extChapter,mangaCatalogue,pkgEnd,type ExtSource}from'./manga-ext'

export type MangaPlugin=Plugin&{kind:'manga',provider:'mangadex'|'kei',code:string,sourceId?:string,pkg?:string,rating?:number}
/** A book source that is a manga source (its address says so, also once saved in the library). */
export const isManga=(p:any):p is MangaPlugin=>!!p&&(p.kind==='manga'||String(p.url||'').startsWith('builtin:manga/'))

// ---- Languages ----------------------------------------------------------------------------------
// Shown like the novel sources' (LNReader names them in their own language), so that the search's
// language choice covers both.
const LANG_NAMES:Record<string,string>={en:'English',fr:'Français',ar:'\u200eالعربية',es:'Español','es-la':'Español','pt-br':'Português',pt:'Português',it:'Italiano',de:'Deutsch',ru:'Русский',tr:'Türkçe',id:'Bahasa Indonesia',vi:'Tiếng Việt',th:'ไทย',ja:'日本語',ko:'조선말, 한국어','zh':'中文, 汉语, 漢語','zh-hk':'中文, 汉语, 漢語',pl:'Polski',uk:'Українська'}
/** The languages MangaDex is read in here (its own codes). */
export const MANGA_LANGS=['en','fr','ar','es','es-la','pt-br','it','de','ru','tr','id','vi','pl']
export const langName=(code:string)=>LANG_NAMES[code]||code
export function mangaPlugin(code:string):MangaPlugin{
 return{id:'mangadex.'+code,name:'MangaDex · '+langName(code),site:'https://mangadex.org',lang:langName(code),version:'',url:'builtin:manga/mangadex#'+code,iconUrl:'',kind:'manga',provider:'mangadex',code}}
const codeOf=(p:any)=>String(p?.code||String(p?.url||'').split('#')[1]||'en')
// ---- The sources added from the catalogue (lib/manga-ext.ts) -----------------------------------
/** A source of the catalogue as a book source, in the language it was added for (a site in several
 *  languages has one address for all: it is searched with the language it was chosen in). */
export function extPlugin(s:ExtSource,code:string):MangaPlugin{
 const c=MANGA_LANGS.includes(s.lang)?s.lang:code
 return{id:'kei.'+s.id,name:s.name,site:s.site,lang:langName(c),version:s.version,url:'builtin:manga/kei#'+s.id,iconUrl:s.icon,kind:'manga',provider:'kei',code:c,sourceId:s.id,pkg:s.pkg,rating:s.rating}}
const SAVED='mangaSources'
/** The sources the person added (Books › Manga & manhwa › Sources), in the order they were added. */
export function myMangaSources():MangaPlugin[]{
 try{const v=JSON.parse(lsGet(SAVED)||'[]');return(Array.isArray(v)?v:[]).filter((p:any)=>p&&isExtManga(p)&&typeof p.name==='string'&&p.name&&/^kei\.\d+$/.test(String(p.id))&&MANGA_LANGS.includes(String(p.code)))
  // (A child's profile keeps only what is for everyone.)
  .filter((p:any)=>!parental().kids||Number(p.rating)===1)}catch{return[]}}
const saveMine=(list:MangaPlugin[])=>{try{localStorage.setItem(SAVED,JSON.stringify(list.slice(0,60)))}catch{}try{window.dispatchEvent(new Event('nr-manga-sources'))}catch{}}
export function addMangaSource(p:MangaPlugin){const all=(()=>{try{const v=JSON.parse(lsGet(SAVED)||'[]');return Array.isArray(v)?v:[]}catch{return[]}})();if(!all.some((x:any)=>x?.id===p.id))saveMine([...all,p])}
export function removeMangaSource(id:string){const all=(()=>{try{const v=JSON.parse(lsGet(SAVED)||'[]');return Array.isArray(v)?v:[]}catch{return[]}})();saveMine(all.filter((x:any)=>x?.id!==id))}
/** The manga sources: MangaDex in each language, then the ones added (the search's language choice
 *  picks among them). */
export const mangaSources=():MangaPlugin[]=>[...MANGA_LANGS.map(mangaPlugin),...myMangaSources()]
/** The language manga are browsed in (Books › Manga & manhwa): the last one chosen, else the app's. */
export function mangaLang():string{const v=String(lsGet('mangaLang')||'');if(MANGA_LANGS.includes(v))return v;const ui=getLang();return MANGA_LANGS.includes(ui)?ui:'en'}

// ---- MangaDex's API -----------------------------------------------------------------------------
const API='https://api.mangadex.org'
type Got={status:number,text:string,retryAfter?:string,error?:string}
// MangaDex allows about 5 requests a second: 4 at most here (a search in every language asks it 13
// times at once).
const sent:number[]=[]
async function turn(){for(;;){const now=Date.now();while(sent.length&&now-sent[0]>=1000)sent.shift();if(sent.length<4){sent.push(now);return}await new Promise(r=>setTimeout(r,1000-(now-sent[0])+5))}}
async function get(url:string):Promise<any>{
 await turn()
 const nr=(window as any).novelReader
 let r:Got
 try{
  if(typeof nr?.mangaFetch==='function')r=await nr.mangaFetch(url)
  else{const res=await fetch(url,{headers:{Accept:'application/json'}});r={status:res.status,text:await res.text(),retryAfter:res.headers.get('retry-after')||''}}
 }catch(e:any){r={status:0,text:'',error:String(e?.message||e)}}
 // Out of reach: no connection, or a provider that blocks the site (the reason is kept for the report).
 if(!r.status)throw Error(t('MangaDex could not be reached. Check your internet connection (some providers block this site).')+' ('+String(r.error||'network').slice(0,80)+')')
 if(r.status===429)throw Error(t('MangaDex is busy: try again in a few seconds.'))
 if(r.status===404)throw Error(t('Not found on MangaDex: it may have been removed.'))
 // (What the site said instead is kept, short, for the report: "Bot challenge not passed" was
 // its answer to anything calling itself a browser.)
 const said=()=>{const x=String(r.text||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,70);return x?': '+x:''}
 if(r.status<200||r.status>=300)throw Error('MangaDex HTTP '+r.status+(/^\s*[{\[]/.test(r.text||'')?'':said()))
 let j:any;try{j=JSON.parse(r.text)}catch{throw Error(t('MangaDex gave an answer that could not be read.')+' (HTTP '+r.status+said()+')')}
 if(j?.result==='error')throw Error('MangaDex: '+String(j?.errors?.[0]?.detail||j?.errors?.[0]?.title||'error'))
 return j}
const qs=(params:[string,string|number][])=>params.map(([k,v])=>encodeURIComponent(k)+'='+encodeURIComponent(String(v))).join('&')
const ratings=()=>parental().kids?['safe']:['safe','suggestive']
const rated=()=>ratings().map(r=>['contentRating[]',r] as [string,string])
const PAGE=24

const uuid=(path:string)=>{const m=/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(String(path||''));if(!m)throw Error(t('Not a MangaDex address:')+' '+path);return m[1].toLowerCase()}
// A title in the language read, else English, else the first one given.
function titleOf(a:any,code:string):string{
 const main=a?.title||{},alts:any[]=Array.isArray(a?.altTitles)?a.altTitles:[],lang=code.split('-')[0]
 const pick=(k:string)=>main[k]||alts.find(x=>x&&x[k])?.[k]
 return String(pick(code)||pick(lang)||main.en||pick('en')||Object.values(main)[0]||'').trim()}
const textOf=(d:any,code:string)=>String(d?.[code]||d?.[code.split('-')[0]]||d?.en||Object.values(d||{})[0]||'').trim()
// A description without its links and credits (after a "---" line) nor its markdown.
export const plainText=(s:string)=>s.split(/\n\s*-{3,}\s*\n/)[0].replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/\*\*|__|~~/g,'').replace(/\n{3,}/g,'\n\n').trim()
const coverOf=(m:any,size='.256.jpg')=>{const f=(m?.relationships||[]).find((r:any)=>r?.type==='cover_art')?.attributes?.fileName;return f?'https://uploads.mangadex.org/covers/'+m.id+'/'+f+size:''}
const itemOf=(m:any,code:string)=>({name:titleOf(m?.attributes,code),path:'/title/'+m.id,cover:coverOf(m)})

// ---- Only what can be read ----------------------------------------------------------------------
// MangaDex also lists the titles it only links to the publisher's site for (their chapters open
// there, not here), and the best known ones come first: they are left out of the lists. One
// request says which titles' latest chapter is such a link (or is gone); those are then asked,
// one by one, whether they have a chapter to read in this language. What is learnt is kept (three
// days for what cannot be read: a title can get chapters).
const UNREADABLE='mangaUnreadable',KEPT=3*86400000
const readable=new Map<string,boolean>()
const everyRating=['safe','suggestive','erotica','pornographic'].map(r=>['contentRating[]',r] as [string,string])
function savedUnreadable():Record<string,number>{try{const v=JSON.parse(localStorage.getItem(UNREADABLE)||'{}');return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch{return{}}}
function noteReadable(id:string,code:string,yes:boolean){
 const k=id+'|'+code,was=readable.get(k);readable.set(k,yes)
 try{const all=savedUnreadable(),now=Date.now();if(yes&&!(k in all)&&was!==false)return
  for(const x of Object.keys(all))if(now-all[x]>KEPT)delete all[x]
  if(yes)delete all[k];else all[k]=now
  const keys=Object.keys(all);if(keys.length>600)for(const x of keys.sort((a,b)=>all[a]-all[b]).slice(0,keys.length-600))delete all[x]
  localStorage.setItem(UNREADABLE,JSON.stringify(all))}catch{}}
function isReadable(id:string,code:string):boolean|undefined{
 const k=id+'|'+code;if(readable.has(k))return readable.get(k)
 const at=savedUnreadable()[k];if(at&&Date.now()-at<KEPT){readable.set(k,false);return false}
 return undefined}
async function readableOnly(rows:any[],code:string):Promise<any[]>{
 try{
  const unknown=rows.filter(m=>m?.id&&isReadable(m.id,code)===undefined)
  if(unknown.length){
   const last=(m:any)=>String(m?.attributes?.latestUploadedChapter||''),ids=unknown.map(last).filter(Boolean),got=new Map<string,any>()
   if(ids.length){const j=await get(API+'/chapter?'+qs([['limit',100],...ids.map(i=>['ids[]',i] as [string,string]),...everyRating,['includeExternalUrl',1],['includeEmptyPages',1]]));for(const c of Array.isArray(j?.data)?j.data:[])got.set(String(c?.id),c)}
   const doubt=unknown.filter(m=>{const c=got.get(last(m));return!c||!!c.attributes?.externalUrl||!(Number(c.attributes?.pages)>0)})
   for(const m of unknown)if(!doubt.includes(m))readable.set(m.id+'|'+code,true)
   await Promise.all(doubt.map(async m=>{
    const f=await get(API+'/manga/'+m.id+'/feed?'+qs([['limit',1],['translatedLanguage[]',code],['includeExternalUrl',0],['includeEmptyPages',0],...everyRating]))
    noteReadable(m.id,code,Number(f?.total)>0)}))}
 }catch{/* not learnt this time (the site is busy, no network): all are shown, and a title says so itself when opened */}
 return rows.filter(m=>isReadable(m.id,code)!==false)}

/** A list of titles: `more` (on the list) says whether the site has another page. */
async function list(code:string,page:number,order:[string,string],title?:string,all=false){
 const j=await get(API+'/manga?'+qs([['limit',PAGE],['offset',(Math.max(1,page)-1)*PAGE],...(title?[['title',title]] as [string,string][]:[]),['includes[]','cover_art'],['availableTranslatedLanguage[]',code],['hasAvailableChapters','true'],...rated(),order]))
 const raw:any[]=Array.isArray(j?.data)?j.data:[],kept=all?raw:await readableOnly(raw,code)
 const out:any[]=kept.map((m:any)=>itemOf(m,code)).filter((x:any)=>x.name)
 ;(out as any).more=raw.length>=PAGE
 return out}
/** A search. Every title the site lists by default (a search across all the sources asks it in many
 *  languages at once); `readable`: only the ones with chapters to read here (Books › Manga & manhwa). */
export const mangaSearch=(p:any,query:string,page=1,o:{readable?:boolean}={})=>isExtManga(p)?extSearch(p,query,page):list(codeOf(p),page,['order[relevance]','desc'],query,!o.readable)
export const mangaPopular=(p:any,page=1,latest=false)=>isExtManga(p)?extPopular(p,page,latest):list(codeOf(p),page,latest?['order[latestUploadedChapter]','desc']:['order[followedCount]','desc'])

// Manga (Japan), manhwa (Korea), manhua (China): said among the genres, which also show it.
const KIND:Record<string,string>={ja:'Manga',ko:'Manhwa',zh:'Manhua','zh-hk':'Manhua'}
const STATUS:Record<string,string>={ongoing:'Ongoing',completed:'Completed',hiatus:'On Hiatus',cancelled:'Cancelled'}
/** A title and its chapters (one per number: the group that translated most of them). */
export async function mangaDetails(p:any,path:string,name?:string){
 if(isExtManga(p))return extDetails(p,path,name)
 const id=uuid(path),code=codeOf(p)
 const d=(await get(API+'/manga/'+id+'?'+qs([['includes[]','cover_art'],['includes[]','author'],['includes[]','artist']])))?.data
 const a=d?.attributes||{},rel:any[]=d?.relationships||[]
 // (A title rated for adults, opened from a link or another profile: not read here.)
 if(!ratings().includes(String(a.contentRating||'safe')))throw Error(t('This title is not available here.'))
 const people=rel.filter(r=>r?.type==='author'||r?.type==='artist').map(r=>String(r?.attributes?.name||'').trim()).filter((x,i,all)=>x&&all.indexOf(x)===i)
 const tags=(Array.isArray(a.tags)?a.tags:[]).map((x:any)=>String(x?.attributes?.name?.en||'')).filter(Boolean)
 const kind=KIND[String(a.originalLanguage||'')]
 // (Only the ones with pictures here: a chapter given as a link to another site is left out.)
 const all:any[]=[]
 for(let offset=0;offset<5000;offset+=500){
  const f=await get(API+'/manga/'+id+'/feed?'+qs([['limit',500],['offset',offset],['translatedLanguage[]',code],['order[volume]','asc'],['order[chapter]','asc'],['includes[]','scanlation_group'],...['safe','suggestive','erotica','pornographic'].map(r=>['contentRating[]',r] as [string,string])]))
  const rows:any[]=Array.isArray(f?.data)?f.data:[];all.push(...rows)
  if(rows.length<500||offset+500>=Number(f?.total||0))break}
 const chapters=chaptersOf(all)
 noteReadable(id,code,chapters.length>0)
 // Nothing to read here: why, and where the site lists it (those who open it are told, main.tsx).
 let notice=''
 if(!chapters.length){
  const elsewhere=(Array.isArray(a.availableTranslatedLanguages)?a.availableTranslatedLanguages:[]).filter((c:any)=>c&&c!==code&&MANGA_LANGS.includes(c)).map((c:string)=>langName(c).replace('\u200e',''))
  const names=elsewhere.filter((x:string,i:number)=>elsewhere.indexOf(x)===i).slice(0,6)
  notice=(all.some(c=>c?.attributes?.externalUrl)?t('MangaDex only links to the publisher’s site for this title in {lang}: its chapters cannot be read here.',{lang:langName(code).replace('\u200e','')})
   :t('MangaDex has no chapter of this title to read in {lang}.',{lang:langName(code).replace('\u200e','')}))+(names.length?' '+t('It is also listed in: {langs}.',{langs:names.join(', ')}):'')}
 return{name:titleOf(a,code),path:'/title/'+id,cover:coverOf(d,'.512.jpg'),summary:plainText(textOf(a.description,code)),author:people.join(', '),
  status:STATUS[String(a.status)]||'Unknown',genres:[...(kind?[kind]:[]),...tags].join(', '),chapters,...(notice?{notice}:{})}}
export function chaptersOf(rows:any[]){
 const groupOf=(c:any)=>String((c?.relationships||[]).find((r:any)=>r?.type==='scanlation_group')?.attributes?.name||'')
 const ok=rows.filter(c=>c&&c.id&&!c.attributes?.externalUrl&&Number(c.attributes?.pages)>0)
 const count=new Map<string,number>();for(const c of ok){const g=groupOf(c);count.set(g,(count.get(g)||0)+1)}
 const best=new Map<string,any>(),out:any[]=[]
 for(const c of ok){const n=c.attributes?.chapter
  if(n==null||n===''){out.push(c);continue}
  const cur=best.get(n);if(!cur){best.set(n,c);out.push(c);continue}
  const better=(count.get(groupOf(c))||0)>(count.get(groupOf(cur))||0)||((count.get(groupOf(c))||0)===(count.get(groupOf(cur))||0)&&String(c.attributes?.readableAt||'')>String(cur.attributes?.readableAt||''))
  if(better){best.set(n,c);out[out.indexOf(cur)]=c}}
 const num=(c:any)=>{const n=parseFloat(c.attributes?.chapter);return Number.isFinite(n)?n:Infinity}
 out.sort((x,y)=>num(x)-num(y)||String(x.attributes?.readableAt||'').localeCompare(String(y.attributes?.readableAt||'')))
 return out.map(c=>{const a=c.attributes||{},n=a.chapter,title=String(a.title||'').trim(),g=groupOf(c)
  return{name:(n!=null&&n!==''?t('Chapter {n}',{n}):t('One-shot'))+(title?' · '+title:''),path:'/chapter/'+c.id,releaseTime:String(a.readableAt||a.publishAt||''),
   chapterNumber:n!=null&&n!==''&&Number.isFinite(parseFloat(n))?parseFloat(n):undefined,scanlator:g||undefined}})}
/** A chapter: its pictures, in order (the smaller ones on mobile data), as a page the picture reader shows. */
export async function mangaChapter(p:any,path:string,of?:{name?:string,path?:string}){
 if(isExtManga(p))return extChapter(p,path,of)
 const j=await get(API+'/at-home/server/'+uuid(path))
 const base=String(j?.baseUrl||''),ch=j?.chapter||{},small=onMobileData()&&Array.isArray(ch.dataSaver)&&ch.dataSaver.length
 const files:string[]=(small?ch.dataSaver:ch.data)||[]
 if(!/^https:\/\//.test(base)||!ch.hash||!files.length)throw Error(t('This chapter has no pictures.'))
 return comicHtml(files.map(f=>base+(small?'/data-saver/':'/data/')+ch.hash+'/'+f))}

// For the checks in the real apps (the phone on the emulator: scripts/android-smoke.cjs; the PC:
// tests/electron/manga-live.test.cjs): the real MangaDex as the app reads it there, down to a cover
// and a page shown as the app shows them. `plain` is the cover asked as a page of another site
// would (what the phone did before): to see what the site answers then.
;(globalThis as any).__nrMangaCheck=async(code='en')=>{
 const p=mangaPlugin(code),out:any={code},t0=Date.now()
 const pic=(src:string,policy:ReferrerPolicy|'')=>new Promise<any>(res=>{const im=new Image();if(policy)im.referrerPolicy=policy;const tm=setTimeout(()=>res({ok:false,why:'timeout'}),25000);im.onload=()=>{clearTimeout(tm);res({ok:im.naturalWidth>1,w:im.naturalWidth,h:im.naturalHeight})};im.onerror=()=>{clearTimeout(tm);res({ok:false,why:'error'})};im.src=src})
 try{
  const list=await mangaPopular(p,1);out.popular=list.length
  out.search=(await mangaSearch(p,'one piece')).length
  if(list[0]){out.cover=await pic(list[0].cover,'no-referrer');out.plain=await pic(list[0].cover+'?plain=1','')}
  for(const m of list.slice(0,8)){const d=await mangaDetails(p,m.path);out.tried=(out.tried||0)+1
   if(!d.chapters.length)continue
   out.title=d.name;out.chapters=d.chapters.length
   const html=await mangaChapter(p,d.chapters[0].path),urls=[...html.matchAll(/<img src="([^"]+)"/g)].map(x=>x[1].replace(/&amp;/g,'&'))
   out.pages=urls.length;out.page=null
   // (One picture of MangaDex's volunteer servers can be missing: the reader asks again, this tries the next two.)
   for(const u of urls.slice(0,3)){out.page=await pic(u,'no-referrer');out.pageUrl=u;if(out.page.ok)break}
   break}
 }catch(e:any){out.error=String(e?.message||e).slice(0,300)}
 out.ms=Date.now()-t0;return out}
// The same for a site of the catalogue (lib/manga-ext.ts), named by the end of its extension's
// name ("en.asurascans"): put in this device's engine, then its list, a title, its chapters, a
// chapter, and a cover and a page asked through the engine. Where there is no page to show
// pictures in (the check run by Node against a real engine: scripts/manga-ext-check.ts), they
// are fetched and what comes back is looked at.
;(globalThis as any).__nrMangaExtCheck=async(want:string,code='en')=>{
 const out:any={want,code},t0=Date.now()
 const pic=async(src:string)=>{
  if(typeof Image!=='undefined')return new Promise<any>(res=>{const im=new Image(),tm=setTimeout(()=>res({ok:false,why:'timeout'}),40000);im.onload=()=>{clearTimeout(tm);res({ok:im.naturalWidth>1,w:im.naturalWidth,h:im.naturalHeight})};im.onerror=()=>{clearTimeout(tm);res({ok:false,why:'error'})};im.src=src})
  try{const r=await fetch(src),b=new Uint8Array(await r.arrayBuffer()),type=r.headers.get('content-type')||'';return{ok:r.ok&&b.length>200&&/^image\//.test(type),status:r.status,type,bytes:b.length}}catch(e:any){return{ok:false,why:String(e?.message||e).slice(0,120)}}}
 try{
  const list=await mangaCatalogue(),s=list.find(x=>pkgEnd(x)===want&&x.lang===code)||list.find(x=>pkgEnd(x)===want&&x.lang==='all')||list.find(x=>pkgEnd(x)===want)
  if(!s){out.error='not in the catalogue';return out}
  out.name=s.name;out.rating=s.rating
  const p=extPlugin(s,code),rows=await mangaPopular(p,1);out.popular=rows.length
  if(rows[0]?.cover)out.cover=await pic(rows[0].cover)
  // The first titles until one has chapters to read.
  for(const m of rows.slice(0,4)){
   let d:any;try{d=await mangaDetails(p,m.path,m.name)}catch(e:any){out.titleError=String(e?.message||e).slice(0,200);continue}
   out.tried=(out.tried||0)+1
   if(!d.chapters.length)continue
   out.title=d.name;out.chapters=d.chapters.length;out.kind=String(d.genres||'').split(', ')[0]
   const urls=comicPages(await mangaChapter(p,d.chapters[0].path,{name:d.name,path:m.path}),'')||[]
   out.pages=urls.length;out.page=urls[0]?await pic(urls[0]):null;break}
 }catch(e:any){out.error=String(e?.message||e).slice(0,300)}
 out.ms=Date.now()-t0;return out}
