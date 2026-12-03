// Translation services as the app sees them: status, size limits, rate (run in GitHub Actions).
const words='the shadow moved across the ancient stones while the masters held their ground against the corpse and the gate guardian roared in the darkness of the ruined city as sunny felt the strain of the battle growing heavier with every passing second'.split(' ')
let seed=7;const rnd=()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648}
const sentence=()=>{const n=8+Math.floor(rnd()*14);let s=[];for(let i=0;i<n;i++)s.push(words[Math.floor(rnd()*words.length)]);s[0]=s[0][0].toUpperCase()+s[0].slice(1);return s.join(' ')+'.'}
const para=()=>{const n=1+Math.floor(rnd()*4);return Array.from({length:n},sentence).join(' ')}
const chapter=(chars)=>{const out=[];let len=0;while(len<chars){const p=para();out.push(p);len+=p.length}return out}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
async function gtxT(texts,tl='fr',host='translate.googleapis.com',client='gtx'){
 const body=new URLSearchParams();for(const t of texts)body.append('q',t)
 const t0=Date.now();const r=await fetch(`https://${host}/translate_a/t?client=${client}&sl=auto&tl=${tl}&format=html`,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body:body.toString()})
 const txt=await r.text();let n=-1;try{const j=JSON.parse(txt);n=Array.isArray(j)?j.length:1}catch{}
 return{status:r.status,ms:Date.now()-t0,items:n,bytes:txt.length,ra:r.headers.get('retry-after'),head:r.ok?'':txt.slice(0,120).replace(/\s+/g,' ')}
}
async function edge(texts,tl='fr'){
 const t0=Date.now();const a=await fetch('https://edge.microsoft.com/translate/auth',{headers:{'User-Agent':'Mozilla/5.0'}});const tok=await a.text()
 if(!a.ok)return{status:'auth '+a.status,head:tok.slice(0,100)}
 const res={}
 for(const host of['api-edge.cognitivetranslator.com','api.cognitive.microsofttranslator.com']){
  const r=await fetch(`https://${host}/translate?from=&to=${tl}&api-version=3.0&textType=html`,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+tok},body:JSON.stringify(texts.map(Text=>({Text})))})
  const txt=await r.text();let n=-1;try{n=JSON.parse(txt).length}catch{}
  res[host]={status:r.status,ms:Date.now()-t0,items:n,head:r.ok?JSON.stringify(JSON.parse(txt)[0]).slice(0,120):txt.slice(0,160)}
 }
 return res
}
const log=(k,v)=>console.log(k.padEnd(44),JSON.stringify(v))
for(const size of[4500,10000,20000,40000]){const ch=chapter(size);log('gtx t POST '+size+' chars, '+ch.length+' paragraphs',await gtxT(ch));await sleep(1500)}
log('clients5 dict-chrome-ex 4500',await gtxT(chapter(4500),'fr','clients5.google.com','dict-chrome-ex').catch(e=>String(e)))
log('edge 4500 html',await edge(chapter(4500)).catch(e=>String(e)))
log('edge 20000 html',await edge(chapter(20000)).catch(e=>String(e)))
// Rate: chapters of ~12k chars in one request each, one after another without pause.
const ch=chapter(12000);let first429=-1
for(let i=0;i<40;i++){const r=await gtxT(ch.map(p=>p+' '+i));if(r.status!==200){first429=i;log('gtx burst: request '+i,r);break}}
log('gtx burst result',{first_refusal_at:first429})
if(first429>=0){for(const w of[5,15,30,60]){await sleep(w*1000);log('gtx after +'+w+' s',await gtxT(['Hello world']))}}
