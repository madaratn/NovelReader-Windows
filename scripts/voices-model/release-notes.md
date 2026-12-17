Files of NovelReader's literature voices (`src/lib/voices/`): ten English narrator voices made on the device, for reading chapters aloud like an audiobook. Not an app release.

- `kokoro-v1.0.int8.onnx`: Kokoro-82M v1.0, quantized to int8 (88 MB). The phone and the PC run it natively with ONNX Runtime.
- `kokoro-voices-en-v1.bin.zst`: the styles of the ten voices offered (Heart, Bella, Emma, Isabella, Michael, Fenrir, Puck, George, Fable, Lewis), in float16.
- `misaki-us-0.7.4.json.zst`, `misaki-gb-0.7.4.json.zst`: misaki's English pronunciation dictionaries, American and British.
- `g2p-en-2.1.0.bin.zst`: g2p_en's small network, for the words no dictionary has (a novel's names).

Made by `scripts/voices-model/build.py` from:
- Kokoro-82M (hexgrad, Apache-2.0: `LICENSE-kokoro.txt`), as exported to ONNX and quantized by thewh1teagle/kokoro-onnx (MIT): https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0
- misaki 0.7.4 (hexgrad, Apache-2.0: `LICENSE-misaki.txt`), from PyPI.
- g2p_en 2.1.0 (Kyubyong Park, Apache-2.0: `LICENSE-g2p_en.txt`), from PyPI; trained on the CMU Pronouncing Dictionary.

The app checks each file's SHA-256 (written in `src/lib/voices/files.ts`) before keeping it.
