// Which files Firefox's offline translator needs for two languages (src/lib/offline-translate.ts),
// from the records Mozilla publishes (Remote Settings: translations-wasm-v2 and
// translations-models-v2). Kept apart from the downloads so it can be tested on its own.
// - Engine: the newest "bergamot-translator" of major version 4 (the glue in src/vendor/bergamot
//   is for 4.x). Models: the newest of major version 3, as in Firefox's release.
// - A record can be meant for Android only, or for everything but Android (its filter); records
//   for other release channels are left out.
// - Models go to or from English; other pairs go through English (two models).

export const ENGINE_MAJOR=4,MODEL_MAJOR=3
export type OfflineRecord={id?:string,name:string,version:string,fileType?:string,sourceLanguage?:string,targetLanguage?:string,architecture?:string,filter_expression?:string,attachment:{hash:string,size:number,location:string}}
export type OfflineRecords={wasm:OfflineRecord[],models:OfflineRecord[]}
export type OfflinePair={from:string,to:string,files:Record<string,OfflineRecord>}
export type OfflinePlan={engine:OfflineRecord,pairs:OfflinePair[]}

export const offlineFail=(code:string,details:string)=>Object.assign(new Error(code+(details?' — '+details:'')),{code,details})

// "3.0a1" < "3.0" < "3.1" < "3.10".
export function compareVersions(a:string,b:string){
 const parse=(v:string)=>{const m=/^(\d+)(?:\.(\d+))?(?:\.(\d+))?([a-z]+)?(\d+)?$/i.exec(String(v).trim());return m?[+m[1],+(m[2]||0),+(m[3]||0),m[4]?0:1,+(m[5]||0)]:[0,0,0,0,0]}
 const x=parse(a),y=parse(b)
 for(let i=0;i<x.length;i++)if(x[i]!==y[i])return x[i]-y[i]
 return 0
}
const major=(v:string,n:number)=>new RegExp('^'+n+'\\.').test(String(v))
export function allowedOn(filter:string|undefined,android:boolean){
 const f=String(filter||'').replace(/\s+/g,' ').trim()
 if(!f)return true
 if(f==="env.appinfo.OS == 'Android'")return android
 if(f==="env.appinfo.OS != 'Android'")return!android
 return false
}
const newest=(list:OfflineRecord[])=>list.slice().sort((a,b)=>compareVersions(a.version,b.version)).pop()||null

export function pickEngine(wasm:OfflineRecord[],android:boolean){
 return newest(wasm.filter(r=>r.name==='bergamot-translator'&&major(r.version,ENGINE_MAJOR)&&allowedOn(r.filter_expression,android)&&r.attachment?.hash))
}

// The files of one direction: the newest model, and the other files of the same version and kind.
export function pickModel(models:OfflineRecord[],from:string,to:string,android:boolean):Record<string,OfflineRecord>|null{
 const mine=models.filter(r=>r.sourceLanguage===from&&r.targetLanguage===to&&major(r.version,MODEL_MAJOR)&&allowedOn(r.filter_expression,android)&&r.attachment?.hash)
 const model=newest(mine.filter(r=>r.fileType==='model'))
 if(!model)return null
 const files:Record<string,OfflineRecord>={model}
 for(const type of['lex','vocab','srcvocab','trgvocab']){
  const r=newest(mine.filter(x=>x.fileType===type&&x.version===model.version&&(x.architecture||'')===(model.architecture||'')))
  if(r)files[type]=r
 }
 if(!files.vocab&&!(files.srcvocab&&files.trgvocab))return null
 return files
}

export function planOffline(records:OfflineRecords,from:string,to:string,android:boolean):OfflinePlan|null{
 const engine=pickEngine(records.wasm||[],android)
 if(!engine||from===to)return null
 const direct=pickModel(records.models||[],from,to,android)
 if(direct)return{engine,pairs:[{from,to,files:direct}]}
 if(from==='en'||to==='en')return null
 const a=pickModel(records.models||[],from,'en',android),b=pickModel(records.models||[],'en',to,android)
 return a&&b?{engine,pairs:[{from,to:'en',files:a},{from:'en',to,files:b}]}:null
}

// The app's language codes (Google's) as Firefox names them.
export function offlineCode(code:string){
 const c=String(code||'').trim().toLowerCase().replace('_','-')
 if(c==='zh'||c==='zh-cn'||c==='zh-sg'||c==='zh-hans')return'zh-Hans'
 if(c==='zh-tw'||c==='zh-hk'||c==='zh-mo'||c==='zh-hant')return'zh-Hant'
 if(c==='iw')return'he'
 if(c==='no')return'nb'
 if(c==='tl'||c==='fil')return'tl'
 return c.split('-')[0]
}

// The language of a chapter, from its letters (Google guesses it by itself; the offline
// translator needs it). Web novels are mostly English, so English when unsure.
const STOP:Record<string,string>={
 en:'the and of to a in is that it was he for on with as his you i her she they at be had but not this have from',
 fr:'le la les de des et un une est que il elle pas qui dans en du au pour sur je ne se ce mais avec',
 es:'el la los las de y que en un una es por con para no se lo su al del como pero más',
 pt:'o a os as de e que em um uma não com para do da no na se por mas como mais ele',
 de:'der die das und ist nicht ein eine zu den von mit sich auf für ich er sie es dem auch',
 it:'il la le di e che un una è non per con del della si lo gli ma come più anche',
 nl:'de het een en van is dat niet in op te zijn ik je met hij maar voor',
 id:'yang dan di itu ini dengan untuk tidak dari dalam akan ke ada saya kamu dia',
 tr:'ve bir bu da de için ile çok ne ben sen o ama gibi daha var',
 vi:'và của là có không một những được trong cho này người với đã anh',
 pl:'i w nie się na że z do to jest jak co ale po tak jego',
}
const STOPS=Object.fromEntries(Object.entries(STOP).map(([k,v])=>[k,new Set(v.split(' '))]))
export function guessLanguage(texts:string[]){
 const s=texts.join(' ').replace(/<[^>]*>/g,' ').replace(/&[a-z#0-9]+;/gi,' ').slice(0,8000)
 const n=(re:RegExp)=>(s.match(re)||[]).length
 const letters=n(/\p{L}/gu)||1,share=(re:RegExp)=>n(re)/letters
 if(share(/\p{Script=Hangul}/gu)>0.2)return'ko'
 if(share(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu)>0.05)return'ja'
 if(share(/\p{Script=Han}/gu)>0.2)return'zh-Hans'
 if(share(/\p{Script=Cyrillic}/gu)>0.3)return/[іїєґ]/i.test(s)?'uk':'ru'
 if(share(/\p{Script=Arabic}/gu)>0.3)return/[پچژگ]/.test(s)?'fa':'ar'
 if(share(/\p{Script=Thai}/gu)>0.3)return'th'
 if(share(/\p{Script=Greek}/gu)>0.3)return'el'
 if(share(/\p{Script=Hebrew}/gu)>0.3)return'he'
 if(share(/\p{Script=Devanagari}/gu)>0.3)return'hi'
 const words=s.toLowerCase().match(/\p{L}+/gu)||[]
 let best='en',score=0
 for(const[lang,set]of Object.entries(STOPS)){let k=0;for(const w of words)if(set.has(w))k++;if(k>score){best=lang;score=k}}
 return best
}
