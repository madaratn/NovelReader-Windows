// Watch party: how the devices reach each other.
// WebRTC first tries a direct path: each device learns its public address from a STUN
// server and the two talk straight to each other. Some networks prevent that (4G and
// other networks that give a new public address for every contact, strict routers,
// company networks): then the connection can only go through a relay (a TURN server)
// that both reach. The free relay PeerJS used to offer no longer exists (checked with
// scripts/relay-check.cjs), so the relay is one the host sets in the options; the host
// gives it to the guests with the welcome, for the calls of the party (voice, cameras,
// stream). A guest does not need it to reach the host: the host's relayed address is
// enough. The password of a relay never appears in a report.

export type Relay={urls:string,username:string,credential:string}
export type Link={via:'direct'|'relay',rtt:number|null}
export type Level='good'|'ok'|'weak'|''

// Two STUN providers: one that does not answer does not leave a device without its address.
export const STUN:RTCIceServer[]=[{urls:['stun:stun.l.google.com:19302','stun:stun1.l.google.com:19302']},{urls:'stun:stun.cloudflare.com:3478'}]

/** A relay as typed in the options: one or more turn: / turns: addresses, a user and a password. */
export function validRelay(r:any):Relay|null{
 if(!r||typeof r!=='object')return null
 const urls=String(r.urls||'').split(/[\s,]+/).map(x=>x.trim()).filter(Boolean)
 if(!urls.length||urls.length>6||!urls.every(u=>/^turns?:[A-Za-z0-9.\-[\]:]+(\?transport=(udp|tcp))?$/i.test(u)))return null
 const username=String(r.username||'').trim().slice(0,200),credential=String(r.credential||'').slice(0,200)
 if(!username||!credential)return null
 return{urls:urls.join(' '),username,credential}
}
export const relayServers=(r:Relay|null|undefined):RTCIceServer[]=>r?[{urls:r.urls.split(' '),username:r.username,credential:r.credential}]:[]
export function iceConfig(relays:(Relay|null|undefined)[],policy:'all'|'relay'='all'):RTCConfiguration{
 const seen=new Set<string>(),list:Relay[]=[]
 for(const r of relays)if(r&&!seen.has(r.urls+'|'+r.username)){seen.add(r.urls+'|'+r.username);list.push(r)}
 return{iceServers:[...STUN,...list.flatMap(relayServers)],iceTransportPolicy:policy,sdpSemantics:'unified-plan'} as RTCConfiguration
}
/** The address of a relay without what identifies the account (for a report). */
export const relayLabel=(r:Relay|null|undefined)=>r?r.urls.split(' ').map(u=>u.replace(/^(turns?:)([^:?]+)/i,(_,p,h)=>p+h)).join(', '):''

/** Which path a connection took, and its round trip, from its statistics. */
export function linkFromStats(stats:{forEach:(f:(r:any)=>void)=>void,get?:(id:string)=>any}):Link|null{
 const all=new Map<string,any>();stats.forEach((r:any)=>{if(r&&r.id)all.set(r.id,r)})
 let pair:any=null
 for(const r of all.values())if(r.type==='transport'&&r.selectedCandidatePairId){pair=all.get(r.selectedCandidatePairId)||null;if(pair)break}
 if(!pair)for(const r of all.values())if(r.type==='candidate-pair'&&r.state==='succeeded'&&(r.selected||r.nominated)){pair=r;break}
 if(!pair)return null
 const local=all.get(pair.localCandidateId),remote=all.get(pair.remoteCandidateId)
 const via=local?.candidateType==='relay'||remote?.candidateType==='relay'?'relay':'direct'
 const rtt=typeof pair.currentRoundTripTime==='number'?Math.round(pair.currentRoundTripTime*1000):null
 return{via,rtt}
}
export async function linkOf(pc:RTCPeerConnection|null|undefined):Promise<Link|null>{
 if(!pc||pc.connectionState==='closed')return null
 try{return linkFromStats(await pc.getStats())}catch{return null}
}
/** How good a round trip is for watching together (a stream, a voice). */
export function linkLevel(rtt:number|null|undefined):Level{if(rtt==null||!Number.isFinite(rtt))return'';return rtt<200?'good':rtt<450?'ok':'weak'}

// ---- "Test my connection" ------------------------------------------------------------
// public: a STUN server told this device its public address (no: the network blocks UDP).
// changing: two STUN servers saw two different public ports for the same socket: the
// network gives a new address for every contact (symmetric NAT, frequent on 4G); a
// direct connection with a friend in the same case fails without a relay (null: unknown).
// relay: what the relay answered on (only when one is set).
export type NetTest={public:boolean,changing:boolean|null,relay:{set:boolean,udp:boolean,tcp:boolean,tls:boolean},ms:number,errors:string[]}
export function readCandidates(lines:string[],relaySet:boolean,stats:any[]=[],stunFailed=false):Omit<NetTest,'ms'|'errors'>{
 const srflx=new Map<string,Set<string>>()
 let pub=false
 const relay={set:relaySet,udp:false,tcp:false,tls:false}
 for(const line of lines){
  const m=/candidate:\S+ \d+ (\w+) \d+ (\S+) (\d+) typ (\w+)(?: raddr (\S+) rport (\d+))?/i.exec(line);if(!m)continue
  const[,proto,addr,port,type,raddr,rport]=m
  if(type==='srflx'){pub=true;const base=(raddr||'')+':'+(rport||'');if(!srflx.has(base))srflx.set(base,new Set());srflx.get(base)!.add(addr+':'+port)}
  if(type==='relay'){if(proto.toLowerCase()==='udp')relay.udp=true;else relay.tcp=true}
 }
 // (The protocol between this device and the relay is only in the statistics: udp, tcp or tls.)
 for(const s of stats)if(s&&s.type==='local-candidate'&&s.candidateType==='relay'){const p=String(s.relayProtocol||'').toLowerCase();if(p==='udp')relay.udp=true;else if(p==='tcp')relay.tcp=true;else if(p==='tls')relay.tls=true}
 // The STUN servers are asked from the same socket. The same public address for all of them
 // is given once (identical candidates are merged); two different ones mean a new address
 // for every contact. With a server that did not answer, nothing can be said.
 let changing:boolean|null=null
 if([...srflx.values()].some(set=>set.size>1))changing=true
 else if(pub&&!stunFailed)changing=false
 return{public:pub,changing,relay}
}
export async function netTest(cfg:RTCConfiguration,relaySet:boolean,ms=7000):Promise<NetTest>{
 const t0=Date.now(),lines:string[]=[],errors:string[]=[]
 let pc:RTCPeerConnection|null=null
 try{
  pc=new RTCPeerConnection(cfg)
  pc.onicecandidate=e=>{if(e.candidate&&e.candidate.candidate)lines.push(e.candidate.candidate)}
  ;(pc as any).onicecandidateerror=(e:any)=>{if(errors.length<6)errors.push(String(e.errorCode||'')+' '+String(e.errorText||'').slice(0,80)+' '+String(e.url||'').replace(/\?.*$/,''))}
  pc.createDataChannel('test');await pc.setLocalDescription(await pc.createOffer())
  await new Promise<void>(r=>{const tm=setTimeout(r,ms);pc!.onicegatheringstatechange=()=>{if(pc!.iceGatheringState==='complete'){clearTimeout(tm);r()}}})
  const stats:any[]=[];try{(await pc.getStats()).forEach((s:any)=>stats.push(s))}catch{}
  return{...readCandidates(lines,relaySet,stats,errors.some(e=>/stun:/i.test(e))),ms:Date.now()-t0,errors}
 }catch(e:any){return{public:false,changing:null,relay:{set:relaySet,udp:false,tcp:false,tls:false},ms:Date.now()-t0,errors:[...errors,String(e?.message||e)]}}
 finally{try{pc?.close()}catch{}}
}
/** What the test means, in one sentence (the key of a message). */
export function netVerdict(n:NetTest):'blocked'|'relay-needed'|'relay-broken'|'good'|'good-relay'{
 const relayOk=n.relay.udp||n.relay.tcp||n.relay.tls
 if(n.relay.set&&!relayOk)return'relay-broken'
 if(!n.public&&!relayOk)return'blocked'
 if(n.changing&&!relayOk)return'relay-needed'
 return relayOk?'good-relay':'good'
}
