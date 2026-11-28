// The phone link's secret is the 10 letters of the link the PC shows (and its QR code): they
// never travel on the home network. Both sides derive from them, once (PBKDF2, slow on
// purpose: a recorded message cannot be tried against every possible code), an identifier
// for the address, a token for an iPhone's video streams, and the key that seals every
// message (AES-GCM: read by no one else, refused when changed or made without the code).
// Same as electron/pc-link-crypto.cjs (tests/unit/pc-link-crypto.test.cjs checks both agree).
const SALT='NovelReader phone link v1',ROUNDS=200000
const te=new TextEncoder(),td=new TextDecoder()
const subtle=()=>globalThis.crypto.subtle
export type LinkKeys={id:string,stream:string,key:CryptoKey}
const hex=(b:ArrayBuffer)=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('')
const B32='abcdefghijklmnopqrstuvwxyz234567'
function b32(b:ArrayBuffer,n:number){let bits=0,val=0,out='';for(const x of new Uint8Array(b)){val=((val<<8)|x)&0xffffff;bits+=8;while(bits>=5){out+=B32[(val>>>(bits-5))&31];bits-=5}if(out.length>=n)break}return out.slice(0,n)}
function b64(u:Uint8Array){let s='';for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode(...u.subarray(i,i+8192));return btoa(s)}
function unb64(s:string){const bin=atob(s),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return u}
export const randomHex=(n:number)=>Array.from(globalThis.crypto.getRandomValues(new Uint8Array(n)),x=>x.toString(16).padStart(2,'0')).join('')
export async function linkKeys(code:string):Promise<LinkKeys>{
 const base=await subtle().importKey('raw',te.encode(String(code).toLowerCase()),'PBKDF2',false,['deriveBits'])
 const k=await subtle().deriveBits({name:'PBKDF2',salt:te.encode(SALT),iterations:ROUNDS,hash:'SHA-256'},base,256)
 const hk=await subtle().importKey('raw',k,{name:'HMAC',hash:'SHA-256'},false,['sign'])
 const mac=(label:string)=>subtle().sign('HMAC',hk,te.encode(label))
 const[id,stream,enc]=await Promise.all([mac('id'),mac('stream'),mac('enc')])
 return{id:hex(id).slice(0,16),stream:b32(stream,20),key:await subtle().importKey('raw',enc,'AES-GCM',false,['encrypt','decrypt'])}}
export async function seal(keys:LinkKeys,value:any,aad:string):Promise<string>{
 const iv=globalThis.crypto.getRandomValues(new Uint8Array(12))
 const ct=new Uint8Array(await subtle().encrypt({name:'AES-GCM',iv,additionalData:te.encode(aad)},keys.key,te.encode(JSON.stringify(value))))
 const out=new Uint8Array(12+ct.length);out.set(iv);out.set(ct,12);return b64(out)}
export async function unseal(keys:LinkKeys,text:string,aad:string):Promise<any>{
 const u=unb64(String(text).trim());if(u.length<29)throw Error('Sealed message too short')
 const pt=await subtle().decrypt({name:'AES-GCM',iv:u.subarray(0,12),additionalData:te.encode(aad)},keys.key,u.subarray(12))
 return JSON.parse(td.decode(pt))}
