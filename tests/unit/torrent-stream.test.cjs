// Torrents follow the playback (electron/torrent-manager.cjs, 0.60): an answer covers a window of
// the file, the background download stays a bounded distance ahead of the position asked, and
// the rest of the file is not fetched. A seeder and the manager talk over 127.0.0.1.
const test=require('node:test')
const assert=require('node:assert')
const fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto')
const{answerRange,aheadPieces,createTorrentManager,WINDOW,READAHEAD,UPLOAD_LIMIT}=require('../../electron/torrent-manager.cjs')

test('answerRange: at most a window from the position asked, 200 without a Range, 416 outside',()=>{
 const size=100e6
 assert.deepStrictEqual(answerRange('bytes=0-',size),{status:206,start:0,end:WINDOW-1})
 assert.deepStrictEqual(answerRange('bytes=50000000-',size),{status:206,start:50e6,end:50e6+WINDOW-1})
 assert.deepStrictEqual(answerRange('bytes=10-20',size),{status:206,start:10,end:20})
 assert.deepStrictEqual(answerRange('bytes=99999990-',size),{status:206,start:99999990,end:size-1})
 assert.deepStrictEqual(answerRange('bytes=-500',size),{status:206,start:size-500,end:size-1}) // the end of the file (MP4 index)
 assert.deepStrictEqual(answerRange(undefined,size),{status:200,start:0,end:size-1})
 assert.deepStrictEqual(answerRange('bytes=200000000-',size),{status:416})
 assert.strictEqual(WINDOW,16*1024*1024);assert.strictEqual(READAHEAD,96*1024*1024);assert.strictEqual(UPLOAD_LIMIT,128*1024)
})

test('aheadPieces: from the position, within the file (a file inside a season pack)',()=>{
 const file={offset:10*1024*1024,length:100*1024*1024},P=1024*1024
 assert.deepStrictEqual(aheadPieces(file,P,0,8*P),[10,17])
 assert.deepStrictEqual(aheadPieces(file,P,95*P,8*P),[105,109]) // stops at the end of the file
})

test('a torrent streams: the answer is a window, the download stays near the position asked',{timeout:120000},async()=>{
 const{default:WebTorrent}=await import('webtorrent')
 const MB=1024*1024,data=crypto.randomBytes(24*MB)
 const seeder=new WebTorrent({dht:false,tracker:false,lsd:false,utp:false,webSeeds:false})
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nr-torrent-'))
 const src=path.join(dir,'seed');fs.mkdirSync(src)
 fs.writeFileSync(path.join(src,'clip.mp4'),data)
 const seeded=await new Promise((ok,ko)=>{seeder.on('error',ko);seeder.seed(path.join(src,'clip.mp4'),{pieceLength:256*1024,announce:[],private:false},ok)})
 await new Promise(r=>seeder.listening?r():seeder.once('listening',r))
 const port=seeder.address().port
 const tm=createTorrentManager({cacheRoot:path.join(dir,'cache'),window:2*MB,readahead:6*MB,clientOptions:{dht:false,tracker:false,lsd:false}})
 try{
  const magnet='magnet:?xt=urn:btih:'+seeded.infoHash+'&dn=clip.mp4&x.pe=127.0.0.1:'+port
  const info=await tm.start({magnet})
  assert.strictEqual(info.size,data.length)
  const r=await fetch(info.streamUrl,{headers:{Range:'bytes=0-'}})
  assert.strictEqual(r.status,206)
  assert.strictEqual(r.headers.get('content-range'),'bytes 0-'+(2*MB-1)+'/'+data.length)
  const body=Buffer.from(await r.arrayBuffer())
  assert.strictEqual(body.length,2*MB)
  assert.ok(body.equals(data.subarray(0,2*MB)),'the bytes of the file')
  // The background download stops a bounded distance ahead (6 MB + a piece), not the 24 MB file.
  await new Promise(res=>setTimeout(res,2500))
  const after=(await tm.status(info.sessionId)).downloaded
  assert.ok(after>=2*MB&&after<=7*MB,'downloaded '+after+' bytes after the first window')
  // Further in the file: the window moves there, and still not the whole file.
  const r2=await fetch(info.streamUrl,{headers:{Range:'bytes='+(12*MB)+'-'}})
  assert.strictEqual(r2.headers.get('content-range'),'bytes '+(12*MB)+'-'+(14*MB-1)+'/'+data.length)
  const b2=Buffer.from(await r2.arrayBuffer())
  assert.ok(b2.equals(data.subarray(12*MB,14*MB)))
  await new Promise(res=>setTimeout(res,2500))
  const later=(await tm.status(info.sessionId)).downloaded
  assert.ok(later<=14*MB,'downloaded '+later+' bytes after the second window')
 }finally{
  await tm.shutdown()
  await new Promise(r=>seeder.destroy(r))
  fs.rmSync(dir,{recursive:true,force:true})
 }
})
