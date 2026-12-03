// Which Google addresses answer the app's request shape (POST, several q, format=html).
const texts=['The shadow moved across the <b>ancient</b> stones.','Sunny felt the strain of the battle growing heavier.']
const tries=[
 ['googleapis t gtx','https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=fr&format=html'],
 ['google.com t gtx','https://translate.google.com/translate_a/t?client=gtx&sl=auto&tl=fr&format=html'],
 ['google.com t te','https://translate.google.com/translate_a/t?client=te&sl=auto&tl=fr&format=html'],
 ['googleapis single gtx dt=t','https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=fr&dt=t'],
 ['google.com single gtx dt=t','https://translate.google.com/translate_a/single?client=gtx&sl=auto&tl=fr&dt=t'],
 ['clients5 t dict-chrome-ex','https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=fr&format=html'],
]
for(const [name,url] of tries){
 const body=new URLSearchParams();for(const q of texts)body.append('q',q)
 try{const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body:body.toString()});const t=await r.text();console.log(name.padEnd(30),r.status,t.slice(0,160).replace(/\s+/g,' '))}catch(e){console.log(name.padEnd(30),'ERR',String(e))}
}
// The mobile page (HTML): one text by GET.
const r=await fetch('https://translate.google.com/m?sl=auto&tl=fr&q='+encodeURIComponent(texts[1]));const h=await r.text();const m=/class="result-container">([^<]*)</.exec(h);console.log('google.com /m page'.padEnd(30),r.status,m?m[1]:h.slice(0,120))
for(const host of['clients5.google.com','translate.googleapis.com','translate.google.com']){const dns=await import('node:dns');try{const a=await dns.promises.resolve4(host);console.log('dns',host,a.slice(0,3).join(','))}catch(e){console.log('dns',host,'ERR',e.code)}}
