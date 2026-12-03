// Pure tests: which of Mozilla's files the offline translator needs, and the language of a
// chapter (no browser needed). Records have the shape Remote Settings gives (checked on
// 2026-12-03 from a runner: translations-wasm-v2 / translations-models-v2).
import { test, expect } from '@playwright/test'
import { compareVersions, allowedOn, pickEngine, pickModel, planOffline, offlineCode, guessLanguage, type OfflineRecord } from '../../src/lib/offline-plan'

let n = 0
const att = (size = 100) => ({ hash: 'h' + (++n), size, location: 'main-workspace/x/' + n + '.zst' })
const wasm = (version: string, extra: Partial<OfflineRecord> = {}): OfflineRecord => ({ name: 'bergamot-translator', version, attachment: att(), ...extra })
function files(from: string, to: string, version: string, extra: Partial<OfflineRecord> = {}, cjk = false): OfflineRecord[] {
  const base = { sourceLanguage: from, targetLanguage: to, version, architecture: 'base-memory', ...extra }
  const pair = from + to
  const vocab = cjk
    ? [{ ...base, fileType: 'srcvocab', name: 'srcvocab.' + pair + '.spm', attachment: att() }, { ...base, fileType: 'trgvocab', name: 'trgvocab.' + pair + '.spm', attachment: att() }]
    : [{ ...base, fileType: 'vocab', name: 'vocab.' + pair + '.spm', attachment: att() }]
  return [{ ...base, fileType: 'model', name: 'model.' + pair + '.intgemm.alphas.bin', attachment: att(22_000_000) }, { ...base, fileType: 'lex', name: 'lex.50.50.' + pair + '.s2t.bin', attachment: att() }, ...vocab]
}

test('versions: alphas come before the release, numbers compare as numbers', () => {
  const list = ['3.1', '3.0a1', '3.10', '3.0', '2.9', '3.0a2'].sort(compareVersions)
  expect(list).toEqual(['2.9', '3.0a1', '3.0a2', '3.0', '3.1', '3.10'])
})

test('filters: Android-only and not-Android records, other channels left out', () => {
  expect(allowedOn('', true)).toBe(true)
  expect(allowedOn("env.appinfo.OS == 'Android'", true)).toBe(true)
  expect(allowedOn("env.appinfo.OS == 'Android'", false)).toBe(false)
  expect(allowedOn("env.appinfo.OS != 'Android'", false)).toBe(true)
  expect(allowedOn("env.appinfo.OS != 'Android'", true)).toBe(false)
  expect(allowedOn("env.channel == 'default' || env.channel == 'nightly'", false)).toBe(false)
})

test('engine: the newest 4.x (the glue in src/vendor is for 4.x), nothing else', () => {
  const list = [wasm('3.0'), wasm('4.0'), wasm('4.1', { filter_expression: "env.channel == 'nightly'" }), wasm('5.0'), { ...wasm('9.0'), name: 'fasttext-wasm' }]
  expect(pickEngine(list, false)?.version).toBe('4.0')
  expect(pickEngine([wasm('3.0')], false)).toBe(null)
})

test('a direction: the newest 3.x model with the files of its own version', () => {
  const models = [...files('en', 'fr', '3.0'), ...files('en', 'fr', '3.1'), ...files('en', 'fr', '3.0a1'), ...files('en', 'fr', '2.1'), ...files('en', 'fr', '3.2', { filter_expression: "env.channel == 'nightly'" })]
  const picked = pickModel(models, 'en', 'fr', false)!
  expect(Object.keys(picked).sort()).toEqual(['lex', 'model', 'vocab'])
  expect(Object.values(picked).map(r => r.version)).toEqual(['3.1', '3.1', '3.1'])
  // Only an early version (as for some languages): that one.
  expect(pickModel(files('en', 'gl', '3.0a1'), 'en', 'gl', false)!.model.version).toBe('3.0a1')
  // Japanese and Chinese models have a vocabulary per side.
  const ja = pickModel(files('en', 'ja', '3.0', {}, true), 'en', 'ja', false)!
  expect(Object.keys(ja).sort()).toEqual(['lex', 'model', 'srcvocab', 'trgvocab'])
  // A model without its vocabulary is not usable.
  expect(pickModel(files('en', 'de', '3.0').filter(r => r.fileType !== 'vocab'), 'en', 'de', false)).toBe(null)
})

test('a direction meant for phones only is picked on the phone, the other one on the PC', () => {
  const models = [...files('en', 'ru', '3.1', { architecture: 'tiny', filter_expression: "env.appinfo.OS == 'Android'" }), ...files('en', 'ru', '3.0', { filter_expression: "env.appinfo.OS != 'Android'" })]
  expect(pickModel(models, 'en', 'ru', true)!.model.architecture).toBe('tiny')
  expect(pickModel(models, 'en', 'ru', false)!.model.version).toBe('3.0')
})

test('plan: to or from English directly, other pairs through English', () => {
  const records = { wasm: [wasm('4.0')], models: [...files('en', 'fr', '3.0'), ...files('ko', 'en', '3.0'), ...files('en', 'zh-Hans', '3.0', {}, true)] }
  expect(planOffline(records, 'en', 'fr', false)!.pairs.map(p => p.from + '>' + p.to)).toEqual(['en>fr'])
  expect(planOffline(records, 'ko', 'fr', false)!.pairs.map(p => p.from + '>' + p.to)).toEqual(['ko>en', 'en>fr'])
  expect(planOffline(records, 'ko', 'en', false)!.pairs.map(p => p.from + '>' + p.to)).toEqual(['ko>en'])
  expect(planOffline(records, 'fr', 'ko', false)).toBe(null)
  expect(planOffline(records, 'en', 'en', false)).toBe(null)
  expect(planOffline({ wasm: [], models: records.models }, 'en', 'fr', false)).toBe(null)
})

test('language codes as Firefox names them', () => {
  expect(['zh-CN', 'zh', 'zh-TW', 'iw', 'pt-BR', 'fr', 'no'].map(offlineCode)).toEqual(['zh-Hans', 'zh-Hans', 'zh-Hant', 'he', 'pt', 'fr', 'nb'])
})

test('the language of a chapter, from its letters and small words', () => {
  expect(guessLanguage(['<p>Sunny looked at the <i>dark</i> sky and sighed. He was tired of the war.</p>'])).toBe('en')
  expect(guessLanguage(['Il regarda le ciel et soupira. Elle ne savait pas que la guerre était finie.'])).toBe('fr')
  expect(guessLanguage(['El cielo estaba oscuro y no había nadie en la ciudad, pero ella siguió caminando.'])).toBe('es')
  expect(guessLanguage(['Der Himmel war dunkel und er wusste nicht, ob sie noch kommen würde.'])).toBe('de')
  expect(guessLanguage(['그는 어두운 하늘을 바라보며 한숨을 쉬었다.'])).toBe('ko')
  expect(guessLanguage(['彼は暗い空を見上げて、ため息をついた。'])).toBe('ja')
  expect(guessLanguage(['他抬头望着黑暗的天空，叹了口气。'])).toBe('zh-Hans')
  expect(guessLanguage(['Он посмотрел на тёмное небо и вздохнул.'])).toBe('ru')
  expect(guessLanguage(['نظر إلى السماء المظلمة وتنهد.'])).toBe('ar')
  expect(guessLanguage([''])).toBe('en')
})
