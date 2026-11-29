import React,{useEffect,useRef,useState}from'react'
import{t,plural}from'../i18n'
import{Icon}from'../ui/common'
import{chapterPlainText}from'./reader'
import{foldText,foldQuery,findAll,snippet}from'../lib/text-search'

// ---- Searching the text of a whole novel ----------------------------------------------------
// In the chapters on this device (downloaded, or a book from a file): every match, a few words
// around it, and a tap opens the chapter on that very match (the reader's Find bar counts the
// same way: lib/text-search.ts, the chapter's title first, as the reader shows it above).
const texts=new Map<string,string>()   // the words of the last novel searched (so a new search is quick)
let textsOf=''
async function chapterWords(novelId:string,path:string):Promise<string>{
 if(textsOf!==novelId){texts.clear();textsOf=novelId}
 const k=path,have=texts.get(k);if(have!==undefined)return have
 const html=await (window as any).novelReader?.offlineGet?.(novelId,path).catch(()=>null)
 const words=html?chapterPlainText(String(html)):'';texts.set(k,words);return words}
type Snip={before:string,hit:string,after:string,n:number}
type Hit={i:number,title:string,count:number,snips:Snip[]}
const pathOf=(c:any)=>String(c?.path||c?.url||'')

export function NovelSearch({novel,offline,local,onOpen,onClose,initialQuery}:{novel:any,offline:Set<string>,local:boolean,onOpen:(c:any,i:number,at:{q:string,n:number})=>void,onClose:()=>void,initialQuery?:string}){
 const chapters:any[]=novel.chapters||[]
 const[q,setQ]=useState(()=>initialQuery||sessionStorage.getItem('novelSearch:'+novel.id)||''),[hits,setHits]=useState<Hit[]|null>(null),[prog,setProg]=useState<{done:number,total:number}|null>(null),[asked,setAsked]=useState('')
 const token=useRef(0),input=useRef<HTMLInputElement>(null)
 useEffect(()=>{input.current?.focus();input.current?.select();if(q.trim())run();return()=>{token.current++}},[])
 const titleOf=(c:any,i:number)=>String(c.name||c.title||t('Chapter {n}',{n:i+1}))
 const run=async()=>{
  const needle=foldQuery(q);if(needle.length<2)return
  const me=++token.current,live=()=>me===token.current
  try{sessionStorage.setItem('novelSearch:'+novel.id,q)}catch{}
  const list=chapters.map((c,i)=>({c,i})).filter(x=>offline.has(pathOf(x.c)))
  const found:Hit[]=[];setHits([]);setAsked(q.trim());setProg({done:0,total:list.length})
  for(let k=0;k<list.length;k++){if(!live())return
   const{c,i}=list[k],title=titleOf(c,i),words=await chapterWords(novel.id,pathOf(c))
   const before=findAll(foldText(title),needle).length,ms=findAll(foldText(words),needle,500)
   if(ms.length)found.push({i,title,count:ms.length,snips:ms.slice(0,3).map(([a,b],j)=>{const[x,y,z]=snippet(words,a,b);return{before:x,hit:y,after:z,n:before+j}})})
   if(k%12===11||k===list.length-1){if(!live())return;setHits([...found]);setProg({done:k+1,total:list.length});await new Promise(r=>setTimeout(r,0))}}
  if(live()){setHits([...found]);setProg(null)}}
 const total=hits?hits.reduce((a,h)=>a+h.count,0):0,missing=chapters.length-offline.size
 return <section className="novelsearch" aria-label={t('Search the text')}>
  <form className="novelsearch-form" role="search" onSubmit={e=>{e.preventDefault();run()}}>
   <div className="searchbar"><input ref={input} value={q} onChange={e=>setQ(e.target.value)} placeholder={t('A name, a place, a sentence…')} aria-label={t('Search the text of the novel')} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();onClose()}}}/></div>
   <button type="submit" className="primary" disabled={foldQuery(q).length<2}>{t('Search')}</button>
   <button type="button" onClick={onClose}>{t('Back to the chapters')}</button>
  </form>
  <small className="novelsearch-scope">{local||missing<=0?plural(chapters.length,'In the only chapter of this book.','In all {n} chapters of this book.'):offline.size?t('In the {have} downloaded chapters of {total}: download the others to search them too.',{have:offline.size,total:chapters.length}):t('Only downloaded chapters can be searched: download some first.')}</small>
  {prog&&<p className="novelsearch-status" role="status"><span className="spinner" aria-hidden="true"/>{t('Searching… {done} / {total} chapters',{done:prog.done,total:prog.total})}<button className="linkbtn" onClick={()=>{token.current++;setProg(null)}}>{t('Stop')}</button></p>}
  {hits&&!prog&&<p className="novelsearch-status" role="status">{total?t('“{q}”: {n} in {c}',{q:asked,n:plural(total,'{n} match','{n} matches'),c:plural(hits.length,'{n} chapter','{n} chapters')}):t('“{q}” is not in these chapters.',{q:asked})}</p>}
  {hits&&hits.length>0&&<ol className="novelsearch-results">{hits.map(h=><li key={h.i}>
   <div className="novelsearch-ch"><b>{h.title}</b><small>{t('Ch. {n}',{n:h.i+1})}{h.count>h.snips.length?' · '+plural(h.count,'{n} match','{n} matches'):''}</small></div>
   {h.snips.map(s=><button key={s.n} className="novelsearch-snip" onClick={()=>onOpen(chapters[h.i],h.i,{q:asked,n:s.n})}><span>{s.before}<mark>{s.hit}</mark>{s.after}</span><Icon name="book" inline/></button>)}
  </li>)}</ol>}
 </section>}
