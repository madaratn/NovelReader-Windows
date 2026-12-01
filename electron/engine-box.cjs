// The permission box of the video engine on the PC. Video sources are code from the
// repositories the person added, and they run inside the engine (Java). In the box (Java's
// Security Manager with scripts/engine-sandbox.policy, shipped as engine/engine-sandbox.policy)
// a source keeps the internet, its own folder and the temporary folder; it cannot read the
// person's files or start programs. The engine itself keeps every right.
// - On by default; the switch in Settings › Video turns it off (engine-box.json: {"off":true}).
// - If the engine stops before it ever answered in the box, the next start goes without it
//   until NovelReader starts again, and the window is told (onChange).
// - Java writes down every refusal (java.security.debug, failures only, ~60 lines each): they
//   are counted here by right, first code outside Java and extension, for the problem report,
//   and kept out of the engine's log.
// It needs Java 21: Java 24 removed the Security Manager (JEP 486).
const fs = require('fs')

// (A code base filter that matches nothing keeps Java's debug output to the refusals.)
const DEBUG = '-Djava.security.debug=access:failure,codebase=file:/nowhere/'
const MAX_KINDS = 60

function createEngineBox({ file, policy, log = () => {}, now = Date.now, onChange = () => {} }) {
  let fellBack = null // {at, exit, lines}: this run of NovelReader starts the engine without the box
  let run = null      // the engine's current start: {id, boxed, answered}
  let seq = 0
  const refusals = new Map()
  let cur = null, state = '' // the refusal being read: 'stack', then 'domain'

  const policyFile = () => (typeof policy === 'function' ? policy() : policy)
  function off() { try { return JSON.parse(fs.readFileSync(file, 'utf8')).off === true } catch { return false } }
  function available() { try { return fs.statSync(policyFile()).isFile() } catch { return false } }

  // A new start of the engine: the Java options to put before -jar ([] without the box).
  function start({ jar, data }) {
    const boxed = !off() && !fellBack && available()
    run = { id: ++seq, boxed, answered: false }
    const args = boxed ? ['-Djava.security.manager', '-Djava.security.policy=' + policyFile(), '-Dnr.engine.jar=' + jar, '-Dnr.data=' + data, DEBUG] : []
    return { id: run.id, boxed, args }
  }
  // The engine answered a request (any HTTP answer).
  function answered() { if (run) run.answered = true }
  // Stopped on purpose (closing, switching the box): not a failure of the box.
  function forget() { run = null }
  // The engine's process exited. `lines`: its last lines of error output, an array that may
  // still fill (the output closes after the exit), read when the reason is shown.
  function exited(id, { code, signal, lines = [] } = {}) {
    if (!run || run.id !== id) return
    const r = run
    run = null
    if (!r.boxed || r.answered) return
    fellBack = { at: now(), exit: code ?? signal, lines }
    log('the engine stopped before it answered in the box (exit ' + fellBack.exit + '); it starts without it until NovelReader restarts')
    onChange(status())
  }
  function why(f) {
    const last = f.lines.filter(Boolean).slice(-3).join(' | ').slice(0, 400)
    return 'exit ' + f.exit + (last ? ': ' + last : '')
  }

  function finish() {
    if (cur) {
      const key = cur.right + '|' + cur.at + '|' + cur.ext
      const known = refusals.get(key)
      if (known) { known.count++; known.last = now() } else if (refusals.size < MAX_KINDS) refusals.set(key, { ...cur, count: 1, last: now() })
    }
    cur = null
    state = ''
  }
  // A line of the engine's error output: true when it belongs to a refusal (kept here, not logged).
  //   access: access denied ("java.io.FilePermission" "/tmp" "read")
  //   java.lang.Exception: Stack trace
  //   \tat java.base/java.io.File.isDirectory(File.java:862)     (Java's own code: has a module/)
  //   \tat okio.internal.ResourceFileSystem.toJarRoot(…)          (the first code outside Java)
  //   access: domain that failed ProtectionDomain  (file:/…/extensions/aniyomi-en.wcofun-v14.1.jar <no signer certificates>)
  //    (the domain's class loader, principals and permissions, one per line), then ")"
  function line(text) {
    const s = String(text)
    if (s.startsWith('access: access denied ')) { finish(); cur = { right: s.slice(22).trim(), at: '', ext: '' }; state = 'stack'; return true }
    if (s.startsWith('access: domain that failed ')) {
      if (cur) {
        const u = /\((\S+)/.exec(s.slice(27))
        cur.ext = u && /\.jar$/i.test(u[1]) ? decodeURIComponent(u[1].split('/').pop()).replace(/\.jar$/i, '') : ''
      }
      state = 'domain'
      return true
    }
    if (state === 'stack') {
      if (s === 'java.lang.Exception: Stack trace') return true
      const m = /^\s+at ([^\s(]+)\(/.exec(s)
      if (m) { if (cur && !cur.at && !m[1].includes('/')) cur.at = m[1]; return true }
    } else if (state === 'domain') {
      if (/^\s/.test(s)) return true
      if (s === ')') { finish(); return true }
    }
    if (state) finish()
    return false
  }

  function status() {
    return {
      available: available(), on: !off(), active: !!(run && run.boxed), fellBack: fellBack && { at: fellBack.at, why: why(fellBack) },
      refusals: [...refusals.values()].sort((a, b) => b.count - a.count).map(({ right, at, ext, count }) => ({ right, at, ext, count })),
    }
  }
  function setOn(on) {
    try { fs.writeFileSync(file, JSON.stringify({ off: !on })) } catch (e) { log('could not save the setting: ' + (e.message || e)) }
    fellBack = null
    refusals.clear()
  }
  return { start, answered, forget, exited, line, status, setOn }
}

module.exports = { createEngineBox, DEBUG }
