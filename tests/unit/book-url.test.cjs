// src/lib/book-url.ts: the web page of a source's chapter, errors that ask for a site check, and
// the site's address given back to sources on the phone (Capacitor answers at its own address).
const test = require('node:test')
const assert = require('node:assert')
const path = require('path')
const esbuild = require('esbuild')
const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/book-url.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require)
const { bookPageUrl, isSiteCheckError, siteAddress } = m.exports

test("a chapter's web page: the source's site and the chapter's path", () => {
  assert.equal(bookPageUrl({ site: 'https://freewebnovel.com/' }, 'novel/abc/chapter-1'), 'https://freewebnovel.com/novel/abc/chapter-1')
  assert.equal(bookPageUrl({ site: 'https://libread.com' }, '/libread/abc/chapter-01'), 'https://libread.com/libread/abc/chapter-01')
  assert.equal(bookPageUrl({ site: 'https://a.test/' }, 'https://cdn.a.test/c/1'), 'https://cdn.a.test/c/1')
  assert.equal(bookPageUrl({}, 'novel/x'), '')
  assert.equal(bookPageUrl({ site: 'javascript:alert(1)' }, 'x'), '')
})

test('errors that ask for a site check', () => {
  for (const msg of ['Captcha error, please open in webview', 'Cloudflare is blocking requests. Try again later.', 'Could not reach site (520), please try to open in webview.', 'Just a moment...', 'Bot Verification'])
    assert.ok(isSiteCheckError(msg), msg)
  for (const msg of ['Content not found (404), it may have been removed from this source.', 'Chapter timeout', 'fetch failed'])
    assert.ok(!isSiteCheckError(msg), msg)
})

test("on the phone, sources get the site's address, not Capacitor's own one", () => {
  const app = 'https://localhost'
  const page = 'https://freewebnovel.com/novel/abc/chapter-1'
  const proxied = app + '/_capacitor_http_interceptor_?u=' + encodeURIComponent(page)
  // (a GET: the WebView's own answer, its address a getter as for any fetch)
  class Native extends Response { get url() { return proxied } }
  const fromPhone = new Native('<p>text</p>')
  assert.equal(siteAddress(fromPhone, page, app).url, page)
  // (an answer whose address was fixed by Capacitor and cannot be changed: a copy, same text)
  const fixed = new Response('<p>text</p>', { status: 200, headers: { 'content-type': 'text/html' } }); Object.defineProperty(fixed, 'url', { value: proxied })
  const copy = siteAddress(fixed, page, app)
  assert.equal(copy.url, page)
  assert.equal(copy.headers.get('content-type'), 'text/html')
  return copy.text().then(t => assert.equal(t, '<p>text</p>'))
})

test("…and nothing else changes", () => {
  const app = 'https://localhost', page = 'https://freewebnovel.com/novel/abc/chapter-1'
  class Native extends Response { get url() { return app + '/_capacitor_http_interceptor_?u=' + encodeURIComponent(page) } }
  const fromPhone = new Native('<p>text</p>')
  // (what LNReader's check compares: the site asked for and the one that answered)
  const host = u => new URL(u).hostname
  assert.equal(host(siteAddress(fromPhone, page, app).url), host(page))
  // Other answers are left as they are: a site's own address, or another site's look-alike path.
  const direct = new Response(''); Object.defineProperty(direct, 'url', { value: 'https://other.test/x' })
  assert.equal(siteAddress(direct, page, app).url, 'https://other.test/x')
  const lookAlike = new Response(''); Object.defineProperty(lookAlike, 'url', { value: 'https://evil.test/_capacitor_http_interceptor_?u=' + encodeURIComponent(page) })
  assert.equal(siteAddress(lookAlike, page, app).url, lookAlike.url)
  const empty = new Response('')
  assert.equal(siteAddress(empty, page, app).url, '')
})
