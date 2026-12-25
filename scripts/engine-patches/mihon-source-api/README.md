# Mihon's source API

The 19 Kotlin files under `eu/kanade/tachiyomi/` are Mihon's source API (`source-api/src/main/kotlin`
of https://github.com/mihonapp/mihon), copied unchanged at commit
`f0c8ccac1594433af68add8fd8ee0d02d2b1291e` (2026-12-23). Mihon is under the Apache License 2.0
(`LICENSE` here is its licence file).

They replace the manga source API of the video engine (Miwayomi v0.2.9), so that the engine runs
Keiyoushi's manga extensions as Mihon does: see `../manga_api.py`, which puts them in place when
the engine is built (PC: `.github/workflows/build-patched-miwayomi.yml`; phone:
`scripts/android-engine.py`).

To update them: copy the same folder from a newer Mihon commit, change the commit above, and check
that `manga_api.py` still applies (it counts 19 files and edits the engine's routes around them).
