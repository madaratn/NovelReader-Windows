// English text → the phonemes Kokoro reads (lib/voices/kokoro.ts). A port of misaki 0.7.4's English
// G2P (hexgrad, Apache-2.0: misaki/en.py), the one Kokoro was trained with: its dictionaries
// (American or British, "gold" then "silver"), its rules for stress, -s, -ed, -ing, numbers,
// currencies and the little words (a, the, to…). misaki reads the grammar of each word with spaCy;
// here a few rules on the neighbouring words tell a verb from a noun where the pronunciation
// depends on it (to live / a live show, he read / to read). The words no dictionary has (names
// invented by a novel) are guessed by a small network (lib/voices/fallback.ts).
import{cardinal,ordinal,year,decimal}from'./numbers'

export type Entry=string|Record<string,string|null>
export type Lexicon={gold:Record<string,Entry>,silver:Record<string,Entry>}
/** Guesses a word no dictionary has: its phonemes (in this G2P's alphabet), or null. */
export type Fallback=(word:string,british:boolean)=>string|null

const DIPHTHONGS=new Set('AIOQWYʤʧ')
const PUNCTS=new Set(';:,.!?—…"“”')
const NON_QUOTE_PUNCTS=new Set(';:,.!?—…')
const SUBTOKEN_JUNKS=new Set("',-._‘’/")
const PUNCT_TAGS=new Set(['.',',','-LRB-','-RRB-','``','""',"''",':','$','#','NFP'])
const PUNCT_TAG_PHONEMES:Record<string,string>={'-LRB-':'(','-RRB-':')','``':'\u201c','""':'\u201d',"''":'\u201d'}
const CONSONANTS=new Set('bdfhjklmnpstvwzðŋɡɹɾʃʒʤʧθ')
const US_TAUS=new Set('AIOWYiuæɑəɛɪɹʊʌ')
const CURRENCIES:Record<string,[string,string]>={'$':['dollar','cent'],'£':['pound','pence'],'€':['euro','cent']}
const ORDINALS=new Set(['st','nd','rd','th'])
const ADD_SYMBOLS:Record<string,string>={'.':'dot','/':'slash'}
const SYMBOLS:Record<string,string>={'%':'percent','&':'and','+':'plus','@':'at'}
const PRIMARY='ˈ',SECONDARY='ˌ'
const VOWELS=new Set('AIOQWYaiuæɑɒɔəɛɜɪʊʌᵻ')
const isStress=(c:string)=>c===PRIMARY||c===SECONDARY
const hasVowel=(s:string)=>[...s].some(c=>VOWELS.has(c))
const lexChars=(w:string)=>/^[A-Za-z'-]*$/.test(w)
const isAlpha=(w:string)=>/^\p{L}+$/u.test(w)
const isDigit=(w:string)=>/^[0-9]+$/.test(w)
const capitalize=(w:string)=>w.charAt(0).toUpperCase()+w.slice(1).toLowerCase()

type Ctx={futureVowel:boolean|null,futureTo:boolean}
type Tok={text:string,tag:string,ws:string,start:number,end:number,isHead:boolean,alias:string|null,phonemes:string|null,
 stress:number|null,currency:string|null,numFlags:string,prespace:boolean,rating:number|null}
const tok=(text:string,tag:string,ws:string,start:number,end:number):Tok=>({text,tag,ws,start,end,isHead:true,alias:null,phonemes:null,stress:null,currency:null,numFlags:'',prespace:false,rating:null})

// ---- Stress --------------------------------------------------------------------------------------
function restress(ps:string):string{
 const ips:[number,string][]=[...ps].map((p,i)=>[i,p])
 for(let i=0;i<ips.length;i++)if(isStress(ips[i][1])){let j=i;while(j<ips.length&&!VOWELS.has(ips[j][1]))j++;ips[i]=[j-0.5,ips[i][1]]}
 return ips.sort((a,b)=>a[0]-b[0]).map(x=>x[1]).join('')}
export function applyStress(ps:string|null,stress:number|null):string|null{
 if(ps==null||stress==null)return ps
 const P=ps.includes(PRIMARY),S=ps.includes(SECONDARY)
 if(stress<-1)return ps.replaceAll(PRIMARY,'').replaceAll(SECONDARY,'')
 if(stress===-1||((stress===0||stress===-0.5)&&P))return ps.replaceAll(SECONDARY,'').replaceAll(PRIMARY,SECONDARY)
 if((stress===0||stress===0.5||stress===1)&&!P&&!S)return hasVowel(ps)?restress(SECONDARY+ps):ps
 if(stress>=1&&!P&&S)return ps.replaceAll(SECONDARY,PRIMARY)
 if(stress>1&&!P&&!S)return hasVowel(ps)?restress(PRIMARY+ps):ps
 return ps}
const stressWeight=(ps:string|null)=>ps?[...ps].reduce((n,c)=>n+(DIPHTHONGS.has(c)?2:1),0):0

// ---- The dictionaries ----------------------------------------------------------------------------
// (As misaki loads them: "Word" finds "word" and the other way round.)
function grow(d:Record<string,Entry>):Map<string,Entry>{
 const m=new Map<string,Entry>()
 for(const k in d){if(k.length<2)continue;if(k===k.toLowerCase()){const c=capitalize(k);if(c!==k)m.set(c,d[k])}else if(k===capitalize(k.toLowerCase()))m.set(k.toLowerCase(),d[k])}
 for(const k in d)m.set(k,d[k])
 return m}
const parentTag=(tag:string|null)=>!tag?tag:tag.startsWith('VB')?'VERB':tag.startsWith('NN')?'NOUN':tag.startsWith('ADV')||tag.startsWith('RB')?'ADV':tag.startsWith('ADJ')||tag.startsWith('JJ')?'ADJ':tag

type Rated=[string|null,number|null]
class Lex{
 golds:Map<string,Entry>;silvers:Map<string,Entry>;capStresses=[0.5,2]
 constructor(lex:Lexicon,public british:boolean){this.golds=grow(lex.gold);this.silvers=grow(lex.silver)}
 getNNP(word:string):Rated{
  const ps:string[]=[]
  for(const c of word){if(!isAlpha(c))continue;const g=this.golds.get(c.toUpperCase());if(typeof g!=='string')return[null,null];ps.push(g)}
  const s=applyStress(ps.join(''),0)!,i=s.lastIndexOf(SECONDARY)
  return[i<0?s:s.slice(0,i)+PRIMARY+s.slice(i+1),3]}
 specialCase(word:string,tag:string,stress:number|null,ctx:Ctx|null):Rated{
  const gold=(k:string)=>this.golds.get(k) as any
  if(tag==='ADD'&&word in ADD_SYMBOLS)return this.lookup(ADD_SYMBOLS[word],null,-0.5,ctx)
  if(word in SYMBOLS)return this.lookup(SYMBOLS[word],null,null,ctx)
  const inner=word.replace(/^\.+|\.+$/g,'')
  if(inner.includes('.')&&isAlpha(word.replaceAll('.',''))&&Math.max(...word.split('.').map(p=>p.length))<3)return this.getNNP(word)
  if(word==='a'||word==='A'&&tag==='DT')return['ɐ',4]
  if(word==='am'||word==='Am'||word==='AM'){
   if(tag.startsWith('NN'))return this.getNNP(word)
   if(ctx?.futureVowel==null||word!=='am'||stress&&stress>0)return[gold('am'),4]
   return['ɐm',4]}
  if(word==='an'||word==='An'||word==='AN'){if(word==='AN'&&tag.startsWith('NN'))return this.getNNP(word);return['ɐn',4]}
  if(word==='I'&&tag==='PRP')return[SECONDARY+'I',4]
  if((word==='by'||word==='By'||word==='BY')&&parentTag(tag)==='ADV')return['bˈI',4]
  if(word==='to'||word==='To'||word==='TO'&&(tag==='TO'||tag==='IN')){const v=ctx?.futureVowel??null;return[v==null?gold('to'):v?'tʊ':'tə',4]}
  if(word==='the'||word==='The'||word==='THE'&&tag==='DT')return[ctx?.futureVowel===true?'ði':'ðə',4]
  if(tag==='IN'&&/^vs\.?$/i.test(word))return this.lookup('versus',null,null,ctx)
  if(word==='used'||word==='Used'||word==='USED'){const u=gold('used');return[(tag==='VBD'||tag==='JJ')&&ctx?.futureTo?u.VBD:u.DEFAULT,4]}
  return[null,null]}
 isKnown(word:string,_tag:string):boolean{
  if(this.golds.has(word)||word in SYMBOLS||this.silvers.has(word))return true
  if(!isAlpha(word)||!lexChars(word))return false
  if(word.length===1)return true
  if(word===word.toUpperCase()&&this.golds.has(word.toLowerCase()))return true
  return word.slice(1)===word.slice(1).toUpperCase()}
 lookup(word:string,tag:string|null,stress:number|null,ctx:Ctx|null):Rated{
  let isNNP:boolean|null=null
  if(word===word.toUpperCase()&&!this.golds.has(word)){word=word.toLowerCase();isNNP=tag==='NNP'}
  let ps:Entry|null|undefined=this.golds.get(word),rating=4
  if(ps==null&&!isNNP){ps=this.silvers.get(word);rating=3}
  if(ps&&typeof ps==='object'){
   let t:string|null=tag
   if(ctx&&ctx.futureVowel==null&&'None' in ps)t='None'
   else if(!(String(t) in ps))t=parentTag(t)
   ps=(t!=null&&t in ps?ps[t]:ps.DEFAULT)??null}
  if(ps==null||isNNP&&!String(ps).includes(PRIMARY)){const[p,r]=this.getNNP(word);if(p!=null)return[p,r]}
  return[applyStress((ps as string)??null,stress),rating]}
 s_(stem:string|null):string|null{
  if(!stem)return null
  const e=stem[stem.length-1]
  if('ptkfθ'.includes(e))return stem+'s'
  if('szʃʒʧʤ'.includes(e))return stem+(this.british?'ɪ':'ᵻ')+'z'
  return stem+'z'}
 stemS(word:string,tag:string,stress:number|null,ctx:Ctx|null):Rated{
  let stem:string
  if(word.length>2&&word.endsWith('s')&&!word.endsWith('ss')&&this.isKnown(word.slice(0,-1),tag))stem=word.slice(0,-1)
  else if((word.endsWith("'s")||word.length>4&&word.endsWith('es'))&&this.isKnown(word.slice(0,-2),tag))stem=word.slice(0,-2)
  else if(word.length>4&&word.endsWith('ies')&&this.isKnown(word.slice(0,-3)+'y',tag))stem=word.slice(0,-3)+'y'
  else return[null,null]
  const[p,r]=this.lookup(stem,tag,stress,ctx);return[this.s_(p),r]}
 ed_(stem:string|null):string|null{
  if(!stem)return null
  const e=stem[stem.length-1]
  if('pkfθʃsʧ'.includes(e))return stem+'t'
  if(e==='d')return stem+(this.british?'ɪ':'ᵻ')+'d'
  if(e!=='t')return stem+'d'
  if(this.british||stem.length<2)return stem+'ɪd'
  if(US_TAUS.has(stem[stem.length-2]))return stem.slice(0,-1)+'ɾᵻd'
  return stem+'ᵻd'}
 stemEd(word:string,tag:string,stress:number|null,ctx:Ctx|null):Rated{
  let stem:string
  if(word.endsWith('d')&&!word.endsWith('dd')&&this.isKnown(word.slice(0,-1),tag))stem=word.slice(0,-1)
  else if(word.endsWith('ed')&&!word.endsWith('eed')&&this.isKnown(word.slice(0,-2),tag))stem=word.slice(0,-2)
  else return[null,null]
  const[p,r]=this.lookup(stem,tag,stress,ctx);return[this.ed_(p),r]}
 ing_(stem:string|null):string|null{
  if(!stem)return null
  if(this.british){if('əː'.includes(stem[stem.length-1]))return null}
  else if(stem.length>1&&stem[stem.length-1]==='t'&&US_TAUS.has(stem[stem.length-2]))return stem.slice(0,-1)+'ɾɪŋ'
  return stem+'ɪŋ'}
 stemIng(word:string,tag:string,stress:number|null,ctx:Ctx|null):Rated{
  let stem:string
  if(word.endsWith('ing')&&this.isKnown(word.slice(0,-3),tag))stem=word.slice(0,-3)
  else if(word.endsWith('ing')&&this.isKnown(word.slice(0,-3)+'e',tag))stem=word.slice(0,-3)+'e'
  else if(/([bcdgklmnprstvxz])\1ing$|cking$/.test(word)&&this.isKnown(word.slice(0,-4),tag))stem=word.slice(0,-4)
  else return[null,null]
  const[p,r]=this.lookup(stem,tag,stress,ctx);return[this.ing_(p),r]}
 getWord(word:string,tag:string,stress:number|null,ctx:Ctx|null):Rated{
  const sc=this.specialCase(word,tag,stress,ctx);if(sc[0]!=null)return sc
  if(this.isKnown(word,tag))return this.lookup(word,tag,stress,ctx)
  if(word.endsWith("s'")&&this.isKnown(word.slice(0,-2)+"'s",tag))return this.lookup(word.slice(0,-2)+"'s",tag,stress,ctx)
  if(word.endsWith("'")&&this.isKnown(word.slice(0,-1),tag))return this.lookup(word.slice(0,-1),tag,stress,ctx)
  const s=this.stemS(word,tag,stress,ctx);if(s[0]!=null)return s
  const e=this.stemEd(word,tag,stress,ctx);if(e[0]!=null)return e
  const g=this.stemIng(word,tag,stress==null?0.5:stress,ctx);if(g[0]!=null)return g
  return[null,null]}
 static isCurrency(word:string){if(!word.includes('.'))return true;if(word.split('.').length>2)return false;const c=word.split('.')[1];return c.length<3||/^0*$/.test(c)}
 getNumber(word0:string,currency:string|null,isHead:boolean,numFlags:string):Rated{
  const m=/[a-z']+$/.exec(word0),suffix=m?m[0]:null
  let word=suffix?word0.slice(0,-suffix.length):word0
  const result:[string|null,number|null][]=[]
  if(word.startsWith('-')){result.push(this.lookup('minus',null,null,null));word=word.slice(1)}
  const extend=(words:string[],first=true)=>{
   const splits=words.join(' ').split(/[^a-z]+/).filter(Boolean)
   splits.forEach((w,i)=>{
    if(w!=='and'||numFlags.includes('&')){
     if(first&&i===0&&splits.length>1&&w==='one'&&numFlags.includes('a'))result.push(['ə',4])
     else result.push(this.lookup(w,null,w==='point'?-2:null,null))}
    else if(w==='and'&&numFlags.includes('n')&&result.length){const l=result[result.length-1];result[result.length-1]=[(l[0]||'')+'ən',l[1]]}})}
  const digitWords=(n:string,first=true)=>extend(cardinal(BigInt(n||'0')),first)
  if(!isHead&&!word.includes('.')){
   const num=word.replaceAll(',','')
   if(num[0]==='0'||num.length>3)for(const n of num)digitWords(n,false)
   else if(num.length===3&&!num.endsWith('00')){digitWords(num[0]);if(num[1]==='0'){result.push(this.lookup('O',null,-2,null));digitWords(num[2],false)}else digitWords(num.slice(1),false)}
   else digitWords(num)}
  else if(word.split('.').length>2||!isHead){
   let first=true
   for(const num of word.replaceAll(',','').split('.')){
    if(!num){}else if(num[0]==='0'||num.length!==2&&[...num.slice(1)].some(n=>n!=='0'))for(const n of num)digitWords(n,false)
    else digitWords(num,first)
    first=false}}
  else if(currency&&currency in CURRENCIES&&Lex.isCurrency(word)){
   let pairs:[number,string][]=word.replaceAll(',','').split('.').map((num,i)=>[num?Number(num):0,CURRENCIES[currency][i]] as [number,string]).filter(p=>p[1]!==undefined)
   if(pairs.length>1){if(pairs[1][0]===0)pairs=pairs.slice(0,1);else if(pairs[0][0]===0)pairs=pairs.slice(1)}
   pairs.forEach(([num,unit],i)=>{
    if(i>0)result.push(this.lookup('and',null,null,null))
    extend(cardinal(num),i===0)
    result.push(Math.abs(num)!==1&&unit!=='pence'?this.stemS(unit+'s',null as any,null,null):this.lookup(unit,null,null,null))})}
  else{
   let words:string[]
   if(isDigit(word))words=suffix&&ORDINALS.has(suffix)?ordinal(Number(word)):!result.length&&word.length===4?year(Number(word)):cardinal(BigInt(word))
   else if(!word.includes('.'))words=suffix&&ORDINALS.has(suffix)?ordinal(Number(word.replaceAll(',',''))):cardinal(BigInt(word.replaceAll(',','')||'0'))
   else{word=word.replaceAll(',','');words=word[0]==='.'?['point',...[...word.slice(1)].map(n=>cardinal(Number(n))[0])]:decimal(word)}
   extend(words)}
  if(!result.length||result.some(r=>r[0]==null))return[null,null]
  const ps=result.map(r=>r[0]).join(' '),rating=Math.min(...result.map(r=>r[1]??0))
  if(suffix==='s'||suffix==="'s")return[this.s_(ps),rating]
  if(suffix==='ed'||suffix==="'d")return[this.ed_(ps),rating]
  if(suffix==='ing')return[this.ing_(ps),rating]
  return[ps,rating]}
 appendCurrency(ps:string,currency:string|null){
  if(!currency)return ps
  const c=CURRENCIES[currency],cs=c?this.stemS(c[0]+'s',null as any,null,null)[0]:null
  return cs?ps+' '+cs:ps}
 static isNumber(word:string,isHead:boolean){
  if(![...word].some(c=>c>='0'&&c<='9'))return false
  for(const s of['ing',"'d",'ed',"'s",...ORDINALS,'s'])if(word.endsWith(s)){word=word.slice(0,-s.length);break}
  return[...word].every((c,i)=>c>='0'&&c<='9'||c===','||c==='.'||isHead&&i===0&&c==='-')}
 call(t:Tok,ctx:Ctx):Rated{
  let word=(t.alias??t.text).replaceAll('\u2018',"'").replaceAll('\u2019',"'").normalize('NFKC')
  const stress=word===word.toLowerCase()?null:this.capStresses[word===word.toUpperCase()?1:0]
  let[ps,rating]=this.getWord(word,t.tag,stress,ctx)
  if(ps!=null)return[applyStress(this.appendCurrency(ps,t.currency),t.stress),rating]
  if(Lex.isNumber(word,t.isHead)){[ps,rating]=this.getNumber(word,t.currency,t.isHead,t.numFlags);return[applyStress(ps,t.stress),rating]}
  if(!lexChars(word))return[null,null]
  if(word!==word.toLowerCase()&&(word===word.toUpperCase()||word.slice(1)===word.slice(1).toLowerCase())){
   ;[ps,rating]=this.getWord(word.toLowerCase(),t.tag,stress,ctx)
   if(ps!=null)return[applyStress(this.appendCurrency(ps,t.currency),t.stress),rating]}
  return[null,null]}
}

// ---- Cutting the text into words (what spaCy does for misaki) ---------------------------------
// Spaces part the words; quotes, brackets and punctuation leave them (a dot stays with an
// abbreviation the dictionary knows: Mr., U.S.); a dash or "..." between two words parts them.
const OPEN_Q='“‘«"\'',CLOSE_Q='”’»"\'',OPEN_B='([{',CLOSE_B=')]}'
const SENT='.!?…',CLAUSE=',;:'
function punctTag(p:string,opening:boolean):string{
 const c=p[0]
 if(OPEN_B.includes(c))return'-LRB-'
 if(CLOSE_B.includes(c))return'-RRB-'
 if(c==='“'||c==='«'||c==='‘')return'``'
 if(c==='”'||c==='»'||c==='’')return"''"
 if(c==='"'||c==="'")return opening?'``':"''"
 if(c===',')return','
 if(c===';'||c===':'||c==='—'||c==='–'||c==='-')return':'
 if(SENT.includes(c))return'.'
 if(c==='$'||c==='£'||c==='€')return'$'
 if(c==='#')return'#'
 return'NFP'}
type Piece={text:string,start:number,punct:boolean,opening:boolean}
function splitChunk(chunk:string,at:number,known:(w:string)=>boolean):Piece[]{
 const head:Piece[]=[],tail:Piece[]=[]
 let s=0,e=chunk.length
 // Leading quotes and brackets ('em and 'tis stay words when the dictionary has them).
 while(s<e){const c=chunk[s];if(OPEN_B.includes(c)||OPEN_Q.includes(c)&&!(c==="'"&&known(chunk.slice(s,e).replace(/[^\p{L}']+$/u,'')))||c==='¿'||c==='¡'||(c==='—'||c==='–')){head.push({text:c,start:at+s,punct:true,opening:true});s++}else break}
 // Currency before a number.
 if(s<e&&'$£€'.includes(chunk[s])&&/[0-9.]/.test(chunk[s+1]||'')){head.push({text:chunk[s],start:at+s,punct:true,opening:true});s++}
 // Trailing punctuation, quotes and brackets.
 while(e>s){
  const c=chunk[e-1],rest=chunk.slice(s,e)
  if(c==='.'&&(known(rest)||/^(?:\p{L}\.){2,}$/u.test(rest)||/^\p{L}{1,2}\.(?:\p{L}{1,2}\.)+$/u.test(rest))){break}
  if(c==="'"&&/s'$/.test(rest)&&!head.some(p=>p.text==="'"))break
  if(SENT.includes(c)){let b=e-1;while(b>s&&SENT.includes(chunk[b-1]))b--;tail.unshift({text:chunk.slice(b,e),start:at+b,punct:true,opening:false});e=b;continue}
  if(CLAUSE.includes(c)||CLOSE_B.includes(c)||CLOSE_Q.includes(c)||c==='—'||c==='–'||c==='-'&&e-1>s&&!/\p{L}/u.test(chunk[e-2])){tail.unshift({text:c,start:at+e-1,punct:true,opening:false});e--;continue}
  break}
 // Inside: a long dash or an ellipsis between two words parts them.
 const mid:Piece[]=[],core=chunk.slice(s,e)
 let last=0
 const re=/—|–|\.{3,}|…/g;let m:RegExpExecArray|null
 while((m=re.exec(core))){if(m.index>last)mid.push({text:core.slice(last,m.index),start:at+s+last,punct:false,opening:false});mid.push({text:m[0],start:at+s+m.index,punct:true,opening:false});last=m.index+m[0].length}
 if(last<core.length)mid.push({text:core.slice(last),start:at+s+last,punct:false,opening:false})
 return[...head,...mid,...tail]}

// ---- The grammar a word has, as far as its neighbours tell ---------------------------------------
// Only where the dictionary has two pronunciations: a verb after "to", "will", "they"…, or before
// "the", "his"…; a noun after "a", "the", "his", "of"…; an adjective after "very", "so"…; the past
// after "he", "she", a name (novels tell what happened), the participle after "have", "was"….
const W=(s:string)=>new Set(s.split(' '))
const TO_VERB=W("to will would shall should can could may might must do does did don't doesn't didn't won't wouldn't can't cannot couldn't shouldn't mustn't let's please")
const PAST_SUBJ=W('i you we they he she it who which')
const HAVE=W("have has had having 've 'd")
const BE=W("be been being is are was were am 's 're 'm get got gets become became seems seemed looked felt")
const NOUN_CUE=W('a an the this that these those my your his her its our their some any no every each another whose of in on at for with from by into')
const ADJ_CUE=W('very so too quite rather more most less least as how')
const OBJECT_CUE=W('the a an his her their my your our its him them me us this these those')
function guessTag(word:string,prev:string|undefined,prevCap:boolean,next:string|undefined):string{
 if(prev!==undefined){
  if(TO_VERB.has(prev))return'VB'
  if(HAVE.has(prev))return'VBN'
  // ("is close", "was approximate": an adjective; "was closed", "is read": a participle.)
  if(BE.has(prev))return/(?:ed|en)$/i.test(word)?'VBN':'JJ'
  if(PAST_SUBJ.has(prev)||prevCap)return'VBD'
  if(NOUN_CUE.has(prev))return'NN'
  if(ADJ_CUE.has(prev))return'JJ'}
 if(next!==undefined&&OBJECT_CUE.has(next))return'VB'
 return''}

export type Word={start:number,end:number,ps:[number,number]}
export type Phonemized={phonemes:string,words:Word[]}

export class G2P{
 private lex:Lex
 constructor(lexicon:Lexicon,public british=false,private fallback:Fallback|null=null){this.lex=new Lex(lexicon,british)}
 /** The words of a text as misaki would get them from spaCy: text, tag, the space after. */
 tokenize(text:string):Tok[]{
  const out:Tok[]=[],known=(w:string)=>this.lex.golds.has(w)||this.lex.golds.has(w.toLowerCase())
  const re=/\S+/g;let m:RegExpExecArray|null,sentenceStart=true
  while((m=re.exec(text))){
   const pieces=splitChunk(m[0],m.index,known),wsAfter=m.index+m[0].length<text.length?' ':''
   pieces.forEach((p,i)=>{
    const ws=i===pieces.length-1?wsAfter:'',end=p.start+p.text.length
    if(p.punct){out.push(tok(p.text,punctTag(p.text,p.opening),ws,p.start,end));if(SENT.includes(p.text[0]))sentenceStart=true;return}
    const t=tok(p.text,/[0-9]/.test(p.text)?'CD':'',ws,p.start,end)
    if(!t.tag){
     const lw=p.text.toLowerCase()
     if(lw==='a'||lw==='an'||lw==='the'||lw==='this'||lw==='that'||lw==='these'||lw==='those')t.tag='DT'
     else if(p.text==='I')t.tag='PRP'
     else if(lw==='to')t.tag='TO'
     else if(!sentenceStart&&/^\p{Lu}/u.test(p.text)&&p.text!==p.text.toUpperCase())t.tag='NNP'}
    out.push(t);sentenceStart=false})}
  // Verb or noun, from the neighbours (for the words whose pronunciation depends on it).
  for(let i=0;i<out.length;i++){
   const t=out[i];if(t.tag||!/^\p{L}/u.test(t.text))continue
   const g=this.lex.golds.get(t.text)??this.lex.golds.get(t.text.toLowerCase())??this.lex.golds.get(t.text.replace(/(?:'s|s|es|ies|d|ed|ing)$/,''))
   if(!g||typeof g==='string')continue
   const p=out[i-1],n=out[i+1],word=(x?:Tok)=>x&&/^[\p{L}']/u.test(x.text)?x.text.toLowerCase():undefined
   t.tag=guessTag(t.text,word(p),!!p&&p.tag==='NNP',word(n))}
  return out}
 private static subtokenize(word:string):string[]{
  return word.match(/^['‘’]+|\p{Lu}(?=\p{Lu}\p{Ll})|(?:^-)?(?:\d?[,.]?\d)+|[-_]+|['‘’]{2,}|\p{L}*?(?:['‘’]\p{L})*?\p{Ll}(?=\p{Lu})|\p{L}+(?:['‘’]\p{L})*|[^-_\p{L}'‘’\d]|['‘’]+$/gu)||[]}
 private static merge(ts:Tok[],unk?:string):Tok{
  const stress=new Set(ts.map(t=>t.stress).filter(s=>s!=null)),currency=ts.map(t=>t.currency).filter(Boolean) as string[]
  let phonemes:string|null=null
  if(unk!==undefined){phonemes='';for(const t of ts){if(t.prespace&&phonemes&&!/\s$/.test(phonemes)&&t.phonemes)phonemes+=' ';phonemes+=t.phonemes==null?unk:t.phonemes}}
  const weight=(t:Tok)=>[...t.text].reduce((n,c)=>n+(c===c.toLowerCase()?1:2),0)
  return{text:ts.slice(0,-1).map(t=>t.text+t.ws).join('')+ts[ts.length-1].text,tag:ts.reduce((a,b)=>weight(b)>weight(a)?b:a).tag,ws:ts[ts.length-1].ws,
   start:ts[0].start,end:ts[ts.length-1].end,isHead:ts[0].isHead,alias:null,phonemes,stress:stress.size===1?[...stress][0] as number:null,
   currency:currency.length?currency.sort().reverse()[0]:null,numFlags:[...new Set(ts.flatMap(t=>[...t.numFlags]))].sort().join(''),prespace:ts[0].prespace,
   rating:ts.some(t=>t.rating==null)?null:Math.min(...ts.map(t=>t.rating as number))}}
 private static retokenize(tokens:Tok[]):(Tok|Tok[])[]{
  const words:(Tok|Tok[])[]=[];let currency:string|null=null
  tokens.forEach((token,i)=>{
   let ts:Tok[]
   if(token.alias==null&&token.phonemes==null){
    // (Each piece keeps its own place in the text.)
    let at=token.start;ts=G2P.subtokenize(token.text).map(text=>{const off=token.text.indexOf(text,at-token.start);const s=off<0?at:token.start+off;at=s+text.length;return{...token,text,ws:'',start:s,end:s+text.length}})
    if(!ts.length)ts=[{...token,ws:''}]}
   else ts=[token]
   ts[ts.length-1].ws=token.ws
   ts.forEach((t,j)=>{
    if(t.alias!=null||t.phonemes!=null){}
    else if(t.tag==='$'&&t.text in CURRENCIES){currency=t.text;t.phonemes='';t.rating=4}
    else if(t.tag===':'&&(t.text==='-'||t.text==='–')){t.phonemes='—';t.rating=3}
    else if(PUNCT_TAGS.has(t.tag)){t.phonemes=PUNCT_TAG_PHONEMES[t.tag]??[...t.text].filter(c=>PUNCTS.has(c)).join('');t.rating=4}
    else if(currency!=null){if(t.tag!=='CD')currency=null;else if(j+1===ts.length&&(i+1===tokens.length||tokens[i+1].tag!=='CD'))t.currency=currency}
    else if(0<j&&j<ts.length-1&&t.text==='2'&&/^\p{L}$/u.test(ts[j-1].text.slice(-1))&&/^\p{L}$/u.test(ts[j+1].text[0]))t.alias='to'
    const last=words[words.length-1]
    if(t.alias!=null||t.phonemes!=null)words.push(t)
    else if(Array.isArray(last)&&!last[last.length-1].ws){t.isHead=false;last.push(t)}
    else words.push(t.ws?t:[t])})})
  return words.map(w=>Array.isArray(w)&&w.length===1?w[0]:w)}
 private static context(ctx:Ctx,ps:string|null,t:Tok):Ctx{
  let vowel=ctx.futureVowel
  if(ps)for(const c of ps){if(NON_QUOTE_PUNCTS.has(c)){vowel=null;break}if(VOWELS.has(c)){vowel=true;break}if(CONSONANTS.has(c)){vowel=false;break}}
  return{futureVowel:vowel,futureTo:t.text==='to'||t.text==='To'||t.text==='TO'&&(t.tag==='TO'||t.tag==='IN')}}
 private static resolve(tokens:Tok[]){
  const text=tokens.slice(0,-1).map(t=>t.text+t.ws).join('')+tokens[tokens.length-1].text
  const kinds=new Set([...text].filter(c=>!SUBTOKEN_JUNKS.has(c)).map(c=>/\p{L}/u.test(c)?0:/[0-9]/.test(c)?1:2))
  const prespace=text.includes(' ')||text.includes('/')||kinds.size>1
  tokens.forEach((t,i)=>{
   if(t.phonemes==null){
    if(i===tokens.length-1&&NON_QUOTE_PUNCTS.has(t.text)){t.phonemes=t.text;t.rating=3}
    else if([...t.text].every(c=>SUBTOKEN_JUNKS.has(c))){t.phonemes='';t.rating=3}}
   else if(i>0)t.prespace=prespace})
  if(prespace)return
  let idx=tokens.map((t,i)=>[t.phonemes!.includes(PRIMARY)?1:0,stressWeight(t.phonemes),i] as [number,number,number]).filter(x=>tokens[x[2]].phonemes)
  if(idx.length===2&&tokens[idx[0][2]].text.length===1){const i=idx[1][2];tokens[i].phonemes=applyStress(tokens[i].phonemes,-0.5);return}
  if(idx.length<2||idx.reduce((n,x)=>n+x[0],0)<=Math.floor((idx.length+1)/2))return
  idx=idx.sort((a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2]).slice(0,Math.floor(idx.length/2))
  for(const[,,i]of idx)tokens[i].phonemes=applyStress(tokens[i].phonemes,-0.5)}
 private guess(t:Tok):[string|null,number|null]{
  if(!this.fallback)return[null,null]
  const ps=this.fallback(t.text,this.british)
  return ps?[ps,1]:[null,null]}
 /** The phonemes of a text, with where each word is in it (for following the reading). */
 phonemize(text:string,unk=''):Phonemized{
  const tokens=G2P.retokenize(this.tokenize(text))
  let ctx:Ctx={futureVowel:null,futureTo:false}
  for(let i=tokens.length-1;i>=0;i--){
   const w=tokens[i]
   if(!Array.isArray(w)){
    if(w.phonemes==null)[w.phonemes,w.rating]=this.lex.call({...w},ctx)
    if(w.phonemes==null)[w.phonemes,w.rating]=this.guess(w)
    ctx=G2P.context(ctx,w.phonemes,w);continue}
   let left=0,right=w.length,fallback=false
   while(left<right){
    const t=w.slice(left,right).some(x=>x.alias!=null||x.phonemes!=null)?null:G2P.merge(w.slice(left,right))
    const[ps,rating]=t?this.lex.call(t,ctx):[null,null]
    if(ps!=null){
     w[left].phonemes=ps;w[left].rating=rating
     for(const x of w.slice(left+1,right)){x.phonemes='';x.rating=rating}
     ctx=G2P.context(ctx,ps,t!);right=left;left=0}
    else if(left+1<right)left++
    else{
     right--
     const x=w[right]
     if(x.phonemes==null){
      if([...x.text].every(c=>SUBTOKEN_JUNKS.has(c))){x.phonemes='';x.rating=3}
      else if(this.fallback){fallback=true;break}}
     left=0}}
   if(fallback){const t=G2P.merge(w);[w[0].phonemes,w[0].rating]=this.guess(t);for(let j=1;j<w.length;j++){w[j].phonemes='';w[j].rating=w[0].rating}}
   else G2P.resolve(w)}
  const words:Word[]=[];let phonemes=''
  for(const w of tokens){
   const t=Array.isArray(w)?G2P.merge(w,unk):w
   const p=t.phonemes??unk,s=phonemes.length
   phonemes+=p
   if(p&&/\p{L}|[0-9]/u.test(t.text))words.push({start:t.start,end:t.end,ps:[s,s+p.length]})
   phonemes+=t.ws}
  return{phonemes:phonemes.trimEnd(),words}}
}
