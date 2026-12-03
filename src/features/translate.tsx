// Translate a chapter: every paragraph is translated (keeping italics and the
// layout) and shown in place of the original; one click switches back.
// Two translators: Google (online, the default) and Firefox's offline translator on this device
// (src/lib/offline-translate.ts). When Google refuses or cannot be reached, the offline one takes
// over by itself if its languages are already on the device; otherwise the reader offers to
// download them (the error carries "offline": what it would download).
import React,{useEffect,useState}from'react'
import{t,getLang}from'../i18n'
import{lsGet,lsSet}from'../lib/util'
import{translationKey,savedTranslation,saveTranslation}from'../lib/translation-store'
import{offlineTranslate,offlineMissingBytes,offlineStorage,deleteOfflineFiles,type OfflineProgress}from'../lib/offline-translate'

export const TRANSLATE_LANGS:[string,string][]=[['fr','Français'],['en','English'],['es','Español'],['de','Deutsch'],['it','Italiano'],['pt','Português'],['ar','العربية'],['ja','日本語'],['ko','한국어'],['zh-CN','中文'],['ru','Русский'],['tr','Türkçe']]
export const translateTarget=()=>lsGet('translateTo')||getLang()
const autoMap=():Record<string,string>=>{try{return JSON.parse(lsGet('translateNovels')||'{}')||{}}catch{return{}}}
export const autoTranslateFor=(novelId:string)=>autoMap()[novelId]||''
export const setAutoTranslate=(novelId:string,lang:string)=>{const m=autoMap();if(lang)m[novelId]=lang;else delete m[novelId];lsSet('translateNovels',JSON.stringify(m))}

export type TranslateEngine='google'|'offline'
export const translateEngine=():TranslateEngine=>lsGet('translateEngine')==='offline'?'offline':'google'
export const setTranslateEngine=(e:TranslateEngine)=>lsSet('translateEngine',e)
export const megabytes=(bytes:number)=>t('{n} MB',{n:Math.max(1,Math.round(bytes/1e6))})
// How the last translation was made: "fellBack" when Google refused and the offline translator did it.
let last:{by:TranslateEngine,fellBack:boolean}={by:'google',fellBack:false}
export const lastTranslation=()=>last
const googleRefused=(e:any)=>{const c=translationError(e).code;return c==='rate-limited'||c==='unreachable'}

// Paragraphs (HTML) through the chosen translator, with the offline one taking over when Google
// refuses and its languages are on the device. "offline": this time, the offline translator.
export async function translateTexts(texts:string[],to:string,opts:{offline?:boolean,onProgress?:(p:OfflineProgress)=>void}={}):Promise<string[]>{
 if(opts.offline||translateEngine()==='offline'||!window.novelReader.translate){last={by:'offline',fellBack:false};return offlineTranslate(texts,to,{onProgress:opts.onProgress})}
 try{const out=await window.novelReader.translate({texts,to});last={by:'google',fellBack:false};return out}
 catch(e:any){
  if(!googleRefused(e))throw e
  const missing=await offlineMissingBytes(texts,to)
  if(missing===0){const out=await offlineTranslate(texts,to,{onProgress:opts.onProgress});last={by:'offline',fellBack:true};return out}
  if(missing>0)throw Object.assign(e instanceof Error?e:new Error(String(e)),{offline:{size:missing}})
  throw e
 }
}

const BLOCKS='h1,h2,h3,h4,h5,p,li,blockquote,td,figcaption,div'
// Translate the safe chapter HTML; returns new HTML with the same structure. A chapter already
// translated into that language comes from the device (src/lib/translation-store.ts); the
// offline translator's are kept apart ("@offline"), and used with Google too.
export async function translateChapterHtml(html:string,to:string,opts:{offline?:boolean,onProgress?:(p:OfflineProgress)=>void}={}){
 const offline=opts.offline||translateEngine()==='offline'
 const keyOf=(by:TranslateEngine)=>translationKey(by==='offline'?to+'@offline':to,html)
 const saved=offline?await savedTranslation(keyOf('offline')):(await savedTranslation(keyOf('google')))??(await savedTranslation(keyOf('offline')))
 if(saved!=null)return saved
 const doc=new DOMParser().parseFromString('<body>'+html+'</body>','text/html')
 let blocks=[...doc.body.querySelectorAll<HTMLElement>(BLOCKS)].filter(e=>!e.querySelector(BLOCKS)&&(e.textContent||'').trim())
 if(!blocks.length){ // plain text chapter: one paragraph per line
  const lines=(doc.body.textContent||'').split(/\n+/).map(x=>x.trim()).filter(Boolean)
  doc.body.innerHTML='';for(const l of lines){const p=doc.createElement('p');p.textContent=l;doc.body.appendChild(p)}
  blocks=[...doc.body.querySelectorAll<HTMLElement>('p')]
 }
 const out=await translateTexts(blocks.map(b=>b.innerHTML),to,opts)
 blocks.forEach((b,i)=>{b.innerHTML=out[i]??b.innerHTML})
 const result=doc.body.innerHTML
 saveTranslation(keyOf(last.by),result)
 return result
}
// What went wrong, and the technical details (the result of each address), also when the error
// crossed from the PC's main process (electron/translate.cjs, src/lib/translate-service.ts).
const CODES=/^(rate-limited|unreachable|offline-unsupported|offline-download|offline-failed)(?:\s+—\s+([\s\S]*))?$/
export function translationError(e:any):{code:string,details:string}{
 const raw=String(e?.message||e||'').replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/,'').trim()
 const m=CODES.exec(raw)
 return m?{code:m[1],details:m[2]||''}:{code:'failed',details:raw}
}
export const isRateLimited=(e:any)=>translationError(e).code==='rate-limited'
// The reader's message: a sentence (no colon, so it is shown as it is and not taken for a source
// error), then " — " and the details. "again": the reader tries the chapter again in a minute.
export function translationMessage(e:any,again?:boolean){
 const{code,details}=translationError(e)
 const sentence=code==='rate-limited'?(again?t('Google is limiting translations from your connection for now. NovelReader will try this chapter again in a minute.'):t('Google is still limiting translations from your connection. Try again in a few minutes, or switch between Wi-Fi and mobile data.'))
  :code==='unreachable'?t('Google Translate cannot be reached from your network. Check your internet connection. A DNS filter or an ad blocker can also block it.')
  :code==='offline-unsupported'?t('The offline translator does not have these languages.')
  :code==='offline-download'?t('The offline translator could not be downloaded. Check your internet connection, then try again.')
  :code==='offline-failed'?t('The offline translator failed on this chapter. Try again, or use Google Translate.')
  :t('Translation failed. Try again in a moment.')
 return details?sentence+' — '+details:sentence
}

// Toolbar button + small menu (target language, always translate this novel).
export function TranslateControl({active,busy,onTranslate,onOriginal,novelId}:{active:boolean,busy:boolean,onTranslate:(lang:string)=>void,onOriginal:()=>void,novelId:string}){
 const[open,setOpen]=useState(false),[lang,setLang]=useState(translateTarget),[auto,setAuto]=useState(()=>!!autoTranslateFor(novelId)),[engine,setEngine]=useState<TranslateEngine>(translateEngine),[kept,setKept]=useState(0)
 useEffect(()=>{setAuto(!!autoTranslateFor(novelId))},[novelId])
 // What the offline translator keeps on this device, shown in the menu.
 useEffect(()=>{if(!open)return;let live=true;offlineStorage().then(s=>{if(live)setKept(s.bytes)});return()=>{live=false}},[open,busy])
 if(!window.novelReader.translate)return null
 return <span className="translate-ctl">
  <button className={'themebtn translate-toggle'+(active?' on':'')} aria-pressed={active} disabled={busy} title={active?t('Show the original'):t('Translate this chapter')} aria-label={active?t('Show the original'):t('Translate this chapter')} onClick={()=>active?onOriginal():onTranslate(lang)}>{busy?'…':<span className="glyph" data-glyph="文A" aria-hidden="true"/>}</button>
  <button className="themebtn translate-more" aria-expanded={open} aria-label={t('Translation settings')} title={t('Translation settings')} onClick={()=>setOpen(o=>!o)}>▾</button>
  {open&&<div className="translate-menu" role="dialog" aria-label={t('Translation settings')}>
   <label>{t('Translate into')}<select name="to" value={lang} onChange={e=>{setLang(e.target.value);lsSet('translateTo',e.target.value);if(auto)setAutoTranslate(novelId,e.target.value);if(active)onTranslate(e.target.value)}}>{TRANSLATE_LANGS.map(([c,n])=><option key={c} value={c}>{n}</option>)}</select></label>
   <label className="tts-check"><input type="checkbox" checked={auto} onChange={e=>{setAuto(e.target.checked);setAutoTranslate(novelId,e.target.checked?lang:'');if(e.target.checked&&!active)onTranslate(lang)}}/> {t('Always translate this novel')}</label>
   <label>{t('Translator')}<select name="engine" value={engine} onChange={e=>{const v=e.target.value as TranslateEngine;setEngine(v);setTranslateEngine(v);if(active)onTranslate(lang)}}><option value="google">{t('Google Translate (online)')}</option><option value="offline">{t('On this device (offline, no limit)')}</option></select></label>
   <small>{engine==='offline'?t('Firefox’s offline translator, on this device: no limit, and no internet once a language is downloaded (about 25 MB per language, once). Bookmarks and highlights stay on the original text.')
    :t('Machine translation by Google Translate. If Google refuses, the offline translator takes over when its languages are on this device. Bookmarks and highlights stay on the original text.')}</small>
   {kept>0&&<small className="translate-kept">{t('Offline translator on this device: {size}',{size:megabytes(kept)})} <button className="linkish" onClick={async()=>{await deleteOfflineFiles();setKept(0)}}>{t('Delete')}</button></small>}
  </div>}
 </span>
}
