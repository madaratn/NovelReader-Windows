// Chapter translation through Google Translate's public web endpoints (the ones its browser
// extensions use). Paragraphs are sent in batches (several q= per request) so each one comes
// back separately and the layout is kept. The phone does the same (src/lib/translate-service.ts),
// and translates by itself when Google refuses.
// - Fewer requests (0.61): a batch holds up to 50 KB of text and 150 paragraphs, so a chapter
//   usually goes in one request (tested up to 40,000 characters, 209 paragraphs).
// - Three addresses answer the same request (0.62). A "too many requests" (429/503) goes on to
//   the next one; when all refuse, one more round 4 s later (or the time Google gives, up to
//   30 s), no more: asking a refusing Google again and again only makes it refuse longer. The
//   address that answered is used first afterwards.
// - An address the network cannot find (a DNS filter, an ISP) while another one answers is left
//   aside for 10 minutes.
// - Errors say what happened, then the result of each address after " — " (the reader shows it
//   in the technical details): "rate-limited" (Google refuses; the reader tries again a minute
//   later) or "unreachable" (no address answers).
const HOSTS=[
 {url:'https://translate.googleapis.com/translate_a/t',client:'gtx'},
 {url:'https://translate.google.com/translate_a/t',client:'gtx'},
 {url:'https://clients5.google.com/translate_a/t',client:'dict-chrome-ex'}]
const WAITS=[4000]
const DOWN_FOR=10*60*1000
const cache=new Map() // `${to}\u0000${text}` -> translation (kept for this run)
const down=new Map() // address index -> left aside until (ms)
let preferred=0

function batches(texts,max=50000,items=150){const out=[];let cur=[],size=0;texts.forEach((t,i)=>{const n=encodeURIComponent(t).length;if(cur.length&&(size+n>max||cur.length>=items)){out.push(cur);cur=[];size=0}cur.push(i);size+=n});if(cur.length)out.push(cur);return out}
function parse(json,count){
 // Answers look like ["a","b"] or [["a","en"],["b","en"]], or a single string for one q.
 const list=Array.isArray(json)?json:[json]
 const out=list.map(x=>Array.isArray(x)?String(x[0]??''):String(x??''))
 if(out.length!==count)throw new Error('Unexpected translation answer')
 return out
}
const fail=(code,details)=>Object.assign(new Error(code+(details?' — '+details:'')),{code,details})
// Node's fetch says "fetch failed" and puts the reason (ENOTFOUND…) in e.cause.
const why=e=>[e&&e.message,e&&e.cause&&(e.cause.code||e.cause.message)].filter(Boolean).join(' ')||String(e)
const noAddress=e=>/enotfound|eai_again|err_name_not_resolved|resolve host|no address associated|name not resolved|getaddrinfo/i.test(why(e))
// One batch: each address in turn, up to two rounds.
async function translateBatch(texts,from,to,fetchImpl,sleep,now){
 const body=new URLSearchParams();for(const q of texts)body.append('q',q)
 const seen=[];let refused=false,retryAfter=0
 for(let round=0;round<=WAITS.length;round++){
  let asked=0,answered=false;const lost=[]
  for(let k=0;k<HOSTS.length;k++){
   const h=(preferred+k)%HOSTS.length,host=HOSTS[h],name=new URL(host.url).host
   if((down.get(h)||0)>now())continue
   asked++
   try{
    const r=await fetchImpl(host.url+'?client='+host.client+'&sl='+encodeURIComponent(from)+'&tl='+encodeURIComponent(to)+'&format=html',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body:body.toString()})
    answered=true
    if(r.status===429||r.status===503){refused=true;const ra=Number(r.headers?.get?.('retry-after'));if(ra>0)retryAfter=Math.max(retryAfter,Math.min(ra*1000,30000));seen.push(name+' '+r.status)}
    else if(!r.ok)seen.push(name+' HTTP '+r.status)
    else{const out=parse(await r.json(),texts.length);preferred=h;return out}
   }catch(e){if(noAddress(e))lost.push(h);seen.push(name+' '+why(e).slice(0,120))}
  }
  // Not found while another address answers: this network blocks it, no use asking again soon.
  if(answered)for(const h of lost)down.set(h,now()+DOWN_FOR)
  if(!asked){if(!seen.length)seen.push('every address was not found a moment ago');break}
  if(round>=WAITS.length)break
  await sleep(Math.max(WAITS[round],retryAfter))
 }
 throw fail(refused?'rate-limited':'unreachable',[...new Set(seen)].join(' · '))
}
async function translate({texts,to,from='auto'},fetchImpl=globalThis.fetch,sleep=ms=>new Promise(r=>setTimeout(r,ms)),now=Date.now){
 const list=(texts||[]).map(x=>String(x||''));const target=String(to||'en').slice(0,10)
 const result=list.map(x=>x.trim()?cache.get(target+'\u0000'+x):x)
 const todo=list.map((x,i)=>i).filter(i=>result[i]===undefined)
 for(const group of batches(todo.map(i=>list[i]))){
  const idx=group.map(g=>todo[g])
  const out=await translateBatch(idx.map(i=>list[i]),from,target,fetchImpl,sleep,now)
  idx.forEach((i,k)=>{result[i]=out[k];cache.set(target+'\u0000'+list[i],out[k])})
 }
 if(cache.size>5000)for(const k of [...cache.keys()].slice(0,1000))cache.delete(k)
 return result
}
const reset=()=>{cache.clear();down.clear();preferred=0}
module.exports={translate,batches,parse,HOSTS,WAITS,DOWN_FOR,reset}
