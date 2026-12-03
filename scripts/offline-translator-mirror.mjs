// Copies Firefox's offline translator (engine + language models, MPL-2.0) from Mozilla's Remote
// Settings into this repo's "offline-translator" release, which the app downloads from
// (src/lib/offline-translate.ts). Mozilla's file server refuses browsers other than Firefox
// (406 for a Chrome user agent, checked 2026-12-03), so the app does not download from it: this
// script runs on GitHub's servers (.github/workflows/offline-translator.yml), once per new file.
// Usage: node --experimental-strip-types scripts/offline-translator-mirror.mjs <out dir> [names already in the release, one per line, file]
// Writes into <out dir>: the files the release lacks (named by Mozilla's attachment id) and index.json.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { pickEngine, pickModel } from '../src/lib/offline-plan.ts'

const RS = 'https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/'
const CDN = 'https://firefox-settings-attachments.cdn.mozilla.net/'
const UA = 'NovelReader-mirror (+https://github.com/madaratn/NovelReader-Windows)'
// The app translates into these (src/features/translate.tsx), and guesses these source
// languages (src/lib/offline-plan.ts guessLanguage): models into and from English.
const INTO = ['fr', 'es', 'de', 'it', 'pt', 'ar', 'ja', 'ko', 'zh-Hans', 'ru', 'tr']
const FROM = [...INTO, 'zh-Hant', 'uk', 'fa', 'th', 'el', 'he', 'hi', 'nl', 'id', 'vi', 'pl']

const [out = 'mirror', listFile] = process.argv.slice(2)
const have = new Set(listFile && fs.existsSync(listFile) ? fs.readFileSync(listFile, 'utf8').split('\n').map(s => s.trim()).filter(Boolean) : [])
fs.mkdirSync(out, { recursive: true })

const get = async u => { const r = await fetch(u, { headers: { 'User-Agent': UA } }); if (!r.ok) throw new Error(u + ' HTTP ' + r.status); return r }
const wasm = (await (await get(RS + 'translations-wasm-v2/records')).json()).data
const models = (await (await get(RS + 'translations-models-v2/records')).json()).data

const picked = new Map() // record id -> record
const take = r => { if (r) picked.set(r.id, r) }
for (const android of [false, true]) {
  take(pickEngine(wasm, android))
  for (const l of INTO) for (const r of Object.values(pickModel(models, 'en', l, android) || {})) take(r)
  for (const l of FROM) for (const r of Object.values(pickModel(models, l, 'en', android) || {})) take(r)
}
const asset = r => path.basename(r.attachment.location)
let bytes = 0, fetched = 0
for (const r of picked.values()) {
  const name = asset(r)
  bytes += r.attachment.size
  if (have.has(name)) continue
  const buf = Buffer.from(await (await get(CDN + r.attachment.location)).arrayBuffer())
  const hash = crypto.createHash('sha256').update(buf).digest('hex')
  if (hash !== r.attachment.hash) throw new Error(name + ': SHA-256 differs from Mozilla\'s record')
  fs.writeFileSync(path.join(out, name), buf)
  fetched++
}
// The records the app reads, pointing at the release's file names.
const keep = r => ({ ...r, attachment: { ...r.attachment, location: asset(r) } })
const index = {
  generated: new Date().toISOString(),
  source: 'Mozilla Remote Settings: translations-wasm-v2, translations-models-v2 (Firefox Translations)',
  license: 'MPL-2.0',
  sourceCode: 'https://github.com/mozilla/translations',
  wasm: [...picked.values()].filter(r => r.name === 'bergamot-translator').map(keep),
  models: [...picked.values()].filter(r => r.name !== 'bergamot-translator').map(keep),
}
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(index))
const missing = [...INTO.map(l => 'en>' + l), ...FROM.map(l => l + '>en')].filter(k => { const [a, b] = k.split('>'); return !index.models.some(r => r.sourceLanguage === a && r.targetLanguage === b) })
console.log(`${picked.size} files (${Math.round(bytes / 1e6)} MB), ${fetched} new; directions without a model: ${missing.join(' ') || 'none'}`)
