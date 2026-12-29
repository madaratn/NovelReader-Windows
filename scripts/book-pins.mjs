// Checked code of the book sources (docs/PLUGIN-SECURITY.md, "Checked code").
// Every 6 hours (.github/workflows/book-pins.yml) the code of each LNReader book source is read
// from the LNReader repository and its SHA-256 computed:
//  - a version not seen before waits HOLD_HOURS (3 days) unchanged before it is approved, or
//    FLAGGED_HOURS (7 days) when it reaches an address or uses a browser feature that its
//    previous version did not (WebSocket, cookies, storage, eval…). The workflow's "approve"
//    field approves at once. A version that changes again starts waiting again;
//  - the approved versions (the last two of each source) are copied unchanged to
//    code/<sha256>.js and listed in pins.json, both published on the branch catalog/book-pins.
// The apps run a source's code only when its SHA-256 is listed there; otherwise they run the
// last approved version, kept on the device or taken from code/ (src/lib/book-pins.ts,
// electron/book-pins.cjs).
// Run: node scripts/book-pins.mjs <lnreader-plugins checkout (plugins/v3.0.0)> <catalog/book-pins checkout>
//      (APPROVE="id,id2" or "all": approve those waiting versions now)
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { fileURLToPath } from 'url'

export const PREFIX = 'https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/'
export const HOLD_HOURS = 72, FLAGGED_HOURS = 168, KEEP = 2
const HOUR = 3600e3
// Browser features a book source does not need (it is given its own fetch and storage): one that
// appears in a new version makes it wait longer.
export const RISKY = ['eval(', 'new Function', 'importScripts', 'WebSocket', 'sendBeacon', 'XMLHttpRequest', 'document.cookie', 'localStorage', 'sessionStorage', 'indexedDB', 'postMessage', 'serviceWorker']
// Second-level names under a country code (example.co.uk, example.com.br): the site is one level further.
const SLD = new Set(['co', 'com', 'net', 'org', 'gov', 'edu', 'ac', 'or', 'ne', 'go', 'gob', 'nic'])

// The text the apps run (UTF-8, a byte order mark dropped, as fetch's text() does) and its SHA-256.
export const codeText = bytes => new TextDecoder('utf-8').decode(bytes)
export const sha256 = text => crypto.createHash('sha256').update(text, 'utf8').digest('hex')

// The path of a source's code under PREFIX, with the apps' rules (src/lib/book-plugin-policy.ts); '' when refused.
// (The owner and repository may be written with capitals: same place on GitHub.)
export function pathOf(url) {
  if (typeof url === 'string' && url.startsWith('https://raw.githubusercontent.com/')) url = url.replace(/^https:\/\/raw\.githubusercontent\.com\/lnreader\/lnreader-plugins\//i, 'https://raw.githubusercontent.com/lnreader/lnreader-plugins/')
  if (typeof url !== 'string' || url.length > 2048 || !url.startsWith(PREFIX)) return ''
  const rel = url.slice(PREFIX.length)
  if (!rel.endsWith('.js') || rel.length < 4 || /[%?#\\]/.test(rel) || rel.split('/').some(p => !p || p === '.' || p === '..')) return ''
  try { if (new URL(url).href !== url) return '' } catch { return '' }
  return rel
}
export function siteOf(host) {
  const p = String(host || '').toLowerCase().replace(/\.$/, '').split('.')
  return p.length >= 3 && p.at(-1).length === 2 && SLD.has(p.at(-2)) ? p.slice(-3).join('.') : p.slice(-2).join('.')
}
export function hostsOf(code) {
  return new Set([...String(code || '').matchAll(/https?:\\?\/\\?\/([a-z0-9][a-z0-9.-]*\.[a-z]{2,})/gi)].map(m => m[1].toLowerCase()))
}
// What a new version does that its previous one did not: new sites reached, new browser features.
// (For a new source, "previous" is empty and its own site counts as known.)
export function flagsOf(before, code, site = '') {
  const known = new Set([...hostsOf(before)].map(siteOf))
  if (!before) try { known.add(siteOf(new URL(site).hostname)) } catch {}
  const flags = []
  for (const h of [...hostsOf(code)].sort()) if (!known.has(siteOf(h))) { known.add(siteOf(h)); flags.push('address ' + h) }
  for (const w of RISKY) if (code.includes(w) && !String(before || '').includes(w)) flags.push('uses ' + w.replace(/\($/, ''))
  return flags
}

const sorted = o => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// One check. prev: the published pins.json (null the first time: every current version is
// approved, as the apps ran them until now). current: [{id, path, h, code, site}].
// approve: Set of source ids or paths ('all': every waiting version). before(h): an approved
// version's code (for the flags).
export function update(prev, current, { now = Date.now(), approve = new Set(), before = () => '' } = {}) {
  const first = !prev
  const ok = JSON.parse(JSON.stringify(prev?.ok || {})), wait = {}
  const report = { first, approved: [], waiting: [] }
  for (const s of current) {
    const list = ok[s.path] || []
    if (list[0] === s.h) continue
    if (list.includes(s.h)) { // back to the other approved version
      ok[s.path] = [s.h, ...list.filter(h => h !== s.h)]
      report.approved.push({ ...s, why: ['earlier approved version'] })
      continue
    }
    if (first) { ok[s.path] = [s.h]; continue }
    const was = prev.wait?.[s.path]
    const seen = was && was.h === s.h && Number.isFinite(Date.parse(was.since))
    const since = seen ? Date.parse(was.since) : now
    const why = seen ? (Array.isArray(was.why) ? was.why : []) : flagsOf(list.length ? before(list[0]) : '', s.code, s.site)
    const until = since + (why.length ? FLAGGED_HOURS : HOLD_HOURS) * HOUR
    const byHand = approve.has('all') || approve.has(s.id) || approve.has(s.path)
    if (byHand || now >= until) {
      ok[s.path] = [s.h, ...list].slice(0, KEEP)
      report.approved.push({ ...s, why, byHand, new: !list.length })
    } else {
      wait[s.path] = { h: s.h, since: new Date(since).toISOString(), until: new Date(until).toISOString(), ...(why.length ? { why } : {}) }
      report.waiting.push({ ...s, ...wait[s.path], new: !list.length })
    }
  }
  const body = { ok: sorted(ok), wait: sorted(wait) }
  // "at" changes only with the list (the apps keep the newest list they have seen).
  const changed = !prev || !same(body, { ok: prev.ok, wait: prev.wait || {} })
  const pins = { v: 1, at: changed ? new Date(now).toISOString() : prev.at, hold: { normal: HOLD_HOURS, flagged: FLAGGED_HOURS }, ...body }
  return { pins, report, changed }
}

// The sources listed by LNReader, with their code as the apps would download it.
export function readUpstream(dir) {
  const index = JSON.parse(fs.readFileSync(path.join(dir, '.dist/plugins.min.json'), 'utf8'))
  const out = [], seen = new Set()
  for (const p of Array.isArray(index) ? index : []) {
    const rel = pathOf(p?.url)
    if (!rel || seen.has(rel)) continue
    const file = path.join(dir, '.js/src/plugins', ...rel.split('/'))
    if (!fs.existsSync(file)) { console.error('missing code: ' + rel); continue }
    const code = codeText(fs.readFileSync(file))
    seen.add(rel)
    out.push({ id: String(p.id || ''), name: String(p.name || p.id || rel), path: rel, site: String(p.site || ''), version: String(p.version || ''), code, h: sha256(code) })
  }
  return out
}

export function summary({ report, pins }, current, from = '') {
  const lines = ['## Book source check', '']
  if (from) lines.push(`LNReader sources: ${from}`, '')
  lines.push(`${current.length} sources · ${Object.keys(pins.ok).length} with an approved version · ${report.waiting.length} waiting${report.first ? ' · first check: every current version approved' : ''}`, '')
  if (report.approved.length) {
    lines.push('### Approved now', '')
    for (const s of report.approved) lines.push(`- ${s.name} (\`${s.path}\`)${s.new ? ' · new source' : ''}${s.byHand ? ' · by hand' : ''}${s.why?.length ? ' · ' + s.why.join(', ') : ''}`)
    lines.push('')
  }
  if (report.waiting.length) {
    lines.push('### Waiting', '')
    for (const s of report.waiting) lines.push(`- ${s.name} (\`${s.path}\`)${s.new ? ' · new source' : ''} · until ${s.until.slice(0, 16).replace('T', ' ')} UTC${s.why?.length ? ' · ' + s.why.join(', ') : ''}`)
    lines.push('', 'To approve one now: run this workflow with its id (or `all`) in "approve".', '')
  }
  return lines.join('\n')
}

const NOTICE = `# Checked code of the book sources

Written by the workflow "Book source check" (scripts/book-pins.mjs in the main branch); the
NovelReader apps read it. Do not edit by hand.

- \`pins.json\`: for each LNReader book source, the SHA-256 of its approved versions (newest
  first) and the versions waiting to be approved.
- \`code/<sha256>.js\`: those approved versions, copied unchanged from
  [lnreader/lnreader-plugins](https://github.com/lnreader/lnreader-plugins) (MIT License,
  Copyright (c) 2021 Rajarshee Chatterjee), for the apps to run while a newer version waits.
`

export function run(upstreamDir, stateDir, { now = Date.now(), approve = '', from = '' } = {}) {
  const current = readUpstream(upstreamDir)
  if (current.length < 50) throw Error(`only ${current.length} sources read: not publishing`)
  const file = path.join(stateDir, 'pins.json'), codeDir = path.join(stateDir, 'code')
  const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
  if (prev && (prev.v !== 1 || !prev.ok)) throw Error('pins.json: unknown format')
  const codeFile = h => path.join(codeDir, h + '.js')
  const before = h => { try { return fs.readFileSync(codeFile(h), 'utf8') } catch { return '' } }
  const wanted = new Set(String(approve || '').split(/[\s,]+/).map(x => x.trim()).filter(Boolean))
  const result = update(prev, current, { now, approve: wanted, before })
  // Copies of the approved versions; the others go.
  fs.mkdirSync(codeDir, { recursive: true })
  const byHash = new Map(current.map(s => [s.h, s.code])), keep = new Set()
  for (const [rel, list] of Object.entries(result.pins.ok)) for (const h of list) {
    keep.add(h)
    if (fs.existsSync(codeFile(h))) continue
    if (byHash.has(h)) fs.writeFileSync(codeFile(h), byHash.get(h))
    else console.error(`no copy of ${rel} ${h}`)
  }
  for (const f of fs.readdirSync(codeDir)) if (!keep.has(f.replace(/\.js$/, ''))) fs.rmSync(path.join(codeDir, f))
  if (result.changed) fs.writeFileSync(file, JSON.stringify(result.pins, null, 1) + '\n')
  fs.writeFileSync(path.join(stateDir, 'README.md'), NOTICE)
  return { ...result, current, text: summary(result, current, from) }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [upstream, state] = process.argv.slice(2)
  if (!upstream || !state) { console.error('usage: node scripts/book-pins.mjs <lnreader-plugins dir> <catalog/book-pins dir>'); process.exit(2) }
  const from = process.env.UPSTREAM_COMMIT ? 'plugins/v3.0.0 @ ' + process.env.UPSTREAM_COMMIT.slice(0, 12) : ''
  const r = run(upstream, state, { approve: process.env.APPROVE || '', from })
  console.log(r.text)
}
