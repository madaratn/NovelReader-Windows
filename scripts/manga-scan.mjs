// Manga and manhwa source scan: runs against a live engine (http://127.0.0.1:4567), installs
// the extensions of Keiyoushi's repository (Mihon/Tachiyomi format) one by one and checks each
// source end to end, as the app reads it: popular list -> title page -> chapters -> the pictures
// of a chapter -> one picture through the engine.
// Usage: node scripts/manga-scan.mjs [indexUrl] (env: LANGS=all,en,fr,ar  ONLY=name1,name2  LIMIT=n  SHARD=i/n)
// Extensions rated for adults (the index's content rating 3) are never installed.
import fs from 'node:fs'
import zlib from 'node:zlib'

const BASE = process.env.ENGINE || 'http://127.0.0.1:4567'
const INDEX = process.argv[2] || 'https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.pb'
const LANGS = (process.env.LANGS || 'all,en,fr,ar').split(',').map(s => s.trim()).filter(Boolean)
const ONLY = (process.env.ONLY || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
const LIMIT = Number(process.env.LIMIT) || 0
// One part of the work among several done at the same time (SHARD=2/6: the third of six).
const [SHARD_I, SHARD_N] = (process.env.SHARD || '0/1').split('/').map(Number)
const BLOCKED_RE = /Cloudflare|HTTP error (403|429|503)\b|HTTP (403|429|503)\b|\btimeout\b|timed out|Forbidden/i
const ORDER = ['ok', 'partial', 'blocked', 'dead']

// ---- Keiyoushi's index (protocol buffers; the same reading as src/lib/manga-index.ts) ----------
function fields(b) {
  const out = []; let i = 0
  const varint = () => { let r = 0n, s = 0n; for (;;) { const c = b[i++]; r |= BigInt(c & 0x7f) << s; s += 7n; if (c < 0x80) return r } }
  while (i < b.length) {
    const k = Number(varint()), f = k >> 3, wt = k & 7
    if (wt === 0) out.push([f, varint()])
    else if (wt === 2) { const l = Number(varint()); out.push([f, b.subarray(i, i + l)]); i += l }
    else if (wt === 1) { out.push([f, b.subarray(i, i + 8)]); i += 8 }
    else if (wt === 5) { out.push([f, b.subarray(i, i + 4)]); i += 4 }
    else throw new Error('bad index (wire type ' + wt + ')')
  }
  return out
}
const str = v => Buffer.from(v).toString('utf8')
export function readIndex(bytes) {
  const b = bytes[0] === 0x1f && bytes[1] === 0x8b ? zlib.gunzipSync(bytes) : bytes
  const list = fields(b).find(([f]) => f === 101)
  if (!list) throw new Error('not a Keiyoushi index')
  return fields(list[1]).filter(([f]) => f === 1).map(([, v]) => {
    const e = { name: '', pkg: '', apk: '', jar: '', icon: '', version: '', code: 0, rating: 0, sources: [] }
    for (const [f, x] of fields(v)) {
      if (f === 1) e.name = str(x)
      else if (f === 2) e.pkg = str(x)
      else if (f === 3) for (const [g, y] of fields(x)) { if (g === 1) e.apk = str(y); else if (g === 2) e.icon = str(y); else if (g === 501) e.jar = str(y) }
      else if (f === 5) e.code = Number(x)
      else if (f === 6) e.version = str(x)
      else if (f === 7) e.rating = Number(x)
      else if (f === 8) { const s = { id: '', name: '', lang: '', baseUrl: '' }; for (const [g, y] of fields(x)) { if (g === 1) s.id = String(y); else if (g === 2) s.name = str(y); else if (g === 3) s.lang = str(y); else if (g === 4) s.baseUrl = str(y) } e.sources.push(s) }
    }
    return e
  })
}

async function api(path, { method = 'GET', body, timeout = 30000 } = {}) {
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), timeout)
  try {
    const r = await fetch(BASE + path, { method, signal: ctl.signal, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
    const text = await r.text()
    let data; try { data = JSON.parse(text) } catch { data = text }
    if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + String(data?.error || text).slice(0, 200))
    return data
  } catch (e) { throw new Error(e.name === 'AbortError' ? 'timeout ' + timeout / 1000 + 's' : String(e.message || e)) }
  finally { clearTimeout(tm) }
}

// One picture as the reader asks it: through the source's own request (the engine's picture
// route), else through the engine's general relay with the source's usual headers.
async function picture(sid, page, index) {
  const url = page.imageUrl || page.url
  const own = await pictureFrom(BASE + '/api/v1/manga/' + sid + '/image?url=' + encodeURIComponent(url) + '&page=' + encodeURIComponent(page.imageUrl ? page.url || '' : '') + '&index=' + index)
  if (own.ok) return { ...own, via: 'image' }
  const relay = await pictureFrom(BASE + '/api/v1/proxy?sourceId=' + sid + '&url=' + encodeURIComponent(url))
  return relay.ok ? { ...relay, via: 'proxy' } : own
}
async function pictureFrom(address) {
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 45000)
  try {
    const r = await fetch(address, { signal: ctl.signal })
    const body = Buffer.from(await r.arrayBuffer()), type = r.headers.get('content-type') || ''
    if (r.ok && body.length > 1500 && (/^image\//.test(type) || /^(\xff\xd8|\x89PNG|GIF8|RIFF)/.test(body.subarray(0, 4).toString('latin1')))) return { ok: true, bytes: body.length }
    return { ok: false, why: 'picture ' + r.status + ' ' + type + ' ' + body.length + ' B' + (/json|text/.test(type) ? ' ' + body.toString('utf8').replace(/\s+/g, ' ').slice(0, 120) : '') }
  } catch (e) { return { ok: false, why: 'picture ' + (e.name === 'AbortError' ? 'timeout' : String(e.message || e)).slice(0, 100) } }
  finally { clearTimeout(tm) }
}

async function checkSource(src) {
  const sid = encodeURIComponent(src.id), out = { list: 0, chapters: 0, pages: 0, picture: false, via: '', error: '', sample: '', ms: 0 }
  const t0 = Date.now()
  try {
    let items = []
    try { items = (await api(`/api/v1/manga/${sid}/popular?page=1`, { timeout: 40000 })).mangas || [] }
    catch (e) { out.error = 'popular: ' + e.message }
    if (!items.length) {
      // (Some sources have no popular list worth the name: their latest updates then.)
      try { items = (await api(`/api/v1/manga/${sid}/latest?page=1`, { timeout: 40000 })).mangas || []; if (items.length) out.error = '' }
      catch (e) { out.error = out.error || 'latest: ' + e.message }
    }
    out.list = items.length
    if (!items.length) { out.error = out.error || 'empty list'; return out }
    for (const m of items.slice(0, 3)) {
      out.sample = m.title
      let chapters = [], title = ''
      try {
        title = '&title=' + encodeURIComponent(m.title || '')
        await api(`/api/v1/manga/${sid}/details?url=${encodeURIComponent(m.url)}${title}`, { timeout: 40000 })
        chapters = (await api(`/api/v1/manga/${sid}/chapters?url=${encodeURIComponent(m.url)}${title}`, { timeout: 60000 })).chapters || []
      } catch (e) { out.error = 'title: ' + e.message; continue }
      out.chapters = chapters.length
      if (!chapters.length) { out.error = 'no chapters'; continue }
      // The first chapter (the oldest) that is free to read: the one a reader starts with.
      const open = chapters.filter(c => !c.locked)
      out.locked = chapters.length - open.length
      if (!open.length) { out.error = 'every chapter is locked'; continue }
      const c = open[open.length - 1]
      let pages = []
      try { pages = (await api(`/api/v1/manga/${sid}/pages?url=${encodeURIComponent(c.url)}&name=${encodeURIComponent(c.name || '')}&manga=${encodeURIComponent(m.url)}${title}`, { timeout: 60000 })).pages || [] }
      catch (e) { out.error = 'pages: ' + e.message; continue }
      out.pages = pages.length
      if (!pages.length) { out.error = 'no pictures'; continue }
      const p = await picture(sid, pages[0], 0)
      out.picture = p.ok; out.via = p.via || ''; out.error = p.ok ? '' : p.why
      if (p.ok) break
    }
    return out
  } finally { out.ms = Date.now() - t0 }
}
const stateOf = r => r.picture ? 'ok' : r.list ? (BLOCKED_RE.test(r.error) ? 'blocked' : 'partial') : (BLOCKED_RE.test(r.error) ? 'blocked' : 'dead')

async function main() {
  const res = await fetch(INDEX)
  if (!res.ok) throw new Error('index HTTP ' + res.status)
  const all = readIndex(Buffer.from(await res.arrayBuffer()))
  let pick = all.filter(e => e.rating !== 3 && e.sources.some(s => LANGS.includes(s.lang)))
  if (ONLY.length) pick = pick.filter(e => ONLY.some(o => e.name.toLowerCase() === o || e.pkg.toLowerCase().endsWith('.' + o)))
  if (SHARD_N > 1) pick = pick.filter((_, k) => k % SHARD_N === SHARD_I)
  if (LIMIT) pick = pick.slice(0, LIMIT)
  console.log(`index: ${all.length} extensions, ${all.filter(e => e.rating === 3).length} for adults (left out); checking ${pick.length}`)
  const results = []
  for (const e of pick) {
    let installed
    try { installed = await api('/api/v1/extensions/install', { method: 'POST', body: { repoUrl: INDEX, apk: e.apk, ...(e.jar ? { jar: e.jar } : {}) }, timeout: 180000 }) }
    catch (err) { installed = { ok: false, error: err.message } }
    const sources = ((await api('/api/v1/sources').catch(() => ({}))).manga || []).filter(s => s.pkg === e.pkg && LANGS.includes(s.lang))
    if (!installed?.ok || !sources.length) {
      const row = { name: e.name, pkg: e.pkg, lang: e.sources.map(s => s.lang).filter(l => LANGS.includes(l)).join(','), version: e.version, rating: e.rating, state: 'dead', detail: 'install: ' + String(installed?.error || (installed?.ok ? 'no source in these languages' : 'failed')).slice(0, 200) }
      results.push(row); console.log(`✗ ${row.name} [${row.lang}] ${row.detail}`); continue
    }
    for (const s of sources) {
      const r = await checkSource(s), state = stateOf(r)
      const row = { name: s.name, pkg: e.pkg, id: String(s.id), lang: s.lang, version: e.version, rating: e.rating, state, list: r.list, chapters: r.chapters, pages: r.pages, via: r.via, locked: r.locked || 0, ms: r.ms, sample: r.sample, detail: r.error }
      results.push(row)
      console.log(`${state === 'ok' ? '✓' : state === 'blocked' ? '⛔' : state === 'partial' ? '~' : '✗'} ${s.name} [${s.lang}] list ${r.list} chapters ${r.chapters} pictures ${r.pages} ${Math.round(r.ms / 1000)} s ${r.via ? 'via ' + r.via + ' ' : ''}${r.sample ? '«' + r.sample.slice(0, 40) + '»' : ''} ${r.error}`)
    }
    // (Hundreds of extensions in one engine: each leaves when it has been checked.)
    await api('/api/v1/extensions/uninstall', { method: 'POST', body: { pkg: e.pkg }, timeout: 30000 }).catch(() => {})
  }
  results.sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name))
  const at = new Date().toISOString()
  fs.writeFileSync('manga-scan.json', JSON.stringify({ at, index: INDEX, results }, null, 1))
  const count = s => results.filter(r => r.state === s).length
  const md = [`# Manga source scan (${at})`, '', `ok ${count('ok')} · partial ${count('partial')} · blocked ${count('blocked')} · dead ${count('dead')}`, '',
    '| state | source | lang | list | chapters | pictures | s | sample / detail |', '|---|---|---|---|---|---|---|---|',
    ...results.map(r => `| ${r.state} | ${r.name} | ${r.lang} | ${r.list ?? ''} | ${r.chapters ?? ''} | ${r.pages ?? ''} | ${r.ms ? Math.round(r.ms / 1000) : ''} | ${String(r.sample || '').slice(0, 30).replace(/\|/g, '/')} ${String(r.detail || '').slice(0, 90).replace(/\|/g, '/')} |`)].join('\n')
  fs.writeFileSync('manga-scan.md', md)
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n')
  console.log(`\nok ${count('ok')} · partial ${count('partial')} · blocked ${count('blocked')} · dead ${count('dead')}`)
}
if (import.meta.url === 'file://' + process.argv[1]) main().catch(e => { console.error(e); process.exit(1) })
