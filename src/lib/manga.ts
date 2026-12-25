// Manga, manhwa, manhua and webtoons in Books. Their source is built in: MangaDex
// (api.mangadex.org), read in the language chosen, each language being a book source of its own
// ("MangaDex" in English, in French…). Search, popular and new lists, a title and its chapters, the
// pictures of a chapter (MangaDex@Home): a chapter comes back as a page of pictures, which the
// picture reader shows (features/comic.tsx). Only what MangaDex rates safe or suggestive; safe only
// on a child's profile.
// The API is asked through the app (PC: electron/manga-fetch.cjs; phone: its own HTTP), never from
// the page itself.
import{comicHtml}from'./comic'
import{lsGet}from'./util'
import{onMobileData}from'./data-saver'
import{parental}from'../features/parental'
import{t,getLang}from'../i18n'
import type{Plugin}from'./types'

export type MangaPlugin=Plugin&{kind:'manga',provider:'mangadex',code:string}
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
/** The manga sources: MangaDex in each language (the search's language choice picks among them). */
export const mangaSources=()=>MANGA_LANGS.map(mangaPlugin)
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
 if(r.status<200||r.status>=300)throw Error('MangaDex HTTP '+r.status)
 let j:any;try{j=JSON.parse(r.text)}catch{throw Error(t('MangaDex gave an answer that could not be read.'))}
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
async function list(code:string,page:number,order:[string,string],title?:string){
 const j=await get(API+'/manga?'+qs([['limit',PAGE],['offset',(Math.max(1,page)-1)*PAGE],...(title?[['title',title]] as [string,string][]:[]),['includes[]','cover_art'],['availableTranslatedLanguage[]',code],['hasAvailableChapters','true'],...rated(),order]))
 return(Array.isArray(j?.data)?j.data:[]).map((m:any)=>itemOf(m,code)).filter((x:any)=>x.name)}
export const mangaSearch=(p:any,query:string,page=1)=>list(codeOf(p),page,['order[relevance]','desc'],query)
export const mangaPopular=(p:any,page=1,latest=false)=>list(codeOf(p),page,latest?['order[latestUploadedChapter]','desc']:['order[followedCount]','desc'])

// Manga (Japan), manhwa (Korea), manhua (China): said among the genres, which also show it.
const KIND:Record<string,string>={ja:'Manga',ko:'Manhwa',zh:'Manhua','zh-hk':'Manhua'}
const STATUS:Record<string,string>={ongoing:'Ongoing',completed:'Completed',hiatus:'On Hiatus',cancelled:'Cancelled'}
/** A title and its chapters (one per number: the group that translated most of them). */
export async function mangaDetails(p:any,path:string){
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
 return{name:titleOf(a,code),path:'/title/'+id,cover:coverOf(d,'.512.jpg'),summary:plainText(textOf(a.description,code)),author:people.join(', '),
  status:STATUS[String(a.status)]||'Unknown',genres:[...(kind?[kind]:[]),...tags].join(', '),chapters:chaptersOf(all)}}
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
export async function mangaChapter(_p:any,path:string){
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
   out.pages=urls.length;out.page=urls[0]?await pic(urls[0],'no-referrer'):null;break}
 }catch(e:any){out.error=String(e?.message||e).slice(0,300)}
 out.ms=Date.now()-t0;return out}
