# Bergamot translator glue (from Firefox)

`bergamot-translator.js` is Firefox's JavaScript glue for its offline translation engine,
copied unchanged from
`toolkit/components/translations/bergamot-translator/bergamot-translator.js`
on the `release` branch of https://github.com/mozilla-firefox/firefox
(engine `v0.6.0+eea6e5a8`), with two changes marked "NovelReader": an export of
`loadBergamot` at the end, and `this || globalThis` in `exportAsmFunctions` (the app's
bundle runs the file in strict mode, where `this` is undefined there; Firefox loads it
as a classic script).

It is under the Mozilla Public License 2.0 (header at the top of the file).

It matches the engine major version 4 that Firefox downloads from Remote Settings
(`translations-wasm-v2`, record `bergamot-translator` 4.x, also MPL-2.0); the
models come from `translations-models-v2` (version 3.x). The app downloads both
from this repo's `offline-translator` release, a copy of Mozilla's files made by
`.github/workflows/offline-translator.yml` (Mozilla's file server answers 406 to
browsers other than Firefox, so the app does not download from it).
To update: copy the file again from the Firefox branch whose
`TranslationsParent.BERGAMOT_MAJOR_VERSION` matches, and change `ENGINE_MAJOR` /
`MODEL_MAJOR` in `src/lib/offline-translate.ts` if they moved.
