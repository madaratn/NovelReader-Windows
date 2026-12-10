// Settings › Sources: where the book sources' code stands (lib/book-pins.ts). Each new version of a
// source waits a few days unchanged before it runs here; this panel says so, and lists the
// sources waiting: new ones (not usable yet) and new versions (the previous one runs meanwhile).
import React,{useEffect}from'react'
import{t,plural,getLang}from'../i18n'
import type{Plugin}from'../lib/types'
import{timeAgo}from'../lib/util'
import{bookCodeState,bookPins,bookPinsFetchedAt,bookPinsKept,type BookCodeState}from'../lib/book-pins'

const day=(ms:number)=>new Date(ms).toLocaleDateString(getLang(),{day:'numeric',month:'long'})
const soon=(s:BookCodeState)=>!s.until||s.until<=Date.now()
// "address api.site.net" / "uses WebSocket" (scripts/book-pins.mjs), said for the person.
export const flagText=(f:string)=>{const a=/^address (.+)$/.exec(f),u=/^uses (.+)$/.exec(f);return a?t('reaches {host}',{host:a[1]}):u?t('uses {feature}',{feature:u[1]}):f}
// The badge of a source that cannot run yet (its row in Sources).
// (No date: the check has not seen this source yet.)
export const newSourceBadge=(s:BookCodeState)=>!s.until?t('Being checked'):soon(s)?t('Being checked, almost done'):t('Being checked until {date}',{date:day(s.until)})

export function BookCodePanel({plugins}:{plugins:Plugin[]}){
 useEffect(()=>{bookPins().catch(()=>{})},[])
 const pins=bookPinsKept(),got=bookPinsFetchedAt()
 const hold=pins?.hold||{normal:72,flagged:168}
 const waiting=plugins.map(p=>({p,s:bookCodeState(p.url,pins)})).filter(x=>x.s.state==='new'&&x.s.until||x.s.state==='update')
  .sort((a,b)=>(a.s.until||0)-(b.s.until||0))
 return <details className="panel book-code">
  <summary><b>{t('Checked code')}{waiting.length>0&&<> · {plural(waiting.length,'{n} source being checked','{n} sources being checked')}</>}</b>
   <small>{t('Each new version of a source’s code waits {normal} days unchanged before it runs here ({flagged} days when it reaches a new address): a bad version taken back in the meantime never runs.',{normal:Math.round(hold.normal/24),flagged:Math.round(hold.flagged/24)})}</small>
   <small className="book-code-state">{pins?t('List of checked versions received {when}.',{when:timeAgo(got)||t('just now')}):t('The list of checked versions has not arrived yet: the book sources wait for it.')}</small>
  </summary>
  {waiting.length>0?<ul className="book-code-list">{waiting.slice(0,60).map(({p,s})=><li key={p.id}>
   <b>{p.name}</b>
   <small>{s.state==='new'?(soon(s)?t('New source · usable soon'):t('New source · usable from {date}',{date:day(s.until!)})):(soon(s)?t('New version almost checked: the previous one runs meanwhile'):t('New version being checked until {date}: the previous one runs meanwhile',{date:day(s.until!)}))}
    {s.why?.length?<> · {s.why.map(flagText).join(', ')}</>:null}</small>
  </li>)}</ul>:pins&&<p className="book-code-none">{t('No source is waiting: every one runs its latest version.')}</p>}
 </details>
}
