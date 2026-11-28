// The phone link's secret is the 10 letters of the link the PC shows (and its QR code): they
// never travel on the home network. Both sides derive from them, once (PBKDF2, slow on
// purpose: a recorded message cannot be tried against every possible code), an identifier
// for the address, a token for an iPhone's video streams, and the key that seals every
// message (AES-GCM: read by no one else, refused when changed or made without the code).
// Same as src/lib/pc-link-crypto.ts (tests/unit/pc-link-crypto.test.cjs checks both agree).
const crypto = require('crypto')
const SALT = 'NovelReader phone link v1', ROUNDS = 200000
const B32 = 'abcdefghijklmnopqrstuvwxyz234567'
function b32(buf, n) { let bits = 0, val = 0, out = ''; for (const x of buf) { val = ((val << 8) | x) & 0xffffff; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5 } if (out.length >= n) break } return out.slice(0, n) }
function linkKeys(code) {
  const k = crypto.pbkdf2Sync(String(code).toLowerCase(), SALT, ROUNDS, 32, 'sha256')
  const mac = label => crypto.createHmac('sha256', k).update(label).digest()
  return { id: mac('id').toString('hex').slice(0, 16), stream: b32(mac('stream'), 20), key: mac('enc') }
}
// (The same, without holding up the app while the slow derivation runs.)
async function linkKeysAsync(code) {
  const k = await new Promise((ok, ko) => crypto.pbkdf2(String(code).toLowerCase(), SALT, ROUNDS, 32, 'sha256', (e, key) => e ? ko(e) : ok(key)))
  const mac = label => crypto.createHmac('sha256', k).update(label).digest()
  return { id: mac('id').toString('hex').slice(0, 16), stream: b32(mac('stream'), 20), key: mac('enc') }
}
function seal(keys, value, aad) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', keys.key, iv)
  c.setAAD(Buffer.from(aad))
  const ct = Buffer.concat([c.update(Buffer.from(JSON.stringify(value), 'utf8')), c.final()])
  return Buffer.concat([iv, ct, c.getAuthTag()]).toString('base64')
}
function unseal(keys, text, aad) {
  const u = Buffer.from(String(text).trim(), 'base64')
  if (u.length < 29) throw Error('Sealed message too short')
  const d = crypto.createDecipheriv('aes-256-gcm', keys.key, u.subarray(0, 12))
  d.setAAD(Buffer.from(aad)); d.setAuthTag(u.subarray(u.length - 16))
  return JSON.parse(Buffer.concat([d.update(u.subarray(12, u.length - 16)), d.final()]).toString('utf8'))
}
module.exports = { linkKeys, linkKeysAsync, seal, unseal }
