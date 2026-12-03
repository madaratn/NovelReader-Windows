// Chapter translation on the phone, from the app's page (the PC does it in electron/translate.cjs,
// with the same rules): Google Translate's public web endpoints, paragraphs in batches so each
// one comes back separately and the layout is kept.
// - A batch holds up to 50 KB of text and 150 paragraphs: a chapter usually goes in one request.
// - "Too many requests" (429): tried again after 2, 6 and 15 s (or the time Google gives, up to
//   30 s), alternating with the second address Google uses for its Chrome extension; the one
//   that answered is kept. Still refused: the error says "rate-limited".
export const TR_HOSTS=[{url:'https://translate.googleapis.com/translate_a/t',client:'gtx'},{url:'https://clients5.google.com/translate_a/t',client:'dict-chrome-ex'}]
export const TR_WAITS=[2000,6000,15000]
const cache=new Map<string,string>()
let preferred=0

export function trBatches(texts:string[],max=50000,items=150){const out:number[][]=[];let cur:number[]=[],size=0;texts.forEach((t,i)=>{const n=encodeURIComponent(t).length;if(cur.length&&(size+n>max||cur.length>=items)){out.push(cur);cur=[];size=0}cur.push(i);size+=n});if(cur.length)out.push(cur);return out}
function parse(json:any,count:number){const list=Array.isArray(json)?json:[json];const out=list.map((x:any)=>Array.isArray(x)?String(x[0]??''):String(x??''));if(out.length!==count)throw new Error('Unexpected translation answer');return out}
const limited=(wait:number)=>Object.assign(new Error('rate-limited'),{code:'rate-limited',wait})

async function batch(texts:string[],from:string,to:string,fetchImpl:typeof fetch,sleep:(ms:number)=>Promise<void>){
 const body=new URLSearchParams();for(const q of texts)body.append('q',q)
 let last:any
 for(let attempt=0;attempt<=TR_WAITS.length;attempt++){
  const h=(preferred+attempt)%TR_HOSTS.length,host=TR_HOSTS[h]
  try{
   const r=await fetchImpl(host.url+'?client='+host.client+'&sl='+encodeURIComponent(from)+'&tl='+encodeURIComponent(to)+'&format=html',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body:body.toString()})
   if(r.status===429||r.status===503){const ra=Number(r.headers.get('retry-after'));last=limited(ra>0?Math.min(ra*1000,30000):0)}
   else if(!r.ok)last=new Error('HTTP '+r.status)
   else{const out=parse(await r.json(),texts.length);preferred=h;return out}
  }catch(e){last=e}
  if(attempt<TR_WAITS.length)await sleep(Math.max(TR_WAITS[attempt],last?.wait||0))
 }
 throw last
}
export async function translateTexts({texts,to,from='auto'}:{texts:string[],to:string,from?:string},fetchImpl:typeof fetch=(u,o)=>fetch(u,o),sleep=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms))){
 const list=(texts||[]).map(x=>String(x||'')),target=String(to||'en').slice(0,10),out=list.map(x=>x.trim()?cache.get(target+'\u0000'+x):x)
 const todo=list.map((_,i)=>i).filter(i=>out[i]===undefined)
 for(const group of trBatches(todo.map(i=>list[i]))){
  const idx=group.map(g=>todo[g]),res=await batch(idx.map(i=>list[i]),from,target,fetchImpl,sleep)
  idx.forEach((i,k)=>{out[i]=res[k];cache.set(target+'\u0000'+list[i],res[k])})
 }
 if(cache.size>5000)for(const k of[...cache.keys()].slice(0,1000))cache.delete(k)
 return out as string[]
}
