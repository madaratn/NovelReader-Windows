// The party stays when someone looks elsewhere (0.80): the film goes on in a small window while
// they are on another page (Settings…), in step with the group, and its page brings it back as it
// was (the same video, not loaded again). Closed, or left for another title, the party goes on:
// a bar at the top of every page takes them back to the group's film, where the group is. Nobody
// is pulled back to the film page any more while they look at something else.
import { test, expect, type Page } from '@playwright/test'
import { party, play, video, gap, byHand, pc, series, start, join } from './party-helpers'

const settings = (p: Page) => p.locator('.sidebar .nav-item.subtle').last().click()
const mini = (p: Page) => p.locator('.media-detail-page.party-mini')
const back = (p: Page) => p.locator('.party-return')

test('a guest who opens Settings keeps the film in a small window, in step; its page brings it back as it was', async ({ context }) => {
  test.setTimeout(120_000)
  const { pages: [a, b] } = await party(context, [{ name: 'Sam' }])
  await play(a, b)
  await video(b).evaluate((v: any) => { v.__same = 1 })
  await settings(b)
  await expect(b.locator('.settings-tabs')).toBeVisible()
  await expect(mini(b)).toBeVisible()
  await expect(mini(b).locator('.party-mini-bar')).toContainText('Lanterns · S1 E1')
  // Several reports of the group later, still in Settings (it used to be taken back to the film page).
  await b.waitForTimeout(7000)
  await expect(b.locator('.settings-tabs')).toBeVisible()
  await expect(back(b)).toHaveCount(0)
  // The small window plays with the group.
  expect(await video(b).evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true)
  expect(await gap(a, b)).toBeLessThan(1)
  // A pause by the host reaches it.
  await byHand(a); await video(a).evaluate((v: HTMLVideoElement) => v.pause())
  await expect.poll(() => video(b).evaluate((v: HTMLVideoElement) => v.paused), { timeout: 10_000 }).toBe(true)
  // Back to its page: the same video, where it was, not loaded again.
  await mini(b).getByRole('button', { name: 'Back to the film' }).first().click()
  await expect(mini(b)).toHaveCount(0)
  await expect(b.locator('.settings-tabs')).toHaveCount(0)
  await expect(b.locator('.media-player-top h2')).toContainText('S1 E1')
  expect(await video(b).evaluate((v: any) => v.__same)).toBe(1)
  expect(await gap(a, b)).toBeLessThan(0.5)
})

test('the host who opens Settings: the film goes on in the small window and still leads the group', async ({ context }) => {
  test.setTimeout(120_000)
  const { pages: [a, b] } = await party(context, [{ name: 'Sam' }])
  await play(a, b)
  await settings(a)
  await expect(mini(a)).toBeVisible()
  await a.waitForTimeout(6000)
  await expect(a.locator('.settings-tabs')).toBeVisible()
  expect(await video(a).evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true)
  expect(await gap(a, b)).toBeLessThan(1)
  // A seek from the guest reaches the small window.
  await byHand(b); await video(b).evaluate((v: HTMLVideoElement) => { v.currentTime = Math.max(0, v.currentTime - 2) })
  await a.waitForTimeout(2500)
  expect(await gap(a, b)).toBeLessThan(1)
  // Into the books, and back: the film's page in its own section again.
  await a.getByRole('tab', { name: 'Books' }).click()
  await expect(mini(a)).toBeVisible()
  await mini(a).getByRole('button', { name: 'Back to the film' }).first().click()
  await expect(a.getByRole('tab', { name: 'Series' })).toHaveAttribute('aria-selected', 'true')
  await expect(a.locator('.media-player-top h2')).toContainText('S1 E1')
  await expect(mini(a)).toHaveCount(0)
})

test('the next episode for the group plays in the small window, without taking the guest away from Settings', async ({ context }) => {
  test.setTimeout(120_000)
  const { pages: [a, b] } = await party(context, [{ name: 'Sam' }])
  await play(a, b)
  await settings(b)
  await expect(mini(b)).toBeVisible()
  await a.locator('.episodecell').nth(1).locator('.episodecard').click()
  await expect(mini(b).locator('.party-mini-bar')).toContainText('S1 E2', { timeout: 15_000 })
  await expect.poll(() => video(b).evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 15_000 }).toBeGreaterThan(2)
  await expect(b.locator('.settings-tabs')).toBeVisible()
  await expect.poll(() => gap(a, b), { timeout: 15_000 }).toBeLessThan(1)
})

test('closing the small window keeps the party: the bar at the top brings the film back where the group is', async ({ context }) => {
  test.setTimeout(120_000)
  const { pages: [a, b] } = await party(context, [{ name: 'Sam' }])
  await play(a, b)
  await settings(b)
  await expect(mini(b)).toBeVisible()
  await mini(b).getByRole('button', { name: 'Close the small player' }).click()
  await expect(mini(b)).toHaveCount(0)
  await expect(video(b)).toHaveCount(0)
  await expect(back(b)).toBeVisible()
  await expect(back(b)).toContainText('Lanterns · S1 E1')
  await expect(back(b)).toContainText('The group is watching · Ali')
  // The group goes on; nobody takes this window back.
  await b.waitForTimeout(7000)
  await expect(b.locator('.settings-tabs')).toBeVisible()
  await expect(a.locator('.wp-person', { hasText: 'Sam' }).locator('.wp-status')).toHaveText('No video open', { timeout: 10_000 })
  await back(b).getByRole('button', { name: 'Back to the film' }).click()
  await expect(b.locator('.media-player-top h2')).toContainText('S1 E1', { timeout: 15_000 })
  await expect.poll(() => video(b).evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 15_000 }).toBeGreaterThan(2)
  await expect.poll(() => gap(a, b), { timeout: 15_000 }).toBeLessThan(1)
  await expect(back(b)).toHaveCount(0)
})

test('another title opened during the party stops the film here; the bar takes the person back to the group', async ({ context }) => {
  test.setTimeout(120_000)
  const a = await pc(context, [series(1, 'Lanterns'), series(2, 'Harbor')])
  const code = await start(a)
  const b = await pc(context, [])
  await join(b, 'Sam', code)
  await expect(a.locator('.wp-member')).toHaveCount(2)
  await play(a, b)
  // The host looks at another title of the library.
  await a.locator('.sidebar .nav-item').filter({ hasText: /Library/ }).first().click()
  await expect(mini(a)).toBeVisible()
  // (What the small window covers can be scrolled above it.)
  const harbor = a.locator('.libcard', { hasText: 'Harbor' })
  await harbor.evaluate(e => e.scrollIntoView({ block: 'start' }))
  await harbor.getByRole('button', { name: 'Show episodes' }).click()
  // (Harbor's page, without a film: the test engine gives every title the same name.)
  await expect(a.locator('.media-hero .primary')).toContainText('Ep. 1')
  await expect(mini(a)).toHaveCount(0)
  await expect(video(a)).toHaveCount(0)
  await expect(back(a)).toContainText('Lanterns · S1 E1')
  // The guest goes on playing; the host stays on Harbor's page.
  await a.waitForTimeout(6000)
  await expect(video(a)).toHaveCount(0)
  await expect(back(a)).toBeVisible()
  expect(await video(b).evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true)
  await back(a).getByRole('button', { name: 'Back to the film' }).click()
  await expect(a.locator('.media-player-top h2')).toContainText('S1 E1', { timeout: 15_000 })
  await expect.poll(() => gap(a, b), { timeout: 15_000 }).toBeLessThan(1)
})
