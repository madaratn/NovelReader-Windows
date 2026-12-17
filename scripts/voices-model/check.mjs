// The files build.py made must be the ones the app expects: src/lib/voices/files.ts writes each file's
// name, size and SHA-256. node scripts/voices-model/check.mjs <build.py's output (JSON)> src/lib/voices/files.ts
import fs from 'node:fs'
const made = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const pins = [...fs.readFileSync(process.argv[3], 'utf8').matchAll(/\{name:'([^']+)',size:(\d+),sha256:'([0-9a-f]{64})'\}/g)].map(m => ({ name: m[1], size: +m[2], sha256: m[3] }))
let bad = pins.length ? 0 : 1
for (const p of pins) {
  const m = made.find(x => x.name === p.name), ok = !!m && m.size === p.size && m.sha256 === p.sha256
  if (!ok) bad++
  console.log(ok ? 'same' : 'DIFFERENT', p.name, m ? `${m.size} ${m.sha256}` : 'not made', ok ? '' : `(the app expects ${p.size} ${p.sha256})`)
}
process.exit(bad ? 1 : 0)
