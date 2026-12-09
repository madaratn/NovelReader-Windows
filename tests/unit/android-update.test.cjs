// src/platform/android-update.ts: which APK the phone takes. The latest stable version comes from
// the checksum file of the latest release (github.com downloads, no hourly limit); the GitHub API
// list is read for beta versions, or when that file cannot be read.
const test = require('node:test')
const assert = require('node:assert')
const path = require('path')
const esbuild = require('esbuild')
const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/platform/android-update.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require)
const { latestFromSums, selectAndroidRelease, apkChecksum, newer } = m.exports
const SHA = '2d1f84c1d962bdfe9035f91bb7087eb94e4ad4a4c9c97246bf7c1a45cf93f8bf'

test("the latest release's checksum file names the APK to take", () => {
  assert.deepEqual(latestFromSums(SHA + '  NovelReader-0.67.1.apk\n', '0.67.0'), { found: true, best: { v: '0.67.1', name: 'NovelReader-0.67.1.apk', sha256: SHA, size: 0, url: 'https://github.com/madaratn/NovelReader-Windows/releases/download/v0.67.1/NovelReader-0.67.1.apk' } })
  assert.deepEqual(latestFromSums(SHA.toUpperCase() + ' *NovelReader-1.2.3.apk\r\n', '0.67.0').best.sha256, SHA)
  // Up to date (or newer, a beta): nothing to take.
  assert.deepEqual(latestFromSums(SHA + '  NovelReader-0.67.1.apk\n', '0.67.1'), { found: true, best: null })
  assert.deepEqual(latestFromSums(SHA + '  NovelReader-0.67.1.apk\n', '0.68.0'), { found: true, best: null })
  // A file that names no APK, or a name that is not a version: not taken.
  assert.deepEqual(latestFromSums('', '0.1.0'), { found: false, best: null })
  assert.deepEqual(latestFromSums(SHA + '  NovelReader-Setup-0.67.1.exe\n', '0.1.0'), { found: false, best: null })
  assert.deepEqual(latestFromSums(SHA + '  NovelReader-0.67.1/../x.apk\n', '0.1.0'), { found: false, best: null })
  assert.deepEqual(latestFromSums('abc  NovelReader-0.67.1.apk\n', '0.1.0'), { found: false, best: null })
})

test('the API list (beta channel): only this repository\'s APKs, with their checksums', () => {
  const list = [
    { tag_name: 'v0.68.0', prerelease: true, assets: [{ name: 'NovelReader-0.68.0.apk', browser_download_url: 'https://github.com/madaratn/NovelReader-Windows/releases/download/v0.68.0/NovelReader-0.68.0.apk', size: 5 }, { name: 'SHA256SUMS-android.txt', browser_download_url: 'https://github.com/madaratn/NovelReader-Windows/releases/download/v0.68.0/SHA256SUMS-android.txt' }] },
    { tag_name: 'v0.69.0', prerelease: true, assets: [{ name: 'NovelReader-0.69.0.apk', browser_download_url: 'https://evil.test/x.apk', size: 1 }] },
  ]
  assert.equal(selectAndroidRelease(list, '0.67.1', false), null)
  assert.equal(selectAndroidRelease(list, '0.67.1', true).v, '0.68.0')
  assert.equal(apkChecksum(SHA + '  NovelReader-0.68.0.apk', 'NovelReader-0.68.0.apk'), SHA)
  assert.ok(newer('0.67.10', '0.67.9') && !newer('0.67.1', '0.67.1'))
})
