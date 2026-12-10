// Music section (src/features/music.tsx): the player, the person's audio files and their lists.
//  - Stations: pieces composed on the device from a seed (src/lib/music-engine.ts, run in
//    src/workers/music.worker.ts). A piece is "g:<station>:<seed>": the seed is enough to find it again.
//  - My music: audio files the person adds, copied into this device's storage (IndexedDB
//    "nr-music": the file, what its tags say, its cover). A file is "t:<id>", the id made from its
//    name and size, so a file added again finds its place back in the lists.
//  - Pieces of the online sources (src/lib/music-online.ts: radios, Audius, concerts): "r:", "a:",
//    "ia:" keys; what is known of those kept in a list or the queue is saved with the lists.
//  - Liked pieces, playlists, the volume and what was playing: localStorage "music" (so the app's
//    backups carry them; the files themselves stay on the device).
// One <audio> element plays everything and keeps playing from page to page, while reading too.
// A video that starts pauses the music. The keyboard's media keys and the Windows media overlay
// (PC), the notification controls (phone, MediaPlugin.java) drive it while it plays.
import type{MusicLang}from'./music-engine'
import{readTags}from'./music-tags'
import{isOnlineKey,radioPlayed,type OnlineItem}from'./music-online'
import{mediaOwner,claimMedia,leaveMedia}from'./media-owner'
import{getLang,t,plural}from'../i18n'

// The stations of the composer (IDS in lib/music-engine.ts; tests/unit/music-engine.test.cjs checks
// that they are the same), here so that the composer itself is loaded only when needed.
export const STATION_IDS=['lofi','ambient','piano','guitar','synth','house','rain','ocean']
// The composer (lib/music-engine.ts, a big part of the app's code) is loaded when the music
// starts or a station's piece is named, not when the app opens. The piece playing gets its real
// name when it comes.
type Engine=typeof import('./music-engine')
let engineMod:Engine|null=null,engineP:Promise<Engine>|null=null
function engine(){return engineP||(engineP=import('./music-engine').then(m=>{engineMod=m
 if(P.cur&&P.cur.k[0]==='g'&&validGen(P.cur.k)){const d=desc(P.cur.k);P.cur={...P.cur,title:d.title,sub:d.sub,dur:d.dur,gen:d.gen};if(P.state==='playing'&&mine())takeMedia()}
 emit();return m},e=>{engineP=null;throw e}))}
// Colours of the stations' covers (drawn on the device, drawCover below).
export const STATION_PAL:Record<string,[string,string,string]>={lofi:['#2B2A4C','#F2A65A','#F7EBD0'],piano:['#E9E2D4','#1C1B22','#B23A48'],guitar:['#E3B04B','#6E3518','#FFF4DC'],ambient:['#C9DCE6','#4E7391','#F6F8F3'],synth:['#1A0B3B','#FF3D81','#29E7CD'],house:['#16161A','#F5D547','#EDEDED'],rain:['#23395B','#8FB8DE','#DCE8F4'],ocean:['#0B5C63','#F2E8CF','#06343F']}
const PALS:[string,string,string][]=[['#1F3A5F','#F4B942','#F1ECE1'],['#E4572E','#17223B','#F3E9D2'],['#2E5E4E','#F2C14E','#F7F3E3'],['#F1D6C1','#5B2333','#2A4D69'],['#3D2C5A','#F49D6E','#EAE0F5'],['#D9E5D6','#28536B','#C2948A'],['#0F4C5C','#E36414','#F5EFE0'],['#F6C453','#1B1B3A','#E84855'],['#22333B','#C6AC8F','#EAE0D5'],['#B8336A','#F4E4C1','#1D3557']]
// The station suggested at this hour (the first button of the Stations page).
export const suggest=()=>{const h=new Date().getHours();return h<5?'rain':h<9?'guitar':h<12?'piano':h<17?'lofi':h<20?'house':h<22?'synth':'ambient'}

export type Track={id:string,name:string,size:number,type:string,at:number,ix:number,title:string,artist:string,album:string,aa:string,no:number,year:number,dur:number,art:string|null,peaks:Uint8Array|null,np?:number}
export type Desc={gone?:boolean,title:string,sub:string,dur:number,track?:Track,gen?:{st:string,seed:number,sub:string},online?:OnlineItem}
export type Ctx={type:'station',id:string}|{type:'album'|'artist',name:string,key:string}|{type:'list',id:string}|{type:'liked'}|{type:'lib'}|{type:'queue'}|{type:'src',name:string}|{type:'show',id:string,name:string}
export type Playlist={id:string,name:string,items:string[]}
export type PlayState='idle'|'loading'|'playing'|'paused'

const clamp=(x:number,a:number,b:number)=>x<a?a:x>b?b:x
export const hash=(s:string)=>{let x=2166136261;for(let i=0;i<s.length;i++){x^=s.charCodeAt(i);x=Math.imul(x,16777619)}return x>>>0}
export const norm=(s:string)=>(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').trim()
const shuffleArr=<T>(a:T[])=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
const newSeed=()=>{let v=0;try{v=crypto.getRandomValues(new Uint32Array(1))[0]}catch{v=Math.floor(Math.random()*4294967296)}return(v%1999999999)+1}
export const gk=(st:string,seed:number)=>'g:'+st+':'+seed
const validGen=(k:string)=>{const p=k.split(':');return p.length===3&&STATION_IDS.includes(p[1])&&/^\d{1,10}$/.test(p[2])}
const lang=():MusicLang=>getLang()==='fr'?'fr':'en'
export const fmtTime=(s:number)=>{if(!isFinite(s)||s<0)s=0;s=Math.floor(s+0.25);const m=Math.floor(s/60),x=s%60;return(m>=60?Math.floor(m/60)+':'+String(m%60).padStart(2,'0'):m)+':'+String(x).padStart(2,'0')}
export const fmtLong=(s:number)=>{const m=Math.max(1,Math.round(s/60));return m<60?t('{n} min',{n:m}):t('{h} h {m} min',{h:Math.floor(m/60),m:String(m%60).padStart(2,'0')})}

// ---- Change notices for the screens (useSyncExternalStore in features/music.tsx) ----------
let version=0,timeVersion=0,queued=false
const subs=new Set<()=>void>(),timeSubs=new Set<()=>void>()
function emit(){version++;if(queued)return;queued=true;queueMicrotask(()=>{queued=false;for(const f of[...subs])f()})}
const emitTime=()=>{timeVersion++;for(const f of[...timeSubs])f()}

// ---- The composer: in a worker, or in the page where workers are missing -----------------
type Job={st:string,seed:number,onProg?:(p:number)=>void,res:(r:any)=>void,rej:(e:any)=>void,alive:boolean,dead:boolean,wd:any,id:number}
const Gen=(()=>{
 let worker:any=null,booting:Promise<any>|null=null,seq=0
 const pend=new Map<number,Job>(),jobs=new Map<string,Job>()
 const local=(j:Job)=>engine().then(e=>e.renderAsync(j.st,j.seed,j.onProg,()=>j.dead)).then(j.res,j.rej)
 const fallback=()=>{const all=[...pend.values()];pend.clear();try{worker?.terminate()}catch{};worker=false;for(const j of all){clearTimeout(j.wd);if(!j.dead)local(j)}}
 const boot=async()=>{
  // UI tests can put a stand-in here; the app starts the real worker.
  const test=(window as any).__nrMusicWorker
  try{
   const W=typeof test==='function'?test:(await import('../workers/music.worker?worker&inline')).default
   const w=new W()
   w.onmessage=(e:any)=>{const m=e.data,j=pend.get(m?.id);if(!j)return;j.alive=true;if(m.prog!=null){j.onProg?.(m.prog);return}pend.delete(m.id);clearTimeout(j.wd);if(m.ok)j.res({wav:m.wav,peaks:m.peaks,dur:m.dur});else local(j)}
   w.onerror=(e:any)=>{e?.preventDefault?.();fallback()}
   return w
  }catch{return false}
 }
 const render=(st:string,seed:number,onProg?:(p:number)=>void)=>new Promise<{wav:ArrayBuffer,peaks:Uint8Array,dur:number}>((res,rej)=>{
  const key=st+':'+seed,j:Job={st,seed,onProg,res,rej,alive:false,dead:false,wd:0,id:0};jobs.set(key,j)
  const done=(f:(v:any)=>void)=>(v:any)=>{if(jobs.get(key)===j)jobs.delete(key);f(v)};j.res=done(res);j.rej=done(rej)
  const go=()=>{if(!worker){local(j);return}const id=j.id=++seq;pend.set(id,j);j.wd=setTimeout(()=>{if(!j.alive&&pend.has(id))fallback()},4000);try{worker.postMessage({id,st,seed})}catch{fallback()}}
  if(worker===null){if(!booting)booting=boot().then(w=>{worker=w;return w});booting.then(go)}else go()
 })
 const cancel=(st:string,seed:number)=>{const j=jobs.get(st+':'+seed);if(!j)return;j.dead=true;clearTimeout(j.wd);if(j.id&&pend.delete(j.id)&&worker)try{worker.postMessage({cancel:j.id})}catch{};j.rej(new Error('cancelled'))}
 return{render,cancel}
})()
type Piece={k:string,url:string|null,peaks:Uint8Array|null,dur:number,p:Promise<Piece>,cbs:Set<(p:number)=>void>}
const Pieces={
 m:new Map<string,Piece>(),
 get(k:string,onProg?:(p:number)=>void):Promise<Piece>{
  let e=this.m.get(k)
  if(!e){
   const p=k.split(':'),x:Piece={k,url:null,peaks:null,dur:0,p:null as any,cbs:new Set()};e=x
   x.p=Gen.render(p[1],Number(p[2]),v=>x.cbs.forEach(f=>f(v))).then(r=>{x.url=URL.createObjectURL(new Blob([r.wav],{type:'audio/wav'}));x.peaks=r.peaks;x.dur=r.dur;x.cbs.clear();return x},err=>{if(this.m.get(k)===x)this.m.delete(k);throw err})
   this.m.set(k,x)
  }else{this.m.delete(k);this.m.set(k,e)}
  if(onProg&&!e.url)e.cbs.add(onProg)
  this.trim();return e.p
 },
 // What stays: the piece playing, the next, the previous, and the one made ready for the first button.
 trim(){const keep=new Set([P.cur?.k,P.q[P.i+1],P.q[P.i-1],warm&&gk(warm.st,warm.seed)]);for(const[k,e]of this.m){if(this.m.size<=3)break;if(keep.has(k)||!e.url)continue;URL.revokeObjectURL(e.url);this.m.delete(k)}},
 drop(k:string){const e=this.m.get(k);if(!e||P.cur?.k===k||P.q[P.i+1]===k)return;this.m.delete(k);if(e.url)URL.revokeObjectURL(e.url);else{const p=k.split(':');Gen.cancel(p[1],Number(p[2]))}}
}
const metaMemo=new Map<string,{title:string,sub:string,dur:number}>()
function genMeta(st:string,seed:number){const L=lang(),k=st+':'+seed+':'+L;let m=metaMemo.get(k);if(!m){if(!engineMod){engine().catch(()=>{});return{title:'…',sub:'',dur:0}}m=engineMod.describe(st,seed,L);metaMemo.set(k,m);if(metaMemo.size>600)metaMemo.delete(metaMemo.keys().next().value!)}return m}

// ---- Covers: drawn for the stations' pieces and for files without a picture ---------------
const rng=(seed:number)=>{let a=seed>>>0;return()=>{a=(a+0x6D2B79F5)|0;let x=Math.imul(a^(a>>>15),1|a);x=(x+Math.imul(x^(x>>>7),61|x))^x;return((x^(x>>>14))>>>0)/4294967296}}
export function drawCover(cv:HTMLCanvasElement,S:number,seed:string,pal:[string,string,string]){
 cv.width=cv.height=S;const c=cv.getContext('2d');if(!c)return
 const R=rng(hash(seed)),bg=pal[0],a=pal[1],b=pal[2],kind=Math.floor(R()*6)
 c.fillStyle=bg;c.fillRect(0,0,S,S)
 if(kind===0){c.fillStyle=a;c.beginPath();c.arc(S*(0.3+R()*0.4),S*(0.34+R()*0.1),S*(0.24+R()*0.12),0,7);c.fill();c.fillStyle=b;const n=3+Math.floor(R()*3),hh=S*0.045;for(let i=0;i<n;i++)c.fillRect(0,S*0.68+i*hh*1.9,S,hh)}
 else if(kind===1){const n=5+Math.floor(R()*4),w=S/(n*1.6+0.6);for(let i=0;i<n;i++){const hh=S*(0.2+R()*0.6);c.fillStyle=i%3===2?b:a;c.fillRect(w*0.6+i*w*1.6,S-hh,w,hh)}}
 else if(kind===2){const cx=R()<0.5?0:S,cy=R()<0.5?0:S,n=4+Math.floor(R()*3);for(let i=n;i>0;i--){c.fillStyle=i%2?a:i%4===0?b:bg;c.beginPath();c.moveTo(cx,cy);c.arc(cx,cy,S*0.95*i/n,0,7);c.fill()}}
 else if(kind===3){c.fillStyle=a;c.beginPath();c.moveTo(0,S);c.lineTo(S,S*(0.1+R()*0.3));c.lineTo(S,S);c.fill();c.fillStyle=b;c.beginPath();c.arc(S*(0.25+R()*0.2),S*(0.28+R()*0.1),S*0.11,0,7);c.fill()}
 else if(kind===4){const q=S/3;for(let i=0;i<3;i++)for(let j=0;j<3;j++){const x=Math.floor(R()*5);if(x===4)continue;c.fillStyle=(i+j)%2?a:b;c.save();c.beginPath();c.rect(i*q,j*q,q,q);c.clip();c.beginPath();c.arc((i+(x&1))*q,(j+(x>>1))*q,q,0,7);c.fill();c.restore()}}
 else{const n=3+Math.floor(R()*2);for(let k=0;k<n;k++){c.fillStyle=k%2?b:a;const y0=S*(0.3+k*0.17),amp=S*(0.03+R()*0.05),f=1+R()*2,ph=R()*6;c.beginPath();c.moveTo(0,S);for(let x=0;x<=S+1;x+=S/32)c.lineTo(x,y0+amp*Math.sin(ph+x/S*f*6.28));c.lineTo(S,S);c.fill()}}
}
const coverMemo=new Map<string,string>()
export function coverURL(seed:string,pal:[string,string,string],size:number){
 const k=seed+'|'+size;let u=coverMemo.get(k)
 if(!u){const cv=document.createElement('canvas');drawCover(cv,size,seed,pal);u=cv.toDataURL(size>200?'image/jpeg':'image/png',0.88);coverMemo.set(k,u);if(coverMemo.size>400)coverMemo.delete(coverMemo.keys().next().value!)}
 return u
}

// ---- Storage: the files in IndexedDB (in memory where it is missing) ----------------------
const DB=(()=>{
 let db:IDBDatabase|null=null,ok=false
 const mem={tracks:new Map<string,Track>(),blobs:new Map<string,Blob>(),arts:new Map<string,any>()}
 const open=()=>new Promise<boolean>(res=>{
  let done=false;const fin=(v:boolean)=>{if(!done){done=true;ok=v;res(v)}}
  try{const rq=indexedDB.open('nr-music',1)
   rq.onupgradeneeded=()=>{const d=rq.result;d.createObjectStore('tracks',{keyPath:'id'});d.createObjectStore('blobs');d.createObjectStore('arts')}
   rq.onsuccess=()=>{if(done){try{rq.result.close()}catch{}return}db=rq.result;db.onversionchange=()=>{try{db?.close()}catch{}};fin(true)}
   rq.onerror=rq.onblocked=()=>fin(false)}catch{fin(false)}
  setTimeout(()=>fin(false),4000)})
 const tx=<T>(stores:string|string[],mode:IDBTransactionMode,fn:(t:IDBTransaction)=>IDBRequest|void)=>new Promise<T>((res,rej)=>{try{const x=db!.transaction(stores,mode);let r:any;x.oncomplete=()=>res(r?.result);x.onerror=x.onabort=()=>rej(x.error||Error('storage'));r=fn(x)}catch(e){rej(e)}})
 return{
  open,isOk:()=>ok,
  all:()=>ok?tx<Track[]>('tracks','readonly',x=>x.objectStore('tracks').getAll()):Promise.resolve([...mem.tracks.values()]),
  add:(m:Track,b:Blob)=>ok?tx('tracks blobs'.split(' '),'readwrite',x=>{x.objectStore('blobs').put(b,m.id);return x.objectStore('tracks').put(m)}):(mem.tracks.set(m.id,m),mem.blobs.set(m.id,b),Promise.resolve()),
  putTrack:(m:Track)=>ok?tx('tracks','readwrite',x=>x.objectStore('tracks').put(m)):(mem.tracks.set(m.id,m),Promise.resolve()),
  getBlob:(id:string)=>ok?tx<Blob|undefined>('blobs','readonly',x=>x.objectStore('blobs').get(id)):Promise.resolve(mem.blobs.get(id)),
  del:(id:string)=>ok?tx('tracks blobs'.split(' '),'readwrite',x=>{x.objectStore('blobs').delete(id);return x.objectStore('tracks').delete(id)}):(mem.tracks.delete(id),mem.blobs.delete(id),Promise.resolve()),
  putArt:(k:string,a:any)=>ok?tx('arts','readwrite',x=>x.objectStore('arts').put(a,k)):(mem.arts.set(k,a),Promise.resolve()),
  getArt:(k:string)=>ok?tx<any>('arts','readonly',x=>x.objectStore('arts').get(k)):Promise.resolve(mem.arts.get(k)),
  delArt:(k:string)=>ok?tx('arts','readwrite',x=>x.objectStore('arts').delete(k)):(mem.arts.delete(k),Promise.resolve()),
  clear:()=>ok?tx('tracks blobs arts'.split(' '),'readwrite',x=>{x.objectStore('blobs').clear();x.objectStore('arts').clear();return x.objectStore('tracks').clear()}):(mem.tracks.clear(),mem.blobs.clear(),mem.arts.clear(),Promise.resolve())
 }
})()

// ---- Saved state (localStorage "music") ------------------------------------------------
const S={liked:[] as string[],lists:[] as Playlist[],names:{} as Record<string,string>,online:{} as Record<string,OnlineItem>,vol:1,repeat:'off' as 'off'|'all'|'one',shuffle:false,last:null as any}
// (A concert's piece has the item and file names of archive.org in its key.)
const goodKey=(k:any)=>typeof k==='string'&&k.length<400
function loadState(){
 try{const j=JSON.parse(localStorage.getItem('music')||'null');if(!j||typeof j!=='object')return
  if(Array.isArray(j.liked))S.liked=j.liked.filter(goodKey).slice(0,5000)
  if(Array.isArray(j.lists))S.lists=j.lists.filter((x:any)=>x&&typeof x.id==='string'&&typeof x.name==='string'&&Array.isArray(x.items)).slice(0,300).map((x:any)=>({id:x.id.slice(0,40),name:x.name.slice(0,80),items:x.items.filter(goodKey).slice(0,5000)}))
  if(j.names&&typeof j.names==='object')for(const k in j.names)if(typeof j.names[k]==='string'&&goodKey(k))S.names[k]=j.names[k].slice(0,300)
  if(j.online&&typeof j.online==='object')for(const k in j.online){const o=cleanOnline(j.online[k]);if(o&&o.k===k&&goodKey(k))S.online[k]=o}
  if(typeof j.vol==='number')S.vol=clamp(j.vol,0,1)
  if(j.repeat==='all'||j.repeat==='one')S.repeat=j.repeat
  S.shuffle=!!j.shuffle
  if(j.last&&Array.isArray(j.last.q))S.last=j.last
 }catch{}
}
// The titles of files kept in lists: shown even when the file is no longer on the device. And what is
// known of the online pieces kept in lists or in the queue: they play again after a restart.
function keepNames(){const used=new Set(S.liked);for(const l of S.lists)for(const k of l.items)used.add(k);const n:Record<string,string>={};for(const k of used){if(k[0]!=='t')continue;const x=L.tracks.get(k.slice(2));if(x)n[k]=x.title;else if(S.names[k])n[k]=S.names[k]}S.names=n
 const on:Record<string,OnlineItem>={},keep=(k:string)=>{if(!isOnlineKey(k)||on[k])return;const o=onlineOf(k);if(o)on[k]=o}
 for(const k of used)keep(k);if(S.last)for(const k of(S.last.q||[]).slice(0,500))keep(k);S.online=on}
// ---- Online pieces (src/lib/music-online.ts): what the Discover page found, and what lists keep --
const OM=new Map<string,OnlineItem>()
const cleanOnline=(o:any):OnlineItem|null=>{if(!o||typeof o!=='object'||typeof o.k!=='string'||!isOnlineKey(o.k)||!/^(radio|audius|ia)$/.test(o.src)||typeof o.title!=='string'||!/^https?:\/\//.test(String(o.url)))return null
 const s=(x:any,m=300)=>typeof x==='string'?x.slice(0,m):''
 return{k:o.k,src:o.src,title:s(o.title,160),artist:s(o.artist,120),sub:s(o.sub),facts:s(o.facts),art:/^https?:\/\//.test(String(o.art))?s(o.art,1000):'',dur:Math.max(0,Number(o.dur)||0),url:s(o.url,1000),page:/^https?:\/\//.test(String(o.page))?s(o.page,1000):'',live:o.live===true}}
export function onlineOf(k:string):OnlineItem|undefined{return OM.get(k)||S.online[k]}
/** Pieces found online (a search, a concert): they can be played, liked and put in lists. */
export function rememberOnline(items:OnlineItem[]){for(const o of items)OM.set(o.k,o)}
let saveTimer:any=0
function saveNow(){clearTimeout(saveTimer);saveTimer=0;if(!started)return;snapshotLast();if(libReady)keepNames();try{localStorage.setItem('music',JSON.stringify(S))}catch{}}
const save=()=>{if(!saveTimer)saveTimer=setTimeout(saveNow,250)}

// ---- Library -----------------------------------------------------------------------------
const L={tracks:new Map<string,Track>(),list:[] as Track[],arts:new Set<string>()}
let libReady=false
const sortLib=()=>{L.list=[...L.tracks.values()].sort((a,b)=>(b.at-a.at)||(a.ix-b.ix))}
export function desc(k:string):Desc{
 if(isOnlineKey(k)){const o=onlineOf(k);return o?{title:o.title,sub:o.sub,dur:o.dur,online:o}:{gone:true,title:S.names[k]||t('Piece not found'),sub:'',dur:0}}
 if(k[0]==='t'){
  const x=L.tracks.get(k.slice(2))
  if(!x)return{gone:true,title:S.names[k]||t('Missing file'),sub:t('No longer on this device: add the file again'),dur:0}
  return{title:x.title,sub:[x.artist,x.album].filter(Boolean).join(', ')||t('Unknown artist'),dur:x.dur||0,track:x}
 }
 const p=k.split(':');if(!validGen(k))return{gone:true,title:t('Piece not found'),sub:'',dur:0}
 const m=genMeta(p[1],Number(p[2]))
 return{title:m.title,sub:m.sub,dur:m.dur,gen:{st:p[1],seed:Number(p[2]),sub:m.sub}}
}
const fallbackCover=(x:Track,big:boolean)=>{const s=x.album||x.artist||x.title;return coverURL('f:'+s,PALS[hash(s)%PALS.length],big?480:96)}
const artUrls=new Map<string,string|null>(),artWait=new Map<string,Promise<string|null>>()
function artUrl(key:string,size:'full'|'thumb'){
 const ck=key+'|'+size;if(artUrls.has(ck))return Promise.resolve(artUrls.get(ck)!);let p=artWait.get(ck);if(p)return p
 p=DB.getArt(key).then(a=>{const b=a&&(size==='full'?a.full:a.thumb),u=b?URL.createObjectURL(b):null;artUrls.set(ck,u);artWait.delete(ck);return u},()=>{artWait.delete(ck);return null})
 artWait.set(ck,p);return p
}
/** The drawn cover of an online piece: under its picture (shown when that one does not load). */
export function onlineFallback(o:OnlineItem,big=false){const s=o.src==='radio'?o.title:o.artist||o.title;return coverURL('o:'+s,PALS[hash(s)%PALS.length],big?480:96)}
/** A cover at once when it is known (a drawn one, or a picture already read), else undefined. */
export function coverNow(k:string,big=false):string|null|undefined{
 const d=desc(k)
 if(d.gen)return coverURL(k,STATION_PAL[d.gen.st],big?480:96)
 if(d.online)return d.online.art||onlineFallback(d.online,big)
 if(!d.track)return null
 if(!d.track.art)return fallbackCover(d.track,big)
 const u=artUrls.get(d.track.art+'|'+(big?'full':'thumb'));return u===undefined?undefined:u||fallbackCover(d.track,big)
}
export async function coverOf(k:string,big=false){const now=coverNow(k,big);if(now!==undefined)return now;const x=desc(k).track!;return(await artUrl(x.art!,big?'full':'thumb'))||fallbackCover(x,big)}
export const stationCover=(st:string,size=360)=>coverURL('st:'+st,STATION_PAL[st],size)

// ---- Adding files ------------------------------------------------------------------------
const EXT=/\.(mp3|m4a|m4b|mp4|aac|flac|ogg|oga|opus|wav|weba|webm|aif|aiff)$/i
const MIME:Record<string,string>={mp3:'audio/mpeg',m4a:'audio/mp4',m4b:'audio/mp4',mp4:'audio/mp4',aac:'audio/aac',flac:'audio/flac',ogg:'audio/ogg',oga:'audio/ogg',opus:'audio/ogg',wav:'audio/wav',weba:'audio/webm',webm:'audio/webm'}
export const isAudioFile=(f:File)=>/^audio\//.test(f.type)||EXT.test(f.name)
function fromName(name:string){
 let s=name.replace(/\.[a-z0-9]{2,5}$/i,'').replace(/_/g,' ').replace(/\s+/g,' ').trim(),no=0
 const m=s.match(/^(?:(\d{1,3})\s*[-.)]\s+|(0\d{1,2})\s+)/);if(m&&s.length>m[0].length){no=Number(m[1]||m[2]);s=s.slice(m[0].length)}
 const i=s.indexOf(' - ');return i>0&&i<s.length-3?{artist:s.slice(0,i).trim(),title:s.slice(i+3).trim(),no}:{artist:'',title:s||name,no}
}
const probe=(b:Blob)=>new Promise<{ok:boolean,dur:number}>(res=>{
 const a=new Audio(),url=URL.createObjectURL(b);let done=false
 const fin=(ok:boolean,d:number)=>{if(done)return;done=true;a.onloadedmetadata=a.onerror=null;try{a.removeAttribute('src');a.load()}catch{};URL.revokeObjectURL(url);res({ok,dur:d})}
 a.preload='metadata';a.onloadedmetadata=()=>fin(true,isFinite(a.duration)?a.duration:0);a.onerror=()=>fin(false,0);setTimeout(()=>fin(true,0),8000);a.src=url})
async function makeArt(pic:{data:Uint8Array,mime:string}){
 try{
  const src=new Blob([pic.data as BlobPart],{type:pic.mime}),img:any=await createImageBitmap(src)
  const mk=(size:number,q:number)=>new Promise<Blob|null>(ok=>{const side=Math.min(img.width,img.height),cv=document.createElement('canvas');cv.width=cv.height=Math.min(size,side);cv.getContext('2d')!.drawImage(img,(img.width-side)/2,(img.height-side)/2,side,side,0,0,cv.width,cv.height);cv.toBlob(ok,'image/jpeg',q)})
  const full=await mk(560,0.86),thumb=await mk(112,0.8);img.close?.()
  return full&&thumb?{full,thumb}:null
 }catch{return null}
}
const isQuota=(e:any)=>!!e&&(e.name==='QuotaExceededError'||/quota/i.test(e.message||''))
export type ImportState={done:number,total:number,name:string}
type ImportJob={queue:File[],done:number,at:number,cancel:boolean,added:number,dup:number,bad:string[],full:boolean}
let imp:ImportJob|null=null
async function importOne(f:File,job:ImportJob,ix:number){
 const ext=((f.name.match(/\.([a-z0-9]+)$/i)||[])[1]||'').toLowerCase(),type=f.type||MIME[ext]||'audio/mpeg'
 const id='x'+hash(f.name+'|'+f.size).toString(36)+f.size.toString(36)
 if(L.tracks.has(id)){job.dup++;return}
 const blob=f.type?f:new Blob([f],{type})
 const[tags,pr]=await Promise.all([readTags(f),probe(blob)])
 if(!pr.ok){job.bad.push(f.name);return}
 const fb=fromName(f.name),aa=tags.albumArtist||''
 const x:Track={id,name:f.name,size:f.size,type,at:job.at,ix,title:tags.title||fb.title,artist:tags.artist||fb.artist,album:tags.album||'',aa,no:tags.track||fb.no||0,year:tags.year||0,dur:pr.dur,art:null,peaks:null}
 const key=x.album?'a:'+hash(norm(x.album)+'|'+norm(aa||x.artist)).toString(36):'i:'+id
 if(tags.picture&&!L.arts.has(key)){const a=await makeArt(tags.picture);if(a){await DB.putArt(key,a);L.arts.add(key)}}
 if(L.arts.has(key))x.art=key
 await DB.add(x,blob);L.tracks.set(id,x);job.added++
}
async function importFiles(files:File[]){
 const list=files.filter(f=>isAudioFile(f)||f.type==='video/mp4'||f.type==='video/webm'||f.type==='application/ogg')
 if(!list.length){toast(t('No audio file in what you picked.'));return}
 if(imp){imp.queue.push(...list);emit();return}
 const job:ImportJob={queue:list,done:0,at:Date.now(),cancel:false,added:0,dup:0,bad:[],full:false};imp=job;emit()
 // The files are the person's: the browser is asked not to clear them when the disk fills up.
 try{(navigator as any).storage?.persist?.()?.catch?.(()=>{})}catch{}
 let last=0
 for(let i=0;i<job.queue.length&&!job.cancel;i++){
  try{await importOne(job.queue[i],job,i)}catch(e){if(isQuota(e)){job.full=true;break}job.bad.push(job.queue[i].name)}
  job.done++;if(Date.now()-last>500){last=Date.now();sortLib();emit()}
 }
 imp=null;sortLib()
 const parts:string[]=[]
 if(job.added)parts.push(plural(job.added,'{n} file added','{n} files added'))
 if(job.dup)parts.push(plural(job.dup,'{n} already there','{n} already there'))
 if(job.bad.length)parts.push(job.bad.length===1?t('cannot be played here: {name}',{name:job.bad[0]}):t('{n} cannot be played here',{n:job.bad.length}))
 if(job.full)parts.push(t('storage full, the rest was not added'))
 if(job.cancel&&job.done<job.queue.length)parts.push(t('stopped'))
 const msg=parts.join(', ');toast((msg?msg.charAt(0).toUpperCase()+msg.slice(1):t('Nothing to add'))+'.',job.bad.length||job.full?6000:3200)
 if(job.added&&!DB.isOk())setTimeout(()=>toast(t('This device has no storage for them: they stay until the app is closed.'),6000),3400)
 save();emit()
}
async function removeTrack(id:string){
 const x=L.tracks.get(id);if(!x)return;const k='t:'+id
 try{await DB.del(id)}catch{}
 L.tracks.delete(id);sortLib()
 if(x.art&&!L.list.some(y=>y.art===x.art)){L.arts.delete(x.art);DB.delArt(x.art).catch(()=>{})}
 S.liked=S.liked.filter(y=>y!==k);for(const l of S.lists)l.items=l.items.filter(y=>y!==k)
 dropFromQueue(k);save();emit();toast(t('“{title}” removed from your music.',{title:x.title}))
}
async function clearLibrary(){
 try{await DB.clear()}catch{}
 L.tracks.clear();L.arts.clear();L.list=[];for(const u of artUrls.values())if(u)URL.revokeObjectURL(u);artUrls.clear()
 if(P.cur?.k[0]==='t')stopAll();else{P.q=P.q.filter(k=>k[0]!=='t');P.base=P.base.filter(k=>k[0]!=='t');P.i=P.cur?Math.max(0,P.q.indexOf(P.cur.k)):-1}
 save();emit();toast(t('Your music files were removed from this device.'))
}

// The PC's page plays only local media: its bridge gives a local address that brings the online one
// (nrstream:, electron/media-stream.cjs). The phone plays the address itself.
function mediaUrl(u:string){const f=(window as any).novelReader?.mediaUrl;try{return typeof f==='function'?String(f(u)):u}catch{return u}}

// ---- The player ----------------------------------------------------------------------------
const A:HTMLAudioElement=typeof Audio!=='undefined'?new Audio():({} as any)
A.preload='auto'
type Cur=Desc&{k:string,peaks:Uint8Array|null}
// A radio plays live: nowhere to go to in it (the system's controls must not try).
const canSeek=()=>P.loaded&&!P.cur?.online?.live
const P={q:[] as string[],base:[] as string[],i:-1,ctx:null as Ctx|null,cur:null as Cur|null,state:'idle' as PlayState,tok:0,objUrl:null as string|null,unlocked:false,fails:0,seekTo:0,loaded:false,prog:0,resumeAt:0}
const sleep={at:0,track:false}
// A silent sound started by the click itself: phones only let a click start sound, and the piece
// may need a few seconds to be composed. The real piece follows on the same element.
const SIL=(()=>{try{const n=8000,b=new ArrayBuffer(44+n*2),v=new DataView(b),w=(o:number,s:string)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i))};w(0,'RIFF');v.setUint32(4,36+n*2,true);w(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,n*2,true);return URL.createObjectURL(new Blob([b],{type:'audio/wav'}))}catch{return''}})()
const silent=()=>!!SIL&&A.getAttribute?.('src')===SIL
function unlock(){if(P.unlocked||(P.loaded&&!A.paused)){P.unlocked=true;return}P.unlocked=true;if(!SIL)return;try{A.loop=true;A.src=SIL;A.play()?.catch?.(()=>{})}catch{}}
function playKeys(keys:string[],start:number,ctx:Ctx){
 const first=keys[start];keys=keys.filter(k=>!desc(k).gone);start=Math.max(0,keys.indexOf(first))
 if(!keys.length)return;unlock();P.base=keys.slice();P.ctx=ctx
 if(S.shuffle&&keys.length>1){const rest=keys.filter((_,j)=>j!==start);P.q=[keys[start]].concat(shuffleArr(rest));P.i=0}else{P.q=keys.slice();P.i=start}
 load(P.i)
}
// The station of the first button is composed in advance once the Stations page is open, so the
// first click plays at once (dropped after 12 minutes if unused).
let warm:{st:string,seed:number}|null=null,warmT:any=0
function prewarm(){
 if(warm||P.cur||document.hidden||((navigator as any).deviceMemory&&(navigator as any).deviceMemory<2))return
 const w=warm={st:suggest(),seed:newSeed()},k=gk(w.st,w.seed)
 Pieces.get(k).catch(()=>{if(warm===w)warm=null})
 clearTimeout(warmT);warmT=setTimeout(()=>{if(warm===w){warm=null;Pieces.drop(k)}},12*60000)
}
function playStation(id:string){
 unlock();const seed=warm&&warm.st===id?warm.seed:newSeed()
 if(warm&&warm.st!==id){const k=gk(warm.st,warm.seed);warm=null;Pieces.drop(k)}else warm=null
 P.ctx={type:'station',id};P.base=[];P.q=[gk(id,seed)];P.i=0;load(0)
}
async function load(i:number,opt:{seek?:number,auto?:boolean}={}){
 const tok=++P.tok,k=P.q[i],was=P.cur?.k;if(k==null)return
 P.i=i;P.loaded=false;P.state='loading';P.prog=0;P.cur={k,peaks:null,...desc(k)};P.seekTo=opt.seek||0;P.resumeAt=0
 if(!silent())try{A.pause()}catch{}
 if(P.ctx?.type==='station'&&i>=P.q.length-1)P.q.push(gk(P.ctx.id,newSeed()))
 if(was&&was!==k&&was[0]==='g'){const e=Pieces.m.get(was);if(e&&!e.url)Pieces.drop(was)}
 Pieces.trim();emit();emitTime();save()
 if(P.cur.gone){fail('absent',tok);return}
 let url='',own=false
 try{
  if(k[0]==='t'){const b=await DB.getBlob(k.slice(2));if(!b)throw Error('absent');url=URL.createObjectURL(b);own=true}
  // A radio: Radio Browser counts the play and gives the station's address of the moment (4 s at most).
  else if(P.cur.online){const o=P.cur.online;url=mediaUrl(o.src==='radio'?(await Promise.race([radioPlayed(k),new Promise<string>(r=>setTimeout(()=>r(''),4000))]))||o.url:o.url)}
  else{const e=await Pieces.get(k,p=>{if(tok===P.tok){P.prog=p;emit()}});url=e.url!;if(tok===P.tok&&P.cur){P.cur.peaks=e.peaks;P.cur.dur=e.dur}}
 }catch(e){if(tok===P.tok)fail(e,tok);return}
 if(tok!==P.tok){if(own)URL.revokeObjectURL(url);return}
 const old=P.objUrl;P.objUrl=own?url:null
 A.loop=false;A.src=url;P.loaded=true;if(old)setTimeout(()=>URL.revokeObjectURL(old),2000)
 if(P.cur.track?.peaks)P.cur.peaks=P.cur.track.peaks
 if(opt.auto===false){P.state='paused';emit();return}
 emit();doPlay()
}
function doPlay(){
 let p:any;A.loop=false;try{p=A.play()}catch(e){p=Promise.reject(e)}
 p?.then?.(()=>{},(e:any)=>{if(!e||e.name==='AbortError')return;if(e.name==='NotAllowedError'){P.state='paused';P.unlocked=false;emit();mediaUpdate(true);toast(t('Press play to start.'))}})
}
function fail(e:any,tok:number){
 const c=P.cur,name=c?c.title:'',absent=e==='absent'||e?.message==='absent'
 P.fails++;P.state='paused';if(silent()){try{A.pause();A.removeAttribute('src');A.load()}catch{};P.unlocked=false}emit();mediaUpdate(true)
 const on=c?.online
 toast(c?.gen?t('The piece could not be composed. Start the station again.'):on?(on.src==='radio'?t('“{title}” does not answer right now.',{title:name}):absent?t('“{title}” is no longer known: find it again in Discover.',{title:name}):t('“{title}” cannot be played now: check the connection, or try again later.',{title:name})):absent?t('“{title}” is no longer on this device. Add the file again to find it back.',{title:name}):t('“{title}” cannot be played: the file is damaged, or in a format this device does not read.',{title:name}),5200)
 if(P.fails<3&&c&&!c.gen&&P.i+1<P.q.length)setTimeout(()=>{if(tok===P.tok){P.unlocked=true;load(P.i+1)}},1100)
}
function next(auto=false){
 if(!P.q.length)return;if(!auto)unlock()
 if(P.i+1<P.q.length)return load(P.i+1)
 if(P.ctx?.type==='station'){P.q.push(gk(P.ctx.id,newSeed()));return load(P.i+1)}
 if(S.repeat==='all'||!auto)return load(0)
 P.state='paused';try{A.currentTime=0}catch{};emit();emitTime();save();mediaUpdate(true)
}
function prev(){if(!P.q.length)return;if(P.loaded&&A.currentTime>3){A.currentTime=0;emitTime();return}unlock();if(P.i>0)return load(P.i-1);if(P.loaded){A.currentTime=0;emitTime()}else load(P.i)}
function toggle(){
 if(!P.cur||P.state==='loading')return
 if(!P.loaded){unlock();load(P.i,{seek:P.resumeAt});return}
 if(A.paused){P.unlocked=true;doPlay()}else A.pause()
}
function pause(){if(P.loaded&&!A.paused)A.pause()}
function onEnded(){
 if(sleep.track){setSleep(0);P.state='paused';emit();mediaUpdate(true);toast(t('Sleep timer: the music is paused.'));return}
 if(S.repeat==='one'){try{A.currentTime=0}catch{};doPlay();return}
 next(true)
}
function stopAll(){P.tok++;try{A.pause();A.removeAttribute('src');A.load()}catch{};if(P.objUrl){URL.revokeObjectURL(P.objUrl);P.objUrl=null}Object.assign(P,{q:[],base:[],i:-1,cur:null,ctx:null,loaded:false,state:'idle',unlocked:false});ui.np=false;releaseMedia();save();emit()}
function dropFromQueue(k:string){
 if(P.cur?.k===k){const rest=P.q.filter(x=>x!==k);if(!rest.length)return stopAll();const at=Math.min(P.i,rest.length-1),was=P.state==='playing';P.q=rest;P.base=P.base.filter(x=>x!==k);P.unlocked=P.unlocked||was;load(at,{auto:was});return}
 const cur=P.cur?.k;P.q=P.q.filter(x=>x!==k);P.base=P.base.filter(x=>x!==k);if(cur)P.i=Math.max(0,P.q.indexOf(cur));save();emit()
}
function playNext(k:string){if(!P.cur)return playKeys([k],0,{type:'queue'});P.q.splice(P.i+1,0,k);P.base.push(k);save();emit();toast(t('Plays right after this piece.'));prerenderNext()}
function enqueue(k:string){if(!P.cur)return playKeys([k],0,{type:'queue'});if(P.ctx?.type==='station')P.q.splice(P.q.length-1,0,k);else P.q.push(k);P.base.push(k);save();emit();toast(t('Added to the queue.'))}
function setShuffle(on:boolean){
 S.shuffle=on;const cur=P.cur?.k
 if(cur&&P.ctx?.type!=='station'){
  if(on){const rest=P.q.filter((_,j)=>j!==P.i);P.q=[cur].concat(shuffleArr(rest));P.i=0}
  else if(P.base.length){const b=P.base.filter(k=>P.q.includes(k));if(b.includes(cur)){P.q=b;P.i=b.indexOf(cur)}}
 }
 save();emit();toast(on?t('Shuffle on.'):t('Shuffle off.'))
}
function cycleRepeat(){S.repeat=S.repeat==='off'?'all':S.repeat==='all'?'one':'off';save();emit();toast(S.repeat==='all'?t('Repeat: the whole queue.'):S.repeat==='one'?t('Repeat: this piece.'):t('Repeat off.'))}
let preT:any=0
function prerenderNext(){const k=P.q[P.i+1],tok=P.tok;clearTimeout(preT);if(k&&k[0]==='g')preT=setTimeout(()=>{if(tok===P.tok)Pieces.get(k).catch(()=>{})},1600)}
function setSleep(min:number,track=false){sleep.at=min?Date.now()+min*60000:0;sleep.track=track;emit()}
function fadeOutPause(){
 if(A.paused)return;const v0=A.volume;let n=0
 const iv=setInterval(()=>{n++;try{A.volume=Math.max(0,v0*(1-n/24))}catch{};if(n>=24){clearInterval(iv);A.pause();try{A.volume=v0}catch{};toast(t('Sleep timer: the music is paused.'))}},250)
}
function snapshotLast(){if(!P.cur||!P.q.length){S.last=null;return}S.last={q:P.q.slice(0,3000),base:P.base.slice(0,3000),i:P.i,ctx:P.ctx,pos:P.loaded?A.currentTime||0:P.resumeAt||0}}
function restore(){
 const l=S.last;if(!l||!Array.isArray(l.q)||!l.q.length)return
 const ok=(k:any)=>typeof k==='string'&&(k[0]==='g'?validGen(k):isOnlineKey(k)?!!onlineOf(k):k[0]==='t'&&L.tracks.has(k.slice(2)))
 const want=l.q[l.i],q=l.q.filter(ok);if(!q.length||!ok(want))return
 P.q=q;P.base=Array.isArray(l.base)?l.base.filter(ok):q.slice();P.i=Math.max(0,q.indexOf(want))
 const c=l.ctx;P.ctx=c&&typeof c==='object'&&typeof c.type==='string'&&(c.type!=='station'||STATION_IDS.includes(c.id))?c:{type:'queue'}
 P.cur={k:want,peaks:null,...desc(want)};if(P.cur.track?.peaks)P.cur.peaks=P.cur.track.peaks
 P.state='paused';P.loaded=false;P.resumeAt=Math.max(0,Number(l.pos)||0)
}
// The record's grooves for a file: its loudness, measured once after it starts (common sizes only).
let peakBusy=false
async function computePeaks(x:Track){
 if(peakBusy||x.peaks||x.np||x.size>9e6||!x.dur||x.dur>420||document.hidden)return
 const OAC=(window as any).OfflineAudioContext||(window as any).webkitOfflineAudioContext;if(!OAC)return
 peakBusy=true
 try{
  const blob=await DB.getBlob(x.id);if(!blob)throw 0
  const buf=await blob.arrayBuffer();let ctx:any=null
  for(const sr of[8000,22050,44100]){try{ctx=new OAC(1,1,sr);break}catch{}}
  if(!ctx)throw 0
  const au:any=await new Promise((ok,no)=>{const p=ctx.decodeAudioData(buf,ok,no);p?.then?.(ok,no)})
  const n=240,pk=new Float32Array(n),len=au.length,ch=au.getChannelData(0),per=len/n;let mx=0
  for(let i=0;i<n;i++){let s=0;const a=Math.floor(i*per),b=Math.min(len,Math.floor((i+1)*per));for(let j=a;j<b;j+=2)s+=ch[j]*ch[j];pk[i]=Math.sqrt(s/Math.max(1,(b-a)/2));if(pk[i]>mx)mx=pk[i]}
  x.peaks=Uint8Array.from(pk,v=>Math.round(255*v/(mx||1)))
  DB.putTrack(x).catch(()=>{})
  if(P.cur?.track===x){P.cur.peaks=x.peaks;emit()}
 }catch{x.np=1}
 peakBusy=false
}

// ---- The system's media controls (PC media keys and overlay; the phone's notification) ------
const native=()=>(window as any).Capacitor?.Plugins?.Media
// The controls are the music's while it is what started last (src/lib/media-owner.ts).
const mine=()=>mediaOwner()==='music'
let nativeSub:any=null,lastPush=0
// The cover for the phone's notification and lock screen, as a picture in a data: address: made
// once per piece, and sent once per piece (MediaPlugin keeps it).
let artOf:{k:string,p:Promise<string>}|null=null,artSent=''
export function artistOf(d:Desc){return d.track?d.track.artist||t('Unknown artist'):d.online?d.online.artist:d.gen?stationName(d.gen.st):''}
function notifArt(k:string){
 // (An online picture goes as its address: the phone downloads it itself.)
 if(artOf?.k!==k)artOf={k,p:coverOf(k,true).then(u=>!u?'':u.startsWith('data:')||/^https?:/.test(u)?u:fetch(u).then(r=>r.blob()).then(b=>new Promise<string>(ok=>{const f=new FileReader();f.onload=()=>ok(typeof f.result==='string'?f.result:'');f.onerror=()=>ok('');f.readAsDataURL(b)}))).catch(()=>'')}
 return artOf.p
}
// background: the phone keeps the music going with the screen off (MediaPlugin.PlaybackService).
function mediaUpdate(force=false){
 const c=P.cur;if(!c||!mine())return
 const ms:any=(navigator as any).mediaSession
 if(ms)try{ms.playbackState=P.state==='playing'?'playing':'paused'}catch{}
 const plugin=native(),now=Date.now();if(!plugin?.update||(!force&&now-lastPush<5000))return;lastPush=now
 notifArt(c.k).then(art=>{if(P.cur!==c||!mine())return
  const o:any={title:c.title,artist:artistOf(c),playing:P.state==='playing',position:P.loaded&&!c.online?.live?A.currentTime||0:0,duration:c.online?.live?0:isFinite(A.duration)?A.duration:c.dur||0,hasNext:true,hasPrev:true,background:true}
  if(artSent!==c.k){o.art=art;artSent=c.k}
  plugin.update(o)?.catch?.(()=>{})})
}
function takeMedia(){
 const c=P.cur;if(!c)return;claimMedia('music')
 const ms:any=(navigator as any).mediaSession
 if(ms){
  const set=(n:string,f:any)=>{try{ms.setActionHandler(n,f)}catch{}}
  set('play',()=>{if(P.state!=='playing')toggle()});set('pause',()=>pause());set('nexttrack',()=>next());set('previoustrack',()=>prev())
  set('seekto',(d:any)=>{if(canSeek()&&typeof d?.seekTime==='number'){A.currentTime=d.seekTime;emitTime()}})
  set('seekbackward',()=>{if(canSeek())A.currentTime=Math.max(0,A.currentTime-10)});set('seekforward',()=>{if(canSeek())A.currentTime=Math.min(A.duration||0,A.currentTime+10)})
  const M=(window as any).MediaMetadata
  if(M){const put=(art:string|null)=>{if(P.cur!==c)return;try{ms.metadata=new M({title:c.title,artist:artistOf(c),album:c.track?c.track.album||'':c.online?.src==='ia'?c.online.sub:'NovelReader',artwork:art?[/^data:/.test(art)?{src:art,sizes:'480x480',type:/^data:image\/png/.test(art)?'image/png':'image/jpeg'}:{src:art}]:[]})}catch{}};put(null);coverOf(c.k,true).then(put)
   // A radio is live: the panel shows no length (nor the last piece's).
   if(c.online?.live)try{ms.setPositionState?.()}catch{}}
 }
 const plugin=native()
 // Play and Pause say what they want (headphones taken off also send Pause; calls and other apps: the
 // WebView pauses what it plays by itself).
 if(plugin?.addListener&&!nativeSub){const r=plugin.addListener('action',(e:any)=>{if(!mine())return;const a=String(e?.action||'')
  if(a==='play'){if(P.state!=='playing')toggle()}else if(a==='pause')pause();else if(a==='next')next();else if(a==='prev')prev()
  else if(a==='forward'||a==='backward'){if(P.loaded)A.currentTime=Math.max(0,Math.min(A.duration||0,A.currentTime+(a==='forward'?10:-10)))}
  else if(a==='seek'&&typeof e?.position==='number'&&canSeek()){A.currentTime=e.position;emitTime()}});nativeSub=Promise.resolve(r)}
 artSent='';mediaUpdate(true)
}
function releaseMedia(){
 if(!mine())return;leaveMedia('music')
 const ms:any=(navigator as any).mediaSession
 if(ms){for(const n of['play','pause','nexttrack','previoustrack','seekto','seekbackward','seekforward'])try{ms.setActionHandler(n,null)}catch{};try{ms.metadata=null;ms.playbackState='none'}catch{}}
 nativeSub?.then?.((h:any)=>h?.remove?.());nativeSub=null;native()?.clear?.()?.catch?.(()=>{})
}
// Station names for the system's player (the screens translate them the same way).
const STATION_NAMES:Record<string,()=>string>={lofi:()=>t('Lo-fi'),piano:()=>t('Piano'),guitar:()=>t('Guitar'),ambient:()=>t('Ambient'),synth:()=>t('Synthwave'),house:()=>t('House'),rain:()=>t('Rain'),ocean:()=>t('Ocean')}
export const stationName=(st:string)=>(STATION_NAMES[st]||(()=>st))()

let lastSave=0,lastPos=0
if(typeof window!=='undefined'&&A.addEventListener){
 A.addEventListener('playing',()=>{if(silent())return;P.state='playing';P.fails=0;emit();prerenderNext();takeMedia();const x=P.cur?.track;if(x&&!x.peaks)setTimeout(()=>{if(P.cur?.track===x&&P.state==='playing')computePeaks(x)},2500)})
 A.addEventListener('pause',()=>{if(silent()||P.state==='loading'||A.ended)return;P.state='paused';emit();mediaUpdate(true);saveNow()})
 A.addEventListener('ended',()=>{if(silent())return;onEnded()})
 A.addEventListener('timeupdate',()=>{if(silent())return;emitTime();const now=Date.now(),ms:any=(navigator as any).mediaSession;if(mine()&&ms?.setPositionState&&canSeek()&&isFinite(A.duration)&&now-lastPos>2000){lastPos=now;try{ms.setPositionState({duration:A.duration,position:Math.min(A.currentTime,A.duration),playbackRate:1})}catch{}}mediaUpdate()})
 A.addEventListener('loadedmetadata',()=>{if(silent())return;if(P.seekTo>0&&isFinite(A.duration))try{A.currentTime=Math.min(P.seekTo,Math.max(0,A.duration-2))}catch{};P.seekTo=0})
 A.addEventListener('durationchange',()=>{if(silent()||!P.cur)return;const d=A.duration;if(!isFinite(d)||d<=0)return;P.cur.dur=d;const x=P.cur.track;if(x&&Math.abs((x.dur||0)-d)>1){x.dur=d;DB.putTrack(x).catch(()=>{})}emitTime()})
 A.addEventListener('error',()=>{if(silent()||!P.loaded||!A.getAttribute('src'))return;fail(A.error,P.tok)})
 // A video that starts (an episode, a film, a watch party) pauses the music.
 document.addEventListener('play',e=>{const v=e.target as any;if(v instanceof HTMLVideoElement&&!v.muted&&P.loaded&&!A.paused){A.pause();releaseMedia();toast(t('Music paused: a video started.'))}},true)
}

// ---- Screens' state: the "now playing" window and the short messages ---------------------
const ui={np:false,toast:null as null|{text:string,id:number}}
let toastT:any=0,toastN=0
function toast(text:string,ms=3200){ui.toast={text,id:++toastN};emit();clearTimeout(toastT);toastT=setTimeout(()=>{ui.toast=null;emit()},ms)}

// ---- Starting (once, the first time the section or the player is needed) -------------------
let started:Promise<void>|null=null
function start(){
 if(started)return started
 engine().catch(()=>{})
 loadState();try{A.volume=S.vol}catch{}
 // Each second: the sleep timer, and what plays is saved every 5 s (to resume after a restart).
 setInterval(()=>{const now=Date.now();if(sleep.at&&now>=sleep.at){setSleep(0);fadeOutPause()}if(sleep.at)emit();if(P.state==='playing'&&now-lastSave>5000){lastSave=now;saveNow()}},1000)
 window.addEventListener('pagehide',saveNow)
 document.addEventListener('visibilitychange',()=>{if(document.hidden)saveNow()})
 started=(async()=>{await DB.open();let all:Track[]=[];try{all=await DB.all()}catch{}for(const x of all||[])if(x?.id){L.tracks.set(x.id,x);if(x.art)L.arts.add(x.art)}libReady=true;sortLib();restore();emit()})()
 return started
}

// ---- What the screens use ------------------------------------------------------------------
export const music={
 start,subscribe:(f:()=>void)=>{subs.add(f);return()=>{subs.delete(f)}},snapshot:()=>version,
 subscribeTime:(f:()=>void)=>{timeSubs.add(f);return()=>{timeSubs.delete(f)}},timeSnapshot:()=>timeVersion,
 // library
 ready:()=>libReady,tracks:()=>L.list,track:(id:string)=>L.tracks.get(id),storageOk:()=>DB.isOk(),
 importFiles:(fs:File[])=>{start().then(()=>importFiles(fs))},importing:():ImportState|null=>imp?{done:imp.done,total:imp.queue.length,name:imp.queue[Math.min(imp.done,imp.queue.length-1)]?.name||''}:null,cancelImport:()=>{if(imp){imp.cancel=true;emit()}},
 removeTrack,clearLibrary,
 // lists
 liked:()=>S.liked,isLiked:(k:string)=>S.liked.includes(k),
 toggleLike(k:string){const i=S.liked.indexOf(k);if(i>=0)S.liked.splice(i,1);else S.liked.unshift(k);save();emit();toast(i<0?t('Added to Liked.'):t('Removed from Liked.'))},
 lists:()=>S.lists,list:(id:string)=>S.lists.find(x=>x.id===id),
 newList(name:string){const l={id:'p'+Date.now().toString(36)+Math.floor(Math.random()*1296).toString(36),name,items:[] as string[]};S.lists.push(l);save();emit();return l},
 renameList(id:string,name:string){const l=S.lists.find(x=>x.id===id);if(l){l.name=name;save();emit()}},
 deleteList(id:string){S.lists=S.lists.filter(x=>x.id!==id);save();emit();toast(t('Playlist deleted.'))},
 addToList(id:string,k:string){const l=S.lists.find(x=>x.id===id);if(!l)return;if(l.items.includes(k)){toast(t('Already in “{name}”.',{name:l.name}));return}l.items.push(k);save();emit();toast(t('Added to “{name}”.',{name:l.name}))},
 removeFromList(id:string,i:number){const l=S.lists.find(x=>x.id===id);if(!l)return;l.items.splice(i,1);save();emit();toast(t('Removed from “{name}”.',{name:l.name}))},
 moveInList(id:string,i:number,d:number){const l=S.lists.find(x=>x.id===id);if(!l)return;const j=i+d;if(j<0||j>=l.items.length)return;[l.items[i],l.items[j]]=[l.items[j],l.items[i]];save();emit()},
 // player
 cur:()=>P.cur,state:()=>P.state,ctx:()=>P.ctx,progress:()=>P.prog,queue:()=>({items:P.q,at:P.i}),
 time:()=>P.loaded?A.currentTime||0:P.resumeAt||0,
 duration:()=>P.cur?.online?.live?0:(P.loaded&&isFinite(A.duration)&&A.duration>0?A.duration:P.cur?.dur)||0,
 // A radio plays live: no length, no place to go to.
 live:()=>!!P.cur?.online?.live,
 seek(sec:number){if(!P.cur||P.cur.online?.live)return;const d=music.duration();if(P.loaded)try{A.currentTime=clamp(sec,0,Math.max(0,d-0.25))}catch{}else P.resumeAt=clamp(sec,0,d);emitTime();save()},
 volume:()=>S.vol,setVolume(v:number){S.vol=clamp(v,0,1);try{A.volume=S.vol}catch{};save();emit()},
 shuffle:()=>S.shuffle,setShuffle,repeat:()=>S.repeat,cycleRepeat,
 playStation:(id:string)=>{start();playStation(id)},playKeys:(keys:string[],start0:number,ctx:Ctx)=>{start();playKeys(keys,start0,ctx)},
 toggle,next:()=>next(),prev,pause,stop:stopAll,playNext,enqueue,dropFromQueue,
 jump(i:number){if(i>=0&&i<P.q.length){unlock();load(i)}},
 removeFromQueue(i:number){if(i>P.i&&i<P.q.length){P.q.splice(i,1);save();emit()}},
 clearUpcoming(){P.q.length=P.i+1;save();emit()},
 sleep:()=>({at:sleep.at,track:sleep.track}),setSleep,
 prewarm,
 // screens
 npOpen:()=>ui.np,setNp(v:boolean){ui.np=v&&!!P.cur;emit()},
 toast:()=>ui.toast,say:toast
}
