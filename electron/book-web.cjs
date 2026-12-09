// Book sources on the PC go through Chromium's network stack (session.fetch), the
// way the LNReader app goes through Android's WebView:
//  - certificates are checked like a browser does (many sites send an incomplete
//    chain that Node refuses: "unable to get issuer certificate"),
//  - cookies are kept in a session of their own ("persist:books"),
//  - when a site answers with a Cloudflare / DDoS-Guard check page, the page is
//    opened in a hidden window until the check passes; the clearance cookie then
//    serves every later request. If the check wants a click, the window is shown
//    (only when allowed: never during the automatic source check).
const PARTITION = 'persist:books'
const CHALLENGE_TITLE = /just a moment|attention required|un instant|un momento|einen moment|ddos-guard|security check|checking your browser|проверка безопасности|please wait|^\s*bot verification\s*$/i

// 'strict': a real anti-bot check (Cloudflare, DDoS-Guard, Anubis…) that may want a
// click, so its window can be shown. 'script': a small page that only runs a script
// to set a cookie and reload ("Loading…", "Redirecting…", empty 403); a hidden
// window is enough.
const SCRIPT_TITLE = /^\s*(loading|redirecting|one moment|making sure you(&#39;|')re not a bot)/i
function challengeKind(status, headers, text) {
  if (headers && headers.get && headers.get('cf-mitigated') === 'challenge') return 'strict'
  const body = String(text || '')
  const title = (body.match(/<title[^>]*>([^<]{0,120})/i) || [])[1] || ''
  if ([403, 429, 503].includes(status) && (CHALLENGE_TITLE.test(title) || /challenge-platform|cf_chl_|ddos-guard/i.test(body.slice(0, 20000)))) return 'strict'
  if (/making sure you(&#39;|')re not a bot|^\s*bot verification\s*$/i.test(title)) return 'strict'
  if (body.length < 12000 && (SCRIPT_TITLE.test(title) || /document\.cookie\s*=/.test(body) && /location\.(href|reload|replace)/.test(body))) return 'script'
  if (status === 403 && body.length < 200) return 'script'
  return ''
}
const isChallenge = (status, headers, text) => !!challengeKind(status, headers, text)
// A small check page that only sets a fixed cookie and reloads (document.cookie = "name=value";
// ReadFrom…): the cookie is set directly, no window needed. Computed values are left alone.
// Same as src/lib/site-check.ts.
function staticCookies(text) {
  const out = [], re = /document\.cookie\s*=\s*(["'`])([^"'`\n]+)\1\s*(?=[;,)}\n<]|$)/g
  let m
  while ((m = re.exec(String(text || '')))) { const first = m[2].split(';')[0], i = first.indexOf('='); if (i > 0 && i < first.length - 1 && !/[${}+]/.test(first)) out.push({ name: first.slice(0, i).trim(), value: first.slice(i + 1).trim() }) }
  return out.slice(0, 5)
}

// A source may only reach web sites: no file:, no other scheme, and not this PC or
// the home network (the video engine, the phone link and the router live there).
function allowedBookUrl(url) {
  let u; try { u = new URL(String(url)) } catch { return false }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false
  const h = u.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return false
  if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return false
  if (h === '::1' || h === '::' || /^f[cd][0-9a-f]{2}:/.test(h) || /^fe80:/.test(h) || /^::ffff:/.test(h)) return false
  return true
}

function createBookWeb({ session, BrowserWindow, showWhenStuck = true, allowLocal = false, log = () => {} }) {
  const allowed = u => allowLocal ? /^https?:/i.test(String(u)) : allowedBookUrl(u)
  const ses = session.fromPartition(PARTITION)
  // A plain Chrome user agent (no "Electron/…"): the clearance cookie is tied to it.
  const ua = ses.getUserAgent().replace(/\s*Electron\/\S+/, '').replace(/\s*NovelReader\/\S+/i, '')
  ses.setUserAgent(ua)
  // Chromium refuses some headers from fetch (Origin, Sec-…, Host) that the sources
  // send like the LNReader app does: they travel under another name and are put
  // back just before the request leaves.
  const HIDDEN = 'x-nr-h-'
  ses.webRequest.onBeforeSendHeaders((details, cb) => {
    const h = details.requestHeaders || {}
    for (const k of Object.keys(h)) if (k.toLowerCase().startsWith(HIDDEN)) { const name = k.slice(HIDDEN.length); if (name.toLowerCase() !== 'host') h[name] = h[k]; delete h[k] }
    cb({ requestHeaders: h })
  })
  // session.fetch gives no final address (response.url is empty), and many sources
  // read it (Madara sites check which domain they ended on): redirects are noted here.
  const redirects = new Map()
  ses.webRequest.onBeforeRedirect(d => { redirects.set(d.url, d.redirectURL); setTimeout(() => redirects.delete(d.url), 60000) })
  const finalUrl = u => { let x = u; for (let i = 0; i < 10 && redirects.has(x); i++) x = redirects.get(x); return x }
  // The answer is read once and kept as plain data; the source gets a new, unread Response
  // made from it at the end. (Handing over a Response that had been cloned and read while a
  // site check window was open came back "already read" for every source behind a check.)
  const settle = async (r, url) => {
    const nobody = [101, 204, 205, 304].includes(r.status)
    const body = nobody ? null : Buffer.from(await r.arrayBuffer())
    return { status: r.status, statusText: r.statusText, headers: r.headers, body, url: finalUrl(url), redirected: finalUrl(url) !== url, text: () => body ? body.toString('utf8') : '' }
  }
  const toResponse = a => {
    const out = new Response(a.body, { status: a.status, statusText: a.statusText, headers: a.headers })
    Object.defineProperty(out, 'url', { value: a.url })
    Object.defineProperty(out, 'redirected', { value: a.redirected })
    return out
  }
  const prepare = headers => {
    const out = new Headers()
    new Headers(headers || {}).forEach((v, k) => { if (/^(origin|host|sec-|connection$|content-length$)/i.test(k)) { if (!/^(host|connection|content-length)$/i.test(k)) out.set(HIDDEN + k, v) } else out.set(k, v) })
    return out
  }
  // The check windows show a foreign site: nothing is granted to it (no permission,
  // no download, no new window), and it only gets http(s) pages.
  ses.setPermissionRequestHandler((_wc, _permission, cb) => cb(false))
  ses.setPermissionCheckHandler(() => false)
  ses.on('will-download', e => e.preventDefault())
  const windows = new WeakSet()
  const isCheckWindow = contents => windows.has(contents)
  const solving = new Map()
  const busyShow = new Map() // origin -> shows the check window that is already open (asked by hand)

  const useless = new Map() // origin -> until when a check is not tried again (it did not help)
  // byHand: the person asked for it ("Pass the site check"): the window is shown at once and
  // waits three minutes, even after a check that did not help.
  function solve(url, strict = true, { byHand = false } = {}) {
    let origin = ''
    try { origin = new URL(url).origin } catch { return Promise.resolve(false) }
    // (By hand while a check of this site runs unseen: that window is shown. One that ended a
    // moment ago is not reused: a new one opens.)
    if (byHand) { useless.delete(origin); const show = busyShow.get(origin); if (show && solving.has(origin)) { show(); return solving.get(origin) } solving.delete(origin) }
    if (solving.has(origin)) return solving.get(origin)
    if (!byHand && Date.now() < (useless.get(origin) || 0)) return Promise.resolve(false)
    const job = new Promise(resolve => {
      const win = new BrowserWindow({ show: false, width: 520, height: 640, title: 'NovelReader – ' + new URL(url).host, autoHideMenuBar: true, webPreferences: { partition: PARTITION, backgroundThrottling: false, sandbox: true, contextIsolation: true } })
      windows.add(win.webContents)
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      const webOnly = (e, u) => { try { if (!/^https?:$/.test(new URL(u).protocol)) e.preventDefault() } catch { e.preventDefault() } }
      win.webContents.on('will-navigate', webOnly)
      win.webContents.on('will-redirect', webOnly)
      win.webContents.on('will-attach-webview', e => e.preventDefault())
      let done = false, shown = false
      const finish = ok => { if (done) return; done = true; clearInterval(timer); clearTimeout(showTimer); clearTimeout(giveUp); try { win.destroy() } catch {} ; log('[books] check ' + (ok ? 'passed' : 'not passed') + ' ' + origin); resolve(ok) }
      const check = async () => {
        if (done || win.isDestroyed()) return
        try {
          const title = win.webContents.getTitle()
          if (win.webContents.isLoading() || !title) return
          if (!CHALLENGE_TITLE.test(title) && !SCRIPT_TITLE.test(title)) finish(true)
        } catch {}
      }
      const timer = setInterval(check, 700)
      const showNow = () => { if (!done && !shown) { shown = true; try { win.show(); win.focus() } catch {} } }
      busyShow.set(origin, showNow)
      // Still on the check page after 12 s: it probably wants a click.
      const showTimer = setTimeout(() => { if (byHand || showWhenStuck && strict) showNow() }, byHand ? 0 : 12000)
      const giveUp = setTimeout(() => finish(false), byHand ? 180000 : showWhenStuck && strict ? 120000 : strict ? 25000 : 12000)
      win.on('closed', () => finish(false))
      win.loadURL(url, { userAgent: ua }).catch(() => {})
    }).finally(() => { busyShow.delete(origin); setTimeout(() => solving.delete(origin), 2000) })
    solving.set(origin, job)
    return job
  }

  async function fetchBook(url, init = {}) {
    if (!allowed(url)) throw new Error('Address not allowed for a book source: ' + String(url).slice(0, 80))
    const headers = prepare(init.headers)
    const go = async () => settle(await ses.fetch(url, { ...init, headers, credentials: 'include' }), String(url))
    let a = await go()
    if (a.status !== 200 || Number(a.headers.get('content-length') || 0) < 12000) {
      const kind = challengeKind(a.status, a.headers, a.text())
      const fixed = kind === 'script' ? staticCookies(a.text()) : []
      if (fixed.length) {
        const origin = new URL(String(url)).origin
        for (const c of fixed) { try { await ses.cookies.set({ url: origin + '/', name: c.name, value: c.value, path: '/' }) } catch {} }
        const b = await go()
        if (!challengeKind(b.status, b.headers, b.text())) return toResponse(b)
      }
      if (kind) {
        // A form post cannot be replayed in a window: pass the check on the site's home page.
        const page = (init.method || 'GET').toUpperCase() === 'GET' ? String(url) : new URL(String(url)).origin + '/'
        if (await solve(page, kind === 'strict')) {
          a = await go()
          if (challengeKind(a.status, a.headers, a.text())) useless.set(new URL(String(url)).origin, Date.now() + 30 * 60e3)
        } else useless.set(new URL(String(url)).origin, Date.now() + (kind === 'strict' ? 3 : 30) * 60e3)
      }
    }
    return toResponse(a)
  }

  return { fetch: fetchBook, solve, isCheckWindow, allowed, solving: () => solving.size, userAgent: ua, partition: PARTITION }
}

module.exports = { staticCookies, createBookWeb, allowedBookUrl, isChallenge, challengeKind, PARTITION }
