// Starts the packaged video engine in the permission box, the way NovelReader does
// (electron/engine-box.cjs), and checks that it answers. Runs in the Windows job once the
// installer is built, on release/win-unpacked: the bundled Java 21, the engine's jar and the
// policy where the app looks for them, a data folder with a space and an accent.
// Usage: node scripts/engine-box-smoke.cjs [resources folder]
const fs = require('fs'), os = require('os'), path = require('path'), { spawn, spawnSync } = require('child_process')
const { createEngineBox } = require('../electron/engine-box.cjs')

const res = path.resolve(process.argv[2] || 'release/win-unpacked/resources')
const engine = path.join(res, 'engine')
const jar = path.join(engine, 'miwayomi-all.jar'), policy = path.join(engine, 'engine-sandbox.policy')
const java = path.join(engine, 'jre', 'bin', process.platform === 'win32' ? 'java.exe' : 'java')
const root = path.join(os.tmpdir(), 'NR engine box Bén ' + process.pid), data = path.join(root, 'miwayomi')
const PORT = 4599, base = 'http://127.0.0.1:' + PORT
const sleep = ms => new Promise(r => setTimeout(r, ms))

function lines(stream, onLine) {
  let rest = ''
  stream.setEncoding('utf8')
  stream.on('data', d => { rest += d; let i; while ((i = rest.indexOf('\n')) >= 0) { const l = rest.slice(0, i).replace(/\r$/, ''); rest = rest.slice(i + 1); if (l) onLine(l) } })
}

async function main() {
  for (const f of [jar, policy, java]) if (!fs.existsSync(f)) throw new Error('missing ' + f)
  fs.mkdirSync(data, { recursive: true })
  const box = createEngineBox({ file: path.join(root, 'engine-box.json'), policy })
  const s = box.start({ jar, data })
  if (!s.boxed) throw new Error('the box was not applied')
  const p = spawn(java, [...s.args, '-jar', jar, '--host', '127.0.0.1', '--port', String(PORT), '--no-open', '--data', data], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  const out = []
  lines(p.stdout, l => out.push(l))
  lines(p.stderr, l => { if (!box.line(l)) out.push(l) })
  let exited = null
  p.on('exit', (code, signal) => { exited = { code, signal } })
  try {
    const until = Date.now() + 150000
    for (;;) {
      if (exited) throw new Error('the engine stopped in the box: ' + JSON.stringify(exited) + '\n' + out.slice(-40).join('\n'))
      try { const r = await fetch(base + '/api/v1/health'); if (r.ok) { box.answered(); break } } catch {}
      if (Date.now() > until) throw new Error('no answer within 150 s\n' + out.slice(-40).join('\n'))
      await sleep(1000)
    }
    const installed = await (await fetch(base + '/api/v1/extensions/installed')).json()
    const sources = await (await fetch(base + '/api/v1/sources')).json()
    const st = box.status()
    console.log('ok   the engine answers in the box (data: ' + data + ')')
    const short = x => JSON.stringify(x).slice(0, 80)
    console.log('ok   /extensions/installed: ' + short(installed) + ' · /sources: ' + short(sources))
    if (!out.some(l => /A command line option has enabled the Security Manager/.test(l))) throw new Error('Java did not say that the Security Manager is on:\n' + out.slice(0, 20).join('\n'))
    console.log('ok   Java runs with the Security Manager')
    // The engine's own code is never refused (its jar has every right); anything else is listed.
    const own = path.basename(jar, '.jar'), show = r => r.count + '× ' + r.right + ' · ' + (r.at || '-') + ' · ' + (r.ext || '-')
    const mine = st.refusals.filter(r => r.ext === own)
    if (mine.length) throw new Error('the engine itself was refused:\n' + mine.map(show).join('\n'))
    console.log('ok   nothing of the engine itself refused' + (st.refusals.length ? '; other refusals: ' + st.refusals.map(show).join(' | ') : ''))
  } finally {
    if (!exited) {
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true })
      else p.kill()
      for (let i = 0; i < 50 && !exited; i++) await sleep(100)
    }
    try { fs.rmSync(root, { recursive: true, force: true }) } catch {}
  }
}

main().then(() => process.exit(0), e => { console.log('FAIL ' + (e && e.message || e)); process.exit(1) })
