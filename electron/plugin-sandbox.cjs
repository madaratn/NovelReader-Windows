// Book sources (LNReader plugins) run in a hidden window of their own on the PC, not in
// this process: a sandboxed renderer with no Node, no access to the app, and no network
// (its session refuses every request; its page forbids connections). Their requests come
// back here (onFetch, plugin-runner.cjs), where the usual rules apply. A source that hangs
// the page is stopped by closing it; the next call opens a new one.
// The page's script is the same as on the phone: src/sandbox/plugin-sandbox.ts, built as
// dist/plugin-sandbox.js (made on the spot from the sources when there is no build, for checks).
const path = require('path')
const fs = require('fs')

const PARTITION = 'nr-book-sandbox' // in memory: nothing kept on disk
const CHANNEL = 'nr-book-sandbox'
// Nothing but the script that is given to it; eval for the sources themselves.
const PAGE = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-eval\'; base-uri \'none\'; form-action \'none\'"><title>Book sources</title>'

function bundleCode() {
  const built = path.join(__dirname, '..', 'dist', 'plugin-sandbox.js')
  if (fs.existsSync(built)) return fs.readFileSync(built, 'utf8')
  const { buildSync } = require('esbuild')
  return buildSync({ entryPoints: [path.join(__dirname, '..', 'src', 'sandbox', 'plugin-sandbox.ts')], bundle: true, format: 'iife', minify: true, write: false, platform: 'browser', target: ['es2020'], legalComments: 'none', logLevel: 'silent' }).outputFiles[0].text
}

function createPluginSandbox({ app, BrowserWindow, session, ipcMain, onFetch, log = () => {}, code = bundleCode }) {
  let win = null, opening = null, seq = 0, generation = 0, gone = Promise.resolve()
  const calls = new Map()   // id -> {ok, ko}
  const fetches = new Map() // fid -> AbortController
  const loaded = new Set()  // sources loaded in the current page

  function closeAll(why) {
    generation++
    const w = win; win = null; opening = null; loaded.clear()
    for (const [, c] of calls) c.ko(Error(why))
    calls.clear()
    for (const [, a] of fetches) { try { a.abort() } catch {} }
    fetches.clear()
    // (A page stuck in a loop does not stop by itself: its process is ended first, and the
    // next page waits until it is really gone, or it could be given the same process.)
    if (w && !w.isDestroyed()) {
      let pid = 0; try { pid = w.webContents.getOSProcessId() } catch {}
      gone = new Promise(ok => { const t = setTimeout(ok, 3000); try { w.webContents.once('destroyed', () => { clearTimeout(t); setTimeout(ok, 200) }) } catch { ok() } })
      try { if (pid) process.kill(pid, 'SIGKILL') } catch {}
      setImmediate(() => { try { if (!w.isDestroyed()) w.destroy() } catch {} })
    }
  }

  ipcMain.on(CHANNEL, (e, m) => {
    if (!win || win.isDestroyed() || e.sender !== win.webContents || !m || typeof m !== 'object') return
    if (m.op === 'ready') { const c = calls.get(0); if (c) { calls.delete(0); if (m.bridge) c.ko(Error('The book source page is not isolated')); else c.ok(true) } return }
    if (m.op === 'done' || m.op === 'fail') {
      const c = calls.get(m.id); if (!c) return
      calls.delete(m.id)
      if (m.op === 'done') c.ok(m.value)
      else { const er = m.error || {}; const err = Error(String(er.message || 'Book source error')); err.name = String(er.name || 'Error'); if (er.stack) err.stack = String(er.stack); if (er.code) err.code = er.code; if (er.status) err.status = er.status; c.ko(err) }
      return
    }
    if (m.op === 'abort') { const a = fetches.get(m.fid); if (a) { fetches.delete(m.fid); try { a.abort() } catch {} } return }
    if (m.op === 'fetch') {
      const gen = generation, a = new AbortController(); fetches.set(m.fid, a)
      const reply = msg => { fetches.delete(m.fid); if (gen === generation && win && !win.isDestroyed()) win.webContents.send(CHANNEL, { op: 'fetched', fid: m.fid, ...msg }) }
      ;(async () => {
        const init = m.init && typeof m.init === 'object' ? m.init : {}
        const r = await onFetch(String(m.plugin || ''), String(m.url || ''), { ...init, signal: a.signal })
        const body = Buffer.from(await r.arrayBuffer())
        const headers = []; try { r.headers.forEach((v, k) => headers.push([k, v])) } catch {}
        reply({ status: r.status, statusText: r.statusText || '', headers, url: r.url || '', redirected: !!r.redirected, body: body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) })
      })().catch(err => reply({ error: String(err && (err.cause && (err.cause.code || err.cause.message) || err.message) || err).slice(0, 300) }))
    }
  })

  function open() {
    if (opening) return opening
    const gen = generation
    opening = (async () => {
      await app.whenReady()
      await gone
      const ses = session.fromPartition(PARTITION)
      // The page may load nothing at all: every request of this session is refused.
      ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(data|devtools):/i.test(d.url) }))
      ses.setPermissionRequestHandler((_wc, _p, cb) => cb(false))
      ses.setPermissionCheckHandler(() => false)
      const w = new BrowserWindow({
        show: false, width: 320, height: 240, skipTaskbar: true, focusable: false,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: false, webviewTag: false, partition: PARTITION, preload: path.join(__dirname, 'plugin-sandbox-preload.cjs'), backgroundThrottling: false, spellcheck: false, images: false, webgl: false, devTools: !app.isPackaged, autoplayPolicy: 'user-gesture-required' }
      })
      w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      w.webContents.on('will-navigate', e => e.preventDefault())
      w.webContents.on('will-attach-webview', e => e.preventDefault())
      w.webContents.on('render-process-gone', (_e, d) => { log('book sources page gone: ' + (d && d.reason)); if (win === w) closeAll('The book source page stopped') })
      w.on('closed', () => { if (win === w) closeAll('The book source page closed') })
      const ready = new Promise((ok, ko) => { const t = setTimeout(() => ko(Error('The book source page did not start')), 20000); calls.set(0, { ok: v => { clearTimeout(t); ok(v) }, ko: e => { clearTimeout(t); ko(e) } }) })
      ready.catch(() => {})
      win = w
      await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(PAGE))
      if (gen !== generation) throw Error('The book source page closed')
      await w.webContents.executeJavaScript(code() + '\n;0')
      await ready
      return w
    })()
    opening.catch(() => { if (gen === generation) closeAll('The book source page did not start') })
    return opening
  }

  async function ask(msg, ms) {
    await open()
    const id = ++seq, gen = generation
    return new Promise((ok, ko) => {
      if (!win || win.isDestroyed() || gen !== generation) { ko(Error('The book source page closed')); return }
      const t = ms ? setTimeout(() => { if (calls.delete(id)) { ko(Error('Book source timeout')); check(gen) } }, ms) : null
      calls.set(id, { ok: v => { if (t) clearTimeout(t); ok(v) }, ko: e => { if (t) clearTimeout(t); ko(e) } })
      win.webContents.send(CHANNEL, { ...msg, id })
    })
  }
  // A call that ran out of time: if the page itself no longer answers (a source stuck in a
  // loop), it is closed and the next call opens a new one.
  async function check(gen) {
    if (gen !== generation || !win) return
    const id = ++seq
    const alive = await new Promise(ok => { const t = setTimeout(() => { calls.delete(id); ok(false) }, 3000); calls.set(id, { ok: () => { clearTimeout(t); ok(true) }, ko: () => { clearTimeout(t); ok(false) } }); try { win.webContents.send(CHANNEL, { op: 'ping', id }) } catch { ok(false) } })
    if (!alive && gen === generation) { log('book sources page stuck: closed'); closeAll('A book source stopped answering') }
  }

  return {
    // A source loaded in the page: what it offers (its filters, its functions).
    async load(url, source) {
      const meta = await ask({ op: 'load', url, code: source }, 10000)
      loaded.add(url)
      return meta
    },
    isLoaded: url => !!win && loaded.has(url),
    call: (url, fn, args, ms) => ask({ op: 'call', url, fn, args }, ms),
    // A call ran out of time where it was asked: is the page still answering?
    poke: () => { check(generation) },
    close: () => closeAll('Closed'),
    get generation() { return generation }
  }
}

module.exports = { createPluginSandbox, bundleCode, PAGE }
