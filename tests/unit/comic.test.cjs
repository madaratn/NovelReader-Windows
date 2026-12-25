// Chapters made of pictures: telling them from a novel's chapter (src/lib/comic.ts), and the PC's
// way to ask a site for a picture as its own page would (electron/comic-image.cjs).
const test = require('node:test')
const assert = require('node:assert')
const path = require('path')
const esbuild = require('esbuild')
const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/comic.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require)
const { comicPages, comicHtml, refererOf } = m.exports
const { comicImage, sniff } = require('../../electron/comic-image.cjs')

test('a chapter of pictures: its pictures in order, from wherever the site put their address', () => {
  const html = '<p>Chapter 12</p><img src="https://cdn.site/1.jpg"><img data-src="https://cdn.site/2.jpg" src="data:image/gif;base64,R0lGOD"><img src="/img/3.webp" width="800">'
    + '<img src="https://cdn.site/loading.gif" data-lazy-src="https://cdn.site/4.jpg"><img srcset="https://c/5-400.jpg 400w, https://c/5-800.jpg 800w"><img src="https://c/6.jpg?x=1&amp;y=2"><p>Thanks for reading!</p>'
  assert.deepStrictEqual(comicPages(html, 'https://www.site.com'), ['https://cdn.site/1.jpg', 'https://cdn.site/2.jpg', 'https://www.site.com/img/3.webp', 'https://cdn.site/4.jpg', 'https://c/5-800.jpg', 'https://c/6.jpg?x=1&y=2'])
  assert.deepStrictEqual(comicPages('<div><img src="https://cdn/long-strip.jpg"></div>'), ['https://cdn/long-strip.jpg'])
})

test('a novel chapter stays a page of text (an illustration, a smiley, no picture at all)', () => {
  assert.strictEqual(comicPages('<p>' + 'The rain fell on the old city. '.repeat(80) + '</p><img src="https://site/illustration.jpg"><p>' + 'He walked on. '.repeat(50) + '</p>'), null)
  assert.strictEqual(comicPages('<p>' + 'word '.repeat(300) + '<img src="https://site/smile.png" width="20" height="20"></p>'), null)
  assert.strictEqual(comicPages('<p>no pictures</p>'), null)
  assert.strictEqual(comicPages(''), null)
  // A few words of text and one picture: a page of text (and an address that is not a web one is never a page).
  assert.strictEqual(comicPages('<p id="keep">Chapter text <b>bold</b></p><img src="https://img.test/a.jpg"><a href="https://site.test/next">next</a>'), null)
  assert.strictEqual(comicPages('<p>Safe</p><img src="data:x" onerror="x()"><img src="javascript:alert(1)">'), null)
  assert.deepStrictEqual(comicPages('<h3>Chapter 7</h3><img src="https://cdn/strip.jpg">'), ['https://cdn/strip.jpg'])
})

test('kept offline: the pictures inside the chapter, still read as a chapter of pictures', () => {
  const big = 'data:image/png;base64,' + 'A'.repeat(2000)
  const kept = comicHtml([big, big])
  assert.deepStrictEqual(comicPages(kept), [big, big])
  // (A tiny GIF written in the page is a placeholder, a real page kept offline is not.)
  assert.deepStrictEqual(comicPages(comicHtml(['data:image/gif;base64,' + 'R'.repeat(3000), 'https://c/2.jpg'])), ['data:image/gif;base64,' + 'R'.repeat(3000), 'https://c/2.jpg'])
  assert.strictEqual(refererOf({ site: 'https://www.site.com/manga/' }), 'https://www.site.com/')
  assert.strictEqual(refererOf({}), '')
})

test('the PC asks for a picture as the site would: its address as where it comes from, only web sites, only pictures', async () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]), png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])
  assert.strictEqual(sniff(jpeg), 'image/jpeg'); assert.strictEqual(sniff(png), 'image/png'); assert.strictEqual(sniff(Buffer.from('<html>')), '')
  const calls = []
  const web = {
    allowed: u => !/192\.168\./.test(u),
    fetch: async (url, init) => { calls.push({ url, headers: init.headers }); return { ok: !/missing/.test(url), status: /missing/.test(url) ? 404 : 200, headers: new Map([['content-type', /typed/.test(url) ? 'image/webp' : /html/.test(url) ? 'text/html' : 'application/octet-stream']]), arrayBuffer: async () => /html/.test(url) ? Buffer.from('<html>') : jpeg } }
  }
  const r = await comicImage(web, 'https://cdn.site/p1.jpg', 'https://www.site.com/')
  assert.strictEqual(r.type, 'image/jpeg'); assert.deepStrictEqual([...r.data], [...jpeg])
  assert.strictEqual(calls[0].headers['x-nr-h-Referer'], 'https://www.site.com/')
  assert.strictEqual((await comicImage(web, 'https://cdn.site/typed.webp', '')).type, 'image/webp')
  assert.strictEqual(calls[1].headers['x-nr-h-Referer'], undefined)
  await assert.rejects(comicImage(web, 'http://192.168.1.5/p.jpg', ''), /not allowed/)
  await assert.rejects(comicImage(web, 'file:///etc/passwd', ''), /not allowed/)
  await assert.rejects(comicImage(web, 'https://cdn.site/missing.jpg', ''), /HTTP 404/)
  await assert.rejects(comicImage(web, 'https://cdn.site/page.html', ''), /not a picture/)
  await assert.rejects(comicImage(null, 'https://cdn.site/p1.jpg', ''), /not ready/)
  // A site that refuses a browser's name (MangaDex) is asked under the app's, and told no referring site.
  const { isMangaPicture } = require('../../electron/manga-fetch.cjs')
  const n = calls.length
  await comicImage(web, 'https://uploads.mangadex.org/covers/a/b.jpg.256.jpg', 'https://mangadex.org/', u => isMangaPicture(u) ? 'NovelReader/1.0 (+site)' : '')
  assert.strictEqual(calls[n].headers['x-nr-h-User-Agent'], 'NovelReader/1.0 (+site)'); assert.strictEqual(calls[n].headers['x-nr-h-Referer'], undefined)
  await comicImage(web, 'https://cdn.site/p1.jpg', 'https://www.site.com/', u => isMangaPicture(u) ? 'NovelReader/1.0 (+site)' : '')
  assert.strictEqual(calls[n + 1].headers['x-nr-h-User-Agent'], undefined); assert.strictEqual(calls[n + 1].headers['x-nr-h-Referer'], 'https://www.site.com/')
})

test('what the pages ask for themselves: MangaDex pictures under the app\'s name, YouTube with a referring site', () => {
  const { pageHeaders, URLS } = require('../../electron/page-headers.cjs')
  const { isMangaPicture, userAgent } = require('../../electron/manga-fetch.cjs')
  const agent = userAgent({ getVersion: () => '9.9.9' })
  assert.match(agent, /^NovelReader\/9\.9\.9 \(\+https:\/\/github\.com\//); assert.doesNotMatch(agent, /Mozilla|Chrome|Safari/)
  const chrome = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) NovelReader/9.9.9 Chrome/132.0.0.0 Electron/34.5.8 Safari/537.36', Accept: 'image/avif,image/webp,*/*', Referer: 'http://127.0.0.1:5173/', 'sec-ch-ua': '"Chromium";v="132"', 'sec-ch-ua-mobile': '?0', 'Sec-Fetch-Dest': 'image' }
  const cover = pageHeaders('https://uploads.mangadex.org/covers/32d76d19/e90bdc47.jpg.256.jpg', chrome, agent)
  assert.deepStrictEqual(cover, { Accept: 'image/avif,image/webp,*/*', 'Sec-Fetch-Dest': 'image', 'User-Agent': agent })
  assert.strictEqual(chrome['User-Agent'].includes('Chrome'), true, 'the headers given are left as they were')
  // (Lower-case names, as Chromium may give them.)
  assert.deepStrictEqual(pageHeaders('https://uploads.mangadex.org/data/abc/1.png', { 'user-agent': 'Mozilla/5.0', referer: 'https://x/' }, agent), { 'User-Agent': agent })
  const tube = pageHeaders('https://www.youtube-nocookie.com/embed/abc', { 'User-Agent': 'Mozilla/5.0 Chrome' }, agent)
  assert.strictEqual(tube.Referer, 'https://novelreader.app/'); assert.strictEqual(tube['User-Agent'], 'Mozilla/5.0 Chrome')
  assert.strictEqual(pageHeaders('https://rr1.googlevideo.com/videoplayback', { Referer: 'https://www.youtube.com/' }, agent).Referer, 'https://www.youtube.com/')
  assert.ok(URLS.includes('https://uploads.mangadex.org/*') && URLS.includes('https://www.youtube.com/*'))
  assert.strictEqual(isMangaPicture('https://uploads.mangadex.org/covers/a/b.jpg'), true)
  for (const u of ['http://uploads.mangadex.org/covers/a/b.jpg', 'https://uploads.mangadex.org.evil.example/a.jpg', 'https://api.mangadex.org/manga', 'https://cdn.site/p.jpg', '', null]) assert.strictEqual(isMangaPicture(u), false, String(u))
})
