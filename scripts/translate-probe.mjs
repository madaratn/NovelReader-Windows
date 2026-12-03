// Temporary: does Microsoft Edge's translation endpoint answer, and how (batches, HTML, languages)?
const t0=Date.now()
const auth=await fetch('https://edge.microsoft.com/translate/auth')
const token=(await auth.text()).trim()
console.log('auth',auth.status,auth.headers.get('content-type'),'token length',token.length,'parts',token.split('.').length)
try{const p=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString());console.log('token valid for',p.exp-Math.floor(Date.now()/1000),'s; keys',Object.keys(p).join(','))}catch(e){console.log('token payload?',e.message)}
async function tr(texts,to,from){
 const u='https://api-edge.cognitive.microsofttranslator.com/translate?api-version=3.0&to='+to+(from?'&from='+from:'')+'&textType=html'
 const r=await fetch(u,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(texts.map(Text=>({Text})))})
 const body=await r.text()
 return{status:r.status,headers:Object.fromEntries([...r.headers].filter(([k])=>/retry|limit|x-ms|x-mt|content-type/i.test(k))),body}
}
let r=await tr(['Hello, <i>my friend</i>.','Sunny looked at the <b>Nightmare</b> & sighed.','','<img src="x.png">','He said: "It\'s 5 < 6".'],'fr')
console.log('fr',r.status,JSON.stringify(r.headers));console.log(r.body.slice(0,900))
for(const to of ['zh-Hans','zh-CN','pt','ar','ja','ko','ru','tr','de','it','es','en']){const x=await tr(['The sword shattered, and silence fell over the battlefield.'],to);console.log(to,x.status,x.body.slice(0,200))}
r=await tr(['안녕하세요, 친구.'],'fr');console.log('ko->fr auto',r.status,r.body.slice(0,200))
// A long chapter: 209 paragraphs, about 40,000 characters.
const chapter=Array.from({length:209},(_,i)=>'Sunny felt the strain of the battle growing heavier with every passing second, and the shadows around him <i>whispered</i> of things long forgotten, number '+i+'.')
console.log('chapter chars',chapter.join('').length)
let t=Date.now();r=await tr(chapter,'fr');console.log('chapter',r.status,Date.now()-t,'ms',r.body.length,'bytes',r.status===200?JSON.parse(r.body).length+' items':r.body.slice(0,300))
const big=Array.from({length:300},(_,i)=>'x'.repeat(180)+' '+i)
r=await tr(big,'fr');console.log('54k chars',r.status,r.body.slice(0,300))
const many=Array.from({length:1001},(_,i)=>'word '+i)
r=await tr(many,'fr');console.log('1001 items',r.status,r.body.slice(0,300))
// Bad token
const bad=await fetch('https://api-edge.cognitive.microsofttranslator.com/translate?api-version=3.0&to=fr&textType=html',{method:'POST',headers:{Authorization:'Bearer x.y.z','Content-Type':'application/json'},body:'[{"Text":"hi"}]'})
console.log('bad token',bad.status,(await bad.text()).slice(0,200))
// Burst: 25 requests in a row
let codes={};for(let i=0;i<25;i++){const x=await tr(['Burst number '+i+' of the test.'],'fr');codes[x.status]=(codes[x.status]||0)+1}
console.log('burst',JSON.stringify(codes),'total',Date.now()-t0,'ms')
