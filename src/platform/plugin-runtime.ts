// LNReader book sources (plugins) running inside the app page, for Android (on the
// PC they run in the main process, electron/plugin-runner.cjs). Same small set of
// libraries; network requests go through the native HTTP layer (CapacitorHttp
// patches fetch, so there is no CORS limit and any header can be sent).
import {fetchTrustedBookPlugin} from '../lib/book-plugin-policy'
import * as cheerio from 'cheerio'
import dayjs from 'dayjs'
import * as htmlparser2 from 'htmlparser2'
import{FilterTypes,NovelStatus,makeStorage,aes,constants,genreFilter,withGenre}from'./plugin-libs'
import{challengeKind,staticCookies}from'../lib/site-check'
import{siteAddress}from'../lib/book-url'
import{t}from'../i18n'

const UA='Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36 NovelReader'
// A source may only reach web sites: not this device or the home network (the video
// engine and the phone link live there). Same rule as electron/book-web.cjs.
export function allowedBookUrl(url:string){
 let u:URL;try{u=new URL(String(url))}catch{return false}
 if(u.protocol!=='https:'&&u.protocol!=='http:')return false
 const h=u.hostname.replace(/^\[|\]$/g,'').toLowerCase()
 if(h==='localhost'||h.endsWith('.localhost')||h.endsWith('.local')||h.endsWith('.internal'))return false
 if(/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h))return false
 if(h==='::1'||h==='::'||/^f[cd][0-9a-f]{2}:/.test(h)||/^fe80:/.test(h)||/^::ffff:/.test(h))return false
 return true}
// ---- Site checks (Cloudflare…) on the phone -------------------------------------
// A check page is passed in a WebView inside the app (SiteCheckPlugin.java); the
// clearance cookie and the WebView's user agent (they go together) are then sent
// with every request to that site. Kept 6 hours; a check that did not help is not
// tried again for a while.
type Pass={cookie:string,ua:string,at:number}
const passes:Record<string,Pass>=(()=>{try{return JSON.parse(localStorage.getItem('siteChecks')||'{}')}catch{return{}}})()
const savePasses=()=>{try{localStorage.setItem('siteChecks',JSON.stringify(passes))}catch{}}
const solving=new Map<string,Promise<boolean>>(),useless=new Map<string,number>()
const siteCheck=():any=>(globalThis as any).Capacitor?.Plugins?.SiteCheck
function passFor(host:string):Pass|null{const p=passes[host];return p&&Date.now()-p.at<6*3600e3?p:null}
async function solve(url:string,strict:boolean,byHand=false):Promise<boolean>{
 const P=siteCheck();if(!P)return false
 const u=new URL(url),host=u.host
 if(byHand)useless.delete(host)
 else if(Date.now()<(useless.get(host)||0))return false
 // (By hand while a check of this site runs, or just after one that did not pass: a new one, shown.)
 if(solving.has(host)){const r=await solving.get(host)!;if(r||!byHand)return r;solving.delete(host)}
 const job=(async()=>{try{const r=await P.solve({url,show:strict||byHand,showNow:byHand,title:t('Site check: {site}',{site:host}),hint:t('This site checks that you are not a robot. Tick the box if one appears; this window closes by itself afterwards.'),cancel:t('Cancel')});if(r?.ok&&r.cookie){passes[host]={cookie:r.cookie,ua:r.userAgent||UA,at:Date.now()};savePasses();return true}
  useless.set(host,Date.now()+(strict?3:30)*60e3);return false}catch{return false}finally{setTimeout(()=>{if(solving.get(host)===job)solving.delete(host)},1500)}})()
 solving.set(host,job);return job}
export function siteCheckBusy(){return solving.size>0}
/** The site's check, opened by the person ("Pass the site check"): shown at once. */
export async function openSiteCheck(url:string):Promise<boolean>{if(!allowedBookUrl(url))return false;return solve(url,true,true)}
async function rawFetch(url:string,init:any){
 const host=(()=>{try{return new URL(url).host}catch{return''}})(),pass=passFor(host)
 const given=init.headers instanceof Headers?Object.fromEntries(init.headers.entries()):(init.headers||{})
 const headers:any={'User-Agent':pass?.ua||UA,Accept:'*/*','Accept-Language':'*','Sec-Fetch-Mode':'cors',...given}
 if(pass){headers['User-Agent']=pass.ua;const own=Object.keys(headers).find(k=>k.toLowerCase()==='cookie');headers[own||'Cookie']=(own?headers[own]+'; ':'')+pass.cookie}
 return fetch(url,{...init,headers})}
// (Each answer carries the site's address, not the phone's own one: lib/book-url.ts siteAddress.)
async function fetchApi(url:string,init:any={}){return siteAddress(await fetchSite(url,init),String(url),location.origin)}
async function fetchSite(url:string,init:any={}){if(!allowedBookUrl(url))throw Error('Address not allowed for a book source: '+String(url).slice(0,80))
 let r=await rawFetch(url,init)
 if(siteCheck()&&(r.status!==200||Number(r.headers.get('content-length')||0)<12000)){
  let text='';try{text=await r.clone().text()}catch{}
  const kind=challengeKind(r.status,r.headers,text)
  // A small page that only sets a fixed cookie and reloads: that cookie is sent from now on, no window.
  const fixed=kind==='script'?staticCookies(text):[]
  if(fixed.length){const host=new URL(url).host,old=passFor(host)
   passes[host]={cookie:[old?.cookie,...fixed.map(c=>c.name+'='+c.value)].filter(Boolean).join('; '),ua:old?.ua||UA,at:Date.now()};savePasses()
   const again=await rawFetch(url,init);let t2='';try{t2=await again.clone().text()}catch{}
   if(!challengeKind(again.status,again.headers,t2))return again}
  if(kind){const page=String(init.method||'GET').toUpperCase()==='GET'?url:new URL(url).origin+'/'
   if(await solve(page,kind==='strict'))r=await rawFetch(url,init)}}
 return r}
async function fetchText(url:string,init?:any,encoding?:string){try{const r=await fetchApi(url,init);if(!r.ok)return'';return new TextDecoder(encoding||'utf-8').decode(await r.arrayBuffer())}catch{return''}}
async function fetchFile(url:string,init?:any){try{const r=await fetchApi(url,init);if(!r.ok)return'';const b=new Uint8Array(await r.arrayBuffer());let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s)}catch{return''}}
const urlencode={encode:(s:string)=>encodeURIComponent(s),decode:(s:string)=>decodeURIComponent(s),parse:(s:string)=>Object.fromEntries(new URLSearchParams(s)),stringify:(o:any)=>new URLSearchParams(o).toString()}
// Each source keeps its own store for as long as the app runs.
const stores=new Map<string,any>();let currentPlugin=''
const storageFor=(u:string)=>{if(!stores.has(u))stores.set(u,makeStorage());return stores.get(u)}
function runtimeRequire(name:string):any{
 if(name==='cheerio')return cheerio;if(name==='dayjs')return dayjs;if(name==='htmlparser2')return htmlparser2;if(name==='urlencode')return urlencode
 if(name==='@libs/fetch')return{fetchApi,fetchText,fetchFile,fetchProto:async()=>{throw Error('fetchProto unsupported')}}
 if(name==='@libs/defaultCover')return{defaultCover:''}
 if(name==='@libs/novelStatus')return{NovelStatus}
 if(name==='@libs/filterInputs')return{FilterTypes,Filters:{}}
 if(name==='@libs/isAbsoluteUrl')return{isUrlAbsolute:(u:string)=>/^https?:\/\//i.test(u)}
 if(name==='@libs/storage')return storageFor(currentPlugin)
 if(name==='@libs/aes')return aes
 if(name==='@/types/constants')return constants
 if(name==='@/types/plugin')return{Plugin:{}}
 throw Error('Unsupported plugin dependency: '+name)
}
// ---- The sources' own place: a sandboxed frame and its worker ----
// Sources do not run in this page (it holds the native bridge, the library, the phone link):
// they run in a worker started by a frame with no origin of its own (sandbox), on another
// thread: no native bridge, none of the app's storage, no network (the frame's CSP, which the
// worker keeps), and a source stuck in a loop does not freeze the app (the frame is removed).
// Their requests come here (fetchApi above: web sites only, site checks). If that place
// cannot start (an old WebView), sources run in this page as before, and it is said so.
type Box={el:HTMLIFrameElement,port:MessagePort|null,ready:Promise<void>,gen:number,loaded:Set<string>}
let box:Box|null=null,boxGen=0,bseq=0,sandboxCode:Promise<string>|null=null,inPage=false
const bcalls=new Map<number,{ok:(v:any)=>void,ko:(e:any)=>void,box:Box}>()
const sandboxUrl=()=>new URL('plugin-sandbox.js',location.href).href
// (The page's own fetch, kept before anything replaces it: the closed-app check sends every other request through the phone.)
const ownFetch:typeof fetch=(globalThis as any).fetch?.bind(globalThis)
const codeOfSandbox=()=>sandboxCode||(sandboxCode=ownFetch(sandboxUrl()).then(r=>{if(!r.ok)throw Error('Book source sandbox: HTTP '+r.status);return r.text()}).catch(e=>{sandboxCode=null;throw e}))
function closeBox(b:Box,why:string){
 if(box===b)box=null
 for(const[id,c]of bcalls)if(c.box===b){bcalls.delete(id);c.ko(Error(why))}
 try{b.port?.close()}catch{};try{b.el.remove()}catch{}}
async function answerFetch(b:Box,m:any){
 const reply=(msg:any,transfer:Transferable[]=[])=>{if(box===b)b.port?.postMessage({op:'fetched',fid:m.fid,...msg},transfer)}
 try{
  if(!b.loaded.has(String(m.plugin)))throw Error('Unknown book source')
  const init=m.init&&typeof m.init==='object'?{...m.init}:{}
  if(Array.isArray(init.headers))init.headers=Object.fromEntries(init.headers)
  // (The native HTTP layer takes a form or a text as text: the bytes of the source's body go back to text.)
  if(init.body instanceof ArrayBuffer)init.body=new TextDecoder().decode(init.body)
  const r=await fetchApi(String(m.url),init)
  const body=await r.arrayBuffer(),headers:string[][]=[];r.headers.forEach((v,k)=>headers.push([k,v]))
  reply({status:r.status,statusText:r.statusText||'',headers,url:r.url||'',redirected:!!r.redirected,body},[body])
 }catch(e:any){reply({error:String(e?.message||e).slice(0,300)})}}
function openBox():Box{
 if(box)return box
 const el=document.createElement('iframe'),src=sandboxUrl()
 el.setAttribute('sandbox','allow-scripts');el.setAttribute('aria-hidden','true');el.setAttribute('title','Book sources');el.tabIndex=-1
 el.style.cssText='position:fixed;left:-10px;top:-10px;width:1px;height:1px;border:0;opacity:0;pointer-events:none'
 el.srcdoc=`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${src} 'unsafe-eval'; worker-src blob:"><script src="${src}"></script>`
 const b:Box={el,port:null,gen:++boxGen,loaded:new Set(),ready:null as any}
 b.ready=new Promise<void>((ok,ko)=>{
  const timer=setTimeout(()=>{removeEventListener('message',onFrame);closeBox(b,'The book source page did not start');ko(Error('The book source page did not start'))},20000)
  const onFrame=async(e:MessageEvent)=>{
   if(e.source!==el.contentWindow||!e.data)return
   if(e.data.op==='frame'){try{el.contentWindow!.postMessage({op:'boot',code:await codeOfSandbox()},'*')}catch(err){clearTimeout(timer);removeEventListener('message',onFrame);closeBox(b,String(err));ko(err)}}
   else if(e.data.op==='port'&&e.ports?.[0]){removeEventListener('message',onFrame);b.port=e.ports[0];(globalThis as any).__nrBookFrameBridge=!!e.data.bridge
    b.port.onmessage=ev=>{const m=ev.data;if(!m||typeof m!=='object')return
     if(m.op==='ready'){clearTimeout(timer);ok();return}
     if(m.op==='fetch'){answerFetch(b,m);return}
     if(m.op==='done'||m.op==='fail'){const c=bcalls.get(m.id);if(!c)return;bcalls.delete(m.id);if(m.op==='done')c.ok(m.value);else{const er=m.error||{},err:any=Error(String(er.message||'Book source error'));err.name=String(er.name||'Error');if(er.stack)err.stack=String(er.stack);if(er.code)err.code=er.code;if(er.status)err.status=er.status;c.ko(err)}}}}}
  addEventListener('message',onFrame)})
 b.ready.catch(()=>{})
 document.body.appendChild(el)
 box=b;return b}
// One question to the sources' place; past its time, the place is checked and removed if it no longer answers.
async function askBox(msg:any,ms:number):Promise<any>{
 const b=openBox();await b.ready
 if(box!==b)throw Error('The book source page closed')
 return new Promise((ok,ko)=>{const id=++bseq
  const timer=setTimeout(()=>{if(bcalls.delete(id)){ko(Error('Book source timeout'));checkBox(b)}},ms)
  bcalls.set(id,{ok:v=>{clearTimeout(timer);ok(v)},ko:e=>{clearTimeout(timer);ko(e)},box:b})
  b.port!.postMessage({...msg,id})})}
function checkBox(b:Box){
 if(box!==b)return
 const id=++bseq,timer=setTimeout(()=>{bcalls.delete(id);console.warn('[books] a book source stopped answering: its page is closed');closeBox(b,'A book source stopped answering')},3000)
 bcalls.set(id,{ok:()=>clearTimeout(timer),ko:()=>clearTimeout(timer),box:b})
 b.port?.postMessage({op:'ping',id})}
// (How long one call may take there: a site check window can add two minutes to the usual limits.)
const BOX_MS:Record<string,number>={searchNovels:150e3,popularNovels:150e3,parseNovel:190e3,parseChapter:150e3,resolveUrl:30e3}
const cache=new Map<string,Promise<any>>()
function loadInPage(url:string,code:string){currentPlugin=url;const module:any={exports:{}}
 // eslint-disable-next-line no-new-func
 new Function('module','exports','require','fetch',code)(module,module.exports,runtimeRequire,fetchApi);return module.exports.default||module.exports}
export function loadPlugin(url:string){
 const c=cache.get(url)
 if(c&&!(c as any).box||c&&(c as any).box===box)return c!
 const job:any=(async()=>{const code=await fetchTrustedBookPlugin(url)
  if(!inPage){
   try{
    const b=openBox();await b.ready;job.box=b
    b.loaded.add(url)
    const meta=await askBox({op:'load',url,code},10000)
    const mod:any={filters:meta?.filters||undefined}
    for(const fn of meta?.fns||[])mod[fn]=(...args:any[])=>{if(box!==b)return Promise.reject(Error('The book source page closed'));return askBox({op:'call',url,fn,args},BOX_MS[fn]||60e3)}
    ;(globalThis as any).__nrBookSandbox='worker'
    return mod
   }catch(e:any){
    if(!/did not start/.test(String(e?.message)))throw e
    // The sources' own place cannot start here: they run in this page, as before.
    inPage=true;console.warn('[books] book sources run in the app page: their sandbox does not start here')
   }}
  ;(globalThis as any).__nrBookSandbox='page'
  return loadInPage(url,code)})().catch((e:any)=>{cache.delete(url);throw e})
 cache.set(url,job)
 return job
}
// Time limit of a call; a site check in progress (maybe waiting for a click) pauses it,
// up to two more minutes.
const timeout=<T,>(p:Promise<T>,ms:number,msg:string)=>{let timer:any;return Promise.race([p,new Promise<T>((_,rej)=>{const end=Date.now()+ms+120e3;const tick=()=>{if(siteCheckBusy()&&Date.now()<end){timer=setTimeout(tick,500);return}rej(Error(msg));if(box)checkBox(box)/* (still answering?) */};timer=setTimeout(tick,ms)})]).finally(()=>clearTimeout(timer))}
const card=(plugin:any)=>(x:any)=>({name:x.name,path:x.path,cover:x.cover,sourceId:plugin.id,sourceName:plugin.name,lang:plugin.lang})
export async function search(plugin:any,query:string){const p=await loadPlugin(plugin.url);if(!p||typeof p.searchNovels!=='function')throw Error('searchNovels unavailable');return(((await timeout(p.searchNovels(query,1),15000,'Search timeout')) as any[])||[]).map(card(plugin))}
export async function genres(plugin:any){const p=await loadPlugin(plugin.url);return genreFilter(p?.filters)?.options||[]}
export async function popular(plugin:any,page=1,latest=false,genre:any=''){const p=await loadPlugin(plugin.url);if(!p||typeof p.popularNovels!=='function')throw Error('popularNovels unavailable');let filters:any={};for(const[k,f]of Object.entries(p.filters||{}))if(f&&typeof f==='object')filters[k]={type:(f as any).type,value:(f as any).value};if(genre!==''&&genre!=null)filters=withGenre(filters,genreFilter(p.filters),genre);return(((await timeout(p.popularNovels(Number(page)||1,{showLatestNovels:!!latest&&!genre,filters}),18000,'Timeout')) as any[])||[]).map(card(plugin))}
// (A long novel can take many pages to list its chapters: one minute, not for ever.)
export async function parseNovel(plugin:any,path:string){const p=await loadPlugin(plugin.url);if(!p||typeof p.parseNovel!=='function')throw Error('parseNovel unavailable');return allChapters(p,path,await timeout(p.parseNovel(path),60000,'Novel timeout'))}
// Sources that list their chapters page by page (LNReader's totalPages + parsePage: Sunovels,
// Rewayat Club, LightNovelVF, Ranobes…): every page is asked, a few at a time, within a
// minute. Without a number of pages, pages are asked one after another until one brings nothing new.
export async function allChapters(p:any,path:string,novel:any){
 if(!novel||typeof p.parsePage!=='function')return novel
 const have:any[]=Array.isArray(novel.chapters)?novel.chapters:[],total=Math.floor(Number(novel.totalPages))
 const known=Number.isFinite(total)&&total>=1
 if(have.length&&(!known||total<2))return novel
 const seen=new Set(have.map(c=>c?.path)),chapters=[...have],end=Date.now()+60e3,MAX=300
 const page=async(i:number):Promise<any[]|null>=>{try{const r:any=await timeout(p.parsePage(path,String(i)),20000,'Page timeout');return Array.isArray(r?.chapters)?r.chapters:[]}catch{return null}}
 const add=(list:any[]|null|undefined)=>{let n=0;for(const c of list||[])if(c?.path&&!seen.has(c.path)){seen.add(c.path);chapters.push(c);n++}return n}
 if(known){
  const todo:number[]=[];for(let i=have.length?2:1;i<=Math.min(total,MAX);i++)todo.push(i)
  const got=new Map<number,any[]|null>()
  await Promise.all(Array.from({length:3},async()=>{while(todo.length&&Date.now()<end){const i=todo.shift()!;got.set(i,await page(i))}}))
  for(let i=1;i<=Math.min(total,MAX);i++)add(got.get(i))
 }else for(let i=1;i<=MAX&&Date.now()<end;i++){const list=await page(i);if(!list||!add(list))break}
 return{...novel,chapters}
}
export async function parseChapter(plugin:any,path:string){const p=await loadPlugin(plugin.url);if(!p||typeof p.parseChapter!=='function')throw Error('parseChapter unavailable');return timeout(p.parseChapter(path),18000,'Chapter timeout')}
