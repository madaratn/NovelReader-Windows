#!/usr/bin/env node
// The literature voices' engine as packaged (resources/voice-engine, scripts/prepare-voice-engine.cjs):
// it loads, reads the model and makes speech. The model comes from its public source, checked.
//   node scripts/voice-engine-smoke.cjs <resources folder> [model file]
const fs=require('fs'),path=require('path'),os=require('os'),crypto=require('crypto')
const SRC='https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.int8.onnx'
const SHA='6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb'
;(async()=>{
 const dir=path.resolve(process.argv[2],'voice-engine')
 console.log('voice engine files:',fs.readdirSync(dir).join(', '))
 let model=process.argv[3]
 if(!model){
  model=path.join(os.tmpdir(),'kokoro-v1.0.int8.onnx')
  if(!fs.existsSync(model)){const r=await fetch(SRC);if(!r.ok)throw new Error('model: HTTP '+r.status);fs.writeFileSync(model,Buffer.from(await r.arrayBuffer()))}}
 const sha=crypto.createHash('sha256').update(fs.readFileSync(model)).digest('hex')
 if(sha!==SHA)throw new Error('the model is not the expected one')
 const ort=require(path.join(dir,'ort.cjs'))
 const t=Date.now(),s=await ort.InferenceSession.create(model,{intraOpNumThreads:2,executionProviders:['cpu']})
 // "Hello, I am Heart." in Kokoro's tokens (lib/voices/kokoro.ts), with a neutral style.
 const ids=[50,83,54,156,31,3,16,157,25,16,72,55,16,50,156,69,123,62,4]
 const out=await s.run({tokens:new ort.Tensor('int64',BigInt64Array.from([0,...ids,0].map(BigInt)),[1,ids.length+2]),style:new ort.Tensor('float32',new Float32Array(256).fill(0.05),[1,256]),speed:new ort.Tensor('float32',Float32Array.of(1),[1])})
 const a=out[s.outputNames[0]].data,peak=a.reduce((m,v)=>Math.max(m,Math.abs(v)),0)
 console.log('speech:',(a.length/24000).toFixed(2),'s, peak',peak.toFixed(3),'in',Date.now()-t,'ms')
 if(a.length<24000*0.5||!(peak>0.01)||!a.every(Number.isFinite))throw new Error('no speech made')
})().catch(e=>{console.error('voice engine:',e.message||e);process.exit(1)})
