// The recommended manga sources for real (src/lib/manga-ext.ts: RECOMMENDED), read by the app's
// own code against a running engine, as Books › Manga & manhwa reads a site once added: the
// catalogue, the extension put in the engine, a list, a title, its chapters, a chapter, and a
// cover and a page through the engine. Run by the workflow "Manga source scan", the engine in the
// PC's permission box:
//   npx esbuild scripts/manga-ext-check.ts --bundle --platform=node --outfile=/tmp/manga-ext-check.cjs && node /tmp/manga-ext-check.cjs
// A site out of reach from where this runs (it blocks data centres, or it is down) is a warning;
// a source the app cannot read is a failure: it has no place in the recommended list.
import './manga-check-env'
import '../src/lib/manga'
import { RECOMMENDED } from '../src/lib/manga-ext'

const ENGINE = process.env.ENGINE || 'http://127.0.0.1:4567'
const g: any = globalThis
g.window.novelReader = {
  miwayomiFetch: async (path: string, method = 'GET', body?: any) => {
    const r = await fetch(ENGINE + path, { method, headers: { 'Content-Type': 'application/json' }, body: body == null ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(120000) })
    const text = await r.text()
    if (!r.ok) throw new Error('Miwayomi HTTP ' + r.status + (text ? ' — ' + text.slice(0, 2000) : ''))
    try { return JSON.parse(text) } catch { return text }
  },
}
// Their site, this network: not the app's doing.
const AWAY = /HTTP error (403|429|5\d\d)|HTTP (403|429|5\d\d)|Cloudflare|challenge|timed? ?out|timeout|Unable to resolve|UnknownHost|ConnectException|Failed to connect|Connection (reset|refused)|SSL|handshake|unexpected end of stream|stream was reset|aborted/i

;(async () => {
  const langs = (process.env.LANGS || 'en,fr,ar').split(',').map(x => x.trim()).filter(Boolean)
  const only = (process.env.ONLY || '').split(',').map(x => x.trim()).filter(Boolean)
  const bad: string[] = [], away: string[] = []
  let good = 0, all = 0
  for (const code of langs) for (const want of RECOMMENDED[code] || []) {
    if (only.length && !only.includes(want)) continue
    all++
    const r = await g.__nrMangaExtCheck(want, code)
    const why = r.error || (!r.popular ? 'empty list' : !r.chapters ? (r.titleError || 'no title with chapters among the first ' + (r.tried || 0)) : !r.pages ? 'no pictures' : !(r.page && r.page.ok) ? 'the page did not come as a picture: ' + JSON.stringify(r.page) : '')
    const cover = r.cover ? (r.cover.ok ? '' : ' (cover not shown: ' + JSON.stringify(r.cover) + ')') : ' (no cover)'
    const line = `${code} ${want} «${r.name || '?'}» rating ${r.rating ?? '?'} list ${r.popular ?? 0} · «${String(r.title || '').slice(0, 30)}» ${r.kind || ''} chapters ${r.chapters ?? 0} pictures ${r.pages ?? 0} · ${Math.round((r.ms || 0) / 1000)} s${cover}`
    if (!why) { good++; console.log('✓ ' + line) }
    else if (AWAY.test(why)) { away.push(want); console.log('⛔ ' + line + ' — ' + why) }
    else { bad.push(want); console.log('✗ ' + line + ' — ' + why) }
  }
  console.log(`\nrecommended sources read by the app: ${good} of ${all}; out of reach from here: ${away.length}; not read: ${bad.length}`)
  for (const w of away) console.log('::warning::' + w + ' could not be reached from here (its site, this network)')
  if (bad.length) { console.error('Not read by the app: ' + bad.join(', ')); process.exit(1) }
  if (!good && all) { console.error('No recommended source could be read'); process.exit(1) }
})().catch(e => { console.error(e); process.exit(1) })
