// Addresses of book sources' pages (LNReader sources), on the PC and on the phone.

// The web page of a novel or a chapter: LNReader paths are relative to the source's site
// ("novel/x/chapter-1"); that is the page LNReader opens in its WebView.
export function bookPageUrl(source:any,path:string):string{
 const p=String(path||'').trim()
 if(/^https?:\/\//i.test(p))return p
 const site=String(source?.site||'').trim()
 if(!/^https?:\/\//i.test(site))return''
 return site.replace(/\/+$/,'')+'/'+p.replace(/^\/+/,'')
}

// A source that failed because its site checks for robots (Cloudflare, a captcha…): what
// LNReader answers with "please open in webview".
export const isSiteCheckError=(message:string)=>/captcha|cloudflare|just a moment|ddos-guard|not a robot|bot verification|open in webview|site check/i.test(String(message||''))

// On the phone, Capacitor's native HTTP answers a page at its own address
// (https://localhost/_capacitor_http_interceptor_?u=<the site's address>), not the site's.
// Sources compare the address they asked for with the one that answered (another domain
// means a check page: "Captcha error, please open in webview"), and some build their links
// from it: they get the site's address back.
export function siteAddress(r:Response,asked:string,appOrigin:string):Response{
 let x:URL
 try{x=new URL(r.url)}catch{return r}
 if(x.origin!==appOrigin||x.pathname!=='/_capacitor_http_interceptor_')return r
 const site=x.searchParams.get('u')||asked
 try{Object.defineProperty(r,'url',{value:site,configurable:true});return r}catch{}
 // (An answer whose address cannot be changed: a copy of it carries the site's address.)
 try{const copy=new Response(r.body,{status:r.status,statusText:r.statusText,headers:r.headers});Object.defineProperty(copy,'url',{value:site,configurable:true});return copy}catch{return r}
}
