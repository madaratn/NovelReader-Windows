const test=require('node:test')
const assert=require('node:assert')
const http=require('http')
const os=require('os')
const fs=require('fs')
const path=require('path')
const crypto=require('crypto')
const {createEngineShare,parseLink}=require('../../electron/engine-share.cjs')
const {linkKeys,seal,unseal}=require('../../electron/pc-link-crypto.cjs')

function engine(){return new Promise(r=>{const body=Buffer.alloc(1000,7);const s=http.createServer((req,res)=>{
 if(req.url==='/api/v1/health'){res.writeHead(200,{'Content-Type':'application/json'});return res.end('{"status":"ok"}')}
 if(req.url.startsWith('/api/v1/hls')){res.writeHead(200,{'Content-Type':'application/vnd.apple.mpegurl'});return res.end(`#EXTM3U\n#EXTINF:4,\nhttp://127.0.0.1:${s.address().port}/api/v1/proxy?url=seg1\n`)}
 if(req.url==='/api/v1/extensions/install'&&req.method==='POST'){res.writeHead(200,{'Content-Type':'application/json'});return res.end('{"installed":true}')}
 const m=/bytes=(\d+)-/.exec(req.headers.range||'');if(m){const a=+m[1];res.writeHead(206,{'Content-Type':'video/mp4','Content-Range':`bytes ${a}-999/1000`,'Content-Length':1000-a});return res.end(body.subarray(a))}
 res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':1000});res.end(body)});s.listen(0,'127.0.0.1',()=>r(s))})}

// What a phone sends (src/lib/pc-link.ts): a sealed message to /p/<id>.
const message=(op,data,{ts=Date.now(),nonce=crypto.randomBytes(8).toString('hex')}={})=>({v:1,op,ts,nonce,data})
async function post(port,keys,msg,id=keys.id){
 const r=await fetch('http://127.0.0.1:'+port+'/p/'+id,{method:'POST',headers:{'Content-Type':'text/plain'},body:seal(keys,msg,'nr1:req')})
 return{status:r.status,body:r.status===200?unseal(keys,await r.text(),'nr1:res:'+msg.nonce):await r.text()}}
const ask=async(port,keys,op,data)=>(await post(port,keys,message(op,data))).body

test('phone link: off by default; sealed messages with the code, nothing without it; an iPhone reads videos with its token',async()=>{
 const up=await engine(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'nr-share-')),configFile=path.join(dir,'share.json')
 let file=null
 const sync={read:async()=>file,write:async x=>{file=x;return{at:x.at}}}
 const make=()=>createEngineShare({configFile,enginePort:up.address().port,port:0,addresses:()=>['192.168.1.5'],sync,name:'PC-SALON'})
 let share=make()
 try{
  let st=await share.restore()
  assert.equal(st.enabled,false);assert.equal(st.link,'');assert.match(st.code,/^[a-z2-9]{10}$/)
  st=await share.enable()
  assert.equal(st.enabled,true);assert.equal(st.link,'192.168.1.5:'+st.port+'/'+st.code);assert.deepEqual(st.addresses,['192.168.1.5:'+st.port])
  const keys=linkKeys(st.code),port=st.port
  // Who this is, the library sync both ways
  assert.deepEqual(await ask(port,keys,'hello'),{ok:true,data:{app:'NovelReader',device:'PC-SALON',sync:true}})
  assert.deepEqual(await ask(port,keys,'sync-get'),{ok:true,data:null})
  const payload={app:'NovelReader',version:1,at:123,deviceId:'d1',deviceName:'Pixel',data:{library:'[]'}}
  assert.deepEqual(await ask(port,keys,'sync-put',payload),{ok:true,data:{at:123}})
  assert.deepEqual(file,payload)
  assert.deepEqual((await ask(port,keys,'sync-get')).data,payload)
  // "Continue on my phone": the phone gets what was sent after its last look, once.
  assert.deepEqual((await ask(port,keys,'inbox',{after:0})).data.items,[])
  assert.throws(()=>share.send({kind:'nope',id:'x'}),/Nothing to send/)
  const sent=share.send({kind:'series',id:'series1',name:'Lanterns',sub:'S1 E3',url:'/ep/3',next:false,extra:'dropped'})
  assert.deepEqual((await ask(port,keys,'inbox',{after:0})).data.items,[{at:sent.at,kind:'series',id:'series1',name:'Lanterns',sub:'S1 E3',url:'/ep/3',next:false}])
  assert.deepEqual((await ask(port,keys,'inbox',{after:sent.at})).data.items,[])
  // A recorded message sent again, or one from long ago: refused (said in a sealed answer)
  const once=message('sync-put',{...payload,at:999})
  assert.equal((await post(port,keys,once)).body.ok,true)
  assert.deepEqual((await post(port,keys,once)).body,{ok:false,error:'Already received.'})
  const old=(await post(port,keys,message('hello',null,{ts:Date.now()-3600e3}))).body
  assert.equal(old.ok,false);assert.equal(old.error,'clock');assert.ok(Math.abs(old.now-Date.now())<5000)
  // Without the code: another code's key, a changed message, a wrong address: the same nothing
  const other=linkKeys('zzzzzzzzzz')
  assert.equal((await post(port,other,message('hello'),keys.id)).status,404)
  const r=await fetch('http://127.0.0.1:'+port+'/p/'+keys.id,{method:'POST',body:'bm90IGEgc2VhbGVkIG1lc3NhZ2UgYXQgYWxsIQ=='});assert.equal(r.status,404)
  assert.equal((await fetch('http://127.0.0.1:'+port+'/p/'+keys.id)).status,404) // GET
  // The code never travels: a phone app older than 0.42 (code in the address) is told to update
  const legacy=await fetch('http://127.0.0.1:'+port+'/e/'+st.code+'/nr/sync')
  assert.equal(legacy.status,426);assert.match((await legacy.json()).error,/0\.42/)
  assert.equal((await fetch('http://127.0.0.1:'+port+'/e/'+st.code+'/api/v1/health')).status,426)
  // An iPhone's videos through the PC: the engine, with the token derived from the code, for reading
  const base='http://127.0.0.1:'+port+'/e/'+keys.stream
  assert.deepEqual(await (await fetch(base+'/api/v1/health')).json(),{status:'ok'})
  const part=await fetch(base+'/api/v1/proxy?url=v',{headers:{Range:'bytes=990-'}})
  assert.equal(part.status,206);assert.equal(part.headers.get('content-range'),'bytes 990-999/1000');assert.equal((await part.arrayBuffer()).byteLength,10)
  assert.equal(await (await fetch(base+'/api/v1/hls?url=x')).text(),`#EXTM3U\n#EXTINF:4,\n${base}/api/v1/proxy?url=seg1\n`)
  assert.equal((await fetch(base+'/api/v1/extensions/install',{method:'POST',body:'{}'})).status,404) // nothing changed from a phone
  assert.equal((await fetch(base+'/nr/sync')).status,404)
  for(const u of['/e/aaaaaaaaaa/api/v1/health','/e/'+other.stream+'/api/v1/health','/api/v1/health','/e/'+keys.stream+'/other','/'])assert.equal((await fetch('http://127.0.0.1:'+port+u)).status,404)
  assert.ok(share.status().lastSeen>0)
  // Kept between starts: same code, on again.
  share.stop();share=make();const again=await share.restore()
  assert.equal(again.enabled,true);assert.equal(again.code,st.code)
  assert.equal((await ask(again.port,keys,'hello')).ok,true)
  // A new code cuts the phones linked before.
  const renewed=share.renew();assert.notEqual(renewed.code,st.code)
  assert.equal((await post(again.port,keys,message('hello'))).status,404)
  assert.equal((await ask(again.port,linkKeys(renewed.code),'hello')).ok,true)
  assert.equal((await fetch('http://127.0.0.1:'+again.port+'/e/'+keys.stream+'/api/v1/health')).status,404)
  assert.equal(share.disable().enabled,false)
  await assert.rejects(fetch('http://127.0.0.1:'+again.port+'/e/'+linkKeys(renewed.code).stream+'/api/v1/health'))
  share=make();assert.equal((await share.restore()).enabled,false)
  // Engine stopped: a clear answer, not a hang.
  await share.enable();up.close();await new Promise(r=>setTimeout(r,50))
  const down=await fetch('http://127.0.0.1:'+share.status().port+'/e/'+linkKeys(share.status().code).stream+'/api/v1/health')
  assert.equal(down.status,502);assert.match((await down.json()).error,/not running/)
 }finally{share.stop();try{up.close()}catch{};fs.rmSync(dir,{recursive:true,force:true})}
})

test('PC share: the link typed on the phone',()=>{
 assert.equal(parseLink('192.168.1.5:4580/abcdefghjk'),'http://192.168.1.5:4580/e/abcdefghjk')
 assert.equal(parseLink('  HTTP://192.168.1.5:4580/ABCDEFGHJK/ '),'http://192.168.1.5:4580/e/abcdefghjk')
 assert.equal(parseLink('192.168.1.5 : 4580 / abcde fghjk'),'http://192.168.1.5:4580/e/abcdefghjk')
 assert.equal(parseLink('http://192.168.1.5:4580/e/abcdefghjk'),'http://192.168.1.5:4580/e/abcdefghjk')
 for(const bad of['','192.168.1.5','192.168.1.5:4580','192.168.1.5:4580/short','hello'])assert.equal(parseLink(bad),'')
})

test('PC share: consecutive messages with identical wall clock time both reach the phone',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nr-share-cursor-'))
 const share=createEngineShare({configFile:path.join(dir,'share.json'),port:0,addresses:()=>['192.168.1.5']})
 const realNow=Date.now
 try{
  const st=await share.enable(),keys=linkKeys(st.code)
  Date.now=()=>1800000000000
  const first=share.send({kind:'books',id:'first',name:'Book one'})
  const second=share.send({kind:'books',id:'second',name:'Book two'})
  assert.ok(second.at>first.at,'The second message needs a unique polling cursor')
  const box=await ask(st.port,keys,'inbox',{after:first.at})
  assert.deepEqual(box.data.items.map(x=>x.id),['second'])
 }finally{Date.now=realNow;share.stop();fs.rmSync(dir,{recursive:true,force:true})}
})

test('PC share from anywhere: the same sealed messages through the internet, once even when sent both ways; off on demand',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nr-share-remote-'))
 const files={},sync={read:async()=>files.sync||null,write:async x=>{files.sync=x;return{at:1}}}
 const share=createEngineShare({configFile:path.join(dir,'share.json'),port:0,addresses:()=>['192.168.1.5'],sync,name:'PC-SALON'})
 try{
  // Off while the phone link is off.
  assert.equal((await share.remote('anything')).status,404)
  const st=await share.enable(),keys=linkKeys(st.code)
  assert.equal(st.remote,true);assert.equal(st.peer,'novelreader-link-'+keys.id)
  const through=async msg=>{const r=await share.remote(seal(keys,msg,'nr1:req'));return r.status===200?unseal(keys,r.body,'nr1:res:'+msg.nonce):r}
  assert.deepEqual((await through(message('hello'))).data,{app:'NovelReader',device:'PC-SALON',sync:true})
  assert.equal(share.status().lastFrom,'internet')
  // The same message on the home Wi-Fi and through the internet: done once.
  const put=message('sync-put',{app:'NovelReader',data:{a:'1'}})
  assert.equal((await post(st.port,keys,put)).body.ok,true)
  assert.deepEqual(await through(put),{ok:false,error:'Already received.'})
  // Nothing without the code, nothing too big.
  assert.equal((await share.remote(seal(linkKeys('aaaaaaaaaa'),message('hello'),'nr1:req'))).status,404)
  assert.equal((await share.remote('x'.repeat(80*1024*1024))).status,404)
  // Turned off: only the home Wi-Fi.
  const off=share.setRemote(false);assert.equal(off.remote,false);assert.equal(off.peer,'')
  assert.equal((await share.remote(seal(keys,message('hello'),'nr1:req'))).status,404)
  assert.equal((await ask(st.port,keys,'hello')).ok,true)
  assert.equal(share.setRemote(true).peer,'novelreader-link-'+keys.id)
 }finally{share.stop();fs.rmSync(dir,{recursive:true,force:true})}
})

test('phone link: the text of one of my own books for the phone, a few chapters at a time; nothing else',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nr-share-')),configFile=path.join(dir,'share.json')
 const store={'local:0123456789abcdef01234567':{c2:'<p>two</p>',c1:'<p>one</p>',c10:'<p>ten</p>',cover:'x'},'n1':{'/ch/1':'<p>a source novel</p>'}}
 const books={list:async id=>Object.keys(store[id]||{}),get:async(id,p)=>(store[id]||{})[p]??null}
 const share=createEngineShare({configFile,port:0,addresses:()=>['192.168.1.5'],books,name:'PC'})
 try{
  const st=await share.enable(),keys=linkKeys(st.code),port=st.port
  const got=await ask(port,keys,'book-get',{id:'local:0123456789abcdef01234567',from:0})
  assert.deepEqual(got,{ok:true,data:{total:3,from:0,chapters:[{path:'c1',html:'<p>one</p>'},{path:'c2',html:'<p>two</p>'},{path:'c10',html:'<p>ten</p>'}]}})
  assert.deepEqual((await ask(port,keys,'book-get',{id:'local:0123456789abcdef01234567',from:2})).data.chapters,[{path:'c10',html:'<p>ten</p>'}])
  // Only the person's own books: not a source novel's downloads, not another file.
  assert.deepEqual(await ask(port,keys,'book-get',{id:'n1',from:0}),{ok:false,error:'Not a book of yours.'})
  assert.deepEqual(await ask(port,keys,'book-get',{id:'local:../../etc',from:0}),{ok:false,error:'Not a book of yours.'})
 }finally{share.disable?.();await share.stop?.()}
})
