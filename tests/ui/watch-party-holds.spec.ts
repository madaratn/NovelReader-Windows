import { test, expect, Page } from '@playwright/test'
import { pc, start, join, party, series } from './party-helpers'

// A watch party holds: a phone sent to the background, a network cut for a while, a host away
// long enough for a friend to take over. Several windows of one browser stand for the devices
// (the test transport of watch-party.tsx): __partyHoldUntil freezes a window's app as Android
// does in the background (its link underneath still answers), __partyOfflineUntil cuts its
// network (nothing goes through, not even the connection server).

const says = (p: Page, text: string) => p.locator('.wp-say input').fill(text).then(() => p.locator('.wp-say input').press('Enter'))
const hold = (p: Page, ms: number) => p.evaluate(ms => { (window as any).__partyHoldUntil = Date.now() + ms }, ms)
const cut = (p: Page, ms: number) => p.evaluate(ms => { (window as any).__partyOfflineUntil = Date.now() + ms }, ms)
const LOST = 'Connection to the watch party lost'

test('the host\'s app goes quiet for 20 s (its phone in the background): nobody is dropped, the party goes on', async ({ context }) => {
  test.setTimeout(90_000)
  const { pages: [a, b, c] } = await party(context, [{ name: 'Sara' }, { name: 'Yanis' }])
  await hold(a, 20_000)
  await a.waitForTimeout(23_000)
  // Before: the friends gave the host up after 8 s and reconnected; the host, waking up, dropped them all.
  for (const p of [b, c]) await expect(p.locator('.wp-chat')).not.toContainText(LOST)
  await expect(a.locator('.wp-chat')).not.toContainText('left.')
  await expect(a.locator('.wp-member')).toHaveText(['Ali (you)', 'Sara', 'Yanis'])
  await says(a, 'back from the background'); await expect(b.locator('.wp-chat')).toContainText('Ali back from the background')
  await says(c, 'welcome back'); await expect(a.locator('.wp-chat')).toContainText('Yanis welcome back')
  // The report says what happened (to find the cause of a drop).
  expect(await a.evaluate(() => (window as any).__nrParty.report())).toMatch(/this device was asleep or held up for (19|2\d) s/)
})

test('the first guest loses its network for 25 s: it comes back to the same host, the others never notice', async ({ context }) => {
  test.setTimeout(120_000)
  const { pages: [a, b, c] } = await party(context, [{ name: 'Sara' }, { name: 'Yanis' }])
  await cut(b, 25_000)
  await expect(b.locator('.wp-help')).toContainText('Reconnecting to the watch party…', { timeout: 20_000 })
  await expect(b.locator('.wp-recover')).toBeVisible()
  await expect(a.locator('.wp-chat')).toContainText('Sara left.', { timeout: 20_000 })
  // Before: Sara, first in line to take over, stopped joining after two tries and kept trying to take
  // the code, held by Ali the whole time: after a minute, "Could not reconnect to the watch party."
  await expect(b.locator('.wp-chat')).toContainText('Reconnected.', { timeout: 30_000 })
  await expect(b.locator('.wp-chat')).toContainText(LOST)
  await expect(b.locator('.wp-member')).toHaveText(['Ali', 'Yanis', 'Sara (you)'])
  await expect(a.locator('.wp-member')).toHaveText(['Ali (you)', 'Yanis', 'Sara'])
  await expect(c.locator('.wp-chat')).not.toContainText(LOST)
  await says(b, 'I am back'); await expect(c.locator('.wp-chat')).toContainText('Sara I am back')
  await expect(b.locator('.wp-error')).toHaveCount(0)
})

test('the host is cut off long enough for a friend to take over: back, it joins its friend\'s party', async ({ context }) => {
  test.setTimeout(150_000)
  const { pages: [a, b, c] } = await party(context, [{ name: 'Sara' }, { name: 'Yanis' }])
  await cut(a, 35_000)
  await expect(b.locator('.wp-chat')).toContainText('You are now the host of the watch party.', { timeout: 35_000 })
  await expect(c.locator('.wp-member')).toHaveText(['Sara', 'Yanis (you)'], { timeout: 20_000 })
  // Before: back online, Ali stayed the host of a party with nobody in it (the code was Sara's now).
  await expect(a.locator('.wp-member')).toHaveText(['Sara', 'Yanis', 'Ali (you)'], { timeout: 45_000 })
  await expect(b.locator('.wp-member')).toHaveText(['Sara (you)', 'Yanis', 'Ali'])
  await says(a, 'sorry, my wifi'); await expect(c.locator('.wp-chat')).toContainText('Ali sorry, my wifi')
  expect(await a.evaluate(() => (window as any).__nrParty.report())).toContain('another device took over the code')
})

test('in a party the device is kept awake (the phone\'s app keeps going), and its notification leaves the party', async ({ context }) => {
  test.setTimeout(90_000)
  // What the phone's app (or the PC) is asked to do, and the button "Leave" of the notification.
  const device = (p: Page) => p.evaluate(() => { const w = window as any; w.__alive = []; w.novelReader.partyAlive = (on: boolean, o: any) => { w.__alive.push({ on, title: o?.title, leave: o?.leave }); return Promise.resolve(on) }; w.novelReader.onPartyLeave = (cb: () => void) => { w.__leave = cb; return () => {} } })
  const alive = (p: Page) => p.evaluate(() => (window as any).__alive)
  const a = await pc(context, [series(1, 'Lanterns')]); await device(a)
  const code = await start(a)
  expect(await alive(a)).toEqual([{ on: true, title: 'Watch together', leave: 'Leave' }])
  // (On Windows, no update installed by itself while the PC looks idle: it would close the app.)
  await expect.poll(() => a.evaluate(() => (window as any).__busy?.busy)).toBe(true)
  const b = await pc(context, []); await device(b); await join(b, 'Sara', code)
  const c = await pc(context, []); await join(c, 'Yanis', code)
  await expect(a.locator('.wp-member')).toHaveText(['Ali (you)', 'Sara', 'Yanis'])
  expect(await alive(b)).toEqual([{ on: true, title: 'Watch together', leave: 'Leave' }])
  // A guest leaves from the notification; the host hands the party over from it (as with its own button).
  await b.evaluate(() => (window as any).__leave())
  await expect(a.locator('.wp-chat')).toContainText('Sara left.')
  expect((await alive(b)).map((x: any) => x.on)).toEqual([true, false])
  await a.evaluate(() => (window as any).__leave())
  await expect(c.locator('.wp-chat')).toContainText('You are now the host of the watch party.', { timeout: 20_000 })
  expect((await alive(a)).map((x: any) => x.on)).toEqual([true, false])
  await expect.poll(() => a.evaluate(() => (window as any).__busy?.busy)).toBe(false)
})
