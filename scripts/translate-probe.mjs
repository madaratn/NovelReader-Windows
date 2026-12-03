// Temporary: does the token address Microsoft Edge uses for translation answer, and with what?
const UAS={
 none:undefined,
 chrome:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
 edge:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0',
 android:'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36',
}
for(const url of ['https://edge.microsoft.com/translate/auth','https://edge.microsoft.com/translate/auth/']){
 for(const [name,ua] of Object.entries(UAS)){
  try{const r=await fetch(url,{headers:ua?{'User-Agent':ua}:{}});const b=await r.text();console.log(url,name,r.status,r.headers.get('content-type'),b.length,b.slice(0,60).replace(/\s+/g,' '))}catch(e){console.log(url,name,'ERR',e.message,e.cause&&e.cause.code)}
 }
}
// Other Google clients on each host (which answer from a datacenter).
for(const host of ['translate.googleapis.com','translate.google.com','clients5.google.com']){
 for(const client of ['gtx','dict-chrome-ex','te','tw-ob']){
  try{const r=await fetch('https://'+host+'/translate_a/t?client='+client+'&sl=auto&tl=fr&format=html',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body:'q=Hello+my+friend&q=Good+night'});const b=await r.text();console.log(host,client,r.status,b.slice(0,80).replace(/\s+/g,' '))}catch(e){console.log(host,client,'ERR',e.message)}
 }
}
