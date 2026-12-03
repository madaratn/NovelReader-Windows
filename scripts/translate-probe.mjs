// Temporary: can Firefox's offline translation engine (Bergamot, from Mozilla's Remote Settings)
// run outside Firefox, in V8 like Electron and Android's WebView? Sizes, versions, speed.
import fs from 'node:fs'
import {createRequire} from 'node:module'
import {decompress} from 'fzstd'
globalThis.require=createRequire(import.meta.url)
const RS='https://firefox.settings.services.mozilla.com/v1'
const get=async u=>{const r=await fetch(u);if(!r.ok)throw new Error(u+' '+r.status);return r}
const info=await (await get(RS+'/')).json()
const base=info.capabilities.attachments.base_url
console.log('attachments base',base)
const wasmRecs=(await (await get(RS+'/buckets/main/collections/translations-wasm-v2/records')).json()).data
for(const r of wasmRecs)console.log('wasm',r.name,r.version,r.attachment?.size,r.attachment?.mimetype,r.attachment?.location,JSON.stringify(r.filter_expression||''))
const models=(await (await get(RS+'/buckets/main/collections/translations-models-v2/records')).json()).data
console.log('model records',models.length,'keys',Object.keys(models[0]).join(','))
const src=m=>m.sourceLanguage??m.fromLang,dst=m=>m.targetLanguage??m.toLang
const byVer={};for(const m of models)byVer[m.version]=(byVer[m.version]||0)+1;console.log('versions',JSON.stringify(byVer))
const pairs={};for(const m of models){if(!/^3\./.test(m.version))continue;const k=src(m)+'>'+dst(m)+(m.variant?'('+m.variant+')':'');(pairs[k]??=[]).push(m.fileType+' '+m.version+' '+(Math.round(m.attachment.size/1e5)/10)+'MB '+m.name)}
for(const [k,v] of Object.entries(pairs).sort())console.log(k,'::',v.join(' | '))
// The engine: the newest 4.x.
const wr=wasmRecs.filter(r=>r.name==='bergamot-translator'&&/^4\./.test(r.version)).sort((a,b)=>a.version.localeCompare(b.version,undefined,{numeric:true})).pop()
let t=Date.now();const wz=new Uint8Array(await (await get(base+wr.attachment.location)).arrayBuffer())
console.log('wasm download',wr.version,wz.length,'bytes',Date.now()-t,'ms magic',Buffer.from(wz.slice(0,4)).toString('hex'))
const wasm=wz[0]===0x28&&wz[1]===0xb5?decompress(wz):wz;console.log('wasm size',wasm.length)
// en>fr files, newest 3.x
const pick=(s,d)=>{const rs=models.filter(m=>src(m)===s&&dst(m)===d&&/^3\./.test(m.version)&&!m.variant);const v=rs.map(m=>m.version).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})).pop();return rs.filter(m=>m.version===v)}
const files={};t=Date.now()
for(const m of pick('en','fr')){const z=new Uint8Array(await (await get(base+m.attachment.location)).arrayBuffer());files[m.fileType]={name:m.name,buf:z[0]===0x28&&z[1]===0xb5?decompress(z):z,zipped:z.length}}
console.log('en>fr download',Date.now()-t,'ms',Object.entries(files).map(([k,f])=>k+' '+f.name+' '+f.zipped+'->'+f.buf.length).join(' | '))
// Run it like Firefox's worker does.
const glue=fs.readFileSync('bergamot-translator.js','utf8')
const loadBergamot=new Function(glue+'\nreturn loadBergamot')()
t=Date.now()
const bergamot=await new Promise((res,rej)=>{const m=loadBergamot({INITIAL_MEMORY:41943040,print:x=>console.log('[engine]',x),printErr:x=>console.log('[engine!]',x),onAbort:e=>rej(new Error('abort '+e)),onRuntimeInitialized:async()=>{await Promise.resolve();res(m)},wasmBinary:wasm})})
console.log('engine ready',Date.now()-t,'ms')
const mem=(buf,a)=>{const x=new bergamot.AlignedMemory(buf.byteLength,a);x.getByteArrayView().set(buf);return x}
const cfg=o=>'\n'+Object.entries(o).map(([k,v])=>'            '+k+': '+v).join('\n')+'\n            '
const vocabs=new bergamot.AlignedMemoryList()
if(files.vocab)vocabs.push_back(mem(files.vocab.buf,64));else{vocabs.push_back(mem(files.srcvocab.buf,64));vocabs.push_back(mem(files.trgvocab.buf,64))}
t=Date.now()
const model=new bergamot.TranslationModel('en','fr',cfg({'beam-size':'1',normalize:'1.0','word-penalty':'0','max-length-break':'128','mini-batch-words':'1024',workspace:'128','max-length-factor':'2.0','skip-cost':'true','cpu-threads':'0',quiet:'true','quiet-translation':'true','gemm-precision':files.model.name.endsWith('intgemm8.bin')?'int8shiftAll':'int8shiftAlphaAll',alignment:'soft'}),mem(files.model.buf,256),files.lex?mem(files.lex.buf,64):null,vocabs,null)
const svc=new bergamot.BlockingService({cacheSize:0})
console.log('model ready',Date.now()-t,'ms')
const S=['Sunny looked at the <i>dark</i> sky and sighed.','The Nightmare Spell had changed everything, and nobody in the city could pretend otherwise anymore.','“We need to move before the creatures wake up,” Nephis said quietly, her silver eyes fixed on the horizon.','He gripped the hilt of his sword, feeling the cold metal bite into his palm, and took a step forward.','Somewhere far below, the ancient ruins whispered of a war that had been forgotten for a thousand years.']
const chapter=Array.from({length:60},(_,i)=>S[i%S.length]+' '+S[(i+2)%S.length]+' '+S[(i+4)%S.length])
console.log('chapter words',chapter.join(' ').split(/\s+/).length)
const run=list=>{const msgs=new bergamot.VectorString(),opts=new bergamot.VectorResponseOptions();for(const p of list){msgs.push_back(p);opts.push_back({qualityScores:false,alignment:true,html:true})}const r=svc.translate(model,msgs,opts);const out=[];for(let i=0;i<r.size();i++)out.push(r.get(i).getTranslatedText());msgs.delete();opts.delete();return out}
t=Date.now();const first=run(S);console.log('5 sentences',Date.now()-t,'ms');first.forEach(x=>console.log('  ',x))
t=Date.now();const out=run(chapter);console.log('chapter',Date.now()-t,'ms',out.length,'paragraphs')
console.log('memory',JSON.stringify(process.memoryUsage()))
