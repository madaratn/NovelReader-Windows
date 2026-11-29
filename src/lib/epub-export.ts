// A novel as an EPUB file, for any e-reader: EPUB 3 (with the EPUB 2 table of contents too,
// for older readers), its cover, one page per chapter, the pictures inside the book.
// Chapters are cleaned to plain formatting and written as XHTML.
import{t}from'../i18n'

export type ExportChapter={title:string,html:string}
export type ExportPicture={type:string,data:Uint8Array}
export type ExportBook={id:string,title:string,author:string,language:string,rtl:boolean,description?:string,cover?:ExportPicture|null,chapters:ExportChapter[]}

const xml=(s:string)=>String(s??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
const EXT:Record<string,string>={'image/jpeg':'jpg','image/png':'png','image/gif':'gif','image/webp':'webp','image/svg+xml':'svg','image/avif':'avif','image/bmp':'bmp'}
const sniff=(b:Uint8Array):string=>b[0]===0xff&&b[1]===0xd8?'image/jpeg':b[0]===0x89&&b[1]===0x50?'image/png':b[0]===0x47&&b[1]===0x49?'image/gif':b[0]===0x52&&b[1]===0x49&&b[8]===0x57?'image/webp':b[4]===0x66&&b[5]===0x74&&b[8]===0x61?'image/avif':b[0]===0x42&&b[1]===0x4d?'image/bmp':''
export const pictureType=(type:string,data:Uint8Array)=>sniff(data)||(EXT[type]?type:'image/jpeg')
export function dataUrlBytes(url:string):ExportPicture|null{
 const m=/^data:([^;,]*)(;base64)?,(.*)$/s.exec(url);if(!m)return null
 try{const raw=m[2]?atob(m[3]):decodeURIComponent(m[3]),out=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i)&255;return{type:m[1]||'image/jpeg',data:out}}catch{return null}}
/** A stable identifier for the book: the same novel exported again is the same book for a reader. */
async function uuidOf(id:string){let h:Uint8Array
 try{h=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('novelreader:'+id)))}catch{const{sha256}=await import('./book-file');h=sha256(new TextEncoder().encode('novelreader:'+id))}
 const x=Array.from(h.slice(0,16),b=>b.toString(16).padStart(2,'0')).join('')
 return x.slice(0,8)+'-'+x.slice(8,12)+'-5'+x.slice(13,16)+'-'+((parseInt(x[16],16)&3)|8).toString(16)+x.slice(17,20)+'-'+x.slice(20,32)}

// Kept: words, their formatting, pictures, outside links. Written as XHTML (XML syntax).
const DROP='script,style,link,meta,iframe,frame,frameset,object,embed,applet,form,input,button,select,textarea,option,noscript,audio,video,source,track,canvas,template,base,head,title,svg,annotation-xml,maction,map,area,param,dialog,portal'
const ALLOWED=new Set(['p','br','hr','h1','h2','h3','h4','h5','h6','em','i','strong','b','u','s','del','ins','sub','sup','small','mark','span','div','blockquote','q','cite','pre','code','ul','ol','li','dl','dt','dd','table','thead','tbody','tfoot','tr','td','th','caption','figure','figcaption','img','a','ruby','rt','rp','section','article','aside','header','footer','abbr','center'])
const KEEP=new Set(['src','alt','title','dir','lang','colspan','rowspan','href','start'])
// Formulas (MathML) are kept, with what draws them.
const MATHML='http://www.w3.org/1998/Math/MathML'
const MATH_TAGS=new Set(['math','mi','mo','mn','ms','mtext','mspace','mrow','mfrac','msqrt','mroot','mstyle','merror','mpadded','mphantom','mfenced','menclose','msub','msup','msubsup','munder','mover','munderover','mmultiscripts','mprescripts','none','mtable','mtr','mtd','mlabeledtr','semantics','annotation'])
const MATH_ATTRS=new Set(['display','displaystyle','mathvariant','scriptlevel','stretchy','fence','separator','form','accent','accentunder','largeop','movablelimits','symmetric','lspace','rspace','minsize','maxsize','linethickness','columnalign','rowalign','columnspan','rowspan','notation','open','close','separators','depth','height','width','voffset','dir'])
function toXhtmlBody(html:string,picture:(src:string)=>string|null):{body:string,hasHeading:boolean}{
 const doc=new DOMParser().parseFromString('<body>'+html+'</body>','text/html'),body=doc.body
 body.querySelectorAll(DROP).forEach(n=>n.remove())
 for(const el of Array.from(body.querySelectorAll('*'))){
  const tag=el.localName
  if(el.namespaceURI===MATHML){if(!MATH_TAGS.has(tag)){el.replaceWith(...Array.from(el.childNodes));continue}for(const a of Array.from(el.attributes))if(!MATH_ATTRS.has(a.name.toLowerCase()))el.removeAttribute(a.name);continue}
  if(!ALLOWED.has(tag)){el.replaceWith(...Array.from(el.childNodes));continue}   // unknown tags: their content only
  for(const a of Array.from(el.attributes))if(!KEEP.has(a.name.toLowerCase()))el.removeAttribute(a.name)
  if(tag==='center'){const d=doc.createElement('div');d.append(...Array.from(el.childNodes));el.replaceWith(d)}
  if(tag==='img'){const p=picture(el.getAttribute('src')||'');if(p){el.setAttribute('src',p);el.setAttribute('alt',el.getAttribute('alt')||'')}else el.remove();continue}
  if(tag==='a'){const h=el.getAttribute('href')||'';if(!/^https?:\/\//i.test(h))el.removeAttribute('href')}else el.removeAttribute('href')
  if(tag!=='ol')el.removeAttribute('start')
  if(tag==='td'||tag==='th'){for(const n of['colspan','rowspan']){const v=el.getAttribute(n);if(v&&!/^\d{1,3}$/.test(v))el.removeAttribute(n)}}else{el.removeAttribute('colspan');el.removeAttribute('rowspan')}
  const d=el.getAttribute('dir');if(d&&!/^(rtl|ltr|auto)$/i.test(d))el.removeAttribute('dir')
 }
 // (Does the chapter start with its own title? Then no second one is added above it.)
 let first:Element|null=body.firstElementChild
 while(first&&!((first.textContent||'').trim()||first.querySelector('img')||first.localName==='img'))first=first.nextElementSibling
 while(first&&/^(div|section|article|header)$/.test(first.localName)&&first.firstElementChild)first=first.firstElementChild
 const hasHeading=!!first&&/^h[1-3]$/.test(first.localName)&&!!(first.textContent||'').trim()
 const s=new XMLSerializer().serializeToString(body)
 const inner=s.replace(/^<body[^>]*>/,'').replace(/<\/body>\s*$/,'').replace(/^<body[^>]*\/>$/,'')
 return{body:inner,hasHeading}}

const page=(o:{title:string,lang:string,rtl:boolean,body:string,css?:string})=>`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${xml(o.lang)}" lang="${xml(o.lang)}"${o.rtl?' dir="rtl"':''}>
<head><meta charset="UTF-8"/><title>${xml(o.title)}</title>${o.css?`<link rel="stylesheet" type="text/css" href="${o.css}"/>`:''}</head>
<body>${o.body}</body>
</html>`

const CSS=`body{margin:0 4%;line-height:1.6;text-align:start}
h1,h2,h3{line-height:1.3;margin:1.4em 0 .9em}
h1{font-size:1.45em;text-align:center}
p{margin:0 0 .9em}
img{max-width:100%;height:auto}
figure{margin:1em 0;text-align:center}
blockquote{margin:1em 1.5em;font-style:italic}
hr{border:0;text-align:center;margin:1.4em 0}
hr::after{content:"\\2042"}
.cover{margin:0;padding:0;text-align:center}
.cover img{max-height:100%}`

/** The EPUB file of a book. Pictures given as data: addresses are put inside; others are
 *  asked for (fetchPicture) and left out when they cannot be had. */
export async function buildEpub(book:ExportBook,o:{fetchPicture?:(url:string)=>Promise<ExportPicture|null>,onProgress?:(done:number,total:number)=>void,stillWanted?:()=>boolean}={}):Promise<Uint8Array>{
 const JSZip=(await import('jszip')).default
 const zip=new JSZip(),lang=(book.language||'en').toLowerCase(),rtl=!!book.rtl,uuid=await uuidOf(book.id)
 zip.file('mimetype','application/epub+zip',{compression:'STORE'})
 zip.file('META-INF/container.xml','<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
 // Pictures: each one once, whichever chapters show it.
 const pics=new Map<string,{name:string,type:string}|null>(),manifestPics:string[]=[]
 let picN=0
 const addPicture=(p:ExportPicture,name?:string)=>{const type=pictureType(p.type,p.data),file=(name||'i'+String(++picN).padStart(4,'0'))+'.'+(EXT[type]||'jpg');zip.file('OEBPS/images/'+file,p.data,{compression:'STORE'});return{name:file,type}}
 const want=new Set<string>()
 const total=book.chapters.length
 // First the addresses of the pictures, fetched before the pages are written.
 for(const c of book.chapters){if(!/<img\b/i.test(c.html))continue
  new DOMParser().parseFromString('<body>'+c.html+'</body>','text/html').querySelectorAll('img[src]').forEach(im=>want.add(im.getAttribute('src')||''))}
 for(const src of want){if(o.stillWanted&&!o.stillWanted())throw Error('cancelled')
  if(pics.has(src))continue
  let p:ExportPicture|null=null
  if(src.startsWith('data:'))p=dataUrlBytes(src)
  else if(/^(https?:|blob:)/i.test(src)&&o.fetchPicture)p=await o.fetchPicture(src).catch(()=>null)
  if(p&&p.data.length>0){const f=addPicture(p);pics.set(src,f);manifestPics.push(f.name)}else pics.set(src,null)}
 const coverFile=book.cover&&book.cover.data.length?addPicture(book.cover,'cover'):null
 // The chapters.
 const items:string[]=[],spine:string[]=[],navLis:string[]=[],ncxPoints:string[]=[]
 if(coverFile){zip.file('OEBPS/text/cover.xhtml',page({title:book.title,lang,rtl,css:'../style.css',body:`<div class="cover"><img src="../images/${coverFile.name}" alt="${xml(t('Cover'))}"/></div>`}))
  items.push('<item id="cover" href="text/cover.xhtml" media-type="application/xhtml+xml"/>');spine.push('<itemref idref="cover" linear="yes"/>')}
 for(let i=0;i<total;i++){if(o.stillWanted&&!o.stillWanted())throw Error('cancelled')
  const c=book.chapters[i],id='c'+String(i+1).padStart(4,'0'),title=String(c.title||t('Chapter {n}',{n:i+1}))
  const x=toXhtmlBody(c.html,src=>{const f=pics.get(src);return f?'../images/'+f.name:null})
  const head=x.hasHeading?'':`<h1>${xml(title)}</h1>`
  zip.file(`OEBPS/text/${id}.xhtml`,page({title,lang,rtl,css:'../style.css',body:head+x.body}))
  items.push(`<item id="${id}" href="text/${id}.xhtml" media-type="application/xhtml+xml"${/<math\b/.test(x.body)?' properties="mathml"':''}/>`);spine.push(`<itemref idref="${id}"/>`)
  navLis.push(`<li><a href="text/${id}.xhtml">${xml(title)}</a></li>`)
  ncxPoints.push(`<navPoint id="np${i+1}" playOrder="${i+1}"><navLabel><text>${xml(title)}</text></navLabel><content src="text/${id}.xhtml"/></navPoint>`)
  o.onProgress?.(i+1,total)
  if(i%25===24)await new Promise(r=>setTimeout(r,0))}           // (the screen keeps moving meanwhile)
 for(const name of manifestPics){const f=[...pics.values()].find(v=>v&&v.name===name)!;items.push(`<item id="img-${name.replace(/\W/g,'_')}" href="images/${name}" media-type="${f.type}"/>`)}
 if(coverFile)items.push(`<item id="cover-image" href="images/${coverFile.name}" media-type="${coverFile.type}" properties="cover-image"/>`)
 zip.file('OEBPS/style.css',CSS)
 zip.file('OEBPS/nav.xhtml',page({title:book.title,lang,rtl,body:`<nav epub:type="toc" id="toc"><h1>${xml(t('Contents'))}</h1><ol>${navLis.join('')}</ol></nav>`}))
 zip.file('OEBPS/toc.ncx',`<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="${xml(lang)}"><head><meta name="dtb:uid" content="urn:uuid:${uuid}"/><meta name="dtb:depth" content="1"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head>
<docTitle><text>${xml(book.title)}</text></docTitle>${book.author?`<docAuthor><text>${xml(book.author)}</text></docAuthor>`:''}<navMap>${ncxPoints.join('')}</navMap></ncx>`)
 const modified=new Date().toISOString().replace(/\.\d+Z$/,'Z')
 zip.file('OEBPS/content.opf',`<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${xml(lang)}"${rtl?' dir="rtl"':''}>
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">urn:uuid:${uuid}</dc:identifier>
<dc:title>${xml(book.title)}</dc:title>
${book.author?`<dc:creator>${xml(book.author)}</dc:creator>\n`:''}<dc:language>${xml(lang)}</dc:language>
${book.description?`<dc:description>${xml(book.description)}</dc:description>\n`:''}<meta property="dcterms:modified">${modified}</meta>
${coverFile?'<meta name="cover" content="cover-image"/>\n':''}</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
<item id="css" href="style.css" media-type="text/css"/>
${items.join('\n')}
</manifest>
<spine toc="ncx"${rtl?' page-progression-direction="rtl"':''}>
${spine.join('\n')}
</spine>
</package>`)
 return zip.generateAsync({type:'uint8array',mimeType:'application/epub+zip',compression:'DEFLATE',compressionOptions:{level:6}})}

/** A file name from a title (no characters a file system refuses). */
export const epubName=(title:string)=>(String(title||'').replace(/[\\/:*?"<>|\u0000-\u001f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,120)||'book')+'.epub'
