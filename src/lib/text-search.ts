// Searching words in a text the way a person means them: capitals, accents, Arabic short vowels
// and letter forms (أ إ آ ٱ → ا, ى → ي, ة → ه, the stretching ـ) and curly quotes set aside,
// spaces and line breaks taken as one. The folded text keeps, for each of its characters, where
// it came from in the original, so a match points back at the original words.
const cache=new Map<string,string>()
function fold1(ch:string):string{
 const c=ch.charCodeAt(0)
 if(ch.length===1&&c<128)return c>=65&&c<=90?String.fromCharCode(c+32):ch
 let f=cache.get(ch);if(f!==undefined)return f
 f=ch.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
  .replace(/ٱ/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/ـ/g,'')
  .replace(/[‘’ʼ′`´]/g,"'").replace(/[“”„«»″]/g,'"')
 cache.set(ch,f);return f}
export type Folded={text:string,map:number[],src:string}
/** The text ready to be searched, and for each of its characters its place in the original. */
export function foldText(s:string):Folded{
 let text='';const map:number[]=[];let space=false
 for(let i=0;i<s.length;){const cp=s.codePointAt(i)!,ch=cp>0xffff?String.fromCodePoint(cp):s[i],len=ch.length
  if(ch===' '||ch==='\n'||ch==='\t'||ch==='\r'||ch===' '||/\s/.test(ch)){if(!space&&text){text+=' ';map.push(i)}space=true;i+=len;continue}
  space=false;const f=fold1(ch);for(let k=0;k<f.length;k++){text+=f[k];map.push(i)}i+=len}
 if(text.endsWith(' ')){text=text.slice(0,-1);map.pop()}
 return{text,map,src:s}}
/** What the person typed, folded the same way. */
export const foldQuery=(q:string)=>foldText(String(q||'').trim()).text
/** Where the words are in the original text: [start, end) pairs, in order. */
export function findAll(f:Folded,needle:string,limit=2000):[number,number][]{
 const out:[number,number][]=[];if(!needle)return out
 let at=f.text.indexOf(needle)
 while(at>=0&&out.length<limit){out.push([f.map[at],originalEnd(f,at+needle.length-1)]);at=f.text.indexOf(needle,at+needle.length)}
 return out}
// (The end of a match: just after the original character of its last letter, with the accents or
// Arabic vowel marks written after it — they fold to nothing.)
function originalEnd(f:Folded,last:number){let e=f.map[last];e+=f.src.codePointAt(e)!>0xffff?2:1
 while(e<f.src.length){const ch=f.src[e];if(/\s/.test(ch)||fold1(ch)!=='')break;e++}
 return e}
/** A few words around a match, for a list of results: before, the words found, after. */
export function snippet(s:string,start:number,end:number,around=70):[string,string,string]{
 let a=Math.max(0,start-around),b=Math.min(s.length,end+around)
 if(a>0){const sp=s.indexOf(' ',a);if(sp>=0&&sp<start)a=sp+1}
 if(b<s.length){const sp=s.lastIndexOf(' ',b);if(sp>end)b=sp}
 const clean=(x:string)=>x.replace(/\s+/g,' ')
 return[(a>0?'…':'')+clean(s.slice(a,start)),clean(s.slice(start,end)),clean(s.slice(end,b))+(b<s.length?'…':'')]}
