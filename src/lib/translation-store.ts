// Translated chapters kept on the device (IndexedDB): opening a chapter again, or the app again,
// does not ask Google again (it limits the requests of each connection). The 300 most recent
// translations are kept. Without IndexedDB, only this run remembers them.
const DB='nr-translations',STORE='chapters',KEEP=300
const memory=new Map<string,string>()
let dbp:Promise<IDBDatabase>|null=null
const db=()=>dbp||(dbp=new Promise((res,rej)=>{try{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>r.result.createObjectStore(STORE);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}catch(e){rej(e)}}))

// The chapter's HTML and the language: a short key (53-bit hash, cyrb53).
export function translationKey(to:string,html:string){
 let h1=0xdeadbeef,h2=0x41c6ce57
 for(let i=0;i<html.length;i++){const c=html.charCodeAt(i);h1=Math.imul(h1^c,2654435761);h2=Math.imul(h2^c,1597334677)}
 h1=Math.imul(h1^(h1>>>16),2246822507)^Math.imul(h2^(h2>>>13),3266489909);h2=Math.imul(h2^(h2>>>16),2246822507)^Math.imul(h1^(h1>>>13),3266489909)
 return to+'|'+html.length+'|'+(4294967296*(2097151&h2)+(h1>>>0)).toString(36)
}

export async function savedTranslation(key:string):Promise<string|null>{
 if(memory.has(key))return memory.get(key)!
 try{const d=await db();return await new Promise(res=>{const rq=d.transaction(STORE).objectStore(STORE).get(key);rq.onsuccess=()=>{const v=rq.result;if(v&&typeof v.html==='string'){memory.set(key,v.html);res(v.html)}else res(null)};rq.onerror=()=>res(null)})}
 catch{return null}
}

let puts=0
export async function saveTranslation(key:string,html:string){
 memory.set(key,html);if(memory.size>40)memory.delete(memory.keys().next().value!)
 try{
  const d=await db()
  await new Promise<void>(res=>{const tx=d.transaction(STORE,'readwrite');tx.objectStore(STORE).put({html,at:Date.now()},key);tx.oncomplete=()=>res();tx.onerror=()=>res();tx.onabort=()=>res()})
  if(++puts%10===1)await prune(d)
 }catch{}
}
// The oldest beyond KEEP go.
async function prune(d:IDBDatabase){
 const all:[IDBValidKey,number][]=await new Promise(res=>{const out:[IDBValidKey,number][]=[];const rq=d.transaction(STORE).objectStore(STORE).openCursor();rq.onsuccess=()=>{const c=rq.result;if(c){out.push([c.key,Number(c.value?.at)||0]);c.continue()}else res(out)};rq.onerror=()=>res(out)})
 if(all.length<=KEEP)return
 all.sort((a,b)=>a[1]-b[1])
 await new Promise<void>(res=>{const tx=d.transaction(STORE,'readwrite'),st=tx.objectStore(STORE);for(const[k]of all.slice(0,all.length-KEEP))st.delete(k);tx.oncomplete=()=>res();tx.onerror=()=>res()})
}
