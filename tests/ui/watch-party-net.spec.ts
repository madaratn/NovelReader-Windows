import { test, expect, Page } from '@playwright/test'
import { pc, party, start, join, series, openEpisode } from './party-helpers'

// Watch party: how each person reaches the party (direct or through a relay, how quick), the
// test of a network, the report to send to whoever helps, the relay of the host, and a
// friend whose network cannot reach the host. The links are simulated here (windows of one
// browser); tests/ui/watch-party-live.spec.ts goes through a real relay.
test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] } })

const links = (p: Page, map: Record<string, { via: string, rtt: number }>) => p.evaluate(m => {
  // The host measures each guest (by name), a guest its link to the host ('host').
  const w = window as any
  w.__partyNet = (id: string) => { const names = (w.__nrParty?.snap.members || []).reduce((o: any, x: any) => (o[x.id] = x.name, o), {}); return m[id] || m[names[id]] || null }
}, map)
const bars = (p: Page, name: string) => p.locator('.wp-person', { hasText: name }).locator('.wp-net')
const RELAY = JSON.stringify({ urls: 'turn:relay.example.com:3478 turns:relay.example.com:443?transport=tcp', username: 'relayuser42', credential: 'secret-pw-9' })

test('each person shows how they reach the party; the relay of the host goes to the guests; the report says it all, without the password', async ({ context }) => {
  const { pages: [a, b, c] } = await party(context, [{ name: 'Sara' }, { name: 'Omar' }], { storage: { partyRelay: RELAY } })
  await links(a, { Sara: { via: 'direct', rtt: 38 }, Omar: { via: 'relay', rtt: 520 } })
  await links(b, { host: { via: 'direct', rtt: 41 } })
  await links(c, { host: { via: 'relay', rtt: 515 } })
  // The host sees each guest
  await expect(bars(a, 'Sara')).toHaveAttribute('aria-label', 'Direct connection · 38 ms', { timeout: 10_000 })
  await expect(bars(a, 'Sara')).toHaveClass(/good/)
  await expect(bars(a, 'Omar')).toHaveAttribute('aria-label', 'Weak connection · through a relay · 520 ms')
  await expect(bars(a, 'Omar')).toHaveClass(/weak/)
  await expect(bars(a, 'Ali')).toHaveCount(0)
  // A guest: its own link, and the others as the host measures them; nothing on the host
  await expect(bars(b, 'Sara')).toHaveAttribute('aria-label', 'Direct connection · 41 ms', { timeout: 10_000 })
  await expect(bars(b, 'Omar')).toHaveAttribute('aria-label', 'Weak connection · through a relay · 520 ms')
  await expect(bars(b, 'Ali')).toHaveCount(0)
  // The report of a guest: the relay came from the host (its address, not its account)
  await b.locator('.wp-gear').click()
  await b.getByRole('button', { name: 'Copy a party report' }).click()
  await expect(b.getByRole('button', { name: '✓ Report copied' })).toBeVisible()
  const report: string = await b.evaluate(() => (window as any).__lastReport)
  expect(report).toContain('role: guest')
  expect(report).toContain('given by the host (turn:relay.example.com:3478, turns:relay.example.com:443?transport=tcp)')
  expect(report).toMatch(/- Omar · protocol 3 .*relay 520 ms/)
  expect(report).toContain('connected to the host of')
  expect(report).not.toContain('secret-pw-9')
  expect(report).not.toContain('relayuser42')
  // The host's report: its own relay, who joined
  await a.locator('.wp-gear').click()
  await a.getByRole('button', { name: 'Copy a party report' }).click()
  const hostReport: string = await a.evaluate(() => (window as any).__lastReport)
  expect(hostReport).toContain('relay: set here (turn:relay.example.com:3478')
  expect(hostReport).toContain('Sara joined (protocol 3)')
  expect(hostReport).toMatch(/link Omar: relay 520 ms/)
  expect(hostReport).not.toContain('secret-pw-9')
})

test('test of the connection, and a relay typed in the options (checked, saved, removed)', async ({ context }) => {
  const { pages: [a] } = await party(context, [{ name: 'Sara' }])
  await a.locator('.wp-gear').click()
  // A network that gives a new address for every contact, no relay
  await a.evaluate(() => { (window as any).__partyNetTest = { public: true, changing: true, relay: { set: false, udp: false, tcp: false, tls: false }, ms: 900, errors: [] } })
  await a.getByRole('button', { name: 'Test my connection' }).click()
  const box = a.locator('.wp-net-test')
  await expect(box.locator('.wp-net-verdict')).toHaveText('Works with most friends. With a friend on 4G or on a strict network, it can fail without a relay.')
  await expect(box).toContainText('This network gives a new address for every contact (frequent on 4G)')
  await expect(box).toContainText('No relay set.')
  // A relay: a wrong address is refused, a right one is saved
  await a.locator('.wp-relay summary').click()
  const relay = a.locator('.wp-relay-form')
  await relay.getByLabel('Address (turn: or turns:)').fill('https://relay.example.com')
  await relay.getByLabel('User', { exact: true }).fill('u1'); await relay.getByLabel('Password').fill('p1')
  await relay.getByRole('button', { name: 'Save the relay' }).click()
  await expect(relay.locator('.wp-error')).toHaveText('Check the relay: an address that starts with turn: or turns:, a user and a password.')
  await relay.getByLabel('Address (turn: or turns:)').fill('turn:relay.example.com:3478')
  await relay.getByRole('button', { name: 'Save the relay' }).click()
  await expect(relay.getByText('Relay saved: the next connections use it.')).toBeVisible()
  expect(await a.evaluate(() => JSON.parse(localStorage.getItem('partyRelay') || 'null'))).toEqual({ urls: 'turn:relay.example.com:3478', username: 'u1', credential: 'p1' })
  // With the relay answering: good, even with that network
  await a.evaluate(() => { (window as any).__partyNetTest = { public: true, changing: true, relay: { set: true, udp: true, tcp: false, tls: true }, ms: 900, errors: [] } })
  await a.getByRole('button', { name: 'Test my connection' }).click()
  await expect(box.locator('.wp-net-verdict')).toHaveText('Good for a party, even with a strict network: the relay takes over.')
  await expect(box).toContainText('The relay answers (UDP, TLS).')
  await relay.getByRole('button', { name: 'Remove' }).click()
  await expect(relay.getByText('Relay removed.')).toBeVisible()
  expect(await a.evaluate(() => localStorage.getItem('partyRelay'))).toBe('')
})

test('a friend whose network cannot reach the host is told so, with the test and the report at hand', async ({ context }) => {
  const a = await pc(context, [series(1, 'Lanterns')])
  const code = await start(a)
  const b = await pc(context, [])
  await b.evaluate(() => { (window as any).__partyJoinFail = true })
  await join(b, 'Sara', code)
  await expect(b.locator('.wp-error')).toHaveText("Your friend's party answered, but your two connections cannot reach each other (one of the networks blocks direct connections). Try another network, for example your phone's connection sharing, or ask the host to set a relay in the options.", { timeout: 10_000 })
  await expect(b.getByRole('button', { name: 'Test my connection' })).toBeVisible()
  await b.getByRole('button', { name: 'Copy a party report' }).click()
  const report: string = await b.evaluate(() => (window as any).__lastReport)
  expect(report).toContain('joining ' + code)
  expect(report).toContain('could not join: Your friend')
})

test('watching a stream that comes in fits: the screen says the connection is slow', async ({ context }) => {
  const { pages: [a, b] } = await party(context, [{ name: 'Sara', opts: { sources: [] } }])
  await openEpisode(a)
  await b.locator('.wp-missing').getByRole('button', { name: 'Watch the stream of Ali' }).click()
  await expect.poll(() => b.locator('.pt-video').evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 25_000 }).toBe(320)
  await expect(b.locator('.pt-slow')).toHaveCount(0)
  await b.evaluate(() => { (window as any).__partyViewSlow = true })
  await expect(b.locator('.pt-slow')).toHaveText(' · Slow connection: the picture may stutter', { timeout: 10_000 })
  await b.evaluate(() => { (window as any).__partyViewSlow = false })
})

test('the automatic relay: known when the panel opens, used with nothing to set, in the report without its password', async ({ context }) => {
  // Published by the "Deploy relay" workflow (relay/): its address, then a day's access.
  let asked = 0
  await context.route('https://raw.githubusercontent.com/madaratn/NovelReader-Windows/relay-config/relay.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ url: 'https://novelreader-relay.friends.workers.dev', at: '2026-11-29T00:00:00Z' }) }))
  await context.route('https://novelreader-relay.friends.workers.dev/ice', r => { asked++; return r.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ ttl: 86400, expires: Date.now() + 86400e3, iceServers: [{ urls: ['stun:stun.cloudflare.com:3478', 'turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'], username: 'cf-user-123', credential: 'cf-secret-456' }] }) }) })
  const { pages: [a] } = await party(context, [{ name: 'Sara' }])
  await a.locator('.wp-gear').click()
  await expect(a.locator('.wp-relay-auto')).toContainText('Automatic relay on: when two connections cannot reach each other, the calls go through it. Nothing to set.')
  await a.getByRole('button', { name: 'Copy a party report' }).click()
  const report: string = await a.evaluate(() => (window as any).__lastReport)
  expect(report).toMatch(/relay: none set here · automatic \(turn:turn\.cloudflare\.com:3478\?transport=udp, turns:turn\.cloudflare\.com:443\?transport=tcp, until \d\d:\d\d:\d\d\)/)
  expect(report).not.toContain('cf-secret-456')
  expect(report).not.toContain('cf-user-123')
  // Kept for the day: the next openings do not ask again (each PC asked once).
  const before = asked
  expect(before).toBeLessThanOrEqual(2)
  await a.locator('.wp-gear').click(); await a.locator('.wp-gear').click()
  await a.reload(); await a.locator('.wp-open').click()
  await expect(a.locator('.wp-panel')).toBeVisible()
  await a.waitForTimeout(500)
  expect(asked).toBe(before)
})
