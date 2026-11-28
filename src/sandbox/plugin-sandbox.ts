// Book sources (LNReader plugins) run here, in a page of their own that reaches nothing of
// the app: on the phone a sandboxed frame (no native bridge, none of the app's storage), on
// the PC a hidden sandboxed window (no Node). It has no network either (CSP connect-src
// 'none'; on the PC every request of that window is also refused): a source's requests are
// asked to the app, which applies its rules (web sites only, cookies per source, site
// checks). Built on its own as /plugin-sandbox.js (vite.config.ts).
//   from the app: {op:'load',id,url,code} {op:'call',id,url,fn,args} {op:'fetched',fid,…} {op:'ping',id}
//   to the app:   {op:'ready'} {op:'done',id,value} {op:'fail',id,error} {op:'fetch',fid,plugin,url,init} {op:'abort',fid}
//   (the phone's frame first says {op:'frame'}, gets {op:'boot',code} and answers with a port: {op:'port'})
import * as cheerio from 'cheerio'
import dayjs from 'dayjs'
import * as htmlparser2 from 'htmlparser2'
import{FilterTypes,NovelStatus,makeStorage,aes,constants,pluginError}from'../platform/plugin-libs'
import{fixSource}from'./book-fixes'

const g:any=globalThis
// Where this script runs:
// - the phone's sandboxed frame: it only starts the worker that runs the sources (its own
//   thread: a source stuck in a loop does not freeze the app, and the frame is removed to
//   stop it) and hands the app a direct line to it;
// - that worker, or the PC's hidden window (a process of its own): the sources run here.
const inWorker=typeof g.WorkerGlobalScope!=='undefined'&&g instanceof g.WorkerGlobalScope
const inFrame=!inWorker&&!!g.parent&&g.parent!==g
type Link={send:(m:any,transfer?:Transferable[])=>void,on:(cb:(m:any)=>void)=>void}
function lineOn(take:(got:(port:MessagePort)=>void)=>void):Link{
 let port:MessagePort|null=null
 const queue:any[]=[],handlers:((m:any)=>void)[]=[]
 take(p=>{if(port)return;port=p;port.onmessage=e=>{for(const h of handlers)h(e.data)};for(const[m,t]of queue.splice(0))port.postMessage(m,t)})
 return{send:(m,t=[])=>{if(port)port.postMessage(m,t);else queue.push([m,t])},on:cb=>{handlers.push(cb)}}}
function frameBoot(){
 // (An old Android WebView may show its native bridge to every frame: taken away; the sources never run here anyway.)
 try{if(typeof g.androidBridge!=='undefined')delete g.androidBridge}catch{}
 let started=false
 addEventListener('message',e=>{
  if(e.source!==g.parent||started||!e.data||e.data.op!=='boot')return
  started=true
  const worker=new Worker(URL.createObjectURL(new Blob([String(e.data.code)],{type:'text/javascript'})))
  const ch=new MessageChannel()
  worker.postMessage({op:'port'},[ch.port1])
  g.parent.postMessage({op:'port',bridge:typeof g.androidBridge!=='undefined'},'*',[ch.port2])})
 g.parent.postMessage({op:'frame'},'*')}

function startRuntime(link:Link){
const send=(m:any)=>link.send(m)
// ---- Requests, asked to the app ----
let seq=0
const waiting=new Map<number,{ok:(r:Response)=>void,ko:(e:any)=>void}>()
const abortError=()=>{try{return new DOMException('The operation was aborted.','AbortError')}catch{const e=new Error('The operation was aborted.');e.name='AbortError';return e}}
// What a request asks, as plain data (a form or a URLSearchParams body becomes bytes with its type).
async function plain(init:any){
 const out:any={method:String(init?.method||'GET').toUpperCase(),headers:[] as string[][]}
 try{new Headers(init?.headers||{}).forEach((v,k)=>out.headers.push([k,v]))}catch{}
 if(init?.body!=null&&out.method!=='GET'&&out.method!=='HEAD'){
  const r=new Response(init.body);out.body=await r.arrayBuffer()
  const type=r.headers.get('content-type');if(type&&!out.headers.some((h:string[])=>h[0]==='content-type'))out.headers.push(['content-type',type])}
 // (Cookies and the kind of request are the app's business: only these are passed on.)
 for(const k of['redirect','referrer','referrerPolicy','cache'])if(typeof init?.[k]==='string')out[k]=init[k]
 return out}
const NO_BODY=new Set([204,205,304])
function toResponse(m:any):Response{
 const status=m.status>=200&&m.status<=599?m.status:502
 const headers=new Headers();for(const[k,v]of m.headers||[]){try{headers.append(k,v)}catch{}}
 const text=/^[\t\x20-\x7e]*$/.test(String(m.statusText||''))?String(m.statusText||''):''
 const r=new Response(NO_BODY.has(status)?null:(m.body??null),{status,statusText:text,headers})
 try{Object.defineProperty(r,'url',{value:String(m.url||'')});Object.defineProperty(r,'redirected',{value:!!m.redirected})}catch{}
 return r}
function fetchFor(plugin:string){
 return function fetchApi(input:any,init:any={}):Promise<Response>{
  const url=typeof input==='string'?input:input instanceof URL?input.href:String(input?.url||input)
  const signal=init?.signal
  return new Promise((ok,ko)=>{
   if(signal?.aborted)return ko(abortError())
   plain(init).then(req=>{
    const fid=++seq;waiting.set(fid,{ok,ko})
    signal?.addEventListener?.('abort',()=>{if(waiting.delete(fid)){send({op:'abort',fid});ko(abortError())}},{once:true})
    send({op:'fetch',fid,plugin,url,init:req})},ko)})}}
function libsFor(plugin:string){
 const fetchApi=fetchFor(plugin)
 const fetchText=async(u:string,init?:any,encoding?:string)=>{try{const r=await fetchApi(u,init);if(!r.ok)return'';return new TextDecoder(encoding||'utf-8').decode(await r.arrayBuffer())}catch{return''}}
 const fetchFile=async(u:string,init?:any)=>{try{const r=await fetchApi(u,init);if(!r.ok)return'';const b=new Uint8Array(await r.arrayBuffer());let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s)}catch{return''}}
 return{fetchApi,fetchText,fetchFile,fetchProto:async()=>{throw Error('fetchProto unsupported')}}}

// ---- The libraries LNReader gives its sources ----
const urlencode={encode:(s:string)=>encodeURIComponent(s),decode:(s:string)=>decodeURIComponent(s),parse:(s:string)=>Object.fromEntries(new URLSearchParams(s)),stringify:(o:any)=>new URLSearchParams(o).toString()}
const stores=new Map<string,any>()
function requireFor(plugin:string,net:ReturnType<typeof libsFor>){
 return function runtimeRequire(name:string):any{
  switch(name){
   case'cheerio':return cheerio
   case'dayjs':return dayjs
   case'htmlparser2':return htmlparser2
   case'urlencode':return urlencode
   case'@libs/fetch':return net
   case'@libs/defaultCover':return{defaultCover:''}
   case'@libs/novelStatus':return{NovelStatus}
   case'@libs/filterInputs':return{FilterTypes,Filters:{}}
   case'@libs/isAbsoluteUrl':return{isUrlAbsolute:(u:string)=>/^https?:\/\//i.test(u)}
   case'@libs/storage':if(!stores.has(plugin))stores.set(plugin,makeStorage());return stores.get(plugin)
   case'@libs/aes':return aes
   case'@libs/pluginError':return pluginError
   case'@/types/constants':return constants
   case'@/types/plugin':return{Plugin:{}}
  }
  throw Error('Unsupported plugin dependency: '+name)}}

// ---- Sources ----
const plugins=new Map<string,any>()
function load(url:string,code:string){
 // (A source repaired here runs in place of the official one, for that version only: book-fixes.ts.)
 code=fixSource(url,code)
 const module:any={exports:{}},net=libsFor(url)
 // (A source that calls fetch directly gets ours too, never the page's.)
 // eslint-disable-next-line no-new-func
 new Function('module','exports','require','fetch',String(code))(module,module.exports,requireFor(url,net),net.fetchApi)
 const p=module.exports.default||module.exports;plugins.set(url,p)
 return{filters:plainData(p?.filters)??null,fns:['searchNovels','popularNovels','parseNovel','parsePage','parseChapter','resolveUrl'].filter(f=>typeof p?.[f]==='function')}}
// What goes back to the app is plain data (a source may leave functions or odd objects in it).
function plainData(v:any){if(v===undefined)return undefined;try{return structuredClone(v)}catch{try{return JSON.parse(JSON.stringify(v))}catch{return null}}}
async function call(url:string,fn:string,args:any[]){
 const p=plugins.get(url);if(!p)throw Error('Book source not loaded')
 if(typeof p[fn]!=='function')throw Error(fn+' unavailable')
 return plainData(await p[fn](...(Array.isArray(args)?args:[])))}

const errorOf=(e:any)=>({name:String(e?.name||'Error'),message:String(e?.message||e),stack:String(e?.stack||'').slice(0,2000),code:typeof e?.code==='string'?e.code:undefined,status:typeof e?.status==='number'?e.status:undefined})
link.on(async(m:any)=>{
 if(!m||typeof m!=='object')return
 if(m.op==='fetched'){const w=waiting.get(m.fid);if(!w)return;waiting.delete(m.fid);if(m.error)w.ko(new TypeError(String(m.error)));else{try{w.ok(toResponse(m))}catch(e){w.ko(e)}}return}
 if(m.op==='ping'){send({op:'done',id:m.id,value:'pong'});return}
 if(m.op!=='load'&&m.op!=='call')return
 try{const value=m.op==='load'?load(String(m.url),String(m.code)):await call(String(m.url),String(m.fn),m.args);send({op:'done',id:m.id,value})}
 catch(e){send({op:'fail',id:m.id,error:errorOf(e)})}})
send({op:'ready'})
}

if(inFrame)frameBoot()
else if(inWorker)startRuntime(lineOn(got=>{g.addEventListener('message',(e:MessageEvent)=>{if(e.data&&e.data.op==='port'&&e.ports&&e.ports[0])got(e.ports[0])})}))
// The PC's hidden window: a port its preload hands once, to the first one who asks (this
// script, before any source runs).
else startRuntime(lineOn(got=>{const take=(e:MessageEvent)=>{if(e.source!==g||!e.data||e.data.nrPort!=='book-sandbox'||!e.ports||!e.ports[0])return;removeEventListener('message',take);got(e.ports[0])};addEventListener('message',take);postMessage({nrWant:'book-sandbox'},'*')}))
