// Video source scan: runs against a live engine (http://127.0.0.1:4567), installs
// the extensions of the given repositories one by one and checks each source end
// to end: popular list -> episodes of a title -> video streams.
// Usage: node scripts/source-scan.mjs <repoUrl>... (env: LANGS=all,en,fr  ONLY=name1,name2)
import fs from 'node:fs'

const BASE = process.env.ENGINE || 'http://127.0.0.1:4567'
const LANGS = (process.env.LANGS || 'all,en,fr').split(',')
const ONLY = (process.env.ONLY || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
// QUERY=title: check that the sources find this title (search instead of the popular list).
const QUERY = (process.env.QUERY || '').trim()
const repos = process.argv.slice(2)
const BLOCKED_RE = /Cloudflare|HTTP error (403|429)\b|HTTP (403|429)\b|\btimeout\b|timed out/i
const ORDER = ['ok', 'partial', 'blocked', 'dead']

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
const list = (d, ...k) => Array.isArray(d) ? d : (k.map(x => d?.[x]).find(Array.isArray) || [])
// A link is not a video: the stream is asked through the engine as the player asks it (playlist for
// HLS, the first bytes of a file). Vostfree gave "https:MDCore.33=", which counted as a stream.
async function plays(sid, v) {
  const raw = String(v.videoUrl || v.url || '')
  if (/youtube\.com|youtu\.be/i.test(raw)) return { ok: true }
  // A torrent plays in the app on the PC (electron/torrent): not checked here, as before.
  if (/^magnet:\?/i.test(raw)) return { ok: true, note: 'torrent' }
  if (!/^https?:\/\/[^/\s]+\.[^/\s]+/i.test(raw)) return { ok: false, why: 'bad link ' + raw.slice(0, 60) }
  const hls = /\.m3u8|\/playlist/i.test(raw), dash = /\.mpd/i.test(raw)
  const qs = 'sourceId=' + sid + '&url=' + encodeURIComponent(raw) + '&headers=' + encodeURIComponent(Object.entries(v.headers || {}).map(([k, x]) => k + ': ' + x).join('\n'))
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 25000)
  try {
    const r = await fetch(BASE + '/api/v1/' + (hls ? 'hls' : 'proxy') + '?' + qs, { signal: ctl.signal, headers: hls || dash ? {} : { Range: 'bytes=0-65535' } })
    const body = Buffer.from(await r.arrayBuffer()), head = body.subarray(0, 4000).toString('utf8')
    // (A playlist whose address does not end in .m3u8 is still a playlist.)
    const ok = r.ok && (hls || /^\s*#EXTM3U/.test(head) ? head.includes('#EXT') : dash ? head.includes('<MPD') : body.length > 1000 && !/^\s*</.test(head))
    if (ok) return { ok }
    // A video server that turns the test servers away (forbidden, too many requests) may well
    // serve people at home: the link itself is right, so it counts, with a note.
    const said = head.replace(/\s+/g, ' ').slice(0, 120)
    if ([401, 403, 429, 451].includes(r.status) || /\b(403|429|451)\b|Forbidden|Too Many Requests/i.test(said)) return { ok: true, note: 'stream refused to the test servers' }
    return { ok, why: 'stream ' + r.status + (r.ok ? ' (not a video)' : ' ' + said) }
  } catch (e) { return e.name === 'AbortError' ? { ok: true, note: 'stream slow from the test servers' } : { ok: false, why: 'stream ' + String(e.message || e).slice(0, 100) } }
  finally { clearTimeout(tm) }
}
const clean = s => String(s || '').replace(/^Aniyomi:\s*/i, '')

async function checkSource(src) {
  const sid = encodeURIComponent(src.id), out = { list: false, episodes: false, streams: 0, error: '', sample: '' }
  let items
  if (QUERY) {
    try { items = list(await api(`/api/v1/anime/${sid}/search?q=${encodeURIComponent(QUERY)}&query=${encodeURIComponent(QUERY)}&page=1`, { timeout: 30000 }), 'animes', 'results', 'items', 'list') }
    catch (e) { out.error = 'search: ' + e.message; return out }
    if (!items.length) { out.error = 'not found: ' + QUERY; return out }
    out.list = true; out.found = items.slice(0, 3).map(a => clean(a.title || a.name)).join(' / ')
  } else
  try { items = list(await api(`/api/v1/anime/${sid}/popular?page=1`, { timeout: 25000 }), 'animes', 'results', 'items', 'list') }
  catch (e) {
    // Some sources have no popular list: try a search instead.
    try { items = list(await api(`/api/v1/anime/${sid}/search?q=${encodeURIComponent('the')}&page=1`, { timeout: 25000 }), 'animes', 'results', 'items', 'list') }
    catch { out.error = 'list: ' + e.message; return out }
  }
  if (!items.length) { out.error = 'list empty'; return out }
  out.list = true
  for (const a of items.slice(0, 3)) {
    try {
      // Like the app: the title goes with the address (some sources read it), and a source
      // that lists its seasons one by one is asked for them when the title has no episode.
      const at = x => `?url=${encodeURIComponent(x.url || x.path)}&title=${encodeURIComponent(clean(x.title || x.name))}`
      let eps = list(await api(`/api/v1/anime/${sid}/episodes${at(a)}`, { timeout: 40000 }), 'episodes', 'items')
      if (!eps.length) {
        const seasons = list(await api(`/api/v1/anime/${sid}/seasons${at(a)}`, { timeout: 30000 }).catch(() => []), 'seasons', 'items')
        if (seasons.length) eps = list(await api(`/api/v1/anime/${sid}/episodes${at(seasons[0])}`, { timeout: 40000 }), 'episodes', 'items')
      }
      if (!eps.length) { out.error = 'no episode'; continue }
      out.episodes = true
      const ep = eps[eps.length - 1]
      const vids = list(await api(`/api/v1/anime/${sid}/videos?url=${encodeURIComponent(ep.url || ep.path)}`, { timeout: 70000 }), 'videos', 'items', 'list')
      if (!vids.length) { out.error = 'no stream'; continue }
      // The first three servers, as the app falls back from one to the next.
      let why = ''
      for (const v of vids.slice(0, 3)) {
        const p = await plays(sid, v)
        if (p.ok) { out.streams = vids.length; out.sample = clean(a.title || a.name); out.note = p.note || ''; out.error = ''; return out }
        why = p.why
      }
      out.error = vids.length + ' links, none plays: ' + why
    } catch (e) { out.error = e.message.slice(0, 160) }
  }
  return out
}

// The engine's log (ENGINE_LOG): the lines written while one source was checked.
import { statSync, openSync, readSync, closeSync } from 'node:fs'
const ENGINE_LOG = process.env.ENGINE_LOG || ''
function logSize() { try { return ENGINE_LOG ? statSync(ENGINE_LOG).size : 0 } catch { return 0 } }
function engineLines(from) {
  if (!ENGINE_LOG) return []
  try {
    const end = logSize(), n = Math.min(end - from, 400000); if (n <= 0) return []
    const fd = openSync(ENGINE_LOG, 'r'), buf = Buffer.alloc(n); readSync(fd, buf, 0, n, from); closeSync(fd)
    const seen = new Set()
    // (A refusal of the permission box, in a study scan, is written "access: access denied (…)".)
    return buf.toString('utf8').split('\n').filter(l => /exception|error|caused by|hoster|video-probe|extractor|no video|failed|^access: access denied/i.test(l) && !/^\s+at /.test(l) && !/^java\.lang\.Exception: Stack trace$/.test(l))
      .map(l => /^access: access denied/.test(l) ? 'box refused' + l.slice(21) : l.replace(/^.*?(\[|[A-Za-z]+\.)/, '$1'))
      .map(l => l.replace(/https?:\/\/\S{60,}/g, m => m.slice(0, 60) + '…').slice(0, 220)).filter(l => !seen.has(l) && seen.add(l)).slice(0, 8)
  } catch { return [] }
}
const results = []
for (const repoUrl of repos) {
  let exts
  try { exts = list(await api('/api/v1/extensions/repo?url=' + encodeURIComponent(repoUrl), { timeout: 60000 }), 'extensions', 'items') }
  catch (e) { console.log('repo failed', repoUrl, e.message); continue }
  // Sources asked for by name are tested even when the repository marks them NSFW
  // (some film sites are flagged that way).
  const todo = exts.filter(x => (ONLY.length || !x.nsfw) && !x.torrent && LANGS.includes(String(x.lang)) && (!ONLY.length || ONLY.some(o => clean(x.name).toLowerCase().includes(o))))
  console.log(`\n### ${repoUrl}: ${todo.length} extensions to test`)
  for (const x of todo) {
    const name = clean(x.name), started = Date.now(), logFrom = logSize()
    const row = { repo: repoUrl, name, pkg: x.pkg, lang: x.lang, version: x.version, state: 'dead', detail: '', sources: [] }
    try {
      await api('/api/v1/extensions/install', { method: 'POST', body: { repoUrl, apk: x.apk }, timeout: 120000 })
      const srcs = list(await api('/api/v1/sources'), 'anime').filter(s => s.pkg === x.pkg)
      if (!srcs.length) throw new Error('installed but no source')
      // A multi-language extension: test the English / French / all source first.
      srcs.sort((a, b) => (['en', 'fr', 'all'].includes(b.lang) ? 1 : 0) - (['en', 'fr', 'all'].includes(a.lang) ? 1 : 0))
      for (const s of srcs.slice(0, 2)) {
        const r = await checkSource(s)
        row.sources.push({ id: s.id, name: s.name, lang: s.lang, ...r })
        if (r.streams) break
      }
      const best = row.sources.find(s => s.streams) || row.sources[0]
      row.state = best?.streams ? 'ok' : best?.list ? 'partial' : 'dead'
      // (The title stays last, in brackets: the phone sweep searches it - scripts/android-smoke.cjs.)
      row.detail = (best?.found ? '[' + best.found + '] ' : '') + (best?.note ? best.note + ' · ' : '') + (best?.streams ? `${best.streams} streams (${best.sample})` : best?.error || '')
    } catch (e) { row.detail = e.message.slice(0, 160) }
    // Refused to the test servers (a Cloudflare check, "forbidden", too many requests, no answer in
    // time): many sites turn data centres away and still answer people at home. "blocked", not
    // "dead": the app does not set such a source aside (src/lib/source-kinds.ts).
    if (row.state === 'dead' && BLOCKED_RE.test(row.detail)) row.state = 'blocked'
    try { await api('/api/v1/extensions/uninstall', { method: 'POST', body: { pkg: x.pkg }, timeout: 30000 }) } catch {}
    console.log(`${row.state.padEnd(7)} ${String(x.lang).padEnd(4)} ${name.padEnd(28)} ${((Date.now() - started) / 1000).toFixed(0)}s  ${row.detail}`)
    // What the engine said while this source was checked (why there was no stream).
    if (row.state !== 'ok') { row.engine = engineLines(logFrom); for (const l of row.engine) console.log('        ' + l) }
    results.push(row)
  }
}
fs.writeFileSync('source-scan.json', JSON.stringify({ at: new Date().toISOString(), results }, null, 1))
const md = ['| State | Lang | Source | Repo | Detail |', '|---|---|---|---|---|', ...results.sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state)).map(r => `| ${r.state === 'ok' ? '✅' : r.state === 'partial' ? '🟠' : r.state === 'blocked' ? '🚧' : '❌'} | ${r.lang} | ${r.name} | ${r.repo.split('/')[3]} | ${r.detail.replace(/\|/g, '/')} |`)].join('\n')
fs.writeFileSync('source-scan.md', md)
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '## Video source scan\n\n' + md + '\n')
console.log('\n' + ORDER.map(st => `${st} ${results.filter(r => r.state === st).length}`).join(' / '))
