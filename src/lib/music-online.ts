// Online sources of the Music section (Discover page, src/features/music.tsx), all free and made to
// be used by apps like this one:
//  - radios: Radio Browser (radio-browser.info), the free community directory of internet radios;
//  - tracks of independent artists: Audius, whose open API and Open Music License let players
//    stream them (each request says app_name; the artist is always shown);
//  - concerts: the Internet Archive's Live Music Archive, recordings shared with the bands' consent.
// Their pieces get keys like the others of the section (src/lib/music.ts): r:<station uuid>,
// a:<track id>, ia:<item>/<file>. Nothing here is kept: music.ts keeps the pieces put in a list.
import{getLang}from'../i18n'

export type OnlineSrc='radio'|'audius'|'ia'
export type OnlineItem={k:string,src:OnlineSrc,title:string,artist:string,sub:string,facts:string,art:string,dur:number,url:string,page:string,live?:boolean}
/** A concert of the Live Music Archive (its pieces come with showTracks). */
export type Show={id:string,title:string,artist:string,date:string,place:string,art:string}

export const isOnlineKey=(k:string)=>/^(r|a|ia):/.test(k)
const str=(x:any,max=200)=>typeof x==='string'?x.replace(/\s+/g,' ').trim().slice(0,max):''
const web=(x:any)=>{const s=str(x,1000);return /^https?:\/\/[^\s"'<>]+$/i.test(s)?s:''}
const shuffle=<T>(a:T[])=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}

async function getJson(url:string,ms=12000):Promise<any>{
 const ctl=typeof AbortController!=='undefined'?new AbortController():null,timer=setTimeout(()=>ctl?.abort(),ms)
 try{const r=await fetch(url,{signal:ctl?.signal,headers:{Accept:'application/json'}});if(!r.ok)throw new Error('HTTP '+r.status);return await r.json()}
 finally{clearTimeout(timer)}
}

// ---- Radios: Radio Browser ------------------------------------------------------------------
// The directory runs on several servers: the list is asked once, then one is picked at random, the
// next ones tried when it fails (as its documentation asks).
const RB_KNOWN=['de1','nl1','at1','de2','fi1'].map(x=>'https://'+x+'.api.radio-browser.info')
let rbHosts:string[]|null=null
async function rbServers(){
 if(rbHosts)return rbHosts
 try{const list=await getJson('https://all.api.radio-browser.info/json/servers',8000)
  const names=[...new Set((Array.isArray(list)?list:[]).map((x:any)=>str(x?.name,100)).filter(n=>/^[a-z0-9-]+\.api\.radio-browser\.info$/.test(n)))]
  if(names.length)return rbHosts=shuffle(names.map(n=>'https://'+n))}catch{}
 return rbHosts=shuffle(RB_KNOWN.slice())
}
async function rb(path:string){
 const hosts=await rbServers();let last:any=null
 for(let i=0;i<Math.min(3,hosts.length);i++){const h=hosts[0];try{return await getJson(h+path,10000)}catch(e){last=e;hosts.push(hosts.shift()!)}}
 throw last||new Error('no answer')
}
let regionNames:any=null
export function countryName(code:string){
 const c=str(code,2).toUpperCase();if(!/^[A-Z]{2}$/.test(c))return''
 try{if(!regionNames)regionNames=new (Intl as any).DisplayNames([getLang()],{type:'region'});return regionNames.of(c)||c}catch{return c}
}
const cap=(s:string)=>s?s.charAt(0).toUpperCase()+s.slice(1):s
/** A station of Radio Browser, or null when this app cannot play it (HLS, no address, broken). */
export function radioItem(s:any):OnlineItem|null{
 const id=str(s?.stationuuid,40),title=str(s?.name,120),url=web(s?.url_resolved)||web(s?.url)
 if(!/^[0-9a-f-]{36}$/i.test(id)||!title||!url||Number(s?.hls)===1||s?.lastcheckok===0)return null
 const country=countryName(s?.countrycode),tags=str(s?.tags,300).split(',').map(x=>cap(x.trim())).filter(x=>x&&x.length<30).slice(0,2)
 const kbps=Number(s?.bitrate)>0?Math.round(Number(s.bitrate))+' kb/s':''
 return{k:'r:'+id.toLowerCase(),src:'radio',title,artist:country||'Radio',sub:[country,...tags].filter(Boolean).join(' · '),facts:[str(s?.codec,12),kbps].filter(x=>x&&x!=='UNKNOWN').join(' · '),art:web(s?.favicon),dur:0,url,page:web(s?.homepage),live:true}
}
const RB_FIELDS='hidebroken=true&order=clickcount&reverse=true'
export async function searchRadios(o:{name?:string,country?:string,tag?:string,limit?:number}){
 const q=new URLSearchParams()
 if(o.name)q.set('name',o.name.slice(0,80));if(o.country)q.set('countrycode',o.country);if(o.tag)q.set('tag',o.tag.slice(0,40))
 q.set('limit',String(o.limit||60))
 const list=await rb('/json/stations/search?'+RB_FIELDS+'&'+q.toString())
 return(Array.isArray(list)?list:[]).map(radioItem).filter(Boolean) as OnlineItem[]
}
/** The station is played: Radio Browser counts it (as it asks), and gives its address of the moment. */
export async function radioPlayed(k:string):Promise<string>{
 try{const r=await rb('/json/url/'+encodeURIComponent(k.slice(2)));return r&&String(r.ok)==='true'?web(r.url):''}catch{return''}
}
// The country to start with, from the time zone (no location is asked).
const ZONES:Record<string,string>={'Africa/Tunis':'TN','Africa/Algiers':'DZ','Africa/Casablanca':'MA','Africa/Tripoli':'LY','Africa/Cairo':'EG','Africa/Dakar':'SN','Africa/Abidjan':'CI','Europe/Paris':'FR','Europe/Brussels':'BE','Europe/Zurich':'CH','Europe/Luxembourg':'LU','Europe/London':'GB','Europe/Berlin':'DE','Europe/Madrid':'ES','Europe/Rome':'IT','Europe/Lisbon':'PT','Europe/Amsterdam':'NL','Europe/Istanbul':'TR','Asia/Riyadh':'SA','Asia/Dubai':'AE','Asia/Qatar':'QA','Asia/Beirut':'LB','America/Montreal':'CA','America/Toronto':'CA','America/New_York':'US','America/Chicago':'US','America/Denver':'US','America/Los_Angeles':'US','America/Sao_Paulo':'BR','America/Mexico_City':'MX','Asia/Tokyo':'JP','Asia/Kolkata':'IN'}
export function homeCountry(){try{return ZONES[Intl.DateTimeFormat().resolvedOptions().timeZone]||''}catch{return''}}

// ---- Independent artists: Audius ------------------------------------------------------------
const AUDIUS='https://api.audius.co/v1',APP='NovelReader'
export const AUDIUS_GENRES=['Electronic','Hip-Hop/Rap','Lo-Fi','Pop','R&B/Soul','Rock','Jazz','Ambient','World','Classical','Latin','Reggae']
/** A track of Audius, or null when it is not free to stream (gated, kept for some apps, removed). */
export function audiusItem(t:any):OnlineItem|null{
 const id=str(t?.id,20),title=str(t?.title,160),artist=str(t?.user?.name,100)||str(t?.user?.handle,60)
 if(!/^[A-Za-z0-9]+$/.test(id)||!title||t?.is_streamable===false||t?.is_stream_gated===true||t?.access?.stream===false||t?.is_available===false||t?.is_delete===true||(Array.isArray(t?.allowed_api_keys)&&t.allowed_api_keys.length))return null
 const genre=str(t?.genre,40),a=t?.artwork||{}
 return{k:'a:'+id,src:'audius',title,artist:artist||'Audius',sub:[artist,genre].filter(Boolean).join(' · '),facts:[genre,'Audius'].filter(Boolean).join(' · '),art:web(a['480x480'])||web(a['150x150'])||web(a['1000x1000']),dur:Math.max(0,Number(t?.duration)||0),url:AUDIUS+'/tracks/'+id+'/stream?app_name='+APP,page:/^\/[\w./-]+$/.test(str(t?.permalink,300))?'https://audius.co'+str(t.permalink,300):''}
}
const audius=async(path:string,params:Record<string,string>)=>{const q=new URLSearchParams({...params,app_name:APP});const r=await getJson(AUDIUS+path+'?'+q.toString());return(Array.isArray(r?.data)?r.data:[]).map(audiusItem).filter(Boolean) as OnlineItem[]}
export const audiusTrending=(genre='')=>audius('/tracks/trending',{time:'week',limit:'50',...(genre?{genre}:{})})
export const audiusSearch=(query:string)=>audius('/tracks/search',{query:query.slice(0,80),limit:'50'})

// ---- Concerts: the Internet Archive's Live Music Archive ----------------------------------
const IA='https://archive.org',IA_ID=/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/
const one=(x:any,max=200)=>str(Array.isArray(x)?x[0]:x,max)
// Recordings only: the Live Music Archive (collection etree) also holds the bands' own pages
// (mediatype collection, "GratefulDead"…), which have no pieces to play.
export function showOf(d:any):Show|null{
 const id=one(d?.identifier,100);if(!IA_ID.test(id))return null
 if(d?.mediatype!=null&&d.mediatype!=='etree')return null
 return{id,title:one(d?.title)||id,artist:one(d?.creator,120),date:one(d?.date,10).slice(0,10),place:one(d?.venue,120)||one(d?.coverage,120),art:IA+'/services/img/'+id}
}
export async function searchShows(query:string){
 const terms=query.replace(/[^\p{L}\p{N}\s'&.-]/gu,' ').trim().slice(0,80)
 const q=new URLSearchParams()
 q.set('q','collection:etree AND mediatype:etree'+(terms?' AND ('+terms+')':''))
 // The fields in one parameter (a network layer may keep only the first of repeated ones).
 q.set('fl[]','identifier,title,creator,date,venue,coverage,mediatype')
 q.append('sort[]','downloads desc');q.set('rows','40');q.set('output','json')
 const r=await getJson(IA+'/advancedsearch.php?'+q.toString(),15000)
 return(Array.isArray(r?.response?.docs)?r.response.docs:[]).map(showOf).filter(Boolean) as Show[]
}
// "312.45" or "5:12" seconds
export function seconds(x:any){const s=str(String(x??''),20);if(/^\d+(\.\d+)?$/.test(s))return Number(s);const m=/^(?:(\d+):)?(\d+):(\d{2})(?:\.\d+)?$/.exec(s);return m?(Number(m[1]||0)*3600+Number(m[2])*60+Number(m[3])):0}
const FORMATS=['VBR MP3','MP3','64Kbps MP3','Ogg Vorbis']
/** The pieces of a concert, from its record (archive.org/metadata/<id>): the best of its MP3 or Ogg copies. */
export function showTracksOf(id:string,meta:any):{show:Show,tracks:OnlineItem[]}|null{
 if(!IA_ID.test(id)||!meta||typeof meta!=='object')return null
 const m=meta.metadata||{},show=showOf({identifier:id,title:m.title,creator:m.creator,date:m.date,venue:m.venue,coverage:m.coverage})!
 const files=(Array.isArray(meta.files)?meta.files:[]).filter((f:any)=>typeof f?.name==='string'&&!/(^|\/)\.|\.\.|[\x00-\x1f]/.test(f.name))
 const fmt=FORMATS.find(x=>files.some((f:any)=>f.format===x));if(!fmt)return{show,tracks:[]}
 const num=(f:any)=>{const n=parseInt(String(f.track||''),10);return n>0?n:9999}
 const tracks=files.filter((f:any)=>f.format===fmt).sort((a:any,b:any)=>num(a)-num(b)||a.name.localeCompare(b.name,undefined,{numeric:true})).map((f:any)=>{
  const title=str(f.title,160)||f.name.replace(/^.*\//,'').replace(/\.[a-z0-9]+$/i,'').replace(/[_]+/g,' ')
  return{k:'ia:'+id+'/'+f.name,src:'ia',title,artist:show.artist||'Live Music Archive',sub:[show.artist,show.date].filter(Boolean).join(' · '),facts:[show.place,show.date,'Internet Archive'].filter(Boolean).join(' · '),art:show.art,dur:seconds(f.length),url:IA+'/download/'+encodeURIComponent(id)+'/'+f.name.split('/').map(encodeURIComponent).join('/'),page:IA+'/details/'+id} as OnlineItem})
 return{show,tracks}
}
export async function showTracks(id:string){if(!IA_ID.test(id))throw new Error('bad id');return showTracksOf(id,await getJson(IA+'/metadata/'+encodeURIComponent(id),15000))}
