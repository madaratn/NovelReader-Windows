// The phone's side of the link with the PC (electron/engine-share.cjs). The link kept on the
// phone is http://<pc>:<port>/e/<code>: the code stays here. Every message goes sealed to
// POST /p/<id> (lib/pc-link-crypto.ts): the library and what the PC sends cannot be read or
// changed by others on the Wi-Fi, and a recorded message cannot be sent again.
import{linkKeys,seal,unseal,randomHex,type LinkKeys}from'./pc-link-crypto'
import{remoteAsk}from'./pc-link-remote'

export function linkParts(link:string){const m=/^(https?:\/\/[^/]+)\/e\/([a-z0-9]{10})$/.exec(String(link||''));return m?{origin:m[1],code:m[2]}:null}
const derived=new Map<string,Promise<LinkKeys>>()
export function keysOf(code:string){let k=derived.get(code);if(!k){k=linkKeys(code);derived.set(code,k);k.catch(()=>derived.delete(code))}return k}
/** An iPhone's videos through the PC: http://<pc>:<port>/e/<token> (a token derived from the code). */
export async function streamBase(link:string){const p=linkParts(link);if(!p)return'';return p.origin+'/e/'+(await keysOf(p.code)).stream}

// away: the PC cannot be reached; refused: it does not know this link (another code, or a PC
// app older than 0.42); pc: it answered with an error of its own.
export class PcLinkError extends Error{kind:'away'|'refused'|'pc';constructor(kind:'away'|'refused'|'pc',message:string){super(message);this.kind=kind}}
let skew=0 // the PC's clock minus this phone's, learnt when the PC says they differ
// Two ways to the PC: its address on the home Wi-Fi, and through the internet (lib/pc-link-remote.ts,
// from anywhere). The same sealed message may go both ways at once: the PC does it once (it refuses
// a message it already received), and the first answer wins.
let route:''|'wifi'|'internet'='',wifiDownUntil=0
/** How the PC was reached last ('' before the first answer). */
export const lastRoute=()=>route
const RANK={refused:3,pc:2,away:1}

async function wifiPost(origin:string,id:string,body:string,timeout:number){
 const ctl=new AbortController(),tm=setTimeout(()=>ctl.abort(),timeout)
 try{const r=await fetch(origin+'/p/'+id,{method:'POST',headers:{'Content-Type':'text/plain'},body,signal:ctl.signal});return{status:r.status,text:await r.text()}}
 finally{clearTimeout(tm)}}

function both(origin:string,keys:LinkKeys,nonce:string,body:string,timeout:number):Promise<{out:any,via:'wifi'|'internet'}>{
 return new Promise((resolve,reject)=>{
  let open=0,settled=false,remote=false,worst:PcLinkError|null=null,kick:any=null
  const finish=()=>{if(!settled&&open<=0&&(remote||Date.now()<wifiDownUntil)){settled=true;clearTimeout(kick);reject(worst||new PcLinkError('away','The PC could not be reached.'))}}
  const failed=(e:PcLinkError)=>{open--;if(!worst||RANK[e.kind]>RANK[worst.kind])worst=e;if(!remote)go();finish()}
  const answered=async(text:string,via:'wifi'|'internet')=>{
   let out:any;try{out=await unseal(keys,text,'nr1:res:'+nonce)}catch{failed(new PcLinkError('refused','The PC did not recognise this link.'));return}
   // (The other way got there first: its answer is the one that counts.)
   if(out?.error==='Already received.'){failed(new PcLinkError('pc','The PC refused the request.'));return}
   if(settled)return
   settled=true;clearTimeout(kick);route=via;resolve({out,via})}
  const go=()=>{if(remote||settled)return;remote=true;open++
   remoteAsk(keys.id,nonce,body,timeout).then(r=>{if(r.status===200)answered(r.body,'internet');else failed(new PcLinkError(r.status===404?'refused':'pc','HTTP '+r.status))},e=>failed(new PcLinkError('away',String(e?.message||e))))}
  // The home Wi-Fi, unless it was just found out of reach (tried again after a minute).
  if(Date.now()>=wifiDownUntil){open++
   wifiPost(origin,keys.id,body,timeout).then(r=>{if(r.status===200){wifiDownUntil=0;answered(r.text,'wifi')}else failed(new PcLinkError(r.status===404?'refused':'pc','HTTP '+r.status))},e=>{wifiDownUntil=Date.now()+60e3;failed(new PcLinkError('away',String(e?.message||e)))})}
  // Through the internet: at once when that is how the PC was reached last (or the Wi-Fi is out of reach), else if the Wi-Fi has not answered within 2.5 s.
  kick=setTimeout(go,route==='internet'||Date.now()<wifiDownUntil?0:2500)})}

export async function pcAsk(link:string,op:string,data?:any,timeout=15000):Promise<any>{
 const p=linkParts(link);if(!p)throw new PcLinkError('refused','No PC linked.')
 const keys=await keysOf(p.code)
 for(let attempt=0;attempt<2;attempt++){
  const nonce=randomHex(16),body=await seal(keys,{v:1,op,ts:Date.now()+skew,nonce,data},'nr1:req')
  const{out}=await both(p.origin,keys,nonce,body,timeout)
  if(out?.ok)return out.data
  if(out?.error==='clock'&&attempt===0&&Number(out.now)){skew=Number(out.now)-Date.now();continue}
  throw new PcLinkError('pc',String(out?.error||'The PC refused the request.'))
 }
 throw new PcLinkError('pc','The PC refused the request.')
}
