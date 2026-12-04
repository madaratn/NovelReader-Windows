// Music › Discover: radios (Radio Browser), tracks of independent artists (Audius) and concerts (the
// Internet Archive's Live Music Archive). The services are answered by tests/music-online-mock.ts;
// on the PC the audio comes through the app's relay (the fake bridge's mediaUrl, tests/ui/helpers.ts).
import { test, expect, type Page, type Request } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { open, setup } from './helpers'
import { mockMusicSources, RADIOS } from '../music-online-mock'
import { allProblems, SIZES } from '../layout-audit'

const discover = (s: Record<string, string> = {}) => ({ storage: { mode: 'music', 'lastPage:music': 'musicDiscover', ...s } })
const mini = (page: Page) => page.locator('.mu-mini')
const rows = (page: Page) => page.locator('.mu-page .mu-row')
const row = (page: Page, title: string) => rows(page).filter({ has: page.locator('.mu-t', { hasText: title }) })
const player = (page: Page) => page.getByRole('dialog', { name: 'Now playing' })
const sheet = (page: Page) => page.locator('.mu-sheet')
const media = (page: Page) => page.evaluate(() => ((window as any).__media || []) as string[])
const session = (page: Page) => page.evaluate(() => { const m = (navigator as any).mediaSession?.metadata; return m ? { title: m.title, artist: m.artist, album: m.album } : null })
// Errors of the page (a missing radio logo is not one: the page draws a cover instead).
const watch = (page: Page) => { const errs: string[] = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if ((m.type() === 'error' && !/Failed to load resource/.test(m.text())) || /Content Security Policy|Refused/.test(m.text())) errs.push(m.text()) }); return errs }
// The addresses the page asked a service for.
const asked = (page: Page, re: RegExp) => { const list: URL[] = []; page.on('request', (r: Request) => { if (re.test(r.url())) list.push(new URL(r.url())) }); return list }

test.describe('radios', () => {
  test.use({ timezoneId: 'Africa/Tunis' })

  test('the radios of the country first; one plays live, with its logo, website and no end; the choices are kept', async ({ page }) => {
    const errs = watch(page)
    const searches = asked(page, /\/json\/stations\/search/)
    await open(page, discover())
    await expect(page.getByRole('heading', { name: 'Discover', level: 1 })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'Radios' })).toHaveAttribute('aria-selected', 'true')
    // The time zone says Tunisia: its radios come first.
    await expect(page.getByRole('group', { name: 'Where' }).getByRole('button', { name: 'Tunisia' })).toHaveAttribute('aria-pressed', 'true')
    await expect(rows(page)).toHaveCount(2)
    expect(searches[0].searchParams.get('countrycode')).toBe('TN')
    expect(searches[0].searchParams.get('hidebroken')).toBe('true')
    // A radio this app cannot play (HLS) is not listed; the others say they are live.
    await expect(row(page, 'Radio Beta')).toHaveCount(0)
    await expect(row(page, 'Radio Alpha').locator('.mu-live-tag')).toHaveText('Live')
    await expect(row(page, 'Radio Alpha').locator('.mu-s')).toHaveText('Tunisia · Pop · News')
    // Its logo, whole on a light tile; a logo that does not load: a drawn cover.
    await expect(row(page, 'Radio Alpha').locator('.mu-cov')).toHaveClass(/mu-cov-logo/)
    await expect.poll(() => row(page, 'Radio Gamma').locator('.mu-cov').evaluate(e => getComputedStyle(e).backgroundImage)).toMatch(/^url\("(data|blob):/)
    await expect(row(page, 'Radio Gamma').locator('.mu-cov')).not.toHaveClass(/mu-cov-logo/)

    await row(page, 'Radio Alpha').locator('.mu-row-main').click()
    await expect(mini(page).getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 15_000 })
    await expect(mini(page).locator('.mu-mini-text b')).toHaveText('Radio Alpha')
    await expect(mini(page).locator('.mu-mini-text small')).toHaveText('Live · Tunisia')
    // The directory counted the listen and gave the address of the moment, played through the relay.
    expect(await media(page)).toContain('https://radio.test/now-00000000-0000-4000-8000-000000000001.mp3')
    await expect.poll(() => session(page)).toMatchObject({ title: 'Radio Alpha', artist: 'Tunisia' })
    // A radio has no length: no bar in the small player.
    await expect(page.locator('.mu-mini-bar span')).toHaveAttribute('style', /width: 0%/)

    // The player: live, nowhere to go to in it.
    await mini(page).locator('.mu-mini-open').click()
    await expect(player(page)).toBeVisible()
    await expect(player(page).locator('.mu-np-ctx b')).toHaveText('Radios')
    await expect(player(page).locator('.mu-live')).toHaveText('Live')
    await expect(player(page).getByRole('slider', { name: 'Position in the piece' })).toHaveCount(0)
    await expect(player(page).locator('.mu-np-facts')).toHaveText('MP3 · 128 kb/s')
    await expect(player(page).locator('.mu-times-live')).toHaveText(/^Listening for \d:\d\d$/)
    // Its menu: the radio's website. The sleep timer cannot wait for its end.
    await player(page).getByRole('button', { name: 'Actions for “Radio Alpha”' }).click()
    await expect(sheet(page).getByRole('link', { name: 'The radio\'s website' })).toHaveAttribute('href', 'https://radio.test/')
    await page.keyboard.press('Escape')
    await player(page).getByRole('button', { name: 'Sleep timer' }).click()
    await expect(sheet(page).getByRole('button', { name: 'In 15 minutes' })).toBeVisible()
    await expect(sheet(page).getByRole('button', { name: 'At the end of this piece' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Close the player' }).click()
    await expect(player(page)).toBeHidden()

    // Where and which kind.
    await page.getByRole('group', { name: 'Where' }).getByRole('button', { name: 'Whole world' }).click()
    await expect.poll(() => searches.length).toBe(2)
    expect(searches[1].searchParams.has('countrycode')).toBe(false)
    await page.getByRole('group', { name: 'Kind' }).getByRole('button', { name: 'Jazz' }).click()
    await expect.poll(() => searches.length).toBe(3)
    expect(searches[2].searchParams.get('tag')).toBe('jazz')
    // A name, once typing stops.
    await page.getByRole('searchbox', { name: 'Search a radio' }).pressSequentially('gamma', { delay: 40 })
    await expect.poll(() => searches.some(u => u.searchParams.get('name') === 'gamma')).toBe(true)
    expect(searches.filter(u => /^g?a?m?m?a?$/.test(u.searchParams.get('name') || '-') && u.searchParams.get('name')).length, 'one search, not one per letter').toBe(1)
    // A name is looked for in the whole world, of every kind.
    const named = searches.find(u => u.searchParams.get('name') === 'gamma')!
    expect(named.searchParams.has('countrycode') || named.searchParams.has('tag')).toBe(false)
    await expect(page.getByRole('heading', { name: 'Results' })).toBeVisible()
    await expect(page.getByRole('group', { name: 'Kind' })).toHaveCount(0)

    // After a restart: the same tab and choices.
    await page.reload()
    await expect(page.getByRole('group', { name: 'Where' }).getByRole('button', { name: 'Whole world' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('group', { name: 'Kind' }).getByRole('button', { name: 'Jazz' })).toHaveAttribute('aria-pressed', 'true')
    expect(errs).toEqual([])
  })

  test('a radio that does not answer says so, and the next one plays', async ({ page }) => {
    await open(page, discover())
    await mockMusicSources(page, { dead: /alpha|now-00000000-0000-4000-8000-000000000001/ })
    await row(page, 'Radio Alpha').locator('.mu-row-main').click()
    await expect(page.locator('.mu-toast')).toHaveText('“Radio Alpha” does not answer right now.')
    await expect(mini(page).locator('.mu-mini-text b')).toHaveText(/^Radio Gamma/, { timeout: 10_000 })
    await expect(mini(page).getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 15_000 })
  })

  test('a directory that does not answer: a clear message, and trying again works', async ({ page }) => {
    let down = true
    await open(page, discover())
    await mockMusicSources(page, { radios: () => down ? 'fail' : RADIOS })
    await page.reload()
    await expect(page.getByRole('alert')).toContainText('The source does not answer. Check the connection, then try again.', { timeout: 20_000 })
    down = false
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(rows(page)).toHaveCount(2)
  })
})

test('Audius: trending by genre, a search, a track that plays with its artist, liked and played again after a restart', async ({ page }) => {
  const errs = watch(page)
  const calls = asked(page, /^https:\/\/api\.audius\.co\/v1\/tracks\/(trending|search)/)
  await open(page, discover())
  await page.getByRole('tab', { name: 'Audius' }).click()
  await expect(page.getByRole('heading', { name: 'Trending this week' })).toBeVisible()
  await expect(rows(page)).toHaveCount(2)
  // Kept for members: not listed.
  await expect(row(page, 'Members Only')).toHaveCount(0)
  await expect(row(page, 'Night Drive').locator('.mu-s')).toHaveText('Some Artist · Electronic')
  await expect(row(page, 'Night Drive').locator('.mu-dur')).toHaveText('3:34')
  expect(calls[0].searchParams.get('app_name')).toBe('NovelReader')
  expect(calls[0].searchParams.get('time')).toBe('week')
  await page.getByRole('group', { name: 'Kind' }).getByRole('button', { name: 'Electronic' }).click()
  await expect.poll(() => calls.some(u => u.searchParams.get('genre') === 'Electronic')).toBe(true)
  await page.getByRole('searchbox', { name: 'Search Audius' }).fill('night')
  await expect(page.getByRole('heading', { name: 'Results' })).toBeVisible()
  await expect.poll(() => calls.some(u => u.pathname.endsWith('/search') && u.searchParams.get('query') === 'night' && u.searchParams.get('app_name') === 'NovelReader')).toBe(true)

  await row(page, 'Night Drive').locator('.mu-row-main').click()
  await expect(mini(page).getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(mini(page).locator('.mu-mini-text small')).toHaveText('Some Artist')
  expect(await media(page)).toContain('https://api.audius.co/v1/tracks/D7KyD/stream?app_name=NovelReader')
  await expect.poll(() => session(page)).toMatchObject({ title: 'Night Drive', artist: 'Some Artist' })
  // A track has a length: the bar moves.
  await expect.poll(() => page.locator('.mu-mini-bar span').evaluate(e => parseFloat((e as HTMLElement).style.width) || 0)).toBeGreaterThan(0)
  // Its page on Audius.
  await row(page, 'Night Drive').getByRole('button', { name: 'Actions for “Night Drive”' }).click()
  await expect(sheet(page).getByRole('link', { name: 'Open on Audius' })).toHaveAttribute('href', 'https://audius.co/someartist/night-drive')
  await page.keyboard.press('Escape')
  await row(page, 'Night Drive').getByRole('button', { name: 'Like “Night Drive”' }).click()
  await page.waitForTimeout(600)

  // After a restart: the piece is still known, in the player and in Liked.
  await page.reload()
  await expect(mini(page).locator('.mu-mini-text b')).toHaveText('Night Drive')
  await page.locator('.sidebar .nav-item', { hasText: 'Playlists' }).click()
  await expect(page.locator('.mu-page .mu-group', { hasText: 'Liked' })).toContainText('1 piece')
  await page.locator('.mu-page .mu-group', { hasText: 'Liked' }).click()
  await expect(row(page, 'Night Drive').locator('.mu-s')).toHaveText('Some Artist · Electronic')
  await page.evaluate(() => { (window as any).__media = [] })
  await row(page, 'Night Drive').locator('.mu-row-main').click()
  await expect(mini(page).getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 15_000 })
  expect(await media(page)).toContain('https://api.audius.co/v1/tracks/D7KyD/stream?app_name=NovelReader')
  expect(errs).toEqual([])
})

test('concerts: found, opened with their pieces in order, played; the recording\'s page is linked', async ({ page }) => {
  const errs = watch(page)
  const searches = asked(page, /^https:\/\/archive\.org\/advancedsearch\.php/)
  await open(page, discover({ 'music:src': 'ia' }))
  await expect(page.getByRole('tab', { name: 'Concerts' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('heading', { name: 'Most listened to' })).toBeVisible()
  await expect(page.locator('.mu-page .mu-group')).toHaveCount(2)
  expect(searches[0].searchParams.get('q')).toBe('collection:etree AND mediatype:etree')
  await page.getByRole('searchbox', { name: 'Search a concert' }).fill('band 1990')
  await expect.poll(() => searches.some(u => u.searchParams.get('q') === 'collection:etree AND mediatype:etree AND (band 1990)')).toBe(true)

  await page.locator('.mu-page .mu-group', { hasText: 'The Band' }).click()
  await expect(page.getByRole('heading', { name: 'The Band', level: 1 })).toBeVisible()
  await expect(page.locator('.mu-head p')).toContainText('1990-06-01 · The Hall')
  await expect(page.locator('.mu-head p')).toContainText('2 pieces · 7 min')
  await expect(rows(page).locator('.mu-t')).toHaveText(['First Song', 'Second Song'])
  await expect(page.getByRole('link', { name: 'Open on archive.org' })).toHaveAttribute('href', 'https://archive.org/details/band1990-06-01.sbd')

  await page.locator('.mu-head').getByRole('button', { name: 'Play', exact: true }).click()
  await expect(mini(page).getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(mini(page).locator('.mu-mini-text b')).toHaveText('First Song')
  expect(await media(page)).toContain('https://archive.org/download/band1990-06-01.sbd/band1990d1t01.mp3')
  await expect.poll(() => session(page)).toMatchObject({ title: 'First Song', artist: 'The Band' })
  await mini(page).locator('.mu-mini-open').click()
  await expect(player(page).locator('.mu-np-ctx b')).toHaveText('The Band')
  await expect(player(page).locator('.mu-np-facts')).toHaveText('The Hall · 1990-06-01 · Internet Archive')
  await expect(player(page).getByRole('slider', { name: 'Position in the piece' })).toBeVisible()

  // From the player, back to the concert; then back to Discover.
  await page.getByRole('button', { name: 'Close the player' }).click()
  await page.getByRole('button', { name: '← Discover' }).click()
  await expect(page.getByRole('tab', { name: 'Concerts' })).toHaveAttribute('aria-selected', 'true')
  await mini(page).locator('.mu-mini-open').click()
  await player(page).getByRole('button', { name: 'Actions for “First Song”' }).click()
  await sheet(page).getByRole('button', { name: 'Go to the concert' }).click()
  await expect(page.getByRole('heading', { name: 'The Band', level: 1 })).toBeVisible()
  await expect(player(page)).toBeHidden()
  expect(errs).toEqual([])
})

test.describe('in French', () => {
  // (The time zone gives the country of the first radios: France here.)
  test.use({ timezoneId: 'Europe/Paris' })
  test('Discover in French', async ({ page }) => {
    await open(page, { ...discover(), lang: 'fr' })
    await expect(page.getByRole('heading', { name: 'Découvrir', level: 1 })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'Radios' })).toBeVisible()
    await expect(page.getByRole('group', { name: 'Où' }).getByRole('button', { name: 'France' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('group', { name: 'Où' }).getByRole('button', { name: 'Monde entier' })).toBeVisible()
    await expect(row(page, 'Radio Alpha').locator('.mu-live-tag')).toHaveText('En direct')
    await page.getByRole('tab', { name: 'Concerts' }).click()
    await expect(page.getByRole('heading', { name: 'Les plus écoutés' })).toBeVisible()
  })
})

// Where the time zone names no country (UTC): no choice of place, the radios of the whole world.
test.describe('no country', () => {
  test.use({ timezoneId: 'UTC' })
  test('Discover with a time zone that names no country: the radios of the whole world', async ({ page }) => {
    const searches = asked(page, /\/json\/stations\/search/)
    await open(page, discover())
    await expect(rows(page)).toHaveCount(2)
    await expect(page.getByRole('group', { name: 'Where' })).toHaveCount(0)
    await expect(page.getByRole('group', { name: 'Kind' })).toBeVisible()
    expect(searches[0].searchParams.has('countrycode')).toBe(false)
  })
})

// What only shows with the online sources (the tabs and chips, a live radio in the player, its menu,
// a concert, a source that does not answer): WCAG 2.2 up to AAA, and nothing too small or cut.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21a', 'wcag21aa', 'wcag21aaa', 'wcag22aa', 'best-practice']
test.describe('accessibility', () => {
  // (With a country: the choice of place is checked too.)
  test.use({ timezoneId: 'Africa/Tunis' })
  for (const [theme, size] of [['dark', 'window'], ['light', 'window'], ['dark', 'phone'], ['light', 'smallPhone']] as const) {
    test(`accessibility (WCAG AAA) and fit, ${theme} theme, ${size} size: Discover, a live radio, a concert`, async ({ page }) => {
      test.setTimeout(120_000)
      const vp = SIZES[size], phone = vp.width <= 600
      await page.setViewportSize(vp)
      await setup(page, discover({ appTheme: theme }))
      await page.goto('/')
      const found: string[] = []
      const check = async (where: string) => {
        await page.waitForTimeout(350)
        let a = new AxeBuilder({ page }).options({ checks: { 'label-content-name-mismatch': { options: { pixelThreshold: 2, occurrenceThreshold: 1e9 } } } } as any).withTags(TAGS)
        if (await page.locator('[aria-modal="true"]').count()) a = a.include('[aria-modal="true"]')
        for (const v of (await a.analyze()).violations) found.push(where + ' :: ' + v.id + ' :: ' + v.nodes.slice(0, 4).map(n => n.target.join(' ') + (v.id.startsWith('color-contrast') ? ' ' + JSON.stringify(n.any[0]?.data || {}) : '')).join(' | '))
        for (const x of await allProblems(page, phone ? 44 : 24, { themes: true })) found.push(where + ' :: ' + x)
      }
      await expect(rows(page)).toHaveCount(2)
      await check('radios')
      await row(page, 'Radio Alpha').locator('.mu-row-main').click()
      const bar = page.locator(phone ? '.mu-bar-phone' : '.mu-mini')
      await expect(bar.getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 15_000 })
      await check('radios, one playing')
      await bar.locator('.mu-mini-open').click()
      await expect(player(page).locator('.mu-live')).toBeVisible()
      expect(await player(page).evaluate(d => d.scrollHeight <= d.clientHeight + 1), 'the whole player on the screen').toBe(true)
      await check('the player, a live radio')
      await player(page).getByRole('button', { name: 'Actions for “Radio Alpha”' }).click()
      await check('the menu of a radio')
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'Close the player' }).click()
      await bar.getByRole('button', { name: 'Pause', exact: true }).click()
      await page.getByRole('tab', { name: 'Audius' }).click()
      await expect(rows(page)).toHaveCount(2)
      await check('Audius')
      await page.getByRole('tab', { name: 'Concerts' }).click()
      await expect(page.locator('.mu-page .mu-group')).toHaveCount(2)
      await check('concerts')
      await page.locator('.mu-page .mu-group', { hasText: 'The Band' }).click()
      await expect(rows(page)).toHaveCount(2)
      await check('a concert')
      await page.getByRole('button', { name: '← Discover' }).click()
      await mockMusicSources(page, { shows: 'fail' as any })
      await page.getByRole('searchbox', { name: 'Search a concert' }).fill('nothing')
      await expect(page.getByRole('alert')).toBeVisible({ timeout: 20_000 })
      await check('a source that does not answer')
      expect(found, JSON.stringify(found, null, 1)).toEqual([])
    })
  }
})
