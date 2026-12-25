// Chapters made of pictures (manhwa, manhua, manga, webtoons). Sources give them as a page of
// <img> tags with little or no text: comicPages() tells them apart from a novel's chapter
// (where a picture or two sits among thousands of words) and lists the pictures in order.
import{isEnginePicture}from'./engine'

// Where sites put the real address of a picture that loads late (the src is then a
// placeholder). The first one found wins.
const ATTRS=['data-src','data-lazy-src','data-original','data-url','data-cfsrc','data-lazy','data-srcset','srcset','src']
const PLACEHOLDER_FILE=/(?:^|\/)(?:loading|lazy|blank|placeholder|spacer|pixel|1x1)[\w-]*\.(?:gif|png|svg|jpe?g|webp)(?:$|\?)/i
// (A tiny GIF or SVG written in the page is a placeholder; a real page kept offline is long.)
const placeholder=(u:string)=>/^data:image\/(gif|svg)/i.test(u)?u.length<400:PLACEHOLDER_FILE.test(u)
const ENTITY:Record<string,string>={amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' '}
const decode=(s:string)=>s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(m,e:string)=>e[0]==='#'?String.fromCodePoint(e[1].toLowerCase()==='x'?parseInt(e.slice(2),16):parseInt(e.slice(1),10)):ENTITY[e.toLowerCase()]??m)
const attr=(tag:string,name:string)=>{const m=new RegExp('\\s'+name+'\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\'>]+))','i').exec(tag);return m?decode((m[1]??m[2]??m[3]??'').trim()):''}
const lastOfSet=(v:string)=>{const parts=v.split(/\s*,\s*(?=\S+\s+\d|\S+$)/).map(p=>p.trim().split(/\s+/)[0]).filter(Boolean);return parts[parts.length-1]||''}

/** The pictures of a chapter made of pictures (absolute addresses, in order); null for a chapter of text. */
export function comicPages(html:string,base=''):string[]|null{
 const s=String(html||'');if(!/<img\b/i.test(s))return null
 const pics:string[]=[]
 for(const m of s.matchAll(/<img\b[^>]*>/gi)){
  const tag=m[0];let url=''
  for(const a of ATTRS){const v=attr(tag,a);if(!v)continue;const u=a.endsWith('srcset')?lastOfSet(v):v;if(u&&!placeholder(u)){url=u;break}}
  // (An icon or a smiley among the text is not a page.)
  const w=Number(attr(tag,'width'))||0,h=Number(attr(tag,'height'))||0
  if(!url||(w&&w<60)||(h&&h<60))continue
  // (Only web addresses and pictures written in the page: nothing else is ever shown.)
  if(!/^(https?:|data:image\/|blob:)/i.test(url)){try{const u=new URL(url,base||undefined);if(!/^https?:$/.test(u.protocol))continue;url=u.href}catch{continue}}
  pics.push(url)}
 if(!pics.length)return null
 // The words around them: a title, credits, "thanks for reading" — not a novel's chapter.
 const text=s.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi,'').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/\s+/g,'').length
 if(pics.length>=2)return text<=Math.max(160,pics.length*60)?pics:null
 // (One picture alone: a chapter of pictures only with no words around it but a title.)
 const words=s.replace(/<(script|style|h[1-6])\b[\s\S]*?<\/\1>/gi,'').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/\s+/g,'').length
 return words<=12?pics:null}

/** A chapter of pictures kept for reading offline: the pictures themselves, inside the page. */
export const comicHtml=(pics:string[])=>'<div class="nr-comic">'+pics.map(u=>'<img src="'+u.replace(/"/g,'&quot;')+'" alt="">').join('')+'</div>'

/** The site a source's pictures are asked for from (some only give them to their own pages). */
export function refererOf(source:any):string{try{return new URL(String(source?.site||'')).origin+'/'}catch{return''}}

// A chapter of pictures downloaded for offline reading keeps its pictures (asked for as the
// source's page would, 4 at a time, each tried 3 times); a chapter of text stays as it is.
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms))
const dataUrl=(type:string,bytes:Uint8Array)=>{let s='';for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode.apply(null,bytes.subarray(i,i+0x8000) as any);return'data:'+(type||'image/jpeg')+';base64,'+btoa(s)}
// (A picture the engine serves, for a manga source run by it, is asked by the page itself: the
// engine already asks the site as the source does.)
async function fromEngine(u:string){const r=await fetch(u);if(!r.ok)throw Error('HTTP '+r.status);const b=await r.blob();if(b.size>25*1024*1024)throw Error('This picture is too large.')
 return{type:/^image\//.test(b.type)&&b.type!=='image/svg+xml'?b.type:'image/jpeg',data:new Uint8Array(await b.arrayBuffer())}}
export async function keepPictures(html:string,source:any,stillWanted:()=>boolean=()=>true):Promise<string>{
 const pics=comicPages(html,String(source?.site||''));if(!pics)return html
 const api:any=(window as any).novelReader;if(!api?.comicImage&&!pics.some(isEnginePicture))return html
 const referer=refererOf(source),out:string[]=new Array(pics.length);let next=0
 const worker=async()=>{while(next<pics.length){if(!stillWanted())throw Error('Stopped')
  const i=next++,u=pics[i];if(u.startsWith('data:')){out[i]=u;continue}
  let err:any=null
  for(let k=0;k<3;k++){try{const r=isEnginePicture(u)?await fromEngine(u):await api.comicImage(u,referer);out[i]=dataUrl(String(r.type||''),r.data instanceof Uint8Array?r.data:new Uint8Array(r.data));err=null;break}catch(e){err=e;await sleep(400*(k+1))}}
  if(err)throw err}}
 await Promise.all([worker(),worker(),worker(),worker()])
 return comicHtml(out)}
