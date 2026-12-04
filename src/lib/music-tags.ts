// Music section: what an audio file says about itself (title, artist, album, number, year, cover),
// read in the page with no library: ID3 v2.2–2.4 and v1 (MP3, AAC, WAV), MP4 atoms (M4A),
// Vorbis comments (FLAC, OGG, Opus) and RIFF INFO (WAV). Whatever cannot be read gives an empty
// answer, and the file name is used instead (src/lib/music.ts).
// Older MP3s often hold Arabic saved as Windows-1256 while marked as Latin-1: those are read in
// Arabic. Checked by tests/unit/music-tags.test.cjs.
export type Picture={data:Uint8Array,mime:string}
export type Tags={title?:string,artist?:string,album?:string,albumArtist?:string,track?:number,year?:number,picture?:Picture}

const MAX=32*1024*1024
const read=async(b:Blob,start:number,end:number)=>new Uint8Array(await b.slice(Math.max(0,start),Math.min(b.size,end)).arrayBuffer())
const dec=(label:string,u:Uint8Array,fatal=false)=>new TextDecoder(label,{fatal}).decode(u)
const clean=(s:string)=>s.replace(/\u0000[\s\S]*$/,'').replace(/^﻿/,'').trim()
const four=(u:Uint8Array,o:number)=>{let s='';for(let i=0;i<4;i++)s+=String.fromCharCode(u[o+i]||0);return s}
const be32=(u:Uint8Array,o:number)=>((u[o]<<24)>>>0)+(u[o+1]<<16)+(u[o+2]<<8)+u[o+3]
const le32=(u:Uint8Array,o:number)=>(u[o]|(u[o+1]<<8)|(u[o+2]<<16)|(u[o+3]<<24))>>>0
const synch=(u:Uint8Array,o:number)=>((u[o]&127)<<21)|((u[o+1]&127)<<14)|((u[o+2]&127)<<7)|(u[o+3]&127)
const sniff=(u:Uint8Array)=>u[0]===0xFF&&u[1]===0xD8?'image/jpeg':u[0]===0x89&&u[1]===0x50&&u[2]===0x4E?'image/png':u[0]===0x47&&u[1]===0x49&&u[2]===0x46?'image/gif':four(u,0)==='RIFF'&&four(u,8)==='WEBP'?'image/webp':''

// Text marked as Latin-1: real UTF-8 (some taggers write it there), Arabic in Windows-1256
// (mostly bytes above 0xC0 and almost no ASCII letter), or Windows-1252.
export function latin(u:Uint8Array){
 const z=u.indexOf(0);if(z>=0)u=u.subarray(0,z)
 try{return clean(dec('utf-8',u,true))}catch{}
 let hi=0,ascii=0,n=0
 for(let i=0;i<u.length;i++){const c=u[i];if(c>=0xC0)hi++;else if((c>=65&&c<=90)||(c>=97&&c<=122))ascii++;if(c>32)n++}
 if(hi>=3&&hi>=n*0.6&&ascii<=n*0.15){try{return clean(dec('windows-1256',u))}catch{}}
 return clean(dec('windows-1252',u))
}
function utf16(b:Uint8Array){if(b[0]===0xFE&&b[1]===0xFF)return clean(dec('utf-16be',b.subarray(2)));if(b[0]===0xFF&&b[1]===0xFE)return clean(dec('utf-16le',b.subarray(2)));return clean(dec('utf-16le',b))}
const id3text=(u:Uint8Array)=>{const e=u[0],b=u.subarray(1);return e===1?utf16(b):e===2?clean(dec('utf-16be',b)):e===3?clean(dec('utf-8',b)):latin(b)}
const num=(s:string)=>{const n=parseInt(s,10);return n>0?n:0}
const yearOf=(s:string)=>{const m=/(1[89]\d\d|20\d\d)/.exec(s);return m?Number(m[1]):0}
function put(out:Tags,k:'title'|'artist'|'album'|'albumArtist',v:string){if(v&&!out[k])out[k]=v}

// ---- ID3 v2
const unsync=(u:Uint8Array)=>{const o=new Uint8Array(u.length);let j=0;for(let i=0;i<u.length;i++){o[j++]=u[i];if(u[i]===0xFF&&u[i+1]===0)i++}return o.subarray(0,j)}
const ID3:Record<string,'title'|'artist'|'album'|'albumArtist'>={TIT2:'title',TT2:'title',TPE1:'artist',TP1:'artist',TALB:'album',TAL:'album',TPE2:'albumArtist',TP2:'albumArtist'}
export function id3v2(tag:Uint8Array,out:Tags){
 const v=tag[3],flags=tag[5];let u=tag.subarray(10)
 if(v<2||v>4)return
 if((flags&0x80)&&v<4)u=unsync(u)
 let o=0
 if((flags&0x40)&&v>=3)o=v===4?synch(u,0):be32(u,0)+4
 const idLen=v===2?3:4,hdr=v===2?6:10
 let cover=false
 while(o+hdr<=u.length){
  let id='';for(let i=0;i<idLen;i++)id+=String.fromCharCode(u[o+i])
  if(!/^[A-Z0-9]+$/.test(id))break
  const size=v===2?(u[o+3]<<16)|(u[o+4]<<8)|u[o+5]:v===4?synch(u,o+4):be32(u,o+4)
  const fl=v===2?0:u[o+9]
  let d=u.subarray(o+hdr,o+hdr+size);o+=hdr+size
  if(size<=0||d.length<size)break
  if(v===4){if(fl&0x0C)continue;if(fl&0x40)d=d.subarray(1);if(fl&0x01)d=d.subarray(4);if(fl&0x02)d=unsync(d)}
  else if(v===3){if(fl&0xC0)continue;if(fl&0x20)d=d.subarray(1)}
  if(ID3[id])put(out,ID3[id],id3text(d))
  else if(id==='TRCK'||id==='TRK'){if(!out.track)out.track=num(id3text(d))||undefined}
  else if(id==='TYER'||id==='TYE'||id==='TDRC'||id==='TDOR'){if(!out.year)out.year=yearOf(id3text(d))||undefined}
  else if((id==='APIC'||id==='PIC')&&!cover){
   const e=d[0];let p=1
   if(id==='PIC')p=4;else{const z=d.indexOf(0,1);if(z<0)continue;p=z+1}
   const kind=d[p];p++
   if(e===1||e===2){while(p+1<d.length&&!(d[p]===0&&d[p+1]===0))p+=2;p+=2}else{while(p<d.length&&d[p]!==0)p++;p++}
   const data=d.subarray(p),mime=sniff(data)
   if(mime&&data.length>100&&(!out.picture||kind===3)){out.picture={data:data.slice(),mime};if(kind===3)cover=true}
  }
 }
}
async function id3v1(b:Blob,out:Tags){
 if(b.size<128)return
 const u=await read(b,b.size-128,b.size);if(four(u,0).slice(0,3)!=='TAG')return
 put(out,'title',latin(u.subarray(3,33)));put(out,'artist',latin(u.subarray(33,63)));put(out,'album',latin(u.subarray(63,93)))
 if(!out.year)out.year=yearOf(latin(u.subarray(93,97)))||undefined
 if(!out.track&&u[125]===0&&u[126]>0)out.track=u[126]
}

// ---- MP4 (M4A): moov › udta › meta › ilst
async function mp4(b:Blob,out:Tags){
 let o=0
 for(let i=0;i<256&&o+8<=b.size;i++){
  const h=await read(b,o,o+16);let size=be32(h,0),head=8;const ty=four(h,4)
  if(size===1){size=be32(h,8)*4294967296+be32(h,12);head=16}else if(size===0)size=b.size-o
  if(size<8)return
  if(ty==='moov'){if(size>MAX*2)return;const m=await read(b,o,o+size);walk(m,head,m.length,out,0);return}
  o+=size
 }
}
function walk(u:Uint8Array,start:number,end:number,out:Tags,depth:number){
 let o=start
 while(o+8<=end&&depth<6){
  let size=be32(u,o),head=8;const ty=four(u,o+4)
  if(size===1){size=be32(u,o+8)*4294967296+be32(u,o+12);head=16}else if(size===0)size=end-o
  if(size<8||o+size>end)break
  if(ty==='udta'||ty==='moov')walk(u,o+head,o+size,out,depth+1)
  else if(ty==='meta')walk(u,o+head+(four(u,o+head+4)==='hdlr'?0:4),o+size,out,depth+1)
  else if(ty==='ilst')items(u,o+head,o+size,out)
  o+=size
 }
}
function items(u:Uint8Array,start:number,end:number,out:Tags){
 let o=start
 while(o+8<=end){
  const size=be32(u,o),ty=four(u,o+4);if(size<8||o+size>end)break
  for(let p=o+8;p+16<=o+size;){
   const ds=be32(u,p);if(ds<16||p+ds>o+size)break
   if(four(u,p+4)==='data'){
    const kind=be32(u,p+8)&0xFFFFFF,v=u.subarray(p+16,p+ds),text=()=>kind===1?clean(dec('utf-8',v)):latin(v)
    if(ty==='©nam')put(out,'title',text());else if(ty==='©ART')put(out,'artist',text());else if(ty==='©alb')put(out,'album',text());else if(ty==='aART')put(out,'albumArtist',text())
    else if(ty==='trkn'&&v.length>=4){if(!out.track)out.track=((v[2]<<8)|v[3])||undefined}
    else if(ty==='©day'){if(!out.year)out.year=yearOf(text())||undefined}
    else if(ty==='covr'&&!out.picture){const mime=sniff(v);if(mime&&v.length>100)out.picture={data:v.slice(),mime}}
   }
   p+=ds
  }
  o+=size
 }
}

// ---- Vorbis comments (FLAC, OGG Vorbis, Opus) and FLAC pictures
function vorbis(u:Uint8Array,o:number,out:Tags){
 const vl=le32(u,o);o+=4+vl;const n=le32(u,o);o+=4
 for(let i=0;i<n&&i<1000&&o+4<=u.length;i++){
  const l=le32(u,o);o+=4;const s=dec('utf-8',u.subarray(o,o+l));o+=l
  const eq=s.indexOf('=');if(eq<1)continue
  const k=s.slice(0,eq).toUpperCase(),v=s.slice(eq+1).trim();if(!v)continue
  if(k==='TITLE')put(out,'title',v);else if(k==='ARTIST')put(out,'artist',v);else if(k==='ALBUM')put(out,'album',v);else if(k==='ALBUMARTIST'||k==='ALBUM ARTIST')put(out,'albumArtist',v)
  else if(k==='TRACKNUMBER'){if(!out.track)out.track=num(v)||undefined}
  else if(k==='DATE'||k==='YEAR'){if(!out.year)out.year=yearOf(v)||undefined}
  else if(k==='METADATA_BLOCK_PICTURE'&&!out.picture){const p=flacPicture(b64(v));if(p)out.picture=p}
 }
}
function flacPicture(u:Uint8Array):Picture|null{
 if(u.length<32)return null
 let o=4;const ml=be32(u,o);o+=4+ml;const dl=be32(u,o);o+=4+dl+16;const len=be32(u,o);o+=4
 const data=u.subarray(o,o+len),mime=sniff(data)
 return mime&&data.length>100?{data:data.slice(),mime}:null
}
const b64=(s:string)=>{try{const t=atob(s.replace(/\s+/g,''));const u=new Uint8Array(t.length);for(let i=0;i<t.length;i++)u[i]=t.charCodeAt(i);return u}catch{return new Uint8Array(0)}}
async function flac(b:Blob,start:number,out:Tags){
 let o=start+4
 for(let i=0;i<64&&o+4<=b.size;i++){
  const h=await read(b,o,o+4),last=h[0]&0x80,kind=h[0]&0x7F,len=(h[1]<<16)|(h[2]<<8)|h[3];o+=4
  if((kind===4||kind===6)&&len<=MAX){const d=await read(b,o,o+len);if(kind===4)vorbis(d,0,out);else if(!out.picture)out.picture=flacPicture(d)||undefined}
  o+=len;if(last)break
 }
}
async function ogg(b:Blob,out:Tags){
 const u=await read(b,0,Math.min(b.size,4*1024*1024)),packets:Uint8Array[]=[]
 let o=0,parts:Uint8Array[]=[]
 while(o+27<=u.length&&packets.length<2&&four(u,o)==='OggS'){
  const segs=u[o+26];let p=o+27+segs
  for(let i=0;i<segs;i++){const l=u[o+27+i];parts.push(u.subarray(p,p+l));p+=l;if(l<255){let n=0;for(const x of parts)n+=x.length;const c=new Uint8Array(n);n=0;for(const x of parts){c.set(x,n);n+=x.length}packets.push(c);parts=[];if(packets.length>=2)break}}
  o=p
 }
 const c=packets[1];if(!c)return
 if(c[0]===3&&dec('windows-1252',c.subarray(1,7))==='vorbis')vorbis(c,7,out)
 else if(dec('windows-1252',c.subarray(0,8))==='OpusTags')vorbis(c,8,out)
}

// ---- WAV: RIFF INFO, or an ID3 chunk
async function wav(b:Blob,out:Tags){
 let o=12
 for(let i=0;i<64&&o+8<=b.size;i++){
  const h=await read(b,o,o+8),id=four(h,0),len=le32(h,4)
  if(id==='LIST'&&len<1048576){
   const d=await read(b,o+8,o+8+len)
   if(four(d,0)==='INFO')for(let p=4;p+8<=d.length;){const k=four(d,p),l=le32(d,p+4),v=latin(d.subarray(p+8,p+8+l));if(k==='INAM')put(out,'title',v);else if(k==='IART')put(out,'artist',v);else if(k==='IPRD')put(out,'album',v);else if(k==='ICRD'){if(!out.year)out.year=yearOf(v)||undefined}else if(k==='ITRK'||k==='IPRT'){if(!out.track)out.track=num(v)||undefined}p+=8+l+(l&1)}
  }else if((id==='id3 '||id==='ID3 ')&&len<MAX){const d=await read(b,o+8,o+8+len);if(four(d,0).slice(0,3)==='ID3')id3v2(d,out)}
  o+=8+len+(len&1)
 }
}

export async function readTags(b:Blob):Promise<Tags>{
 const out:Tags={}
 try{
  const h=await read(b,0,12)
  if(four(h,0).slice(0,3)==='ID3'){
   const size=synch(h,6)+10+((h[5]&0x10)?10:0)
   id3v2(await read(b,0,Math.min(size,MAX)),out)
   if(four(await read(b,size,size+4),0)==='fLaC')await flac(b,size,out)
  }
  else if(four(h,0)==='fLaC')await flac(b,0,out)
  else if(four(h,0)==='OggS')await ogg(b,out)
  else if(four(h,4)==='ftyp')await mp4(b,out)
  else if(four(h,0)==='RIFF'&&four(h,8)==='WAVE')await wav(b,out)
  if(!out.title||!out.artist)await id3v1(b,out)
 }catch{}
 for(const k of['title','artist','album','albumArtist'] as const)if(out[k])out[k]=out[k]!.slice(0,300)
 return out
}
