// What a stream says of its audio, read before it plays: a few small requests through the engine
// (like warmStream, features/media-player.tsx), never the video itself.
//  - HLS: the audio renditions of a master playlist (LANGUAGE, NAME; also the ones without URI,
//    whose audio is inside the video); else the first segment: in MPEG-TS, the ISO 639 language
//    descriptor of each audio stream (PMT), decrypted first when the playlist says AES-128; in
//    fMP4, the init segment's language (mdhd, elng).
//  - A file: the start of an MP4 (moov; the end too when moov is there) or of a Matroska/WebM file
//    (Tracks: Language, LanguageBCP47, Name).
//  - DASH: the lang of the audio adaptation sets.
// The tags are returned as written ("hin", "Hindi", "en-US"); lib/audio-lang.ts reads them.
export type Probe={tags:string[],first?:string,from:'playlist'|'stream'|'file'|'dash'}

// ---- HLS -----------------------------------------------------------------------------------------
export const attrs=(line:string)=>{const out:Record<string,string>={};for(const m of line.matchAll(/([A-Z0-9-]+)=(?:"([^"]*)"|([^,\r\n]*))/g))out[m[1]]=m[2]??m[3]??'';return out}
/** The audio renditions of a master playlist: their tags, the DEFAULT one first. */
export function hlsAudio(text:string):{tags:string[],first?:string}|null{
 const list=String(text||'').split(/\r?\n/).filter(l=>l.startsWith('#EXT-X-MEDIA:')).map(l=>attrs(l.slice(13))).filter(a=>String(a.TYPE).toUpperCase()==='AUDIO')
 const tags:string[]=[];let first=''
 for(const a of list){const tag=a.LANGUAGE||a.NAME||'';if(!tag)continue;if(!tags.includes(tag))tags.push(tag);if(!first&&a.DEFAULT==='YES')first=tag}
 return tags.length?{tags,first:first||tags[0]}:null}
const firstUri=(text:string)=>String(text||'').split(/\r?\n/).map(l=>l.trim()).find(l=>l&&!l.startsWith('#'))||''

// ---- MPEG-TS: the PMT's ISO 639 language descriptors of the audio streams -----------------------------
const TS_AUDIO=new Set([0x03,0x04,0x0f,0x11,0x81,0x82,0x83,0x84,0x85,0x86,0x87,0x8a])
export function tsAudioLangs(b:Uint8Array):string[]{
 const out:string[]=[];let pmt=-1
 let i=b.indexOf(0x47);if(i<0)return out
 for(;i+188<=b.length;i+=188){
  if(b[i]!==0x47){const j=b.indexOf(0x47,i+1);if(j<0)break;i=j-188;continue}
  const pusi=(b[i+1]&0x40)!==0,pid=((b[i+1]&0x1f)<<8)|b[i+2],afc=(b[i+3]>>4)&3
  if(!pusi||afc===0||afc===2)continue
  let p=i+4;if(afc===3)p+=1+b[p]
  p+=1+b[p] // pointer field
  if(p+12>i+188)continue
  const table=b[p],len=((b[p+1]&0x0f)<<8)|b[p+2],end=Math.min(i+188,p+3+len-4)
  if(pid===0&&table===0x00){for(let q=p+8;q+4<=end;q+=4){const prog=(b[q]<<8)|b[q+1];if(prog){pmt=((b[q+2]&0x1f)<<8)|b[q+3];break}};continue}
  if(pid!==pmt||table!==0x02)continue
  let q=p+12+(((b[p+10]&0x0f)<<8)|b[p+11])
  while(q+5<=end){
   const type=b[q],esLen=((b[q+3]&0x0f)<<8)|b[q+4],dEnd=Math.min(end,q+5+esLen)
   let lang='',audio=TS_AUDIO.has(type)
   for(let d=q+5;d+2<=dEnd;d+=2+b[d+1]){
    const tag=b[d],l=b[d+1]
    if(tag===0x0a&&l>=3)lang=String.fromCharCode(b[d+2],b[d+3],b[d+4])
    // Private data (stream type 6) is audio when it says AC-3, E-AC-3, DTS or AAC.
    if(type===0x06&&(tag===0x6a||tag===0x7a||tag===0x7b||tag===0x7c))audio=true}
   lang=lang.toLowerCase()
   if(audio&&/^[a-z]{3}$/.test(lang)&&lang!=='und'&&!out.includes(lang))out.push(lang)
   q=q+5+esLen}
  return out}
 return out}

// ---- MP4 (init segment, or the start of a file): each sound track's language ---------------------------
export const u32=(b:Uint8Array,i:number)=>((b[i]<<24)>>>0)+(b[i+1]<<16)+(b[i+2]<<8)+b[i+3]
export const fourcc=(b:Uint8Array,i:number)=>String.fromCharCode(b[i],b[i+1],b[i+2],b[i+3])
const CONTAINERS=new Set(['moov','trak','mdia','minf','stbl','udta','edts'])
export type Box={type:string,start:number,end:number}
export function boxes(b:Uint8Array,start:number,end:number):Box[]{
 const out:Box[]=[]
 for(let i=start;i+8<=end;){let size=u32(b,i);const type=fourcc(b,i+4);let head=8
  if(size===1){if(i+16>end)break;size=u32(b,i+8)*2**32+u32(b,i+12);head=16}else if(size===0)size=end-i
  if(size<head)break
  out.push({type,start:i+head,end:Math.min(end,i+size)});i+=size}
 return out}
/** The languages of the sound tracks of the moov box found in [b] (null: no moov there). */
export function mp4AudioLangs(b:Uint8Array):string[]|null{
 const moov=boxes(b,0,b.length).find(x=>x.type==='moov')
 if(!moov)return null
 const out:string[]=[]
 for(const trak of boxes(b,moov.start,moov.end).filter(x=>x.type==='trak')){
  const mdia=boxes(b,trak.start,trak.end).find(x=>x.type==='mdia');if(!mdia)continue
  const inner=boxes(b,mdia.start,mdia.end)
  const hdlr=inner.find(x=>x.type==='hdlr');if(!hdlr||fourcc(b,hdlr.start+8)!=='soun')continue
  const elng=inner.find(x=>x.type==='elng'),mdhd=inner.find(x=>x.type==='mdhd')
  let lang=''
  if(elng){const s=b.subarray(elng.start+4,elng.end);const z=s.indexOf(0);lang=new TextDecoder().decode(z>=0?s.subarray(0,z):s).trim()}
  if(!lang&&mdhd){const at=mdhd.start+(b[mdhd.start]===1?32:20),v=(b[at]<<8)|b[at+1]
   if(v&&v!==0x7fff){lang=String.fromCharCode(((v>>10)&31)+0x60,((v>>5)&31)+0x60,(v&31)+0x60);if(!/^[a-z]{3}$/.test(lang)||lang==='und')lang=''}}
  if(lang&&!out.includes(lang))out.push(lang)}
 return out}

// ---- Matroska / WebM: Tracks › TrackEntry (type 2: audio) › Language, LanguageBCP47, Name -------------------
function vint(b:Uint8Array,i:number,keepMarker:boolean):{v:number,n:number}|null{
 const first=b[i];if(first===undefined)return null
 let n=1,mask=0x80;while(n<=8&&!(first&mask)){mask>>=1;n++}
 if(n>8||i+n>b.length)return null
 let v=keepMarker?first:first&(mask-1)
 for(let k=1;k<n;k++)v=v*256+b[i+k]
 if(!keepMarker&&v===2**(7*n)-1)v=-1 // unknown size
 return{v,n}}
export function mkvAudioLangs(b:Uint8Array):string[]{
 const out:string[]=[]
 if(u32(b,0)!==0x1a45dfa3)return out
 const walk=(start:number,end:number,fn:(id:number,s:number,e:number)=>boolean|void)=>{
  for(let i=start;i<end;){const id=vint(b,i,true);if(!id)return;const size=vint(b,i+id.n,false);if(!size)return
   const s=i+id.n+size.n,e=size.v<0?end:Math.min(end,s+size.v)
   if(fn(id.v,s,e)===false)return
   i=e}}
 const text=(s:number,e:number)=>new TextDecoder().decode(b.subarray(s,e)).replace(/\0+$/,'').trim()
 walk(0,b.length,(id,s,e)=>{
  if(id!==0x18538067)return // Segment
  walk(s,e,(id2,s2,e2)=>{
   if(id2===0x1f43b675)return false // Cluster: the tracks come before
   if(id2!==0x1654ae6b)return // Tracks
   walk(s2,e2,(id3,s3,e3)=>{
    if(id3!==0xae)return // TrackEntry
    let type=0,lang='',bcp='',name=''
    walk(s3,e3,(id4,s4,e4)=>{if(id4===0x83)type=b[s4];else if(id4===0x22b59c)lang=text(s4,e4);else if(id4===0x22b59d)bcp=text(s4,e4);else if(id4===0x536e)name=text(s4,e4)})
    const tag=bcp||(lang&&lang!=='und'?lang:'')||name
    if(type===2&&tag&&!out.includes(tag))out.push(tag)})
   return false})
  return false})
 return out}

// ---- DASH --------------------------------------------------------------------------------------------------
export function dashAudioLangs(xml:string):string[]{
 const out:string[]=[]
 for(const m of String(xml||'').matchAll(/<AdaptationSet\b([^>]*)>/g)){const a=m[1]
  if(!/contentType="audio"|mimeType="audio\//.test(a))continue
  const lang=/\blang="([^"]+)"/.exec(a)?.[1];if(lang&&!out.includes(lang))out.push(lang)}
 return out}

// ---- Reading the streams ---------------------------------------------------------------------------------
async function readStart(url:string,bytes:number,signal:AbortSignal,suffix=false):Promise<Uint8Array>{
 const r=await fetch(url,{headers:{Range:suffix?'bytes=-'+bytes:'bytes=0-'+(bytes-1)},signal})
 if(!r.ok)throw Error('HTTP '+r.status)
 const reader=r.body?.getReader?.()
 if(!reader)return new Uint8Array(await r.arrayBuffer()).slice(0,bytes)
 const parts:Uint8Array[]=[];let n=0
 while(n<bytes){const{done,value}=await reader.read();if(done)break;parts.push(value);n+=value.length}
 reader.cancel().catch(()=>{})
 const out=new Uint8Array(Math.min(n,bytes));let at=0
 for(const p of parts){if(at>=out.length)break;out.set(p.subarray(0,out.length-at),at);at+=p.length}
 return out}
const text=async(url:string,signal:AbortSignal)=>{const r=await fetch(url,{signal});if(!r.ok)throw Error('HTTP '+r.status);return r.text()}
/** The first [data.length & ~15] bytes of an AES-128-CBC encrypted segment, decrypted: a last block that
 *  decrypts to a full padding block is added, so that the start decrypts on its own. */
export async function decryptStart(data:Uint8Array,keyBytes:Uint8Array,iv:Uint8Array):Promise<Uint8Array>{
 const n=data.length-data.length%16;if(n<16)return new Uint8Array(0)
 const own=(x:Uint8Array)=>new Uint8Array(x) // (a copy on its own ArrayBuffer, as WebCrypto wants)
 const key=await crypto.subtle.importKey('raw',own(keyBytes),{name:'AES-CBC'},false,['encrypt','decrypt'])
 const pad=new Uint8Array(16).fill(16)
 const extra=new Uint8Array(await crypto.subtle.encrypt({name:'AES-CBC',iv:own(data.subarray(n-16,n))},key,pad)).slice(0,16)
 const all=new Uint8Array(n+16);all.set(data.subarray(0,n));all.set(extra,n)
 return new Uint8Array(await crypto.subtle.decrypt({name:'AES-CBC',iv:own(iv)},key,all))}
const SEGMENT_BYTES=65536,FILE_BYTES=131072
async function probeHls(url:string,signal:AbortSignal):Promise<Probe|null>{
 const master=await text(url,signal)
 const named=hlsAudio(master);if(named)return{...named,from:'playlist'}
 let media=master,mediaUrl=url
 if(/#EXT-X-STREAM-INF/.test(master)){const v=firstUri(master);if(!v)return null;mediaUrl=new URL(v,url).href;media=await text(mediaUrl,signal)}
 const map=/#EXT-X-MAP:([^\r\n]*)/.exec(media)
 if(map){const uri=attrs(map[1]).URI;if(!uri)return null;const tags=mp4AudioLangs(await readStart(new URL(uri,mediaUrl).href,SEGMENT_BYTES,signal))||[];return tags.length?{tags,first:tags[0],from:'stream'}:null}
 const seg=firstUri(media);if(!seg)return null
 let bytes=await readStart(new URL(seg,mediaUrl).href,SEGMENT_BYTES,signal)
 const key=/#EXT-X-KEY:([^\r\n]*)/.exec(media),k=key?attrs(key[1]):null
 if(k&&k.METHOD&&k.METHOD!=='NONE'){
  if(k.METHOD!=='AES-128'||!k.URI)return null
  const keyBytes=new Uint8Array(await (await fetch(new URL(k.URI,mediaUrl).href,{signal})).arrayBuffer());if(keyBytes.length!==16)return null
  let iv=new Uint8Array(16)
  if(k.IV)iv=Uint8Array.from((k.IV.replace(/^0x/i,'').padStart(32,'0').match(/../g)||[]).map(h=>parseInt(h,16)))
  else{let seq=Number(/#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(media)?.[1]||0);for(let i=15;i>=12&&seq>0;i--){iv[i]=seq&255;seq=Math.floor(seq/256)}}
  bytes=await decryptStart(bytes,keyBytes,iv)}
 const sync=bytes.indexOf(0x47),ts=sync>=0&&sync<188&&bytes[sync+188]===0x47
 const tags=ts?tsAudioLangs(bytes):(mp4AudioLangs(bytes)||[])
 return tags.length?{tags,first:tags[0],from:'stream'}:null}
async function probeFile(url:string,signal:AbortSignal):Promise<Probe|null>{
 const head=await readStart(url,FILE_BYTES,signal)
 if(u32(head,0)===0x1a45dfa3){const tags=mkvAudioLangs(head);return tags.length?{tags,first:tags[0],from:'file'}:null}
 if(fourcc(head,4)==='ftyp'){
  let tags=mp4AudioLangs(head)
  // The moov box at the end of the file (not prepared for streaming): its last bytes.
  if(tags===null)tags=mp4AudioLangs(await readStart(url,1048576,signal,true).then(tail=>{const i=findBox(tail,'moov');return i>=0?tail.subarray(i):new Uint8Array(0)}))
  return tags?.length?{tags,first:tags[0],from:'file'}:null}
 return null}
async function probeDash(url:string,signal:AbortSignal):Promise<Probe|null>{const tags=dashAudioLangs(await text(url,signal));return tags.length?{tags,first:tags[0],from:'dash'}:null}
const findBox=(b:Uint8Array,type:string)=>{for(let i=4;i+4<=b.length;i++)if(fourcc(b,i)===type&&u32(b,i-4)>=8)return i-4;return-1}

// ---- Asked once per stream, three at a time ----------------------------------------------------------------
export const isPlaylist=(url:string)=>/\/api\/v1\/(hls|dash)\?|\.(m3u8|mpd)(\?|$)/i.test(url)
const done=new Map<string,Probe|null>(),running=new Map<string,Promise<Probe|null>>(),queue:(()=>void)[]=[]
let active=0
const slot=()=>new Promise<void>(res=>{if(active<3){active++;res()}else queue.push(()=>{active++;res()})})
const free=()=>{active--;queue.shift()?.()}
/** What is known of [streamUrl]'s audio (undefined: not read yet). */
export const probedAudio=(streamUrl:string)=>done.get(String(streamUrl||''))
export function probeAudio(streamUrl:string,timeout=8000):Promise<Probe|null>{
 const url=String(streamUrl||'')
 if(done.has(url))return Promise.resolve(done.get(url)!)
 if(!/^https?:\/\//.test(url))return Promise.resolve(null)
 const run=running.get(url);if(run)return run
 const p=(async()=>{
  await slot()
  const ctl=new AbortController(),stop=setTimeout(()=>ctl.abort(),timeout)
  try{
   const hls=url.includes('/api/v1/hls?')||/\.m3u8(\?|$)/i.test(url),dash=url.includes('/api/v1/dash?')||/\.mpd(\?|$)/i.test(url)
   const out=hls?await probeHls(url,ctl.signal):dash?await probeDash(url,ctl.signal):await probeFile(url,ctl.signal)
   done.set(url,out);if(done.size>400)done.delete(done.keys().next().value!)
   return out
  }catch(e:any){console.warn('[novelreader] audio probe',String(e?.message||e).slice(0,120));done.set(url,null);return null}
  finally{clearTimeout(stop);free();running.delete(url);if(typeof window!=='undefined')window.dispatchEvent(new Event('nr-audio-lang'))}})()
 running.set(url,p)
 return p}
