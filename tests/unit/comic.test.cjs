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
})
