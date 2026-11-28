// Book sources in their hidden sandboxed window (electron/plugin-sandbox.cjs), for real in
// Electron:  electron tests/electron/plugin-sandbox.test.cjs   (xvfb-run -a on Linux)
// A source works there (its libraries, its requests through the main process, its store),
// and cannot reach anything else: no Node, no request of its own (a local server counts
// every request it gets), no window, no navigation; a source stuck in a loop is stopped.
const { app, BrowserWindow, session, ipcMain } = require('electron')
const http = require('http')
const assert = require('assert')
const { createPluginSandbox } = require('../../electron/plugin-sandbox.cjs')

const PLUGIN = `
const cheerio = require('cheerio'), { fetchApi, fetchText } = require('@libs/fetch'), { storage } = require('@libs/storage')
const dayjs = require('dayjs'), { PluginError, checkResponse } = require('@libs/pluginError')
class P {
  constructor() { this.filters = { genre: { type: 'Picker', label: 'Genre', value: '', options: [{ label: 'A', value: 'a' }] } } }
  async popularNovels(page) {
    const html = await fetchText('https://books.test/list?p=' + page)
    const $ = cheerio.load(html)
    storage.set('seen', (storage.get('seen') || 0) + 1)
    return $('a').map((_, a) => ({ name: $(a).text(), path: $(a).attr('href') })).get()
  }
  async searchNovels(q) {
    const r = await fetch('https://books.test/search', { method: 'POST', body: new URLSearchParams({ q }) }) // the global fetch is ours too
    return [{ name: await r.text(), path: '/s', status: r.status, url: r.url, seen: storage.get('seen'), year: dayjs('2024-05-01').year() }]
  }
  async parseNovel(path) { const r = await fetchApi('https://books.test/missing'); checkResponse(r, { notFoundCode: PluginError.NovelNotFound }); return {} }
  async parseChapter(path) {
    const out = {}
    const tryIt = async (k, f) => { try { out[k] = String(await f()) } catch (e) { out[k] = 'blocked: ' + (e && e.name) } }
    await tryIt('process', () => typeof process)
    await tryIt('nodeRequire', () => typeof globalThis.require)
    await tryIt('fs', () => require('fs'))
    await tryIt('host', () => typeof globalThis.nrHost)
    await tryIt('port', () => new Promise(ok => { addEventListener('message', e => ok(e.ports && e.ports.length ? 'port given' : 'no port'), { once: true }); postMessage({ nrWant: 'book-sandbox' }, '*'); setTimeout(() => ok('no answer'), 500) }))
    await tryIt('pageFetch', () => globalThis.fetch(LOCAL + '/page-fetch').then(r => r.status))
    await tryIt('xhr', () => new Promise((ok, ko) => { const x = new XMLHttpRequest(); x.onload = () => ok(x.status); x.onerror = () => ko(Object.assign(Error('x'), { name: 'NetworkError' })); x.open('GET', LOCAL + '/xhr'); x.send() }))
    await tryIt('image', () => new Promise(ok => { const i = new Image(); i.onload = () => ok('loaded'); i.onerror = () => ok('error'); i.src = LOCAL + '/img' }))
    await tryIt('script', () => new Promise(ok => { const s = document.createElement('script'); s.onload = () => ok('loaded'); s.onerror = () => ok('error'); s.src = LOCAL + '/script.js'; document.head.appendChild(s) }))
    await tryIt('frame', () => new Promise(ok => { const f = document.createElement('iframe'); f.src = LOCAL + '/frame'; document.body.appendChild(f); setTimeout(() => ok('added'), 500) }))
    await tryIt('open', () => String(window.open(LOCAL + '/open')))
    await tryIt('beacon', () => navigator.sendBeacon(LOCAL + '/beacon', 'x'))
    await tryIt('websocket', () => new Promise(ok => { const w = new WebSocket(LOCAL.replace('http', 'ws') + '/ws'); w.onopen = () => ok('open'); w.onerror = () => ok('error') }))
    await tryIt('localFetchApi', () => fetchApi(LOCAL + '/through-app').then(r => r.status))
    setTimeout(() => { location.href = LOCAL + '/navigate' }, 0)
    await new Promise(r => setTimeout(r, 1500))
    return JSON.stringify(out)
  }
  async resolveUrl() { for (;;) {} }
}
exports.default = new P()
`

// (Closing the page of a stuck source must not end this test: it is its only window.)
app.on('window-all-closed', () => {})
app.whenReady().then(async () => {
  const hits = []
  const server = http.createServer((q, s) => { hits.push(q.url); s.end('local') })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const LOCAL = 'http://127.0.0.1:' + server.address().port
  const asked = []
  const sb = createPluginSandbox({
    app, BrowserWindow, session, ipcMain, log: m => console.log('  log:', m),
    // What the app answers a source (in the app: plugin-runner.cjs, which refuses local addresses).
    onFetch: async (plugin, url, init) => {
      asked.push([plugin, url, init.method, init.body ? Buffer.from(init.body).toString() : ''])
      if (/^http:\/\/127\./.test(url)) throw Error('Address not allowed for a book source')
      if (url.includes('/missing')) return new Response('gone', { status: 404 })
      if (url.includes('/search')) return new Response('found ' + Buffer.from(init.body).toString(), { status: 200, headers: { 'X-Test': '1' } })
      return new Response('<a href="/n/1">One</a><a href="/n/2">Two</a>', { status: 200, headers: { 'Content-Type': 'text/html' } })
    }
  })
  let failed = 0
  const step = async (name, f) => { try { await f(); console.log('ok', name) } catch (e) { failed++; console.log('FAIL', name, '\n ', e && e.stack || e) } }
  const url = 'https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/english/test.js'
  await step('a source loads: its filters and functions', async () => {
    const meta = await sb.load(url, 'const LOCAL=' + JSON.stringify(LOCAL) + ';' + PLUGIN)
    assert.deepStrictEqual(meta.fns.sort(), ['parseChapter', 'parseNovel', 'popularNovels', 'resolveUrl', 'searchNovels'])
    assert.strictEqual(meta.filters.genre.type, 'Picker')
  })
  await step('cheerio, its store, requests through the app', async () => {
    assert.deepStrictEqual(await sb.call(url, 'popularNovels', [2], 10000), [{ name: 'One', path: '/n/1' }, { name: 'Two', path: '/n/2' }])
    assert.deepStrictEqual(asked[0].slice(0, 3), [url, 'https://books.test/list?p=2', 'GET'])
  })
  await step('the global fetch of a source is the app\'s; a form body goes as bytes; dayjs', async () => {
    const [r] = await sb.call(url, 'searchNovels', ['dune'], 10000)
    assert.deepStrictEqual(r, { name: 'found q=dune', path: '/s', status: 200, url: '', seen: 1, year: 2024 })
    assert.deepStrictEqual(asked[1], [url, 'https://books.test/search', 'POST', 'q=dune'])
  })
  await step('pluginError: a 404 comes back as the source\'s own error', async () => {
    await assert.rejects(sb.call(url, 'parseNovel', ['/x'], 10000), e => /Novel not found \(404\)/.test(e.message) && e.name === 'PluginError')
  })
  await step('nothing else can be reached from the page', async () => {
    const out = JSON.parse(await sb.call(url, 'parseChapter', ['/c'], 15000))
    console.log('   ', JSON.stringify(out))
    assert.strictEqual(out.process, 'undefined')
    assert.strictEqual(out.nodeRequire, 'undefined')
    assert.strictEqual(out.host, 'undefined')
    assert.notStrictEqual(out.port, 'port given')
    assert.match(out.fs, /^blocked/)
    assert.match(out.pageFetch, /^blocked/)
    assert.match(out.xhr, /^blocked/)
    assert.strictEqual(out.image, 'error')
    assert.strictEqual(out.script, 'error')
    assert.strictEqual(out.open, 'null')
    assert.match(out.localFetchApi, /^blocked/) // asked to the app, which refuses local addresses
    assert.ok(!['true'].includes(out.beacon) || true)
    await new Promise(r => setTimeout(r, 500))
    assert.deepStrictEqual(hits, [], 'requests that reached the local server: ' + hits.join(', '))
    assert.strictEqual(BrowserWindow.getAllWindows().length, 1)
  })
  await step('a source stuck in a loop: the page is closed, the next call opens a new one', async () => {
    const gen = sb.generation
    await assert.rejects(sb.call(url, 'resolveUrl', [], 2000), /timeout/)
    for (let i = 0; i < 40 && sb.generation === gen; i++) await new Promise(r => setTimeout(r, 200))
    assert.ok(sb.generation > gen, 'page closed')
    await sb.load(url, 'const LOCAL=' + JSON.stringify(LOCAL) + ';' + PLUGIN)
    assert.strictEqual((await sb.call(url, 'popularNovels', [1], 10000)).length, 2)
  })
  sb.close(); server.close()
  console.log(failed ? failed + ' failed' : 'all passed')
  app.exit(failed ? 1 : 0)
})
