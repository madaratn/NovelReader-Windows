// The literature voices' engine for real in Electron, as the app runs it (electron/voices.cjs): the
// packaged engine (resources/voice-engine) loaded in a thread of the main process, the model kept in
// the app's data folder, speech back as numbers the page can play.
//   electron tests/electron/voices-engine.test.cjs <resources folder> [model file]   (xvfb-run -a on Linux)
// Without a model file, the one scripts/voice-engine-smoke.cjs downloaded and checked is used.
const { app } = require('electron')
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert')
const { createVoices } = require('../../electron/voices.cjs')

// (Electron's own switches may come before this file: what follows it.)
const args = process.argv.slice(process.argv.findIndex(a => path.resolve(a) === __filename) + 1)
const resources = path.resolve(args[0] || '')
const model = path.resolve(args[1] || path.join(os.tmpdir(), 'kokoro-v1.0.int8.onnx'))
// "Hello, I am Heart." in Kokoro's tokens (lib/voices/kokoro.ts), with a neutral style.
const ids = [50, 83, 54, 156, 31, 3, 16, 157, 25, 16, 72, 55, 16, 50, 156, 69, 123, 62, 4]
const style = new Array(256).fill(0.05)

app.whenReady().then(async () => {
  try {
    const user = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-voices-'))
    app.setPath('userData', user)
    const handlers = {}
    const voices = createVoices({ app, ipcMain: { handle: (name, f) => { handlers[name] = f } }, engineDir: () => path.join(resources, 'voice-engine') })
    const call = (name, arg) => handlers[name]({}, arg)
    assert.deepStrictEqual(await call('voices:model'), { ready: false, engine: true })
    // The model as voices:install leaves it (its download is checked elsewhere: tests/unit).
    const dir = path.join(user, 'voices'); fs.mkdirSync(dir, { recursive: true })
    fs.copyFileSync(model, path.join(dir, 'kokoro-v1.0.int8.onnx'))
    fs.writeFileSync(path.join(dir, 'model.json'), JSON.stringify({ name: 'kokoro-v1.0.int8.onnx', sha256: '-', size: fs.statSync(model).size }))
    assert.deepStrictEqual(await call('voices:model'), { ready: true, engine: true })
    const said = []
    for (const speed of [1, 1.5]) {
      const t = Date.now(), audio = await call('voices:synth', { ids, style, speed })
      assert.ok(audio instanceof Float32Array, 'speech comes as a Float32Array')
      const peak = audio.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
      assert.ok(audio.length >= 24000 * 0.4 && peak > 0.01 && audio.every(Number.isFinite), 'no speech made')
      said.push({ speed, seconds: +(audio.length / 24000).toFixed(2), ms: Date.now() - t })
    }
    assert.ok(said[1].seconds < said[0].seconds, 'faster speech is shorter')
    await assert.rejects(call('voices:synth', { ids: [999], style, speed: 1 }), /bad tokens/)
    // Released (the thread ends), then asked again: a new thread reads.
    await call('voices:release')
    assert.ok((await call('voices:synth', { ids, style, speed: 1 })).length > 0)
    voices.stop()
    fs.rmSync(user, { recursive: true, force: true })
    console.log('voices in Electron ' + process.versions.electron + ':', JSON.stringify(said))
    app.exit(0)
  } catch (e) {
    console.error('voices in Electron:', e && e.stack || e)
    app.exit(1)
  }
})
