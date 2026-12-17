#!/usr/bin/env node
// The literature voices' engine for Windows (electron/voices.cjs), put in voice-engine/ for
// electron-builder (extraResources): onnxruntime-node's native files for Windows x64 (the version
// below, from npm), its JavaScript in one file (ort.cjs, with onnxruntime-common), and the Visual C++
// runtime files onnxruntime.dll needs (Microsoft's redistributable, from this Windows machine), so
// that a PC without that runtime installed still has the voices. Elsewhere than on Windows only the
// JavaScript is made, with the native files of this system when asked (--native, for tests).
//   node scripts/prepare-voice-engine.cjs [--native] [--from <a folder with node_modules/onnxruntime-node>]
const fs=require('fs'),path=require('path'),os=require('os'),{execFileSync}=require('child_process')
const VERSION='1.31.1'
const root=path.join(__dirname,'..'),out=path.join(root,'voice-engine')
const arg=n=>{const i=process.argv.indexOf(n);return i<0?null:process.argv[i+1]||''}
let modules=arg('--from')
if(!modules){
 modules=fs.mkdtempSync(path.join(os.tmpdir(),'nr-ort-'))
 execFileSync(process.platform==='win32'?'npm.cmd':'npm',['install','--no-save','--ignore-scripts','--no-audit','--no-fund','--no-package-lock','--prefix',modules,'onnxruntime-node@'+VERSION],{stdio:'inherit',shell:process.platform==='win32'})}
const pkg=path.join(modules,'node_modules','onnxruntime-node')
const version=JSON.parse(fs.readFileSync(path.join(pkg,'package.json'),'utf8')).version
if(version!==VERSION)throw new Error('onnxruntime-node '+version+', '+VERSION+' expected')
fs.rmSync(out,{recursive:true,force:true});fs.mkdirSync(out,{recursive:true})

// The JavaScript in one file; the native binding is loaded from beside it.
let moved=false
const beside={name:'binding-beside',setup(b){b.onLoad({filter:/onnxruntime-node[\\/]dist[\\/]binding\.js$/},a=>{
 const js=fs.readFileSync(a.path,'utf8'),fixed=js.replace(/require\(`\.\.\/bin\/napi-v6\/\$\{process\.platform\}\/\$\{process\.arch\}\/onnxruntime_binding\.node`\)/,"require(require('path').join(__dirname,'onnxruntime_binding.node'))")
 moved=fixed!==js;return{contents:fixed,loader:'js'}})}}
const done=require('esbuild').build({entryPoints:[path.join(pkg,'dist','index.js')],bundle:true,platform:'node',format:'cjs',target:'node20',
 outfile:path.join(out,'ort.cjs'),nodePaths:[path.join(modules,'node_modules')],logLevel:'error',plugins:[beside],
 banner:{js:'// onnxruntime-node '+VERSION+' (Microsoft, MIT) and onnxruntime-common, in one file (scripts/prepare-voice-engine.cjs).'}})
done.then(()=>{
 if(!moved)throw new Error('onnxruntime-node: the place its binding is loaded from changed')
 for(const l of['LICENSE','LICENSE.txt','ThirdPartyNotices.txt'])if(fs.existsSync(path.join(pkg,l)))fs.copyFileSync(path.join(pkg,l),path.join(out,l==='ThirdPartyNotices.txt'?'ThirdPartyNotices-onnxruntime.txt':'LICENSE-onnxruntime.txt'))

const copyNative=(platform,arch)=>{
 const bin=path.join(pkg,'bin','napi-v6',platform,arch)
 for(const f of fs.readdirSync(bin))if(/^(onnxruntime_binding\.node|onnxruntime\.dll|libonnxruntime\.so\.1|libonnxruntime\.[\d.]+\.dylib)$/.test(f))fs.copyFileSync(path.join(bin,f),path.join(out,f))}
if(process.platform==='win32'){
 copyNative('win32','x64')
 // The Visual C++ runtime onnxruntime.dll is linked with (Windows loads it from beside the DLL first).
 const sys=path.join(process.env.SystemRoot||'C:\\Windows','System32')
 for(const f of['msvcp140.dll','msvcp140_1.dll','msvcp140_atomic_wait.dll','vcruntime140.dll','vcruntime140_1.dll'])fs.copyFileSync(path.join(sys,f),path.join(out,f))
}else if(process.argv.includes('--native'))copyNative(process.platform,process.arch)
console.log('voice engine:',fs.readdirSync(out).map(f=>f+' '+fs.statSync(path.join(out,f)).size).join(', '))
}).catch(e=>{console.error(e.message||e);process.exit(1)})
