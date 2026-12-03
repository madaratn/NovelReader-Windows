// Temporary: CORS headers and record details for Firefox's offline translation files.
const RS='https://firefox.settings.services.mozilla.com/v1'
const show=async(u,init)=>{const r=await fetch(u,init);const h=Object.fromEntries([...r.headers].filter(([k])=>/access-control|content-type|content-length|cache-control|etag|content-encoding/i.test(k)));console.log(r.status,u.slice(0,110),JSON.stringify(h));return r}
const opts={headers:{Origin:'null'}}
await show(RS+'/',opts)
const r=await show(RS+'/buckets/main/collections/translations-models-v2/records',opts)
const models=(await r.json()).data
const w=(await (await show(RS+'/buckets/main/collections/translations-wasm-v2/records',opts)).json()).data
console.log('records json bytes',JSON.stringify(models).length)
const base='https://firefox-settings-attachments.cdn.mozilla.net/'
await show(base+w.find(x=>x.name==='bergamot-translator').attachment.location,opts)
await show(base+models[0].attachment.location,{headers:{Origin:'https://localhost'}})
// Preflight-free GET from an app origin: what the WebView/Electron would see.
console.log('filter_expressions',JSON.stringify([...new Set(models.map(m=>m.filter_expression||''))]))
console.log('architectures',JSON.stringify([...new Set(models.map(m=>m.architecture))]))
console.log('one record',JSON.stringify(models.find(m=>m.sourceLanguage==='en'&&m.targetLanguage==='fr'&&m.fileType==='model')))
console.log('wasm record',JSON.stringify(w.find(x=>x.name==='bergamot-translator')))
const to=[...new Set(models.filter(m=>m.sourceLanguage==='en').map(m=>m.targetLanguage))].sort(),from=[...new Set(models.filter(m=>m.targetLanguage==='en').map(m=>m.sourceLanguage))].sort()
console.log('en->',to.join(' '));console.log('->en',from.join(' '))
const dup=models.filter(m=>m.sourceLanguage==='en'&&m.targetLanguage==='fr').map(m=>m.fileType+' '+m.version+' '+m.architecture+' '+(m.filter_expression||'-'));console.log('en>fr records',JSON.stringify(dup))
