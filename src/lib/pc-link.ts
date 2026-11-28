// The phone's side of the link with the PC (electron/engine-share.cjs). The link kept on the
// phone is http://<pc>:<port>/e/<code>: the code stays here. Every message goes sealed to
// POST /p/<id> (lib/pc-link-crypto.ts): the library and what the PC sends cannot be read or
// changed by others on the Wi-Fi, and a recorded message cannot be sent again.
import{linkKeys,seal,unseal,randomHex,type LinkKeys}from'./pc-link-crypto'

export function linkParts(link:string){const m=/^(https?:\/\/[^/]+)\/e\/([a-z0-9]{10})$/.exec(String(link||''));return m?{origin:m[1],code:m[2]}:null}
const derived=new Map<string,Promise<LinkKeys>>()
export function keysOf(code:string){let k=derived.get(code);if(!k){k=linkKeys(code);derived.set(code,k);k.catch(()=>derived.delete(code))}return k}
/** An iPhone's videos through the PC: http://<pc>:<port>/e/<token> (a token derived from the code). */
export async function streamBase(link:string){const p=linkParts(link);if(!p)return'';return p.origin+'/e/'+(await keysOf(p.code)).stream}

// away: the PC cannot be reached; refused: it does not know this link (another code, or a PC
// app older than 0.42); pc: it answered with an error of its own.
export class PcLinkError extends Error{kind:'away'|'refused'|'pc';constructor(kind:'away'|'refused'|'pc',message:string){super(message);this.kind=kind}}
let skew=0 // the PC's clock minus this phone's, learnt when the PC says they differ
export async function pcAsk(link:string,op:string,data?:any,timeout=15000):Promise<any>{
 const p=linkParts(link);if(!p)throw new PcLinkError('refused','No PC linked.')
 const keys=await keysOf(p.code)
 for(let attempt=0;attempt<2;attempt++){
  const nonce=randomHex(16),body=await seal(keys,{v:1,op,ts:Date.now()+skew,nonce,data},'nr1:req')
  const ctl=new AbortController(),tm=setTimeout(()=>ctl.abort(),timeout)
  let status=0,text=''
  try{const r=await fetch(p.origin+'/p/'+keys.id,{method:'POST',headers:{'Content-Type':'text/plain'},body,signal:ctl.signal});status=r.status;text=await r.text()}
  catch(e:any){throw new PcLinkError('away',String(e?.message||e))}
  finally{clearTimeout(tm)}
  if(status===404)throw new PcLinkError('refused','The PC did not recognise this link.')
  if(status!==200)throw new PcLinkError('pc','HTTP '+status)
  let out:any;try{out=await unseal(keys,text,'nr1:res:'+nonce)}catch{throw new PcLinkError('refused','The PC did not recognise this link.')}
  if(out?.ok)return out.data
  if(out?.error==='clock'&&attempt===0&&Number(out.now)){skew=Number(out.now)-Date.now();continue}
  throw new PcLinkError('pc',String(out?.error||'The PC refused the request.'))
 }
 throw new PcLinkError('pc','The PC refused the request.')
}
