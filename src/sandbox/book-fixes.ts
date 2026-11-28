// Repairs of LNReader book sources whose site changed and that the official repository has not
// fixed yet. Applied to the official code as it is loaded (in the sources' sandbox), only for
// the version they were made for: once the source is updated upstream, its own code runs again.
// A patch only applies when every piece it replaces is still there, otherwise nothing changes.
import kolnovel from './fixes/kolnovel.js?raw'

// when: the official code the repair was made for (its version, as that code states it).
type Fix={file:RegExp,when:(code:string)=>boolean,patch?:[string,string][],code?:string}
export const FIXES:Fix[]=[
 // Kol Novel: new site (November 2026), rewritten (fixes/kolnovel.js).
 {file:/\/arabic\/KolNovel(%5B|\[)lightnovelwp(%5D|\])\.js$/,when:c=>c.includes('this.version="1.1.".concat(13+r)')&&c.includes('versionIncrements:10'),code:kolnovel},
 // Rewayat Club: the title's class changed (primary--text became text--primary) and covers are
 // full addresses now. Its chapters come page by page (parsePage, asked by the app since 0.43).
 {file:/\/arabic\/rewayatclub\.js$/,when:c=>versionOf(c)==='1.0.4',patch:[
  ['o("h1.primary--text span")','o("h1 span")'],
  ['h=/poster_url:"(\\\\u002F[^"]+)"/','h=/poster_url:"([^"]+)"/'],
  ['l.cover=f?"https://api.rewayat.club/".concat(f):void 0','l.cover=f?(/^https?:/.test(f)?f:"https://api.rewayat.club/".concat(f)):void 0'],
 ]},
]
const versionOf=(code:string)=>(/\bversion\s*=\s*["']([^"']+)["']/.exec(code)||/\bversion\s*:\s*["']([^"']+)["']/.exec(code)||[])[1]||''
export function fixSource(url:string,code:string):string{
 for(const f of FIXES){
  if(!f.file.test(String(url))||!f.when(code))continue
  if(f.code)return f.code
  if(f.patch&&f.patch.every(([a])=>code.includes(a))){let out=code;for(const[a,b]of f.patch)out=out.split(a).join(b);return out}
 }
 return code}
