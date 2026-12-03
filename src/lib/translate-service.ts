// Chapter translation on the phone, from the app's page (the PC does it in electron/translate.cjs,
// with the same rules): Google Translate's public web endpoints, paragraphs in batches so each
// one comes back separately and the layout is kept.
// - A batch holds up to 50 KB of text and 150 paragraphs: a chapter usually goes in one request.
// - Three addresses answer the same request. A "too many requests" (429/503) goes on to the next
//   one; when all refuse, one more round 4 s later (or the time Google gives, up to 30 s), no
//   more: asking a refusing Google again and again only makes it refuse longer.
// - An address the phone's network cannot find (a DNS filter) while another one answers is left
//   aside for 10 minutes. The one that answered is used first afterwards.
// Errors: "rate-limited" (Google refuses) or "unreachable" (no address answers), then " — " and
// the result of each address, for the technical details (src/features/translate.tsx words them).
export const TR_HOSTS=[
 {url:'https://translate.googleapis.com/translate_a/t',client:'gtx'},
 {url:'https://translate.google.com/translate_a/t',client:'gtx'},
 {url:'https://clients5.google.com/translate_a/t',client:'dict-chrome-ex'}]
export const TR_WAITS=[4000]
const DOWN_FOR=10*60*1000
const cache=new Map<string,string>()
const down=new Map<number,number>() // address index -> left aside until (ms)
let preferred=0

export function trBatches(texts:string[],max=50000,items=150){const out:number[][]=[];let cur:number[]=[],size=0;texts.forEach((t,i)=>{const n=encodeURIComponent(t).length;if(cur.length&&(size+n>max||cur.length>=items)){out.push(cur);cur=[];size=0}cur.push(i);size+=n});if(cur.length)out.push(cur);return out}
function parse(json:any,count:number){const list=Array.isArray(json)?json:[json];const out=list.map((x:any)=>Array.isArray(x)?String(x[0]??''):String(x??''));if(out.length!==count)throw new Error('Unexpected translation answer');return out}
const fail=(code:string,details:string)=>Object.assign(new Error(code+(details?' — '+details:'')),{code,details})
const why=(e:any)=>String(e?.message||e)
// The network does not know the address (a DNS filter, an ISP).
const noAddress=(e:any)=>/resolve host|no address associated|enotfound|eai_again|err_name_not_resolved|name not resolved|getaddrinfo/i.test(why(e))

async function translateBatch(texts:string[],from:string,to:string,fetchImpl:typeof fetch,sleep:(ms:number)=>Promise<void>){
 const body=new URLSearchParams();for(const q of texts)body.append('q',q)
 const seen:string[]=[];let refused=false,retryAfter=0
 for(let round=0;round<=TR_WAITS.length;round++){
  let asked=0,answered=false;const lost:number[]=[]
  for(let k=0;k<TR_HOSTS.length;k++){
   const h=(preferred+k)%TR_HOSTS.length,host=TR_HOSTS[h],name=new URL(host.url).host
   if((down.get(h)||0)>Date.now())continue
   asked++
   try{
    const r=await fetchImpl(host.url+'?client='+host.client+'&sl='+encodeURIComponent(from)+'&tl='+encodeURIComponent(to)+'&format=html',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body:body.toString()})
    answered=true
    if(r.status===429||r.status===503){refused=true;const ra=Number(r.headers?.get?.('retry-after'));if(ra>0)retryAfter=Math.max(retryAfter,Math.min(ra*1000,30000));seen.push(name+' '+r.status)}
    else if(!r.ok)seen.push(name+' HTTP '+r.status)
    else{const out=parse(await r.json(),texts.length);preferred=h;return out}
   }catch(e:any){if(noAddress(e))lost.push(h);seen.push(name+' '+why(e).slice(0,120))}
  }
  // Not found while another address answers: this network blocks it, no use asking again soon.
  if(answered)for(const h of lost)down.set(h,Date.now()+DOWN_FOR)
  if(!asked){if(!seen.length)seen.push('every address was not found a moment ago');break}
  if(round>=TR_WAITS.length)break
  await sleep(Math.max(TR_WAITS[round],retryAfter))
 }
 throw fail(refused?'rate-limited':'unreachable',[...new Set(seen)].join(' · '))
}

export async function translateTexts({texts,to,from='auto'}:{texts:string[],to:string,from?:string},fetchImpl:typeof fetch=(u,o)=>fetch(u,o),sleep=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms))){
 const list=(texts||[]).map(x=>String(x||'')),target=String(to||'en').slice(0,10)
 const out=list.map(x=>x.trim()?cache.get(target+'\u0000'+x):x)
 const todo=list.map((_,i)=>i).filter(i=>out[i]===undefined)
 for(const group of trBatches(todo.map(i=>list[i]))){
  const idx=group.map(g=>todo[g]),res=await translateBatch(idx.map(i=>list[i]),from,target,fetchImpl,sleep)
  idx.forEach((i,k)=>{out[i]=res[k];cache.set(target+'\u0000'+list[i],res[k])})
 }
 if(cache.size>5000)for(const k of[...cache.keys()].slice(0,1000))cache.delete(k)
 return out as string[]
}
