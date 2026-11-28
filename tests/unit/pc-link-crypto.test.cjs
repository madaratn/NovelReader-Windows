// The phone link's sealing (src/lib/pc-link-crypto.ts on the phone, electron/pc-link-crypto.cjs
// on the PC): both derive the same identifier, stream token and key from the code, and each
// opens what the other sealed; a changed message, another code or another purpose is refused.
const test = require('node:test')
const assert = require('node:assert')
const path = require('path')
const esbuild = require('esbuild')
const pc = require('../../electron/pc-link-crypto.cjs')
const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/pc-link-crypto.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require)
const phone = m.exports

test('phone link: same identifier and stream token on both sides, and they do not show the code', async () => {
  const a = pc.linkKeys('abcdefghjk'), b = await phone.linkKeys('ABCDEFGHJK')
  assert.equal(a.id, b.id); assert.equal(a.stream, b.stream)
  assert.match(a.id, /^[0-9a-f]{16}$/); assert.match(a.stream, /^[a-z2-7]{20}$/)
  assert.ok(!a.id.includes('abcdefghjk') && !a.stream.includes('abcdefghjk'))
  assert.notEqual(pc.linkKeys('abcdefghjm').id, a.id)
})

test('phone link: what one side seals the other opens; changed, other code or other purpose: refused', async () => {
  const a = pc.linkKeys('k3m4n5p6q7'), b = await phone.linkKeys('k3m4n5p6q7')
  const msg = { v: 1, op: 'sync-put', ts: 1, nonce: 'ab12', data: { app: 'NovelReader', data: { library: '[{"name":"Shadow Slave – 影"}]' } } }
  assert.deepEqual(pc.unseal(a, await phone.seal(b, msg, 'nr1:req'), 'nr1:req'), msg)
  assert.deepEqual(await phone.unseal(b, pc.seal(a, msg, 'nr1:res:ab12'), 'nr1:res:ab12'), msg)
  const sealed = pc.seal(a, msg, 'nr1:req')
  assert.notEqual(pc.seal(a, msg, 'nr1:req'), sealed) // a new random start each time
  assert.ok(!Buffer.from(sealed, 'base64').toString('latin1').includes('Shadow'))
  const bytes = Buffer.from(sealed, 'base64'); bytes[20] ^= 1
  assert.throws(() => pc.unseal(a, bytes.toString('base64'), 'nr1:req'))
  await assert.rejects(phone.unseal(b, bytes.toString('base64'), 'nr1:req'))
  assert.throws(() => pc.unseal(pc.linkKeys('zzzzzzzzzz'), sealed, 'nr1:req'))
  assert.throws(() => pc.unseal(a, sealed, 'nr1:res:ab12'))
})
