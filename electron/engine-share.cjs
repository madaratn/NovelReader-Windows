// "Videos on your iPhone through this PC": the video engine only listens on this PC
// (127.0.0.1:4567) and cannot run on an iPhone, so a small relay on the home network
// forwards the phone's requests to it:  http://<pc>:<port>/e/<code>/<path>
//   -> http://127.0.0.1:4567/<path>.
// Off until the person turns it on in Settings. The code shown there (kept between starts, so
// the phone stays linked) never travels on the network (0.42): the phone's messages (library
// sync, "Continue on my phone") go to POST /p/<id>, sealed with a key both sides derive from
// the code (pc-link-crypto.cjs): read by no one else on the Wi-Fi, refused when changed, made
// without the code, or replayed. An iPhone's video streams use /e/<token>/ (a token derived
// from the code too; reading only). HLS playlists are rewritten so that the segments come back
// through the relay too. A phone app older than 0.42 is told to update.
const http=require('http')
const os=require('os')
const fs=require('fs')
const path=require('path')
const crypto=require('crypto')
const {linkKeys,linkKeysAsync,seal,unseal}=require('./pc-link-crypto.cjs')

const DEFAULT_PORT=4580
const MAX_SYNC=50*1024*1024
const ALPHABET='abcdefghjkmnpqrstuvwxyz23456789' // no look-alikes (0/o, 1/l/i)
const newCode=()=>Array.from(crypto.randomBytes(10),b=>ALPHABET[b%ALPHABET.length]).join('')
function lanAddresses(){const all=[];for(const list of Object.values(os.networkInterfaces()))for(const a of list||[])if(a.family==='IPv4'&&!a.internal)all.push(a.address)
 return all.sort((a,b)=>(/^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(b)?1:0)-(/^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(a)?1:0))}

function createEngineShare({configFile,enginePort=4567,engineHost='127.0.0.1',port=DEFAULT_PORT,addresses=lanAddresses,log=()=>{},sync=null,books=null,name=os.hostname()}){
 const readCfg=()=>{try{return JSON.parse(fs.readFileSync(configFile,'utf8'))||{}}catch{return {}}}
 const writeCfg=c=>{fs.mkdirSync(path.dirname(configFile),{recursive:true});fs.writeFileSync(configFile,JSON.stringify(c))}
 let server=null,listening=0,lastSeen=0,lastFrom='',inbox=[]
 const code=()=>{const c=readCfg();if(!/^[a-z0-9]{10}$/.test(c.code||'')){c.code=newCode();writeCfg(c)}return c.code}
 // What the code gives (derived once per code: slow on purpose).
 let keys=null,keysOf=''
 const linkNow=()=>{const c=code();if(keysOf!==c){keys=linkKeys(c);keysOf=c}return keys}
 const same=(a,b)=>a.length===b.length&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b))
 const seen=new Map() // nonces of the last 20 minutes: a recorded message cannot be sent again
 const UPDATE='Mets à jour NovelReader sur ce téléphone (0.42 ou plus récent) pour garder le lien avec ce PC. / Update NovelReader on this phone (0.42 or newer) to keep it linked to this PC.'
 // A sealed message (the body of POST /p/<id>, or the same text arriving through the
 // internet, see remote()): {status:404} when it does not open with this link's key.
 async function answer(text,k,from){
  let msg;try{msg=unseal(k,text,'nr1:req')}catch{return{status:404,body:''}}
  const nonce=typeof msg?.nonce==='string'&&/^[0-9a-f]{16,64}$/.test(msg.nonce)?msg.nonce:''
  const reply=body=>({status:200,body:seal(k,body,'nr1:res:'+nonce)})
  const now=Date.now()
  if(!nonce||msg.v!==1)return reply({ok:false,error:'Invalid message.'})
  // (Clocks more than ten minutes apart: the phone is told the PC's time and asks again.)
  if(!(Math.abs(now-Number(msg.ts))<=10*60e3))return reply({ok:false,error:'clock',now})
  for(const[n,t]of seen)if(now-t>20*60e3)seen.delete(n)
  // (The phone may send the same message both ways at once, home Wi-Fi and internet: it is done once.)
  if(seen.has(nonce))return reply({ok:false,error:'Already received.'})
  seen.set(nonce,now);if(seen.size>5000)seen.delete(seen.keys().next().value)
  lastSeen=now;lastFrom=from
  try{
   if(msg.op==='hello')return reply({ok:true,data:{app:'NovelReader',device:name,sync:!!sync}})
   // What the PC sent to the phone ("Continue on my phone"): the phone asks every few seconds while it is open.
   if(msg.op==='inbox'){const after=Number(msg.data&&msg.data.after)||0;return reply({ok:true,data:{now,items:inbox.filter(x=>x.at>after)}})}
   if(msg.op==='sync-get'&&sync)return reply({ok:true,data:(await sync.read())||null})
   if(msg.op==='sync-put'&&sync)return reply({ok:true,data:await sync.write(msg.data)})
   // The text of one of the person's own books (EPUB / TXT opened on this PC), for the phone:
   // only books (local:<hash>), only their chapters (c1..cN), a few at a time.
   if(msg.op==='book-get'&&books){
    const d=msg.data||{},id=String(d.id||''),from=Math.max(0,Number(d.from)||0)
    if(!/^local:[0-9a-f]{8,64}$/.test(id))return reply({ok:false,error:'Not a book of yours.'})
    const all=(await books.list(id)).filter(p=>/^c\d{1,6}$/.test(p)).sort((a,b)=>Number(a.slice(1))-Number(b.slice(1)))
    const chapters=[];let size=0
    for(const p of all.slice(from)){if(chapters.length&&(size>4*1024*1024||chapters.length>=200))break;const html=await books.get(id,p);if(typeof html!=='string')continue;chapters.push({path:p,html});size+=html.length}
    return reply({ok:true,data:{total:all.length,from,chapters}})}
   return reply({ok:false,error:'Unknown request.'})
  }catch(e){return reply({ok:false,error:String(e&&e.message||e)})}
 }
 function sealed(req,res,k){
  const chunks=[];let size=0
  req.on('data',d=>{size+=d.length;if(size>MAX_SYNC*1.4+4096){req.destroy();return}chunks.push(d)})
  req.on('end',async()=>{
   const out=await answer(Buffer.concat(chunks).toString('utf8'),k,String(req.socket.remoteAddress||'').replace(/^::ffff:/,''))
   if(out.status!==200){res.writeHead(out.status);res.end();return}
   res.writeHead(200,{'Content-Type':'text/plain','Content-Length':Buffer.byteLength(out.body)});res.end(out.body)
  })
 }
 // From anywhere: the phone reaches this PC through the internet (a data channel to the app's
 // window, src/features/link-remote.ts), with the same sealed messages, while the link is on.
 async function remote(text){
  if(!server||!remoteOn())return{status:404,body:''}
  if(typeof text!=='string'||text.length>MAX_SYNC*1.4+4096)return{status:404,body:''}
  return answer(text,linkNow(),'internet')
 }
 const remoteOn=()=>readCfg().remote!==false
 function setRemote(on){const c=readCfg();c.remote=!!on;writeCfg(c);return status()}

 function handle(req,res){
  res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Headers','*');res.setHeader('Access-Control-Allow-Methods','GET,POST,HEAD,OPTIONS');res.setHeader('Access-Control-Expose-Headers','Content-Length,Content-Range')
  if(req.method==='OPTIONS'){res.writeHead(204);res.end();return}
  const k=linkNow()
  // Same answer for a wrong code, a wrong address and a message that does not open: nothing to learn from outside.
  const p=/^\/p\/([0-9a-f]{16})$/.exec(req.url||'')
  if(p){if(req.method!=='POST'||!same(p[1],k.id)){res.writeHead(404);res.end();return}return sealed(req,res,k)}
  const m=/^\/e\/([a-z0-9]+)(\/.*)$/.exec(req.url||'')
  if(!m||!(m[2].startsWith('/api/v1/')||m[2].startsWith('/nr/'))){res.writeHead(404);res.end();return}
  // A phone app older than 0.42 (the code itself in the address): told to update, nothing else.
  if(same(m[1],code())){const out=JSON.stringify({error:UPDATE});res.writeHead(426,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(out)});res.end(out);return}
  // An iPhone's videos: the engine, for reading only.
  if(!same(m[1],k.stream)||m[2].startsWith('/nr/')||!['GET','HEAD'].includes(req.method)){res.writeHead(404);res.end();return}
  lastSeen=Date.now();lastFrom=String(req.socket.remoteAddress||'').replace(/^::ffff:/,'')
  const headers={};for(const k of['range','content-type','content-length','accept'])if(req.headers[k])headers[k]=req.headers[k]
  const up=http.request({host:engineHost,port:enginePort,path:m[2],method:req.method,headers},r=>{
   const type=String(r.headers['content-type']||'')
   const self='http://'+(req.headers.host||addresses()[0]+':'+listening)+'/e/'+m[1]+'/'
   if(/mpegurl/i.test(type)||/\/api\/v1\/hls\?/.test(m[2])&&!/video|octet/i.test(type)){
    let body='';r.setEncoding('utf8');r.on('data',d=>{body+=d});r.on('end',()=>{const out=body.replace(new RegExp('http://(?:127\\.0\\.0\\.1|localhost):'+enginePort+'/','g'),self);res.writeHead(r.statusCode||200,{'Content-Type':type||'application/vnd.apple.mpegurl','Content-Length':Buffer.byteLength(out)});res.end(out)});return}
   const h={};for(const k of['content-type','content-length','content-range','accept-ranges'])if(r.headers[k])h[k]=r.headers[k]
   res.writeHead(r.statusCode||200,h);r.pipe(res)
  })
  up.on('error',e=>{log('engine not reachable',e.message);try{res.writeHead(502,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'The video engine of the PC is not running.'}))}catch{}})
  res.on('close',()=>{if(!res.writableEnded)up.destroy()})
  req.pipe(up)
 }
 function listen(p){return new Promise((resolve,reject)=>{const s=http.createServer(handle);s.once('error',reject);s.listen(p,'0.0.0.0',()=>{server=s;listening=s.address().port;resolve(listening)})})}
 async function start(){
  if(server)return listening
  // (The key is derived before the first phone asks, off the app's thread.)
  try{const c=code();if(keysOf!==c){const k=await linkKeysAsync(c);if(code()===c){keys=k;keysOf=c}}}catch{}
  // The usual port, so the address typed on the phone stays the same; another one if it is taken.
  try{return await listen(port)}catch(e){if(e.code!=='EADDRINUSE')throw e;return listen(0)}
 }
 function stop(){try{server&&server.close()}catch{}server=null;listening=0}
 function status(){
  const on=!!server,c=code(),ips=addresses()
  return{enabled:on,port:listening,code:c,addresses:on?ips.map(ip=>ip+':'+listening):[],link:on&&ips[0]?ips[0]+':'+listening+'/'+c:'',lastSeen,lastFrom,remote:remoteOn(),peer:on&&remoteOn()?'novelreader-link-'+linkNow().id:''}
 }
 async function enable(){const c=readCfg();c.enabled=true;writeCfg(c);await start();return status()}
 function disable(){const c=readCfg();c.enabled=false;writeCfg(c);stop();return status()}
 // A new code: phones linked before must be linked again.
 function renew(){const c=readCfg();c.code=newCode();writeCfg(c);return status()}
 // At app start: back on if it was on.
 async function restore(){if(readCfg().enabled){try{await start()}catch(e){log('share not started',e.message)}}return status()}
 // Kept 10 minutes, a handful at most: a phone that opens later does not get old requests.
 function send(item){
  if(!server)throw new Error('Turn on the phone link first (Settings).')
  if(!item||typeof item!=='object'||!['books','anime','series','movies'].includes(item.kind)||!item.id)throw new Error('Nothing to send.')
  // Polling uses `after=<timestamp>`: two sends in the same millisecond must get
  // different cursors, otherwise the second one is silently skipped on the phone.
  const now=Math.max(Date.now(),(inbox[inbox.length-1]?.at||0)+1)
  const x={at:now,kind:item.kind,id:String(item.id).slice(0,400),name:String(item.name||'').slice(0,300),sub:String(item.sub||'').slice(0,300),url:String(item.url||'').slice(0,2000),next:!!item.next}
  inbox=[...inbox.filter(y=>now-y.at<10*60*1000),x].slice(-5)
  return{ok:true,at:now,phoneSeen:lastSeen}
 }
 return{status,enable,disable,renew,restore,stop,send,remote,setRemote}
}
// "192.168.1.5:4580/abcdefghjk" (as shown on the PC; spaces, http:// and capitals forgiven) -> base address.
function parseLink(text){
 const m=/^(?:https?:\/\/)?((?:\d{1,3}\.){3}\d{1,3}|[a-z0-9.-]+):(\d{2,5})\/(?:e\/)?([a-z0-9]{10})\/?$/i.exec(String(text||'').trim().replace(/\s+/g,''))
 return m?'http://'+m[1].toLowerCase()+':'+m[2]+'/e/'+m[3].toLowerCase():''
}
module.exports={createEngineShare,parseLink,DEFAULT_PORT}
