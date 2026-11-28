// The automatic relay (relay/worker.js, a small service on Cloudflare). When two connections
// cannot reach each other directly (4G, strict routers, school or company networks), the calls
// of Watch together and the link between the PC and the phone go through a relay. This one
// needs no account: the app asks it for an access valid for a day (kept here until it nearly
// ends). Its address is published on the relay-config branch by the "Deploy relay" workflow;
// before that, there is none and nothing changes. A relay typed in the options comes first.
import type{Relay}from'./party-net'

const CONFIG='https://raw.githubusercontent.com/madaratn/NovelReader-Windows/relay-config/relay.json'
const KEY='relayAuto',URL_KEY='relayAutoUrl',HOUR=3600e3
type Got={relays:Relay[],expires:number}
const read=():Got|null=>{try{const g=JSON.parse(localStorage.getItem(KEY)||'null');return g&&Array.isArray(g.relays)&&g.relays.length&&Number(g.expires)>Date.now()+HOUR?g:null}catch{return null}}
let pending:Promise<Relay[]>|null=null

/** The automatic relay as known now (an empty list when there is none, or its access ends within the hour). */
export function autoRelays():Relay[]{return read()?.relays||[]}
/** When the access known now ends (0: none). */
export function autoRelayExpires():number{return read()?.expires||0}
/** Asks for an access when there is none; waits at most [timeout] (then goes on without). Never throws. */
export function loadAutoRelay(timeout=4000):Promise<Relay[]>{
 const have=read();if(have)return Promise.resolve(have.relays)
 if(!pending)pending=fetchAccess().finally(()=>{pending=null})
 return Promise.race([pending,new Promise<Relay[]>(r=>setTimeout(()=>r(autoRelays()),timeout))])}

async function fetchAccess():Promise<Relay[]>{
 try{
  const url=await relayUrl();if(!url)return[]
  const r=await fetch(url+'/ice',{cache:'no-store'});if(!r.ok)return[]
  const j=await r.json(),relays:Relay[]=[]
  for(const s of ([] as any[]).concat(j?.iceServers||[])){
   const urls=([] as any[]).concat(s?.urls||[]).filter(u=>typeof u==='string'&&/^turns?:[A-Za-z0-9.\-[\]:]+(\?transport=(udp|tcp))?$/i.test(u))
   if(urls.length&&s.username&&s.credential)relays.push({urls:urls.join(' '),username:String(s.username),credential:String(s.credential)})}
  if(!relays.length)return[]
  const ttl=Number(j.ttl)>0?Number(j.ttl)*1000:12*HOUR,expires=Math.min(Number(j.expires)>0?Number(j.expires):Infinity,Date.now()+ttl)
  localStorage.setItem(KEY,JSON.stringify({relays,expires}))
  window.dispatchEvent(new Event('nr-relay-auto'))
  return relays}
 catch{return[]}}

// Its address: looked at again once a day (every hour while there is none).
async function relayUrl():Promise<string>{
 try{const c=JSON.parse(localStorage.getItem(URL_KEY)||'null');if(c&&Date.now()-Number(c.at)<(c.url?24:1)*HOUR)return String(c.url||'')}catch{}
 let url=''
 try{const r=await fetch(CONFIG,{cache:'no-store'});if(r.ok){const j=await r.json();if(/^https:\/\/[a-z0-9.-]+\.workers\.dev$/i.test(String(j?.url||'')))url=String(j.url)}}
 catch{return''} // offline: asked again next time
 localStorage.setItem(URL_KEY,JSON.stringify({url,at:Date.now()}))
 return url}
