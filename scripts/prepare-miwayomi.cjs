const fs=require('fs'),path=require('path'),https=require('https'),crypto=require('crypto'),extract=require('extract-zip');
const root=path.join(__dirname,'..'),engine=path.join(root,'engine'),jar=path.join(engine,'miwayomi-all.jar'),jreDir=path.join(engine,'jre');
const MIWAYOMI_TAG=process.env.MIWAYOMI_TAG||null;
const MIWAYOMI_REPO=process.env.MIWAYOMI_REPO||'miwayomi/miwayomi';
const PATCHED_ENGINE_URL='https://github.com/madaratn/NovelReader-Windows/releases/download/miwayomi-v0.2.9-novelreader/miwayomi-all.jar';
const MIWAYOMI_ASSET_URL=process.env.MIWAYOMI_ASSET_URL||PATCHED_ENGINE_URL;
// An engine jar already on this machine (a build run's, to try it before it is released: the
// Windows workflow's "engine_run"), instead of the released one. Never for a release.
const MIWAYOMI_LOCAL_JAR=process.env.MIWAYOMI_LOCAL_JAR||'';
fs.mkdirSync(engine,{recursive:true});
// (GitHub's API wants its own media type; other APIs, such as Adoptium's, plain JSON.)
function apiHeaders(url){const gh=new URL(url).hostname==='api.github.com';const h={'User-Agent':'NovelReader-Build','Accept':gh?'application/vnd.github+json':'application/json'};const t=process.env.GITHUB_TOKEN;if(t&&gh)h.Authorization='Bearer '+t;return h}
function getJson(url){return new Promise((resolve,reject)=>https.get(url,{headers:apiHeaders(url)},r=>{if(r.statusCode>=300&&r.statusCode<400&&r.headers.location){r.resume();return getJson(new URL(r.headers.location,url).href).then(resolve,reject)}let b='';r.on('data',d=>b+=d);r.on('end',()=>{if(r.statusCode!==200)return reject(Error('HTTP '+r.statusCode+' from '+new URL(url).host+': '+b.slice(0,200)));try{resolve(JSON.parse(b))}catch(e){reject(Error('Not JSON from '+new URL(url).host+': '+b.slice(0,200)))}})}).on('error',reject))}
function download(url,dest){return new Promise((resolve,reject)=>{const go=u=>https.get(u,{headers:{'User-Agent':'NovelReader-Build'}},r=>{if(r.statusCode>=300&&r.statusCode<400&&r.headers.location){r.resume();return go(r.headers.location)}if(r.statusCode!==200){r.resume();return reject(Error('Download HTTP '+r.statusCode))}const f=fs.createWriteStream(dest);r.pipe(f);f.on('finish',()=>f.close(resolve));f.on('error',reject)}).on('error',reject);go(url)})}
function getText(url){return new Promise((resolve,reject)=>https.get(url,{headers:{'User-Agent':'NovelReader-Build'}},r=>{if(r.statusCode>=300&&r.statusCode<400&&r.headers.location){r.resume();return getText(new URL(r.headers.location,url).href).then(resolve,reject)}let b='';r.on('data',d=>b+=d);r.on('end',()=>r.statusCode===200?resolve(b):reject(Error('HTTP '+r.statusCode+' from '+new URL(url).host)))}).on('error',reject))}
function redirectOf(url){return new Promise((resolve,reject)=>https.get(url,{headers:{'User-Agent':'NovelReader-Build'}},r=>{r.resume();if(r.statusCode>=300&&r.statusCode<400&&r.headers.location)resolve(new URL(r.headers.location,url).href);else reject(Error('no redirect from '+url+' (HTTP '+r.statusCode+')'))}).on('error',reject))}
async function jreFromCatalogue(){
 const list=await getJson('https://api.adoptium.net/v3/assets/latest/21/hotspot?architecture=x64&image_type=jre&os=windows&vendor=eclipse');
 const bins=(Array.isArray(list)?list:[]).flatMap(a=>a?(a.binary?[a.binary]:(Array.isArray(a.binaries)?a.binaries:[])):[]);
 const b=bins.find(b=>b&&b.os==='windows'&&b.architecture==='x64'&&b.image_type==='jre'&&b.package&&/\.zip$/i.test(b.package.name||'')&&/^[0-9a-f]{64}$/i.test(b.package.checksum||'')&&/^https:\/\//.test(b.package.link||''));
 if(!b)throw Error('no Windows x64 JRE zip with a checksum in the catalogue');
 return{link:b.package.link,sum:b.package.checksum.toLowerCase(),name:b.package.name}}
async function jreFromRelease(){
 const loc=await redirectOf('https://api.adoptium.net/v3/binary/latest/21/ga/windows/x64/jre/hotspot/normal/eclipse');
 const sum=/^([0-9a-f]{64})\b/i.exec(await getText(loc+'.sha256.txt'))?.[1];
 if(!sum)throw Error('no checksum published next to '+loc);
 return{link:loc,sum:sum.toLowerCase(),name:loc.split('/').pop()}}
(async()=>{console.log('Preparing bundled Anime engine…');
 let engineMeta;
 if(MIWAYOMI_LOCAL_JAR){
   if(!fs.existsSync(MIWAYOMI_LOCAL_JAR))throw Error('MIWAYOMI_LOCAL_JAR: no such file: '+MIWAYOMI_LOCAL_JAR);
   fs.copyFileSync(MIWAYOMI_LOCAL_JAR,jar);
   console.log('Miwayomi engine taken from this machine: '+MIWAYOMI_LOCAL_JAR+' ('+fs.statSync(jar).size+' bytes). Not for a release.');
   engineMeta={repo:MIWAYOMI_REPO,tag:MIWAYOMI_TAG||'v0.2.9-novelreader-stackframes',target:'NovelReader patched engine (a build run)',asset:'local',downloadedAt:new Date().toISOString()};
 } else if(MIWAYOMI_ASSET_URL){
   console.log('Miwayomi custom engine asset selected.');
   await download(MIWAYOMI_ASSET_URL,jar);
   engineMeta={repo:MIWAYOMI_REPO,tag:MIWAYOMI_TAG||'v0.2.9-novelreader-stackframes',target:'NovelReader patched engine',asset:MIWAYOMI_ASSET_URL,downloadedAt:new Date().toISOString()};
 } else {
   const rel=await getJson(MIWAYOMI_TAG?'https://api.github.com/repos/'+MIWAYOMI_REPO+'/releases/tags/'+encodeURIComponent(MIWAYOMI_TAG):'https://api.github.com/repos/'+MIWAYOMI_REPO+'/releases/latest');
   if(!Array.isArray(rel.assets))throw Error('GitHub API error: '+(rel.message||JSON.stringify(rel).slice(0,200)));
   const asset=rel.assets.find(a=>a.name==='miwayomi-all.jar'); if(!asset)throw Error('Miwayomi JAR asset not found');
   console.log('Miwayomi release selected:',rel.tag_name,rel.target_commitish||'');
   await download(asset.browser_download_url,jar); console.log('Miwayomi '+rel.tag_name+' downloaded.');
   engineMeta={repo:MIWAYOMI_REPO,tag:rel.tag_name,target:rel.target_commitish||null,asset:asset.name,downloadedAt:new Date().toISOString()};
 }
 fs.writeFileSync(path.join(engine,'miwayomi-version.json'),JSON.stringify(engineMeta,null,2));
 if(!fs.existsSync(path.join(jreDir,'bin','java.exe'))){
  const tmp=path.join(engine,'temurin.zip');
  // The Java runtime bundled with the app (Temurin 21, Windows x64), checked against its SHA-256:
  // read from Adoptium's catalogue (api.adoptium.net, another host than the download), or else
  // from the checksum file published next to the zip. Without a matching checksum, no build.
  let jre;
  try{jre=await jreFromCatalogue()}catch(e){console.warn('Adoptium catalogue: '+e.message+' (using the checksum published with the release)');jre=await jreFromRelease()}
  await download(jre.link,tmp);
  const sum=crypto.createHash('sha256').update(fs.readFileSync(tmp)).digest('hex');
  if(sum!==jre.sum){fs.unlinkSync(tmp);throw Error('Temurin JRE checksum mismatch for '+jre.name+': got '+sum+', expected '+jre.sum)}
  console.log('Java runtime '+jre.name+' checked (SHA-256 '+sum.slice(0,16)+'…).');
  const unpack=path.join(engine,'_jre'); fs.rmSync(unpack,{recursive:true,force:true}); await extract(tmp,{dir:unpack});
  const top=fs.readdirSync(unpack).map(x=>path.join(unpack,x)).find(x=>fs.statSync(x).isDirectory());
  fs.rmSync(jreDir,{recursive:true,force:true}); fs.renameSync(top,jreDir); fs.rmSync(unpack,{recursive:true,force:true}); fs.unlinkSync(tmp);
  console.log('Bundled Java 21 runtime downloaded.');
 }
 console.log('Anime engine ready.');
 // Exit explicitly: idle keep-alive sockets must not keep the build waiting.
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
