// Books from files: EPUB (a zip of pages with a table of contents) and plain text (TXT).
// Everything happens on the device; nothing is sent anywhere.
//
// EPUB: the pages are read in the book's order (its "spine"), titled from its table of
// contents; a page holding several chapters is cut at their anchors, a chapter spread over
// several pages is put back together, and picture pages (manga) are gathered into chapters.
// Pictures go inside the chapters (data: addresses) so the book reads offline as it is.
// Only formatting is kept: no scripts, styles, frames or forms.
//
// TXT: the encoding is recognised (UTF-8/16, or the old Arabic, Western, Chinese, Japanese
// and Korean ones), chapters are found from their headings ("Chapter 12", "Chapitre 3",
// "الفصل الأول", "第十章"…) or, without any, cut into parts of about the same size.
import{t}from'../i18n'

export type BookChapter={title:string,html:string}
export type BookFile={format:'epub'|'txt',title:string,author:string,language:string,description:string,rtl:boolean,pagesRtl?:boolean,cover:{type:string,data:Uint8Array}|null,chapters:BookChapter[]}
export type BookErrorCode='drm'|'not-a-book'|'empty'|'too-large'
export class BookFileError extends Error{code:BookErrorCode;constructor(code:BookErrorCode,message:string){super(message);this.code=code}}
export const MAX_BOOK_BYTES=200*1024*1024

// ---- Text helpers ------------------------------------------------------------------------
export const escHtml=(s:string)=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
const count=(s:string,re:RegExp)=>(s.match(re)||[]).length
const RTL_CHARS=/[֐-ࣿיִ-﷿ﹰ-﻾]/g
const oneLine=(s:string,max=200)=>String(s||'').replace(/\s+/g,' ').trim().slice(0,max)
export function scripts(s:string){const x=s.slice(0,40000);return{rtl:count(x,RTL_CHARS),han:count(x,/[一-鿿㐀-䶿]/g),kana:count(x,/[぀-ヿ]/g),hangul:count(x,/[가-힯ᄀ-ᇿ]/g),latin:count(x,/[A-Za-zÀ-ɏ]/g)}}
export const isRtlText=(s:string)=>{const c=scripts(s);return c.rtl>0&&c.rtl>=c.latin+c.han+c.kana+c.hangul}
/** The language of a text, roughly (for the book's metadata and the reading voice). */
export function guessLanguage(s:string):string{
 const c=scripts(s),cjk=c.han+c.kana,max=Math.max(c.rtl,cjk,c.hangul,c.latin)
 if(!max)return 'en'
 if(c.rtl===max)return count(s.slice(0,40000),/[֐-׿]/g)>c.rtl/2?'he':/[پچژگی]/.test(s.slice(0,40000))&&!/[ةى]/.test(s.slice(0,40000))?'fa':'ar'
 if(c.hangul===max)return 'ko'
 if(cjk===max)return c.kana>c.han*0.05?'ja':'zh'
 const w=' '+s.slice(0,40000).toLowerCase().replace(/[^a-zà-ÿœ']+/g,' ')+' '
 const score=(words:string[])=>words.reduce((a,x)=>a+(w.split(' '+x+' ').length-1),0)
 const langs:[string,string[]][]=[['en',['the','and','of','to','was','he','she','you','that']],['fr',['le','la','les','et','est','une','il','elle','pas','des']],['es',['el','los','las','y','que','una','por','con','del']],['de',['der','die','und','das','nicht','ist','ein','ich','sie']],['pt',['os','não','uma','com','você','ele','ela','mas']],['it',['il','che','di','non','per','una','sono','gli']],['id',['yang','dan','itu','tidak','dengan','aku','dia','ini']]]
 let best='en',bs=0;for(const[l,ws]of langs){const sc=score(ws);if(sc>bs){bs=sc;best=l}}return best}

// ---- Plain text ----------------------------------------------------------------------------
// The most frequent characters of Chinese, Korean and Japanese: a text decoded with the wrong
// encoding of the same family is made of rare ones.
const ZH_COMMON='的一是不了人我在有他这這中大来來上个個国國到说說们們为為子和你地出道也时時年得就那要下以生会會自着著去之过過家学學对對可她里裡后後小么麼心多天而能好都然没沒'
const KO_COMMON='이다는에의가을고하지서한로기도리것으아사들나그수대인있시자일어전보정해게오만구우요주내면라거와부원조성'
const JA_COMMON='のにはをたがでてとしいるかなっれまもらすりくこよう'
const shareOf=(s:string,set:string,of:number)=>{let c=0;for(const ch of s)if(set.includes(ch))c++;return c/Math.max(1,of)}
/** The text of a TXT file, whatever its encoding. */
export function decodeText(bytes:Uint8Array):string{
 const b=bytes
 if(b[0]===0xef&&b[1]===0xbb&&b[2]===0xbf)return new TextDecoder('utf-8').decode(b.subarray(3))
 if(b[0]===0xff&&b[1]===0xfe)return new TextDecoder('utf-16le').decode(b.subarray(2))
 if(b[0]===0xfe&&b[1]===0xff)return new TextDecoder('utf-16be').decode(b.subarray(2))
 // UTF-16 without its mark: every other byte zero in a Latin text.
 const head=b.subarray(0,4000);let z0=0,z1=0;for(let i=0;i<head.length;i++)if(!head[i])(i%2?z1++:z0++)
 if(z1>head.length/4&&z0<head.length/50)return new TextDecoder('utf-16le').decode(b)
 if(z0>head.length/4&&z1<head.length/50)return new TextDecoder('utf-16be').decode(b)
 try{return new TextDecoder('utf-8',{fatal:true}).decode(b)}catch{}
 // An older encoding: the one whose letters make the most sense.
 let best='',bestScore=-Infinity
 for(const enc of['windows-1256','windows-1252','gb18030','big5','shift_jis','euc-kr']){
  let s='';try{s=new TextDecoder(enc).decode(b.subarray(0,400000))}catch{continue}
  const n=s.length||1,na=count(s,/[^\x00-\x7f]/g)||1,bad=count(s,/[�\u0080-\u009f]/g)
  const c=scripts(s),punct=count(s,/[‘-‟…–—«» ]/g)
  let score=-1
  if(enc==='windows-1256')score=c.rtl>c.latin*0.5?(c.rtl+punct)/na:-1
  else if(enc==='windows-1252')score=(count(s,/[À-ÿŒœŠšŸ]/g)+punct)/na
  else if(na/n>0.2){const cjkPunct=count(s,/[　-〿＀-￯]/g)
   score=enc==='shift_jis'?(c.kana*2+c.han+cjkPunct)/na+shareOf(s,JA_COMMON,c.kana):enc==='euc-kr'?(c.hangul+cjkPunct)/na+shareOf(s,KO_COMMON,c.hangul):(c.han+cjkPunct-c.kana-c.hangul)/na+shareOf(s,ZH_COMMON,c.han)}
  score-=bad*5/na
  if(score>bestScore){bestScore=score;best=enc}}
 return new TextDecoder(best||'windows-1252').decode(b)}

const NUM='(?:[0-9０-９]+|[ivxlcdm]+\\b)'
const EN_WORDS='(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?\\b'
const FR_WORDS='(?:premier|première|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingt|trente|quarante|cinquante|soixante|cent)(?:[- ](?:et[- ])?(?:un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix))?\\b'
const HEADINGS=[
 new RegExp(`^(?:chapter|chap\\.?|ch\\.)\\s*(?:${NUM}|${EN_WORDS})`,'i'),
 new RegExp(`^(?:chapitre|chap\\.)\\s*(?:${NUM}|${FR_WORDS})`,'i'),
 new RegExp(`^(?:cap[ií]tulo|kapitel|capitolo|bab|hoofdstuk|rozdział)\\s*${NUM}`,'i'),
 /^(?:prologue|prolog|prólogo|epilogue|épilogue|epílogo|interlude|afterword|postface|avant-propos|préface|preface)(?:[\s.:\-–—]|$)/i,
 /^(?:الفصل|الباب|فصل|البارت|المقدمة|الخاتمة)(?:\s|[:.\-–—]|$)/,
 /^第\s*[0-9０-９零〇一二三四五六七八九十百千两]+\s*[章回节節话話卷集部篇]/,
 /^제?\s*[0-9]+\s*[화장]/,
 /^(?:序章|楔子|序言|尾声|尾聲|後記|后记|番外)/,
]
export const isHeadingLine=(line:string)=>{const s=line.trim();return s.length>0&&s.length<=100&&HEADINGS.some(r=>r.test(s))}
const BREAK=/^\s*(?:[*~#=◇◆●○・•—–\-_]\s*){3,}$/

/** The chapters of a plain text (each one HTML: its title, then its paragraphs). */
export function txtChapters(text:string,bookTitle=''):BookChapter[]{
 const lines=String(text||'').replace(/\r\n?/g,'\n').replace(/\u0000/g,'').split('\n')
 const filled=lines.filter(l=>l.trim()).length||1,blank=lines.length-filled
 const blankMode=blank>=filled*0.25             // paragraphs set apart by empty lines (their lines are joined)
 const sc=scripts(lines.slice(0,3000).join('\n')),cjk=sc.han+sc.kana+sc.hangul>sc.latin+sc.rtl
 const rtl=sc.rtl>0&&sc.rtl>=sc.latin+sc.han+sc.kana+sc.hangul
 const joiner=cjk?'':' '
 const paras=(ls:string[])=>{const out:string[]=[];let cur:string[]=[]
  const flush=()=>{if(cur.length){const s=cur.join(joiner).trim();if(s)out.push('<p>'+escHtml(s)+'</p>');cur=[]}}
  for(const l of ls){const s=l.trim();if(!s){flush();continue}if(BREAK.test(s)){flush();out.push('<hr>');continue}cur.push(s);if(!blankMode)flush()}
  flush();return out.join('')}
 const size=(ls:string[])=>ls.join('').replace(/\s+/g,'').length
 let parts:{title:string,lines:string[]}[]=[]
 const heads:number[]=[];lines.forEach((l,i)=>{if(isHeadingLine(l))heads.push(i)})
 if(heads.length>=2){
  let lead=lines.slice(0,heads[0])
  heads.forEach((h,k)=>parts.push({title:oneLine(lines[h]),lines:lines.slice(h+1,k+1<heads.length?heads[k+1]:lines.length)}))
  // A table of contents at the start (headings one after the other, nothing between them):
  // kept with the opening text, which then makes a chapter of its own.
  let toc=0
  while(parts.length>1&&size(parts[0].lines)<3){const p=parts.shift()!;lead=[...lead,p.title,...p.lines];toc++}
  if(toc||size(lead)>=200)parts.unshift({title:t('Beginning'),lines:lead})
  else if(parts.length)parts[0].lines=[...lead.filter(l=>l.trim()),'',...parts[0].lines]
 }else{
  // No headings: parts of about the same length, cut between paragraphs.
  const max=cjk?9000:30000;let cur:string[]=[],len=0
  const push=()=>{if(cur.some(l=>l.trim()))parts.push({title:'',lines:cur});cur=[];len=0}
  for(const l of lines){cur.push(l);len+=l.length;if(len>=max&&!l.trim())push()}
  push()
  if(parts.length===1)parts[0].title=bookTitle||t('Part {n}',{n:1})
  else parts.forEach((p,i)=>p.title=t('Part {n}',{n:i+1}))
 }
 // (The reader shows the chapter's title above it: the text starts with its paragraphs.)
 return parts.map(p=>{const body=paras(p.lines)||'<p></p>';return{title:p.title,html:rtl?'<div dir="rtl">'+body+'</div>':body}})}

export function readTxt(bytes:Uint8Array,fileName:string):BookFile{
 const text=decodeText(bytes)
 if(!text.trim())throw new BookFileError('empty','This file has no text.')
 const title=oneLine(fileName.replace(/\.[^.]+$/,'').replace(/[_]+/g,' '))||t('Untitled')
 return{format:'txt',title,author:'',language:guessLanguage(text),description:'',rtl:isRtlText(text),cover:null,chapters:txtChapters(text,title)}}

// ---- EPUB ------------------------------------------------------------------------------------
const XHTML_TYPES=/^(application\/xhtml\+xml|text\/html|application\/x-dtbook\+xml)$/i
const IMAGE_EXT:Record<string,string>={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',gif:'image/gif',webp:'image/webp',svg:'image/svg+xml',avif:'image/avif',bmp:'image/bmp'}
const byLocal=(root:Document|Element,name:string)=>Array.from(root.getElementsByTagName('*')).filter(e=>e.localName===name)
const firstLocal=(root:Document|Element,name:string)=>byLocal(root,name)[0]||null
const dirOf=(p:string)=>{const i=p.lastIndexOf('/');return i<0?'':p.slice(0,i+1)}
/** A path inside the book, from a link written in one of its files. */
export function resolvePath(base:string,href:string):string{
 let h=String(href||'').split('#')[0].split('?')[0];try{h=decodeURIComponent(h)}catch{}
 if(/^[a-z][a-z0-9+.-]*:/i.test(h))return ''
 const parts=(h.startsWith('/')?h.slice(1):dirOf(base)+h).split('/'),out:string[]=[]
 for(const p of parts){if(p===''||p==='.')continue;if(p==='..')out.pop();else out.push(p)}
 return out.join('/')}
const fragOf=(href:string)=>{const i=String(href||'').indexOf('#');if(i<0)return '';try{return decodeURIComponent(href.slice(i+1))}catch{return href.slice(i+1)}}
const parseXml=(s:string,type:'application/xml'|'application/xhtml+xml'='application/xml')=>{
 const d=new DOMParser().parseFromString(s,type);return d.getElementsByTagName('parsererror').length?null:d}
const parsePage=(s:string)=>parseXml(s,'application/xhtml+xml')||new DOMParser().parseFromString(s,'text/html')

// What is kept of a page: its words and their formatting, its pictures, outside links.
const DROP='script,style,link,meta,iframe,frame,frameset,object,embed,applet,form,input,button,select,textarea,option,noscript,audio,video,source,track,canvas,template,base,head,title,svg,annotation-xml,maction,map,area,param,dialog,portal'
const KEEP_ATTRS=new Set(['src','alt','title','dir','lang','colspan','rowspan','href','start','reversed','type'])
// Formulas (MathML) keep what draws them.
const MATHML='http://www.w3.org/1998/Math/MathML'
const MATH_ATTRS=new Set(['display','displaystyle','mathvariant','scriptlevel','stretchy','fence','separator','form','accent','accentunder','largeop','movablelimits','symmetric','lspace','rspace','minsize','maxsize','linethickness','columnalign','rowalign','columnspan','rowspan','notation','open','close','separators','depth','height','width','voffset'])
function cleanTree(root:Element,picture:(src:string)=>string|null){
 // A cover drawn as SVG with its picture inside: kept as a picture.
 root.querySelectorAll('svg').forEach(svg=>{const im=Array.from(svg.getElementsByTagName('*')).find(e=>e.localName==='image');const href=im&&(im.getAttribute('href')||im.getAttributeNS('http://www.w3.org/1999/xlink','href')||im.getAttribute('xlink:href'))
  if(href){const img=root.ownerDocument.createElement('img');img.setAttribute('src',href);img.setAttribute('alt','');svg.replaceWith(img)}})
 root.querySelectorAll(DROP).forEach(n=>n.remove())
 for(const el of Array.from(root.querySelectorAll('*'))){
  const math=el.namespaceURI===MATHML
  for(const a of Array.from(el.attributes)){const n=a.name.toLowerCase();if(!(math?MATH_ATTRS.has(n)||n==='dir':KEEP_ATTRS.has(n)))el.removeAttribute(a.name)}
  if(el.localName==='img'){const p=picture(el.getAttribute('src')||'');if(p){el.setAttribute('src',p);if(!el.hasAttribute('alt'))el.setAttribute('alt','')}else el.remove();continue}
  if(el.localName==='a'){const h=el.getAttribute('href')||'';if(!/^https?:\/\//i.test(h))el.removeAttribute('href');else el.setAttribute('rel','noopener noreferrer nofollow')}
  else el.removeAttribute('href')
  if(el.localName!=='ol'&&el.localName!=='ul'){el.removeAttribute('start');el.removeAttribute('reversed');el.removeAttribute('type')}
 }}

type Unit={path:string,body:Element,entries:{frag:string,title:string}[],heading:string,docTitle:string,dir:string}
type Piece={title:string,heading:string,html:string,fromToc:boolean,pictures:number,text:number}

export async function readEpub(bytes:Uint8Array,fileName:string,onStep?:(done:number,total:number)=>void):Promise<BookFile>{
 const JSZip=(await import('jszip')).default
 let zip:any;try{zip=await JSZip.loadAsync(bytes)}catch{throw new BookFileError('not-a-book','This file is not an EPUB.')}
 const names:string[]=Object.keys(zip.files),lower=new Map(names.map(n=>[n.toLowerCase(),n]))
 const entry=(p:string)=>p?zip.file(p)||zip.file(lower.get(p.toLowerCase())||'\u0000'):null
 const text=async(p:string):Promise<string|null>=>{const f=entry(p);return f?f.async('string'):null}
 // Protected books (DRM) cannot be opened; fonts merely scrambled (a common trick) are no protection.
 const enc=await text('META-INF/encryption.xml')
 if(enc){const d=parseXml(enc);const algos=d?byLocal(d,'EncryptionMethod').map(e=>e.getAttribute('Algorithm')||''):[]
  const refs=d?byLocal(d,'CipherReference').map(e=>e.getAttribute('URI')||''):[]
  if(algos.some(a=>!/obfuscation|font/i.test(a))&&refs.some(r=>!/\.(otf|ttf|woff2?)$/i.test(r)))throw new BookFileError('drm','This EPUB is protected (DRM).')}
 const container=await text('META-INF/container.xml'),cdoc=container?parseXml(container):null
 const opfPath=(cdoc?byLocal(cdoc,'rootfile').map(r=>r.getAttribute('full-path')||'').find(p=>/\.opf$/i.test(p)):'')||names.find(n=>/\.opf$/i.test(n))||''
 const opfText=opfPath?await text(opfPath):null,opf=opfText?parseXml(opfText):null
 if(!opf)throw new BookFileError('not-a-book','This EPUB has no table of its pages.')
 const md=firstLocal(opf,'metadata')||opf.documentElement
 const dc=(n:string)=>byLocal(md,n).map(e=>oneLine(e.textContent||'',300)).filter(Boolean)
 const items=new Map<string,{path:string,type:string,props:string}>()
 for(const it of byLocal(opf,'item')){const id=it.getAttribute('id')||'',href=it.getAttribute('href')||'';if(!id||!href)continue
  items.set(id,{path:resolvePath(opfPath,href),type:(it.getAttribute('media-type')||'').toLowerCase(),props:it.getAttribute('properties')||''})}
 const spineEl=firstLocal(opf,'spine')
 const spine=byLocal(opf,'itemref').filter(r=>r.getAttribute('linear')!=='no').map(r=>items.get(r.getAttribute('idref')||'')).filter((x):x is {path:string,type:string,props:string}=>!!x&&(XHTML_TYPES.test(x.type)||/\.x?html?$/i.test(x.path)))
 if(!spine.length)throw new BookFileError('empty','This EPUB has no pages.')
 const title=dc('title')[0]||oneLine(fileName.replace(/\.[^.]+$/,'').replace(/_+/g,' '))||t('Untitled')
 const author=dc('creator').slice(0,4).join(', ')
 const description=oneLine((dc('description')[0]||'').replace(/<[^>]*>/g,' '),2000)
 // The cover: declared (EPUB 3 or 2), or an image called "cover".
 const coverId=byLocal(md,'meta').find(m=>(m.getAttribute('name')||'').toLowerCase()==='cover')?.getAttribute('content')||''
 const cover=[...items.values()].find(i=>/\bcover-image\b/.test(i.props))||(coverId?items.get(coverId):undefined)||[...items.entries()].find(([id,i])=>/^image\//.test(i.type)&&/cover/i.test(id+' '+i.path))?.[1]
 // The table of contents: EPUB 3 navigation page, or EPUB 2 NCX.
 const toc:{path:string,frag:string,title:string}[]=[]
 const nav=[...items.values()].find(i=>/\bnav\b/.test(i.props))
 if(nav){const s=await text(nav.path),d=s?parsePage(s):null
  if(d){const navs=byLocal(d,'nav'),tocNav=navs.find(n=>/\btoc\b/.test((n.getAttribute('epub:type')||n.getAttributeNS('http://www.idpf.org/2007/ops','type')||'')))||navs[0]
   if(tocNav)for(const a of byLocal(tocNav,'a')){const h=a.getAttribute('href')||'';const p=resolvePath(nav.path,h);if(p)toc.push({path:p,frag:fragOf(h),title:oneLine(a.textContent||'')})}}}
 if(!toc.length){const ncx=items.get(spineEl?.getAttribute('toc')||'')||[...items.values()].find(i=>i.type==='application/x-dtbncx+xml')
  const s=ncx?await text(ncx.path):null,d=s?parseXml(s):null
  if(d)for(const np of byLocal(d,'navPoint')){const label=firstLocal(np,'text')?.textContent||'',src=firstLocal(np,'content')?.getAttribute('src')||'';const p=resolvePath(ncx!.path,src);if(p)toc.push({path:p,frag:fragOf(src),title:oneLine(label)})}}
 // Pictures: read once, as data: addresses.
 const pics=new Map<string,string|null>()
 const loadPicture=async(path:string)=>{if(pics.has(path))return;const f=entry(path);if(!f){pics.set(path,null);return}
  const ext=(path.split('.').pop()||'').toLowerCase(),item=[...items.values()].find(i=>i.path===path)
  const type=item&&/^image\//.test(item.type)?item.type:IMAGE_EXT[ext]||'image/jpeg'
  pics.set(path,'data:'+type+';base64,'+await f.async('base64'))}
 // The pages, in reading order.
 const units:Unit[]=[]
 const coverPath=cover?.path||''
 for(let k=0;k<spine.length;k++){onStep?.(k,spine.length)
  const it=spine[k];if(nav&&it.path===nav.path)continue
  const s=await text(it.path);if(!s)continue
  const d=parsePage(s),body=(d as any).body||firstLocal(d,'body');if(!body)continue
  const srcs=[...byLocal(body,'img').map(e=>e.getAttribute('src')||''),...byLocal(body,'image').map(e=>e.getAttribute('href')||e.getAttributeNS('http://www.w3.org/1999/xlink','href')||'')].map(h=>resolvePath(it.path,h)).filter(Boolean)
  for(const p of srcs)await loadPicture(p)
  const words=(body.textContent||'').replace(/\s+/g,'')
  if(!words&&!srcs.length)continue
  if(!words&&srcs.length===1&&srcs[0]===coverPath&&!units.length)continue // (the cover page: the cover is shown anyway)
  const heading=oneLine(byLocal(body,'h1').concat(byLocal(body,'h2'),byLocal(body,'h3'))[0]?.textContent||'')
  const docTitle=oneLine(firstLocal(d,'title')?.textContent||'')
  const dir=((d.documentElement.getAttribute('dir')||body.getAttribute('dir')||'')).toLowerCase()
  units.push({path:it.path,body,entries:toc.filter(e=>e.path===it.path).map(e=>({frag:e.frag,title:e.title})),heading,docTitle,dir})}
 onStep?.(spine.length,spine.length)
 if(!units.length)throw new BookFileError('empty','This EPUB has no text.')
 // Each page cleaned (in an HTML document), pictures from the cache; cut at its chapters' anchors.
 const html=new DOMParser().parseFromString('<body></body>','text/html')
 const toHtml=(nodes:Node[],unit:Unit)=>{const box=html.createElement('div');for(const n of nodes)box.appendChild(html.importNode(n,true))
  cleanTree(box,src=>{const p=resolvePath(unit.path,src);return p?pics.get(p)||null:null})
  const pictures=box.querySelectorAll('img').length,words=(box.textContent||'').replace(/\s+/g,'').length
  return{html:box.innerHTML.trim(),pictures,text:words}}
 const pieces:Piece[]=[]
 for(const u of units){
  // Chapters marked by anchors in the page (flat or nested sections alike): each one runs from
  // its anchor to the next one, in reading order (a range of the page, cut where it must be).
  const found=u.entries.filter(e=>e.frag).map(e=>({title:e.title,el:u.body.querySelector('[id="'+CSS.escape(e.frag)+'"]')||u.body.querySelector('[name="'+CSS.escape(e.frag)+'"]')}))
  const seen=new Set<Element>(),anchors=found.filter((a):a is {title:string,el:Element}=>!!a.el&&!seen.has(a.el)&&!!seen.add(a.el))
   .sort((a,b)=>a.el.compareDocumentPosition(b.el)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1)
  const whole=u.entries.find(e=>!e.frag)
  if(anchors.length>=2||(anchors.length===1&&whole)){
   const doc=u.body.ownerDocument
   const part=(from:Element|null,to:Element|null)=>{const r=doc.createRange();if(from)r.setStartBefore(from);else r.setStart(u.body,0)
    if(to)r.setEndBefore(to);else r.setEnd(u.body,u.body.childNodes.length);return toHtml(Array.from(r.cloneContents().childNodes),u)}
   // (The table of contents also names the page itself: what comes before the first anchor is that chapter;
   // otherwise it goes with the first one.)
   if(whole){const lead=part(null,anchors[0].el);if(lead.html&&(lead.text>0||lead.pictures>0))pieces.push({title:whole.title,heading:'',...lead,fromToc:true})}
   anchors.forEach((a,k)=>{const h=part(k===0&&!whole?null:a.el,anchors[k+1]?.el||null);if(h.html)pieces.push({title:a.title,heading:'',...h,fromToc:true})})
  }else{const h=toHtml(Array.from(u.body.childNodes),u);if(h.html)pieces.push({title:(whole||u.entries[0])?.title||'',heading:(u.heading&&u.heading!==title?u.heading:'')||(u.docTitle&&u.docTitle!==title?u.docTitle:''),...h,fromToc:u.entries.length>0})}
 }
 // Chapters: an untitled page continues the chapter before it when the table of contents
 // describes the book; picture pages without a title gather (60 pictures at most).
 const tocDriven=toc.length>=2&&units.filter(u=>u.entries.length).length>=units.length*0.3
 const chapters:(BookChapter&{pictures:number,text:number,size:number})[]=[]
 for(const p of pieces){const prev=chapters[chapters.length-1],picOnly=p.pictures>0&&p.text<40
  const merge=prev&&!p.fromToc&&prev.size+p.html.length<40e6&&(tocDriven||(picOnly&&prev.pictures>0&&prev.text<40*Math.max(1,prev.pictures)&&prev.pictures+p.pictures<=60))
  if(merge){prev.html+=p.html;prev.pictures+=p.pictures;prev.text+=p.text;prev.size+=p.html.length;continue}
  const title=p.title||p.heading||(chapters.length?t('Section {n}',{n:chapters.length+1}):t('Beginning'))
  chapters.push({title:oneLine(title),html:p.html,pictures:p.pictures,text:p.text,size:p.html.length})}
 const language=(dc('language')[0]||'').toLowerCase().split(/[-_]/)[0]||guessLanguage(units.slice(0,6).map(u=>u.body.textContent||'').join(' '))
 // (Text written right to left is one thing; pages turned from right to left — manga, vertical Japanese — another.)
 const rtl=/^(ar|he|fa|ur|yi|ps|sd|ug|ku|dv)$/.test(language)||units.some(u=>u.dir==='rtl')||isRtlText(units.slice(0,6).map(u=>u.body.textContent||'').join(' '))
 const pagesRtl=(spineEl?.getAttribute('page-progression-direction')||'').toLowerCase()==='rtl'
 let coverOut:BookFile['cover']=null
 if(cover){const f=entry(cover.path);if(f){const ext=(cover.path.split('.').pop()||'').toLowerCase();coverOut={type:/^image\//.test(cover.type)?cover.type:IMAGE_EXT[ext]||'image/jpeg',data:await f.async('uint8array')}}}
 // (The reader shows the chapter's title above it: a first heading saying the same is left out.)
 const norm=(x:string)=>x.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu,'')
 const withoutTitle=(c:{title:string,html:string})=>{if(!/^\s*(<(div|section|header|article)\b[^>]*>\s*)*<h[1-3]\b/i.test(c.html))return c.html
  const box=html.createElement('div');box.innerHTML=c.html;let h:Element|null=box.firstElementChild
  while(h&&/^(div|section|header|article)$/.test(h.localName))h=h.firstElementChild
  if(!h||!/^h[1-3]$/.test(h.localName))return c.html
  const a=norm(h.textContent||''),b=norm(c.title);if(!a||!(a===b||(Math.min(a.length,b.length)>=4&&(a.includes(b)||b.includes(a)))))return c.html
  h.remove();return box.innerHTML.trim()||c.html}
 return{format:'epub',title,author,language,description,rtl,pagesRtl,cover:coverOut,
  chapters:chapters.map(c=>{const body=withoutTitle(c);return{title:c.title,html:rtl?'<div dir="rtl">'+body+'</div>':body}})}}

const isZip=(b:Uint8Array)=>b[0]===0x50&&b[1]===0x4b&&b[2]===0x03&&b[3]===0x04
/** A book from a file the person picked: EPUB or plain text. */
export async function readBookFile(fileName:string,bytes:Uint8Array,onStep?:(done:number,total:number)=>void):Promise<BookFile>{
 if(bytes.length>MAX_BOOK_BYTES)throw new BookFileError('too-large','This file is too large.')
 if(isZip(bytes))return readEpub(bytes,fileName,onStep)
 if(/\.(epub|kepub)$/i.test(fileName))throw new BookFileError('not-a-book','This file is not an EPUB.')
 // Zeros in a text are UTF-16 (one byte in two, for its Latin letters); anywhere else they mean
 // another kind of file (a PDF, a picture…).
 if(!(bytes[0]===0xff&&bytes[1]===0xfe)&&!(bytes[0]===0xfe&&bytes[1]===0xff)){
  const h=bytes.subarray(0,4096);let z0=0,z1=0;for(let i=0;i<h.length;i++)if(!h[i])(i%2?z1++:z0++)
  const utf16=(z1>h.length/4&&z0<h.length/50)||(z0>h.length/4&&z1<h.length/50)
  if(z0+z1>2&&!utf16)throw new BookFileError('not-a-book','This file is neither an EPUB nor a text.')}
 return readTxt(bytes,fileName)}

// SHA-256 written out, for a page without the browser's (the same result: the same book on every device).
const K=new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2])
export function sha256(data:Uint8Array):Uint8Array{
 const len=data.length,total=((len+9+63)>>6)<<6,buf=new Uint8Array(total);buf.set(data);buf[len]=0x80
 const dv=new DataView(buf.buffer);dv.setUint32(total-8,Math.floor(len/0x20000000));dv.setUint32(total-4,(len*8)>>>0)
 const h=new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]),w=new Uint32Array(64)
 const r=(x:number,n:number)=>(x>>>n)|(x<<(32-n))
 for(let o=0;o<total;o+=64){for(let i=0;i<16;i++)w[i]=dv.getUint32(o+i*4)
  for(let i=16;i<64;i++){const a=w[i-15],b=w[i-2];w[i]=(w[i-16]+(r(a,7)^r(a,18)^(a>>>3))+w[i-7]+(r(b,17)^r(b,19)^(b>>>10)))>>>0}
  let[a,b,c,d,e,f,g,k]=h
  for(let i=0;i<64;i++){const t1=(k+(r(e,6)^r(e,11)^r(e,25))+((e&f)^(~e&g))+K[i]+w[i])>>>0,t2=((r(a,2)^r(a,13)^r(a,22))+((a&b)^(a&c)^(b&c)))>>>0
   k=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0}
  h[0]+=a;h[1]+=b;h[2]+=c;h[3]+=d;h[4]+=e;h[5]+=f;h[6]+=g;h[7]+=k}
 const out=new Uint8Array(32),ov=new DataView(out.buffer);h.forEach((x,i)=>ov.setUint32(i*4,x));return out}
/** A short, stable name for a file's content: the same file gives the same book on every device. */
export async function fileKey(bytes:Uint8Array):Promise<string>{
 let d:Uint8Array;try{d=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes as Uint8Array<ArrayBuffer>))}catch{d=sha256(bytes)}
 return Array.from(d.slice(0,12),b=>b.toString(16).padStart(2,'0')).join('')}
