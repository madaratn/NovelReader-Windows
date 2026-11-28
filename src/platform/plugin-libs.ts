import {gcm} from '@noble/ciphers/aes'
// The "@libs/…" modules LNReader gives to its book sources (Android copy of
// electron/plugin-libs.cjs: keep both the same).
export const FilterTypes={TextInput:'Text',Picker:'Picker',CheckboxGroup:'Checkbox',Switch:'Switch',ExcludableCheckboxGroup:'XCheckbox'}
export const NovelStatus={Unknown:'Unknown',Ongoing:'Ongoing',Completed:'Completed',Licensed:'Licensed',PublishingFinished:'Publishing Finished',Cancelled:'Cancelled',OnHiatus:'On Hiatus',Inactive:'Inactive'}
export function makeStorage(){
 const m=new Map<string,{value:any,expires?:number}>()
 const live=(k:string)=>{const x=m.get(k);if(!x)return undefined;if(x.expires&&Date.now()>x.expires){m.delete(k);return undefined}return x}
 const storage={
  set:(key:string,value:any,expires?:any)=>{m.set(String(key),{value,expires:expires instanceof Date?expires.getTime():(typeof expires==='number'?expires:undefined)})},
  get:(key:string,raw?:boolean)=>{const x=live(String(key));return raw?x:x&&x.value},
  getAllKeys:()=>Array.from(m.keys()).filter(k=>live(k)),
  delete:(key:string)=>{m.delete(String(key))},
  clearAll:()=>m.clear(),
  getItem:async(key:string)=>{const x=live(String(key));return x?x.value:null},
  setItem:async(key:string,value:any)=>{m.set(String(key),{value})},
 }
 const web={get:()=>undefined,getItem:()=>null,setItem:()=>{}}
 return{storage,localStorage:web,sessionStorage:web}}

export const aes={gcm}
// @libs/pluginError (LNReader): errors a source throws with a code, and checks of an answer
// (NovelFire, Novel Phoenix… cannot even start without it).
export const PluginError={Captcha:'Captcha error, please open in webview',Cloudflare:'Cloudflare is blocking requests. Try again later.',RateLimited:'Too many requests (429). Please try again later.',NotFound:'Content not found (404), it may have been removed from this source.',NovelNotFound:'Novel not found (404), it may have been removed from this source.',ChapterNotFound:'Chapter not found (404), it may have been removed from this source.',AuthRequired:'Authentication required. Please log in via WebView.',EmptyContent:'No readable content was found.',InvalidResponse:'Invalid response from source.',NetworkError:'Could not reach site, please try to open in webview.'}
const ERROR_CODES:string[]=Object.values(PluginError),BY_STATUS:Record<number,string>={401:PluginError.AuthRequired,403:PluginError.Cloudflare,404:PluginError.NotFound,429:PluginError.RateLimited,503:PluginError.Cloudflare}
const CHALLENGE_TITLES=['bot verification','you are being redirected...','un instant...','one moment...','just a moment...','redirecting...','attention required! | cloudflare']
const hostBase=(u:string)=>{const m=String(u).match(/^https?:\/\/([^/?#]+)/i);const h=(m?m[1]:'').toLowerCase().replace(/^www\./,'');if(!h)return'';const p=h.split('.');if(p.length>1)p.pop();return p.join('.')}
function createPluginError(code:string,o:{status?:number,message?:string,url?:string}={}){const e:any=new Error(o.message||code);e.name='PluginError';e.code=code;if(o.status!==undefined)e.status=o.status;if(o.url)e.url=o.url;return e}
function httpError(status:number,message?:string,url?:string){const code=BY_STATUS[status]??PluginError.NetworkError;return createPluginError(code,{status,message:message||(code===PluginError.NetworkError&&status?`Could not reach site (${status}), please try to open in webview.`:code),url})}
function checkResponse(r:any,o:any={}){if(r.ok||(o.search&&r.status===404))return r;if(r.status===404&&o.notFoundCode)throw createPluginError(o.notFoundCode,{status:r.status,message:o.message,url:r.url||undefined});throw httpError(r.status,o.message,r.url||undefined)}
function isChallengeHtml(html:string,req?:string,res?:string){if(req&&res){const a=hostBase(req),b=hostBase(res);if(a&&b&&a!==b)return true}const m=String(html||'').match(/<title[^>]*>([^<]*)<\/title>/i);const t=m?m[1].trim().toLowerCase():'';if(!t)return false;return CHALLENGE_TITLES.includes(t)||/\bcloudflare\b/i.test(t)}
function assertNoChallenge(html:string,req?:string,res?:string,message?:string){if(isChallengeHtml(html,req,res))throw createPluginError(PluginError.Captcha,{status:403,message,url:res||req})}
const isPluginError=(e:any)=>e instanceof Error&&typeof (e as any).code==='string'&&ERROR_CODES.includes((e as any).code)
export const pluginError={PluginError,createPluginError,httpError,checkResponse,isChallengeHtml,assertNoChallenge,isPluginError}
export const constants={NovelStatus:{...NovelStatus,STUB:'STUB'},PluginError,defaultCover:''}
// Genre filter of an LNReader source (same as electron/plugin-libs.cjs).
export type GenreFilter={key:string,type:string,options:{label:string,value:any}[]}
export function genreFilter(filters:any):GenreFilter|null{
 let best:any=null
 for(const[key,f]of Object.entries<any>(filters||{})){
  if(!f||typeof f!=='object'||!Array.isArray(f.options)||f.options.length<3)continue
  const name=(key+' '+(f.label||'')).toLowerCase()
  if(!/genre|tag|categor|género|catégorie|kategorie|жанр/.test(name))continue
  if(!['Picker','Checkbox','XCheckbox'].includes(f.type))continue
  const options=f.options.map((o:any)=>({label:String(o.label??o.name??o.value??''),value:o.value??o.label})).filter((o:any)=>o.label&&o.value!==''&&o.value!=null&&!/^(all|any|tous|todos|none|-)$/i.test(o.label))
  if(options.length<3)continue
  const score=(/genre/.test(name)?2:0)+(f.type==='Picker'?0:1)
  if(!best||score>best.score)best={key,type:f.type,options,score}}
 return best&&{key:best.key,type:best.type,options:best.options}}
export function withGenre(filters:any,gf:GenreFilter|null,value:any){
 if(!gf||value==null||value==='')return filters
 const v=gf.type==='Picker'?value:gf.type==='Checkbox'?[value]:{include:[value],exclude:[]}
 return{...filters,[gf.key]:{type:gf.type,value:v}}}
