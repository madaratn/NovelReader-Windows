// The Music section: stations composed on the device, the person's own files, liked pieces and
// playlists, and the small player that keeps the music going on every page.
import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { setup, open } from './helpers'
import { allProblems, SIZES } from '../layout-audit'

const DIR = 'tests/ui/fixtures/music/'
const ALL = ['01 first.mp3', '02 second.mp3', 'arabic.mp3', 'song.m4a', 'tune.flac', 'tune.ogg', 'Nina Simone - Sinnerman.wav', 'not-audio.mp3'].map(f => DIR + f)
const music = (page: Page, p = 'music', s: Record<string, string> = {}) => ({ storage: { mode: 'music', 'lastPage:music': p, ...s } })
const mini = (page: Page) => page.locator('.mu-mini')
const rows = (page: Page) => page.locator('.mu-page .mu-row')
const row = (page: Page, title: string) => rows(page).filter({ has: page.locator('.mu-t', { hasText: title }) })
// Errors of the page, and what the security policy of the app refused (the composer runs in a worker).
const watch = (page: Page) => { const errs: string[] = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error' || /Content Security Policy|Refused/.test(m.text())) errs.push(m.text()) }); return errs }
const add = async (page: Page, files = ALL) => { await page.locator('.mu-file').setInputFiles(files) }

test('a station: a piece is composed on this device, plays, and the next one follows', async ({ page }) => {
  const errs = watch(page)
  await open(page, music(page))
  const first = page.locator('.mu-st').first()
  await expect(first.locator('.mu-st-tag')).toHaveText('Suggested now')
  const name = (await first.locator('b').innerText()).trim()
  // What the card shows is what it is called; pressed = playing.
  await expect(first).toHaveAccessibleName(new RegExp('^Suggested now ' + name + ' \\S'))
  await expect(first).toHaveAttribute('aria-pressed', 'false')
  await first.click()
  // While it is composed, the small player says so; then it plays.
  await expect(mini(page)).toBeVisible()
  await expect(mini(page).getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  const title = (await mini(page).locator('.mu-mini-text b').innerText()).trim()
  expect(title.length).toBeGreaterThan(3)
  // The system's media controls (media keys, the media panel of Windows) show the piece.
  await expect.poll(() => page.evaluate(() => (navigator as any).mediaSession?.metadata?.title || '')).toBe(title)
  await expect.poll(() => page.evaluate(() => (navigator as any).mediaSession?.metadata?.artist || '')).toBe(name)
  // It really advances.
  await page.waitForTimeout(1500)
  await expect.poll(() => page.locator('.mu-mini-bar span').evaluate(e => parseFloat((e as HTMLElement).style.width) || 0)).toBeGreaterThan(0)
  // Next: another piece of the same station.
  await mini(page).getByRole('button', { name: 'Next piece' }).click()
  await expect(mini(page).locator('.mu-mini-text b')).not.toHaveText(title)
  await expect(mini(page).getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 30_000 })
  // The same button pauses the station.
  await first.click()
  await expect(mini(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  expect(errs).toEqual([])
})

test('when the composer cannot run in the background, the page composes the piece itself', async ({ page }) => {
  // A composer that never answers: after 4 s the page takes over.
  await page.addInitScript(() => { (window as any).__nrMusicWorker = class { onmessage: any; onerror: any; postMessage() {} terminate() {} } })
  await open(page, music(page))
  await page.locator('.mu-st').first().click()
  await expect(mini(page).getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 40_000 })
})

test('my music: files are added with their names, artists, albums and covers, found, and played in order', async ({ page }) => {
  test.setTimeout(90_000)
  const errs = watch(page)
  await open(page, music(page, 'musicLibrary'))
  await expect(page.getByRole('heading', { name: 'No music yet' })).toBeVisible()
  await add(page)
  await expect(rows(page)).toHaveCount(7, { timeout: 20_000 })
  await expect(page.locator('.mu-toast')).toHaveText('7 files added, cannot be played here: not-audio.mp3.')
  // What the files say about themselves: their tags (Arabic too, even saved the old way), or their name.
  await expect(row(page, 'First Light').locator('.mu-s')).toHaveText('The Testers, Test Album')
  await expect(row(page, 'تملي معاك').locator('.mu-s')).toHaveText('عمرو دياب')
  await expect(row(page, 'كيفك إنت').locator('.mu-s')).toHaveText('فيروز, كيفك إنت')
  await expect(row(page, 'Sinnerman').locator('.mu-s')).toHaveText('Nina Simone')
  await expect(row(page, 'Flac Tune').locator('.mu-s')).toHaveText('Lossless Band, Pure')
  // A cover read from the file.
  await expect.poll(() => row(page, 'First Light').locator('.mu-cov').evaluate(e => getComputedStyle(e).backgroundImage)).toMatch(/^url\("(blob|data):/)
  await expect(page.locator('.mu-foot')).toContainText('7 files on this device')
  // The same files again: nothing is added twice.
  await add(page, [DIR + '01 first.mp3', DIR + 'tune.ogg'])
  await expect(page.locator('.mu-toast')).toHaveText('2 already there.')
  await expect(rows(page)).toHaveCount(7)
  // Search
  await page.getByRole('searchbox', { name: 'Search your music' }).fill('testers')
  await expect(rows(page)).toHaveCount(2)
  await page.getByRole('searchbox', { name: 'Search your music' }).fill('zzz')
  await expect(page.locator('.mu-none')).toHaveText('Nothing matches “zzz”.')
  await page.getByRole('searchbox', { name: 'Search your music' }).fill('')
  // Sort
  await page.getByRole('combobox', { name: 'Sort' }).selectOption('title')
  await expect(rows(page).first().locator('.mu-t')).toHaveText('First Light')
  // Albums and artists
  await page.getByRole('tab', { name: 'Albums' }).click()
  await expect(page.locator('.mu-album')).toHaveCount(3)
  await page.locator('.mu-album', { hasText: 'Test Album' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Test Album')
  await expect(page.locator('.mu-head p')).toContainText('The Testers · 2 pieces')
  await expect(rows(page).locator('.mu-num')).toHaveText(['1', '2'])
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(mini(page).locator('.mu-mini-text b')).toHaveText('First Light')
  await expect(mini(page).getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await expect.poll(() => page.evaluate(() => (navigator as any).mediaSession?.metadata?.album || '')).toBe('Test Album')
  // At the end of the first piece (3 s), the second one starts by itself.
  await expect(mini(page).locator('.mu-mini-text b')).toHaveText(/^Second Wind/, { timeout: 10_000 })
  await expect(row(page, 'Second Wind')).toHaveClass(/\bcur\b/)
  // Back to My music with the app's back button.
  await page.locator('.backbtn').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My music')
  await page.getByRole('tab', { name: 'Artists' }).click()
  await expect(page.locator('.mu-page .mu-group .mu-t')).toHaveText(['Lossless Band', 'Nina Simone', 'Open Band', 'The Testers', 'عمرو دياب', 'فيروز'])
  // After a restart: the files are still there, and what played waits, paused, in the player.
  await page.reload()
  await page.getByRole('tab', { name: 'Titles' }).click()
  await expect(rows(page)).toHaveCount(7)
  await expect(mini(page).locator('.mu-mini-text b')).toHaveText(/^Second Wind/)
  await expect(mini(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  // Removing a file: it leaves the list; removing all, after a question.
  await row(page, 'Flac Tune').getByRole('button', { name: 'Actions for “Flac Tune”' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove from my music' }).click()
  await expect(page.getByRole('dialog', { name: 'Remove this piece?' })).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(rows(page)).toHaveCount(6)
  await page.getByRole('button', { name: 'Remove all files' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove all' }).click()
  await expect(page.getByRole('heading', { name: 'No music yet' })).toBeVisible()
  await expect(mini(page)).toHaveCount(0)
  expect(errs).toEqual([])
})

test('liked pieces and playlists: a station piece and files in one list, moved, renamed, deleted', async ({ page }) => {
  test.setTimeout(90_000)
  await open(page, music(page, 'musicLibrary'))
  await add(page, [DIR + '01 first.mp3', DIR + '02 second.mp3', DIR + 'tune.flac'])
  await expect(rows(page)).toHaveCount(3)
  // Liked
  await row(page, 'First Light').getByRole('button', { name: 'Like “First Light”' }).click()
  await expect(row(page, 'First Light').getByRole('button', { name: 'Remove “First Light” from Liked' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.mu-toast')).toHaveText('Added to Liked.')
  // A new playlist from the menu of a piece.
  await row(page, 'Flac Tune').getByRole('button', { name: 'Actions for “Flac Tune”' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Add to a playlist' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'New playlist' }).click()
  await expect(page.getByRole('textbox', { name: 'Playlist name' })).toBeFocused()
  await page.getByRole('textbox', { name: 'Playlist name' }).fill('Evening')
  await page.keyboard.press('Enter')
  await expect(page.locator('.mu-toast')).toHaveText('Added to “Evening”.')
  await row(page, 'Second Wind').getByRole('button', { name: /^Actions for/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Add to a playlist' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /^Evening/ }).click()
  // A piece of a station, from the player.
  await page.locator('.sidebar .nav-item', { hasText: 'Stations' }).click()
  await page.locator('.mu-st').first().click()
  await expect(mini(page).getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 30_000 })
  const piece = (await mini(page).locator('.mu-mini-text b').innerText()).trim()
  await mini(page).locator('.mu-mini-open').click()
  await page.getByRole('dialog', { name: 'Now playing' }).getByRole('button', { name: /^Actions for/ }).click()
  await page.getByRole('dialog', { name: piece }).getByRole('button', { name: 'Add to a playlist' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /^Evening/ }).click()
  await expect(page.locator('.mu-toast')).toHaveText('Added to “Evening”.')
  await page.getByRole('button', { name: 'Close the player' }).click()
  // The playlists page
  await page.locator('.sidebar .nav-item', { hasText: 'Playlists' }).click()
  await expect(page.locator('.mu-page .mu-group', { hasText: 'Liked' })).toContainText('1 piece')
  await expect(page.locator('.mu-page .mu-group', { hasText: 'Evening' })).toContainText('3 pieces')
  await page.locator('.mu-page .mu-group', { hasText: 'Evening' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Evening')
  await expect(rows(page).locator('.mu-t')).toHaveText(['Flac Tune', /^Second Wind/, piece])
  await expect(rows(page).nth(2).locator('.mu-s')).toContainText(/station · /)
  // Move the station piece up.
  await rows(page).nth(2).getByRole('button', { name: /^Actions for/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Move up' }).click()
  await expect(rows(page).locator('.mu-t')).toHaveText(['Flac Tune', piece, /^Second Wind/])
  // Rename, then delete.
  await page.getByRole('button', { name: 'Rename “Evening”' }).click()
  await page.getByRole('textbox', { name: 'Playlist name' }).fill('Late evening')
  await page.getByRole('dialog').getByRole('button', { name: 'Rename' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Late evening')
  // Kept after a restart.
  await page.reload()
  await page.locator('.mu-page .mu-group', { hasText: 'Late evening' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Late evening')
  await expect(rows(page)).toHaveCount(3)
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Playlists')
  await expect(page.locator('.mu-page .mu-group')).toHaveCount(1)
})

test('the player: keyboard, repeat, queue, sleep timer, and a video that starts pauses the music', async ({ page }) => {
  test.setTimeout(90_000)
  await open(page, music(page, 'musicLibrary'))
  await add(page, [DIR + '01 first.mp3', DIR + '02 second.mp3', DIR + 'tune.flac'])
  await expect(rows(page)).toHaveCount(3)
  await row(page, 'First Light').locator('.mu-row-main').click()
  await mini(page).getByRole('button', { name: 'Pause', exact: true }).click()
  await expect(mini(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  // The player window opens from the keyboard, takes the focus, and gives it back.
  await mini(page).locator('.mu-mini-open').focus()
  await page.keyboard.press('Enter')
  const np = page.getByRole('dialog', { name: 'Now playing' })
  await expect(np).toBeFocused()
  for (let i = 0; i < 14; i++) { await page.keyboard.press('Tab'); expect(await np.evaluate(d => d.contains(document.activeElement))).toBe(true) }
  await expect(np.locator('h2')).toHaveText('First Light')
  await expect(np.locator('.mu-np-ctx b')).toHaveText('My music')
  // Repeat: the whole queue, this piece, off.
  const rep = np.locator('.mu-np-ctl .mu-tog').last()
  await expect(rep).toHaveAccessibleName('Repeat off')
  await rep.click(); await expect(rep).toHaveAccessibleName('Repeat: the whole queue')
  await rep.click(); await expect(rep).toHaveAccessibleName('Repeat: this piece')
  await rep.click(); await expect(rep).toHaveAccessibleName('Repeat off')
  // The queue: what comes next, in order.
  await np.getByRole('button', { name: 'Queue' }).click()
  const q = page.getByRole('dialog', { name: 'Queue' })
  await expect(q).toBeFocused()
  await expect(q.locator('.mu-t')).toHaveText([/^Second Wind/, 'Flac Tune'])
  await page.keyboard.press('Escape')
  await expect(q).toHaveCount(0)
  await expect(np).toBeVisible()
  // Sleep timer: at the end of this piece the music fades out and pauses.
  await np.getByRole('button', { name: 'Sleep timer' }).click()
  await page.getByRole('dialog', { name: 'Sleep timer' }).getByRole('button', { name: 'At the end of this piece' }).click()
  await expect(np.getByRole('button', { name: 'Stops after this piece' })).toBeVisible()
  await np.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.locator('.mu-toast')).toHaveText('Sleep timer: the music is paused.', { timeout: 15_000 })
  await expect(np.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await expect(np.getByRole('button', { name: 'Sleep timer' })).toBeVisible()
  // Escape closes the window; the focus goes back to the button that opened it.
  await page.keyboard.press('Escape')
  await expect(np).toHaveCount(0)
  await expect(mini(page).locator('.mu-mini-open')).toBeFocused()
  // A video that starts with its sound pauses the music.
  await mini(page).getByRole('button', { name: 'Play', exact: true }).click()
  await expect(mini(page).getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await page.evaluate(async () => { const v = document.createElement('video'); v.src = '/fixtures/clip.webm'; v.muted = false; v.style.width = '10px'; document.body.append(v); await v.play() })
  await expect(page.locator('.mu-toast')).toHaveText('Music paused: a video started.')
  await expect(mini(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible()
})

test('Ctrl+5 opens Music, and the welcome guide can start a station', async ({ page }) => {
  await open(page, { onboarded: false })
  const guide = page.getByRole('dialog', { name: /Welcome/ })
  await expect(guide).toBeVisible()
  await guide.getByRole('button', { name: 'Next' }).click()
  await guide.getByRole('radio', { name: /^Music/ }).click()
  await guide.getByRole('button', { name: 'Next' }).click()
  await expect(guide).toContainText('Start a station: its music is composed on your device.')
  await guide.getByRole('button', { name: 'Start a station' }).click()
  await expect(guide).toHaveCount(0)
  await expect(mini(page)).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Stations')
  await expect(mini(page).getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 30_000 })
  await page.keyboard.press('Control+1')
  await expect(page.locator('.sidebar .mode-switch [aria-selected=true]')).toHaveText('Books')
  // The music goes on in the other sections.
  await expect(mini(page).getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await page.keyboard.press('Control+5')
  await expect(page.locator('.sidebar .mode-switch [aria-selected=true]')).toHaveText('Music')
})

for (const size of ['phone', 'window'] as const) {
  test(`at ${size} size, the player fits: on every page, in its window and in its menus`, async ({ page }) => {
    test.setTimeout(120_000)
    const vp = SIZES[size], phone = vp.width <= 600, min = phone ? 44 : 24
    await page.setViewportSize(vp)
    await setup(page, music(page, 'musicLibrary', { appTheme: 'light' }))
    await page.goto('/')
    const found: Record<string, string[]> = {}
    const check = async (where: string) => { await page.waitForTimeout(300); const p = await allProblems(page, min, { themes: true }); if (p.length) found[where] = p }
    await add(page)
    await expect(rows(page)).toHaveCount(7, { timeout: 20_000 })
    await page.waitForTimeout(3500) // the message about the import goes
    await row(page, 'Second Wind').locator('.mu-row-main').click()
    const bar = page.locator(phone ? '.mu-bar-phone' : '.mu-mini')
    await expect(bar.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
    await check('my music, playing')
    // The small player stays whole and within reach on the pages of the other sections.
    for (const [mode, p] of [['books', 'library'], ['anime', 'anime'], ['movies', 'movies']]) {
      await page.evaluate(([m, x]) => { localStorage.setItem('mode', m); localStorage.setItem('lastPage:' + m, x) }, [mode, p])
      await page.reload(); await page.locator('main').waitFor()
      await expect(bar).toBeVisible()
      const box = (await bar.boundingBox())!
      expect(box.height, mode).toBeGreaterThanOrEqual(phone ? 56 : 50)
      expect(box.y + box.height, mode).toBeLessThanOrEqual(vp.height)
      if (phone) { const nav = (await page.locator('.m-bottom').boundingBox())!; expect(box.y + box.height, mode).toBeLessThanOrEqual(nav.y + 1) }
      await check(mode + ', with the music')
    }
    await bar.locator('.mu-mini-open').click()
    const np = page.getByRole('dialog', { name: 'Now playing' })
    await expect(np).toBeVisible()
    // The whole window is on the screen, nothing to scroll to reach the buttons.
    expect(await np.evaluate(d => d.scrollHeight <= d.clientHeight + 1)).toBe(true)
    await check('the player')
    await np.getByRole('button', { name: 'Queue' }).click()
    await check('the queue')
    await page.keyboard.press('Escape')
    await np.getByRole('button', { name: /^Actions for/ }).click()
    await check('the menu of a piece')
    expect(found, JSON.stringify(found, null, 1)).toEqual({})
  })
}

// Accessibility (WCAG 2.2 up to AAA, as tests/ui/a11y.spec.ts) of what only shows with music: the
// lists of pieces, the small players, the player window and its menus, in both themes.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21a', 'wcag21aa', 'wcag21aaa', 'wcag22aa', 'best-practice']
async function axe(page: Page, where: string, found: string[]) {
  await page.waitForTimeout(300)
  let a = new AxeBuilder({ page }).options({ checks: { 'label-content-name-mismatch': { options: { pixelThreshold: 2, occurrenceThreshold: 1e9 } } } } as any).withTags(TAGS)
  if (await page.locator('[aria-modal="true"]').count()) a = a.include('[aria-modal="true"]')
  for (const v of (await a.analyze()).violations) found.push(where + ' :: ' + v.id + ' :: ' + v.nodes.slice(0, 4).map(n => n.target.join(' ') + (v.id.startsWith('color-contrast') ? ' ' + JSON.stringify(n.any[0]?.data || {}) : '')).join(' | '))
}
for (const [theme, phone] of [['dark', false], ['light', false], ['dark', true], ['light', true]] as const) {
  test(`accessibility (WCAG AAA), ${theme} theme${phone ? ', phone size' : ''}: the music with something playing`, async ({ page }) => {
    test.setTimeout(150_000)
    if (phone) await page.setViewportSize(SIZES.phone)
    await setup(page, music(page, 'musicLibrary', { appTheme: theme }))
    await page.goto('/')
    const found: string[] = []
    await add(page)
    await expect(rows(page)).toHaveCount(7, { timeout: 20_000 })
    await axe(page, 'my music', found)
    await page.getByRole('tab', { name: 'Albums' }).click(); await axe(page, 'albums', found)
    await page.getByRole('tab', { name: 'Artists' }).click(); await axe(page, 'artists', found)
    await page.getByRole('tab', { name: 'Albums' }).click()
    await page.locator('.mu-album', { hasText: 'Test Album' }).click()
    await page.getByRole('button', { name: 'Play', exact: true }).click()
    const bar = page.locator(phone ? '.mu-bar-phone' : '.mu-mini')
    await bar.getByRole('button', { name: 'Pause', exact: true }).click()
    await axe(page, 'an album, with the small player', found)
    await bar.locator('.mu-mini-open').click()
    const np = page.getByRole('dialog', { name: 'Now playing' })
    await axe(page, 'the player', found)
    await np.getByRole('button', { name: 'Queue' }).click(); await axe(page, 'the queue', found); await page.keyboard.press('Escape')
    await np.getByRole('button', { name: 'Sleep timer' }).click(); await axe(page, 'the sleep timer', found); await page.keyboard.press('Escape')
    await np.getByRole('button', { name: /^Actions for/ }).click(); await axe(page, 'the menu of a piece', found)
    await page.getByRole('dialog', { name: 'First Light' }).getByRole('button', { name: 'Add to a playlist' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'New playlist' }).click(); await axe(page, 'the name of a playlist', found)
    await page.getByRole('textbox', { name: 'Playlist name' }).fill('Evening'); await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Close the player' }).click()
    await page.evaluate(() => { localStorage.setItem('lastPage:music', 'musicLists') }); await page.reload()
    await page.locator('.mu-page .mu-group').first().waitFor(); await axe(page, 'playlists', found)
    await page.locator('.mu-page .mu-group', { hasText: 'Evening' }).click(); await axe(page, 'a playlist', found)
    await page.evaluate(() => { localStorage.setItem('lastPage:music', 'music') }); await page.reload()
    await page.locator('.mu-st').first().click()
    await expect(bar.getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 30_000 })
    await axe(page, 'stations, one playing', found)
    expect(found, found.join('\n')).toEqual([])
  })
}
