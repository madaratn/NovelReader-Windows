// The words no dictionary has (a novel's invented names: Nephis, Fenrir…): guessed by g2p_en's small
// network (Kyubyong Park, Apache-2.0; trained on the CMU dictionary). Letters in, ARPAbet phonemes
// out ("F EH1 N R IH0 R"), turned into the phonemes of lib/voices/g2p.ts, American or British.
// Its weights (float32, in the order of G2P_WEIGHTS) come with the voices (lib/voices/files.ts).
export const G2P_WEIGHTS:[string,number[]][]=[['enc_emb',[29,256]],['enc_w_ih',[768,256]],['enc_w_hh',[768,256]],['enc_b_ih',[768]],['enc_b_hh',[768]],
 ['dec_emb',[74,256]],['dec_w_ih',[768,256]],['dec_w_hh',[768,256]],['dec_b_ih',[768]],['dec_b_hh',[768]],['fc_w',[74,256]],['fc_b',[74]]]
const H=256
const GRAPHEMES=['<pad>','<unk>','</s>',...'abcdefghijklmnopqrstuvwxyz']
const PHONEMES=['<pad>','<unk>','<s>','</s>','AA0','AA1','AA2','AE0','AE1','AE2','AH0','AH1','AH2','AO0','AO1','AO2','AW0','AW1','AW2','AY0','AY1','AY2','B','CH','D','DH',
 'EH0','EH1','EH2','ER0','ER1','ER2','EY0','EY1','EY2','F','G','HH','IH0','IH1','IH2','IY0','IY1','IY2','JH','K','L','M','N','NG','OW0','OW1','OW2','OY0','OY1','OY2',
 'P','R','S','SH','T','TH','UH0','UH1','UH2','UW','UW0','UW1','UW2','V','W','Y','Z','ZH']

type Weights=Record<string,Float32Array>
export function weightsOf(buf:ArrayBuffer|Float32Array):Weights{
 const all=buf instanceof Float32Array?buf:new Float32Array(buf),w:Weights={};let at=0
 for(const[name,shape]of G2P_WEIGHTS){const n=shape.reduce((a,b)=>a*b,1);w[name]=all.subarray(at,at+n);at+=n}
 if(at!==all.length)throw new Error('g2p weights: '+all.length+' values, '+at+' expected')
 return w}

const sigmoid=(x:number)=>1/(1+Math.exp(-x))
// One step of a GRU (PyTorch's): gates r, z, n in that order.
function gru(x:Float32Array,h:Float32Array,wih:Float32Array,whh:Float32Array,bih:Float32Array,bhh:Float32Array):Float32Array{
 const gi=new Float32Array(3*H),gh=new Float32Array(3*H),xn=x.length
 for(let o=0;o<3*H;o++){
  let a=bih[o],b=bhh[o];const ri=o*xn,rh=o*H
  for(let k=0;k<xn;k++)a+=wih[ri+k]*x[k]
  for(let k=0;k<H;k++)b+=whh[rh+k]*h[k]
  gi[o]=a;gh[o]=b}
 const out=new Float32Array(H)
 for(let k=0;k<H;k++){
  const r=sigmoid(gi[k]+gh[k]),z=sigmoid(gi[H+k]+gh[H+k]),n=Math.tanh(gi[2*H+k]+r*gh[2*H+k])
  out[k]=(1-z)*n+z*h[k]}
 return out}
const row=(m:Float32Array,i:number,n=H)=>m.subarray(i*n,(i+1)*n)

/** The ARPAbet phonemes the network guesses for a word (letters only), as g2p_en's predict(). */
export function predict(w:Weights,word:string):string[]{
 const letters=word.toLowerCase().replace(/[^a-z]/g,'')
 if(!letters)return[]
 let h:Float32Array=new Float32Array(H)
 for(const c of[...letters,'</s>'])h=gru(row(w.enc_emb,GRAPHEMES.indexOf(c)<0?1:GRAPHEMES.indexOf(c)),h,w.enc_w_ih,w.enc_w_hh,w.enc_b_ih,w.enc_b_hh)
 let input=row(w.dec_emb,2)
 const out:string[]=[]
 for(let i=0;i<20;i++){
  h=gru(input,h,w.dec_w_ih,w.dec_w_hh,w.dec_b_ih,w.dec_b_hh)
  let best=0,bestV=-Infinity
  for(let p=0;p<PHONEMES.length;p++){let v=w.fc_b[p];const r=p*H;for(let k=0;k<H;k++)v+=w.fc_w[r+k]*h[k];if(v>bestV){bestV=v;best=p}}
  if(best===3)break
  out.push(PHONEMES[best]);input=row(w.dec_emb,best)}
 return out}

// ARPAbet → the phonemes of misaki (American; British: no r after a vowel, long vowels).
const CONS:Record<string,string>={B:'b',CH:'ʧ',D:'d',DH:'ð',F:'f',G:'ɡ',HH:'h',JH:'ʤ',K:'k',L:'l',M:'m',N:'n',NG:'ŋ',P:'p',R:'ɹ',S:'s',SH:'ʃ',T:'t',TH:'θ',V:'v',W:'w',Y:'j',Z:'z',ZH:'ʒ'}
const US:Record<string,[string,string]>={AA:['ɑ','ɑ'],AE:['æ','æ'],AH:['ə','ʌ'],AO:['ɔ','ɔ'],AW:['W','W'],AY:['I','I'],EH:['ɛ','ɛ'],ER:['əɹ','ɜɹ'],EY:['A','A'],IH:['ɪ','ɪ'],IY:['i','i'],OW:['O','O'],OY:['Y','Y'],UH:['ʊ','ʊ'],UW:['u','u']}
const GB:Record<string,[string,string]>={AA:['ɑː','ɑː'],AE:['a','a'],AH:['ə','ʌ'],AO:['ɔː','ɔː'],AW:['W','W'],AY:['I','I'],EH:['ɛ','ɛ'],ER:['ə','ɜː'],EY:['A','A'],IH:['ɪ','ɪ'],IY:['i','iː'],OW:['Q','Q'],OY:['Y','Y'],UH:['ʊ','ʊ'],UW:['u','uː']}
const GB_R:Record<string,string>={ɑː:'ɑː',ɔː:'ɔː',ɛ:'ɛː',ɪ:'ɪə',ʊ:'ʊə',ə:'ə',ɜː:'ɜː'}
export function toMisaki(arpa:string[],british:boolean):string{
 const V=british?GB:US;let out=''
 for(let i=0;i<arpa.length;i++){
  const p=arpa[i],base=p.replace(/[0-2]$/,''),stress=p.match(/[0-2]$/)?.[0]
  if(base in V){
   const[weak,strong]=V[base];let v=stress==='1'||stress==='2'?strong:weak
   // (British: an r after a vowel is not said unless a vowel follows: car, fear.)
   const nextVowel=(j:number)=>!!arpa[j]&&arpa[j].replace(/[0-2]$/,'') in V
   if(british&&arpa[i+1]==='R'&&!nextVowel(i+2)){v=GB_R[v]??v;i++}
   // (…and an "er" keeps its r before a vowel: Azarax.)
   else if(british&&base==='ER'&&nextVowel(i+1))v+='ɹ'
   out+=(stress==='1'?'ˈ':stress==='2'?'ˌ':'')+v}
  else if(CONS[p])out+=CONS[p]}
 return out}

/** The fallback G2P uses (lib/voices/g2p.ts): null when there is nothing to guess. */
export function makeFallback(w:Weights,cache=new Map<string,string|null>()){
 return(word:string,british:boolean):string|null=>{
  const key=(british?'b:':'a:')+word.toLowerCase()
  if(cache.has(key))return cache.get(key)!
  const arpa=predict(w,word),ps=arpa.length?toMisaki(arpa,british):null
  if(cache.size>4000)cache.clear()
  cache.set(key,ps);return ps}}
