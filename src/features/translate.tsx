// Translate a chapter: every paragraph is translated (keeping italics and the
// layout) and shown in place of the original; one click switches back.
import React,{useEffect,useState}from'react'
import{t,getLang}from'../i18n'
import{lsGet,lsSet}from'../lib/util'
import{translationKey,savedTranslation,saveTranslation}from'../lib/translation-store'

export const TRANSLATE_LANGS:[string,string][]=[['fr','Français'],['en','English'],['es','Español'],['de','Deutsch'],['it','Italiano'],['pt','Português'],['ar','العربية'],['ja','日本語'],['ko','한국어'],['zh-CN','中文'],['ru','Русский'],['tr','Türkçe']]
export const translateTarget=()=>lsGet('translateTo')||getLang()
const autoMap=():Record<string,string>=>{try{return JSON.parse(lsGet('translateNovels')||'{}')||{}}catch{return{}}}
export const autoTranslateFor=(novelId:string)=>autoMap()[novelId]||''
export const setAutoTranslate=(novelId:string,lang:string)=>{const m=autoMap();if(lang)m[novelId]=lang;else delete m[novelId];lsSet('translateNovels',JSON.stringify(m))}

const BLOCKS='h1,h2,h3,h4,h5,p,li,blockquote,td,figcaption,div'
// Translate the safe chapter HTML; returns new HTML with the same structure. A chapter already
// translated into that language comes from the device (src/lib/translation-store.ts).
export async function translateChapterHtml(html:string,to:string){
 const key=translationKey(to,html),saved=await savedTranslation(key)
 if(saved!=null)return saved
 const doc=new DOMParser().parseFromString('<body>'+html+'</body>','text/html')
 let blocks=[...doc.body.querySelectorAll<HTMLElement>(BLOCKS)].filter(e=>!e.querySelector(BLOCKS)&&(e.textContent||'').trim())
 if(!blocks.length){ // plain text chapter: one paragraph per line
  const lines=(doc.body.textContent||'').split(/\n+/).map(x=>x.trim()).filter(Boolean)
  doc.body.innerHTML='';for(const l of lines){const p=doc.createElement('p');p.textContent=l;doc.body.appendChild(p)}
  blocks=[...doc.body.querySelectorAll<HTMLElement>('p')]
 }
 const out=await window.novelReader.translate!({texts:blocks.map(b=>b.innerHTML),to})
 blocks.forEach((b,i)=>{b.innerHTML=out[i]??b.innerHTML})
 const result=doc.body.innerHTML
 saveTranslation(key,result)
 return result
}
// What went wrong, and the technical details (the result of each address), also when the error
// crossed from the PC's main process (electron/translate.cjs, src/lib/translate-service.ts).
const CODES=/^(rate-limited|unreachable)(?:\s+—\s+([\s\S]*))?$/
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
  :t('Translation failed. Try again in a moment.')
 return details?sentence+' — '+details:sentence
}

// Toolbar button + small menu (target language, always translate this novel).
export function TranslateControl({active,busy,onTranslate,onOriginal,novelId}:{active:boolean,busy:boolean,onTranslate:(lang:string)=>void,onOriginal:()=>void,novelId:string}){
 const[open,setOpen]=useState(false),[lang,setLang]=useState(translateTarget),[auto,setAuto]=useState(()=>!!autoTranslateFor(novelId))
 useEffect(()=>{setAuto(!!autoTranslateFor(novelId))},[novelId])
 if(!window.novelReader.translate)return null
 return <span className="translate-ctl">
  <button className={'themebtn translate-toggle'+(active?' on':'')} aria-pressed={active} disabled={busy} title={active?t('Show the original'):t('Translate this chapter')} aria-label={active?t('Show the original'):t('Translate this chapter')} onClick={()=>active?onOriginal():onTranslate(lang)}>{busy?'…':<span className="glyph" data-glyph="文A" aria-hidden="true"/>}</button>
  <button className="themebtn translate-more" aria-expanded={open} aria-label={t('Translation settings')} title={t('Translation settings')} onClick={()=>setOpen(o=>!o)}>▾</button>
  {open&&<div className="translate-menu" role="dialog" aria-label={t('Translation settings')}>
   <label>{t('Translate into')}<select value={lang} onChange={e=>{setLang(e.target.value);lsSet('translateTo',e.target.value);if(auto)setAutoTranslate(novelId,e.target.value);if(active)onTranslate(e.target.value)}}>{TRANSLATE_LANGS.map(([c,n])=><option key={c} value={c}>{n}</option>)}</select></label>
   <label className="tts-check"><input type="checkbox" checked={auto} onChange={e=>{setAuto(e.target.checked);setAutoTranslate(novelId,e.target.checked?lang:'');if(e.target.checked&&!active)onTranslate(lang)}}/> {t('Always translate this novel')}</label>
   <small>{t('Machine translation by Google Translate. Bookmarks and highlights stay on the original text.')}</small>
  </div>}
 </span>
}
