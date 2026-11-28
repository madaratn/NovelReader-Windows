// The PC on the home Wi-Fi as a phone sees it (electron/engine-share.cjs): sealed messages to
// POST /p/<id> (electron/pc-link-crypto.cjs), and an iPhone's videos at /e/<stream token>/.
// @ts-ignore - plain CommonJS helper
import link from '../../electron/pc-link-crypto.cjs'
import type { Route } from '@playwright/test'

export function sealedPc(code: string, answer: (op: string, data: any) => any) {
  const keys = link.linkKeys(code)
  const seen: any[] = []
  const done = new Set<string>()
  /** A sealed message as the PC answers it, whichever way it came ({status: 404} when it does not open). */
  async function reply(body: string): Promise<{ status: number, body: string }> {
    let msg: any
    try { msg = link.unseal(keys, body, 'nr1:req') } catch { return { status: 404, body: '' } }
    let out: any
    // (Sent both ways at once, home Wi-Fi and internet: done once, like the PC does.)
    if (done.has(msg.nonce)) out = { ok: false, error: 'Already received.' }
    else {
      done.add(msg.nonce); seen.push(msg)
      try { out = { ok: true, data: await answer(msg.op, msg.data) } } catch (e: any) { out = { ok: false, error: String(e?.message || e) } }
    }
    return { status: 200, body: link.seal(keys, out, 'nr1:res:' + msg.nonce) }
  }
  /** Answers a sealed message to /p/<id>; false for any other address. */
  async function handle(route: Route): Promise<boolean> {
    const u = new URL(route.request().url())
    if (u.pathname !== '/p/' + keys.id) return false
    const r = await reply(route.request().postData() || '')
    await route.fulfill(r.status === 200 ? { status: 200, contentType: 'text/plain', headers: { 'Access-Control-Allow-Origin': '*' }, body: r.body } : { status: 404, body: '' })
    return true
  }
  return { keys, handle, reply, seen, stream: '/e/' + keys.stream, peer: 'novelreader-link-' + keys.id }
}
