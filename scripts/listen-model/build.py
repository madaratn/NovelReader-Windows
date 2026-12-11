#!/usr/bin/env python3
"""Builds the files of the audio language listener (src/lib/listen.ts) from public sources.

  python3 scripts/listen-model/build.py <sherpa-onnx-whisper-tiny dir> <ort-wasm-simd-threaded.wasm> <out dir>

Sources:
 - Whisper tiny (OpenAI, MIT), as exported to ONNX by k2-fsa/sherpa-onnx (Apache-2.0):
   https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-tiny.tar.bz2
   (tiny-encoder.onnx and tiny-decoder.onnx, float32).
 - onnxruntime-web (Microsoft, MIT): node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm, the
   version pinned in package.json.

What it makes (each compressed with zstd, as the app downloads them):
 - whisper-tiny-encoder.onnx.zst: the encoder's graph, its weights in an external data file
   ("encoder.data", float32), and whisper-tiny-encoder-f16.bin.zst: that file in float16 (half the
   size; the app turns it back into float32). The results are the original float32 model's.
 - whisper-tiny-lid.bin.zst: only what the decoder needs for its first step, the one that gives the
   language (after <|startoftranscript|>): 4 blocks, their weights in int8 (one scale per output),
   the embeddings of the language tokens and of <|nospeech|>. 7 MB instead of 115 MB.
 - ort-wasm-<version>.wasm.zst: the engine.
"""
import json, math, os, struct, sys, hashlib
import numpy as np, onnx, zstandard
from onnx import numpy_helper as nh, TensorProto

src, wasm, out = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(out, exist_ok=True)
Z = zstandard.ZstdCompressor(level=19)

def save(name, data):
    data = Z.compress(data)
    with open(os.path.join(out, name), 'wb') as f: f.write(data)
    return name, len(data), hashlib.sha256(data).hexdigest()

files = []

# ---- Encoder: the graph, and its weights stored in float16 ----
# The weights leave the graph for an external data file (ONNX's own mechanism), one float32 after the
# other; that file is shipped in float16 (half the size) and the app turns it back into float32
# before the model loads (src/workers/listen.worker.ts): the computation and the memory are those of
# the original float32 model (int8 encoders lose too much in noise and music; float16 weights with
# Cast nodes load, but take about 150 MB more while they run).
enc = onnx.load(os.path.join(src, 'tiny-encoder.onnx'))
meta = {p.key: p.value for p in enc.metadata_props}
weights = []; at = 0
for init in enc.graph.initializer:
    a = nh.to_array(init)
    if a.dtype != np.float32 or a.size < 1024: continue
    weights.append(a.ravel())
    init.ClearField('raw_data'); init.ClearField('float_data')
    init.data_location = TensorProto.EXTERNAL
    del init.external_data[:]
    for k, v in (('location', 'encoder.data'), ('offset', str(at)), ('length', str(a.size * 4))):
        e = init.external_data.add(); e.key = k; e.value = v
    at += a.size * 4
files.append(save('whisper-tiny-encoder.onnx.zst', enc.SerializeToString()))
files.append(save('whisper-tiny-encoder-f16.bin.zst', np.concatenate(weights).astype('<f2').tobytes()))

# ---- Decoder: the language step only ----
dec = onnx.load(os.path.join(src, 'tiny-decoder.onnx'))
I = {i.name: nh.to_array(i) for i in dec.graph.initializer}
cons = {}
for n in dec.graph.node:
    for i in n.input: cons.setdefault(i, []).append(n)
lin = []  # (weight [in,out], bias) in graph order: per block q, k, v, out, cross q, cross out, mlp 1, mlp 2
for n in dec.graph.node:
    w = n.input[1] if n.op_type == 'MatMul' and len(n.input) > 1 else None
    if w in I and I[w].ndim == 2 and w != 'textDecoder.token_embedding.weight':
        b = None
        for c in cons.get(n.output[0], []):
            if c.op_type == 'Add':
                o = [x for x in c.input if x != n.output[0]][0]
                if o in I and I[o].ndim == 1: b = I[o]
        lin.append((I[w], b))
L, D = int(meta['n_text_layer']), int(meta['n_text_state'])
assert len(lin) == 8 * L, len(lin)
E, P = I['textDecoder.token_embedding.weight'], I['textDecoder.positional_embedding']
SOT, NOSPEECH = int(meta['sot']), int(meta['no_speech'])
LT = [int(x) for x in meta['all_language_tokens'].split(',')]
LC = meta['all_language_codes'].split(',')

# (Sums with math.fsum, exactly rounded: the same bytes on every processor, whatever numpy's SIMD or
# BLAS kernels do.)
def ln(x, w, b, eps=1e-5):
    x = [float(v) for v in x]; mu = math.fsum(x) / len(x); var = math.fsum((v - mu) ** 2 for v in x) / len(x)
    return np.array([(v - mu) / math.sqrt(var + eps) * float(a) + float(c) for v, a, c in zip(x, w, b)])
def mv(x, w, b):  # x @ w + b, w: [in, out]
    w = w.astype(np.float64); return np.array([math.fsum((x * w[:, j]).tolist()) + float(b[j]) for j in range(w.shape[1])])

tensors = []; blob = bytearray()
def put(name, a, kind):
    a = np.ascontiguousarray(a.astype(np.float32 if kind == 'f32' else np.int8))
    while len(blob) % 4: blob.append(0)
    tensors.append({'name': name, 'type': kind, 'shape': list(a.shape), 'offset': len(blob)})
    blob.extend(a.tobytes())
def put_linear(name, wb):
    w, b = wb; w = w.T  # [out, in]: one row per output
    s = np.abs(w).max(1) / 127.0; s[s == 0] = 1
    put(name + '.w', np.round(w / s[:, None]).clip(-127, 127), 'i8'); put(name + '.s', s, 'f32'); put(name + '.b', b, 'f32')

blocks = [dict(zip(['q', 'k', 'v', 'o', 'cq', 'co', 'm1', 'm2'], lin[i * 8:(i + 1) * 8])) for i in range(L)]
p = lambda b, n: (I[f'textDecoder.blocks.{b}.{n}.weight'], I[f'textDecoder.blocks.{b}.{n}.bias'])
# Block 0's self-attention sees only <|startoftranscript|> at position 0: its result is fixed.
x = E[SOT].astype(np.float64) + P[0].astype(np.float64)
v = mv(ln(x, *p(0, 'attn_ln')), *blocks[0]['v'])
put('start', x + mv(v, *blocks[0]['o']), 'f32')
for b in range(L):
    if b:
        w, bb = p(b, 'attn_ln'); put(f'b{b}.attn_ln.w', w, 'f32'); put(f'b{b}.attn_ln.b', bb, 'f32')
        put_linear(f'b{b}.v', blocks[b]['v']); put_linear(f'b{b}.o', blocks[b]['o'])
    w, bb = p(b, 'cross_attn_ln'); put(f'b{b}.cross_ln.w', w, 'f32'); put(f'b{b}.cross_ln.b', bb, 'f32')
    put_linear(f'b{b}.cq', blocks[b]['cq']); put_linear(f'b{b}.co', blocks[b]['co'])
    w, bb = p(b, 'mlp_ln'); put(f'b{b}.mlp_ln.w', w, 'f32'); put(f'b{b}.mlp_ln.b', bb, 'f32')
    put_linear(f'b{b}.m1', blocks[b]['m1']); put_linear(f'b{b}.m2', blocks[b]['m2'])
put('ln.w', I['textDecoder.ln.weight'], 'f32'); put('ln.b', I['textDecoder.ln.bias'], 'f32')
put('out', E[LT + [NOSPEECH]], 'f32')  # the language tokens' rows, then <|nospeech|>'s
head = json.dumps({'model': meta.get('model_type', 'whisper'), 'layers': L, 'state': D, 'heads': int(meta['n_text_head']),
                   'langs': LC, 'tensors': tensors}, separators=(',', ':')).encode()
data = b'NRLD' + struct.pack('<II', 1, len(head)) + head
data += b'\0' * ((-len(data)) % 4) + bytes(blob)
files.append(save('whisper-tiny-lid.bin.zst', data))

# ---- The engine ----
ver = json.load(open(os.path.join(os.path.dirname(wasm), '..', 'package.json')))['version']
files.append(save(f'ort-wasm-{ver}.wasm.zst', open(wasm, 'rb').read()))

print(json.dumps([{'name': n, 'size': s, 'sha256': h} for n, s, h in files], indent=1))
