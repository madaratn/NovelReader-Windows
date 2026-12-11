// The language of a video's audio. Sources rarely say it, and the language of their site is not
// the language of their videos (an English site may give Hindi dubs). What is known, from the most
// to the least sure:
//  - the stream's own audio tracks (HLS renditions, tracks of a file), when they are labelled;
//  - what the person noted for this source and this title (the player's "Audio" chip), or for this
//    source in general once two titles agree;
//  - the server's name ("Hindi", "VF", "English Dub", "VOSTFR", "Dual Audio [Hindi-English]"…);
//  - nothing: the site's language is only shown as a hint.
// The languages the person wants to hear (Settings › Video › Audio language, or the chip) put the
// servers and sources known to be in another language last.
import{engineFetch}from'./engine'
import{getLang,t}from'../i18n'

// ---- Words in a server's name -----------------------------------------------------------------
const WORDS:[RegExp,string][]=[
 [/\b(?:hindi|hin)\b|हिन्दी|हिंदी/i,'hi'],[/\btamil\b|தமிழ்/i,'ta'],[/\btelugu\b|తెలుగు/i,'te'],[/\bmalayalam\b/i,'ml'],[/\bkannada\b/i,'kn'],
 [/\b(?:bengali|bangla)\b/i,'bn'],[/\burdu\b/i,'ur'],[/\bmarathi\b/i,'mr'],[/\bpunjabi\b/i,'pa'],
 [/\b(?:english|eng)\b/i,'en'],[/\b(?:japanese|jpn|jap)\b|日本語/i,'ja'],[/\b(?:truefrench|french|fran[cç]ais|vff|vfq|vf)\b/i,'fr'],
 [/\b(?:arabic|arabe)\b|عربي|العربية|مدبلج/i,'ar'],[/\b(?:spanish|espa[nñ]ol|castellano|latino)\b/i,'es'],[/\b(?:portuguese|portugu[eê]s|dublado|pt-br)\b/i,'pt'],
 [/\b(?:german|deutsch)\b/i,'de'],[/\b(?:italian|italiano)\b/i,'it'],[/\bkorean\b|한국어/i,'ko'],[/\b(?:chinese|mandarin|cantonese)\b|中文|国语|國語/i,'zh'],
 [/\b(?:turkish|t[üu]rk[çc]e)\b/i,'tr'],[/\brussian\b|русский/i,'ru'],[/\bindonesian\b/i,'id'],[/\bthai\b/i,'th'],[/\bvietnamese\b/i,'vi']]
// The original audio with subtitles (the languages named are the subtitles'), a dub, several audios.
const ORIGINAL=/(?:^|[^a-z])(?:vostfr|vosta|vost|sub|subs|subbed|softsub|hardsub|h-sub|s-sub|raw)(?![a-z])/i
const DUBBED=/(?:^|[^a-z])(?:dub|dubs|dubbed|a-dub|doubl[ée]e?s?)(?![a-z])/i
const MULTI=/\b(?:dual|multi)[\s-]*audios?\b/i
// ISO codes of audio tracks (two or three letters).
const CODES:Record<string,string>={eng:'en',hin:'hi',jpn:'ja',fre:'fr',fra:'fr',ara:'ar',spa:'es',por:'pt',ger:'de',deu:'de',ita:'it',kor:'ko',chi:'zh',zho:'zh',cmn:'zh',yue:'zh',tur:'tr',rus:'ru',tam:'ta',tel:'te',mal:'ml',kan:'kn',ben:'bn',urd:'ur',ind:'id',tha:'th',vie:'vi'}
export function langCode(x:string):string{
 const s=String(x||'').trim().toLowerCase()
 if(!s||s==='und'||s==='mul'||s==='zxx')return''
 const two=/^([a-z]{2})(?:[-_][a-z0-9]+)?$/.exec(s);if(two)return two[1]
 if(CODES[s])return CODES[s]
 for(const[re,code]of WORDS)if(re.test(s))return code
 return''}

/** A language's name in the app's language ('hindi' in French, 'Hindi' in English); [cap]: with a capital. */
export function audioLangName(code:string,cap=false):string{
 if(!code)return''
 let n=code==='other'?t('another language'):''
 if(!n)try{const x=new Intl.DisplayNames([getLang()],{type:'language'}).of(code);if(x&&x.toLowerCase()!==code)n=x}catch{}
 n=n||code.toUpperCase()
 return cap?n.charAt(0).toUpperCase()+n.slice(1):n}
// The languages offered in the player and in Settings (the most common first).
export const AUDIO_CHOICES=['en','fr','ja','hi','ar','es','ko','zh','ta','te','pt','de','it','tr','ru']

export type AudioGuess={lang:string,how:'track'|'noted'|'label',langs?:string[],original?:boolean,multi?:boolean,often?:boolean}
/** What a server's name says of its audio ([kind] 'anime': the original audio is Japanese; [siteLang]:
 *  the language of a dub that does not name it). null when it says nothing. */
export function audioFromLabel(label:string,o:{kind?:string,siteLang?:string}={}):AudioGuess|null{
 const text=String(label||'')
 const langs:string[]=[];for(const[re,code]of WORDS)if(re.test(text)&&!langs.includes(code))langs.push(code)
 const dubbed=DUBBED.test(text),original=ORIGINAL.test(text)&&!dubbed,multi=MULTI.test(text)
 if(original){const lang=o.kind==='anime'?'ja':'';return lang?{lang,how:'label',original:true}:{lang:'',how:'label',original:true}}
 if(langs.length)return{lang:langs[0],how:'label',...(langs.length>1?{langs}:{}),...(multi||langs.length>1?{multi:true}:{})}
 if(dubbed){const s=langCode(o.siteLang||'');return s?{lang:s,how:'label'}:null}
 return null}
/** The language of the audio track playing, when the stream labels its tracks. */
export function audioFromTracks(tracks:any[],index:number):AudioGuess|null{
 const list=(Array.isArray(tracks)?tracks:[]).map(x=>langCode(String(x?.lang||x?.language||''))||langCode(String(x?.name||x?.label||'')))
 const lang=list[index>=0&&index<list.length?index:0]||''
 if(!lang)return null
 const langs=[...new Set(list.filter(Boolean))]
 return{lang,how:'track',...(langs.length>1?{langs,multi:true}:{})}}

// ---- What the person noted ----------------------------------------------------------------------
// {sourceId: {title key: [lang, when, server name]}}: at most 300 titles, the oldest go. A note
// holds for the same server, and for the servers whose name says nothing of their audio.
const NOTED='audioNoted'
type Noted=Record<string,Record<string,[string,number,string?]>>
function readNoted():Noted{try{const v=JSON.parse(localStorage.getItem(NOTED)||'{}');return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch{return{}}}
export function noteAudio(sourceId:string,title:string,lang:string,label='',now=Date.now()){
 if(!sourceId||!title)return
 const all=readNoted(),mine={...(all[sourceId]||{})}
 if(lang)mine[title]=[lang,now,String(label||'')];else delete mine[title]
 all[sourceId]=mine
 const every=Object.entries(all).flatMap(([s,m])=>Object.entries(m).map(([k,v])=>({s,k,at:Number(v?.[1])||0}))).sort((a,b)=>b.at-a.at)
 for(const x of every.slice(300))delete all[x.s][x.k]
 try{localStorage.setItem(NOTED,JSON.stringify(all))}catch{}
 if(typeof window!=='undefined')window.dispatchEvent(new Event('nr-audio-lang'))}
/** What was noted for this source and title (the same server, or one whose name says nothing:
 *  [labelSays] false); else, for a server whose name says nothing, what was noted for this source
 *  in general (two titles at least, all the same language). */
export function notedAudio(sourceId:string,title:string,label='',labelSays=false):AudioGuess|null{
 const mine=readNoted()[String(sourceId)]||{}
 const e=mine[title];if(e?.[0]&&(!labelSays||String(e[2]||'')===String(label||'')))return{lang:e[0],how:'noted'}
 if(labelSays)return null
 const langs=Object.values(mine).map(v=>v?.[0]).filter(Boolean)
 return langs.length>=2&&langs.every(l=>l===langs[0])?{lang:langs[0],how:'noted',often:true}:null}
/** A source known (noted) to give, for this title, an audio language the person does not want. */
export function unwantedSource(sourceId:string,title:string,wanted=audioWanted()){const n=notedAudio(sourceId,title);return!!n&&!audioOk(n.lang,wanted)}
export const notedCount=()=>Object.values(readNoted()).reduce((n,m)=>n+Object.keys(m||{}).length,0)
export function forgetNoted(){try{localStorage.removeItem(NOTED)}catch{};if(typeof window!=='undefined')window.dispatchEvent(new Event('nr-audio-lang'))}

// ---- The languages the person wants to hear ------------------------------------------------------
const WANTED='audioWanted'
export function audioWanted():string[]{try{const v=JSON.parse(localStorage.getItem(WANTED)||'[]');return Array.isArray(v)?v.map(String).filter(Boolean):[]}catch{return[]}}
export function setAudioWanted(list:string[]){try{if(list.length)localStorage.setItem(WANTED,JSON.stringify([...new Set(list)]));else localStorage.removeItem(WANTED)}catch{}
 if(typeof window!=='undefined')window.dispatchEvent(new Event('nr-audio-lang'))}
/** False only for a language known and not wanted ('other': a language not in the list). */
export function audioOk(lang:string,wanted=audioWanted()){return!wanted.length||!lang||wanted.includes(lang)}
/** The ones known to be wanted first, the unknown next, the ones known not to be last. */
export function byAudio<T>(list:T[],guess:(x:T)=>string,wanted=audioWanted()):T[]{
 if(!wanted.length)return list
 const rank=(x:T)=>{const l=guess(x);return!l?1:wanted.includes(l)?0:2}
 return list.map((x,i)=>({x,i,r:rank(x)})).sort((a,b)=>a.r-b.r||a.i-b.i).map(r=>r.x)}

// ---- The languages of the sources' sites (the engine's list, kept 10 minutes) -------------------
let siteLangs=new Map<string,string>(),siteAt=0,siteAsk:Promise<void>|null=null
export function loadSiteLangs():Promise<void>{
 if(Date.now()-siteAt<10*60e3)return Promise.resolve()
 return siteAsk??=(async()=>{try{const sr:any=await engineFetch('/api/v1/sources');const list=Array.isArray(sr)?sr:(sr?.anime||sr?.sources||sr?.items||[]);const m=new Map<string,string>();for(const x of list)if(x&&x.id!=null)m.set(String(x.id),String(x.lang||'').toLowerCase());siteLangs=m;siteAt=Date.now()}catch{}})().finally(()=>{siteAsk=null})}
/** 'en', 'fr', 'all'… ('' unknown). */
export const siteLangOf=(sourceId:string)=>siteLangs.get(String(sourceId))||''

/** Everything known of a stream's audio: its tracks, then what was noted for the same server, then
 *  its server's name, then what was noted for this source. */
export function guessAudio(video:any,o:{tracks?:any[],trackIndex?:number,title?:string,kind?:string}={}):AudioGuess|null{
 const sid=String(video?.sourceId||''),label=String(video?.videoTitle||video?.title||video?.quality||'')
 const fromTracks=audioFromTracks(o.tracks||[],o.trackIndex??-1);if(fromTracks)return fromTracks
 const fromLabel=audioFromLabel(label,{kind:o.kind,siteLang:siteLangOf(sid)})
 const noted=sid&&o.title?notedAudio(sid,o.title,label,!!fromLabel):null
 return noted||fromLabel}
