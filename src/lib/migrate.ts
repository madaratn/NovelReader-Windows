// Moving a novel to another source: where the reader was, and which chapter is which.
// Sources do not number their lists the same way (a prologue, an announcement, volumes
// counted apart…), so chapters are matched by the number in their name first
// ("Chapter 120", "Ch. 120 - …", "الفصل 120", "第120章", "Chapitre 120"), and only
// then by their place in the list.

const DIGITS:Record<string,string>={'٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9','۰':'0','۱':'1','۲':'2','۳':'3','۴':'4','۵':'5','۶':'6','۷':'7','۸':'8','۹':'9'}
const ascii=(s:string)=>s.replace(/[٠-٩۰-۹]/g,d=>DIGITS[d]||d).replace(/[０-９]/g,d=>String.fromCharCode(d.charCodeAt(0)-0xFEE0))
// The words sources put before a chapter number (several languages).
const WORD=String.raw`(?:chapter|chapitre|chap|ch|capitulo|capítulo|cap|kapitel|kap|глава|розділ|chương|chuong|bab|bölüm|bolum|rozdział|rozdzial|hoofdstuk|capitolo|episode|épisode|ep|الفصل|فصل|الحلقة|حلقة|บทที่|ตอนที่)`
// Volumes are left out of the number ("Vol. 3 Chapter 12" is chapter 12).
const VOLUME=/(?:vol(?:ume)?|tome|book|livre|المجلد|مجلد|권|巻|卷)\.?\s*\d+/gi

/** The number of a chapter, from the source's own field or from its name; null when none. */
export function chapterNo(ch:any):number|null{
 const own=Number(ch?.chapterNumber??ch?.chapter_number)
 if(Number.isFinite(own)&&own>0)return own
 const name=ascii(String(ch?.name||ch?.title||'')).replace(VOLUME,' ')
 // 第120章 / 第120話
 let m=/第\s*(\d+(?:\.\d+)?)\s*[章话話回节節]/.exec(name);if(m)return Number(m[1])
 // A chapter word followed by its number: "Chapter 120", "Ch.120", "الفصل 120", "120화"
 // (Not inside another word: "Peach 12" has no chapter number.)
 m=new RegExp('(?<![\\p{L}])'+WORD+'\\.?\\s*[:#\\-–—]?\\s*(\\d+(?:\\.\\d+)?)','iu').exec(name);if(m)return Number(m[1])
 m=/(\d+(?:\.\d+)?)\s*(?:화|장)/.exec(name);if(m)return Number(m[1])
 // A name that starts with its number: "120 - The road", "120. The road", "120"
 m=/^\s*#?(\d+(?:\.\d+)?)(?:\s*$|\s*[-–—:.)|]\s*|\s+)/.exec(name);if(m)return Number(m[1])
 return null}

export type Landing={index:number,how:'number'|'nearest'|'position'}
/** Where someone reading old[oldIndex] lands in the new list. */
export function landing(oldList:any[],oldIndex:number,newList:any[]):Landing{
 const n=newList.length;if(!n)return{index:0,how:'position'}
 const i=Math.max(0,Math.min(oldIndex,oldList.length-1)),want=oldList.length?chapterNo(oldList[i]):null
 if(want!=null){
  const nums=newList.map(chapterNo)
  const same=nums.findIndex(x=>x===want);if(same>=0)return{index:same,how:'number'}
  // The new list skips that number: the last chapter before it (nothing is skipped).
  let best=-1;for(let k=0;k<n;k++){const x=nums[k];if(x!=null&&x<want&&(best<0||x>=(nums[best]??-1)))best=k}
  if(best>=0)return{index:best,how:'nearest'}}
 // No numbers to go by: the same place, or the same share of the list when the lengths differ.
 if(!oldList.length)return{index:0,how:'position'}
 const close=Math.abs(n-oldList.length)<=Math.max(2,oldList.length*0.1)
 return{index:Math.max(0,Math.min(n-1,close?i:Math.round(i*(n-1)/Math.max(1,oldList.length-1)))),how:'position'}}

/** Each old chapter's match in the new list, by number only (for notes and downloads). */
export function sameChapters(oldList:any[],newList:any[]):Map<string,{index:number,path:string}>{
 const byNo=new Map<number,number>();newList.forEach((c,k)=>{const x=chapterNo(c);if(x!=null&&!byNo.has(x))byNo.set(x,k)})
 const out=new Map<string,{index:number,path:string}>()
 for(const c of oldList){const x=chapterNo(c),p=String(c?.path||c?.url||'');if(x==null||!p)continue;const k=byNo.get(x);if(k==null)continue;out.set(p,{index:k,path:String(newList[k]?.path||newList[k]?.url||'')})}
 return out}
