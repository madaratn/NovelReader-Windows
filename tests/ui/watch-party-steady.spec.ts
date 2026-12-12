// The group's film no longer moves by itself (0.81). Ali: "the film advances by itself, sometimes
// 1 or 2 s, when someone's connection is weaker". A player on a slow connection jumps by itself:
// hls.js skips a hole or nudges past a stall, a stream reloads at its spot. Those jumps were sent
// to everyone as a seek: the whole group moved 1 or 2 s. Now only a jump made by hand is shared;
// a player off by a second or two (after its connection hesitated, or its own jump) gets back in
// step by playing a few percent faster or slower, without skipping what it missed.
import { test, expect, type Page } from '@playwright/test'
import { party, play, video, gap, byHand } from './party-helpers'

const at = (p: Page) => video(p).evaluate((v: HTMLVideoElement) => v.currentTime)
// Seeks this player makes from now on (the jumps that skip or repeat a moment).
const countSeeks = (p: Page) => video(p).evaluate((v: any) => { v.__seeks = 0; v.addEventListener('seeking', () => { v.__seeks++ }) })
const seeks = (p: Page) => video(p).evaluate((v: any) => v.__seeks as number)

test('a jump a player makes by itself (a slow connection) does not move the others', async ({ context }) => {
  test.setTimeout(120_000)
  const { pages: [a, b] } = await party(context, [{ name: 'Sam' }])
  await play(a, b)
  // (Past the first seconds of a video, when its own jumps were never sent.)
  await a.waitForTimeout(5000)
  await countSeeks(a)
  const t0 = await at(a), w0 = Date.now()
  // Sam's player skips 1.5 s by itself (no click, no key).
  await video(b).evaluate((v: HTMLVideoElement) => { v.currentTime = v.currentTime + 1.5 })
  await a.waitForTimeout(4000)
  const moved = (await at(a)) - t0, elapsed = (Date.now() - w0) / 1000
  expect(Math.abs(moved - elapsed), 'the host played on as if nothing happened').toBeLessThan(0.4)
  expect(await seeks(a)).toBe(0)
  // Sam, ahead now, slows down a little until the host catches up (no jump back).
  expect(await video(b).evaluate((v: HTMLVideoElement) => v.playbackRate)).toBeLessThan(1)
})

test('a guest a second or two behind catches up by playing a little faster, without skipping', async ({ context }) => {
  test.setTimeout(120_000)
  const { pages: [a, b] } = await party(context, [{ name: 'Sam' }])
  await play(a, b)
  await a.waitForTimeout(5000)
  // (Behind as after a stall: its player went back 1.8 s by itself.)
  await video(b).evaluate((v: HTMLVideoElement) => { v.currentTime = Math.max(0, v.currentTime - 1.8) })
  await b.waitForTimeout(1200)
  await countSeeks(b)
  const g0 = await gap(a, b)
  expect(g0).toBeGreaterThan(1.2)
  await expect.poll(() => video(b).evaluate((v: HTMLVideoElement) => v.playbackRate), { timeout: 5000 }).toBeGreaterThan(1.05)
  await b.waitForTimeout(6000)
  expect(await gap(a, b)).toBeLessThan(g0 - 0.3)
  expect(await seeks(b), 'no jump: what was missed is played').toBe(0)
})

test('a jump made by hand is still shared at once', async ({ context }) => {
  test.setTimeout(120_000)
  const { pages: [a, b] } = await party(context, [{ name: 'Sam' }])
  await play(a, b)
  await byHand(b)
  await video(b).evaluate((v: HTMLVideoElement) => { v.currentTime = v.currentTime + 1.5 })
  await expect.poll(() => gap(a, b), { timeout: 5000 }).toBeLessThan(0.3)
  await byHand(a)
  await video(a).evaluate((v: HTMLVideoElement) => { v.currentTime = Math.max(0, v.currentTime - 2) })
  await expect.poll(() => gap(a, b), { timeout: 5000 }).toBeLessThan(0.3)
})
