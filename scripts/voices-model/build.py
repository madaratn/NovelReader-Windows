#!/usr/bin/env python3
"""Builds the files of the literature voices (src/lib/voices/files.ts) from public sources.

  python3 scripts/voices-model/build.py <kokoro-v1.0.int8.onnx> <voices-v1.0.bin> <misaki wheel> <g2p_en wheel> <out dir>

Sources (each checked by SHA-256 in .github/workflows/voices-model.yml):
 - Kokoro-82M v1.0 (hexgrad, Apache-2.0), as exported to ONNX and quantized to int8 by
   thewh1teagle/kokoro-onnx (MIT): kokoro-v1.0.int8.onnx and voices-v1.0.bin (the voices' styles),
   https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0
 - misaki 0.7.4 (hexgrad, Apache-2.0), Kokoro's own pronunciation of English: its dictionaries
   (American and British, "gold" and "silver"), from PyPI.
 - g2p_en 2.1.0 (Kyubyong Park, Apache-2.0): a small neural network trained on the CMU dictionary,
   for the words the dictionaries do not have (names), from PyPI.

What it makes:
 - kokoro-v1.0.int8.onnx: the model as published (88 MB). The phone and the PC run it natively.
 - kokoro-voices-en-v1.bin.zst: the styles of the ten English voices the app offers (VOICES in
   src/lib/voices/kokoro.ts, in that order), each 510 x 256 values in float16 (one row per length
   of the text in phonemes, as the model expects).
 - misaki-us-0.7.4.json.zst, misaki-gb-0.7.4.json.zst: {"gold": {...}, "silver": {...}}.
 - g2p-en-2.1.0.bin.zst: the network's weights in float32, in the order of G2P_WEIGHTS in
   src/lib/voices/fallback.ts.
The same sources always give the same bytes (sorted JSON, zstd level 19 from zstandard 0.26.0).
"""
import hashlib, io, json, os, shutil, sys, zipfile
import numpy as np, zstandard

model, voices, misaki_whl, g2p_whl, out = sys.argv[1:6]
os.makedirs(out, exist_ok=True)
Z = zstandard.ZstdCompressor(level=19)
VOICES = ['af_heart', 'af_bella', 'bf_emma', 'bf_isabella', 'am_michael', 'am_fenrir', 'am_puck', 'bm_george', 'bm_fable', 'bm_lewis']
G2P_WEIGHTS = ['enc_emb', 'enc_w_ih', 'enc_w_hh', 'enc_b_ih', 'enc_b_hh', 'dec_emb', 'dec_w_ih', 'dec_w_hh', 'dec_b_ih', 'dec_b_hh', 'fc_w', 'fc_b']
files = []

def save(name, data, compress=True):
    if compress: data = Z.compress(data)
    with open(os.path.join(out, name), 'wb') as f: f.write(data)
    files.append({'name': name, 'size': len(data), 'sha256': hashlib.sha256(data).hexdigest()})

shutil.copyfile(model, os.path.join(out, 'kokoro-v1.0.int8.onnx'))
data = open(model, 'rb').read()
files.append({'name': 'kokoro-v1.0.int8.onnx', 'size': len(data), 'sha256': hashlib.sha256(data).hexdigest()})

pack = np.load(voices)
rows = []
for v in VOICES:
    a = np.asarray(pack[v], dtype=np.float32).reshape(-1, 256)
    assert a.shape == (510, 256), (v, a.shape)
    rows.append(a.astype('<f2').tobytes())
save('kokoro-voices-en-v1.bin.zst', b''.join(rows))

with zipfile.ZipFile(misaki_whl) as z:
    for accent in ('us', 'gb'):
        d = {k: json.loads(z.read(f'misaki/data/{accent}_{k}.json')) for k in ('gold', 'silver')}
        save(f'misaki-{accent}-0.7.4.json.zst', json.dumps(d, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8'))

with zipfile.ZipFile(g2p_whl) as z:
    w = np.load(io.BytesIO(z.read('g2p_en/checkpoint20.npz')))
    save('g2p-en-2.1.0.bin.zst', b''.join(np.asarray(w[k], dtype='<f4').tobytes() for k in G2P_WEIGHTS))

print(json.dumps(files, indent=1))
