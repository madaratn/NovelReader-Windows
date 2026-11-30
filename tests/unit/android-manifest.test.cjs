// The phone app's privacy settings: no copy of its data in the cloud backup (library, history,
// the PC link's keys), the transfer to a new phone kept; the problem report's plugin is there.
const test=require('node:test')
const assert=require('node:assert')
const fs=require('fs')
const path=require('path')
const root=path.join(__dirname,'..','..','android','app','src','main')

test('Android backup: none to the cloud, the transfer to a new phone kept',()=>{
 const m=fs.readFileSync(path.join(root,'AndroidManifest.xml'),'utf8')
 assert.match(m,/android:allowBackup="false"/)
 assert.match(m,/android:dataExtractionRules="@xml\/data_extraction_rules"/)
 const x=fs.readFileSync(path.join(root,'res','xml','data_extraction_rules.xml'),'utf8')
 const cloud=/<cloud-backup>([\s\S]*?)<\/cloud-backup>/.exec(x)?.[1]||''
 for(const d of['root','file','database','sharedpref','external'])assert.match(cloud,new RegExp('<exclude domain="'+d+'" path="\\."'),d)
 assert.doesNotMatch(cloud,/<include/)
 assert.doesNotMatch(x,/<device-transfer>[\s\S]*<exclude/)
})

test('the problem report plugin is registered',()=>{
 const a=fs.readFileSync(path.join(root,'java','com','madaratn','novelreader','MainActivity.java'),'utf8')
 assert.match(a,/registerPlugin\(DiagnosticsPlugin\.class\)/)
 const p=fs.readFileSync(path.join(root,'java','com','madaratn','novelreader','DiagnosticsPlugin.java'),'utf8')
 assert.match(p,/@CapacitorPlugin\(name = "Diagnostics"\)/)
 // Only this app's own lines (the person's other apps are never read).
 assert.match(p,/"--pid=" \+ Process\.myPid\(\)/)
})
