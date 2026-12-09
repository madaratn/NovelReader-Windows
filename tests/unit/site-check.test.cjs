// Small check pages that only set a fixed cookie and reload: the cookie is read from the page
// (electron/book-web.cjs, src/lib/site-check.ts), no window needed. Computed ones are left alone.
const test = require('node:test')
const assert = require('node:assert')
const path = require('path')
const esbuild = require('esbuild')
const { staticCookies, challengeKind } = require('../../electron/book-web.cjs')
const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/site-check.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require)

const READFROM = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Проверка безопасности...</title></head><body><p>Пожалуйста, подождите</p><script>
(function(){var isBot=navigator.webdriver;if(isBot){return}var start=Date.now();setTimeout(function(){if(Date.now()-start<900)return;
document.cookie = "bot_verified=passed_154; path=/; max-age=86400; SameSite=Lax";window.location.replace(window.location.href)},1000)})();</script></body></html>`

test('a fixed cookie set by a small check page is read (both copies agree); computed ones are not', () => {
  const h = { get: () => null }
  assert.equal(challengeKind(200, h, READFROM), 'script')
  assert.equal(m.exports.challengeKind(200, h, READFROM), 'script')
  for (const f of [staticCookies, m.exports.staticCookies]) {
    assert.deepEqual(f(READFROM), [{ name: 'bot_verified', value: 'passed_154' }])
    assert.deepEqual(f(`<script>document.cookie='a=1';document.cookie="b=two; path=/";location.reload()</script>`), [{ name: 'a', value: '1' }, { name: 'b', value: 'two' }])
    assert.deepEqual(f('<script>document.cookie = "x=" + compute(); document.cookie = `y=${t}`; document.cookie = k</script>'), [])
    assert.deepEqual(f('<p>nothing here</p>'), [])
  }
})

test('a "Bot Verification" page is a check that may want a click (both copies agree)', () => {
  const h = { get: () => null }
  const page = '<!doctype html><html><head><title>Bot Verification</title></head><body><div class="captcha">Verify you are human</div></body></html>'
  assert.equal(challengeKind(200, h, page), 'strict')
  assert.equal(m.exports.challengeKind(200, h, page), 'strict')
  assert.equal(challengeKind(200, h, '<title>Chapter 12: Bot Verification Protocol</title>' + 'x'.repeat(20000)), '') // a chapter called so
})
