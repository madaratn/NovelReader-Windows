// The PC link from anywhere (this PC's side). While the phone link is on (Settings › Phone link)
// and "Reachable from anywhere" is not turned off, this window keeps a place on the connection
// server (PeerJS, as Watch together does), under a name made from the link's key. Away from the
// home Wi-Fi, the phone connects to it (lib/pc-link-remote.ts) and sends the same sealed messages
// as at home; electron/engine-share.cjs answers them. Without the code nothing can be read or
// sent, and the data goes straight between the two devices (or through a relay).
import{iceConfig,validRelay}from'../lib/party-net'
import{autoRelays,loadAutoRelay}from'../lib/relay-auto'
import{lsGet}from'../lib/util'
import{framer,sendFramed}from'../lib/pc-link-remote'

const api=()=>(window as any).novelReader
let peer:any=null,peerId='',starting=false,timer:any=null,conns=0
const MAX_CONNS=4,IDLE=5*60e3,MAX_BYTES=75*1024*1024

/** Started once by the app on a PC: follows the phone link's settings (checked every 30 s, and when they change). */
export function startLinkRelay(){
 if(timer||!api()?.shareStatus||!api()?.shareRemote)return
 const check=async()=>{try{const st=await api().shareStatus();await want(st?.enabled&&st?.peer?String(st.peer):'')}catch{}}
 timer=setInterval(check,30000);window.addEventListener('nr-share-changed',check);check()}

async function want(id:string){
 if(id&&id===peerId&&peer&&!peer.destroyed)return
 stop();if(!id||starting)return
 starting=true
 try{
  await loadAutoRelay(3000)
  const{default:Peer}=await import('peerjs')
  let relay=null;try{relay=validRelay(JSON.parse(lsGet('partyRelay')||'null'))}catch{}
  const p=new Peer(id,{debug:0,config:iceConfig([relay,...autoRelays()])})
  peer=p;peerId=id
  p.on('connection',(c:any)=>serve(c))
  // The link with the server drops now and then: registered again under the same name.
  p.on('disconnected',()=>setTimeout(()=>{if(peer===p&&!p.destroyed&&p.disconnected)try{p.reconnect()}catch{}},3000))
  // Name taken (this PC's previous session not yet forgotten by the server), no network: tried again by the next check.
  p.on('error',(e:any)=>{if(peer===p&&['unavailable-id','network','server-error','socket-error','socket-closed'].includes(String(e?.type)))stop()})
 }catch{stop()}finally{starting=false}}

function stop(){const p=peer;peer=null;peerId='';try{p?.destroy()}catch{}}

function serve(c:any){
 if(conns>=MAX_CONNS){try{c.close()}catch{}return}
 conns++
 let busy=0,ended=false,idle:any=null
 const end=()=>{if(ended)return;ended=true;conns=Math.max(0,conns-1);clearTimeout(idle)}
 const quiet=()=>{clearTimeout(idle);idle=setTimeout(()=>{try{c.close()}catch{}end()},IDLE)}
 quiet()
 c.on('data',framer(async(h:any,text:string)=>{
  if(typeof h.id!=='string'||!/^[0-9a-f]{16,64}$/.test(h.id)||!text||busy>=4)return
  busy++;quiet()
  try{const r=await api().shareRemote(text);sendFramed(c,{id:h.id,status:Number(r?.status)||500},new TextEncoder().encode(String(r?.body||'')))}
  catch{try{sendFramed(c,{id:h.id,status:500},new Uint8Array(0))}catch{}}
  finally{busy--}},MAX_BYTES))
 c.on('close',end);c.on('error',end)}
