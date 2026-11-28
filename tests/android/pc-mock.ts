// The PC on the home Wi-Fi as a phone sees it (electron/engine-share.cjs): sealed messages to
// POST /p/<id> (electron/pc-link-crypto.cjs), and an iPhone's videos at /e/<stream token>/.
// @ts-ignore - plain CommonJS helper
import link from '../../electron/pc-link-crypto.cjs'
import type { Route } from '@playwright/test'

export function sealedPc(code: string, answer: (op: string, data: any) => any) {
  const keys = link.linkKeys(code)
  const seen: any[] = []
  /** Answers a sealed message to /p/<id>; false for any other address. */
  async function handle(route: Route): Promise<boolean> {
    const u = new URL(route.request().url())
    if (u.pathname !== '/p/' + keys.id) return false
    let msg: any
    try { msg = link.unseal(keys, route.request().postData() || '', 'nr1:req') } catch { await route.fulfill({ status: 404, body: '' }); return true }
    seen.push(msg)
    let out: any
    try { out = { ok: true, data: await answer(msg.op, msg.data) } } catch (e: any) { out = { ok: false, error: String(e?.message || e) } }
    await route.fulfill({ status: 200, contentType: 'text/plain', headers: { 'Access-Control-Allow-Origin': '*' }, body: link.seal(keys, out, 'nr1:res:' + msg.nonce) })
    return true
  }
  return { keys, handle, seen, stream: '/e/' + keys.stream }
}
