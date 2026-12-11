// The language of a video's audio. Sources rarely say it, and the language of their site is not
// the language of their videos (an English site may give Hindi dubs). What is known, from the most
// to the least sure:
//  - the stream's own audio tracks (HLS renditions, tracks of a file), when they are labelled;
//  - what the person noted for this source and this title (the player's "Audio" chip), or for this
//    source in general once two titles agree;
//  - what the listener heard (lib/listen.ts: an AI on this device, for the servers that say nothing);
//  - the server's name ("Hindi", "VF", "English Dub", "VOSTFR", "Dual Audio [Hindi-English]"…);
//  - nothing: the site's language is only shown as a hint.
// The languages the person wants to hear (Settings › Video › Audio language, or the chip) put the
// servers and sources known to be in another language last.
import{engineFetch}from'./engine'
import{probedAudio}from'./audio-probe'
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
const CODES:Record<string,string>={eng:'en',hin:'hi',jpn:'ja',fre:'fr',fra:'fr',ara:'ar',spa:'es',por:'pt',ger:'de',deu:'de',ita:'it',kor:'ko',chi:'zh',zho:'zh',cmn:'zh',yue:'zh',tur:'tr',rus:'ru',tam:'ta',tel:'te',mal:'ml',kan:'kn',ben:'bn',urd:'ur',ind:'id',tha:'th',vie:'vi',mar:'mr',pan:'pa',guj:'gu',ori:'or',pol:'pl',dut:'nl',nld:'nl',per:'fa',fas:'fa',heb:'he',gre:'el',ell:'el',swe:'sv',fil:'tl',tgl:'tl',may:'ms',msa:'ms'}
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

export type AudioGuess={lang:string,how:'track'|'stream'|'noted'|'heard'|'label',langs?:string[],original?:boolean,multi?:boolean,often?:boolean,p?:number}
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

// ---- What the listener heard (lib/listen.ts) -------------------------------------------------------
// {sourceId: {title key: {server: [lang, how sure (%), when]}}}, at most 300 servers (the oldest go).
// lang '': listened to, but no language was clear enough (music, no speech); asked again after a week.
const HEARD='audioHeard',AGAIN=7*86400e3
type Heard=Record<string,Record<string,Record<string,[string,number,number]>>>
function readHeard():Heard{try{const v=JSON.parse(localStorage.getItem(HEARD)||'{}');return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch{return{}}}
export function noteHeard(sourceId:string,title:string,server:string,lang:string,sure:number,now=Date.now()){
 if(!sourceId||!title)return
 const all=readHeard(),mine=all[sourceId]=all[sourceId]||{},t=mine[title]=mine[title]||{}
 t[String(server||'')]=[lang,Math.round(sure),now]
 const every=Object.entries(all).flatMap(([s,m])=>Object.entries(m).flatMap(([k,v])=>Object.entries(v).map(([x,e])=>({s,k,x,at:Number(e?.[2])||0})))).sort((a,b)=>b.at-a.at)
 for(const e of every.slice(300)){delete all[e.s][e.k][e.x];if(!Object.keys(all[e.s][e.k]).length)delete all[e.s][e.k]}
 try{localStorage.setItem(HEARD,JSON.stringify(all))}catch{}
 if(typeof window!=='undefined')window.dispatchEvent(new Event('nr-audio-lang'))}
const heardEntry=(video:any,title:string)=>readHeard()[String(video?.sourceId||'')]?.[title]?.[serverKey(video)]
/** What the listener heard on this server of this source, for this title. */
export function heardAudio(video:any,title:string):AudioGuess|null{const e=heardEntry(video,title);return e?.[0]?{lang:e[0],how:'heard',p:(Number(e[1])||0)/100}:null}
/** Listened to already: a language heard, or nothing clear less than a week ago. */
export function listenedTo(video:any,title:string,now=Date.now()){const e=heardEntry(video,title);return!!e&&(!!e[0]||now-(Number(e[2])||0)<AGAIN)}
export function forgetHeard(){try{localStorage.removeItem(HEARD)}catch{};if(typeof window!=='undefined')window.dispatchEvent(new Event('nr-audio-lang'))}

// ---- The languages the person wants to hear ------------------------------------------------------
const WANTED='audioWanted'
export function audioWanted():string[]{try{const v=JSON.parse(localStorage.getItem(WANTED)||'[]');return Array.isArray(v)?v.map(String).filter(Boolean):[]}catch{return[]}}
export function setAudioWanted(list:string[]){try{if(list.length)localStorage.setItem(WANTED,JSON.stringify([...new Set(list)]));else localStorage.removeItem(WANTED)}catch{}
 if(typeof window!=='undefined')window.dispatchEvent(new Event('nr-audio-lang'))}
/** False only for a language known and not wanted ('other': a language not in the list). */
export function audioOk(lang:string,wanted=audioWanted()){return!wanted.length||!lang||wanted.includes(lang)}
/** 0: has a language wanted (one of its tracks is enough); 1: not known (or nothing wanted); 2: known, none wanted. */
export function audioFit(g:AudioGuess|null,wanted=audioWanted()):0|1|2{
 const all=[g?.lang||'',...(g?.langs||[])].filter(Boolean)
 return!wanted.length||!all.length?1:all.some(l=>wanted.includes(l))?0:2}
/** The ones with a language wanted first, the unknown next, the ones known to have none last. */
export function byAudio<T>(list:T[],guess:(x:T)=>AudioGuess|null,wanted=audioWanted()):T[]{
 if(!wanted.length)return list
 return list.map((x,i)=>({x,i,r:audioFit(guess(x),wanted)})).sort((a,b)=>a.r-b.r||a.i-b.i).map(r=>r.x)}
/** The audio track to play: the first language wanted that one of them has, else the one chosen
 *  before ([saved]: its name or language), else [current]. */
export function pickTrack(tracks:any[],current:number,saved=''):number{
 const list=Array.isArray(tracks)?tracks:[]
 const codes=list.map(x=>langCode(String(x?.lang||x?.language||''))||langCode(String(x?.name||x?.label||'')))
 for(const w of audioWanted()){const i=codes.indexOf(w);if(i>=0)return i}
 const s=String(saved||'').toLowerCase()
 if(s){const i=list.findIndex(x=>{const a=(String(x?.name||x?.label||'')+' '+String(x?.lang||x?.language||'')).toLowerCase();const l=String(x?.lang||x?.language||'').toLowerCase();return a.includes(s)||(!!l&&s.includes(l))});if(i>=0)return i}
 return current}

// ---- The languages of the sources' sites (the engine's list, kept 10 minutes) -------------------
let siteLangs=new Map<string,string>(),siteAt=0,siteAsk:Promise<void>|null=null
export function loadSiteLangs():Promise<void>{
 if(Date.now()-siteAt<10*60e3)return Promise.resolve()
 return siteAsk??=(async()=>{try{const sr:any=await engineFetch('/api/v1/sources');const list=Array.isArray(sr)?sr:(sr?.anime||sr?.sources||sr?.items||[]);const m=new Map<string,string>();for(const x of list)if(x&&x.id!=null)m.set(String(x.id),String(x.lang||'').toLowerCase());siteLangs=m;siteAt=Date.now()}catch{}})().finally(()=>{siteAsk=null})}
/** 'en', 'fr', 'all'… ('' unknown). */
export const siteLangOf=(sourceId:string)=>siteLangs.get(String(sourceId))||''

/** The name of a stream as shown, and as noted: its server, then its own name. */
export const serverLabel=(video:any)=>[String(video?.hosterName||''),String(video?.videoTitle||video?.title||video?.quality||'')].filter(Boolean).join(' · ')
/** One server's qualities are one server ("Hindi - 1080p" and "Hindi - 720p"; alpha's 1080p and 720p). */
export const serverKey=(v:any)=>String(v?.hosterName||'')||serverLabel(v).replace(/\s*[-–·|,]?\s*\(?\b\d{3,4}p\b\)?.*$/i,'').replace(/\(\d+x\d+\)/g,'').trim()||serverLabel(v)
/** What the stream itself says (lib/audio-probe.ts), when it was read. */
export function streamAudio(video:any):AudioGuess|null{
 const p=probedAudio(String(video?.streamUrl||''));if(!p)return null
 const langs=[...new Set(p.tags.map(langCode).filter(Boolean))];if(!langs.length)return null
 const first=langCode(p.first||'')||langs[0]
 return{lang:first,how:'stream',...(langs.length>1?{langs,multi:true}:{})}}
/** Everything known of a stream's audio, the surest first: its audio tracks (the ones playing, or
 *  the list the source gives before it plays), what was noted for the same server, what the stream
 *  says of itself, what the listener heard on this server, its server's name, what was noted for
 *  this source. */
export function guessAudio(video:any,o:{tracks?:any[],trackIndex?:number,title?:string,kind?:string}={}):AudioGuess|null{
 const sid=String(video?.sourceId||''),label=serverLabel(video)
 const tracks=o.tracks&&o.tracks.length?o.tracks:Array.isArray(video?.audioTracks)?video.audioTracks:[]
 const fromTracks=audioFromTracks(tracks,o.tracks&&o.tracks.length?o.trackIndex??-1:0);if(fromTracks)return fromTracks
 const fromLabel=audioFromLabel(String(video?.videoTitle||video?.title||video?.quality||''),{kind:o.kind,siteLang:siteLangOf(sid)})
 const same=sid&&o.title?notedAudio(sid,o.title,label,true):null;if(same)return same
 const fromStream=streamAudio(video);if(fromStream)return fromStream
 const heard=o.title?heardAudio(video,o.title):null;if(heard)return heard
 if(fromLabel)return fromLabel
 return sid&&o.title?notedAudio(sid,o.title,label,false):null}
