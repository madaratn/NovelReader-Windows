// The calls made to a book source, whichever it is: a novel source (LNReader code, run by the app,
// window.novelReader) or a manga source (run by the engine, lib/manga.ts).
import{isManga,mangaSearch,mangaPopular,mangaDetails,mangaChapter}from'./manga'
const nr=()=>(window as any).novelReader
export const searchBooks=(p:any,query:string):Promise<any[]>=>isManga(p)?mangaSearch(p,query):nr().searchPlugin(p,query)
/** Whether this source can list what is popular or new. */
export const canBrowse=(p:any)=>isManga(p)||typeof nr()?.popularPlugin==='function'
export const popularBooks=(p:any,page:number,latest:boolean,genre?:any):Promise<any[]>=>isManga(p)?mangaPopular(p,page,latest):nr().popularPlugin(p,page,latest,genre)
// (Manga sources' filters are their own forms: not offered as genres.)
export const bookGenres=async(p:any):Promise<{label:string,value:any}[]>=>isManga(p)||typeof nr()?.pluginGenres!=='function'?[]:(await nr().pluginGenres(p))||[]
// (`of`: the title asked for, or the chapter's title, as the library knows it: a manga source run
// by the engine may need its name to find it again, lib/manga-ext.ts.)
export const parseBook=(p:any,path:string,of?:{name?:string}):Promise<any>=>isManga(p)?mangaDetails(p,path,of?.name):nr().parseNovel(p,path)
export const parseBookChapter=(p:any,path:string,of?:{name?:string,path?:string}):Promise<any>=>isManga(p)?mangaChapter(p,path,of):nr().parseChapter(p,path)
