const {app,BrowserWindow,ipcMain,dialog,protocol,shell,screen,session,clipboard,Tray,Menu,Notification,nativeImage,powerSaveBlocker}=require('electron')
const diagnostics=require('./diagnostics.cjs')
const profiles=require('./profiles.cjs').init(app)
diagnostics.capture()
const {Readable}=require('stream')
const {spawn}=require('child_process')
const fs=require('fs')
const path=require('path')
const runner=require('./plugin-runner.cjs')
const {createBookWeb}=require('./book-web.cjs')
const archive=require('./archive.cjs')
const {createTorrentManager}=require('./torrent-manager.cjs')
const {createMediaStream}=require('./media-stream.cjs')
const {createBackupManager}=require('./backup.cjs')
const backups=createBackupManager({app,dialog,shell})
const SMOKE_TEST=process.env.NR_SMOKE_TEST==='1'
const {createWindowState,createUpdater}=require('./app-shell.cjs')
// Interface updates without closing the app (electron/ui-update.cjs).
const {createUiUpdate}=require('./ui-update.cjs')
// Loading screen while the app opens (electron/splash.cjs).
const {createSplash}=require('./splash.cjs')
const splash=createSplash({BrowserWindow,app})
// Closing the window can leave NovelReader near the clock, checking for new episodes
// (electron/background.cjs); started with Windows it opens there, without a window.
const {createBackground}=require('./background.cjs')
const bg=createBackground({app,Tray,Menu,Notification,nativeImage,iconPath:path.join(__dirname,'icon.png'),getWindow:()=>mainWindow})
let revealMain=null
const uiUpdate=createUiUpdate({app})
const {createOfflineStore}=require('./offline.cjs')
const {comicImage}=require('./comic-image.cjs')
const {isMangaPicture,userAgent:mangaAgent}=require('./manga-fetch.cjs')
const {createLNReaderImporter}=require('./lnreader-import.cjs')
const {createFolderSync}=require('./sync.cjs')
const folderSync=createFolderSync({app,dialog})
const {createLocalTracks}=require('./local-tracks.cjs')
const {createFlareSolverr}=require('./flaresolverr.cjs')
const {installPageHeaders}=require('./page-headers.cjs')
const {createVideoDownloads}=require('./video-downloads.cjs')
const localTracks=createLocalTracks()
// Lets the Local Videos player list and switch audio tracks (video.audioTracks).
app.commandLine.appendSwitch('enable-blink-features','AudioVideoTracks')
const offline=createOfflineStore({app})
const lnImporter=createLNReaderImporter({dialog})
const APP_ID='com.novelreader.windows'
let mainWindow=null
// One NovelReader at a time: a second launch focuses the existing window.
if(!SMOKE_TEST&&!app.requestSingleInstanceLock()){app.quit()}
// Links novelreader://party/CODE (watch party invitations) open the app and join.
let pendingDeepLink=''
const findDeepLink=argv=>(argv||[]).find(a=>/^novelreader:\/\//i.test(String(a)))||''
function deliverDeepLink(url){if(!url)return;pendingDeepLink=url;if(mainWindow&&!mainWindow.isDestroyed()){try{mainWindow.webContents.send('deep-link',url)}catch{}}}
pendingDeepLink=findDeepLink(process.argv)
// A book opened with the app (Windows: "Open with", or a double-click on an .epub): kept until the
// window takes it. Only that file can be read this way.
let pendingBook=''
const findBook=argv=>(argv||[]).slice(1).map(String).find(a=>!a.startsWith('-')&&/\.(epub|kepub|txt)$/i.test(a)&&(()=>{try{return fs.statSync(a).isFile()}catch{return false}})())||''
function deliverBook(p){if(!p)return;pendingBook=p;if(mainWindow&&!mainWindow.isDestroyed()){try{mainWindow.webContents.send('book-opened')}catch{}}}
pendingBook=findBook(process.argv)
try{if(process.defaultApp&&process.argv.length>=2)app.setAsDefaultProtocolClient('novelreader',process.execPath,[path.resolve(process.argv[1])]);else app.setAsDefaultProtocolClient('novelreader')}catch{}
app.on('second-instance',(_e,argv)=>{if(mainWindow){mainWindow.__asked=true;if(mainWindow.isMinimized())mainWindow.restore();mainWindow.show();mainWindow.focus()}deliverDeepLink(findDeepLink(argv));deliverBook(findBook(argv))})
app.on('open-url',(e,url)=>{e.preventDefault();deliverDeepLink(url)})
if(process.platform==='win32')app.setAppUserModelId(APP_ID) // required for Windows notifications
const updater=createUpdater({app,ipcMain,getWindow:()=>mainWindow,powerMonitor:require('electron').powerMonitor,version:()=>uiUpdate.version()})
ipcMain.handle('ui:status',()=>uiUpdate.status())
ipcMain.handle('ui:check',()=>uiUpdate.check())
ipcMain.handle('ui:ok',()=>{try{revealMain&&revealMain()}catch{}return uiUpdate.ok()})
ipcMain.handle('ui:apply',()=>{const file=uiUpdate.apply();if(!file||!mainWindow)return false;setImmediate(()=>mainWindow.loadFile(file));return true})
uiUpdate.onStatus(st=>{try{mainWindow&&mainWindow.webContents.send('ui:status',st)}catch{}})
if(app.isPackaged){setTimeout(()=>uiUpdate.check(),30000);setInterval(()=>uiUpdate.check(),3*3600e3)}
ipcMain.handle('app:background',(_e,o)=>bg.set(o||{}))
ipcMain.handle('app:focus',()=>{if(mainWindow){mainWindow.__asked=true;if(mainWindow.isMinimized())mainWindow.restore();mainWindow.show();mainWindow.focus()}return true})
const mediaCorsDone=new WeakSet();
function installMediaCors(ses=session.defaultSession){if(mediaCorsDone.has(ses))return;mediaCorsDone.add(ses);ses.webRequest.onHeadersReceived({urls:['http://127.0.0.1:4567/*']},(details,callback)=>{const h={...(details.responseHeaders||{})};h['Access-Control-Allow-Origin']=['*'];h['Access-Control-Allow-Headers']=['*'];h['Access-Control-Allow-Methods']=['GET, HEAD, OPTIONS'];callback({responseHeaders:h})})}
// Each profile window uses its own session (storage); give it the same rules as the default one.
const preparedSessions=new WeakSet()
function sessionFor(partition){const ses=partition?session.fromPartition(partition):session.defaultSession;if(!preparedSessions.has(ses)){preparedSessions.add(ses);installMediaCors(ses);try{installPageHeaders(ses,app)}catch(e){console.warn('[page headers]',e)}if(ses!==session.defaultSession){ses.setPermissionRequestHandler(permissionRequest);ses.setPermissionCheckHandler(permissionCheck);try{registerLocalProtocol(ses.protocol)}catch(e){console.warn('[profiles] nrlocal',e)}}}return ses}
function createWindow(){const partition=profiles.partition();sessionFor(partition);const ws=createWindowState({app,screen});const state=ws.load();const win=new BrowserWindow({...state,minWidth:900,minHeight:600,show:false,icon:path.join(__dirname,'icon.png'),backgroundColor:'#0b0c10',title:'NovelReader',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,...(partition?{partition}:{})}});if(!app.isPackaged&&!SMOKE_TEST)win.loadURL('http://127.0.0.1:5173');else win.loadFile(uiUpdate.entry());win.webContents.on('did-fail-load',(_e,code,desc,url)=>console.error('Load failed',code,desc,url));
// The process that draws the window can crash or be killed (memory running short). The
// window used to stay blank until the app was restarted: it is loaded again. Three times
// within a minute it is left alone: something is really wrong, and the log says so.
{let gone=[];win.webContents.on('render-process-gone',(_e,d)=>{if(!d||d.reason==='clean-exit'||win.isDestroyed())return;const now=Date.now();gone=gone.filter(t=>now-t<60000);gone.push(now);console.error('[window] page process gone: '+d.reason+' ('+gone.length+' within a minute)');if(gone.length>=3)return;setTimeout(()=>{if(!win.isDestroyed())win.webContents.reload()},300)})}
ws.track(win);// Shown once the interface has drawn itself (it says so with ui:ok), with the loading screen meanwhile; never later than 12 s.
const reveal=()=>{if(win.isDestroyed()||win.isVisible())return;if(bg.startedInBackground&&!win.__asked){splash.finish();return}if(state.maximized)win.maximize();win.show();splash.finish()};win.once('ready-to-show',()=>{if(SMOKE_TEST||!app.isPackaged)reveal()});revealMain=reveal;setTimeout(reveal,12000);mainWindow=win;win.on('close',e=>{bg.onClose(e,win)});win.on('closed',()=>{if(mainWindow===win)mainWindow=null;runner.closeSandbox()/* (its hidden window would keep the app open) */});return win}
ipcMain.handle('plugin:search',async(_e,{plugin,query})=>runner.search(plugin,query))
const translator=require('./translate.cjs')
ipcMain.handle('translate:batch',async(_e,o)=>translator.translate(o||{}))
// The offline translator's files (src/lib/offline-translate.ts), from this repo's release: the
// page may not read GitHub's downloads (no CORS), so they come through here, with progress.
// (Also the audio language listener's files, src/lib/listen.ts: same release rules, same reason.)
// (And the literature voices' small files, src/lib/voices/files.ts; their model, electron/voices.cjs.)
const RELEASE_FILES=['https://github.com/madaratn/NovelReader-Windows/releases/download/offline-translator/','https://github.com/madaratn/NovelReader-Windows/releases/download/listen-model/','https://github.com/madaratn/NovelReader-Windows/releases/download/voices-model/']
ipcMain.handle('translator:fetch',async(e,url)=>{
 const base=typeof url==='string'?RELEASE_FILES.find(b=>url.startsWith(b)):null
 if(!base||!/^[\w.-]+$/.test(url.slice(base.length)))throw new Error('not an offline translator file')
 const r=await fetch(url,{redirect:'follow'})
 if(!r.ok||!r.body)return{status:r.status}
 const chunks=[];let done=0,said=0
 const reader=r.body.getReader()
 for(;;){const{done:end,value}=await reader.read();if(end)break;chunks.push(value);done+=value.length;if(Date.now()-said>150){said=Date.now();try{e.sender.send('translator:progress',{url,done})}catch{}}}
 return{status:200,bytes:Buffer.concat(chunks)}
})
require('./manga-fetch.cjs').createMangaFetch({app,ipcMain})
ipcMain.handle('plugin:popular',async(_e,{plugin,page,latest,genre})=>runner.popular(plugin,{page,latest,genre}))
ipcMain.handle('plugin:genres',async(_e,{plugin})=>runner.genres(plugin))
ipcMain.handle('plugin:parseNovel',async(_e,{plugin,path})=>runner.parseNovel(plugin,path))
ipcMain.handle('plugin:parseChapter',async(_e,{plugin,path})=>runner.parseChapter(plugin,path))
// "Pass the site check" (a chapter refused with "Captcha error, please open in webview"): the
// site's page in a check window shown at once; true once the check has passed.
ipcMain.handle('books:siteCheck',async(_e,{url})=>{if(!bookWeb||typeof url!=='string'||!bookWeb.allowed(url))return false;return bookWeb.solve(url,true,{byHand:true})})

const MIWAYOMI_BASE = process.env.MIWAYOMI_URL || 'http://127.0.0.1:4567';
let miwayomiProcess=null;
const miwayomiLogs=[];
function pushMiwayomiLog(kind,data){const lines=String(data||'').split(/\r?\n/).filter(Boolean);for(const line of lines){miwayomiLogs.push({time:new Date().toISOString(),kind,line});if(miwayomiLogs.length>500)miwayomiLogs.shift();console[kind==='stderr'?'error':'log']('[miwayomi]',line)}}
function engineRoot(){return app.isPackaged?path.join(process.resourcesPath,'engine'):path.join(app.getAppPath(),'engine')}
// The permission box of the video sources (electron/engine-box.cjs): the policy ships beside the engine.
const engineBox=require('./engine-box.cjs').createEngineBox({
 file:path.join(app.getPath('userData'),'engine-box.json'),
 policy:()=>app.isPackaged?path.join(process.resourcesPath,'engine','engine-sandbox.policy'):path.join(app.getAppPath(),'scripts','engine-sandbox.policy'),
 log:m=>pushMiwayomiLog('stderr','[box] '+m),
 onChange:st=>{try{if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('engine:box',st)}catch{}}})
// The engine's output, line by line (a chunk can end in the middle of a line).
function engineLines(stream,onLine){if(!stream)return;let rest='';stream.setEncoding('utf8');stream.on('data',d=>{rest+=d;let i;while((i=rest.indexOf('\n'))>=0){const l=rest.slice(0,i).replace(/\r$/,'');rest=rest.slice(i+1);if(l)onLine(l)}if(rest.length>65536){onLine(rest);rest=''}});stream.on('end',()=>{if(rest)onLine(rest);rest=''})}
function startMiwayomi(){
 if(miwayomiProcess)return true // one engine at a time (same port)
 const root=engineRoot(), jar=path.join(root,'miwayomi-all.jar');
 const java=path.join(root,'jre','bin',process.platform==='win32'?'javaw.exe':'java');
 if(!fs.existsSync(jar)||!fs.existsSync(java)){console.warn('Bundled Anime engine not prepared. Run npm run prepare:anime-engine');return false}
 const data=path.join(app.getPath('userData'),'miwayomi'); fs.mkdirSync(data,{recursive:true});
 // A restart keeps the lines of the run that stopped (they say why), for the problem report.
 if(miwayomiLogs.length)pushMiwayomiLog('stderr','---- engine started again ----');
 const box=engineBox.start({jar,data});
 if(box.boxed)pushMiwayomiLog('stdout','[box] video sources run in the permission box');
 const proc=miwayomiProcess=spawn(java,[...box.args,'-jar',jar,'--host','127.0.0.1','--port','4567','--no-open','--data',data],{windowsHide:true,stdio:['ignore','pipe','pipe']});
 engineLines(proc.stdout,l=>pushMiwayomiLog('stdout',l));
 const tail=[] // its last error lines: why it stopped, if it stops in the box
 engineLines(proc.stderr,l=>{if(engineBox.line(l))return;pushMiwayomiLog('stderr',l);tail.push(l);if(tail.length>6)tail.shift()});
 // Surface the runtime compatibility probe prominently in the Electron console.
 const runtimeProbeTimer=setTimeout(()=>{
   const probe=miwayomiLogs.filter(x=>x.line.includes('[novelreader] URLUtil')).map(x=>x.line);
   if(probe.length) console.log('[NovelReader Anime runtime probe]',probe.join(' | '));
   else console.warn('[NovelReader Anime runtime probe] URLUtil probe lines not seen yet');
 },2500);
 proc.once('exit',()=>clearTimeout(runtimeProbeTimer));
 proc.on('error',e=>pushMiwayomiLog('stderr','Process error: '+String(e.message||e)));
 proc.on('exit',(code,signal)=>{pushMiwayomiLog('stderr','Process exited code='+code+' signal='+signal);if(miwayomiProcess===proc)miwayomiProcess=null;engineBox.exited(box.id,{code,signal,lines:tail})}); return true;
}
// Video extraction walks several hoster servers and can take far longer than a
// catalogue call; a short timeout made slow sources (e.g. Mapple) look broken.
function miwayomiTimeout(pathname){
  const p=String(pathname).split('?')[0];
  // Manga sources (the sites themselves, often behind a check that takes its time): a long list
  // of chapters, a chapter's pages worked out one by one.
  if(p.startsWith('/api/v1/manga/')) return /\/(chapters|pages)$/.test(p)?60000:30000;
  if(/\/(videos|hosters|hosterVideos)$/.test(p)) return 60000;
  if(/\/(episodes|seasons|details)$/.test(p)) return 30000;
  if(/\/(search|popular|latest)$/.test(p)) return 15000;
  if(/\/extensions\/(install|repo)/.test(p)) return 60000;
  return 8000;
}
async function miwayomiRequest(pathname, init={}) {
  const timeoutMs=miwayomiTimeout(pathname);
  const controller=new AbortController(); const timer=setTimeout(()=>controller.abort(),timeoutMs);
  try {
    const r=await fetch(MIWAYOMI_BASE+pathname,{...init,signal:controller.signal,headers:{'Content-Type':'application/json',...(init.headers||{})}});
    engineBox.answered();
    const ct=r.headers.get('content-type')||'';
    if(!r.ok) {
      let detail='';
      try { detail=await r.text() } catch {}
      detail=String(detail||'').trim();
      if(detail.length>2000) detail=detail.slice(0,2000)+'…';
      throw new Error('Miwayomi HTTP '+r.status+(detail?' — '+detail:''));
    }
    return ct.includes('json')?await r.json():await r.text();
  } catch(e) {
    if(e&&e.name==='AbortError') throw new Error('Miwayomi request timed out after '+Math.round(timeoutMs/1000)+' s ('+String(pathname).split('?')[0]+')');
    throw e;
  } finally { clearTimeout(timer) }
}
// A request that finds the engine down starts it again and waits for it (electron/engine-supervisor.cjs).
const engineSupervisor=require('./engine-supervisor.cjs').createEngineSupervisor({request:miwayomiRequest,health:()=>miwayomiRequest('/api/v1/health'),isRunning:()=>Boolean(miwayomiProcess),start:startMiwayomi,log:m=>pushMiwayomiLog('stderr','[supervisor] '+m)});
ipcMain.handle('anime:miwayomiStatus', async()=>{try{const health=await miwayomiRequest('/api/v1/health');return {online:true,baseUrl:MIWAYOMI_BASE,health}}catch(e){if(!miwayomiProcess)startMiwayomi();return {online:false,starting:!!miwayomiProcess,baseUrl:MIWAYOMI_BASE,error:String(e.message||e)}}});
// ---- Problem report (electron/diagnostics.cjs) -------------------------------
// ---- Mini player (electron/mini-window.cjs) ----------------------------------------
const mini=require('./mini-window.cjs').createMiniWindow({screen,getWindow:()=>mainWindow})
ipcMain.handle('mini:set',(_e,on)=>on?mini.enter():mini.exit())
// ---- Profiles (electron/profiles.cjs) -----------------------------------------
ipcMain.handle('profile:list',()=>({list:profiles.list(),current:profiles.current(),pin:profiles.hasPin()}))
ipcMain.handle('profile:check-pin',(_e,pin)=>profiles.checkPin(String(pin||'')))
ipcMain.handle('profile:parental',(_e,o)=>profiles.parental(o&&typeof o==='object'?o:{}))
ipcMain.handle('profile:create',(_e,name,pin)=>{if(profiles.guarded())profiles.needPin(pin);return profiles.create(name)})
ipcMain.handle('profile:rename',(_e,{id,name,pin})=>{if(profiles.guarded())profiles.needPin(pin);return profiles.rename(String(id),name)})
ipcMain.handle('profile:color',(_e,{id,color})=>profiles.setColor(String(id),String(color)))
ipcMain.handle('profile:remove',async(_e,id,pin)=>{if(profiles.hasPin())profiles.needPin(pin);const part=profiles.partition(String(id));profiles.remove(String(id));if(part){try{await session.fromPartition(part).clearStorageData()}catch{}}return true})
// Switching opens a new window on the other profile's storage and closes this one.
ipcMain.handle('profile:switch',(_e,id,pin)=>{if(String(id)!==profiles.current()&&profiles.guarded())profiles.needPin(pin);profiles.select(String(id));const old=mainWindow;setTimeout(()=>{createWindow();if(old&&!old.isDestroyed())old.close()},50);return true})
// Weekly source check published by .github/workflows/source-scan.yml.
ipcMain.handle('books:status',async()=>{const r=await fetch('https://github.com/madaratn/NovelReader-Windows/releases/download/source-status/book-status.json',{redirect:'follow'});if(!r.ok)throw new Error('HTTP '+r.status);return r.json()})
ipcMain.handle('sources:status',async()=>{const r=await fetch('https://github.com/madaratn/NovelReader-Windows/releases/download/source-status/source-status.json',{redirect:'follow'});if(!r.ok)throw new Error('HTTP '+r.status);return r.json()})
ipcMain.handle('deeplink:take',()=>{const u=pendingDeepLink;pendingDeepLink='';return u})
ipcMain.handle('book:take',async()=>{const p=pendingBook;pendingBook='';if(!p)return null;const st=await fs.promises.stat(p);if(st.size>200*1024*1024)throw new Error('This file is too large.');return{name:path.basename(p),data:new Uint8Array(await fs.promises.readFile(p))}})
// The web invitation page (docs/party, GitHub Pages) when it is online, so links are clickable everywhere.
let inviteBase=null
ipcMain.handle('invite:base',async()=>{if(inviteBase!==null)return inviteBase;try{const r=await fetch('https://madaratn.github.io/NovelReader-Windows/party/',{method:'HEAD'});inviteBase=r.ok?'https://madaratn.github.io/NovelReader-Windows/party/#':''}catch{inviteBase=''}return inviteBase})
ipcMain.handle('report:collect',()=>diagnostics.collect({app,engineRoot:engineRoot(),engineLogs:miwayomiLogs,engineRunning:Boolean(miwayomiProcess),box:engineBox.status()}))
ipcMain.handle('engine:box',()=>engineBox.status())
ipcMain.handle('engine:setBox',async(_e,on)=>{engineBox.setOn(on!==false);await restartEngine();return engineBox.status()})
ipcMain.handle('report:redact',(_e,text)=>diagnostics.redact(String(text||'')))
ipcMain.handle('report:copy',(_e,text)=>{clipboard.writeText(String(text||''));return true})
ipcMain.handle('report:save',async(e,text)=>{const win=BrowserWindow.fromWebContents(e.sender);const r=await dialog.showSaveDialog(win,{title:'NovelReader',defaultPath:path.join(app.getPath('desktop'),'novelreader-report-'+new Date().toISOString().slice(0,10)+'.txt'),filters:[{name:'Text',extensions:['txt']}]});if(r.canceled||!r.filePath)return '';fs.writeFileSync(r.filePath,String(text||''),'utf8');return r.filePath})
ipcMain.handle('anime:miwayomiDebug',async()=>{const [health,sources,installed]=await Promise.all([miwayomiRequest('/api/v1/health'),miwayomiRequest('/api/v1/sources'),miwayomiRequest('/api/v1/extensions/installed')]);return {health,sources,installed,dataDir:path.join(app.getPath('userData'),'miwayomi'),engineJar:path.join(engineRoot(),'miwayomi-all.jar'),logs:miwayomiLogs.slice(-250)}});
// Cloudflare solver used by the video engine (see electron/flaresolverr.cjs).
let flare=null
const flareApi=()=>flare||(flare=createFlareSolverr({app}))
ipcMain.handle('flare:status',()=>flareApi().status())
// ---- Offline video downloads (electron/video-downloads.cjs) ----------------
let videoDl=null
const dlApi=()=>videoDl||(videoDl=createVideoDownloads({root:path.join(app.getPath('userData'),'video-downloads'),log:(...a)=>console.warn('[downloads]',...a),notify:()=>{for(const w of BrowserWindow.getAllWindows())try{w.webContents.send('dl:changed')}catch{}}}))
const dlIpc=fn=>async(_e,arg)=>{try{return await fn(arg)}catch(e){console.warn('[downloads]',e);throw new Error(e&&e.message||String(e))}}
ipcMain.handle('dl:start',dlIpc(p=>dlApi().start(p)))
ipcMain.handle('dl:list',dlIpc(()=>dlApi().list()))
ipcMain.handle('dl:cancel',dlIpc(id=>dlApi().cancel(String(id||''))))
ipcMain.handle('dl:remove',dlIpc(id=>dlApi().remove(String(id||''))))
ipcMain.handle('dl:clear',dlIpc(()=>dlApi().clear()))
ipcMain.handle('dl:configure',dlIpc(o=>dlApi().configure(o)))
ipcMain.handle('dl:usage',dlIpc(()=>dlApi().usage()))
ipcMain.handle('dl:base',dlIpc(()=>dlApi().base()))
ipcMain.handle('dl:openFolder',dlIpc(async()=>{const r=dlApi().root;fs.mkdirSync(r,{recursive:true});await shell.openPath(r);return true}))
ipcMain.handle('flare:install',()=>flareApi().install())
ipcMain.handle('flare:start',()=>flareApi().startAndWait())
ipcMain.handle('flare:reinstall',()=>flareApi().reinstall())
ipcMain.handle('flare:log',()=>{try{shell.openPath(path.join(app.getPath('userData'),'flaresolverr','flaresolverr.log'))}catch{}return true})
ipcMain.handle('anime:miwayomiFetch', async(_e,{path,method='GET',body})=>{
 if(typeof path!=='string'||!path.startsWith('/')) throw new Error('Invalid Miwayomi path');
 return engineSupervisor.call(path,{method,body:body==null?undefined:JSON.stringify(body)});
});


// ---- Local videos -------------------------------------------------------
// Files are served through a private nrlocal:// scheme, only from folders the
// user picked in a dialog. Range requests are supported so seeking works.
// Online music (radios, Audius, concerts) comes through nrstream:// (electron/media-stream.cjs): for
// the media elements only, not for the page's fetch().
protocol.registerSchemesAsPrivileged([{scheme:'nrlocal',privileges:{standard:true,secure:true,stream:true,supportFetchAPI:true}},{scheme:'nrstream',privileges:{standard:true,secure:true,stream:true}}])
const mediaRelay=createMediaStream({fetch:(u,o)=>require('electron').net.fetch(u,o)})
// (Counted for the smoke test: the page's request did reach the relay.)
let mediaAsked=0
const mediaStream=req=>{mediaAsked++;return mediaRelay(req)}
const VIDEO_EXT=new Set(['.mp4','.m4v','.webm','.mkv','.mov','.ogv'])
const MIME={'.mp4':'video/mp4','.m4v':'video/mp4','.webm':'video/webm','.mkv':'video/x-matroska','.mov':'video/quicktime','.ogv':'video/ogg'}
function foldersFile(){return path.join(app.getPath('userData'),'local-video-folders.json')}
function loadFolders(){try{const x=JSON.parse(fs.readFileSync(foldersFile(),'utf8'));return Array.isArray(x)?x.filter(f=>typeof f==='string'):[]}catch{return []}}
function saveFolders(list){fs.mkdirSync(path.dirname(foldersFile()),{recursive:true});fs.writeFileSync(foldersFile(),JSON.stringify(list,null,2))}
function isInsideAllowed(file){const real=path.resolve(file);return loadFolders().some(root=>{const rel=path.relative(path.resolve(root),real);return rel&&!rel.startsWith('..')&&!path.isAbsolute(rel)})}
function scanVideos(root,limit=5000){const out=[];const walk=(dir,depth)=>{if(depth>6||out.length>=limit)return;let entries=[];try{entries=fs.readdirSync(dir,{withFileTypes:true})}catch{return}
 for(const e of entries){if(e.name.startsWith('.'))continue;const full=path.join(dir,e.name);if(e.isDirectory())walk(full,depth+1);else if(e.isFile()&&VIDEO_EXT.has(path.extname(e.name).toLowerCase())){let size=0,mtime=0;try{const st=fs.statSync(full);size=st.size;mtime=st.mtimeMs}catch{}
  out.push({name:e.name,folder:root,relPath:path.relative(root,full),size,mtime,url:'nrlocal://media/?p='+encodeURIComponent(full)})}}};
 walk(root,0);return out.sort((a,b)=>a.relPath.localeCompare(b.relPath,undefined,{numeric:true,sensitivity:'base'}))}
ipcMain.handle('local:folders',async()=>loadFolders())
ipcMain.handle('local:addFolder',async e=>{const win=BrowserWindow.fromWebContents(e.sender);const r=await dialog.showOpenDialog(win,{title:'Choose a video folder',properties:['openDirectory']});if(r.canceled||!r.filePaths[0])return loadFolders();const list=loadFolders();if(!list.includes(r.filePaths[0]))list.push(r.filePaths[0]);saveFolders(list);return list})
ipcMain.handle('local:removeFolder',async(_e,folder)=>{const list=loadFolders().filter(f=>f!==folder);saveFolders(list);return list})
// Subtitles for a local video: files next to it and text tracks inside MKV files.
const localFileOf=url=>{let file='';try{file=new URL(String(url||'')).searchParams.get('p')||''}catch{};if(!file||!isInsideAllowed(file))throw new Error('This video is not in one of your folders.');return file}
const cleanLocal=fn=>async(_e,o)=>{try{return await fn(o||{})}catch(err){console.warn('[local tracks]',err);throw new Error(err&&err.message||String(err))}}
ipcMain.handle('local:tracks',cleanLocal(o=>localTracks.list(localFileOf(o.url))))
ipcMain.handle('local:subtitle',cleanLocal(o=>localTracks.subtitle(localFileOf(o.url),String(o.id||''))))
ipcMain.handle('local:listVideos',async()=>loadFolders().flatMap(f=>fs.existsSync(f)?scanVideos(f):[]))
function registerLocalProtocol(proto=protocol){
 proto.handle('nrstream',mediaStream)
 proto.handle('nrlocal',async req=>{
  try{
   const file=new URL(req.url).searchParams.get('p')||'';
   if(!file||!isInsideAllowed(file))return new Response('Forbidden',{status:403});
   const st=await fs.promises.stat(file);if(!st.isFile())return new Response('Not found',{status:404});
   const type=MIME[path.extname(file).toLowerCase()]||'application/octet-stream';
   const range=/bytes=(\d*)-(\d*)/.exec(req.headers.get('range')||'');
   if(range){let start=range[1]?Number(range[1]):0,end=range[2]?Number(range[2]):st.size-1;if(!range[1]&&range[2]){start=Math.max(0,st.size-Number(range[2]));end=st.size-1}
    end=Math.min(end,st.size-1);if(start>end||start>=st.size)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+st.size}});
    return new Response(Readable.toWeb(fs.createReadStream(file,{start,end})),{status:206,headers:{'Content-Type':type,'Content-Length':String(end-start+1),'Content-Range':`bytes ${start}-${end}/${st.size}`,'Accept-Ranges':'bytes'}})}
   return new Response(Readable.toWeb(fs.createReadStream(file)),{status:200,headers:{'Content-Type':type,'Content-Length':String(st.size),'Accept-Ranges':'bytes'}})
  }catch(e){return new Response('Error: '+String(e&&e.message||e),{status:500})}
 })
}


// ---- Internet Archive + torrent streaming ---------------------------------
// Errors crossing IPC keep a short user-facing message; details go to the console.
let torrents=null
function getTorrents(){if(!torrents)torrents=createTorrentManager({cacheRoot:path.join(app.getPath('temp'),'novelreader-torrents'),log:(...a)=>console.warn('[torrent]',...a)});return torrents}
const cleanIpc=fn=>async(_e,arg)=>{try{return await fn(arg)}catch(e){if(e&&e.detail)console.warn('[archive/torrent]',e.message,e.detail);else console.warn('[archive/torrent]',e);throw new Error(e&&e.message||String(e))}}
ipcMain.handle('archive:search',cleanIpc(q=>archive.search(String(q||''))))
ipcMain.handle('archive:files',cleanIpc(id=>archive.files(String(id||''))))
ipcMain.handle('torrent:start',cleanIpc(o=>getTorrents().start({identifier:String(o&&o.identifier||''),fileName:o&&o.fileName!=null?String(o.fileName):undefined,magnet:o&&o.magnet!=null?String(o.magnet):undefined})))
ipcMain.handle('torrent:status',cleanIpc(id=>getTorrents().status(String(id||''))))
ipcMain.handle('torrent:stop',cleanIpc(async id=>{await getTorrents().stop(String(id||''));return true}))
// ---- Backup / restore ----------------------------------------------------------
const winOf=e=>BrowserWindow.fromWebContents(e.sender)
const cleanErr=fn=>async(e,arg)=>{try{return await fn(e,arg)}catch(err){console.warn('[backup]',err);throw new Error(err&&err.message||String(err))}}
ipcMain.handle('backup:export',cleanErr((e,payload)=>backups.exportBackup(winOf(e),payload)))
// A file the person saves (a novel exported as EPUB): where to is asked; only such a file can be shown in its folder.
const savedFiles=new Set()
ipcMain.handle('file:save',cleanErr(async(e,o)=>{
 const name=String(o&&o.name||'book.epub').replace(/[\\/:*?"<>|\u0000-\u001f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,150)||'book.epub'
 const data=o&&o.data;if(!(data instanceof Uint8Array)||!data.length)throw new Error('Nothing to save.')
 if(data.length>1024*1024*1024)throw new Error('This file is too large.')
 const epub=/\.epub$/i.test(name)
 const r=await dialog.showSaveDialog(winOf(e),{defaultPath:path.join(app.getPath('documents'),name),filters:epub?[{name:'EPUB',extensions:['epub']}]:[]})
 if(r.canceled||!r.filePath)return{ok:false,canceled:true}
 await fs.promises.writeFile(r.filePath,Buffer.from(data.buffer,data.byteOffset,data.byteLength))
 savedFiles.add(r.filePath);return{ok:true,path:r.filePath}}))
ipcMain.handle('file:reveal',(_e,p)=>{const f=String(p||'');if(!savedFiles.has(f))return false;shell.showItemInFolder(f);return true})
ipcMain.handle('backup:import',cleanErr(e=>backups.importBackup(winOf(e))))
ipcMain.handle('backup:auto',cleanErr((_e,o)=>backups.autoBackup(o&&o.payload,{force:!!(o&&o.force)})))
ipcMain.handle('backup:listAuto',cleanErr(()=>backups.listAuto()))
ipcMain.handle('backup:readAuto',cleanErr((_e,name)=>backups.readAuto(String(name||''))))
ipcMain.handle('backup:openFolder',cleanErr(()=>backups.openFolder()))
// ---- Offline chapters + LNReader import ------------------------------------------
const plainErr=fn=>async(e,arg)=>{try{return await fn(e,arg||{})}catch(err){console.warn('[offline/import]',err);throw new Error(err&&err.message||String(err))}}
// A picture of a manhwa or manga chapter that the site gives only to its own pages (electron/comic-image.cjs).
ipcMain.handle('comic:image',plainErr((_e,url,referer)=>comicImage(bookWeb,url,referer,u=>isMangaPicture(u)?mangaAgent(app):'')))
// A chapter scrolling by itself: the screen stays on meanwhile.
let awakeBlocker=null
ipcMain.handle('power:awake',(_e,on)=>{try{if(on&&awakeBlocker==null)awakeBlocker=powerSaveBlocker.start('prevent-display-sleep');else if(!on&&awakeBlocker!=null){powerSaveBlocker.stop(awakeBlocker);awakeBlocker=null}}catch{}return awakeBlocker!=null})
// In a watch party: the PC does not go to sleep, and the window keeps its pace when it is minimized or
// covered (Windows slows such a window down; the friends would stop hearing from it and lose it).
let partyBlocker=null
ipcMain.handle('party:alive',(e,on)=>{on=!!on;try{if(on&&partyBlocker==null)partyBlocker=powerSaveBlocker.start('prevent-app-suspension');else if(!on&&partyBlocker!=null){powerSaveBlocker.stop(partyBlocker);partyBlocker=null}}catch{}try{e.sender.setBackgroundThrottling(!on)}catch{}return on})
ipcMain.handle('offline:save',plainErr((_e,o)=>offline.save(String(o.novelId||''),String(o.path||''),String(o.html||''),o.name)))
ipcMain.handle('offline:get',plainErr((_e,o)=>offline.get(String(o.novelId||''),String(o.path||''))))
ipcMain.handle('offline:list',plainErr((_e,o)=>offline.list(String(o.novelId||''))))
ipcMain.handle('offline:remove',plainErr((_e,o)=>offline.remove(String(o.novelId||''))))
ipcMain.handle('offline:usage',plainErr(()=>offline.usage()))
ipcMain.handle('offline:clear',plainErr(()=>offline.clearAll()))
ipcMain.handle('sync:status',plainErr(()=>folderSync.status()))
ipcMain.handle('sync:choose',plainErr(e=>folderSync.choose(BrowserWindow.fromWebContents(e.sender))))
ipcMain.handle('sync:read',plainErr(()=>folderSync.read()))
ipcMain.handle('sync:write',plainErr((_e,o)=>folderSync.write(o.data)))
ipcMain.handle('sync:disable',plainErr(()=>folderSync.disable()))
// ---- Videos on an iPhone through this PC (electron/engine-share.cjs) ---------
const {createEngineShare}=require('./engine-share.cjs')
const engineShare=createEngineShare({configFile:path.join(app.getPath('userData'),'engine-share.json'),log:(...a)=>console.warn('[share]',...a),sync:{read:()=>folderSync.readRaw(),write:x=>folderSync.writeRaw(x)},books:{list:id=>offline.list(id),get:(id,p)=>offline.get(id,p)}})
// A linked phone syncs with this PC's sync file: the cloud folder when there is one, else a file kept here.
ipcMain.handle('share:status',plainErr(()=>engineShare.status()))
ipcMain.handle('share:enable',plainErr(async()=>{folderSync.setHub(true);return engineShare.enable()}))
ipcMain.handle('share:disable',plainErr(()=>{folderSync.setHub(false);return engineShare.disable()}))
ipcMain.handle('share:renew',plainErr(()=>engineShare.renew()))
ipcMain.handle('share:send',plainErr((_e,item)=>engineShare.send(item)))
// From anywhere: a sealed message from the phone that reached the window through the internet (src/features/link-remote.ts).
ipcMain.handle('share:remote',plainErr((_e,text)=>engineShare.remote(text)))
ipcMain.handle('share:setRemote',plainErr((_e,on)=>engineShare.setRemote(!!on)))
app.whenReady().then(()=>{if(!SMOKE_TEST)engineShare.restore().catch(()=>{})})
app.on('will-quit',()=>engineShare.stop())
// The literature voices (electron/voices.cjs): their engine beside the app (resources/voice-engine).
const voices=require('./voices.cjs').createVoices({app,ipcMain,engineDir:()=>app.isPackaged?path.join(process.resourcesPath,'voice-engine'):path.join(app.getAppPath(),'voice-engine')})
app.on('will-quit',()=>voices.stop())
ipcMain.handle('lnreader:import',plainErr(e=>lnImporter.importBackup(BrowserWindow.fromWebContents(e.sender))))
// ---- Hardening ---------------------------------------------------------------------
// The window only ever shows the app itself. Links inside chapters open in the
// default browser instead of replacing the app; new windows, webviews and
// unexpected permissions are refused.
const DEV_ORIGIN='http://127.0.0.1:5173'
const isAppUrl=u=>{try{const x=new URL(u);return x.protocol==='file:'||(!app.isPackaged&&x.origin===DEV_ORIGIN)}catch{return false}}
const openOutside=u=>{try{const x=new URL(u);if((x.protocol==='https:'||x.protocol==='http:')&&!SMOKE_TEST)shell.openExternal(x.toString())}catch{}}
// AniList sign-in window: handled by electron/anilist.cjs, not by the rules below.
const {createAniList}=require('./anilist.cjs')
const anilist=createAniList({BrowserWindow,session,profiles})
ipcMain.handle('anilist:status',()=>anilist.status())
ipcMain.handle('anilist:login',async(e,clientId)=>anilist.login(BrowserWindow.fromWebContents(e.sender),clientId))
ipcMain.handle('anilist:token',async(_e,{token})=>anilist.setToken(String(token||'').trim()))
ipcMain.handle('anilist:logout',()=>anilist.logout())
ipcMain.handle('anilist:call',async(_e,{name,vars})=>anilist.call(String(name),vars||{}))
// MyAnimeList sign-in window: handled by electron/mal.cjs.
// Cast to a TV on the same Wi-Fi (electron/cast.cjs).
const {createCast}=require('./cast.cjs')
const caster=createCast({})
ipcMain.handle('cast:scan',()=>caster.scan())
ipcMain.handle('cast:start',(_e,o)=>caster.start(o||{}))
ipcMain.handle('cast:control',(_e,{action,value}={})=>caster.control(String(action),value))
ipcMain.handle('cast:status',()=>caster.status())
ipcMain.handle('cast:stop',()=>caster.stop())
app.on('will-quit',()=>caster.close())
// Sound for videos in AC3 / DTS (electron/audio-fix.cjs).
const {createAudioFix}=require('./audio-fix.cjs')
const audioFix=createAudioFix({app})
ipcMain.handle('audiofix:start',async(e,src)=>audioFix.start(String(src||''),p=>{try{e.sender.send('audiofix:progress',p)}catch{}}))
ipcMain.handle('audiofix:stop',()=>{audioFix.stopAll();return true})
app.on('will-quit',()=>audioFix.close())
// Subtitles for any video: online (Wyzie Subs) or written by AI on this PC (electron/subtitles.cjs).
const {createSubtitles}=require('./subtitles.cjs')
const subtitles=createSubtitles({app,ensureFfmpeg:cb=>audioFix.ensure(cb)})
ipcMain.handle('subs:search',(_e,o)=>subtitles.search(o||{}))
ipcMain.handle('subs:fetch',(_e,o)=>subtitles.fetchSub(o||{}))
ipcMain.handle('subs:aiReady',(_e,size)=>subtitles.aiReady(size==='small'?'small':'base'))
ipcMain.handle('subs:aiPrepare',async(e,size)=>{await subtitles.prepare(size==='small'?'small':'base',p=>{try{e.sender.send('subs:aiProgress',p)}catch{}});return true})
ipcMain.handle('subs:aiChunk',(_e,o)=>subtitles.transcribe({...(o||{}),size:o&&o.size==='small'?'small':'base'}))
ipcMain.handle('subs:sound',(_e,o)=>subtitles.sound(o||{}))
const {createMAL}=require('./mal.cjs')
const mal=createMAL({BrowserWindow,session,profiles})
ipcMain.handle('mal:status',()=>mal.status())
ipcMain.handle('mal:login',async(e,{clientId,clientSecret}={})=>mal.login(BrowserWindow.fromWebContents(e.sender),clientId,clientSecret))
ipcMain.handle('mal:logout',()=>mal.logout())
ipcMain.handle('mal:call',async(_e,{name,vars})=>mal.call(String(name),vars||{}))
// Sign-in windows are recognised when the event happens (they are registered just
// after their contents are created).
// Same for the hidden windows that pass a book site's check (electron/book-web.cjs):
// they follow their own, stricter rules.
let bookWeb=null
const isAuth=c=>anilist.isAuthWindow(c)||mal.isAuthWindow(c)||!!(bookWeb&&bookWeb.isCheckWindow(c))
app.on('web-contents-created',(_e,contents)=>{
 if(isAuth(contents))return
 contents.setWindowOpenHandler(({url})=>{if(isAuth(contents))return{action:'deny'};openOutside(url);return{action:'deny'}})
 contents.on('will-navigate',(e,url)=>{if(isAuth(contents))return;if(!isAppUrl(url)){e.preventDefault();openOutside(url)}})
 contents.on('will-redirect',(e,url)=>{if(isAuth(contents))return;if(!isAppUrl(url))e.preventDefault()})
 contents.on('will-attach-webview',e=>e.preventDefault())
})
const ALLOWED_PERMISSIONS=new Set(['notifications','fullscreen','clipboard-sanitized-write'])
// The microphone and the camera, only for NovelReader's own pages (watch party
// voice channel and camera bubbles, each turned on by the user).
const permissionAllowed=(permission,details)=>ALLOWED_PERMISSIONS.has(permission)||(permission==='media'&&(!details||!details.requestingUrl||isAppUrl(details.requestingUrl))&&(!details||!Array.isArray(details.mediaTypes)||details.mediaTypes.every(t=>t==='audio'||t==='video'))&&(!details||details.mediaType==null||['audio','video','unknown'].includes(details.mediaType)))
const permissionRequest=(_wc,permission,cb,details)=>cb(permissionAllowed(permission,details))
const permissionCheck=(_wc,permission,_origin,details)=>permissionAllowed(permission,details)
app.whenReady().then(()=>{
 session.defaultSession.setPermissionRequestHandler(permissionRequest)
 session.defaultSession.setPermissionCheckHandler(permissionCheck)
})
let torrentsShutDown=false
app.on('before-quit',e=>{if(torrents&&!torrentsShutDown){e.preventDefault();torrentsShutDown=true;torrents.shutdown().catch(()=>{}).finally(()=>app.quit())}})

// NR_SMOKE_TEST=1: start Electron, check the preload bridge and (optionally)
// stream the first MiB of an Internet Archive torrent, then exit. Used in CI.
// Smoke test of the online music (Discover): its audio comes through the relay (nrstream://,
// media-stream.cjs). In the real page: the page's fetch() cannot use the scheme, a private address is
// refused, and a concert piece of the Internet Archive plays (found as the app finds it). Without
// network that piece is only reported; a radio and an Audius track are only reported.
async function smokeMusic(win){
 const play=(u,ms=30000)=>win.webContents.executeJavaScript(`new Promise(res=>{const a=new Audio();a.muted=true;const done=v=>{clearTimeout(tm);a.onerror=a.onloadedmetadata=null;a.removeAttribute('src');a.load();res(v)};const tm=setTimeout(()=>done('timeout'),${ms});a.onloadedmetadata=()=>done('ok '+(isFinite(a.duration)?Math.round(a.duration)+' s':'live'));a.onerror=()=>done('error '+(a.error&&a.error.code));a.src=window.novelReader.mediaUrl(${JSON.stringify(u)})})`)
 const get=async(u,ms=10000)=>{const c=new AbortController(),tm=setTimeout(()=>c.abort(),ms);try{const r=await fetch(u,{signal:c.signal,headers:{Accept:'application/json','User-Agent':'NovelReader smoke test'}});if(!r.ok)throw new Error('HTTP '+r.status);return await r.json()}finally{clearTimeout(tm)}}
 const err=e=>'no answer: '+String(e&&e.message||e)
 const r={}
 let n=mediaAsked
 r.fetch=await win.webContents.executeJavaScript("fetch(window.novelReader.mediaUrl('https://archive.org/')).then(()=>'allowed',()=>'refused')")
 r.fetchReachedRelay=mediaAsked>n;n=mediaAsked
 r.private=await play('http://127.0.0.1:9/x.mp3',10000)
 // The audio element's request reached the relay (the page's content policy lets it), which refused it.
 r.privateReachedRelay=mediaAsked>n
 try{
  // (As the app asks: recordings only, not the bands' pages; their best copy, MP3 or Ogg.)
  const s=await get('https://archive.org/advancedsearch.php?q=collection%3Aetree+AND+mediatype%3Aetree&fl%5B%5D=identifier&sort%5B%5D=downloads+desc&rows=3&output=json')
  for(const d of s.response.docs){
   const m=await get('https://archive.org/metadata/'+encodeURIComponent(d.identifier))
   const f=['VBR MP3','MP3','64Kbps MP3','Ogg Vorbis'].map(x=>(m.files||[]).find(f=>f.format===x)).find(Boolean)
   if(f){r.archiveUrl='https://archive.org/download/'+encodeURIComponent(d.identifier)+'/'+f.name.split('/').map(encodeURIComponent).join('/');break}
  }
  if(!r.archiveUrl)r.archiveNet='no recording with an MP3 or Ogg copy in the first three'
 }catch(e){r.archiveNet=err(e)}
 if(r.archiveUrl)r.archive=await play(r.archiveUrl,25000)
 try{const t=await get('https://api.audius.co/v1/tracks/trending?time=week&limit=10&app_name=NovelReader');const x=t.data.find(x=>x.is_streamable!==false&&!x.is_stream_gated&&!(x.access&&x.access.stream===false));r.audius=await play('https://api.audius.co/v1/tracks/'+x.id+'/stream?app_name=NovelReader',15000)}catch(e){r.audius=err(e)}
 try{const l=await get('https://de1.api.radio-browser.info/json/stations/search?hidebroken=true&order=clickcount&reverse=true&codec=MP3&limit=5');const x=l.find(x=>x.url_resolved&&Number(x.hls)!==1);r.radio=x.name+': '+await play(x.url_resolved,15000)}catch(e){r.radio=err(e)}
 r.pass=r.fetch==='refused'&&!r.fetchReachedRelay&&/^error/.test(r.private)&&r.privateReachedRelay&&(!r.archiveUrl||/^ok/.test(r.archive))
 return r
}
async function runSmokeTest(win){
 const result={}
 try{
  await new Promise(r=>win.webContents.once('did-finish-load',r))
  result.bridge=await win.webContents.executeJavaScript("['torrentStart','torrentStatus','torrentStop','archiveSearch','archiveFiles','backupExport','backupImport','backupAuto','backupListAuto','backupReadAuto','appVersion','updateCheck','onUpdateStatus','focusWindow','offlineSave','offlineGet','importLNReader','syncStatus','syncRead','syncWrite','localTracks','localSubtitle'].every(k=>typeof window.novelReader[k]==='function')")
  result.backup=await win.webContents.executeJavaScript("(async()=>{const p={app:'NovelReader',version:1,exportedAt:Date.now(),data:{library:JSON.stringify([{id:'x',name:'Smoke'}])}};const a=await window.novelReader.backupAuto(p);const b=await window.novelReader.backupAuto(p);const list=await window.novelReader.backupListAuto();const back=await window.novelReader.backupReadAuto(list[0].name);return {first:a.saved,second:b.saved,listed:list.length,novels:list[0].novels,same:back.data.library===p.data.library}})()")
  const id=process.env.NR_SMOKE_ARCHIVE_ID
  if(id){
   const info=await getTorrents().start({identifier:id})
   const r=await fetch(info.streamUrl,{headers:{Range:'bytes=0-1048575'}})
   const buf=Buffer.from(await r.arrayBuffer())
   result.stream={status:r.status,contentRange:r.headers.get('content-range'),bytes:buf.length,mp4:buf.slice(4,8).toString('latin1')==='ftyp',file:info.fileName}
   await getTorrents().stop(info.sessionId)
  }
  // Local Videos tracks on a real Chromium: embedded subtitles + audio track switching.
  const vdir=process.env.NR_SMOKE_VIDEO_DIR
  if(vdir){
   saveFolders([path.resolve(vdir)])
   result.tracks=await win.webContents.executeJavaScript(`(async()=>{const nr=window.novelReader;const v=(await nr.localListVideos()).find(x=>x.name==='tracks.mkv');const t=await nr.localTracks(v.url);const vtt=await nr.localSubtitle(v.url,t.subtitles[1].id);
    const el=document.createElement('video');el.muted=true;el.src=v.url;document.body.append(el);await new Promise((ok,ko)=>{el.onloadedmetadata=ok;el.onerror=()=>ko(new Error('video error '+(el.error&&el.error.code)))});
    const at=el.audioTracks;const n=at?at.length:0;if(n>1)at[1].enabled=true;const r={subs:t.subtitles.length,vtt:vtt.includes('Hello, world'),audio:n,labels:at?[...at].map(x=>x.label):[],switched:n>1&&at[1].enabled&&!at[0].enabled};el.remove();return r})()`)
  }
  // Firefox's offline translator in the packaged page (file://, its content policy, the worker),
  // with the real English → French files (the "offline-translator" release, through the main
  // process). A failed download is only reported.
  result.offline=await win.webContents.executeJavaScript(`(async()=>{const t0=Date.now();try{const out=await Promise.race([window.__nrOfflineTranslate(['Sunny looked at the <i>dark</i> sky and sighed.'],'fr',{from:'en'}),new Promise((_,ko)=>setTimeout(()=>ko(new Error('offline-failed — no answer in 90 s')),90000))]);return{ok:true,out:out[0],seconds:(Date.now()-t0)/1000}}catch(e){return{ok:false,error:String(e&&e.message||e),seconds:(Date.now()-t0)/1000}}})()`)
  console.log('offline translation: '+JSON.stringify(result.offline))
  result.offlineOk=result.offline.ok?(/<i>[^<]+<\/i>/.test(result.offline.out)&&result.offline.out!=='Sunny looked at the <i>dark</i> sky and sighed.'):/^offline-download/.test(result.offline.error||'')
  result.music=await smokeMusic(win)
  console.log('online music: '+JSON.stringify(result.music))
  result.security=await win.webContents.executeJavaScript("(async()=>{const csp=!!document.querySelector('meta[http-equiv=Content-Security-Policy]');const before=location.href;const w=window.open('https://example.com');try{location.href='https://example.com/'}catch{}await new Promise(r=>setTimeout(r,800));return{csp,popupBlocked:w===null,stayed:location.href===before}})()")
  // The process that draws the window is taken away: the window loads again by itself.
  result.reborn=await new Promise(res=>{const tm=setTimeout(()=>res(false),20000);win.webContents.once('did-finish-load',()=>{clearTimeout(tm);win.webContents.executeJavaScript("typeof window.novelReader.appVersion==='function'&&!!document.querySelector('#root')").then(v=>res(v===true),()=>res(false))});win.webContents.forcefullyCrashRenderer()})
  result.ok=result.music.pass===true&&result.offlineOk===true&&result.bridge===true&&result.reborn===true&&result.security&&result.security.csp&&result.security.popupBlocked&&result.security.stayed&&result.backup&&result.backup.first===true&&result.backup.second===false&&result.backup.same===true&&(!id||(result.stream.status===206&&result.stream.bytes===1048576))&&(!vdir||(result.tracks.subs===2&&result.tracks.vtt&&result.tracks.audio===2&&result.tracks.switched))
 }catch(e){result.ok=false;result.error=String(e&&e.message||e)}
 console.log('SMOKE_RESULT '+JSON.stringify(result))
 if(torrents)await torrents.shutdown().catch(()=>{})
 app.exit(result.ok?0:1)
}

app.whenReady().then(()=>{try{bookWeb=createBookWeb({session,BrowserWindow,log:m=>console.log(m)});runner.configure(bookWeb)}catch(e){console.warn('[books] web',e)}
 runner.useCodeList(path.join(app.getPath('userData'),'book-pins.json'))
registerLocalProtocol();if(SMOKE_TEST){runSmokeTest(createWindow());return}if(!bg.startedInBackground)splash.start();try{flareApi().start()}catch{}startMiwayomi();createWindow();updater.start()})
// The video engine (Java) must really be gone before an update replaces the files:
// on Windows it is closed with its whole process tree, and waited for.
function killEngine(p){try{if(process.platform==='win32'&&p.pid)require('child_process').spawnSync('taskkill',['/pid',String(p.pid),'/T','/F'],{windowsHide:true,timeout:5000});else p.kill()}catch{try{p.kill()}catch{}}}
function stopEngineNow(){engineSupervisor.stop();const p=miwayomiProcess;if(!p)return;miwayomiProcess=null;engineBox.forget();killEngine(p)}
// The box was switched: the engine starts again, once the old one is gone (same port).
async function restartEngine(){const p=miwayomiProcess;engineBox.forget();if(p){const gone=new Promise(r=>{p.once('exit',r);setTimeout(r,8000)});killEngine(p);await gone}if(!miwayomiProcess)startMiwayomi()}
// The downloads stop first: stopping the engine under them would count as a failure of each.
app.on('before-quit',()=>{try{videoDl&&videoDl.close()}catch{}stopEngineNow();try{flare&&flare.stop()}catch{}})
app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit()})
