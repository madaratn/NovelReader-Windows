// src/lib/party-link.ts: when a silent friend is given up, and who takes over the code.
const test = require('node:test')
const assert = require('node:assert')
const path = require('path')
const esbuild = require('esbuild')
const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/party-link.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require)
const { quietLimit, takeOverOrder, mayTakeOver, retryWait, RECOVER_FOR, ASLEEP } = m.exports

test('a quiet app over a link that still answers is waited for much longer', () => {
  // A host's phone in the background: its network answers, its app says nothing for a while.
  assert.ok(quietLimit('guest', 'up') >= 40000)
  assert.ok(quietLimit('host', 'up') >= quietLimit('guest', 'up'))
  // The link itself stopped (network gone, device switched off): a dozen seconds.
  assert.ok(quietLimit('guest', 'down') >= 10000 && quietLimit('guest', 'down') <= 15000)
  assert.equal(quietLimit('host', 'down'), 15000)
  // Not known (a link being set up): as when it stopped.
  assert.equal(quietLimit('guest', ''), quietLimit('guest', 'down'))
  assert.equal(quietLimit('host', ''), quietLimit('host', 'down'))
  // Waking up is told apart from a silence: a few seconds without the checks running.
  assert.ok(ASLEEP >= 3000 && ASLEEP < quietLimit('guest', 'down'))
})

test('who takes over the code: the friend named by the host, then the guests in order', () => {
  assert.deepEqual(takeOverOrder(['h', 'a', 'b', 'c'], 'h'), ['a', 'b', 'c'])
  assert.deepEqual(takeOverOrder(['h', 'a', 'b', 'c'], 'h', 'b'), ['b', 'a', 'c'])
  // The old host itself never takes over (it is not in the list).
  assert.equal(takeOverOrder(['h', 'a'], 'h').indexOf('h'), -1)
})

test('the first guest takes over after two failed joins, the next ones later, the old host never', () => {
  assert.equal(mayTakeOver(0, 0), false)
  assert.equal(mayTakeOver(0, 1), false)
  assert.equal(mayTakeOver(0, 2), true)
  // The second one waits for the first (in case it is gone too).
  assert.equal(mayTakeOver(1, 2), false)
  assert.equal(mayTakeOver(1, 5), true)
  assert.equal(mayTakeOver(2, 5), false)
  assert.equal(mayTakeOver(2, 8), true)
  // Named by the host when it left: at once.
  assert.equal(mayTakeOver(0, 0, true), true)
  assert.equal(mayTakeOver(1, 0, true), false)
  assert.equal(mayTakeOver(-1, 99), false)
  assert.equal(mayTakeOver(-1, 99, true), false)
})

test('a reconnection keeps trying for minutes, quickly at first', () => {
  assert.ok(RECOVER_FOR >= 5 * 60000)
  assert.equal(retryWait(0), 1000)
  assert.equal(retryWait(59000), 1000)
  assert.ok(retryWait(90000) > 1000)
  assert.ok(retryWait(5 * 60000) >= retryWait(90000))
  assert.ok(retryWait(9 * 60000) <= 10000)
})
