// The screen stays on (and does not dim) while something asks for it: a book being read
// (features/reader.tsx), a chapter scrolling by itself (features/paged.tsx). The phone or the PC
// is told only when that changes, so one of them letting go does not turn off the other's.
const asks=new Set<string>()
let told:boolean|null=null

export function stayAwake(why:string,on:boolean){
 if(on)asks.add(why);else asks.delete(why)
 const want=asks.size>0;if(want===told)return
 const api=(window as any).novelReader;if(typeof api?.keepAwake!=='function')return
 told=want
 try{api.keepAwake(want)?.catch?.(()=>{})}catch{}}
