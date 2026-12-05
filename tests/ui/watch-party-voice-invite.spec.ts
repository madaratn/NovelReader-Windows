// The voice channel is joined by each person (watch-party.tsx voiceNews, party-ui.tsx): when
// Ali talks alone in it, Salma heard nothing and Ali thought his microphone was broken (0.66).
// Now the others read who joined and are invited; the one alone is told the others must join.
import { test, expect } from '@playwright/test'
import { pc, start, join, series } from './party-helpers'

test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } })

test('the voice channel: the others read who joined and are invited; the one alone is told', async ({ context }) => {
  test.setTimeout(90_000)
  const a = await pc(context, [series(1, 'Lanterns')])
  const code = await start(a)
  const b = await pc(context, [], { sources: [] })
  await join(b, 'Salma', code)
  await expect(a.locator('.wp-member')).toHaveCount(2)
  await expect(b.locator('.wp-voice-invite')).toHaveCount(0)
  await a.getByRole('button', { name: /Join the voice channel/ }).click()
  // Ali alone in the channel: told why nobody hears him.
  await expect(a.locator('.wp-voice-alone')).toHaveText('Nobody else is in the voice channel yet: to hear you, the others tap “Voice chat” too.')
  // Salma reads it, and is invited.
  await expect(b.locator('.wp-chat')).toContainText('Ali joined the voice channel.')
  const invite = b.locator('.wp-voice-invite')
  await expect(invite).toContainText('Ali is in the voice channel. Join it to hear them and talk.')
  await invite.getByRole('button', { name: 'Join Ali' }).click()
  await expect(invite).toHaveCount(0)
  await expect(a.locator('.wp-voice-alone')).toHaveCount(0)
  await expect(a.locator('.wp-chat')).toContainText('Salma joined the voice channel.')
  // Salma hangs up: Ali reads it and is alone again.
  await b.getByRole('button', { name: /Leave the voice channel/ }).click()
  await expect(a.locator('.wp-chat')).toContainText('Salma left the voice channel.')
  await expect(a.locator('.wp-voice-alone')).toBeVisible()
  await expect(b.locator('.wp-voice-invite')).toContainText('Ali is in the voice channel.')
})
