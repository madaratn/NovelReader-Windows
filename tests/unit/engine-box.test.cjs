const test=require('node:test')
const assert=require('node:assert')
const fs=require('fs'),os=require('os'),path=require('path')
const{createEngineBox,DEBUG}=require('../../electron/engine-box.cjs')

function tmp(){const d=fs.mkdtempSync(path.join(os.tmpdir(),'nr-box-'));const policy=path.join(d,'engine-sandbox.policy');fs.writeFileSync(policy,'grant {};');return{d,policy,file:path.join(d,'engine-box.json')}}
const JAR='C:\\Program Files\\NovelReader\\resources\\engine\\miwayomi-all.jar',DATA='C:\\Users\\Ali Bén\\AppData\\Roaming\\NovelReader\\miwayomi'

test('on by default: the Java options of the box, before -jar',()=>{
 const{policy,file}=tmp(),box=createEngineBox({file,policy})
 const s=box.start({jar:JAR,data:DATA})
 assert.ok(s.boxed)
 assert.deepStrictEqual(s.args,['-Djava.security.manager','-Djava.security.policy='+policy,'-Dnr.engine.jar='+JAR,'-Dnr.data='+DATA,DEBUG])
 assert.match(DEBUG,/access:failure,codebase=file:\/nowhere\//)
 const st=box.status()
 assert.deepStrictEqual([st.available,st.on,st.active,st.fellBack],[true,true,true,null])
})

test('off by the switch, or without the policy: no box',()=>{
 const{policy,file}=tmp(),box=createEngineBox({file,policy})
 box.setOn(false)
 assert.deepStrictEqual(JSON.parse(fs.readFileSync(file,'utf8')),{off:true})
 assert.deepStrictEqual(box.start({jar:JAR,data:DATA}).args,[])
 assert.strictEqual(box.status().on,false)
 box.setOn(true)
 assert.ok(box.start({jar:JAR,data:DATA}).boxed)
 const gone=createEngineBox({file:path.join(os.tmpdir(),'nr-none.json'),policy:path.join(os.tmpdir(),'no-such.policy')})
 assert.deepStrictEqual(gone.start({jar:JAR,data:DATA}).args,[])
 assert.strictEqual(gone.status().available,false)
})

test('the engine stops before it answered in the box: the next start goes without it, once',()=>{
 const{policy,file}=tmp(),changes=[],logs=[]
 const box=createEngineBox({file,policy,now:()=>1000,onChange:s=>changes.push(s),log:m=>logs.push(m)})
 const a=box.start({jar:JAR,data:DATA})
 box.exited(a.id,{code:1,lines:['Error occurred during initialization of VM','java.lang.Error: A command line option has attempted to allow or enable the Security Manager.']})
 const st=box.status()
 assert.strictEqual(st.fellBack.at,1000)
 assert.match(st.fellBack.why,/^exit 1: .*Security Manager/)
 assert.strictEqual(changes.length,1)
 assert.match(logs[0],/starts without it/)
 const b=box.start({jar:JAR,data:DATA})
 assert.deepStrictEqual([b.boxed,b.args],[false,[]])
 // Switching the box again tries it again.
 box.setOn(true)
 assert.strictEqual(box.status().fellBack,null)
 assert.ok(box.start({jar:JAR,data:DATA}).boxed)
})

test('why it stopped: the last lines of its output, also those read after the exit',()=>{
 const{policy,file}=tmp(),box=createEngineBox({file,policy})
 const tail=[],a=box.start({jar:JAR,data:DATA})
 box.exited(a.id,{code:1,lines:tail})
 assert.strictEqual(box.status().fellBack.why,'exit 1')
 tail.push('Error: Could not find or load main class x','Caused by: java.lang.ClassNotFoundException: x')
 assert.strictEqual(box.status().fellBack.why,'exit 1: Error: Could not find or load main class x | Caused by: java.lang.ClassNotFoundException: x')
})

test('not a failure of the box: it had answered, it was stopped on purpose, or an older engine exits',()=>{
 const{policy,file}=tmp(),box=createEngineBox({file,policy})
 const a=box.start({jar:JAR,data:DATA});box.answered();box.exited(a.id,{code:137})
 assert.strictEqual(box.status().fellBack,null)
 const b=box.start({jar:JAR,data:DATA});box.forget();box.exited(b.id,{code:1})
 assert.strictEqual(box.status().fellBack,null)
 const c=box.start({jar:JAR,data:DATA}),d=box.start({jar:JAR,data:DATA})
 box.exited(c.id,{code:1}) // the old one exits after the new one started
 assert.strictEqual(box.status().fellBack,null)
 assert.strictEqual(box.status().active,true)
 box.exited(d.id,{code:0,signal:null})
 assert.ok(box.status().fellBack,'the current one, which never answered')
 assert.strictEqual(box.status().active,false)
})

// What Java writes for each refusal (java.security.debug=access:failure), between lines of the engine.
const refusal=(right,frames,codebase)=>['access: access denied '+right,'java.lang.Exception: Stack trace',
 '\tat java.base/java.lang.Thread.dumpStack(Thread.java:2210)','\tat java.base/java.security.AccessControlContext.checkPermission(AccessControlContext.java:478)',
 ...frames.map(f=>'\tat '+f),
 'access: domain that failed ProtectionDomain  ('+codebase+' <no signer certificates>)',
 ' miwayomi.extension.ChildFirstURLClassLoader@6d4b1c02',' <no principals>',' java.security.Permissions@3c0ecd4b (',' ("java.net.SocketPermission" "*" "connect,resolve")',' ("java.util.PropertyPermission" "*" "read")',')']
const WCO='file:/C:/Users/Ali%20B%C3%A9n/AppData/Roaming/NovelReader/miwayomi/extensions/aniyomi-en.wcofun-v14.1.jar'

test('refusals: counted by right, first code outside Java and extension, kept out of the log',()=>{
 const{policy,file}=tmp(),box=createEngineBox({file,policy})
 const lines=['[miwayomi] Extension loaded: Wcofun',
  ...refusal('("java.io.FilePermission" "C:\\\\Users\\\\Ali Bén\\\\AppData\\\\Local\\\\Temp" "read")',['java.base/java.io.File.isDirectory(File.java:862)','eu.kanade.tachiyomi.lib.LocalServer.start(LocalServer.kt:40)','eu.kanade.tachiyomi.animeextension.en.wcofun.Wcofun.getVideoList(Wcofun.kt:88)'],WCO),
  '[miwayomi] video hoster Wcofun / Server 1: java.io.IOException: closed',
  ...refusal('("java.io.FilePermission" "C:\\\\Users\\\\Ali Bén\\\\AppData\\\\Local\\\\Temp" "read")',['java.base/java.io.File.isDirectory(File.java:862)','eu.kanade.tachiyomi.lib.LocalServer.start(LocalServer.kt:40)'],WCO),
  ...refusal('("java.net.SocketPermission" "10.1.0.51" "resolve")',['java.net.http/jdk.internal.net.http.Response.<init>(Response.java:73)'],'null'),
  'Exception in thread "main" java.lang.IllegalStateException: boom','\tat miwayomi.Main.main(Main.kt:3)']
 const kept=lines.filter(l=>!box.line(l))
 assert.deepStrictEqual(kept,['[miwayomi] Extension loaded: Wcofun','[miwayomi] video hoster Wcofun / Server 1: java.io.IOException: closed','Exception in thread "main" java.lang.IllegalStateException: boom','\tat miwayomi.Main.main(Main.kt:3)'])
 assert.deepStrictEqual(box.status().refusals,[
  {right:'("java.io.FilePermission" "C:\\\\Users\\\\Ali Bén\\\\AppData\\\\Local\\\\Temp" "read")',at:'eu.kanade.tachiyomi.lib.LocalServer.start',ext:'aniyomi-en.wcofun-v14.1',count:2},
  {right:'("java.net.SocketPermission" "10.1.0.51" "resolve")',at:'',ext:'',count:1}])
})

test('a refusal cut by other lines of the engine: what was read is kept, the rest of the dump too',()=>{
 const{policy,file}=tmp(),box=createEngineBox({file,policy})
 const r=refusal('("java.lang.RuntimePermission" "createClassLoader")',['miwayomi.extension.JarFixer.fixStackmapFrames(JarFixer.kt:52)'],WCO)
 const lines=[...r.slice(0,4),'[miwayomi] converting x.apk (dex -> jar)...',...r.slice(4)]
 const kept=lines.filter(l=>!box.line(l))
 assert.deepStrictEqual(kept,['[miwayomi] converting x.apk (dex -> jar)...','\tat miwayomi.extension.JarFixer.fixStackmapFrames(JarFixer.kt:52)'])
 assert.deepStrictEqual(box.status().refusals.map(x=>[x.right,x.count]),[['("java.lang.RuntimePermission" "createClassLoader")',1]])
 // Switching the box clears the list.
 box.setOn(true)
 assert.deepStrictEqual(box.status().refusals,[])
})
