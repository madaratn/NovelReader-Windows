// Manga and manhwa from the sites themselves: Keiyoushi's extensions (the manga sources Mihon
// uses: hundreds of sites, kept up by their community), run by the app's engine like the video
// sources (scripts/engine-patches/manga_api.py). Each source of an extension is a book source of
// its own here ("Asura Scans", "Team X"…), next to MangaDex (lib/manga.ts, which hands these over).
//
// What is offered: never the extensions their catalogue files as adults only, nor a site whose
// name says it is one; the ones it files as "mixed" (general sites that also carry titles for
// adults: MangaDex is one) are marked so, and are not offered on a child's profile, which only
// gets the ones for everyone. A title its source rates for adults is not opened.
// The extension is put in the engine the first time one of its sources is used on a device (the
// library goes from one device to the other; the engine's extensions do not).
import{engineFetch,engineBase,isEnginePicture}from'./engine'
import{comicHtml}from'./comic'
import{parental}from'../features/parental'
import{t}from'../i18n'

export const MANGA_REPO='https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.pb'
/** A source of the catalogue. `rating`, as its extension declares it: 1 for everyone, 2 mixed (a
 *  general site that also carries titles for adults); 3, adults only, is never listed. */
export type ExtSource={id:string,name:string,lang:string,site:string,pkg:string,ext:string,apk:string,jar:string,icon:string,version:string,rating:number}
// A site that says by its name or its address that it is for adults is not offered, however its
// extension is filed (some are filed as mixed).
const ADULT_NAME=/(^|[^0-9])18([^0-9]|$)|hentai|xxx|porn|adult|nsfw|sex|smut|ecchi|doujin|lewd|erotic|uncensor/i
/** The end of an extension's name ("en.asurascans"): what the lists below go by. */
export const pkgEnd=(s:{pkg:string})=>String(s.pkg||'').split('.').slice(-2).join('.')
// The sources put first in the catalogue, per language: well-known general sites, read end to end
// on the real sites by the app's own code before each release (scripts/manga-ext-check.ts, in the
// workflow "Manga source scan"). A site can still change or close afterwards.
export const RECOMMENDED:Record<string,string[]>={
 en:['en.asurascans','all.webtoons','all.mangaplus','en.weebcentral','en.mangapill','en.flamecomics','en.tcbscans','en.mangakakalot','en.mangakatana'],
 fr:['fr.sushiscan','fr.animesama','fr.scanvf','fr.mangakawaii','fr.mangasoriginesfr','all.littlegarden','fr.fmteam','fr.poseidonscans','all.webtoons','all.mangaplus'],
 ar:['ar.teamx','ar.mangaswat','ar.onma','ar.manga3asq','ar.lavascans','ar.azora','ar.mangatime','ar.mangacloud','ar.dilar'],
}

export const isExtManga=(p:any)=>String(p?.url||'').startsWith('builtin:manga/kei#')
const sidOf=(p:any)=>String(p?.sourceId||String(p?.url||'').split('#')[1]||'')
/** The catalogue's language codes as the app's ("es-419" is Latin American Spanish, "es-la" here). */
export const extLang=(l:string)=>{const c=String(l||'').toLowerCase();return c==='es-419'?'es-la':c==='zh-hans'||c==='zh-hant'?'zh':c}
const clean=(e:any)=>{
 const s=String(e?.message||e).replace(/^Error invoking remote method '[^']+': (Error: )?/,'')
 // (The engine's own words around what the source said.)
 const m=/"error"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(s);let said=m?m[1]:s.replace(/^Miwayomi HTTP \d+\s*—?\s*/,'')
 try{if(m)said=JSON.parse('"'+m[1]+'"')}catch{}
 return said.replace(/^canceled due to /,'').replace(/^(java|kotlin)\.[\w.]+(Exception|Error): /,'').trim()||s}

// ---- The catalogue ------------------------------------------------------------------------------
let catalogue:{at:number,list:ExtSource[]}|null=null,reading:Promise<ExtSource[]>|null=null
/** Every source offered (30 minutes in memory). Fails when the engine is older than these sources. */
export function mangaCatalogue(force=false):Promise<ExtSource[]>{
 if(!force&&catalogue&&Date.now()-catalogue.at<30*60000)return Promise.resolve(catalogue.list)
 if(!reading)reading=(async()=>{
  try{
   const r:any=await engineFetch('/api/v1/extensions/repo?url='+encodeURIComponent(MANGA_REPO))
   const exts:any[]=Array.isArray(r)?r:Array.isArray(r?.extensions)?r.extensions:[]
   // (An empty answer is not a catalogue: not kept, asked again next time.)
   if(!exts.length)throw Error(t('The list of sources could not be read. Check your internet connection.'))
   // (An engine from before these sources does not say who an extension is for: nothing is offered
   // from it rather than everything.)
   if(exts.length&&!exts.some(e=>Number(e?.rating)>0))throw Error(t('These sources need the latest version of the app: update it, then come back.'))
   const list:ExtSource[]=[]
   for(const e of exts){
    const rating=Number(e?.rating)||0
    if(!e?.pkg||!/^https:\/\//.test(String(e.apk||''))||rating<1||rating>2||e.nsfw)continue
    for(const s of Array.isArray(e.sources)?e.sources:[]){
     if(!s?.id||!s?.name||ADULT_NAME.test(String(s.name)+' '+String(e.name||'')+' '+String(s.baseUrl||'')))continue
     list.push({id:String(s.id),name:String(s.name),lang:extLang(s.lang),site:String(s.baseUrl||''),pkg:String(e.pkg),ext:String(e.name||s.name),apk:String(e.apk),jar:/^https:\/\//.test(String(e.jar||''))?String(e.jar):'',icon:/^https:\/\//.test(String(e.icon||''))?String(e.icon):'',version:String(e.version||''),rating})}}
   catalogue={at:Date.now(),list};return list}
  catch(e){throw Error(clean(e))}
  finally{reading=null}})()
 return reading}
/** Whether this profile may use a source the catalogue rates so. */
export const ratingAllowed=(rating:number)=>rating===1||(rating===2&&!parental().kids)

// ---- The engine ---------------------------------------------------------------------------------
const qs=(o:Record<string,string|number>)=>Object.entries(o).map(([k,v])=>encodeURIComponent(k)+'='+encodeURIComponent(String(v))).join('&')
const ready=new Map<string,Promise<void>>()
/** The source's extension in this device's engine: put there if it is not. */
function ensure(p:any):Promise<void>{
 const sid=sidOf(p);if(!sid)return Promise.reject(Error(t('Not a manga source of the app.')))
 let w=ready.get(sid)
 if(!w){
  w=(async()=>{
   const sr:any=await engineFetch('/api/v1/sources')
   if((Array.isArray(sr?.manga)?sr.manga:[]).some((x:any)=>String(x?.id)===sid))return
   const list=await mangaCatalogue(),s=list.find(x=>x.id===sid)||list.find(x=>x.pkg===p?.pkg&&x.name===p?.name)
   if(!s)throw Error(t('This source is no longer offered.'))
   if(!ratingAllowed(s.rating))throw Error(t('This source is not available on this profile.'))
   const r:any=await engineFetch('/api/v1/extensions/install','POST',{repoUrl:MANGA_REPO,apk:s.apk,...(s.jar?{jar:s.jar}:{})})
   if(r&&r.ok===false)throw Error(String(r.error||'install failed'))})()
  ready.set(sid,w);w.catch(()=>{if(ready.get(sid)===w)ready.delete(sid)})}
 return w}
/** A question to a source. Its extension gone from the engine (removed, or the engine's files
 *  cleared): put back once, then asked again. */
async function ask(p:any,what:string,params:Record<string,string|number>):Promise<any>{
 const path='/api/v1/manga/'+encodeURIComponent(sidOf(p))+'/'+what+'?'+qs(params)
 try{await ensure(p);return await engineFetch(path)}
 catch(e){
  if(!/Source not found/i.test(String((e as any)?.message||e)))throw Error(clean(e))
  ready.delete(sidOf(p))
  try{await ensure(p);return await engineFetch(path)}catch(e2){throw Error(clean(e2))}}}

// ---- Lists --------------------------------------------------------------------------------------
/** A picture through the engine, asked for as the source's own pages do (covers: its usual headers). */
export const extCover=(p:any,url:string)=>/^https?:\/\//i.test(String(url||''))?engineBase()+'/api/v1/proxy?sourceId='+encodeURIComponent(sidOf(p))+'&url='+encodeURIComponent(url):''
export{isEnginePicture}
const forAdults=(rating:any)=>rating==='Adults'||(rating==='Mature'&&parental().kids)
function listOf(p:any,r:any){
 const rows:any[]=Array.isArray(r?.mangas)?r.mangas:[]
 const out:any[]=rows.filter(m=>m&&m.url&&String(m.title||'').trim()&&!forAdults(m.contentRating)).map(m=>({name:String(m.title).trim(),path:String(m.url),cover:extCover(p,String(m.thumbnail_url||''))}))
 ;(out as any).more=!!r?.hasNextPage
 return out}
export async function extSearch(p:any,query:string,page=1){return listOf(p,await ask(p,'search',{query,page:Math.max(1,page)}))}
export async function extPopular(p:any,page=1,latest=false){
 if(!latest)return listOf(p,await ask(p,'popular',{page:Math.max(1,page)}))
 // (A source without a list of what is new: its popular list instead.)
 try{return listOf(p,await ask(p,'latest',{page:Math.max(1,page)}))}
 catch(e:any){if(!/Unsupported|not supported|Not used/i.test(String(e?.message||e)))throw e;return listOf(p,await ask(p,'popular',{page:Math.max(1,page)}))}}

// ---- A title ------------------------------------------------------------------------------------
const STATUS:Record<number,string>={1:'Ongoing',2:'Completed',3:'Licensed',4:'Completed',5:'Cancelled',6:'On Hiatus'}
const KIND:Record<string,string>={ja:'Manga',ko:'Manhwa',zh:'Manhua'}
/** Chapters in reading order (sources give the newest first), one per number when a site has the
 *  same chapter from several teams (the team with most chapters; else the first listed), none that
 *  the site sells or has not opened yet. */
export function extChapters(rows:any[]){
 const ok=(Array.isArray(rows)?rows:[]).filter(c=>c&&c.url&&!c.locked).reverse()
 const num=(c:any)=>{const n=Number(c.chapter_number);return Number.isFinite(n)&&n>=0?n:null}
 const group=(c:any)=>String(c.scanlator||''),count=new Map<string,number>()
 for(const c of ok)count.set(group(c),(count.get(group(c))||0)+1)
 const best=new Map<number,any>(),out:any[]=[]
 for(const c of ok){const n=num(c)
  if(n==null){out.push(c);continue}
  const cur=best.get(n);if(!cur){best.set(n,c);out.push(c);continue}
  // (The same team twice under one number: two parts of a chapter, both kept.)
  if(group(c)===group(cur)){out.push(c);continue}
  if((count.get(group(c))||0)>(count.get(group(cur))||0)){best.set(n,c);out[out.indexOf(cur)]=c}}
 return out.map(c=>{const n=num(c),name=String(c.name||'').trim()
  return{name:name||(n!=null?t('Chapter {n}',{n}):t('Chapter')),path:String(c.url),releaseTime:Number(c.date_upload)>0?new Date(Number(c.date_upload)).toISOString():'',chapterNumber:n??undefined,scanlator:group(c)||undefined}})}
/** A title and its chapters. `name`: its name as the library knows it (the engine finds the title
 *  again by it when the source needs more than its address and the engine has lost it). */
export async function extDetails(p:any,path:string,name=''){
 // (One after the other: the engine asks the source once for both and keeps the answer for the
 // second; a source written for Mihon refuses to be asked twice at once for the same title.)
 const d=await ask(p,'details',{url:path,title:name}),c=await ask(p,'chapters',{url:path,title:name})
 if(forAdults(d?.contentRating))throw Error(t('This title is not available here.'))
 const genres=String(d?.genre||'').split(',').map((x:string)=>x.trim()).filter(Boolean)
 // (Said among the genres, as for MangaDex: a Japanese manga opens page by page, from the right.)
 const kind=KIND[String(d?.originalLanguage||'').toLowerCase().split('-')[0]]||(d?.readingMode==='RightToLeft'?'Manga':d?.readingMode==='LongStrip'&&!genres.some(g=>/^(manga|manhua)$/i.test(g))?'Manhwa':'')
 const people=[d?.author,d?.artist].map(x=>String(x||'').trim()).filter((x,i,all)=>x&&all.indexOf(x)===i)
 const chapters=extChapters(c?.chapters)
 const locked=(Array.isArray(c?.chapters)?c.chapters:[]).filter((x:any)=>x?.locked).length
 return{name:String(d?.title||'').trim(),path,cover:extCover(p,String(d?.thumbnail_url||'')),summary:String(d?.description||'').trim(),author:people.join(', '),
  status:STATUS[Number(d?.status)]||'Unknown',genres:[...(kind&&!genres.some(g=>g.toLowerCase()===kind.toLowerCase())?[kind]:[]),...genres].join(', '),chapters,
  ...(!chapters.length?{notice:locked?t('{source} only has chapters to buy or not yet open for this title.',{source:String(p?.name||'')}):t('{source} has no chapter to read for this title.',{source:String(p?.name||'')})}:{})}}

/** A chapter: its pictures in order, each asked through the engine as the source asks for it
 *  (its headers, its checks, a scrambled page put back together), as a page the picture reader shows. */
export async function extChapter(p:any,path:string,of?:{name?:string,path?:string}){
 // (`manga`, `title`: the chapter's title, for the engine to find the chapter again among its chapters.)
 const r=await ask(p,'pages',{url:path,name:'',manga:String(of?.path||''),title:String(of?.name||'')}),pages:any[]=Array.isArray(r?.pages)?r.pages:[]
 const base=engineBase()+'/api/v1/manga/'+encodeURIComponent(sidOf(p))+'/image?'
 const pics=pages.map((pg,i)=>{const pic=String(pg?.imageUrl||''),own=String(pg?.url||'');return pic||own?base+qs({index:i,page:pic?own:'',url:pic||own}):''}).filter(Boolean)
 if(!pics.length)throw Error(t('This chapter has no pictures.'))
 return comicHtml(pics)}
