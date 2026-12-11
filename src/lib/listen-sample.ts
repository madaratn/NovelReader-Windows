// The sound to listen to (lib/listen.ts): about 25 s of a stream, from two places past the opening
// song (30 % and 60 % of its length), decoded by the page (decodeAudioData) to 16 kHz mono.
//  - HLS: the audio rendition when there is one (audio only: small), else the lightest variant.
//    MPEG-TS segments give their audio stream's frames (AAC in ADTS, MP3); fMP4 segments are
//    decoded with their init segment; AES-128 segments are decrypted first.
//  - An MP4 file: its sound track's frames at those two places (AAC, given ADTS headers; MP3).
//  - Anything else (Matroska, DASH, AC-3…): null, the language stays unknown.
import{attrs,boxes,fourcc,u32}from'./audio-probe'

export const RATE=16000
const WINDOW=12.5,MAX_SEGMENTS=4,MAX_SPAN=8<<20

// ---- HLS ---------------------------------------------------------------------------------------
export type Seg={uri:string,dur:number,seq:number,key?:{method:string,uri:string,iv?:string},map?:{uri:string,range?:[number,number]},range?:[number,number]}
const lines=(t:string)=>String(t||'').split(/\r?\n/).map(l=>l.trim())
const range=(v:string,next:number):[number,number]=>{const[n,o]=v.split('@');const len=Number(n),at=o!==undefined?Number(o):next;return[at,at+len-1]}
/** The media playlist to read: the DEFAULT audio rendition (or the first one with a URI), else the
 *  variant with the least bandwidth; [text] itself when it is already a media playlist. */
export function hlsMediaUrl(text:string,base:string):string{
 const l=lines(text)
 if(!l.some(x=>x.startsWith('#EXT-X-STREAM-INF')))return base
 const audio=l.filter(x=>x.startsWith('#EXT-X-MEDIA:')).map(x=>attrs(x.slice(13))).filter(a=>String(a.TYPE).toUpperCase()==='AUDIO'&&a.URI)
 const a=audio.find(x=>x.DEFAULT==='YES')||audio[0]
 if(a)return new URL(a.URI,base).href
 let best='',bw=Infinity
 l.forEach((x,i)=>{if(!x.startsWith('#EXT-X-STREAM-INF:'))return;const b=Number(attrs(x.slice(18)).BANDWIDTH)||Infinity-1;const u=l.slice(i+1).find(y=>y&&!y.startsWith('#'));if(u&&b<bw){bw=b;best=u}})
 return best?new URL(best,base).href:base}
export function hlsSegments(text:string,base:string):Seg[]{
 const out:Seg[]=[];let dur=0,seq=Number(/#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(text)?.[1]||0),key:Seg['key'],map:Seg['map'],br:[number,number]|undefined,next=0
 for(const x of lines(text)){
  if(x.startsWith('#EXTINF:'))dur=parseFloat(x.slice(8))||0
  else if(x.startsWith('#EXT-X-KEY:')){const a=attrs(x.slice(11));key=a.METHOD&&a.METHOD!=='NONE'?{method:a.METHOD,uri:a.URI?new URL(a.URI,base).href:'',iv:a.IV}:undefined}
  else if(x.startsWith('#EXT-X-MAP:')){const a=attrs(x.slice(11));map=a.URI?{uri:new URL(a.URI,base).href,...(a.BYTERANGE?{range:range(a.BYTERANGE,0)}:{})}:undefined}
  else if(x.startsWith('#EXT-X-BYTERANGE:')){br=range(x.slice(17),next);next=br[1]+1}
  else if(x&&!x.startsWith('#')){out.push({uri:new URL(x,base).href,dur,seq,...(key?{key}:{}),...(map?{map}:{}),...(br?{range:br}:{})});seq++;dur=0;br=undefined}}
 return out}
/** The segments to read: about 12 s from 30 % and from 60 % of the stream (25 s from the start of a
 *  short one), at most 4 segments each (two segments of 6 s are enough). */
export function pickWindows(durs:number[]):number[][]{
 const total=durs.reduce((a,b)=>a+b,0)
 if(!durs.length)return[]
 const starts=total<75?[0]:[0.3*total,0.6*total],want=total<75?2*WINDOW:WINDOW,used=new Set<number>(),out:number[][]=[]
 for(const s of starts){let t=0,i=0;while(i<durs.length-1&&t+durs[i]<=s){t+=durs[i];i++}
  const w:number[]=[];let got=0
  while(i<durs.length&&got<want-1&&w.length<MAX_SEGMENTS){if(!used.has(i)){w.push(i);used.add(i)}got+=durs[i]||WINDOW;i++}
  if(w.length)out.push(w)}
 return out}

// ---- MPEG-TS: the frames of its first audio stream the page can decode -------------------------------
const DECODABLE=new Set([0x0f,0x03,0x04]) // AAC (ADTS), MPEG audio
export function tsAudio(b:Uint8Array):{type:number,es:Uint8Array}|null{
 let pmt=-1,pid=-1,type=0,started=false,n=0
 const parts:Uint8Array[]=[]
 let i=b.indexOf(0x47);if(i<0)return null
 for(;i+188<=b.length;i+=188){
  if(b[i]!==0x47){const j=b.indexOf(0x47,i+1);if(j<0)break;i=j-188;continue}
  const pusi=(b[i+1]&0x40)!==0,id=((b[i+1]&0x1f)<<8)|b[i+2],afc=(b[i+3]>>4)&3
  if(afc===0||afc===2)continue
  let p=i+4;if(afc===3)p+=1+b[p]
  if(p>=i+188)continue
  if(id===pid){
   if(pusi){if(b[p]!==0||b[p+1]!==0||b[p+2]!==1)continue;p+=9+b[p+8];started=true}
   if(!started||p>=i+188)continue
   parts.push(b.subarray(p,i+188));n+=i+188-p;continue}
  if(!pusi)continue
  p+=1+b[p] // pointer field
  if(p+12>i+188)continue
  const table=b[p],len=((b[p+1]&0x0f)<<8)|b[p+2],end=Math.min(i+188,p+3+len-4)
  if(id===0&&table===0x00&&pmt<0){for(let q=p+8;q+4<=end;q+=4){const prog=(b[q]<<8)|b[q+1];if(prog){pmt=((b[q+2]&0x1f)<<8)|b[q+3];break}}}
  else if(id===pmt&&table===0x02&&pid<0){
   for(let q=p+12+(((b[p+10]&0x0f)<<8)|b[p+11]);q+5<=end;q+=5+(((b[q+3]&0x0f)<<8)|b[q+4])){
    if(DECODABLE.has(b[q])){type=b[q];pid=((b[q+1]&0x1f)<<8)|b[q+2];break}}}}
 if(!n)return null
 const es=new Uint8Array(n);let at=0;for(const x of parts){es.set(x,at);at+=x.length}
 return{type,es}}

// ---- MP4: the sound track's sample table ----------------------------------------------------------
export type Mp4Sound={timescale:number,times:Float64Array,offsets:Float64Array,sizes:Uint32Array,codec:{kind:'aac',profile:number,rate:number,channels:number}|{kind:'mp3'}}
const u64=(b:Uint8Array,i:number)=>u32(b,i)*2**32+u32(b,i+4)
const find=(b:Uint8Array,start:number,end:number,type:string)=>boxes(b,start,end).find(x=>x.type===type)
function descriptor(b:Uint8Array,i:number,end:number):{tag:number,start:number,end:number}|null{
 if(i+2>end)return null
 const tag=b[i];let len=0,k=i+1
 for(let n=0;n<4&&k<end;n++){const c=b[k++];len=len*128+(c&0x7f);if(!(c&0x80))break}
 return{tag,start:k,end:Math.min(end,k+len)}}
/** The codec of an 'mp4a' entry: AAC (its AudioSpecificConfig) or MP3. */
function mp4aCodec(b:Uint8Array,entry:{start:number,end:number}):Mp4Sound['codec']|null{
 const v=(b[entry.start+8]<<8)|b[entry.start+9],at=entry.start+28+(v===1?16:v===2?36:0)
 const esds=find(b,at,entry.end,'esds');if(!esds)return null
 const es=descriptor(b,esds.start+4,esds.end);if(!es||es.tag!==3)return null
 const flags=b[es.start+2];let p=es.start+3+(flags&0x80?2:0)+(flags&0x20?2:0);if(flags&0x40)p+=1+b[p]
 const dc=descriptor(b,p,es.end);if(!dc||dc.tag!==4)return null
 const oti=b[dc.start]
 if(oti===0x69||oti===0x6b)return{kind:'mp3'}
 if(oti!==0x40&&oti!==0x66&&oti!==0x67&&oti!==0x68)return null
 const si=descriptor(b,dc.start+13,dc.end);if(!si||si.tag!==5||si.end-si.start<2)return null
 const bits=(b[si.start]<<8)|b[si.start+1]
 let obj=bits>>11,rate=(bits>>7)&15,ch=(bits>>3)&15
 if(obj===31||rate===15)return null
 // HE-AAC (SBR): the frames are AAC-LC at the core rate; the decoder finds the rest.
 if(obj===5||obj===29)obj=2
 if(obj<1||obj>4)return null
 return{kind:'aac',profile:obj-1,rate,channels:ch||2}}
/** The first sound track of a moov box ([b] holds the whole box, from its header). */
export function mp4Sound(b:Uint8Array):Mp4Sound|null{
 const moov=find(b,0,b.length,'moov');if(!moov)return null
 for(const trak of boxes(b,moov.start,moov.end).filter(x=>x.type==='trak')){
  const mdia=find(b,trak.start,trak.end,'mdia');if(!mdia)continue
  const hdlr=find(b,mdia.start,mdia.end,'hdlr');if(!hdlr||fourcc(b,hdlr.start+8)!=='soun')continue
  const mdhd=find(b,mdia.start,mdia.end,'mdhd'),minf=find(b,mdia.start,mdia.end,'minf');if(!mdhd||!minf)continue
  const timescale=u32(b,mdhd.start+(b[mdhd.start]===1?20:12))
  const stbl=find(b,minf.start,minf.end,'stbl');if(!stbl||!timescale)continue
  const g=(t:string)=>find(b,stbl.start,stbl.end,t)
  const stsd=g('stsd'),stts=g('stts'),stsc=g('stsc'),stsz=g('stsz'),stco=g('stco'),co64=g('co64')
  if(!stsd||!stts||!stsc||!stsz||!(stco||co64))continue
  const entry=boxes(b,stsd.start+8,stsd.end)[0];if(!entry)continue
  const codec=entry.type==='mp4a'?mp4aCodec(b,entry):entry.type==='.mp3'?{kind:'mp3' as const}:null
  if(!codec)return null
  const count=u32(b,stsz.start+8),fixed=u32(b,stsz.start+4);if(!count)return null
  const sizes=new Uint32Array(count);for(let s=0;s<count;s++)sizes[s]=fixed||u32(b,stsz.start+12+4*s)
  const times=new Float64Array(count+1);let s=0,t=0
  for(let e=0,n=u32(b,stts.start+4);e<n;e++){const c=u32(b,stts.start+8+8*e),d=u32(b,stts.start+12+8*e);for(let k=0;k<c&&s<count;k++){times[s++]=t;t+=d}}
  while(s<=count)times[s++]=t
  const chunks=co64?u32(b,co64.start+4):u32(b,stco!.start+4),at=(c:number)=>co64?u64(b,co64.start+8+8*c):u32(b,stco!.start+8+4*c)
  const offsets=new Float64Array(count),runs=u32(b,stsc.start+4);s=0
  for(let r=0;r<runs&&s<count;r++){
   const first=u32(b,stsc.start+8+12*r)-1,per=u32(b,stsc.start+12+12*r),last=r+1<runs?u32(b,stsc.start+8+12*(r+1))-1:chunks
   for(let c=first;c<last&&s<count;c++){let off=at(c);for(let k=0;k<per&&s<count;k++){offsets[s]=off;off+=sizes[s];s++}}}
  if(s<count)return null
  return{timescale,times,offsets,sizes,codec}}
 return null}
/** An ADTS header for an AAC frame of [len] bytes. */
export function adts(c:{profile:number,rate:number,channels:number},len:number):Uint8Array{
 const n=len+7
 return Uint8Array.of(0xff,0xf1,(c.profile<<6)|(c.rate<<2)|((c.channels>>2)&1),((c.channels&3)<<6)|(n>>11),(n>>3)&0xff,((n&7)<<5)|0x1f,0xfc)}
/** The sample indexes to read: about 12.5 s at 30 % and at 60 % of the track. */
export function mp4Windows(t:Mp4Sound):[number,number][]{
 const count=t.sizes.length,total=t.times[count],out:[number,number][]=[]
 const short=total/t.timescale<75,want=(short?2*WINDOW:WINDOW)*t.timescale
 for(const f of short?[0]:[0.3,0.6]){
  let a=0;while(a<count-1&&t.times[a]<f*total)a++
  let b=a;while(b<count&&t.times[b]-t.times[a]<want&&t.offsets[b]+t.sizes[b]-t.offsets[a]<=MAX_SPAN)b++
  if(b>a)out.push([a,b])}
 return out}
/** The frames [a, b) taken from [bytes] (which starts at the file's byte [from]), ready to decode. */
export function mp4Frames(t:Mp4Sound,a:number,b:number,bytes:Uint8Array,from:number):Uint8Array{
 const aac=t.codec.kind==='aac'
 let n=0;for(let s=a;s<b;s++)n+=t.sizes[s]+(aac?7:0)
 const out=new Uint8Array(n);let at=0
 for(let s=a;s<b;s++){const o=t.offsets[s]-from,len=t.sizes[s]
  if(o<0||o+len>bytes.length)break
  if(aac){out.set(adts(t.codec as any,len),at);at+=7}
  out.set(bytes.subarray(o,o+len),at);at+=len}
 return out.subarray(0,at)}

// ---- Reading and decoding ------------------------------------------------------------------------
async function get(url:string,signal:AbortSignal,r?:[number,number]):Promise<{bytes:Uint8Array,total:number}>{
 const res=await fetch(url,{signal,...(r?{headers:{Range:`bytes=${r[0]}-${r[1]}`}}:{})})
 if(!res.ok)throw Error('HTTP '+res.status)
 const total=Number(/\/(\d+)\s*$/.exec(res.headers.get('content-range')||'')?.[1])||Number(res.headers.get('content-length'))||0
 // A server that ignores Range sends the whole file: only the start is kept, and only when the
 // start was asked for.
 if(r&&res.status!==206){if(r[0]>0){try{await res.body?.cancel()}catch{};throw Error('no ranges')}
  const want=r[1]+1,reader=res.body?.getReader();if(!reader)return{bytes:new Uint8Array(await res.arrayBuffer()).slice(0,want),total}
  const parts:Uint8Array[]=[];let n=0
  while(n<want){const{done,value}=await reader.read();if(done)break;parts.push(value);n+=value.length}
  reader.cancel().catch(()=>{})
  const out=new Uint8Array(Math.min(n,want));let at=0;for(const p of parts){if(at>=out.length)break;out.set(p.subarray(0,out.length-at),at);at+=p.length}
  return{bytes:out,total}}
 return{bytes:new Uint8Array(await res.arrayBuffer()),total}}
const hex=(s:string)=>Uint8Array.from((s.replace(/^0x/i,'').padStart(32,'0').match(/../g)||[]).map(h=>parseInt(h,16)))
async function decrypt(data:Uint8Array,seg:Seg,keys:Map<string,Promise<CryptoKey>>,signal:AbortSignal):Promise<Uint8Array>{
 const k=seg.key;if(!k)return data
 if(k.method!=='AES-128'||!k.uri)throw Error('encrypted ('+k.method+')')
 let key=keys.get(k.uri)
 if(!key){key=get(k.uri,signal).then(r=>{if(r.bytes.length!==16)throw Error('bad key');return crypto.subtle.importKey('raw',new Uint8Array(r.bytes),{name:'AES-CBC'},false,['decrypt'])});keys.set(k.uri,key)}
 let iv=new Uint8Array(16)
 if(k.iv)iv=hex(k.iv);else{let q=seg.seq;for(let i=15;i>=12&&q>0;i--){iv[i]=q&255;q=Math.floor(q/256)}}
 return new Uint8Array(await crypto.subtle.decrypt({name:'AES-CBC',iv},await key,new Uint8Array(data)))}
/** Decoded by the page, mixed to mono, at 16 kHz; at most [seconds]. */
export async function decodeSound(bytes:Uint8Array,seconds:number):Promise<Float32Array|null>{
 const C=(window as any).OfflineAudioContext||(window as any).webkitOfflineAudioContext;if(!C||!bytes.length)return null
 const ctx=new C(1,1,RATE)
 const ab:AudioBuffer=await new Promise((res,rej)=>{const p=ctx.decodeAudioData(bytes.slice().buffer,res,rej);if(p&&typeof p.then==='function')p.then(res,rej)})
 const n=Math.min(ab.length,Math.round(seconds*RATE)),out=new Float32Array(n),chs=ab.numberOfChannels
 for(let c=0;c<chs;c++){const d=ab.getChannelData(c);for(let i=0;i<n;i++)out[i]+=d[i]/chs}
 return out}
const join=(list:Uint8Array[])=>{const out=new Uint8Array(list.reduce((n,x)=>n+x.length,0));let at=0;for(const x of list){out.set(x,at);at+=x.length}return out}
const joinF=(list:Float32Array[])=>{const out=new Float32Array(list.reduce((n,x)=>n+x.length,0));let at=0;for(const x of list){out.set(x,at);at+=x.length}return out}

async function sampleHls(url:string,signal:AbortSignal):Promise<Float32Array|null>{
 const master=await get(url,signal).then(r=>new TextDecoder().decode(r.bytes))
 const mediaUrl=hlsMediaUrl(master,url),media=mediaUrl===url?master:await get(mediaUrl,signal).then(r=>new TextDecoder().decode(r.bytes))
 const segs=hlsSegments(media,mediaUrl);if(!segs.length)return null
 const keys=new Map<string,Promise<CryptoKey>>(),out:Float32Array[]=[],windows=pickWindows(segs.map(s=>s.dur))
 for(const w of windows){
  const datas:Uint8Array[]=[]
  for(const i of w){const s=segs[i];datas.push(await decrypt((await get(s.uri,signal,s.range)).bytes,s,keys,signal))}
  const first=segs[w[0]]
  let bytes:Uint8Array
  if(first.map)bytes=join([(await get(first.map.uri,signal,first.map.range)).bytes,...datas])
  else{const all=join(datas),sync=all.indexOf(0x47)
   if(sync>=0&&sync<188&&all[sync+188]===0x47){const a=tsAudio(all);if(!a)return null;bytes=a.es}
   else bytes=all} // packed audio (AAC, MP3)
  const pcm=await decodeSound(bytes,windows.length>1?WINDOW:2*WINDOW);if(pcm)out.push(pcm)}
 return out.length?joinF(out):null}

/** The moov box of an MP4 file (its whole bytes, header included), wherever it is: the top-level boxes
 *  are walked by their headers, past mdat when the file was not prepared for streaming. */
export async function findMoov(url:string,signal:AbortSignal):Promise<Uint8Array|null>{
 const first=await get(url,signal,[0,65535]),total=first.total
 if(fourcc(first.bytes,4)!=='ftyp')return null
 for(let at=0,guard=0;guard<32;guard++){
  const h=at+16<=first.bytes.length?first.bytes.subarray(at,at+16):(total&&at+8>total)?null:(await get(url,signal,[at,at+15])).bytes
  if(!h||h.length<8)return null
  let size=u32(h,0);const type=fourcc(h,4)
  if(size===1)size=u64(h,8);else if(size===0)size=(total||0)-at
  if(size<8)return null
  if(type==='moov'){if(size>16<<20)return null;return at+size<=first.bytes.length?first.bytes.subarray(at,at+size):(await get(url,signal,[at,at+size-1])).bytes}
  at+=size;if(total&&at>=total)return null}
 return null}

async function sampleMp4(url:string,signal:AbortSignal):Promise<Float32Array|null>{
 const moov=await findMoov(url,signal)
 if(!moov)return null
 const t=mp4Sound(moov);if(!t)return null
 const out:Float32Array[]=[],windows=mp4Windows(t)
 for(const[a,z]of windows){
  const from=t.offsets[a],to=t.offsets[z-1]+t.sizes[z-1]-1
  const bytes=(await get(url,signal,[from,to])).bytes
  const pcm=await decodeSound(mp4Frames(t,a,z,bytes,from),windows.length>1?WINDOW:2*WINDOW);if(pcm)out.push(pcm)}
 return out.length?joinF(out):null}

/** About 25 s of [url]'s sound, 16 kHz mono; null when it cannot be read here. */
export async function sampleAudio(url:string,signal:AbortSignal):Promise<Float32Array|null>{
 const hls=url.includes('/api/v1/hls?')||/\.m3u8(\?|$)/i.test(url)
 if(hls)return sampleHls(url,signal)
 if(url.includes('/api/v1/dash?')||/\.mpd(\?|$)/i.test(url))return null
 return sampleMp4(url,signal)}
