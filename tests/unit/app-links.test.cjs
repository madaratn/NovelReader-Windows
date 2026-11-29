// Links that open the app (src/lib/app-links.ts): a novel shared with a friend, built and read back;
// anything incomplete or unexpected is refused.
const test = require('node:test')
const assert = require('node:assert')
const path = require('path'), esbuild = require('esbuild')
const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/app-links.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require)
const { novelShareLink, parseNovelLink, NOVEL_PAGE } = m.exports
const app = link => 'novelreader://novel?' + link.slice(NOVEL_PAGE.length)

test('a shared novel: the web page link carries it, the app link gives it back', () => {
  const n = { source: 'royalroad', sourceName: 'Royal Road', path: '/fiction/21220/mother-of-learning', name: 'Mother of Learning & co', author: 'nobody103', cover: 'https://img.test/c.jpg?x=1&y=2' }
  const link = novelShareLink(n)
  assert.ok(link.startsWith('https://madaratn.github.io/NovelReader-Windows/novel/#s=royalroad&'))
  assert.deepEqual(parseNovelLink(app(link)), n)
  // Windows may add a slash before the question mark.
  assert.deepEqual(parseNovelLink('novelreader://novel/?' + link.slice(NOVEL_PAGE.length)), n)
})

test('only what a novel needs: no cover but https, no odd source name, nothing incomplete', () => {
  assert.equal(novelShareLink({ source: 's', path: '/p', name: 'N', cover: 'javascript:alert(1)' }).includes('c='), false)
  assert.equal(parseNovelLink('novelreader://novel?s=src1&p=%2Fp&n=N&c=http%3A%2F%2Fx').cover, undefined)
  assert.equal(parseNovelLink('novelreader://novel?s=..%2F..&p=%2Fp&n=N'), null)
  assert.equal(parseNovelLink('novelreader://novel?s=src1&p=%2Fp'), null)
  assert.equal(parseNovelLink('novelreader://party/ABC234'), null)
  assert.equal(parseNovelLink('https://evil.test/novel?s=src1&p=x&n=y'), null)
})
