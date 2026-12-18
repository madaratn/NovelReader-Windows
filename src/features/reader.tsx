import React,{useEffect,useLayoutEffect,useRef,useState}from'react'
import{t,getLang}from'../i18n'
import{revealPaged}from'./paged'
import{foldText,foldQuery,findAll}from'../lib/text-search'
import{markActivity}from'../features/stats'
import{clamp,lsGet,lsSet}from'../lib/util'
import{Icon}from'../ui/common'
import{stayAwake}from'../lib/awake'
import{VOICES,VOICE_PREFIX,voiceOf,styleFor,type Voice}from'../lib/voices/kokoro'
import{Narrator}from'../lib/voices/speak'
import{voicesState,installVoices,removeVoices,voicesUsable,g2pFor,styleTable,voiceBytes,type VoicesState}from'../lib/voices/files'
import{engine,engineWorks,engineKnown}from'../lib/voices/engine'
import{onMobileData}from'../lib/data-saver'

// ---- Novel reader preferences ---------------------------------------------
export type ReaderTheme='dark'|'sepia'|'light'|'black'
// flow: the chapter scrolls, or is cut into pages turned one by one (features/paged.tsx).
// volumeKeys: on the phone, the volume buttons turn the pages (or scroll a screen).
export type ReaderFont='serif'|'sans'|'literata'|'atkinson'
export type ArabicFont='naskh'|'amiri'|'system'
// awake: how long the screen stays on, and bright, after the last touch while reading (useReadingAwake).
// brightness: the screen's brightness while reading, on the phone (0: the phone's own).
export type ReaderAwake='system'|'5'|'15'|'always'
export type ReaderPrefs={theme:ReaderTheme,size:number,leading:number,width:'narrow'|'medium'|'wide'|'full',font:ReaderFont,arabicFont:ArabicFont,flow:'scroll'|'pages',volumeKeys:boolean,autoSpeed:number,awake:ReaderAwake,brightness:number}
export const READER_DEFAULTS:ReaderPrefs={theme:'dark',size:20,leading:1.85,width:'full',font:'serif',arabicFont:'naskh',flow:'scroll',volumeKeys:false,autoSpeed:4,awake:'15',brightness:0}
export const READER_WIDTHS={narrow:'640px',medium:'760px',wide:'920px',full:'none'}
export const READER_FONTS:Record<ReaderFont,string>={serif:"Georgia,'Iowan Old Style','Palatino Linotype',serif",sans:"'Inter Variable',Inter,'Segoe UI',system-ui,sans-serif",literata:"'NR Literata',Georgia,serif",atkinson:"'NR Atkinson','Segoe UI',system-ui,sans-serif"}
// (src/reader-fonts.css: each covers Arabic letters only, so it goes first and the rest falls through.)
const ARABIC_FONTS:Record<ArabicFont,string>={naskh:"'NR Naskh',",amiri:"'NR Amiri',",system:''}
/** The reader's font: the Arabic one for Arabic letters, the chosen one for everything else. */
export const readerFont=(p:ReaderPrefs)=>ARABIC_FONTS[p.arabicFont]+READER_FONTS[p.font]
export const READER_THEMES:{id:ReaderTheme,label:string}[]=[{id:'dark',label:'Dark'},{id:'sepia',label:'Sepia'},{id:'light',label:'Light'},{id:'black',label:'Black'}]
export function loadReaderPrefs():ReaderPrefs{let saved:any={};try{saved=JSON.parse(localStorage.getItem('readerPrefs')||'{}')||{}}catch{}const legacy=lsGet('readerTheme');const appLight=document.documentElement.dataset.theme==='light';const p={...READER_DEFAULTS,...(legacy==='light'||(!legacy&&appLight)?{theme:'light'}:{}),...saved};return{theme:READER_THEMES.some(t=>t.id===p.theme)?p.theme:'dark',size:clamp(Number(p.size)||20,14,32),leading:clamp(Number(p.leading)||1.85,1.3,2.4),width:p.width in READER_WIDTHS?p.width:'full',font:p.font in READER_FONTS?p.font:'serif',arabicFont:p.arabicFont in ARABIC_FONTS?p.arabicFont:'naskh',flow:p.flow==='pages'?'pages':'scroll',volumeKeys:p.volumeKeys===true,autoSpeed:clamp(Math.round(Number(p.autoSpeed)||4),1,10),awake:p.awake in AWAKE_FOR?p.awake:'15',brightness:Number(p.brightness)>0?clamp(Math.round(Number(p.brightness)),5,100):0}}
// The settings stay within the screen (a phone's is short): they scroll inside if need be.
export function useFitPanel(ref:React.RefObject<HTMLElement|null>){
 useLayoutEffect(()=>{const el=ref.current;if(!el)return
  const fit=()=>{el.style.maxHeight=Math.max(160,Math.floor(window.innerHeight-el.getBoundingClientRect().top-12))+'px'}
  fit();window.addEventListener('resize',fit);return()=>window.removeEventListener('resize',fit)},[])}
export function ReaderSettings({prefs,onChange,onClose,onAutoScroll,arabic=false}:{prefs:ReaderPrefs,onChange:(p:Partial<ReaderPrefs>)=>void,onClose:()=>void,onAutoScroll?:()=>void,arabic?:boolean}){
 const ref=useRef<HTMLDivElement>(null)
 useFitPanel(ref)
 useEffect(()=>{ref.current?.querySelector<HTMLElement>('button')?.focus();const away=(e:MouseEvent)=>{if(ref.current&&!ref.current.contains(e.target as Node)&&!(e.target as HTMLElement).closest?.('.readersettings-btn'))onClose()};document.addEventListener('mousedown',away);return()=>document.removeEventListener('mousedown',away)},[])
 const seg=(key:'width'|'font'|'flow'|'arabicFont',opts:[string,string,string?][])=><div className="rs-seg" role="radiogroup">{opts.map(([v,l,f])=><button key={v} role="radio" aria-checked={prefs[key]===v} className={prefs[key]===v?'on':''} style={f?{fontFamily:f}:undefined} onClick={()=>onChange({[key]:v} as any)}>{l}</button>)}</div>
 return <div className="readersettings" ref={ref} role="dialog" aria-label={t('Reading settings')}>
  <div className="rs-row"><span>{t('Theme')}</span><div className="rs-themes">{READER_THEMES.map(th=><button key={th.id} className={'rs-swatch sw-'+th.id+(prefs.theme===th.id?' on':'')} aria-pressed={prefs.theme===th.id} onClick={()=>onChange({theme:th.id})}>{t(th.label)}</button>)}</div></div>
  <div className="rs-row"><span>{t('Text size')}</span><div className="rs-step"><button aria-label={t('Smaller text')} onClick={()=>onChange({size:clamp(prefs.size-1,14,32)})}>A−</button><output>{prefs.size+'\u00a0px'}</output><button aria-label={t('Larger text')} onClick={()=>onChange({size:clamp(prefs.size+1,14,32)})}>A+</button></div></div>
  <div className="rs-row"><span>{t('Line spacing')}</span><div className="rs-step"><button aria-label={t('Tighter lines')} onClick={()=>onChange({leading:clamp(Math.round((prefs.leading-0.1)*10)/10,1.3,2.4)})}>−</button><output>{prefs.leading.toFixed(1)}</output><button aria-label={t('Looser lines')} onClick={()=>onChange({leading:clamp(Math.round((prefs.leading+0.1)*10)/10,1.3,2.4)})}>+</button></div></div>
  <div className="rs-row"><span>{t('Width')}</span>{seg('width',[['narrow',t('Narrow')],['medium',t('Medium')],['wide',t('Wide')],['full',t('Full')]])}</div>
  <div className="rs-row"><span>{t('Font')}</span>{seg('font',[['serif','Serif',READER_FONTS.serif],['sans','Sans',READER_FONTS.sans],['literata','Literata',READER_FONTS.literata],['atkinson',t('Easy to read'),READER_FONTS.atkinson]])}</div>
  {arabic&&<div className="rs-row"><span>{t('Arabic font')}</span>{seg('arabicFont',[['naskh','نسخ · Naskh',"'NR Naskh',sans-serif"],['amiri','أميري · Amiri',"'NR Amiri',serif"],['system',t('System')]])}</div>}
  <div className="rs-row"><span>{t('Reading mode')}</span>{seg('flow',[['scroll',t('Scrolling')],['pages',t('Pages')]])}</div>
  <ScreenRows prefs={prefs} onChange={onChange}/>
  {prefs.flow==='scroll'&&onAutoScroll&&<button className="rs-auto" onClick={onAutoScroll}><Icon name="autoscroll"/>{t('Scroll by itself')}</button>}
  {(window as any).Capacitor?.Plugins?.Player&&<label className="rs-row rs-check"><span>{t('The volume buttons turn the pages')}</span><input type="checkbox" checked={prefs.volumeKeys} onChange={e=>onChange({volumeKeys:e.target.checked})}/></label>}
  <div className="rs-foot"><button className="rs-reset" onClick={()=>onChange(READER_DEFAULTS)}>{t('Reset')}</button><small>{prefs.flow==='pages'?t('← → pages · + − text size'):t('← → chapters · + − text size')}</small></div>
 </div>
}

// ---- The screen while reading (novels and comics) ------------------------------------
// The phone turns its screen off, after dimming it, when nobody touched it for a minute or
// two: in the middle of a long page. While a book is open it stays on, and bright, for the
// time chosen after the last touch, key, scroll or page turned ('always': as long as the book
// is open; 'system': as the phone or the PC decides), then they decide again (a phone left
// on the table does not stay lit). Never while the app is out of sight.
const AWAKE_FOR:Record<ReaderAwake,number>={system:0,'5':5*60000,'15':15*60000,always:Infinity}
export function useReadingAwake(active:boolean,mode:ReaderAwake){
 useEffect(()=>{const span=AWAKE_FOR[mode]||0
  if(!active||!span)return
  let timer:any=null,last=0,on=false
  const rest=()=>{clearTimeout(timer);timer=null;on=false;stayAwake('reading',false)}
  const wake=()=>{if(document.hidden)return;const now=Date.now();if(on&&now-last<1500)return;last=now;on=true;stayAwake('reading',true);if(span!==Infinity){clearTimeout(timer);timer=setTimeout(rest,span)}}
  const seen=()=>{if(document.hidden)rest();else wake()}
  const evs=['pointerdown','keydown','wheel','touchstart','scroll']
  wake();for(const e of evs)window.addEventListener(e,wake,{passive:true,capture:true})
  document.addEventListener('visibilitychange',seen)
  return()=>{for(const e of evs)window.removeEventListener(e,wake,{capture:true});document.removeEventListener('visibilitychange',seen);rest()}},[active,mode])}

// On the phone: this app's own brightness while a book is open (Android keeps it for the app's
// window only, the phone's automatic brightness does not lower it), the phone's own again after.
const canBrighten=()=>typeof (window as any).novelReader?.screenBrightness==='function'
const brighten=(v:number)=>{try{(window as any).novelReader?.screenBrightness?.(v)?.catch?.(()=>{})}catch{}}
export function useReaderBrightness(active:boolean,level:number){
 const set=useRef(false)
 useEffect(()=>{if(active&&level>0&&canBrighten()){brighten(level/100);set.current=true}else if(set.current){brighten(-1);set.current=false}},[active,level])
 useEffect(()=>()=>{if(set.current)brighten(-1)},[])}

// The rows of the reading settings (novels and comics). The brightness follows the slider at
// once and is kept when it is let go.
export function ScreenRows({prefs,onChange}:{prefs:ReaderPrefs,onChange:(p:Partial<ReaderPrefs>)=>void}){
 const[level,setLevel]=useState(prefs.brightness||60),now=useRef(level),slider=useRef<HTMLInputElement>(null)
 const keep=useRef(()=>{});keep.current=()=>{if(prefs.brightness!==now.current)onChange({brightness:now.current})}
 useEffect(()=>{const el=slider.current;if(!el)return;const f=()=>keep.current();el.addEventListener('change',f);return()=>el.removeEventListener('change',f)},[])
 const auto=!prefs.brightness
 return <>
  <div className="rs-row"><span>{t('Screen stays on')}</span><div className="rs-seg" role="radiogroup" aria-label={t('Screen stays on')}>{([['system',t('System')],['5','5 min'],['15','15 min'],['always',t('Always')]] as [ReaderAwake,string][]).map(([v,l])=><button key={v} role="radio" aria-checked={prefs.awake===v} className={prefs.awake===v?'on':''} onClick={()=>onChange({awake:v})}>{l}</button>)}</div></div>
  {canBrighten()&&<div className="rs-row"><span>{t('Brightness')}</span><div className={'rs-bright'+(auto?' auto':'')}>
   <button aria-pressed={auto} className={auto?'on':''} title={t("The phone's own brightness")} onClick={()=>onChange({brightness:auto?now.current:0})}>{t('Auto')}</button>
   <input ref={slider} type="range" min={5} max={100} step={5} value={level} aria-label={t('Reading brightness')} onChange={e=>{const v=Number(e.target.value);now.current=v;setLevel(v);brighten(v/100)}}/>
  </div></div>}
 </>}

// ---- Read aloud (Web Speech API, uses the voices installed in Windows) ------------
export type TtsPrefs={rate:number,voice:string,autoNext:boolean,words:boolean}
export function loadTts():TtsPrefs{try{const x=JSON.parse(lsGet('ttsPrefs')||'{}')||{};return{rate:clamp(Number(x.rate)||1,0.5,2.5),voice:typeof x.voice==='string'?x.voice:'',autoNext:x.autoNext!==false,words:x.words!==false}}catch{return{rate:1,voice:'',autoNext:true,words:true}}}
export function useVoices(){const[v,setV]=useState<SpeechSynthesisVoice[]>([]);useEffect(()=>{const ss=window.speechSynthesis;if(!ss)return;const upd=()=>setV([...ss.getVoices()].sort((a,b)=>voiceRank(b)-voiceRank(a)||a.name.localeCompare(b.name)));upd();ss.addEventListener?.('voiceschanged',upd);return()=>ss.removeEventListener?.('voiceschanged',upd)},[]);return v}
// ---- The literature voices (lib/voices/): one narrator for the app, its files' state, and the app
// kept going on the phone while one reads (TtsPlugin's read-aloud service, with its Stop button).
let narrator:Narrator|null=null
const getNarrator=()=>narrator??=new Narrator(async(text,v)=>(await g2pFor(v.british)).phonemize(text),async(ids,v:Voice,speed)=>{
 const e=engine();if(!e)throw new Error('engine')
 return e.synth(ids,styleFor(await styleTable(),VOICES.indexOf(v),ids.length),speed)})
export function useVoicesState(){const[s,setS]=useState<VoicesState>(voicesState);useEffect(()=>{const f=()=>setS(voicesState());window.addEventListener('nr-voices',f);return()=>window.removeEventListener('nr-voices',f)},[]);return s}
let holdTimer:any=null,holding=false
function readingHold(on:boolean){
 const nr=(window as any).novelReader;if(typeof nr?.readingHold!=='function')return
 clearTimeout(holdTimer)
 if(on){if(!holding){holding=true;Promise.resolve(nr.readingHold(true)).catch(()=>{})}}
 else holdTimer=setTimeout(()=>{if(holding){holding=false;Promise.resolve(nr.readingHold(false)).catch(()=>{})}},20000)}
const voiceLabel=(v:Voice)=>v.name+' · '+t(v.british?(v.woman?'British woman':'British man'):(v.woman?'American woman':'American man'))
const paragraphText=(el:Element|undefined)=>(el?.textContent||'').replace(/\s+/g,' ').trim()

// "Natural" / neural voices sound far better: list them first.
export const voiceRank=(v:SpeechSynthesisVoice)=>/natural|neural|online/i.test(v.name)?2:v.localService?0:1
// The word being read, highlighted without touching the page (CSS Custom Highlight API).
function wordRange(el:HTMLElement,start:number,len:number){
 // Map positions of the spoken text (spaces collapsed, trimmed) back to the text nodes.
 const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);const map:{node:Text,off:number}[]=[];let prevSpace=true,node:Node|null
 while((node=walker.nextNode())){const tx=(node as Text).data;for(let i=0;i<tx.length;i++){const sp=/\s/.test(tx[i]);if(sp&&prevSpace)continue;map.push({node:node as Text,off:i});prevSpace=sp}}
 const a=map[start],b=map[Math.min(map.length-1,start+Math.max(1,len)-1)];if(!a||!b)return null
 const r=document.createRange();r.setStart(a.node,a.off);r.setEnd(b.node,b.off+1);return r
}
const setWordHighlight=(r:Range|null)=>{try{const hl=(CSS as any).highlights;if(!hl)return;if(!r){hl.delete('tts-word');return}hl.set('tts-word',new (window as any).Highlight(r))}catch{}}
export function readableBlocks(root:HTMLElement|null):HTMLElement[]{if(!root)return[];const els=[...root.querySelectorAll<HTMLElement>('h1,h2,h3,h4,p,li,blockquote')].filter(e=>(e.textContent||'').trim().length>1&&!e.querySelector('p,li,blockquote'));return els.length?els:[root]}
export function ReaderTTS({rootRef,chapterKey,hasNext,onNext,onClose}:{rootRef:React.RefObject<HTMLElement|null>,chapterKey:string,hasNext:boolean,onNext:()=>void,onClose:()=>void}){
 const voices=useVoices(),[prefs,setPrefs]=useState<TtsPrefs>(loadTts),[playing,setPlaying]=useState(false),[idx,setIdx]=useState(0),[err,setErr]=useState('')
 const playingRef=useRef(false),idxRef=useRef(0),token=useRef(0),pendingNext=useRef(false),prefsRef=useRef(prefs)
 // Sleep timer: stop after N minutes, or at the end of the chapter.
 const[sleep,setSleep]=useState<string>('off'),[sleepLeft,setSleepLeft]=useState(0),sleepRef=useRef('off'),sleepAt=useRef(0);sleepRef.current=sleep
 // A literature voice being made before it speaks (the first time, the engine loads the model): said
 // after a moment, so a paragraph made ahead starts without it showing.
 const[preparing,setPreparing]=useState(false),prepTimer=useRef<any>(null)
 const unprepare=()=>{clearTimeout(prepTimer.current);setPreparing(false)}
 const stopForSleep=()=>{unprepare();playingRef.current=false;setPlaying(false);token.current++;window.speechSynthesis?.cancel();narrator?.cancel();readingHold(false);setWordHighlight(null);setSleep('off');setErr(t('Sleep timer: reading stopped.'))}
 useEffect(()=>{if(!/^\d+$/.test(sleep)){setSleepLeft(0);return}sleepAt.current=Date.now()+Number(sleep)*60000;const tick=()=>{const left=sleepAt.current-Date.now();if(left<=0){stopForSleep();return}setSleepLeft(Math.ceil(left/60000))};tick();const iv=setInterval(tick,5000);return()=>clearInterval(iv)},[sleep])
 prefsRef.current=prefs
 const supported=typeof window!=='undefined'&&'speechSynthesis' in window,onWindows=/Windows/.test(navigator.userAgent)
 const savePrefs=(patch:Partial<TtsPrefs>)=>setPrefs(p=>{const n={...p,...patch};lsSet('ttsPrefs',JSON.stringify(n));return n})
 const mark=(i:number)=>{const els=readableBlocks(rootRef.current);els.forEach((e,j)=>e.classList.toggle('tts-current',j===i));return els}
 const voiceFor=()=>{const vs=window.speechSynthesis.getVoices();return vs.find(v=>v.voiceURI===prefsRef.current.voice)||vs.find(v=>v.lang.toLowerCase().startsWith(getLang()))||null}
 const speak=(i:number)=>{
  unprepare()
  const els=readableBlocks(rootRef.current)
  if(i>=els.length){mark(-1);if(prefsRef.current.autoNext&&hasNextRef.current){pendingNext.current=true;onNextRef.current()}else{playingRef.current=false;setPlaying(false);idxRef.current=0;setIdx(0);readingHold(false)}return}
  idxRef.current=i;setIdx(i);mark(i);markActivity()
  if(!revealPaged(els[i]))els[i].scrollIntoView({block:'center',behavior:'smooth'})
  // A literature voice: the narrator reads the paragraph, and makes the next one meanwhile.
  const lit=engineKnown()===false?null:voiceOf(prefsRef.current.voice)
  if(lit){
   window.speechSynthesis?.cancel()
   const tok=++token.current,n=getNarrator()
   readingHold(true)
   clearTimeout(prepTimer.current);prepTimer.current=setTimeout(()=>{if(tok===token.current&&playingRef.current)setPreparing(true)},700)
   n.speak(paragraphText(els[i]),lit,prefsRef.current.rate,{
    onstart:()=>{if(tok===token.current)unprepare()},
    onboundary:(start,len)=>{if(tok===token.current&&prefsRef.current.words)setWordHighlight(wordRange(els[i],start,len))},
    onend:()=>{setWordHighlight(null);if(tok===token.current&&playingRef.current){if(sleepRef.current==='chapter-end'&&i+1>=els.length){stopForSleep();return}speak(i+1)}},
    onerror:m=>{if(tok!==token.current)return;unprepare();setErr(m==='engine'||/not downloaded/.test(m)?t('The literature voices are not ready on this device.'):t('The voice stopped unexpectedly.')+' ('+m+')');playingRef.current=false;setPlaying(false);readingHold(false)}})
   if(els[i+1])n.prefetch(paragraphText(els[i+1]),lit,prefsRef.current.rate)
   return}
  const u=new SpeechSynthesisUtterance((els[i].textContent||'').replace(/\s+/g,' ').trim())
  const v=voiceFor();if(v){u.voice=v;u.lang=v.lang}
  u.rate=prefsRef.current.rate
  const tok=++token.current
  u.onboundary=(e:any)=>{if(tok!==token.current||!prefsRef.current.words||e.name&&e.name!=='word')return;setWordHighlight(wordRange(els[i],e.charIndex,e.charLength||((u.text.slice(e.charIndex).match(/^\S+/)||[''])[0].length)))}
  u.onend=()=>{setWordHighlight(null);if(tok===token.current&&playingRef.current){if(sleepRef.current==='chapter-end'&&i+1>=els.length){stopForSleep();return}speak(i+1)}}
  u.onerror=(e:any)=>{if(tok!==token.current||e?.error==='interrupted'||e?.error==='canceled')return;setErr(t('The voice stopped unexpectedly.')+' ('+(e?.error||'error')+')');playingRef.current=false;setPlaying(false)}
  window.speechSynthesis.cancel();window.speechSynthesis.speak(u)
 }
 const hasNextRef=useRef(hasNext),onNextRef=useRef(onNext);hasNextRef.current=hasNext;onNextRef.current=onNext
 // Android: "Stop" pressed on the reading notification.
 useEffect(()=>{const stop=()=>{unprepare();playingRef.current=false;setPlaying(false);token.current++;narrator?.cancel();holding=false;setWordHighlight(null)};window.addEventListener('nr-tts-stop',stop);return()=>window.removeEventListener('nr-tts-stop',stop)},[])
 const[hasEngine,setHasEngine]=useState(()=>engineKnown()??!!engine())
 useEffect(()=>{let live=true;engineWorks().then(ok=>{if(live)setHasEngine(ok)});return()=>{live=false}},[])
 const vstate=useVoicesState(),lit=hasEngine?voiceOf(prefs.voice):null,litReady=vstate.phase==='ready'
 const play=async()=>{
  if(!supported)return;setErr('')
  if(lit&&!(await voicesUsable())){setErr(t('Download the literature voices first, or choose another voice.'));return}
  playingRef.current=true;setPlaying(true);speak(idxRef.current)}
 const pause=()=>{unprepare();playingRef.current=false;setPlaying(false);token.current++;window.speechSynthesis?.cancel();narrator?.cancel();readingHold(false);setWordHighlight(null)}
 // Hearing a literature voice before choosing it.
 const preview=(v:Voice)=>{if(playingRef.current)return;getNarrator().speak('Hello, I am '+v.name+'. Shall I read this chapter for you?',v,prefsRef.current.rate,{onerror:m=>setErr(t('The voice stopped unexpectedly.')+' ('+m+')')})}
 const jump=(d:number)=>{const n=Math.max(0,Math.min(readableBlocks(rootRef.current).length-1,idxRef.current+d));if(playingRef.current)speak(n);else{idxRef.current=n;setIdx(n);mark(n)}}
 // New chapter: start over, and keep reading if we got here by finishing the previous one.
 useEffect(()=>{idxRef.current=0;setIdx(0);mark(-1);if(pendingNext.current&&playingRef.current){pendingNext.current=false;const tm=setTimeout(()=>speak(0),400);return()=>clearTimeout(tm)}pendingNext.current=false},[chapterKey])
 // Click a paragraph to read from there.
 useEffect(()=>{const root=rootRef.current;if(!root)return;const onClick=(e:MouseEvent)=>{if((e.target as HTMLElement).closest('a'))return;if(!(window.getSelection()?.isCollapsed??true))return;const els=readableBlocks(root);const i=els.findIndex(el=>el.contains(e.target as Node));if(i<0)return;if(playingRef.current)speak(i);else{idxRef.current=i;setIdx(i);mark(i)}};root.addEventListener('click',onClick);root.classList.add('tts-on');return()=>{root.removeEventListener('click',onClick);root.classList.remove('tts-on')}},[chapterKey])
 useEffect(()=>()=>{clearTimeout(prepTimer.current);token.current++;window.speechSynthesis?.cancel();narrator?.cancel();readingHold(false);mark(-1);setWordHighlight(null)},[])
 const total=readableBlocks(rootRef.current).length,n=Math.min(idx+1,Math.max(total,1)),of=Math.max(total,1)
 // The panel folds into a small bar that keeps reading (its options one tap away): as it was left.
 const[mini,setMini]=useState(()=>lsGet('ttsMini')==='1'),panelRef=useRef<HTMLDivElement>(null)
 const fold=(m:boolean)=>{setMini(m);lsSet('ttsMini',m?'1':'0')}
 // The end of the chapter can be scrolled above the panel, and the paragraph being read is centred
 // in what the panel leaves visible (scrollIntoView keeps to the scroll padding).
 useLayoutEffect(()=>{const el=panelRef.current;if(!el)return
  const de=document.documentElement,set=()=>de.style.setProperty('--tts-space',el.offsetHeight+30+'px')
  const ro=new ResizeObserver(set);ro.observe(el);set();de.classList.add('tts-open')
  return()=>{ro.disconnect();de.classList.remove('tts-open');de.style.removeProperty('--tts-space')}},[])
 const win=<span key="win" className="tts-win">
  {supported&&<button className="tts-fold" onClick={()=>fold(!mini)} aria-expanded={!mini} aria-label={mini?t('Show the reading options'):t('Reduce the reading bar')} title={mini?t('Show the reading options'):t('Reduce the reading bar')}><Icon name={mini?'chevup':'chevdown'}/></button>}
  <button className="tts-close" onClick={()=>{pause();onClose()}} aria-label={t('Close')} title={t('Stop reading and close')}><Icon name="x"/></button>
 </span>
 const busy=preparing&&playing&&!err
 return <div ref={panelRef} className={'tts-panel'+(mini&&supported?' tts-mini':'')} role="region" aria-label={t('Read aloud')}>
  {!supported?<div key="main" className="tts-main"><span className="tts-pos">{t('Read aloud is not available on this system.')}</span>{win}</div>:<>
   <div key="main" className="tts-main">
    <button key="prev" className="tts-btn" onClick={()=>jump(-1)} aria-label={t('Previous paragraph')} title={t('Previous paragraph')}><Icon name="skipprev"/></button>
    <button key="play" className={'tts-btn tts-play'+(busy?' busy':'')} aria-busy={busy||undefined} onClick={playing?pause:play} aria-label={playing?t('Pause'):t('Read aloud')}><Icon name={playing?'pause':'playsolid'}/></button>
    <button key="next" className="tts-btn" onClick={()=>jump(1)} aria-label={t('Next paragraph')} title={t('Next paragraph')}><Icon name="skipnext"/></button>
    <small key="pos" className="tts-pos tts-pos-long">{t('Paragraph {n} of {total}',{n,total:of})}</small>
    <small key="short" className="tts-pos-short" aria-hidden="true">{n} / {of}</small>
    {mini&&sleepLeft>0&&<small key="sleep" className="tts-sleep" title={t('Sleep timer')}><Icon name="moon" inline/>{t('{n} min',{n:sleepLeft})}</small>}
    {win}
   </div>
   {mini&&busy&&<span key="prep" className="sr-only" role="status">{t('Preparing the voice…')}</span>}
   {mini&&err&&<small key="err" className="tts-err tts-mini-err" role="alert">{err}</small>}
   {mini?<span key="line" className="tts-line" aria-hidden="true"><span style={{width:(n/of*100).toFixed(1)+'%'}}/></span>:<>
   <div key="opts" className="tts-opts">
    <label className="tts-speed">{t('Speed')}<select value={String(prefs.rate)} onChange={e=>{savePrefs({rate:Number(e.target.value)});if(playingRef.current)setTimeout(()=>speak(idxRef.current),0)}}>{[0.75,1,1.25,1.5,1.75,2].map(r=><option key={r} value={String(r)}>{r}×</option>)}</select></label>
    <label className="tts-voice">{t('Voice')}<select value={prefs.voice} onChange={e=>{narrator?.cancel();savePrefs({voice:e.target.value});if(playingRef.current)setTimeout(()=>speak(idxRef.current),0)}}><option value="">{t('Automatic')}</option>
     {hasEngine&&<optgroup label={t('Literature voices (English)')}>{VOICES.map(v=><option key={v.id} value={VOICE_PREFIX+v.id}>{voiceLabel(v)}</option>)}</optgroup>}
     <optgroup label={t('Voices of this device')}>{voices.map(v=><option key={v.voiceURI} value={v.voiceURI}>{v.name} ({v.lang})</option>)}</optgroup></select></label>
    {lit&&litReady&&<button className="tts-listen" onClick={()=>preview(lit)} disabled={playing}>{t('Listen')}</button>}
    <label className="tts-check"><input type="checkbox" checked={prefs.autoNext} onChange={e=>savePrefs({autoNext:e.target.checked})}/> {t('Continue to the next chapter')}</label>
    <label className="tts-sleepset">{t('Sleep timer')}<select value={sleep} onChange={e=>setSleep(e.target.value)}><option value="off">{t('No timer')}</option>{['15','30','45','60','90'].map(m=><option key={m} value={m}>{t('{n} min',{n:m})}</option>)}<option value="chapter-end">{t('End of chapter')}</option></select>{sleepLeft>0&&<small className="tts-sleep">{t('{n} min left',{n:sleepLeft})}</small>}</label>
    <label className="tts-check"><input type="checkbox" checked={prefs.words} onChange={e=>{savePrefs({words:e.target.checked});if(!e.target.checked)setWordHighlight(null)}}/> {t('Highlight the word being read')}</label>
   </div>
   {lit?<LiteratureVoices state={vstate}/>
    :hasEngine?<small className="tts-hint">{t('Tip: the literature voices (English), at the top of the list, read like an audiobook.')}</small>
    :onWindows&&voices.length>0&&!voices.some(v=>voiceRank(v)===2)&&<small className="tts-hint">{t('Tip: more natural voices can be added in Windows Settings › Time & language › Speech › Add voices.')}</small>}
   {busy&&<small className="tts-hint tts-prep" role="status">{t('Preparing the voice…')}</small>}
   {err&&<small className="tts-err">{err}</small>}
   </>}
  </>}
 </div>
}

// The literature voices' files: downloaded once (with the size, and a word on mobile data), the
// progress, what went wrong; once there, what they are and how to remove them.
function LiteratureVoices({state}:{state:VoicesState}){
 const mb=Math.round(voiceBytes()/1e6)
 if(state.phase==='ready')return <small className="tts-hint tts-lit">{t('English voices made on this device, for books in English ({n} MB).',{n:mb})} <button className="linkbtn" onClick={()=>{narrator?.cancel();narrator?.forget();removeVoices()}}>{t('Remove')}</button></small>
 if(state.phase==='downloading'){const p=state.total?Math.floor(100*(state.done||0)/state.total):0
  return <div className="tts-lit"><small>{t('Downloading the literature voices… {p}%',{p})}</small><div className="tts-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p}><span style={{width:p+'%'}}/></div></div>}
 return <div className="tts-lit">
  <small>{state.phase==='error'?(state.error==='engine'?t('The literature voices are not available on this device.'):t('The voices could not be downloaded: {e}',{e:state.error||''})):t('These voices read English like an audiobook, made on this device. They are downloaded once: about {n} MB.',{n:mb})}{onMobileData()?' '+t('You are on mobile data.'):''}</small>
  {state.error!=='engine'&&<button className="tts-get" onClick={()=>installVoices()}>{state.phase==='error'?t('Try again'):t('Download the voices')}</button>}
 </div>}

// React 19 re-applies dangerouslySetInnerHTML whenever the prop object changes,
// which rebuilt the whole chapter on every scroll-driven render (losing text
// selection and highlights). Keep one stable object per chapter content.
export const chapterHtmlCache={src:null as any,obj:{__html:''}}
// A chapter comes from a web site: only its text and pictures are kept. Scripts,
// frames, forms, embedded objects, event handlers (onclick, onerror…) and
// javascript: links are removed before it is shown.
const CHAPTER_DROP='script,iframe,frame,object,embed,applet,form,input,button,textarea,select,link,meta,base,style,noscript,template,svg,annotation-xml,maction,video,audio,source,track,dialog'
export function sanitizeChapter(html:string):string{
 const src=String(html||'')
 if(typeof DOMParser==='undefined')return src.replace(/<script[\s\S]*?<\/script>/gi,'')
 const doc=new DOMParser().parseFromString('<body>'+src+'</body>','text/html')
 doc.body.querySelectorAll(CHAPTER_DROP).forEach(n=>n.remove())
 doc.body.querySelectorAll('*').forEach(el=>{for(const a of Array.from(el.attributes)){const n=a.name.toLowerCase(),v=a.value.replace(/[\s\u0000-\u001f]+/g,'').toLowerCase()
  if(n.startsWith('on')||n==='srcdoc'||n==='formaction'||n==='style'&&/url\(|expression|@import/.test(v)||(n==='href'||n==='src'||n==='xlink:href'||n==='action'||n==='poster')&&/^(javascript|vbscript|data:text\/html)/.test(v))el.removeAttribute(a.name)}
  if(el.tagName==='A'){el.setAttribute('rel','noopener noreferrer nofollow')}})
 return doc.body.innerHTML}
/** The words of a chapter as the reader shows them (what is not shown left out): for searching it. */
export function chapterPlainText(html:string):string{
 if(typeof DOMParser==='undefined')return String(html||'').replace(/<[^>]*>/g,' ')
 const doc=new DOMParser().parseFromString('<body>'+String(html||'')+'</body>','text/html')
 doc.body.querySelectorAll(CHAPTER_DROP).forEach(n=>n.remove())
 return doc.body.textContent||''}
export function chapterHtml(content:any){if(content!==chapterHtmlCache.src){chapterHtmlCache.src=content;chapterHtmlCache.obj={__html:sanitizeChapter(String(content||''))}}return chapterHtmlCache.obj}

// ---- Find in chapter (Ctrl+F) — uses the CSS Custom Highlight API, no DOM changes ----
// (Capitals, accents, Arabic vowels and quotes set aside, across formatting: lib/text-search.ts,
// the same rules as the search in a whole novel, so its "3rd match" is this one's.)
export function FindBar({rootRef,chapterKey,onClose,initial}:{rootRef:React.RefObject<HTMLElement|null>,chapterKey:string,onClose:()=>void,initial?:{q:string,n:number}}){
 const[q,setQ]=useState(initial?.q||''),[count,setCount]=useState(0),[cur,setCur]=useState(0),ranges=useRef<Range[]>([]),input=useRef<HTMLInputElement>(null),start=useRef(initial?.n||0),fromInitial=useRef(!!initial)
 const hl=(window as any).CSS?.highlights,Highlight=(window as any).Highlight
 const clear=()=>{try{hl?.delete('nr-find');hl?.delete('nr-find-current')}catch{}}
 const show=(i:number)=>{const r=ranges.current[i];if(!r||!hl||!Highlight)return;hl.set('nr-find-current',new Highlight(r));if(revealPaged(r))return;const b=r.getBoundingClientRect();if(b.top<90||b.bottom>window.innerHeight-90)window.scrollBy({top:b.top-window.innerHeight/2,behavior:'smooth'})}
 useEffect(()=>{if(!initial){input.current?.focus();input.current?.select()}},[])
 useEffect(()=>{
  clear();ranges.current=[];const root=rootRef.current,needle=foldQuery(q)
  if(!root||needle.length<2){setCount(0);setCur(0);return}
  // The whole text of the chapter as one string, each piece remembering its text node.
  const nodes:Text[]=[],starts:number[]=[];let full=''
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node:Node|null
  while((node=walker.nextNode())){nodes.push(node as Text);starts.push(full.length);full+=(node as Text).data}
  const at=(i:number):[Text,number]=>{let lo=0,hi=starts.length-1;while(lo<hi){const mid=(lo+hi+1)>>1;if(starts[mid]<=i)lo=mid;else hi=mid-1}return[nodes[lo],i-starts[lo]]}
  for(const[a,b]of findAll(foldText(full),needle)){const r=document.createRange(),[n1,o1]=at(a),[n2,o2]=at(b-1);r.setStart(n1,o1);r.setEnd(n2,o2+1);ranges.current.push(r)}
  const first=Math.min(start.current,Math.max(0,ranges.current.length-1));start.current=0
  setCount(ranges.current.length);setCur(first)
  // (Opened on a match found in the whole novel: shown once the chapter has settled at its place.)
  const later=fromInitial.current;fromInitial.current=false
  if(ranges.current.length&&hl&&Highlight){hl.set('nr-find',new Highlight(...ranges.current));if(later)requestAnimationFrame(()=>requestAnimationFrame(()=>show(first)));else show(first)}
 },[q,chapterKey])
 useEffect(()=>()=>clear(),[])
 const step=(d:number)=>{if(!count)return;const n=(cur+d+count)%count;setCur(n);show(n)}
 return <div className="findbar" role="search">
  <input ref={input} value={q} placeholder={t('Find in chapter…')} aria-label={t('Find in chapter…')} onChange={e=>setQ(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();step(e.shiftKey?-1:1)}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose()}}}/>
  <small className="findcount">{q.trim().length<2?'':count?t('{i} of {n}',{i:cur+1,n:count}):t('No match')}</small>
  <button onClick={()=>step(-1)} disabled={!count} aria-label={t('Previous match')}>↑</button><button onClick={()=>step(1)} disabled={!count} aria-label={t('Next match')}>↓</button>
  <button onClick={onClose} aria-label={t('Close')}>×</button>
 </div>
}
