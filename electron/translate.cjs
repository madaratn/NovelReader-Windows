// Chapter translation through Google Translate's public web endpoints (the ones its browser
// extensions use). Paragraphs are sent in batches (several q= per request) so each one comes
// back separately and the layout is kept. The phone does the same (src/lib/translate-service.ts).
// - Fewer requests (0.61): a batch holds up to 50 KB of text and 150 paragraphs, so a chapter
//   usually goes in one request (tested up to 40,000 characters, 209 paragraphs), where it took
//   3 to 8 before.
// - Google answers "too many requests" (429) per connection. The request is tried again after
//   2, 6 and 15 s (or the time Google gives, up to 30 s), alternating with the second address
//   Google uses for its Chrome extension. The address that answered is kept for the next ones.
// - When Google still refuses, the error says "rate-limited" (the reader explains it, and tries
//   again a minute later).
const HOSTS=[{url:'https://translate.googleapis.com/translate_a/t',client:'gtx'},{url:'https://clients5.google.com/translate_a/t',client:'dict-chrome-ex'}]
const WAITS=[2000,6000,15000]
const cache=new Map() // `${to}\u0000${text}` -> translation (kept for this run)
let preferred=0

function batches(texts,max=50000,items=150){const out=[];let cur=[],size=0;texts.forEach((t,i)=>{const n=encodeURIComponent(t).length;if(cur.length&&(size+n>max||cur.length>=items)){out.push(cur);cur=[];size=0}cur.push(i);size+=n});if(cur.length)out.push(cur);return out}
function parse(json,count){
 // Answers look like ["a","b"] or [["a","en"],["b","en"]], or a single string for one q.
 const list=Array.isArray(json)?json:[json]
 const out=list.map(x=>Array.isArray(x)?String(x[0]??''):String(x??''))
 if(out.length!==count)throw new Error('Unexpected translation answer')
 return out
}
const limited=wait=>Object.assign(new Error('rate-limited'),{code:'rate-limited',wait})
// One batch: tried on each address in turn, with the waits between.
async function translateBatch(texts,from,to,fetchImpl,sleep){
 const body=new URLSearchParams();for(const q of texts)body.append('q',q)
 let last
 for(let attempt=0;attempt<=WAITS.length;attempt++){
  const h=(preferred+attempt)%HOSTS.length,host=HOSTS[h]
  try{
   const r=await fetchImpl(host.url+'?client='+host.client+'&sl='+encodeURIComponent(from)+'&tl='+encodeURIComponent(to)+'&format=html',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body:body.toString()})
   if(r.status===429||r.status===503){const ra=Number(r.headers?.get?.('retry-after'));last=limited(ra>0?Math.min(ra*1000,30000):0)}
   else if(!r.ok)last=new Error('HTTP '+r.status)
   else{const out=parse(await r.json(),texts.length);preferred=h;return out}
  }catch(e){last=e}
  if(attempt<WAITS.length)await sleep(Math.max(WAITS[attempt],last&&last.wait||0))
 }
 throw last
}
async function translate({texts,to,from='auto'},fetchImpl=globalThis.fetch,sleep=ms=>new Promise(r=>setTimeout(r,ms))){
 const list=(texts||[]).map(x=>String(x||''));const target=String(to||'en').slice(0,10)
 const result=list.map(x=>x.trim()?cache.get(target+'\u0000'+x):x)
 const todo=list.map((x,i)=>i).filter(i=>result[i]===undefined)
 for(const group of batches(todo.map(i=>list[i]))){
  const idx=group.map(g=>todo[g])
  const out=await translateBatch(idx.map(i=>list[i]),from,target,fetchImpl,sleep)
  idx.forEach((i,k)=>{result[i]=out[k];cache.set(target+'\u0000'+list[i],out[k])})
 }
 if(cache.size>5000)for(const k of [...cache.keys()].slice(0,1000))cache.delete(k)
 return result
}
module.exports={translate,batches,parse,HOSTS,WAITS}
