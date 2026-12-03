// Temporary: which request header makes Mozilla's attachments CDN answer 406 to browsers?
const url='https://firefox-settings-attachments.cdn.mozilla.net/main-workspace/translations-wasm-v2/a76f9efe-b185-4a7f-9c3b-5f5d216d12e6.zst'
const UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36'
const base={'Accept':'*/*','User-Agent':UA,'Origin':'null','Sec-Fetch-Mode':'cors','Sec-Fetch-Site':'cross-site','Sec-Fetch-Dest':'empty','Accept-Language':'en-US,en;q=0.9','Accept-Encoding':'gzip, deflate, br, zstd'}
const tryIt=async(name,h)=>{try{const r=await fetch(url,{headers:h});const b=await r.arrayBuffer();console.log(name.padEnd(28),r.status,b.byteLength,r.headers.get('content-type'),r.headers.get('content-encoding')||'-')}catch(e){console.log(name,'ERR',e.message)}}
await tryIt('all browser headers',base)
for(const k of Object.keys(base)){const h={...base};delete h[k];await tryIt('without '+k,h)}
for(const ae of ['gzip, deflate, br, zstd','zstd','gzip, deflate, br','identity']){await tryIt('only AE '+ae,{'Accept-Encoding':ae})}
await tryIt('Accept application/zstd',{'Accept':'application/zstd'})
await tryIt('Accept text/html',{'Accept':'text/html'})
