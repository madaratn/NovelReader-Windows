// The literature voices: Kokoro-82M (hexgrad, Apache-2.0), a narrator's voice made on this device
// from the text's phonemes (lib/voices/g2p.ts). What happens here, the same on the phone and the PC:
// the phonemes of a paragraph are cut into pieces the model reads in one go (at the ends of
// sentences, at most MAX tokens), each piece becomes tokens and the style of its voice (one row per
// length, as the model was trained), and the sound it makes is trimmed of the silence at its ends,
// then given the pause its punctuation calls for. The model itself runs natively
// (lib/voices/engine.ts): a few seconds of speech take about a second.
import type{Phonemized}from'./g2p'

export type Voice={id:string,name:string,woman:boolean,british:boolean}
// The ten English voices offered, best first in each group (Kokoro's own grades), in the order of
// the styles file (scripts/voices-model/build.py).
export const VOICES:Voice[]=[
 {id:'af_heart',name:'Heart',woman:true,british:false},
 {id:'af_bella',name:'Bella',woman:true,british:false},
 {id:'bf_emma',name:'Emma',woman:true,british:true},
 {id:'bf_isabella',name:'Isabella',woman:true,british:true},
 {id:'am_michael',name:'Michael',woman:false,british:false},
 {id:'am_fenrir',name:'Fenrir',woman:false,british:false},
 {id:'am_puck',name:'Puck',woman:false,british:false},
 {id:'bm_george',name:'George',woman:false,british:true},
 {id:'bm_fable',name:'Fable',woman:false,british:true},
 {id:'bm_lewis',name:'Lewis',woman:false,british:true},
]
export const VOICE_PREFIX='kokoro:'
export const voiceOf=(uri:string|undefined|null)=>uri&&uri.startsWith(VOICE_PREFIX)?VOICES.find(v=>VOICE_PREFIX+v.id===uri)||null:null

export const SAMPLE_RATE=24000
const ROWS=510,STYLE=256
/** The style the model reads n tokens with: row n - 1 of the voice's table (float16 → float32). */
export function styleFor(table:Uint16Array,voice:number,n:number):Float32Array{
 const row=Math.max(0,Math.min(ROWS,n)-1),at=(voice*ROWS+row)*STYLE,out=new Float32Array(STYLE)
 for(let i=0;i<STYLE;i++)out[i]=half(table[at+i])
 return out}
export const styleTableOk=(table:Uint16Array)=>table.length===VOICES.length*ROWS*STYLE
function half(h:number):number{
 const s=h&0x8000?-1:1,e=(h>>10)&0x1f,f=h&0x3ff
 if(e===0)return s*f*2**-24
 if(e===31)return f?NaN:s*Infinity
 return s*(1+f/1024)*2**(e-15)}

// Kokoro's phoneme vocabulary (config.json of Kokoro-82M v1.0).
const VOCAB:Record<string,number>={';':1,':':2,',':3,'.':4,'!':5,'?':6,'—':9,'…':10,'"':11,'(':12,')':13,'“':14,'”':15,' ':16,'\u0303':17,'ʣ':18,'ʥ':19,'ʦ':20,'ʨ':21,'ᵝ':22,'ꭧ':23,
 A:24,I:25,O:31,Q:33,S:35,T:36,W:39,Y:41,'ᵊ':42,a:43,b:44,c:45,d:46,e:47,f:48,h:50,i:51,j:52,k:53,l:54,m:55,n:56,o:57,p:58,q:59,r:60,s:61,t:62,u:63,v:64,w:65,x:66,y:67,z:68,
 'ɑ':69,'ɐ':70,'ɒ':71,'æ':72,'β':75,'ɔ':76,'ɕ':77,'ç':78,'ɖ':80,'ð':81,'ʤ':82,'ə':83,'ɚ':85,'ɛ':86,'ɜ':87,'ɟ':90,'ɡ':92,'ɥ':99,'ɨ':101,'ɪ':102,'ʝ':103,'ɯ':110,'ɰ':111,'ŋ':112,
 'ɳ':113,'ɲ':114,'ɴ':115,'ø':116,'ɸ':118,'θ':119,'œ':120,'ɹ':123,'ɾ':125,'ɻ':126,'ʁ':128,'ɽ':129,'ʂ':130,'ʃ':131,'ʈ':132,'ʧ':133,'ʊ':135,'ʋ':136,'ʌ':138,'ɣ':139,'ɤ':140,'χ':142,
 'ʎ':143,'ʒ':147,'ʔ':148,'ˈ':156,'ˌ':157,'ː':158,'ʰ':162,'ʲ':164,'↓':169,'→':171,'↗':172,'↘':173,'ᵻ':177}

/** At most this many tokens in one piece (the model reads 510; less keeps the first one quick). */
export const MAX=300
export type Piece={ids:number[],text:[number,number],words:{start:number,end:number,at:number}[],pause:number}

/** The pieces of a paragraph, from its phonemes and its words (g2p.ts): token ids, the part of the
 *  text each covers, where each of its words starts (as a share of the piece), the pause after. */
export function pieces(ph:Phonemized,max=MAX):Piece[]{
 const s=ph.phonemes
 // Places to cut: after a sentence's end, else after a comma or the like, else at a space.
 const cuts=(from:number,to:number,re:RegExp)=>{const out:number[]=[];re.lastIndex=from;let m;while((m=re.exec(s))&&m.index<to){const at=m.index+m[0].length;if(at<to)out.push(at)}return out}
 const ranges:[number,number][]=[]
 const split=(from:number,to:number,level:number)=>{
  if(count(s.slice(from,to))<=max){if(s.slice(from,to).trim())ranges.push([from,to]);return}
  const res=[/[.!?…]+["”)]*\s+/g,/[,;:—]["”)]*\s+/g,/\s+/g]
  for(let l=level;l<res.length;l++){
   const at=cuts(from,to,res[l]);if(!at.length)continue
   // Pack the parts back together while they fit.
   let start=from,last=from
   for(const c of[...at,to]){if(count(s.slice(start,c))>max&&last>start){split(start,last,l+1);start=last}last=c}
   split(start,to,l+1);return}
  for(let a=from;a<to;a+=max)ranges.push([a,Math.min(to,a+max)])}
 // The first sentence alone, so that the voice starts soon; the rest in pieces as long as allowed.
 const first=cuts(0,s.length,/[.!?…]+["”)]*\s+/g)[0]
 if(first&&first<s.length&&count(s.slice(0,first))<=max){ranges.push([0,first]);split(first,s.length,0)}else split(0,s.length,0)
 return ranges.map(([a,b])=>{
  const part=s.slice(a,b).trim(),lead=s.slice(a,b).length-s.slice(a,b).trimStart().length,from=a+lead
  const ids=[...part].map(c=>VOCAB[c]).filter((x):x is number=>x!==undefined)
  const words=ph.words.filter(w=>w.ps[0]>=from&&w.ps[0]<from+part.length).map(w=>({start:w.start,end:w.end,at:count(s.slice(from,w.ps[0]))/Math.max(1,ids.length)}))
  const end=part.replace(/["”)\s]+$/,'').slice(-1)
  return{ids,text:[words[0]?.start??0,words[words.length-1]?.end??0] as [number,number],words,pause:'.!?…'.includes(end)?0.25:',;:—'.includes(end)?0.1:0}}).filter(p=>p.ids.length)}
const count=(p:string)=>[...p].reduce((n,c)=>n+(VOCAB[c]!==undefined?1:0),0)

/** The silence the model leaves at both ends of a piece, cut (a little kept, not to clip a breath). */
export function trim(a:Float32Array,keep=0.03):Float32Array{
 let peak=0;for(let i=0;i<a.length;i++){const v=Math.abs(a[i]);if(v>peak)peak=v}
 if(!peak)return a
 const floor=peak*0.01,frame=256
 const loud=(i:number)=>{let m=0;for(let j=i;j<Math.min(a.length,i+frame);j++){const v=Math.abs(a[j]);if(v>m)m=v}return m>floor}
 let s=0;while(s<a.length&&!loud(s))s+=frame
 let e=a.length;while(e>s&&!loud(Math.max(s,e-frame)))e-=frame
 const k=Math.round(keep*SAMPLE_RATE)
 return a.subarray(Math.max(0,s-k),Math.min(a.length,e+k))}
