// Videos and mobile data. On the phone, Android says whether the connection is metered
// (mobile data, or a Wi-Fi marked as metered: NetPlugin.java); a browser can also ask to save
// data (navigator.connection.saveData). On such a connection videos use the quality chosen
// for mobile data (480p at most by default, Settings › Video), keep less in advance, and the
// next episode is not prepared ahead.
import{lsGet}from'./util'

export type MobileQuality='480'|'720'|'same'
export const mobileQuality=():MobileQuality=>{const q=String(lsGet('mobileDataQuality')||'480');return q==='720'||q==='same'?q:'480'}

let metered=false,saveData=false,started=false
const subs=new Set<(m:boolean)=>void>()
const net=()=>{const C=(window as any).Capacitor;return C?.isNativePlatform?.()?C?.Plugins?.Net:null}
function update(m:boolean,s:boolean=saveData){const was=metered||saveData;metered=m;saveData=s;const now=metered||saveData;if(now!==was)subs.forEach(f=>{try{f(now)}catch{}})}
// Android's answer: {connected, unmetered, wifi}. Offline counts as not metered.
const meteredOf=(s:any)=>!!s&&s.connected!==false&&!s.unmetered

export function startDataWatch(){
 if(started||typeof window==='undefined')return;started=true
 const n=net()
 if(n?.status){n.status().then((s:any)=>update(meteredOf(s))).catch(()=>{});try{n.addListener?.('change',(s:any)=>update(meteredOf(s)))}catch{}}
 const c=(navigator as any).connection;const read=()=>update(metered,!!c?.saveData);read();try{c?.addEventListener?.('change',read)}catch{}
}
// On mobile data (or asked to save data) now.
export const onMobileData=()=>{startDataWatch();return metered||saveData}
// Told when it changes (the player adjusts the quality and what it keeps in advance).
export function watchMobileData(cb:(m:boolean)=>void){startDataWatch();subs.add(cb);return()=>{subs.delete(cb)}}
// The phone can say it (the setting for mobile data is shown there).
export const tellsMobileData=()=>!!net()?.status

// The first n bytes of an answer; the rest is cancelled (a server that ignores the byte range
// would otherwise send the whole video for a check of a few bytes).
export async function firstBytes(r:Response,n:number):Promise<Uint8Array>{
 const rd=r.body?.getReader?.()
 if(!rd)return new Uint8Array(await r.arrayBuffer()).subarray(0,n)
 const parts:Uint8Array[]=[];let got=0
 try{while(got<n){const{done,value}=await rd.read();if(done||!value)break;parts.push(value);got+=value.length}}
 finally{rd.cancel().catch(()=>{})}
 const out=new Uint8Array(Math.min(got,n));let o=0
 for(const p of parts){const k=Math.min(p.length,out.length-o);out.set(p.subarray(0,k),o);o+=k;if(o>=out.length)break}
 return out}
