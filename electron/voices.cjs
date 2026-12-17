// The literature voices on the PC (src/lib/voices/): the model file is downloaded once into the
// app's data folder (checked against its SHA-256 while it comes), and ONNX Runtime (onnxruntime-node,
// native, packaged in resources/voice-engine by scripts/prepare-voice-engine.cjs) runs it in a
// thread of its own: the model's runs take the processor for a second or two, and this process
// answers the whole interface meanwhile. The thread ends after a few minutes without reading (the
// model takes about 300 MB in memory).
const fs=require('fs'),path=require('path'),crypto=require('crypto'),os=require('os')
const{Worker}=require('worker_threads')

const BASE='https://github.com/madaratn/NovelReader-Windows/releases/download/voices-model/'
const IDLE=3*60e3

// What the thread does: load the engine and the model once, then one run per piece.
const WORKER=`
const{parentPort,workerData}=require('worker_threads')
let ort,session
parentPort.on('message',async m=>{
 try{
  if(!ort)ort=require(workerData.ort)
  if(!session)session=await ort.InferenceSession.create(workerData.model,{intraOpNumThreads:workerData.threads,graphOptimizationLevel:'all',executionProviders:['cpu']})
  const ids=BigInt64Array.from([0,...m.ids,0].map(BigInt))
  const out=await session.run({tokens:new ort.Tensor('int64',ids,[1,ids.length]),style:new ort.Tensor('float32',Float32Array.from(m.style),[1,m.style.length]),speed:new ort.Tensor('float32',Float32Array.of(m.speed),[1])})
  const a=out[session.outputNames[0]].data,audio=new Float32Array(a.length);audio.set(a)
  parentPort.postMessage({id:m.id,audio},[audio.buffer])
 }catch(e){parentPort.postMessage({id:m.id,error:String(e&&e.message||e)})}})`

function createVoices({app,ipcMain,engineDir}){
 const dir=path.join(app.getPath('userData'),'voices'),meta=path.join(dir,'model.json')
 const readMeta=()=>{try{return JSON.parse(fs.readFileSync(meta,'utf8'))}catch{return null}}
 const modelFile=()=>{const m=readMeta();if(!m||!/^[\w.-]+$/.test(m.name||''))return null;const f=path.join(dir,m.name);try{return fs.statSync(f).size===m.size?f:null}catch{return null}}
 const ortFile=()=>path.join(engineDir(),'ort.cjs')
 const engineOk=()=>fs.existsSync(ortFile())

 let worker=null,idle=null,seq=0
 const waiting=new Map()
 const stop=()=>{clearTimeout(idle);idle=null;if(worker){const w=worker;worker=null;w.terminate().catch(()=>{})}for(const[,p]of waiting)p.reject(new Error('the voice engine stopped'));waiting.clear()}
 function thread(){
  if(worker)return worker
  const model=modelFile();if(!model)throw new Error('the voices are not downloaded')
  if(!engineOk())throw new Error('engine')
  worker=new Worker(WORKER,{eval:true,workerData:{ort:ortFile(),model,threads:Math.max(1,Math.min(4,os.cpus().length-1))}})
  worker.on('message',m=>{const p=waiting.get(m.id);if(!p)return;waiting.delete(m.id);m.error?p.reject(new Error(m.error)):p.resolve(m.audio)})
  worker.on('error',e=>{for(const[,p]of waiting)p.reject(e);waiting.clear();worker=null})
  worker.on('exit',()=>{worker=null})
  return worker}

 ipcMain.handle('voices:model',()=>({ready:!!modelFile()&&engineOk(),engine:engineOk()}))
 ipcMain.handle('voices:synth',async(_e,{ids,style,speed}={})=>{
  if(!Array.isArray(ids)||!ids.length||ids.length>510||!ids.every(n=>Number.isInteger(n)&&n>=0&&n<256))throw new Error('bad tokens')
  if(!style||style.length!==256)throw new Error('bad style')
  const w=thread(),id=++seq
  clearTimeout(idle);idle=setTimeout(stop,IDLE)
  return new Promise((resolve,reject)=>{waiting.set(id,{resolve,reject});w.postMessage({id,ids,style:Array.from(style,Number),speed:Math.max(0.5,Math.min(2,Number(speed)||1))})})})
 ipcMain.handle('voices:release',()=>{stop();return true})
 ipcMain.handle('voices:remove',()=>{stop();try{fs.rmSync(dir,{recursive:true,force:true})}catch{}return true})

 // The model, from this repo's release only, streamed to a file and checked as it comes.
 let installing=null
 ipcMain.handle('voices:install',async(e,{url,sha256,size}={})=>{
  if(installing)return installing
  return installing=(async()=>{
   // (Not a step before this is kept as the download in progress: "installing" is set first.)
   await null
   try{
    const name=typeof url==='string'&&url.startsWith(BASE)?url.slice(BASE.length):''
    if(!/^[\w.-]+$/.test(name)||!/^[0-9a-f]{64}$/.test(String(sha256))||!(size>0))throw new Error('not a voices file')
    if(modelFile()&&readMeta()?.sha256===sha256)return{ok:true}
    fs.mkdirSync(dir,{recursive:true})
    const part=path.join(dir,name+'.part'),r=await fetch(url,{redirect:'follow'})
    if(!r.ok||!r.body)throw new Error('HTTP '+r.status)
    const hash=crypto.createHash('sha256'),out=fs.createWriteStream(part)
    let done=0,said=0
    const reader=r.body.getReader()
    try{
     for(;;){
      const{done:end,value}=await Promise.race([reader.read(),new Promise((_,ko)=>setTimeout(()=>ko(new Error('the network stopped answering')),60e3))])
      if(end)break
      done+=value.length;if(done>size)throw new Error('larger than announced')
      hash.update(value);if(!out.write(value))await new Promise(res=>out.once('drain',res))
      if(Date.now()-said>150){said=Date.now();try{e.sender.send('voices:progress',{done})}catch{}}}
    }finally{await new Promise(res=>out.end(res))}
    if(done!==size||hash.digest('hex')!==sha256){try{fs.unlinkSync(part)}catch{}throw new Error('the file is not the expected one')}
    stop()
    fs.renameSync(part,path.join(dir,name))
    fs.writeFileSync(meta,JSON.stringify({name,sha256,size}))
    try{e.sender.send('voices:progress',{done})}catch{}
    return{ok:true}
   }catch(err){return{ok:false,error:String(err&&err.message||err)}}
   finally{installing=null}})()})
 return{stop}}
module.exports={createVoices,BASE}
