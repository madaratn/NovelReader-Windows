Files of NovelReader's audio language listener (`src/lib/listen.ts`): it recognizes the language of a video's audio on the device, for the servers that do not say it. Not an app release.

- `whisper-tiny-encoder.onnx.zst` + `whisper-tiny-encoder-f16.bin.zst`: Whisper tiny's audio encoder (its graph, and its weights stored in float16, turned back into float32 by the app).
- `whisper-tiny-lid.bin.zst`: the first step of Whisper tiny's decoder, the one that gives the language (int8 weights).
- `ort-wasm-1.31.1.wasm.zst`: ONNX Runtime Web 1.31.1's engine (WebAssembly).

Made by `scripts/listen-model/build.py` from:
- Whisper tiny (OpenAI, MIT license: `LICENSE-whisper.txt`), as exported to ONNX by k2-fsa/sherpa-onnx (Apache-2.0): https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-tiny.tar.bz2
- onnxruntime-web 1.31.1 (Microsoft, MIT license: `LICENSE-onnxruntime.txt`), `dist/ort-wasm-simd-threaded.wasm`.

Each file is compressed with zstd; the app checks each one's SHA-256 (written in `src/lib/listen.ts`) before keeping it.
