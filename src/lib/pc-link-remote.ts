// The PC link from anywhere (the phone's side). Away from the home Wi-Fi, a sealed message to the
// PC (lib/pc-link.ts) goes through the internet: a data channel to the PC's window
// (features/link-remote.ts), opened through the connection server (PeerJS). One channel per PC,
// kept while it is used, closed after a minute and a half of silence. A message is a header (text)
// then its sealed text as bytes, in pieces of 64 KB (a library of several MB goes quickly).
import{iceConfig,validRelay}from'./party-net'
import{autoRelays,loadAutoRelay}from'./relay-auto'
import{lsGet}from'./util'

type Answer={status:number,body:string}
type Pending={resolve:(a:Answer)=>void,reject:(e:any)=>void,timer:any}
type Channel={id:string,peer:any,conn:any,ready:Promise<Channel>,pending:Map<string,Pending>,idle:any}
let chan:Channel|null=null
const IDLE=90e3

/** The PC's name on the connection server for a link (see electron/engine-share.cjs status().peer). */
export const pcPeerName=(linkId:string)=>'novelreader-link-'+linkId

/** Sends a sealed message [body] (with its id [reqId]) to the PC through the internet. */
export async function remoteAsk(linkId:string,reqId:string,body:string,timeout=15000):Promise<Answer>{
 const fake=(window as any).__linkRemote // tests: (name, body) => {status, body}
 if(typeof fake==='function')return fake(pcPeerName(linkId),body)
 const c=await open(pcPeerName(linkId),Math.min(timeout,15000))
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{c.pending.delete(reqId);reject(Error('timeout'))},timeout)
  c.pending.set(reqId,{resolve,reject,timer})
  try{sendFramed(c.conn,{id:reqId},new TextEncoder().encode(body))}catch(e){clearTimeout(timer);c.pending.delete(reqId);reject(e)}
  quiet(c)})}

function close(c:Channel|null=chan){
 if(!c)return
 if(chan===c)chan=null
 clearTimeout(c.idle)
 for(const p of c.pending.values()){clearTimeout(p.timer);p.reject(Error('closed'))}
 c.pending.clear()
 try{c.peer.destroy()}catch{}}
const quiet=(c:Channel)=>{clearTimeout(c.idle);c.idle=setTimeout(()=>close(c),IDLE)}
const CHUNK=64*1024
/** Sends a message on a raw data channel: its header (text), then its bytes in pieces. */
export function sendFramed(conn:any,head:Record<string,any>,bytes:Uint8Array){
 const n=Math.ceil(bytes.length/CHUNK)
 conn.send(JSON.stringify({...head,n,len:bytes.length}))
 for(let i=0;i<n;i++)conn.send(bytes.slice(i*CHUNK,(i+1)*CHUNK))}
/** Puts the pieces of each message back together, then gives its header and its text (none past [max] bytes). */
export function framer(done:(head:any,text:string)=>void,max=Infinity){
 let head:any=null,parts:Uint8Array[]=[],got=0
 const finish=()=>{const all=new Uint8Array(got);let o=0;for(const p of parts){all.set(p,o);o+=p.length}const h=head;head=null;parts=[];got=0;done(h,new TextDecoder().decode(all))}
 return(d:any)=>{
  if(typeof d==='string'){let h:any=null;try{h=JSON.parse(d)}catch{}if(!h||typeof h!=='object'||!(Number(h.n)>=0)||!(Number(h.len)<=max))return;head=h;parts=[];got=0;if(!h.n)finish();return}
  if(!head)return
  const u=d instanceof ArrayBuffer?new Uint8Array(d):ArrayBuffer.isView(d)?new Uint8Array(d.buffer,d.byteOffset,d.byteLength):null;if(!u)return
  parts.push(u);got+=u.length
  if(got>Number(head.len)){head=null;parts=[];got=0;return}
  if(parts.length>=Number(head.n))finish()}}

async function open(name:string,timeout:number):Promise<Channel>{
 if(chan&&chan.id===name&&!chan.peer.destroyed)return chan.ready
 close()
 await loadAutoRelay(3000)
 const{default:Peer}=await import('peerjs')
 let relay=null;try{relay=validRelay(JSON.parse(lsGet('partyRelay')||'null'))}catch{}
 const peer=new Peer({debug:0,config:iceConfig([relay,...autoRelays()])} as any)
 const c:Channel={id:name,peer,conn:null,ready:null as any,pending:new Map(),idle:null}
 c.ready=new Promise<Channel>((resolve,reject)=>{
  const fail=(e:any)=>{clearTimeout(tm);reject(e);close(c)}
  const tm=setTimeout(()=>fail(Error('timeout')),timeout)
  // peer-unavailable: the PC is off, NovelReader is closed on it, or "Reachable from anywhere" is off.
  peer.on('error',fail)
  peer.on('open',()=>{
   const conn=peer.connect(name,{reliable:true,serialization:'raw'});c.conn=conn
   conn.on('open',()=>{clearTimeout(tm);resolve(c)})
   conn.on('data',framer((h,text)=>{const p=c.pending.get(String(h.id));if(!p)return;c.pending.delete(String(h.id));clearTimeout(p.timer);p.resolve({status:Number(h.status)||500,body:text})}))
   conn.on('close',()=>close(c))
   conn.on('error',fail)})})
 c.ready.catch(()=>{})
 chan=c
 return c.ready}
