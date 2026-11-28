// The "@libs/…" modules LNReader gives to its book sources, as the sources expect
// them (lnreader-plugins/src/libs). Shared by the PC runner (plugin-runner.cjs) and,
// as a copy in TypeScript, by the Android one (src/platform/plugin-libs.ts).

// Values of LNReader's FilterTypes: sources declare their filters with them when
// they are loaded, so without them they cannot even start.
const FilterTypes = { TextInput: 'Text', Picker: 'Picker', CheckboxGroup: 'Checkbox', Switch: 'Switch', ExcludableCheckboxGroup: 'XCheckbox' }
const NovelStatus = { Unknown: 'Unknown', Ongoing: 'Ongoing', Completed: 'Completed', Licensed: 'Licensed', PublishingFinished: 'Publishing Finished', Cancelled: 'Cancelled', OnHiatus: 'On Hiatus', Inactive: 'Inactive' }

// A source's own small store (logins, tokens, settings): kept per source while the
// app runs. get / set / delete as in LNReader; getItem / setItem kept for older sources.
function makeStorage() {
  const m = new Map()
  const live = k => { const x = m.get(k); if (!x) return undefined; if (x.expires && Date.now() > x.expires) { m.delete(k); return undefined } return x }
  const storage = {
    set: (key, value, expires) => { m.set(String(key), { value, expires: expires instanceof Date ? expires.getTime() : (typeof expires === 'number' ? expires : undefined) }) },
    get: (key, raw) => { const x = live(String(key)); return raw ? x : x && x.value },
    getAllKeys: () => Array.from(m.keys()).filter(k => live(k)),
    delete: key => { m.delete(String(key)) },
    clearAll: () => m.clear(),
    getItem: async key => { const x = live(String(key)); return x ? x.value : null },
    setItem: async (key, value) => { m.set(String(key), { value }) },
  }
  const web = { get: () => undefined, getItem: () => null, setItem: () => {} }
  return { storage, localStorage: web, sessionStorage: web }
}
// @libs/aes (LNReader re-exports gcm from @noble/ciphers) and @/types/constants.
let aes = {}
try { aes = { gcm: require('@noble/ciphers/aes').gcm } } catch {}
// @libs/pluginError (LNReader): errors a source throws with a code, and checks of an answer
// (NovelFire, Novel Phoenix… cannot even start without it). Same as src/platform/plugin-libs.ts.
const PluginError = { Captcha: 'Captcha error, please open in webview', Cloudflare: 'Cloudflare is blocking requests. Try again later.', RateLimited: 'Too many requests (429). Please try again later.', NotFound: 'Content not found (404), it may have been removed from this source.', NovelNotFound: 'Novel not found (404), it may have been removed from this source.', ChapterNotFound: 'Chapter not found (404), it may have been removed from this source.', AuthRequired: 'Authentication required. Please log in via WebView.', EmptyContent: 'No readable content was found.', InvalidResponse: 'Invalid response from source.', NetworkError: 'Could not reach site, please try to open in webview.' }
const ERROR_CODES = Object.values(PluginError), BY_STATUS = { 401: PluginError.AuthRequired, 403: PluginError.Cloudflare, 404: PluginError.NotFound, 429: PluginError.RateLimited, 503: PluginError.Cloudflare }
const CHALLENGE_TITLES = ['bot verification', 'you are being redirected...', 'un instant...', 'one moment...', 'just a moment...', 'redirecting...', 'attention required! | cloudflare']
const hostBase = u => { const m = String(u).match(/^https?:\/\/([^/?#]+)/i); const h = (m ? m[1] : '').toLowerCase().replace(/^www\./, ''); if (!h) return ''; const p = h.split('.'); if (p.length > 1) p.pop(); return p.join('.') }
function createPluginError(code, o = {}) { const e = new Error(o.message || code); e.name = 'PluginError'; e.code = code; if (o.status !== undefined) e.status = o.status; if (o.url) e.url = o.url; return e }
function httpError(status, message, url) { const code = BY_STATUS[status] ?? PluginError.NetworkError; return createPluginError(code, { status, message: message || (code === PluginError.NetworkError && status ? `Could not reach site (${status}), please try to open in webview.` : code), url }) }
function checkResponse(r, o = {}) { if (r.ok || (o.search && r.status === 404)) return r; if (r.status === 404 && o.notFoundCode) throw createPluginError(o.notFoundCode, { status: r.status, message: o.message, url: r.url || undefined }); throw httpError(r.status, o.message, r.url || undefined) }
function isChallengeHtml(html, req, res) { if (req && res) { const a = hostBase(req), b = hostBase(res); if (a && b && a !== b) return true } const m = String(html || '').match(/<title[^>]*>([^<]*)<\/title>/i); const t = m ? m[1].trim().toLowerCase() : ''; if (!t) return false; return CHALLENGE_TITLES.includes(t) || /\bcloudflare\b/i.test(t) }
function assertNoChallenge(html, req, res, message) { if (isChallengeHtml(html, req, res)) throw createPluginError(PluginError.Captcha, { status: 403, message, url: res || req }) }
const isPluginError = e => e instanceof Error && typeof e.code === 'string' && ERROR_CODES.includes(e.code)
const pluginError = { PluginError, createPluginError, httpError, checkResponse, isChallengeHtml, assertNoChallenge, isPluginError }
const constants = { NovelStatus: { ...NovelStatus, STUB: 'STUB' }, PluginError, defaultCover: '' }
module.exports = { FilterTypes, NovelStatus, makeStorage, aes, constants, pluginError, PluginError }

// Genre filter of an LNReader source, when it has one: a picker or a list of boxes
// whose name says genre / tag / category. -> {key, type, options:[{label,value}]}
function genreFilter(filters) {
  let best = null
  for (const [key, f] of Object.entries(filters || {})) {
    if (!f || typeof f !== 'object' || !Array.isArray(f.options) || f.options.length < 3) continue
    const name = (key + ' ' + (f.label || '')).toLowerCase()
    if (!/genre|tag|categor|género|catégorie|kategorie|жанр/.test(name)) continue
    if (!['Picker', 'Checkbox', 'XCheckbox'].includes(f.type)) continue
    const options = f.options.map(o => ({ label: String(o.label ?? o.name ?? o.value ?? ''), value: o.value ?? o.label })).filter(o => o.label && o.value !== '' && o.value != null && !/^(all|any|tous|todos|none|-)$/i.test(o.label))
    if (options.length < 3) continue
    const score = (/genre/.test(name) ? 2 : 0) + (f.type === 'Picker' ? 0 : 1)
    if (!best || score > best.score) best = { key, type: f.type, options, score }
  }
  return best && { key: best.key, type: best.type, options: best.options }
}
// The source's filters with one genre chosen.
function withGenre(filters, gf, value) {
  if (!gf || value == null || value === '') return filters
  const v = gf.type === 'Picker' ? value : gf.type === 'Checkbox' ? [value] : { include: [value], exclude: [] }
  return { ...filters, [gf.key]: { type: gf.type, value: v } }
}
module.exports.genreFilter = genreFilter
module.exports.withGenre = withGenre
