// Music section (src/features/music.tsx): the stations' composer.
// A seed (a whole number) gives a piece: a score is drawn from it (chords, melody, drums, a
// station's own instruments), then each note is synthesised and mixed, and the result is a
// 16-bit stereo WAV at 32 kHz with a loudness envelope ("peaks") for the record on screen.
// Everything is computed here, from the seed: no sound file, nothing downloaded. The same
// seed always gives the same piece, which is how a liked piece is found again.
// It runs in a worker (src/workers/music.worker.ts), or in the page where workers are missing.
// Ported from Sillon (a standalone player made for the same person), checked by
// tests/unit/music-engine.test.cjs.
export type MusicLang = 'en' | 'fr';
export const SR = 32000;
const BS = 512, TAU = Math.PI * 2, TS = 2048, U = 4.656612873077393e-10;
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const dk = s => Math.exp(-1 / (s * SR));
const lcg = s => (Math.imul(s, 1664525) + 1013904223) | 0;
const seedOf = o => ((o * 2147483647) | 0) | 1;

/* ---------- hasard reproductible ---------- */
function mkR(seed) {
  let a = seed >>> 0;
  const f = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { f, range: (lo, hi) => lo + (hi - lo) * f(), int: (lo, hi) => lo + Math.floor(f() * (hi - lo + 1)), pick: arr => arr[Math.floor(f() * arr.length)], chance: p => f() < p };
}

/* ---------- tables d'ondes ---------- */
const SIN = new Float32Array(TS + 1);
for (let i = 0; i <= TS; i++) SIN[i] = Math.sin(TAU * i / TS);
function harmTable(amps) {
  const t = new Float64Array(TS);
  for (let h = 0; h < amps.length; h++) {
    const a = amps[h]; if (!a) continue;
    const w = TAU * (h + 1) / TS, c = 2 * Math.cos(w); let p = -Math.sin(w), q = 0;
    for (let i = 0; i < TS; i++) { t[i] += a * q; const nx = c * q - p; p = q; q = nx; }
  }
  let mx = 0; for (let i = 0; i < TS; i++) mx = Math.max(mx, Math.abs(t[i]));
  const o = new Float32Array(TS + 1); for (let i = 0; i < TS; i++) o[i] = t[i] / mx; o[TS] = o[0]; return o;
}
const WT: Record<string, any> = {};
function wave(kind, f) {          // tables limitées en bande, une par octave
  let set = WT[kind];
  if (!set) {
    set = WT[kind] = [];
    for (let b = 0; b < 9; b++) {
      const nh = Math.max(1, Math.floor(SR / 2 / (55 * Math.pow(2, b)))), a = new Float64Array(nh);
      for (let h = 1; h <= nh; h++) a[h - 1] = kind === 'saw' ? 1 / h : (h & 1) ? (kind === 'sq' ? 1 / h : (((h >> 1) & 1) ? -1 : 1) / (h * h)) : 0;
      set.push(harmTable(a));
    }
  }
  return set[f <= 55 ? 0 : Math.min(8, Math.ceil(Math.log2(f / 55)))];
}
let PT: any = null;
const ptab = () => PT || (PT = {
  body: harmTable([1, 0.42, 0.15, 0.07, 0.035, 0.015]),
  low: harmTable([1, 0.85, 0.55, 0.32, 0.2, 0.12, 0.07, 0.04]),
  br: [14, 8, 5].map(n => harmTable(Array.from({ length: n }, (_, i) => 1 / Math.pow(i + 1, 0.9))))
});

/* ---------- briques de traitement ---------- */
class Biquad {
  [k: string]: any;
  constructor(type, f, q?, db?) { this.x1 = this.x2 = this.y1 = this.y2 = 0; this.set(type, f, q, db); }
  set(type, f, q?, db?) {
    q = q || 0.707;
    const w = TAU * clamp(f, 10, SR * 0.45) / SR, cs = Math.cos(w), sn = Math.sin(w), al = sn / (2 * q);
    let b0, b1, b2, a0, a1, a2;
    if (type === 'lp') { b1 = 1 - cs; b0 = b2 = b1 / 2; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
    else if (type === 'hp') { b0 = b2 = (1 + cs) / 2; b1 = -(1 + cs); a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
    else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
    else {
      const A = Math.pow(10, (db || 0) / 40);
      if (type === 'pk') { b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A; }
      else {
        const s2 = 2 * Math.sqrt(A) * al;
        if (type === 'hs') { b0 = A * ((A + 1) + (A - 1) * cs + s2); b1 = -2 * A * ((A - 1) + (A + 1) * cs); b2 = A * ((A + 1) + (A - 1) * cs - s2); a0 = (A + 1) - (A - 1) * cs + s2; a1 = 2 * ((A - 1) - (A + 1) * cs); a2 = (A + 1) - (A - 1) * cs - s2; }
        else { b0 = A * ((A + 1) - (A - 1) * cs + s2); b1 = 2 * A * ((A - 1) - (A + 1) * cs); b2 = A * ((A + 1) - (A - 1) * cs - s2); a0 = (A + 1) + (A - 1) * cs + s2; a1 = -2 * ((A - 1) + (A + 1) * cs); a2 = (A + 1) + (A - 1) * cs - s2; }
      }
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0; return this;
  }
  run(buf, n, o?) {
    o = o || 0;
    let x1 = this.x1, x2 = this.x2, y1 = this.y1, y2 = this.y2; const b0 = this.b0, b1 = this.b1, b2 = this.b2, a1 = this.a1, a2 = this.a2;
    for (let i = o, e = o + n; i < e; i++) { const x = buf[i], y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; buf[i] = y; }
    if (y1 < 1e-18 && y1 > -1e-18) y1 = y2 = 0;
    this.x1 = x1; this.x2 = x2; this.y1 = y1; this.y2 = y2;
  }
}
class LFO {     // oscillateur lent (cercle magique)
  [k: string]: any;
  constructor(hz, ph?) { this.e = 2 * Math.sin(Math.PI * hz / SR); this.s = Math.sin(ph || 0); this.c = Math.cos(ph || 0); }
  step() { this.s += this.e * this.c; this.c -= this.e * this.s; return this.s; }
}
class Wow {     // pleurage et scintillement de bande
  [k: string]: any;
  constructor(base, depth, hz, fl, fhz, ph?) { this.b = new Float32Array(2048); this.w = 0; this.e1 = 2 * Math.sin(Math.PI * hz / SR); this.e2 = 2 * Math.sin(Math.PI * fhz / SR); this.s1 = Math.sin(ph || 0); this.c1 = Math.cos(ph || 0); this.s2 = 0; this.c2 = 1; this.base = base * SR; this.d = depth * SR; this.f = fl * SR; }
  run(buf, n) {
    const b = this.b, base = this.base, d = this.d, f = this.f, e1 = this.e1, e2 = this.e2; let w = this.w, s1 = this.s1, c1 = this.c1, s2 = this.s2, c2 = this.c2;
    for (let i = 0; i < n; i++) {
      b[w] = buf[i]; s1 += e1 * c1; c1 -= e1 * s1; s2 += e2 * c2; c2 -= e2 * s2;
      let p = w - (base + d * s1 + f * s2); if (p < 0) p += 2048;
      const k = p | 0, a = b[k], c = b[(k + 1) & 2047]; buf[i] = a + (p - k) * (c - a); w = (w + 1) & 2047;
    }
    this.w = w; this.s1 = s1; this.c1 = c1; this.s2 = s2; this.c2 = c2;
  }
}
class Pump {    // creux de volume calé sur la grosse caisse
  [k: string]: any;
  constructor(times, rel) { this.t = Int32Array.from(times as number[], (x: number) => Math.round(x * SR)); this.k = 0; this.e = 1; this.hold = 0; this.kr = 1 - dk(rel); this.buf = new Float32Array(BS); }
  gen(n, o) {
    const t = this.t, buf = this.buf, kr = this.kr; let k = this.k, e = this.e, hold = this.hold;
    for (let i = 0; i < n; i++) {
      while (k < t.length && t[k] <= o + i) { hold = 1280; k++; }
      if (hold > 0) { e += (0 - e) * 0.012; hold--; } else e += (1 - e) * kr;
      buf[i] = e;
    }
    this.k = k; this.e = e; this.hold = hold;
  }
  apply(l, r, n, depth) { const e = this.buf; for (let i = 0; i < n; i++) { const g = 1 - depth * (1 - e[i]); l[i] *= g; if (r) r[i] *= g; } }
}
class Echo {
  [k: string]: any;
  constructor(time, fb, lpf, ping?) { const n = Math.max(8, Math.round(time * SR)); this.a = new Float32Array(n); this.b = ping ? new Float32Array(n) : null; this.i = 0; this.fb = fb; this.k = 1 - Math.exp(-TAU * lpf / SR); this.z = 0; this.z2 = 0; this.tail = 0; this.span = Math.round(n * (1 + Math.log(1e-3) / Math.log(Math.max(0.05, fb)))); }
  run(inp, on, oL, oR, o, n, wet, rv, rvAmt) {
    if (on) this.tail = this.span; else if (this.tail <= 0) return false;
    this.tail -= n;
    const a = this.a, b = this.b, len = a.length, fb = this.fb, k = this.k; let i0 = this.i, z = this.z, z2 = this.z2;
    for (let i = 0; i < n; i++) {
      const ya = a[i0];
      if (b) { const yb = b[i0]; z += k * (yb - z); z2 += k * (ya - z2); a[i0] = inp[i] + z * fb; b[i0] = z2 * fb; oL[o + i] += ya * wet; oR[o + i] += yb * wet; if (rv) rv[i] += (ya + yb) * 0.5 * rvAmt; }
      else { z += k * (ya - z); a[i0] = inp[i] + z * fb; const y = z * wet; oL[o + i] += y; oR[o + i] += y; if (rv) rv[i] += z * rvAmt; }
      if (++i0 === len) i0 = 0;
    }
    if (z < 1e-18 && z > -1e-18) z = 0; if (z2 < 1e-18 && z2 > -1e-18) z2 = 0;
    this.i = i0; this.z = z; this.z2 = z2; return true;
  }
}
class Reverb {  // réseau de 8 lignes à retard bouclées (matrice de Hadamard)
  [k: string]: any;
  constructor(rt, damp, size, pre?) {
    const base = [1087, 1283, 1447, 1663, 1811, 1999, 2203, 2389];
    this.L = base.map(x => new Float32Array(Math.round(x * size)));
    this.g = this.L.map(b => Math.pow(10, -3 * b.length / (rt * SR)));
    this.q = new Int32Array(8); this.z = new Float64Array(8); this.d = 1 - damp;
    this.ap = [131, 241, 367].map(x => new Float32Array(Math.max(8, Math.round(x * Math.sqrt(size))))); this.ai = new Int32Array(3);
    this.pre = new Float32Array(Math.max(1, Math.round((pre || 0.01) * SR))); this.pi = 0;
    this.span = Math.round(rt * 1.25 * SR) + this.pre.length; this.tail = 0; this.norm = 1;
    // étalonnage : énergie de la réponse impulsionnelle ramenée à 1
    const n = Math.min(this.span, SR * 3), imp = new Float32Array(BS), a = new Float32Array(BS), b = new Float32Array(BS); let e = 0;
    for (let p = 0; p < n; p += BS) { imp.fill(0); if (p === 0) imp[0] = 1; a.fill(0); b.fill(0); this.run(imp, p === 0, a, b, 0, BS, 1); for (let i = 0; i < BS; i++) e += a[i] * a[i] + b[i] * b[i]; }
    this.norm = 1 / Math.sqrt(Math.max(1e-9, e / 2));
    for (const l of this.L) l.fill(0); for (const l of this.ap) l.fill(0); this.pre.fill(0); this.z.fill(0); this.q.fill(0); this.ai.fill(0); this.pi = 0; this.tail = 0;
  }
  run(inp, on, oL, oR, o, n, wet) {
    if (on) this.tail = this.span; else if (this.tail <= 0) return false;
    this.tail -= n;
    const L = this.L, A0 = L[0], A1 = L[1], A2 = L[2], A3 = L[3], A4 = L[4], A5 = L[5], A6 = L[6], A7 = L[7];
    const n0 = A0.length, n1 = A1.length, n2 = A2.length, n3 = A3.length, n4 = A4.length, n5 = A5.length, n6 = A6.length, n7 = A7.length;
    const g = this.g, g0 = g[0], g1 = g[1], g2 = g[2], g3 = g[3], g4 = g[4], g5 = g[5], g6 = g[6], g7 = g[7], d = this.d, q = this.q, z = this.z;
    let i0 = q[0], i1 = q[1], i2 = q[2], i3 = q[3], i4 = q[4], i5 = q[5], i6 = q[6], i7 = q[7];
    let z0 = z[0], z1 = z[1], z2 = z[2], z3 = z[3], z4 = z[4], z5 = z[5], z6 = z[6], z7 = z[7];
    const P0 = this.ap[0], P1 = this.ap[1], P2 = this.ap[2], m0 = P0.length, m1 = P1.length, m2 = P2.length; let k0 = this.ai[0], k1 = this.ai[1], k2 = this.ai[2];
    const pre = this.pre, pn = pre.length; let pi = this.pi; const w = wet * this.norm, H = 0.35355339;
    for (let i = 0; i < n; i++) {
      let x = pre[pi]; pre[pi] = inp[i]; if (++pi === pn) pi = 0;
      let v = P0[k0], y = v - 0.6 * x; P0[k0] = x + 0.6 * y; if (++k0 === m0) k0 = 0; x = y;
      v = P1[k1]; y = v - 0.6 * x; P1[k1] = x + 0.6 * y; if (++k1 === m1) k1 = 0; x = y;
      v = P2[k2]; y = v - 0.6 * x; P2[k2] = x + 0.6 * y; if (++k2 === m2) k2 = 0; x = y;
      const a0 = A0[i0], a1 = A1[i1], a2 = A2[i2], a3 = A3[i3], a4 = A4[i4], a5 = A5[i5], a6 = A6[i6], a7 = A7[i7];
      const b0 = a0 + a1, b1 = a0 - a1, b2 = a2 + a3, b3 = a2 - a3, b4 = a4 + a5, b5 = a4 - a5, b6 = a6 + a7, b7 = a6 - a7;
      const c0 = b0 + b2, c1 = b1 + b3, c2 = b0 - b2, c3 = b1 - b3, c4 = b4 + b6, c5 = b5 + b7, c6 = b4 - b6, c7 = b5 - b7;
      z0 += d * ((c0 + c4) * H - z0); z1 += d * ((c1 + c5) * H - z1); z2 += d * ((c2 + c6) * H - z2); z3 += d * ((c3 + c7) * H - z3);
      z4 += d * ((c0 - c4) * H - z4); z5 += d * ((c1 - c5) * H - z5); z6 += d * ((c2 - c6) * H - z6); z7 += d * ((c3 - c7) * H - z7);
      A0[i0] = x + z0 * g0; A1[i1] = x + z1 * g1; A2[i2] = x + z2 * g2; A3[i3] = x + z3 * g3; A4[i4] = x + z4 * g4; A5[i5] = x + z5 * g5; A6[i6] = x + z6 * g6; A7[i7] = x + z7 * g7;
      if (++i0 === n0) i0 = 0; if (++i1 === n1) i1 = 0; if (++i2 === n2) i2 = 0; if (++i3 === n3) i3 = 0; if (++i4 === n4) i4 = 0; if (++i5 === n5) i5 = 0; if (++i6 === n6) i6 = 0; if (++i7 === n7) i7 = 0;
      oL[o + i] += (a0 - a2 + a4 - a6) * w; oR[o + i] += (a1 - a3 + a5 - a7) * w;
    }
    q[0] = i0; q[1] = i1; q[2] = i2; q[3] = i3; q[4] = i4; q[5] = i5; q[6] = i6; q[7] = i7;
    const fl = v => (v < 1e-18 && v > -1e-18) ? 0 : v;
    z[0] = fl(z0); z[1] = fl(z1); z[2] = fl(z2); z[3] = fl(z3); z[4] = fl(z4); z[5] = fl(z5); z[6] = fl(z6); z[7] = fl(z7);
    this.ai[0] = k0; this.ai[1] = k1; this.ai[2] = k2; this.pi = pi; return true;
  }
}

/* ---------- pistes et mixage ---------- */
// Une piste peut être calculée à demi ou quart de fréquence (div) quand son contenu est grave : 2 à 4 fois moins de calcul.
const mkBus = (st, div?) => {
  div = div || 1; const m = BS / div, b = { l: new Float32Array(m), r: st ? new Float32Array(m) : null, div, sh: div === 4 ? 2 : div === 2 ? 1 : 0, on: 0, tail: 0, L: null, R: null, pl: 0, pr: 0 };
  if (div === 1) { b.L = b.l; b.R = b.r; } else { b.L = new Float32Array(BS); b.R = st ? new Float32Array(BS) : null; }
  return b;
};
const mono = (div?) => mkBus(false, div), stereo = (div?) => mkBus(true, div);
const pan2 = p => { const a = (clamp(p, -1, 1) + 1) * Math.PI / 4; return [Math.cos(a), Math.sin(a)]; };
function upsample(src, dst, n, d, sh, p) { const m = (n + d - 1) >> sh, inv = 1 / d; for (let k = 0, i = 0; k < m; k++) { const c = src[k], st = (c - p) * inv; for (let j = 0; j < d; j++) dst[i++] = (p += st); p = c; } return p; }
function mkMix(fx) {
  const rvb = new Float32Array(BS), dlb = new Float32Array(BS);
  const rev = fx.rt ? new Reverb(fx.rt, fx.damp, fx.size, fx.pre) : null, ech = fx.echo ? new Echo(fx.echo[0], fx.echo[1], fx.echo[2], fx.echo[3]) : null;
  let oL, oR, o, n, rvOn = 0, dlOn = 0;
  return {
    begin(L, R, off, len) { oL = L; oR = R; o = off; n = len; rvb.fill(0); dlb.fill(0); rvOn = dlOn = 0; },
    live(b) {
      if (b.on) b.tail = 6000; else if (b.tail > 0) b.tail -= n; else return false;
      if (b.div > 1) { b.pl = upsample(b.l, b.L, n, b.div, b.sh, b.pl); if (b.r) b.pr = upsample(b.r, b.R, n, b.div, b.sh, b.pr); }
      return true;
    },
    out(b, g) { const l = b.L, r = b.R; if (r) for (let i = 0; i < n; i++) { oL[o + i] += l[i] * g; oR[o + i] += r[i] * g; } else for (let i = 0; i < n; i++) { const x = l[i] * g; oL[o + i] += x; oR[o + i] += x; } },
    outP(b, gl, gr) { const l = b.L; for (let i = 0; i < n; i++) { const x = l[i]; oL[o + i] += x * gl; oR[o + i] += x * gr; } },
    outX(b, g, x) { const l = b.L, r = b.R, h = g * x; for (let i = 0; i < n; i++) { const a = l[i], c = r[i]; oL[o + i] += a * g + c * h; oR[o + i] += c * g + a * h; } },
    rv(b, g) { rvOn = 1; const l = b.L, r = b.R; if (r) { g *= 0.5; for (let i = 0; i < n; i++) rvb[i] += (l[i] + r[i]) * g; } else for (let i = 0; i < n; i++) rvb[i] += l[i] * g; },
    dl(b, g) { dlOn = 1; const l = b.L, r = b.R; if (r) { g *= 0.5; for (let i = 0; i < n; i++) dlb[i] += (l[i] + r[i]) * g; } else for (let i = 0; i < n; i++) dlb[i] += l[i] * g; },
    end(wetR, wetE, e2r) { if (ech && ech.run(dlb, dlOn, oL, oR, o, n, wetE, e2r ? rvb : null, e2r || 0) && e2r) rvOn = 1; if (rev) rev.run(rvb, rvOn, oL, oR, o, n, wetR); }
  };
}

/* ---------- voix (instruments) ----------
   Chaque fabrique renvoie fn(i0, n) → vrai quand la note est finie. L'état vit dans des
   variables locales pendant la boucle (rapide), puis est rangé à la fin du bloc. */
const V: Record<string, any> = {};
V.kick = (ev, B) => {
  const b = B.kick, g = ev.g, f0 = ev.f0 || 150, f1 = ev.f1 || 50, N = Math.round((ev.dec || 0.3) * SR), kd = Math.exp(Math.log(1e-4) / N), kp = dk(0.028), cl = (ev.click || 0.3) * g, kq = dk(0.012), w = TS / SR;
  let ph_ = 0, pe_ = 1, amp_ = 0, t_ = 0, kph_ = 0, ke_ = 1;
  return (i0, n) => {
    b.on = 1; const l = b.l; let ph = ph_, pe = pe_, amp = amp_, t = t_, kph = kph_, ke = ke_;
    for (let i = i0; i < n; i++) {
      amp = t < 64 ? g * t / 64 : amp * kd;
      ph += (f1 + (f0 - f1) * pe) * w; if (ph >= TS) ph -= TS; pe *= kp;
      const k = ph | 0; let s = (SIN[k] + (ph - k) * (SIN[k + 1] - SIN[k])) * amp;
      if (ke > 1e-3) { kph += (110 + 310 * ke) * w; if (kph >= TS) kph -= TS; s += SIN[kph | 0] * ke * cl * (t < 32 ? t / 32 : 1); ke *= kq; }
      l[i] += s; if (++t >= N) return true;
    }
    ph_ = ph; pe_ = pe; amp_ = amp; t_ = t; kph_ = kph; ke_ = ke; return false;
  };
};
V.snare = (ev, B) => {
  const bn = B.snr, bt = B.kick, g = ev.g, N0 = Math.round((ev.dec || 0.16) * SR), kd = Math.exp(Math.log(1e-3) / N0), f0 = ev.f || 200, kq = dk(0.03), kt = dk(0.035), gate = ev.gate ? Math.round(0.17 * SR) : 0, N = Math.max(N0, gate ? gate + 640 : 0), w = TS / SR;
  let s_ = seedOf(ev.o), s2_ = lcg(s_ ^ 0x5bd1e995), amp_ = 0, t_ = 0, ph_ = 0, pe_ = 1, ta_ = g * 0.6;
  return (i0, n) => {
    bn.on = bt.on = 1; const ln = bn.l, lt = bt.l; let s = s_, s2 = s2_, amp = amp_, t = t_, ph = ph_, pe = pe_, ta = ta_;
    for (let i = i0; i < n; i++) {
      amp = t < 32 ? g * t / 32 : amp * kd; s = lcg(s); let x = s * U * amp;
      if (gate && t < gate + 640) { s2 = lcg(s2); x += s2 * U * g * 0.24 * (t < gate ? 1 : 1 - (t - gate) / 640); }
      ln[i] += x;
      if (ta > 1e-4) { ph += f0 * (0.7 + 0.3 * pe) * w; if (ph >= TS) ph -= TS; lt[i] += SIN[ph | 0] * ta * (t < 32 ? t / 32 : 1); pe *= kq; ta *= kt; }
      if (++t >= N) return true;
    }
    s_ = s; s2_ = s2; amp_ = amp; t_ = t; ph_ = ph; pe_ = pe; ta_ = ta; return false;
  };
};
V.clap = (ev, B) => {
  const b = B.clap, g = ev.g, kb = Math.exp(Math.log(0.1) / (0.009 * SR)), kt = Math.exp(Math.log(1e-3) / (0.19 * SR)), N = Math.round(0.24 * SR), t1 = Math.round(0.011 * SR), t2 = t1 * 2, t3 = t1 * 3 + 64;
  let s_ = seedOf(ev.o), amp_ = 0, t_ = 0;
  return (i0, n) => {
    b.on = 1; const l = b.l; let s = s_, amp = amp_, t = t_;
    for (let i = i0; i < n; i++) { if (t === 0 || t === t1 || t === t2) amp = g; else if (t === t3) amp = g * 0.8; else amp *= t < t3 ? kb : kt; s = lcg(s); l[i] += s * U * amp; if (++t >= N) return true; }
    s_ = s; amp_ = amp; t_ = t; return false;
  };
};
V.hit = (ev, B) => {          // coup de bruit : charleston, goutte sur une surface dure
  const b = B[ev.b], g = ev.g, N = Math.max(48, Math.round(ev.dec * SR)), kd = Math.exp(Math.log(1e-3) / N), pg = b.r && ev.p != null ? pan2(ev.p) : null, pl = pg ? pg[0] : 1, pr = pg ? pg[1] : 1;
  let s_ = seedOf(ev.o), amp_ = 0, t_ = 0;
  return (i0, n) => {
    b.on = 1; const l = b.l, r = b.r; let s = s_, amp = amp_, t = t_;
    for (let i = i0; i < n; i++) {
      amp = t < 24 ? g * t / 24 : amp * kd; s = lcg(s); const x = s * U * amp;
      if (!r) l[i] += x; else if (pg) { l[i] += x * pl; r[i] += x * pr; } else { l[i] += x; s = lcg(s); r[i] += s * U * amp; }
      if (++t >= N) return true;
    }
    s_ = s; amp_ = amp; t_ = t; return false;
  };
};
V.blip = (ev, B) => {         // sinus glissant : tom, percussion, goutte d'eau
  const b = B[ev.b], N = Math.round(ev.dec * SR), kd = Math.exp(Math.log(1e-3) / N), kp = dk(ev.pt || 0.05), f0 = ev.f0, f1 = ev.f1, pg = b.r ? pan2(ev.p || 0) : [1, 1], pl = pg[0], pr = pg[1], g = ev.g, w = TS / SR;
  let ph_ = 0, pe_ = 1, amp_ = 0, t_ = 0;
  return (i0, n) => {
    b.on = 1; const l = b.l, r = b.r; let ph = ph_, pe = pe_, amp = amp_, t = t_;
    for (let i = i0; i < n; i++) {
      amp = t < 48 ? g * t / 48 : amp * kd; ph += (f1 + (f0 - f1) * pe) * w; if (ph >= TS) ph -= TS; pe *= kp;
      const k = ph | 0, x = (SIN[k] + (ph - k) * (SIN[k + 1] - SIN[k])) * amp; l[i] += x * pl; if (r) r[i] += x * pr;
      if (++t >= N) return true;
    }
    ph_ = ph; pe_ = pe; amp_ = amp; t_ = t; return false;
  };
};
V.ep = (ev, B) => {           // piano électrique (modulation de phase)
  const b = B.keys, sr = SR / b.div, f = mtof(ev.m), inc = f * TS / sr, g = ev.g, off = Math.round(ev.dur * sr), I0 = clamp(2.3 - (ev.m - 50) * 0.03, 0.8, 2.6), Is = 0.45, ki = Math.exp(-1 / (0.2 * sr)), kdc = Math.exp(-1 / (0.6 * sr)), kr = Math.exp(-1 / (0.09 * sr)), sus = 0.42, K = TS / TAU, atk = Math.round(0.004 * sr);
  let pc_ = 0, ie_ = 1, de_ = 1, rel_ = 1, t_ = 0;
  return (i0, n) => {
    b.on = 1; const l = b.l; let pc = pc_, ie = ie_, de = de_, rel = rel_, t = t_;
    for (let i = i0; i < n; i++) {
      pc += inc; if (pc >= TS) pc -= TS;
      let x = pc + (Is + (I0 - Is) * ie) * SIN[pc | 0] * K; if (x < 0) x += TS; else if (x >= TS) x -= TS;
      const k = x | 0, sm = SIN[k] + (x - k) * (SIN[k + 1] - SIN[k]);
      let a; if (t < atk) a = t / atk; else { a = sus + (1 - sus) * de; de *= kdc; } ie *= ki;
      if (t >= off) { rel *= kr; if (rel < 1e-3) return true; }
      l[i] += sm * a * rel * g; t++;
    }
    pc_ = pc; ie_ = ie; de_ = de; rel_ = rel; t_ = t; return false;
  };
};
V.sub = (ev, B) => {          // basse ronde
  const b = B.bass, sr = SR / b.div, f = mtof(ev.m), inc = f * TS / sr, tab = wave('saw', f * b.div), g = ev.g, off = Math.round(ev.dur * sr), kz = 1 - Math.exp(-TAU * (ev.lp || 480) / sr), kr = Math.exp(-1 / (0.03 * sr)), kdc = Math.exp(-1 / (0.25 * sr)), atk = Math.round(0.006 * sr);
  let ph_ = 0, z_ = 0, z2_ = 0, t_ = 0, rel_ = 1, de_ = 1;
  return (i0, n) => {
    b.on = 1; const l = b.l; let ph = ph_, z = z_, z2 = z2_, t = t_, rel = rel_, de = de_;
    for (let i = i0; i < n; i++) {
      ph += inc; if (ph >= TS) ph -= TS; const j = ph | 0, fr = ph - j;
      z += kz * ((tab[j] + fr * (tab[j + 1] - tab[j])) - z); z2 += kz * (z - z2);
      let a; if (t < atk) a = t / atk; else { a = 0.7 + 0.3 * de; de *= kdc; }
      if (t >= off) { rel *= kr; if (rel < 1e-3) return true; }
      l[i] += ((SIN[j] + fr * (SIN[j + 1] - SIN[j])) + z2 * 0.9) * a * rel * g; t++;
    }
    ph_ = ph; z_ = z; z2_ = z2; t_ = t; rel_ = rel; de_ = de; return false;
  };
};
V.syn = (ev, B) => {          // synthé soustractif : basse, arpège, soliste
  const b = B[ev.b], sr = SR / b.div, f = mtof(ev.m), g = ev.g, T1 = wave(ev.w1 || 'saw', f * b.div), T2 = wave(ev.w2 || ev.w1 || 'saw', f * b.div), m2 = ev.mix2 == null ? 0.5 : ev.mix2, det = Math.pow(2, (ev.det || 0) / 1200);
  const fc0 = ev.fc0 || 3000, fc1 = ev.fc1 || fc0, kf = Math.exp(-16 / ((ev.ft || 0.08) * sr)), Rq = 1 / (ev.q || 1), atk = Math.max(4, Math.round((ev.at || 0.004) * sr)), kdc = Math.exp(-1 / ((ev.dt || 0.3) * sr)), sus = ev.sus == null ? 1 : ev.sus, kr = Math.exp(-1 / ((ev.rt || 0.05) * sr)), off = Math.round(ev.dur * sr);
  const vib = ev.vib ? ev.vib / 1200 * Math.LN2 : 0, pg = b.r ? pan2(ev.p || 0) : [1, 1], pl = pg[0], pr = pg[1], base = f * TS / sr, kg = Math.exp(-16 / (0.02 * sr)), linc = TAU * 5.4 * 16 / sr;
  let inc_ = base, gl_ = ev.from ? mtof(ev.from) / f : 1, p1_ = 0, p2_ = TS * 0.37, fe_ = 1, de_ = 1, rel_ = 1, t_ = 0, a1_ = 0, a2_ = 0, a3_ = 0, c1_ = 0, c2_ = 0, lph_ = 0;
  return (i0, n) => {
    b.on = 1; const l = b.l, r = b.r; let inc = inc_, gl = gl_, p1 = p1_, p2 = p2_, fe = fe_, de = de_, rel = rel_, t = t_, a1 = a1_, a2 = a2_, a3 = a3_, c1 = c1_, c2 = c2_, lph = lph_;
    for (let i = i0; i < n; i++) {
      if ((t & 15) === 0) {
        const gg = Math.tan(Math.PI * Math.min(0.45, (fc1 + (fc0 - fc1) * fe) / sr)); a1 = 1 / (1 + gg * (gg + Rq)); a2 = gg * a1; a3 = gg * a2; fe *= kf;
        let m = 1; if (gl !== 1) { gl = 1 + (gl - 1) * kg; if (Math.abs(gl - 1) < 1e-4) gl = 1; m = gl; }
        if (vib) { m *= 1 + vib * clamp((t / sr - 0.18) / 0.3, 0, 1) * Math.sin(lph); lph += linc; }
        inc = base * m;
      }
      p1 += inc; if (p1 >= TS) p1 -= TS; p2 += inc * det; if (p2 >= TS) p2 -= TS;
      let k = p1 | 0, x = T1[k] + (p1 - k) * (T1[k + 1] - T1[k]); k = p2 | 0; x += m2 * (T2[k] + (p2 - k) * (T2[k + 1] - T2[k]));
      const v3 = x - c2, v1 = a1 * c1 + a2 * v3, v2 = c2 + a2 * c1 + a3 * v3; c1 = 2 * v1 - c1; c2 = 2 * v2 - c2;
      let a; if (t < atk) a = t / atk; else { a = sus + (1 - sus) * de; de *= kdc; }
      if (t >= off) { rel *= kr; if (rel < 1e-3) return true; } else if (sus === 0 && de < 3e-3) return true;
      const y = v2 * a * rel * g; l[i] += y * pl; if (r) r[i] += y * pr; t++;
    }
    inc_ = inc; gl_ = gl; p1_ = p1; p2_ = p2; fe_ = fe; de_ = de; rel_ = rel; t_ = t; a1_ = a1; a2_ = a2; a3_ = a3; c1_ = c1; c2_ = c2; lph_ = lph; return false;
  };
};
V.pad = (ev, B) => {          // nappe : trois scies désaccordées, large en stéréo (filtrée sur sa piste)
  const b = B[ev.b || 'pad'], sr = SR / b.div, f = mtof(ev.m), T = wave('saw', f * 1.01 * b.div), g = ev.g, d = (ev.det == null ? 9 : ev.det) / 1200 * Math.LN2, ib = f * TS / sr, i1 = ib * (1 - d), i3 = ib * (1 + d);
  const atk = Math.max(16, Math.round((ev.at || 0.4) * sr)), off = Math.round(ev.dur * sr), rl = Math.max(16, Math.round((ev.rl || 0.9) * sr)), N = off + rl;
  let p1_ = (ev.m * 413.7) % TS, p2_ = (ev.m * 911.3 + 500) % TS, p3_ = (ev.m * 127.9 + 1200) % TS, t_ = 0;
  return (i0, n) => {
    b.on = 1; const l = b.l, r = b.r; let p1 = p1_, p2 = p2_, p3 = p3_, t = t_;
    for (let i = i0; i < n; i++) {
      p1 += i1; if (p1 >= TS) p1 -= TS; p2 += ib; if (p2 >= TS) p2 -= TS; p3 += i3; if (p3 >= TS) p3 -= TS;
      const s2 = T[p2 | 0] * 0.7, a = (t < atk ? t / atk : 1) * (t > off ? 1 - (t - off) / rl : 1) * g;
      l[i] += (T[p1 | 0] + s2) * a; r[i] += (T[p3 | 0] + s2) * a; if (++t >= N) return true;
    }
    p1_ = p1; p2_ = p2; p3_ = p3; t_ = t; return false;
  };
};
V.bell = (ev, B) => {         // cloche de verre : trois partiels sinus
  const b = B.bell, sr = SR / b.div, f = mtof(ev.m), g = ev.g, dec = ev.dec || 3, N = Math.round(dec * sr), pg = pan2(ev.p || 0), pl = pg[0], pr = pg[1];
  const w1 = TAU * f / sr, w2 = w1 * 2, w3 = w1 * 3.01, c1 = 2 * Math.cos(w1), c2 = 2 * Math.cos(w2), c3 = 2 * Math.cos(w3), k1 = Math.exp(-5 / (dec * sr)), k2 = Math.exp(-14 / (dec * sr)), k3 = Math.exp(-28 / (dec * sr));
  let y1_ = 0, z1_ = -Math.sin(w1), y2_ = 0, z2_ = -Math.sin(w2), y3_ = 0, z3_ = -Math.sin(w3), e1_ = g, e2_ = g * 0.28, e3_ = f * 3.01 < sr * 0.45 ? g * 0.1 : 0, t_ = 0;
  return (i0, n) => {
    b.on = 1; const l = b.l, r = b.r; let y1 = y1_, z1 = z1_, y2 = y2_, z2 = z2_, y3 = y3_, z3 = z3_, e1 = e1_, e2 = e2_, e3 = e3_, t = t_;
    for (let i = i0; i < n; i++) {
      let v = c1 * y1 - z1; z1 = y1; y1 = v; v = c2 * y2 - z2; z2 = y2; y2 = v; v = c3 * y3 - z3; z3 = y3; y3 = v;
      const x = y1 * e1 + y2 * e2 + y3 * e3; e1 *= k1; e2 *= k2; e3 *= k3; l[i] += x * pl; r[i] += x * pr;
      if (++t >= N) return true;
    }
    y1_ = y1; z1_ = z1; y2_ = y2; z2_ = z2; y3_ = y3; z3_ = z3; e1_ = e1; e2_ = e2; e3_ = e3; t_ = t; return false;
  };
};
V.pno = (ev, B) => {          // piano feutré : corps + attaque brillante qui s'éteint vite
  const P = ptab(), b = B.pno, sr = SR / b.div, m = ev.m, f = mtof(m), inc = f * TS / sr, inc2 = inc * 1.0011, g = ev.g, tau = 2.4 * Math.pow(2, -(m - 60) / 26), kb = Math.exp(-1 / (tau * sr));
  const fb = f * b.div, body = m < 50 ? P.low : P.body, br = P.br[fb < 1100 ? 0 : fb < 1950 ? 1 : 2], kbr = Math.exp(-1 / ((0.06 + tau * 0.05) * sr)), off = Math.round(ev.dur * sr), kr = Math.exp(-1 / (0.11 * sr)), pg = pan2(clamp((m - 64) / 50, -0.4, 0.4)), pl = pg[0], pr = pg[1], atk = Math.round(0.003 * sr);
  let p1_ = 0, p2_ = TS * 0.3, p3_ = 0, e_ = 0, eb_ = (0.3 + g * 1.1) * clamp(1.25 - (m - 48) / 60, 0.35, 1.2), rel_ = 1, t_ = 0;
  return (i0, n) => {
    b.on = 1; const l = b.l, r = b.r; let p1 = p1_, p2 = p2_, p3 = p3_, e = e_, eb = eb_, rel = rel_, t = t_;
    for (let i = i0; i < n; i++) {
      e = t < atk ? (t + 1) / atk : e * kb;
      p1 += inc; if (p1 >= TS) p1 -= TS; p2 += inc2; if (p2 >= TS) p2 -= TS;
      let k = p1 | 0, x = body[k] + (p1 - k) * (body[k + 1] - body[k]); k = p2 | 0; x += 0.5 * (body[k] + (p2 - k) * (body[k + 1] - body[k]));
      if (eb > 2e-4) { p3 += inc; if (p3 >= TS) p3 -= TS; k = p3 | 0; x += eb * (br[k] + (p3 - k) * (br[k + 1] - br[k])); eb *= kbr; }
      if (t >= off) { rel *= kr; if (rel < 1e-3) return true; }
      if (e < 3e-4 && t > atk) return true;
      const y = x * e * rel * g; l[i] += y * pl; r[i] += y * pr; t++;
    }
    p1_ = p1; p2_ = p2; p3_ = p3; e_ = e; eb_ = eb; rel_ = rel; t_ = t; return false;
  };
};
V.gtr = (ev, B) => {          // corde pincée (Karplus-Strong accordé)
  const b = B.gtr, f = mtof(ev.m) * (ev.dt || 1), D = SR / f - 0.5, Di = Math.floor(D), fr = D - Di, L = Di + 3, buf = new Float32Array(L);
  const T60 = clamp(5 * Math.pow(82.4 / f, 0.45), 1.5, 5), gk = Math.pow(0.001, 1 / (f * T60)), S = 0.5, off = Math.round(ev.dur * SR), kr = dk(0.02), N = Math.round(Math.min(4.2, T60 * 0.9) * SR), pg = pan2(ev.p || 0), g = ev.g, pl = pg[0] * g, pr = pg[1] * g;
  { // excitation : bruit adouci, peigne de position d'attaque, moyenne nulle
    const a = clamp((0.2 + (ev.m - 40) * 0.013) * (0.75 + g), 0.15, 0.85), tmp = new Float32Array(L); let s = seedOf(ev.o), z = 0, z2 = 0;
    for (let i = 0; i < L * 2; i++) { s = lcg(s); z += a * (s * U - z); z2 += a * (z - z2); if (i >= L) tmp[i - L] = z2; }
    const pk = Math.max(1, Math.round(L * 0.17)); let mean = 0, mx = 0;
    for (let i = 0; i < L; i++) { buf[i] = tmp[i] - tmp[(i + L - pk) % L]; mean += buf[i]; }
    mean /= L; for (let i = 0; i < L; i++) { buf[i] -= mean; const v = Math.abs(buf[i]); if (v > mx) mx = v; }
    for (let i = 0; i < L; i++) buf[i] /= mx || 1;
  }
  let w_ = 0, t_ = 0, rel_ = 1;
  return (i0, n) => {
    b.on = 1; const l = b.l, r = b.r; let w = w_, t = t_, rel = rel_;
    for (let i = i0; i < n; i++) {
      let j = w + 1; if (j >= L) j -= L; const c = buf[j]; if (++j >= L) j -= L; const bq = buf[j]; if (++j >= L) j -= L; const a = buf[j];
      const p0 = a + fr * (bq - a), p1 = bq + fr * (c - bq), y = gk * ((1 - S) * p0 + S * p1);
      buf[w] = y; if (++w >= L) w = 0;
      if (t >= off) { rel *= kr; if (rel < 1e-3) return true; }
      const v = y * rel * (t < 16 ? t / 16 : 1); l[i] += v * pl; r[i] += v * pr;
      if (++t >= N) return true;
    }
    w_ = w; t_ = t; rel_ = rel; return false;
  };
};
V.stab = (ev, B) => {         // accord bref (house)
  const b = B.stab, ms = ev.ms, K = ms.length, g = ev.g / Math.sqrt(K), dec = ev.dec || 0.2, N = Math.round((dec + 0.05) * SR), kd = Math.exp(Math.log(1e-3) / (dec * SR)), organ = !!ev.organ, fc0 = ev.fc || 3200, kf = Math.pow(dk(dec / 3), 16), Rq = 1 / 1.5, K2 = K * 2;
  const inc = new Float64Array(K2), ph = new Float64Array(K2), tabs = [];
  ms.forEach((m, j) => { const f = mtof(m), ib = f * TS / SR; inc[j * 2] = ib * (organ ? 1 : 0.996); inc[j * 2 + 1] = ib * (organ ? 2 : 1.004); ph[j * 2] = (m * 331.7) % TS; ph[j * 2 + 1] = (m * 173.1) % TS; const T = organ ? SIN : wave('saw', f); tabs.push(T, T); });
  const m2 = organ ? 0.5 : 1;
  let amp_ = 0, t_ = 0, fe_ = 1, a1_ = 0, a2_ = 0, a3_ = 0, c1_ = 0, c2_ = 0;
  return (i0, n) => {
    b.on = 1; const l = b.l; let amp = amp_, t = t_, fe = fe_, a1 = a1_, a2 = a2_, a3 = a3_, c1 = c1_, c2 = c2_;
    for (let i = i0; i < n; i++) {
      if ((t & 15) === 0) { const gg = Math.tan(Math.PI * Math.min(0.45, (450 + (fc0 - 450) * fe) / SR)); a1 = 1 / (1 + gg * (gg + Rq)); a2 = gg * a1; a3 = gg * a2; fe *= kf; }
      let x = 0;
      for (let j = 0; j < K2; j++) { const T = tabs[j]; let p = ph[j] + inc[j]; if (p >= TS) p -= TS; ph[j] = p; const k = p | 0, v = T[k] + (p - k) * (T[k + 1] - T[k]); x += (j & 1) ? v * m2 : v; }
      if (!organ) { const v3 = x - c2, v1 = a1 * c1 + a2 * v3, v2 = c2 + a2 * c1 + a3 * v3; c1 = 2 * v1 - c1; c2 = 2 * v2 - c2; x = v2; }
      amp = t < 64 ? g * t / 64 : amp * kd; l[i] += x * amp; if (++t >= N) return true;
    }
    amp_ = amp; t_ = t; fe_ = fe; a1_ = a1; a2_ = a2; a3_ = a3; c1_ = c1; c2_ = c2; return false;
  };
};
V.nz = (ev, B) => {           // bruit sculpté : pluie, vague, souffle, montée, cymbale
  const b = B[ev.b], N = Math.round(ev.dur * SR), ctl = ev.ctl, type = ev.ft || 0, Rq = 1 / (ev.q || 0.7), st = !!b.r, c = [0, 1000, 0];
  let s1_ = seedOf(ev.o), s2_ = lcg(s1_ ^ 0x2545F491), t_ = 0, g_ = 0, dg_ = 0, a1_ = 0, a2_ = 0, a3_ = 0, c1_ = 0, c2_ = 0, e1_ = 0, e2_ = 0, pl_ = 1, pr_ = 1;
  return (i0, n) => {
    b.on = 1; const l = b.l, r = b.r; let s1 = s1_, s2 = s2_, t = t_, g = g_, dg = dg_, a1 = a1_, a2 = a2_, a3 = a3_, c1 = c1_, c2 = c2_, e1 = e1_, e2 = e2_, pl = pl_, pr = pr_;
    for (let i = i0; i < n; i++) {
      if ((t & 31) === 0) {
        ctl(t / SR, c); if (t === 0) g = c[0]; dg = (c[0] - g) / 32;
        if (type) { const gg = Math.tan(Math.PI * clamp(c[1] / SR, 0.0006, 0.45)); a1 = 1 / (1 + gg * (gg + Rq)); a2 = gg * a1; a3 = gg * a2; }
        if (st && c[2]) { const a = (clamp(c[2], -1, 1) + 1) * Math.PI / 4; pl = Math.cos(a) * 1.414; pr = Math.sin(a) * 1.414; }
      }
      g += dg; s1 = lcg(s1); let x = s1 * U;
      if (type) { const v3 = x - c2, v1 = a1 * c1 + a2 * v3, v2 = c2 + a2 * c1 + a3 * v3; c1 = 2 * v1 - c1; c2 = 2 * v2 - c2; x = type === 1 ? v2 : type === 3 ? Rq * v1 : x - Rq * v1 - v2; }
      if (st) {
        s2 = lcg(s2); let y = s2 * U;
        if (type) { const v3 = y - e2, v1 = a1 * e1 + a2 * v3, v2 = e2 + a2 * e1 + a3 * v3; e1 = 2 * v1 - e1; e2 = 2 * v2 - e2; y = type === 1 ? v2 : type === 3 ? Rq * v1 : y - Rq * v1 - v2; }
        l[i] += x * g * pl; r[i] += y * g * pr;
      } else l[i] += x * g;
      if (++t >= N) return true;
    }
    s1_ = s1; s2_ = s2; t_ = t; g_ = g; dg_ = dg; a1_ = a1; a2_ = a2; a3_ = a3; c1_ = c1; c2_ = c2; e1_ = e1; e2_ = e2; pl_ = pl; pr_ = pr; return false;
  };
};
V.crackle = (ev, B) => {      // souffle et craquements de vinyle
  const b = B.crk, N = Math.round(ev.dur * SR); let s_ = seedOf(ev.o), a1_ = 0, a2_ = 0, t_ = 0;
  return (i0, n) => {
    b.on = 1; const l = b.l, r = b.r; let s = s_, a1 = a1_, a2 = a2_, t = t_;
    for (let i = i0; i < n; i++) {
      s = lcg(s); const h1 = s * U; s = lcg(s); const h2 = s * U; s = lcg(s);
      if ((s >>> 8) < 4700) { s = lcg(s); const v = (0.08 + 0.5 * ((s >>> 8) / 16777216) * (((s >>> 16) & 255) / 255)) * (s & 64 ? 1 : -1); if (s & 128) a1 = v; else a2 = v; }
      l[i] += h1 * 0.014 + a1; r[i] += h2 * 0.014 + a2; a1 = a1 > 1e-6 || a1 < -1e-6 ? a1 * 0.7 : 0; a2 = a2 > 1e-6 || a2 < -1e-6 ? a2 * 0.7 : 0;
      if (++t >= N) return true;
    }
    s_ = s; a1_ = a1; a2_ = a2; t_ = t; return false;
  };
};

/* ---------- solfège ---------- */
const SC = { maj: [0, 2, 4, 5, 7, 9, 11], min: [0, 2, 3, 5, 7, 8, 10], dor: [0, 2, 3, 5, 7, 9, 10], lyd: [0, 2, 4, 6, 7, 9, 11], pmaj: [0, 2, 4, 7, 9], pmin: [0, 3, 5, 7, 10] };
const CH = { maj: [0, 4, 7], min: [0, 3, 7], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], dom7: [0, 4, 7, 10], m9: [0, 3, 7, 10, 14], maj9: [0, 4, 7, 11, 14], dom9: [0, 4, 7, 10, 14] };
const deg = (sc, root, d) => { const n = sc.length, o = Math.floor(d / n); return root + sc[((d % n) + n) % n] + 12 * o; };
const voiceIn = (pcRoot, ivs, lo) => ivs.map(iv => lo + ((pcRoot + iv - lo) % 12 + 12) % 12).sort((a, b) => a - b);
const isCT = (k, d) => { const x = ((k - d) % 7 + 7) % 7; return x === 0 || x === 2 || x === 4; };
const nearCT = (k, d) => { for (let o = 0; o < 4; o++) { if (isCT(k + o, d)) return k + o; if (isCT(k - o, d)) return k - o; } return k; };
// Titles and descriptions of the pieces, in the app's two languages. Both lists of a pair have
// the same length: the same draw picks the same entry, so a piece has its title in either language.
const TXT: Record<MusicLang, any> = {
  fr: { maj: ['do', 'ré bémol', 'ré', 'mi bémol', 'mi', 'fa', 'fa dièse', 'sol', 'la bémol', 'la', 'si bémol', 'si'], min: ['do', 'do dièse', 'ré', 'mi bémol', 'mi', 'fa', 'fa dièse', 'sol', 'sol dièse', 'la', 'si bémol', 'si'],
    major: 'majeur', minor: 'mineur', modes: { lyd: 'lydien', maj: 'majeur', dor: 'dorien', min: 'mineur' }, noTempo: 'Sans tempo', waltz: ', à trois temps', no: 'n° ',
    shapes: (k, capo) => 'formes de ' + k + (capo ? ' au capo ' + capo : ''), keys: ['sol', 'do', 'ré', 'la', 'mi mineur', 'la mineur'],
    rain: (heavy, n) => (heavy ? 'Averse soutenue' : 'Averse légère') + (n ? ', ' + n + (n > 1 ? ' coups de tonnerre' : ' coup de tonnerre') : ', sans tonnerre'),
    waves: (n, per) => n + ' vagues, une toutes les ' + per + ' s' },
  en: { maj: ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'], min: ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'],
    major: 'major', minor: 'minor', modes: { lyd: 'Lydian', maj: 'major', dor: 'Dorian', min: 'minor' }, noTempo: 'No tempo', waltz: ', waltz time', no: 'No. ',
    shapes: (k, capo) => k + ' shapes' + (capo ? ', capo ' + capo : ''), keys: ['G', 'C', 'D', 'A', 'E minor', 'A minor'],
    rain: (heavy, n) => (heavy ? 'Heavy rain' : 'Light rain') + (n ? ', ' + n + (n > 1 ? ' claps of thunder' : ' clap of thunder') : ', no thunder'),
    waves: (n, per) => n + ' waves, one every ' + per + ' s' }
};
const tx = (lang): any => TXT[lang === 'fr' ? 'fr' : 'en'];
const keyName = (pc, minor, lang) => { const T = tx(lang); return (minor ? T.min : T.maj)[pc] + ' ' + (minor ? T.minor : T.major); };
const bpmOf = bpm => bpm + ' BPM';
// A pair of word lists, [French, English]: one draw, the same entry in both.
const pick2 = (R, pair, lang) => { const i = Math.floor(R.f() * pair[0].length); return pair[lang === 'fr' ? 0 : 1][i]; };
const mkPlan = () => { const ev = []; return { ev, add: (t, v, o) => { o.t = t < 0 ? 0 : t; o.v = v; ev.push(o); return o; } }; };
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

/* ---------- stations ---------- */
const STN: Record<string, any> = {};

/* Lo-fi : claviers électriques, batterie feutrée, bande qui pleure, vinyle qui craque */
const LOFI = {
  maj: [[[2, 'm7'], [7, 'dom9'], [0, 'maj7'], [9, 'm7']], [[0, 'maj7'], [9, 'm7'], [2, 'm9'], [7, 'dom7']], [[5, 'maj7'], [4, 'm7'], [2, 'm7'], [0, 'maj9']], [[0, 'maj9'], [4, 'm7'], [5, 'maj7'], [7, 'dom9']]],
  min: [[[0, 'm9'], [5, 'm7'], [10, 'dom9'], [3, 'maj7']], [[0, 'm7'], [8, 'maj7'], [3, 'maj7'], [10, 'dom7']], [[8, 'maj7'], [10, 'dom7'], [0, 'm9'], [0, 'm7']], [[0, 'm9'], [3, 'maj7'], [8, 'maj7'], [7, 'm7']]],
  kicks: [[0, 10], [0, 7, 10], [0, 8, 11], [0, 3, 10], [0, 6, 10]],
  n: [['Café froid', 'Dernier métro', 'Balcon', 'Cassette', 'Polaroïd', 'Lampadaire', 'Trottoir mouillé', 'Canapé', 'Carnet', 'Fenêtre ouverte', 'Station-service', 'Dimanche'],
    ['Cold coffee', 'Last train', 'Balcony', 'Cassette', 'Polaroid', 'Streetlight', 'Wet pavement', 'Couch', 'Notebook', 'Open window', 'Gas station', 'Sunday']],
  q: [['en sourdine', 'de minuit', 'au ralenti', 'sous la pluie', 'à contre-jour', 'sans bruit', 'du troisième étage', 'en pyjama', 'à deux heures du matin', 'par temps gris', 'sur écoute', 'en boucle'],
    ['on mute', 'at midnight', 'in slow motion', 'in the rain', 'against the light', 'without a sound', 'on the third floor', 'in pyjamas', 'at two in the morning', 'on a grey day', 'on hold', 'on repeat']]
};
STN.lofi = {
  plan(R, Rt, seed, lang) {
    const bpm = R.int(68, 86), spb = 60 / bpm, bar = spb * 4, s16 = spb / 4, sw = R.range(0.1, 0.2) * s16;
    const pc = R.pick([0, 2, 3, 5, 7, 8, 10]), minor = R.chance(0.5), prog = R.pick(minor ? LOFI.min : LOFI.maj), kp = R.pick(LOFI.kicks), pent = minor ? SC.pmin : SC.pmaj;
    const { ev, add } = mkPlan(), kicks = [], NB = 40, T = (b, s) => b * bar + s * s16 + (s & 1 ? sw : 0);
    const slots = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28];
    const motif = () => { const n = R.int(4, 6), on = []; while (on.length < n) { const s = R.pick(slots); if (!on.includes(s)) on.push(s); } on.sort((a, b) => a - b); let d = R.int(2, 5); return on.map((s, i) => { d = clamp(d + R.pick([-2, -1, -1, 1, 1, 2]), 0, 7); return { s, d, n: Math.min(4, (i + 1 < on.length ? on[i + 1] : 32) - s) }; }); };
    const mA = motif(), mB = motif();
    for (let b = 0; b < NB; b++) {
      const sec = b < 4 ? 0 : b < 12 ? 1 : b < 20 ? 2 : b < 28 ? 3 : b < 36 ? 4 : 5, ch = prog[b % 4], cpc = (pc + ch[0]) % 12;
      const vo = voiceIn(cpc, CH[ch[1]].slice(1), 55); vo.unshift(43 + ((cpc - 43) % 12 + 12) % 12);
      const st = R.range(0.012, 0.026);
      vo.forEach((m, i) => add(T(b, 0) + i * st, 'ep', { m, dur: bar * 0.95 - i * st, g: i ? 0.24 : 0.18 }));
      if (sec && sec < 5 && R.chance(0.45)) { const s = R.pick([6, 10]); vo.slice(1).forEach((m, i) => add(T(b, s) + i * st, 'ep', { m, dur: (16 - s) * s16 * 0.9, g: 0.14 })); }
      const full = sec === 1 || sec === 2 || sec === 4 || (sec === 3 && b >= 24), light = (sec === 3 && b < 24) || (sec === 5 && b < 38);
      if (full) {
        for (const s of kp) { kicks.push(T(b, s)); add(T(b, s), 'kick', { g: s ? 0.62 : 0.75, f0: 140, f1: 46, dec: 0.32, click: 0.3 }); }
        for (const s of [4, 12]) add(T(b, s) + 0.012, 'snare', { g: 0.6, dec: 0.17, f: 200, o: R.f() });
        if (R.chance(0.22)) add(T(b, 15), 'snare', { g: 0.13, dec: 0.1, f: 200, o: R.f() });
        if (b % 8 === 7) { kicks.push(T(b, 13)); add(T(b, 13), 'kick', { g: 0.48, f0: 140, f1: 46, dec: 0.3, click: 0.3 }); add(T(b, 14), 'snare', { g: 0.22, dec: 0.12, f: 200, o: R.f() }); }
      }
      if (full || light) for (let s = 0; s < 16; s += 2) {
        if (R.chance(0.08)) continue; const open = s === 14 && R.chance(0.25);
        add(T(b, s) + R.range(-0.005, 0.006), 'hit', { b: 'hat', g: (s % 4 ? 0.6 : 0.8) * R.range(0.8, 1.15) * (light ? 0.7 : 1), dec: open ? 0.2 : 0.05, o: R.f() });
        if (R.chance(0.12)) add(T(b, s + 1), 'hit', { b: 'hat', g: 0.18, dec: 0.035, o: R.f() });
      }
      if (sec >= 1 && (sec < 5 || b < 38)) kp.forEach((s, i) => { const nx = i + 1 < kp.length ? kp[i + 1] : 16; let m = 36 + cpc; if (i && i === kp.length - 1) { const r = R.f(); if (r < 0.25) m += 7; else if (r < 0.4) m += 12; } add(T(b, s), 'sub', { m, dur: Math.min(6, nx - s) * s16 * 0.92, g: 0.16 }); });
      if (sec === 2 || sec === 4 || (sec === 3 && b >= 24)) { const ph = (b % 4) < 2 ? mA : mB; for (const nt of ph) if ((nt.s >> 4) === (b & 1)) add(T(b, nt.s & 15) + 0.01, 'syn', { b: 'mel', m: deg(pent, 60 + pc, nt.d), dur: nt.n * s16 * 0.95, g: 0.19, w1: 'tri', w2: 'tri', mix2: 0.5, det: 5, fc0: 2400, q: 0.7, at: 0.02, dt: 0.4, sus: 0.6, rt: 0.12, vib: 5 }); }
    }
    kicks.sort((a, b) => a - b);
    const dur = NB * bar + 1.6;
    add(0, 'crackle', { dur, o: R.f() });
    return { ev, dur, fade: 3.2, loud: 0.13, title: pick2(Rt, LOFI.n, lang) + ' ' + pick2(Rt, LOFI.q, lang), sub: bpmOf(bpm) + ', ' + keyName(pc, minor, lang), kicks, spb, bar, lpf: R.range(8000, 10500), ph: R.range(0, 6) };
  },
  mix(P) {
    const B = { kick: mono(), snr: mono(), hat: mono(), keys: mono(4), bass: mono(2), mel: mono(2), crk: stereo() }, M = mkMix({ rt: 1.3, damp: 0.5, size: 0.8, pre: 0.008, echo: [P.spb * 0.75, 0.28, 2200, 0] });
    const fS = new Biquad('bp', 1900, 0.7), fH = new Biquad('hp', 6000, 0.7), fK = new Biquad('lp', 700, 0.6), fB = new Biquad('lp', 1800, 0.6), fM = new Biquad('lp', 2600, 0.6), fC1 = new Biquad('bp', 2600, 0.5), fC2 = new Biquad('bp', 2600, 0.5), mL = new Biquad('lp', P.lpf, 0.5), mR = new Biquad('lp', P.lpf, 0.5);
    const wow = new Wow(0.012, 0.0016, 0.45, 0.00006, 5.4, P.ph), pump = new Pump(P.kicks, 0.11), intro = 4 * P.bar * SR, te = 2 * Math.sin(Math.PI * 3.1 / SR); let opened = false, ts = 0, tc = 1;
    return { B, run(oL, oR, o, n) {
      M.begin(oL, oR, o, n); pump.gen(n, o);
      if (M.live(B.kick)) M.out(B.kick, 0.95);
      if (M.live(B.snr)) { fS.run(B.snr.L, n); M.out(B.snr, 1.6); M.rv(B.snr, 0.4); }
      if (M.live(B.hat)) { fH.run(B.hat.L, n); M.outP(B.hat, 1.1, 1.5); }
      if (M.live(B.keys)) {
        const l = B.keys.L;
        if (!opened) { fK.set('lp', o < intro ? 800 * Math.pow(3200 / 800, o / intro) : 3200, 0.6); if (o >= intro) opened = true; }
        wow.run(l, n); fK.run(l, n); pump.apply(l, null, n, 0.3); M.rv(B.keys, 0.3);
        let s1 = ts, c1 = tc; for (let i = 0; i < n; i++) { s1 += te * c1; c1 -= te * s1; const x = l[i], s = s1 * 0.3; oL[o + i] += x * (0.95 + s); oR[o + i] += x * (0.95 - s); } ts = s1; tc = c1;
      }
      if (M.live(B.bass)) { fB.run(B.bass.L, n); pump.apply(B.bass.L, null, n, 0.15); M.out(B.bass, 1); }
      if (M.live(B.mel)) { fM.run(B.mel.L, n); pump.apply(B.mel.L, null, n, 0.3); M.outP(B.mel, 1.1, 0.8); M.dl(B.mel, 0.6); M.rv(B.mel, 0.4); }
      if (M.live(B.crk)) { fC1.run(B.crk.L, n); fC2.run(B.crk.R, n); M.out(B.crk, 0.6); }
      M.end(0.42, 0.22, 0.3); mL.run(oL, n, o); mR.run(oR, n, o);
    } };
  }
};

/* Ambient : nappes lentes, cloches de verre, grande réverbération */
const AMB = { n: [['Brume', 'Altitude', 'Lichen', 'Aurore', 'Glacier', 'Phare', 'Marée basse', 'Verre dépoli', 'Plaine', 'Halo', 'Nuage bas', 'Sel'],
    ['Mist', 'Altitude', 'Lichen', 'Dawn', 'Glacier', 'Lighthouse', 'Low tide', 'Frosted glass', 'Plain', 'Halo', 'Low cloud', 'Salt']], q: [['en suspens', 'à l’aube', 'sans horizon', 'au-dessus des toits', 'en apesanteur', 'à marée haute', 'dans le blanc', 'du grand nord', 'en dérive', 'à perte de vue', 'sous la surface', 'en clair-obscur'],
    ['suspended', 'at daybreak', 'with no horizon', 'above the rooftops', 'weightless', 'at high tide', 'in the white', 'from the far north', 'adrift', 'as far as the eye can see', 'below the surface', 'in half-light']] };
STN.ambient = {
  plan(R, Rt, seed, lang) {
    const pc = R.int(0, 11), mode = R.pick(['lyd', 'maj', 'dor', 'min']), sc = SC[mode], minor = mode === 'dor' || mode === 'min';
    const C = R.range(10, 13.5), n = R.int(9, 11), pool = minor ? [0, 5, 3, 6, 2] : [0, 3, 5, 4, 1];
    const seq = [0]; while (seq.length < n - 1) { let d; do d = R.pick(pool); while (d === seq[seq.length - 1]); seq.push(d); } if (seq[n - 2] === 0) seq[n - 2] = pool[1]; seq.push(0);
    const base = pc > 6 ? 36 + pc : 48 + pc, { ev, add } = mkPlan();
    seq.forEach((d, i) => {
      const t = i * C, len = i === n - 1 ? C + 4 : C; let tn = [deg(sc, base, d), deg(sc, base, d + 4), deg(sc, base, d + 9), deg(sc, base, d + (R.chance(0.5) ? 13 : 8))]; if (tn[0] > 55) tn = tn.map(x => x - 12);
      tn.forEach((m, k) => add(t, 'pad', { m, dur: len, at: 4.5, rl: 6, g: 0.05 / (1 + k * 0.2) }));
      add(t, 'pad', { m: tn[0] - 12, dur: len, at: 4.5, rl: 6, g: 0.04, det: 4 });
    });
    const total = n * C + 4; let tb = R.range(3, 6);
    while (tb < total - 5) {
      const d = seq[Math.min(n - 1, Math.floor(tb / C))], k = R.int(1, 3); let q = d + 14 + R.pick([0, 2, 4, 7, 9]);
      for (let j = 0; j < k; j++) { let m = deg(sc, base, q); while (m > 93) m -= 12; while (m < 69) m += 12; add(tb + j * R.range(0.22, 0.5), 'bell', { m, g: R.range(0.05, 0.1), dec: R.range(3, 5), p: R.range(-0.6, 0.6) }); q += R.pick([-2, -1, 1, 2, 2]); }
      tb += R.range(1.6, 5.2);
    }
    const dur = total + 9, ph = R.range(0, 6.28);
    add(0, 'nz', { b: 'air', dur, o: R.f(), ctl: (t, c) => { c[0] = (0.5 + 0.5 * Math.sin(0.09 * t + ph)) * Math.min(1, t / 5); } });
    return { ev, dur, fade: 6, loud: 0.085, ph, title: pick2(Rt, AMB.n, lang) + ' ' + pick2(Rt, AMB.q, lang), sub: tx(lang).noTempo + ', ' + (minor ? tx(lang).min : tx(lang).maj)[pc] + ' ' + tx(lang).modes[mode] };
  },
  mix(P) {
    const B = { pad: stereo(4), bell: stereo(2), air: stereo() }, M = mkMix({ rt: 6, damp: 0.45, size: 1.5, pre: 0.02, echo: [0.62, 0.5, 2400, 1] });
    const a1 = new Biquad('bp', 1500, 0.5), a2 = new Biquad('bp', 1500, 0.5), pf = [0, 1, 2, 3].map(() => new Biquad('lp', 800, 0.6)), lf = new LFO(0.021 * BS, P.ph);
    return { B, run(oL, oR, o, n) {
      M.begin(oL, oR, o, n);
      const fc = 880 * Math.pow(2, 0.8 * lf.step());
      if (M.live(B.pad)) { for (const u of pf) u.set('lp', fc, 0.6); pf[0].run(B.pad.L, n); pf[1].run(B.pad.L, n); pf[2].run(B.pad.R, n); pf[3].run(B.pad.R, n); M.out(B.pad, 0.75); M.rv(B.pad, 0.8); }
      if (M.live(B.bell)) { M.out(B.bell, 0.6); M.dl(B.bell, 0.7); M.rv(B.bell, 0.8); }
      if (M.live(B.air)) { a1.run(B.air.L, n); a2.run(B.air.R, n); M.out(B.air, 0.03); }
      M.end(0.5, 0.35, 0.4);
    } };
  }
};

/* Piano : main gauche arpégée, mélodie chantante, rubato en fin de phrase */
const PNO = {
  maj: [[0, 4, 5, 3], [5, 3, 0, 4], [0, 5, 3, 4], [0, 2, 3, 4], [3, 0, 4, 5]], min: [[0, 5, 2, 6], [0, 3, 5, 4], [0, 6, 5, 6], [5, 6, 0, 0], [0, 2, 6, 3]],
  c: [['r', 'f', 'o', 't', 'o', 'f', 'o', 'f'], ['r', 'f', 't', 'f', 'o', 'f', 't', 'f'], ['r', 'o', 't', 'F', 't', 'o', 't', 'o'], ['r', 0, 'f', 0, 'o', 0, 't', 0]],
  w: [['r', 'f', 'o', 't', 'o', 'f', 'r', 'f', 'o', 't', 'F', 't'], ['r', 0, 'ft', 0, 'ft', 0, 'r', 0, 'ft', 0, 'ft', 0], ['r', 'f', 't', 'f', 'o', 'f', 'r', 'f', 't', 'F', 't', 'f']],
  cc: [[2, 2], [2, 1, 1], [1, 1, 2], [3, 1], [1.5, 0.5, 2], [1, 1, 1, 1], [1.5, 0.5, 1, 1], [4]], cw: [[3], [2, 1], [1, 2], [1, 1, 1], [1.5, 0.5, 1], [2, 0.5, 0.5]],
  f4: [['Prélude', 'Nocturne', 'Berceuse', 'Romance', 'Étude', 'Impromptu', 'Rêverie'],
    ['Prelude', 'Nocturne', 'Lullaby', 'Romance', 'Study', 'Impromptu', 'Reverie']], f3: [['Valse', 'Valse lente', 'Petite valse'],
    ['Waltz', 'Slow waltz', 'Little waltz']]
};
STN.piano = {
  plan(R, Rt, seed, lang) {
    const waltz = R.chance(0.4), bpb = waltz ? 3 : 4, bpm = waltz ? R.int(88, 108) : R.int(58, 72), spb = 60 / bpm, minor = R.chance(0.5), pc = R.int(0, 11), sc = minor ? SC.min : SC.maj, tonic = 48 + pc;
    const pool = minor ? PNO.min : PNO.maj, pa = R.pick(pool); let pb; do pb = R.pick(pool); while (pb === pa);
    const bpc = waltz ? 2 : 1, slots = [].concat(pa, pa, pa, pa, pb, pb, pa, pa, [0, 0]), NB = slots.length * bpc, L = 8 * bpc, bt = [0], e8 = bpb * 2;
    for (let b = 0; b < NB; b++) bt.push(bt[b] + bpb * spb * (b >= 32 * bpc ? 1.14 : b % L === L - 1 ? 1.07 : 1 + R.range(-0.012, 0.012)));
    const lpat = R.pick(waltz ? PNO.w : PNO.c), { ev, add } = mkPlan(), hum = () => R.range(-0.008, 0.01);
    for (let ci = 0; ci < 32; ci++) {
      const d = slots[ci], b0 = ci * bpc, tEnd = bt[b0 + bpc], dyn = [0.9, 1, 1.06, 0.95][ci >> 3];
      let r = deg(sc, tonic - 12, d); if (r > 50) r -= 12;
      const i3 = deg(sc, 0, d + 2) - deg(sc, 0, d), i5 = deg(sc, 0, d + 4) - deg(sc, 0, d), tone = { r: [r], f: [r + i5], o: [r + 12], t: [r + 12 + i3], F: [r + 12 + i5], ft: [r + i5, r + 12 + i3] };
      lpat.forEach((tok, s) => { if (!tok) return; const b = b0 + ((s / e8) | 0), bd = (bt[b + 1] - bt[b]) / e8, t = bt[b] + (s % e8) * bd + hum(); for (const m of tone[tok]) add(t, 'pno', { m, dur: tEnd - t + 0.12, g: (s % e8 === 0 ? 0.36 : s % 2 === 0 ? 0.26 : 0.21) * R.range(0.9, 1.1) * dyn }); });
    }
    const kmin = Math.ceil((66 - tonic) * 7 / 12), kmax = Math.floor((88 - tonic) * 7 / 12), cells = waltz ? PNO.cw : PNO.cc;
    const mot = () => { const r = R.pick(cells); return { r, st: r.map((_, i) => i ? R.pick([-2, -1, -1, -1, 1, 1, 1, 2, 0]) : 0) }; };
    const gen = (prog, anchor) => {
      const m1 = mot(), m2 = mot(), m3 = mot(), out = []; let k = anchor;
      for (let j = 0; j < L; j++) {
        const d = prog[((j / bpc) | 0) % 4];
        if (j === L - 1) { k = nearCT(k, d); for (const o of [0, 1, -1, 2, -2]) if (((k + o - d) % 7 + 7) % 7 === 0) { k += o; break; } out.push({ j, beat: 0, beats: bpb, k }); continue; }
        const m = [m1, m2, m1, m3][j % 4]; let beat = 0;
        m.r.forEach((bts, i) => { k = i ? k + (j % 8 >= 4 && m === m2 && i === m.r.length - 1 ? -m.st[i] : m.st[i]) : nearCT(k, d); if (k < kmin) k += 2; if (k > kmax) k -= 2; out.push({ j, beat, beats: bts, k }); beat += bts; });
      }
      return out;
    };
    const melA = gen(pa, kmin + 4), melB = gen(pb, kmin + 7);
    [melA, melA, melB, melA].forEach((mel, s) => {
      const dyn = [0.9, 1, 1.08, 0.95][s];
      for (const nt of mel) {
        const b = s * L + nt.j, bd = (bt[b + 1] - bt[b]) / bpb, t = bt[b] + nt.beat * bd + hum(), v = (0.42 + 0.13 * Math.sin(Math.PI * nt.j / L) + R.range(-0.04, 0.04)) * dyn, m = deg(sc, tonic, nt.k), dur = Math.max(0.25, nt.beats * bd + 0.1);
        add(t, 'pno', { m, dur, g: v });
        if (s === 1 && nt.beats >= 1) add(t + 0.006, 'pno', { m: deg(sc, tonic, nt.k - 5), dur, g: v * 0.55 });
        if (s === 3 && nt.beats >= 1.5 && m + 12 <= 93) add(t + 0.004, 'pno', { m: m + 12, dur, g: v * 0.45 });
      }
    });
    { const t0 = bt[32 * bpc], tE = bt[NB] + 1.2; let r = deg(sc, tonic - 12, 0); if (r > 50) r -= 12; [r, r + 7, r + 12, r + 12 + sc[2], r + 19, r + 24].forEach((m, i) => add(t0 + i * 0.2, 'pno', { m, dur: tE - t0 - i * 0.2, g: 0.34 - i * 0.02 })); }
    const dur = bt[NB] + 3.4;
    return { ev, dur, fade: 3, loud: 0.085, title: pick2(Rt, waltz ? PNO.f3 : PNO.f4, lang) + ' ' + tx(lang).no + (seed % 900 + 100), sub: bpmOf(bpm) + ', ' + keyName(pc, minor, lang) + (waltz ? tx(lang).waltz : '') };
  },
  mix() {
    const B = { pno: stereo(2) }, M = mkMix({ rt: 2.6, damp: 0.5, size: 1.15, pre: 0.012 }), l1 = new Biquad('lp', 5200, 0.5), l2 = new Biquad('lp', 5200, 0.5);
    return { B, run(oL, oR, o, n) { M.begin(oL, oR, o, n); if (M.live(B.pno)) { l1.run(B.pno.L, n); l2.run(B.pno.R, n); M.out(B.pno, 1); M.rv(B.pno, 1); } M.end(0.3, 0, 0); } };
  }
};

/* Guitare : vraies positions d'accords ouverts, jeu au pouce et aux doigts */
const GTR = {
  tune: [40, 45, 50, 55, 59, 64],
  sh: { C: [-1, 3, 2, 0, 1, 0], Cadd9: [-1, 3, 2, 0, 3, 0], G: [3, 2, 0, 0, 0, 3], D: [-1, -1, 0, 2, 3, 2], Dsus4: [-1, -1, 0, 2, 3, 3], Dsus2: [-1, -1, 0, 2, 3, 0], Am: [-1, 0, 2, 2, 1, 0], Am7: [-1, 0, 2, 0, 1, 0], Asus2: [-1, 0, 2, 2, 0, 0], Em: [0, 2, 2, 0, 0, 0], Em7: [0, 2, 2, 0, 3, 0], F: [-1, -1, 3, 2, 1, 1], Fmaj7: [-1, -1, 3, 2, 1, 0], Dm: [-1, -1, 0, 2, 3, 1], A: [-1, 0, 2, 2, 2, 0], E: [0, 2, 2, 1, 0, 0], E7: [0, 2, 0, 1, 0, 0], Bm: [-1, 2, 4, 4, 3, 2], B7: [-1, 2, 1, 2, 0, 2], 'F#m': [2, 4, 4, 2, 2, 2] },
  keys: [
    { name: 0, fin: 'G', progs: [['G', 'Em', 'C', 'D'], ['G', 'D', 'Em', 'C'], ['G', 'C', 'G', 'D'], ['Em', 'C', 'G', 'D']], alt: { C: 'Cadd9', D: 'Dsus4', Em: 'Em7' } },
    { name: 1, fin: 'C', progs: [['C', 'Am', 'F', 'G'], ['C', 'G', 'Am', 'F'], ['Am', 'F', 'C', 'G']], alt: { F: 'Fmaj7', Am: 'Am7', C: 'Cadd9' } },
    { name: 2, fin: 'D', progs: [['D', 'A', 'Bm', 'G'], ['D', 'G', 'A', 'D'], ['D', 'Bm', 'G', 'A']], alt: { D: 'Dsus2', A: 'Asus2' } },
    { name: 3, fin: 'A', progs: [['A', 'E', 'F#m', 'D'], ['A', 'D', 'E', 'A'], ['A', 'F#m', 'D', 'E']], alt: { A: 'Asus2', D: 'Dsus2', E: 'E7' } },
    { name: 4, fin: 'Em', progs: [['Em', 'C', 'G', 'D'], ['Em', 'Am', 'B7', 'Em'], ['Em', 'G', 'D', 'Am']], alt: { Em: 'Em7', C: 'Cadd9', D: 'Dsus4' } },
    { name: 5, fin: 'Am', progs: [['Am', 'G', 'F', 'E'], ['Am', 'F', 'C', 'G'], ['Am', 'Dm', 'E', 'Am']], alt: { Am: 'Am7', F: 'Fmaj7', E: 'E7' } }
  ],
  pats: [[['R', 'e'], [], ['A'], ['b'], ['R'], ['g'], ['A'], ['b']], [['R'], ['g'], ['A'], ['b'], ['R'], ['e'], ['A'], ['b']], [['R'], ['g'], ['b'], ['e'], ['A'], ['g'], ['b'], ['g']], [['R'], ['b'], ['A', 'e'], ['g'], ['R'], ['b'], ['A'], ['g']], [['R'], ['g'], ['b'], ['A'], ['g'], ['b'], ['R', 'e'], ['b']]],
  n: [['Véranda', 'Sentier', 'Feu de camp', 'Route de campagne', 'Hamac', 'Clairière', 'Vieux banc', 'Bord de rivière', 'Grange', 'Petit matin', 'Poussière', 'Verger'],
    ['Porch', 'Trail', 'Campfire', 'Country road', 'Hammock', 'Clearing', 'Old bench', 'Riverbank', 'Barn', 'Early morning', 'Dust', 'Orchard']], q: [['en accords ouverts', 'au pouce', 'sans médiator', 'à la fraîche', 'du dimanche', 'pieds nus', 'à l’ombre', 'sur la route', 'après la pluie', 'en plein vent', 'au soleil couchant', 'sans se presser'],
    ['in open chords', 'thumb-picked', 'without a pick', 'in the cool', 'on a Sunday', 'barefoot', 'in the shade', 'on the road', 'after the rain', 'in the wind', 'at sunset', 'taking it slow']]
};
STN.guitar = {
  plan(R, Rt, seed, lang) {
    const K = R.pick(GTR.keys), capo = R.pick([0, 0, 0, 2, 2, 3, 4, 5]), bpm = R.int(84, 108), spb = 60 / bpm, bar = 4 * spb, e8 = spb / 2;
    const pA = R.pick(K.progs); let pB = R.pick(K.progs); if (pB === pA) pB = K.progs[(K.progs.indexOf(pA) + 1) % K.progs.length];
    const form = [pA, pA, pB, pA, pB, pA], pats = [R.pick(GTR.pats), R.pick(GTR.pats)], { ev, add } = mkPlan(), last = [null, null, null, null, null, null]; let b = 0;
    const pluck = (t, s, fret, g) => { t = Math.max(0, t); const o = { m: GTR.tune[s] + fret + capo, dur: bar * 1.6, g, p: (s - 2.5) * 0.14, dt: 1 + R.range(-0.0012, 0.0012), o: R.f() }; if (last[s]) last[s].dur = Math.min(last[s].dur, Math.max(0.02, t - last[s].t + 0.01)); add(t, 'gtr', o); last[s] = o; };
    const playBar = (name, alt, pat, sparse, vel) => {
      const sh = GTR.sh[name], sh2 = alt ? GTR.sh[alt] : sh, rs = sh.findIndex(x => x >= 0), as = rs === 0 ? 2 : rs + 1;
      for (let s = 0; s < 8; s++) {
        const cur = s >= 4 ? sh2 : sh, t = b * bar + s * e8;
        for (const tok of pat[s]) {
          const bass = tok === 'R' || tok === 'A'; if (sparse && !bass && s !== 3 && s !== 7) continue;
          const str = tok === 'R' ? rs : tok === 'A' ? as : tok === 'g' ? 3 : tok === 'b' ? 4 : 5; if (cur[str] < 0) continue;
          pluck(t + R.range(-0.005, 0.006) + (tok === 'e' && pat[s].length > 1 ? 0.008 : 0), str, cur[str], (bass ? 0.5 : 0.36) * R.range(0.88, 1.1) * vel);
        }
      }
      b++;
    };
    playBar(pA[0], null, pats[0], true, 0.8); playBar(pA[0], null, pats[0], true, 0.9);
    form.forEach((pr, si) => { for (let i = 0; i < 8; i++) { const name = pr[i % 4], alt = K.alt[name] && R.chance(0.3) ? K.alt[name] : null; playBar(name, alt, pats[pr === pB ? 1 : 0], false, si === 4 ? 1.05 : 1); } });
    { const sh = GTR.sh[K.fin], t = b * bar; sh.forEach((fr, s) => { if (fr >= 0) pluck(t + s * 0.045, s, fr, 0.5); }); for (const o of last) if (o) o.dur = 5; }
    const dur = b * bar + 5.2;
    return { ev, dur, fade: 2.5, loud: 0.1, title: pick2(Rt, GTR.n, lang) + ' ' + pick2(Rt, GTR.q, lang), sub: bpmOf(bpm) + ', ' + tx(lang).shapes(tx(lang).keys[K.name], capo) };
  },
  mix() {
    const B = { gtr: stereo() }, M = mkMix({ rt: 1.7, damp: 0.5, size: 0.9, pre: 0.01 });
    const f = [0, 1].map(() => [new Biquad('hp', 70, 0.7), new Biquad('pk', 110, 1.6, 3.5), new Biquad('pk', 215, 1.8, 2.5), new Biquad('hs', 5000, 0.7, -3)]);
    return { B, run(oL, oR, o, n) { M.begin(oL, oR, o, n); if (M.live(B.gtr)) { for (const u of f[0]) u.run(B.gtr.L, n); for (const u of f[1]) u.run(B.gtr.R, n); M.out(B.gtr, 1); M.rv(B.gtr, 0.9); } M.end(0.2, 0, 0); } };
  }
};

/* Synthwave : arpèges en doubles croches, basse en croches, caisse claire à réverbération coupée */
const SYN = {
  progs: [[[0, 'min'], [8, 'maj'], [3, 'maj'], [10, 'maj']], [[0, 'min'], [10, 'maj'], [8, 'maj'], [10, 'maj']], [[8, 'maj'], [10, 'maj'], [0, 'min'], [0, 'min']], [[0, 'min'], [5, 'min'], [8, 'maj'], [10, 'maj']], [[0, 'min'], [3, 'maj'], [10, 'maj'], [5, 'min']]],
  arps: [[0, 1, 2, 3, 4, 3, 2, 1], [0, 2, 3, 4, 3, 2], [0, 1, 2, 3], [3, 2, 1, 0, 1, 2], [0, 3, 2, 4, 3, 1]],
  cells: [[3, 1, 4], [2, 2, 4], [4, 2, 2], [3, 3, 2], [6, 2], [1.5, 1.5, 1, 4], [4, 4], [2, 1, 1, 4]],
  n: [['Autoroute', 'Arcade', 'Néon', 'Magnétoscope', 'Coupé sport', 'Minitel', 'Parking', 'Horizon', 'Palmier', 'Turbo', 'Laser', 'Cabine'],
    ['Highway', 'Arcade', 'Neon', 'VCR', 'Sports coupe', 'Pager', 'Parking lot', 'Horizon', 'Palm tree', 'Turbo', 'Laser', 'Phone booth']], q: [['à minuit', 'en 1986', 'sous les néons', 'grand écran', 'plein phares', 'en stéréo', 'du futur antérieur', 'à 130', 'rose et cyan', 'hors ligne', 'en VHS', 'au crépuscule'],
    ['at midnight', 'in 1986', 'under the neon', 'widescreen', 'high beams', 'in stereo', 'from a past future', 'at 80 mph', 'pink and cyan', 'offline', 'on VHS', 'at dusk']]
};
STN.synth = {
  plan(R, Rt, seed, lang) {
    const bpm = R.int(96, 112), spb = 60 / bpm, bar = 4 * spb, s16 = spb / 4, pc = R.pick([9, 0, 2, 4, 6, 7, 11]), prog = R.pick(SYN.progs), ap = R.pick(SYN.arps), gallop = R.chance(0.3);
    const kp = R.chance(0.45) ? [0, 4, 8, 12] : R.pick([[0, 8], [0, 6, 8], [0, 8, 10]]), NB = 60, { ev, add } = mkPlan(), kicks = [], T = (b, s) => b * bar + s * s16, lo = (pc - 9 + 12) % 12, T0 = 57 + lo;
    const secOf = b => b < 4 ? 0 : b < 20 ? 1 : b < 36 ? 2 : b < 40 ? 3 : b < 56 ? 2 : 5;
    const mel = []; { let k = 7 + R.int(0, 4); for (let ci = 0; ci < 4; ci++) { const d = SC.min.indexOf(prog[ci][0]), cell = R.pick(SYN.cells); let pos = 0; cell.forEach((bts, i) => { k = bts >= 3 || i === 0 ? nearCT(k + (i ? R.pick([-1, 1, 2, -2]) : 0), d) : k + R.pick([-1, 1, 1, -1, 2]); if (k < 5) k += 2; if (k > 12) k -= 2; mel.push({ beat: ci * 8 + pos, beats: bts, k }); pos += bts; }); } }
    for (let b = 0; b < NB; b++) {
      const sec = secOf(b), ch = sec === 5 ? [0, 'min'] : prog[(b >> 1) % 4], cpc = (pc + ch[0]) % 12, tri = CH[ch[1]], drums = sec === 1 || sec === 2 || (sec === 5 && b < 58), cho = sec === 2, rel = (cpc - 9 + 12) % 12;
      if (drums) {
        for (const s of kp) { kicks.push(T(b, s)); add(T(b, s), 'kick', { g: 0.85, f0: 165, f1: 50, dec: 0.3, click: 0.45 }); }
        for (const s of [4, 12]) add(T(b, s), 'snare', { g: 0.5, dec: 0.24, f: 190, o: R.f(), gate: 1 });
        for (let s = 0; s < 16; s += cho ? 1 : 2) add(T(b, s), 'hit', { b: 'hat', g: s % 4 === 0 ? 0.22 : s % 2 === 0 ? 0.16 : 0.08, dec: cho && s % 4 === 2 ? 0.14 : 0.04, o: R.f() });
      }
      if (b === 19 || b === 35 || b === 55) [10, 11, 12, 13, 14, 15].forEach((s, i) => { const f = [200, 200, 150, 150, 110, 110][i]; add(T(b, s), 'blip', { b: 'tom', f0: f, f1: f * 0.55, pt: 0.08, dec: 0.3, g: 0.45 }); });
      if (b === 39) for (let s = 0; s < 16; s++) add(T(b, s), 'snare', { g: 0.1 + 0.025 * s, dec: 0.12, f: 190, o: R.f() });
      if (b === 38) add(T(b, 0), 'nz', { b: 'fx', dur: 2 * bar, o: R.f(), ft: 3, q: 1.5, ctl: (t, c) => { const x = t / (2 * bar); c[0] = 0.3 * x * x; c[1] = 300 * Math.pow(23, x); } });
      if (b === 4 || b === 20 || b === 40) add(T(b, 0), 'nz', { b: 'fx', dur: 1.8, o: R.f(), ft: 2, q: 0.6, ctl: (t, c) => { c[0] = (b === 4 ? 0.14 : 0.26) * Math.exp(-t * 3.2); c[1] = 4500; } });
      if (sec === 1 || sec === 2 || (sec === 5 && b < 58)) { const st = gallop ? [0, 2, 3, 4, 6, 7, 8, 10, 11, 12, 14, 15] : [0, 2, 4, 6, 8, 10, 12, 14]; st.forEach((s, i) => { const nx = i + 1 < st.length ? st[i + 1] : 16, up = cho && (s === 6 || s === 14); add(T(b, s), 'syn', { b: 'bass', m: 33 + rel + (up ? 12 : 0), dur: (nx - s) * s16 * 0.78, g: 0.22, w1: 'saw', w2: 'sq', mix2: 0.6, fc0: cho ? 1800 : 1200, fc1: 300, ft: 0.06, q: 3, at: 0.003, rt: 0.02 }); }); }
      if (sec !== 5 || b < 59) { const ab = 57 + rel, tones = [ab, ab + tri[1], ab + 7, ab + 12, ab + 12 + tri[1], ab + 19]; for (let s = 0; s < 16; s++) add(T(b, s), 'syn', { b: 'arp', m: tones[ap[(s + 16 * (b & 1)) % ap.length]], dur: 0.3, g: (s % 4 ? 0.115 : 0.15) * (cho ? 1 : 0.85), w1: 'saw', w2: 'sq', mix2: 0.5, det: 7, fc0: cho ? 5200 : 3600, fc1: 700, ft: 0.06, q: 2.5, at: 0.002, dt: 0.07, sus: 0, p: (s & 1 ? 0.35 : -0.35) }); }
      if (!(b & 1) || sec === 5) { const pb = cpc <= 7 ? 48 + cpc : 36 + cpc, two = sec === 5 ? bar : 2 * bar; if (sec !== 5 || !(b & 1) || b === 57 || b === 59) [pb, pb + tri[1], pb + 7, pb + 12].forEach(m => add(T(b, 0), 'pad', { m, dur: (sec === 5 && b === 59 ? bar + 1 : two) - 0.1, at: sec === 0 ? 1.5 : 0.3, rl: 0.8, g: cho ? 0.05 : sec === 3 ? 0.06 : sec === 0 ? 0.055 : 0.034 })); }
    }
    for (const cs of [20, 40]) for (let rep = 0; rep < 2; rep++) { let prev = 0; for (const nt of mel) { const m = deg(SC.min, T0, nt.k); add((cs + rep * 8) * bar + nt.beat * spb, 'syn', { b: 'lead', m, from: prev && Math.abs(prev - m) < 8 ? prev : 0, dur: nt.beats * spb * 0.92, g: 0.125, w1: 'saw', w2: 'saw', mix2: 1, det: 11, fc0: 3400, q: 1, at: 0.025, dt: 0.3, sus: 0.75, rt: 0.07, vib: 14 }); prev = m; } }
    kicks.sort((a, b) => a - b);
    const dur = NB * bar + 2.6;
    return { ev, dur, fade: 3, loud: 0.16, title: pick2(Rt, SYN.n, lang) + ' ' + pick2(Rt, SYN.q, lang), sub: bpmOf(bpm) + ', ' + keyName(pc, true, lang), kicks, spb, bar };
  },
  mix(P) {
    const B = { kick: mono(), snr: mono(), hat: mono(), tom: mono(), bass: mono(2), arp: stereo(2), pad: stereo(2), lead: mono(2), fx: stereo() }, M = mkMix({ rt: 2.4, damp: 0.4, size: 1.2, pre: 0.015, echo: [P.spb * 0.75, 0.38, 3200, 1] });
    const fS = new Biquad('bp', 2200, 0.5), fH = new Biquad('hp', 7500, 0.7), aL = new Biquad('lp', 400, 0.8), aR = new Biquad('lp', 400, 0.8), pL = new Biquad('lp', 1500, 0.7), pR = new Biquad('lp', 1500, 0.7), pump = new Pump(P.kicks, 0.1), bar = P.bar * SR;
    const arpF = b => b < 4 ? 900 * Math.pow(4800 / 900, b / 4) : b < 20 ? 5000 : b < 56 ? 7000 : 7000 * Math.pow(500 / 7000, Math.min(1, (b - 56) / 4));
    const padF = b => (b >= 20 && b < 36) || (b >= 40 && b < 56) ? 2600 : b >= 36 && b < 40 ? 1500 * Math.pow(2, (b - 36) / 4) : b >= 56 ? 1500 * Math.pow(0.4, Math.min(1, (b - 56) / 4)) : 1500;
    return { B, run(oL, oR, o, n) {
      M.begin(oL, oR, o, n); pump.gen(n, o); const b = o / bar;
      if (M.live(B.kick)) M.out(B.kick, 0.95);
      if (M.live(B.snr)) { fS.run(B.snr.L, n); M.out(B.snr, 1.5); M.rv(B.snr, 1); }
      if (M.live(B.hat)) { fH.run(B.hat.L, n); M.out(B.hat, 0.9); }
      if (M.live(B.tom)) { M.out(B.tom, 1); M.rv(B.tom, 0.5); }
      if (M.live(B.bass)) { pump.apply(B.bass.L, null, n, 0.5); M.out(B.bass, 1); }
      if (M.live(B.arp)) { const f = arpF(b); aL.set('lp', f, 0.8); aR.set('lp', f, 0.8); aL.run(B.arp.L, n); aR.run(B.arp.R, n); pump.apply(B.arp.L, B.arp.R, n, 0.25); M.out(B.arp, 1); M.dl(B.arp, 0.45); M.rv(B.arp, 0.2); }
      if (M.live(B.pad)) { const f = padF(b); pL.set('lp', f, 0.7); pR.set('lp', f, 0.7); pL.run(B.pad.L, n); pR.run(B.pad.R, n); pump.apply(B.pad.L, B.pad.R, n, 0.5); M.out(B.pad, 1); M.rv(B.pad, 0.4); }
      if (M.live(B.lead)) { M.out(B.lead, 1); M.dl(B.lead, 0.5); M.rv(B.lead, 0.35); }
      if (M.live(B.fx)) { M.out(B.fx, 1); M.rv(B.fx, 0.4); }
      M.end(0.3, 0.3, 0.35);
    } };
  }
};

/* House : grosse caisse sur chaque temps, charleston ouvert à contretemps, accords syncopés */
const HSE = {
  progs: [[[0, 'm9'], [8, 'maj7'], [3, 'maj7'], [10, 'dom7']], [[0, 'm9'], [0, 'm9'], [5, 'm9'], [5, 'm9']], [[5, 'm7'], [7, 'm7'], [0, 'm9'], [0, 'm9']], [[8, 'maj7'], [10, 'dom7'], [0, 'm9'], [7, 'm7']]],
  stabs: [[0, 3, 6, 10, 13], [2, 6, 10, 14], [0, 3, 6, 8, 11, 14], [3, 6, 11, 14], [0, 6, 10, 13]], bass: [[2, 6, 10, 14], [0, 3, 6, 10, 14], [0, 3, 7, 10, 14], [2, 5, 10, 13]],
  n: [['Sous-sol', 'Vestiaire', 'Piste', 'Boule à facettes', 'Entrepôt', 'Toit-terrasse', 'Tabouret', 'Platine', 'Ligne de basse', 'Stroboscope', 'Comptoir', 'Dernier disque'],
    ['Basement', 'Cloakroom', 'Dance floor', 'Mirror ball', 'Warehouse', 'Rooftop', 'Bar stool', 'Turntable', 'Bassline', 'Strobe', 'Counter', 'Last record']], q: [['jusqu’à l’aube', 'porte du fond', 'côté enceintes', 'en sueur', 'quatre temps', 'de quartier', 'sans pause', 'à guichets fermés', 'du samedi', 'lumière basse', 'après minuit', 'au fond à gauche'],
    ['until dawn', 'back door', 'by the speakers', 'dripping', 'four on the floor', 'round the corner', 'non-stop', 'sold out', 'on a Saturday', 'lights down', 'after midnight', 'back left']]
};
STN.house = {
  plan(R, Rt, seed, lang) {
    const bpm = R.int(118, 124), spb = 60 / bpm, bar = 4 * spb, s16 = spb / 4, pc = R.pick([9, 0, 2, 4, 5, 7, 10]), prog = R.pick(HSE.progs), sp = R.pick(HSE.stabs), bp = R.pick(HSE.bass), organ = R.chance(0.4);
    const NB = 64, { ev, add } = mkPlan(), kicks = [], T = (b, s) => b * bar + s * s16, secOf = b => b < 8 ? 0 : b < 24 ? 1 : b < 32 ? 2 : b < 48 ? 3 : b < 56 ? 4 : 5;
    const pp = []; { const n = R.int(3, 5); while (pp.length < n) { const s = R.int(0, 31); if (s % 4 && !pp.some(x => x.s === s)) pp.push({ s, f: R.pick([420, 560, 760]) }); } }
    const pm = []; { const n = R.int(4, 6), on = []; while (on.length < n) { const s = R.int(0, 15) * 2; if (!on.includes(s)) on.push(s); } on.sort((a, b) => a - b); let d = R.int(2, 5); for (const s of on) { d = clamp(d + R.pick([-2, -1, 1, 1, 2]), 0, 7); pm.push({ s, d }); } }
    for (let b = 0; b < NB; b++) {
      const sec = secOf(b), ch = prog[(b >> 1) % 4], cpc = (pc + ch[0]) % 12, brk = sec === 2;
      if (!brk) for (const s of [0, 4, 8, 12]) { kicks.push(T(b, s)); add(T(b, s), 'kick', { g: 0.8, f0: 170, f1: 48, dec: 0.3, click: 0.5 }); }
      if (!brk || b >= 28) for (let s = 0; s < 16; s++) { if (s % 4 === 2) { if (sec !== 0 || b >= 4) add(T(b, s), 'hit', { b: 'hat', g: 0.4, dec: 0.13, o: R.f() }); } else if (s % 2 === 1 || sec === 3) add(T(b, s), 'hit', { b: 'hat', g: s % 2 ? 0.18 : 0.12, dec: 0.03, o: R.f() }); }
      if ((sec === 0 && b >= 4) || sec === 1 || sec === 3 || sec === 4 || (sec === 5 && b < 60)) for (const s of [4, 12]) add(T(b, s), 'clap', { g: 0.5, o: R.f() });
      if (b === 30) for (let s = 0; s < 16; s += 2) add(T(b, s), 'clap', { g: 0.18 + 0.02 * s, o: R.f() });
      if (b === 31) for (let s = 0; s < 16; s++) add(T(b, s), 'clap', { g: 0.25 + 0.02 * s, o: R.f() });
      if (b === 28) add(T(b, 0), 'nz', { b: 'fx', dur: 4 * bar, o: R.f(), ft: 3, q: 1.5, ctl: (t, c) => { const x = t / (4 * bar); c[0] = 0.3 * x * x; c[1] = 300 * Math.pow(23, x); } });
      if (b === 8 || b === 32) add(T(b, 0), 'nz', { b: 'fx', dur: 1.8, o: R.f(), ft: 2, q: 0.6, ctl: (t, c) => { c[0] = 0.26 * Math.exp(-t * 3.2); c[1] = 4500; } });
      if ((sec === 0 && b >= 4) || sec === 1 || sec === 3 || sec === 4 || (sec === 5 && b < 60)) bp.forEach((s, i) => add(T(b, s), 'sub', { m: (cpc >= 4 ? 36 : 48) + cpc + (i === bp.length - 1 && R.chance(0.3) ? 12 : 0), dur: 2 * s16 * 0.85, g: 0.2, lp: 620 }));
      if (sec >= 1 && sec <= 4) { const ms = voiceIn(cpc, CH[ch[1]], 57); for (const s of sp) add(T(b, s), 'stab', { ms, g: organ ? 0.5 : 0.58, dec: organ ? 0.16 : 0.2, fc: 3400, organ }); }
      if (sec >= 1 && sec <= 4 && !(b & 1)) voiceIn(cpc, CH[ch[1]].slice(0, 4), 48).forEach(m => add(T(b, 0), 'pad', { m, dur: 2 * bar - 0.1, at: 0.6, rl: 1, g: brk ? 0.13 : 0.06 }));
      if (sec === 3 || (sec === 4 && b >= 52)) for (const nt of pm) if ((nt.s >> 4) === (b & 1)) add(T(b, nt.s & 15), 'syn', { b: 'lead', m: deg(SC.pmin, 69 + (pc + 3) % 12 - 3, nt.d), dur: 0.3, g: 0.19, w1: 'sq', w2: 'saw', mix2: 0.6, det: 6, fc0: 4200, fc1: 900, ft: 0.07, q: 2, at: 0.002, dt: 0.09, sus: 0 });
      if (!brk || b >= 28) for (const h of pp) if ((h.s >> 4) === (b & 1)) add(T(b, h.s & 15), 'blip', { b: 'perc', f0: h.f, f1: h.f * 0.6, pt: 0.02, dec: 0.09, g: 0.16, p: h.f > 500 ? 0.4 : -0.4 });
    }
    add(T(NB, 0), 'kick', { g: 1, f0: 170, f1: 48, dec: 0.4, click: 0.45 });
    add(T(NB, 0), 'nz', { b: 'fx', dur: 1.8, o: R.f(), ft: 2, q: 0.6, ctl: (t, c) => { c[0] = 0.2 * Math.exp(-t * 3.2); c[1] = 4500; } });
    kicks.sort((a, b) => a - b);
    const dur = NB * bar + 2.8;
    return { ev, dur, fade: 2.4, loud: 0.17, title: pick2(Rt, HSE.n, lang) + ' ' + pick2(Rt, HSE.q, lang), sub: bpmOf(bpm) + ', ' + keyName(pc, true, lang), kicks, spb, bar };
  },
  mix(P) {
    const B = { kick: mono(), clap: mono(), hat: mono(), perc: stereo(), bass: mono(2), stab: mono(), pad: stereo(2), lead: mono(), fx: stereo() }, M = mkMix({ rt: 1.9, damp: 0.45, size: 1.05, pre: 0.012, echo: [P.spb * 0.75, 0.34, 3000, 1] });
    const fC = new Biquad('bp', 1300, 0.9), fH = new Biquad('hp', 7000, 0.7), fS = new Biquad('lp', 700, 0.9), pf = [0, 1].map(() => [new Biquad('hp', 250, 0.7), new Biquad('lp', 1800, 0.7)]), pump = new Pump(P.kicks, 0.09), bar = P.bar * SR;
    const stF = b => b < 16 ? 700 * Math.pow(6000 / 700, clamp((b - 8) / 8, 0, 1)) : b < 24 ? 6000 : b < 28 ? 6000 * Math.pow(600 / 6000, (b - 24) / 4) : b < 32 ? 600 * Math.pow(7000 / 600, (b - 28) / 4) : 7000;
    return { B, run(oL, oR, o, n) {
      M.begin(oL, oR, o, n); pump.gen(n, o);
      if (M.live(B.kick)) M.out(B.kick, 0.95);
      if (M.live(B.clap)) { fC.run(B.clap.L, n); M.out(B.clap, 1.5); M.rv(B.clap, 0.5); }
      if (M.live(B.hat)) { fH.run(B.hat.L, n); M.outP(B.hat, 1.1, 0.8); }
      if (M.live(B.perc)) { M.out(B.perc, 1); M.rv(B.perc, 0.3); }
      if (M.live(B.bass)) { pump.apply(B.bass.L, null, n, 0.65); M.out(B.bass, 1); }
      if (M.live(B.stab)) { fS.set('lp', stF(o / bar), 0.9); fS.run(B.stab.L, n); pump.apply(B.stab.L, null, n, 0.4); M.out(B.stab, 0.9); M.dl(B.stab, 0.55); M.rv(B.stab, 0.4); }
      if (M.live(B.pad)) { pf[0][0].run(B.pad.L, n); pf[0][1].run(B.pad.L, n); pf[1][0].run(B.pad.R, n); pf[1][1].run(B.pad.R, n); pump.apply(B.pad.L, B.pad.R, n, 0.55); M.out(B.pad, 1); M.rv(B.pad, 0.5); }
      if (M.live(B.lead)) { M.out(B.lead, 0.8); M.dl(B.lead, 0.5); M.rv(B.lead, 0.3); }
      if (M.live(B.fx)) { M.out(B.fx, 1); M.rv(B.fx, 0.4); }
      M.end(0.34, 0.4, 0.3);
    } };
  }
};

const WHEN = [['du matin', 'de midi', 'du soir', 'de nuit', 'au petit jour', 'de fin de journée', 'de minuit', 'd’après-midi'], ['in the morning', 'at noon', 'in the evening', 'at night', 'at first light', 'at the end of the day', 'at midnight', 'in the afternoon']];

/* Pluie : averse en trois bandes, gouttes isolées, tonnerre lointain selon l'intensité */
STN.rain = {
  plan(R, Rt, seed, lang) {
    const I = R.range(0.3, 1), dur = 150, { ev, add } = mkPlan(), nth = I > 0.62 ? R.int(1, 3) : R.chance(0.3) ? 1 : 0;
    add(0, 'nz', { b: 'rain', dur, o: R.f(), ctl: (t, c) => { c[0] = Math.min(1, t / 3); } });
    let t = 0.2; const rd = 5 + 16 * I;
    while (t < dur - 1) { const f0 = R.range(900, 3000); add(t, 'blip', { b: 'drop', f0, f1: f0 * R.range(1.3, 1.9), pt: 0.012, dec: R.range(0.025, 0.06), g: R.range(0.03, 0.12) * (R.chance(0.1) ? 2 : 1), p: R.range(-0.9, 0.9) }); t += -Math.log(1 - R.f()) / rd; }
    t = 0.1; const rt2 = 8 + 26 * I;
    while (t < dur - 1) { add(t, 'hit', { b: 'tick', g: R.range(0.05, 0.3), dec: R.range(0.004, 0.012), o: R.f(), p: R.range(-1, 1) }); t += -Math.log(1 - R.f()) / rt2; }
    for (let k = 0; k < nth; k++) {
      const t0 = R.range(12, dur - 25), len = R.range(7, 10), bumps = []; for (let j = 0, m = R.int(3, 5); j < m; j++) bumps.push([j ? R.range(0.3, len * 0.5) : 0, j ? R.range(0.3, 0.8) : 1, R.range(0.6, 1.6)]);
      add(t0, 'nz', { b: 'th', dur: len, o: R.f(), ft: 1, q: 0.6, ctl: (x, c) => { let g = 0; for (const b of bumps) if (x >= b[0]) g += b[1] * Math.exp(-(x - b[0]) / b[2]); c[0] = Math.min(1, x / 0.25) * g * Math.sqrt(Math.max(0, 1 - x / len)); c[1] = 300 * Math.pow(0.2, x / len) + 120 * g; } });
    }
    return { ev, dur, fade: 5, loud: 0.07, I, ph: R.range(0, 6), title: pick2(Rt, nth ? [['Orage au loin', 'Pluie d’orage', 'Averse et tonnerre'], ['Distant storm', 'Storm rain', 'Rain and thunder']] : I > 0.62 ? [['Pluie battante', 'Grosse averse', 'Pluie sur le toit'], ['Pouring rain', 'Heavy shower', 'Rain on the roof']] : [['Pluie fine', 'Pluie au carreau', 'Petite pluie', 'Pluie sur la véranda'], ['Fine rain', 'Rain on the window', 'Drizzle', 'Rain on the porch']], lang) + ' ' + pick2(Rt, WHEN, lang), sub: tx(lang).rain(I > 0.62, nth) };
  },
  mix(P) {
    const B = { rain: stereo(), drop: stereo(), tick: stereo(), th: stereo() }, M = mkMix({ rt: 2.2, damp: 0.4, size: 1.3, pre: 0.02 });
    const f = [0, 1].map(() => [new Biquad('lp', 800, 0.5), new Biquad('bp', 1500, 0.6), new Biquad('hp', 5000, 0.6)]), tk = [new Biquad('bp', 5200, 0.8), new Biquad('bp', 5200, 0.8)], t1 = new Float32Array(BS), t2 = new Float32Array(BS), lf = new LFO(0.031 * BS, P.ph), lf2 = new LFO(0.083 * BS, 2), I = P.I;
    return { B, run(oL, oR, o, n) {
      M.begin(oL, oR, o, n);
      const lv = (0.75 + 0.2 * (lf.step() + 0.5 * lf2.step())) * (0.5 + 0.5 * I), gl = 1.1 * lv, gm = 0.6 * lv, gh = 0.14 * lv * (0.6 + 0.6 * I), X = 0.22;
      if (M.live(B.rain)) for (let c = 0; c < 2; c++) {
        const src = c ? B.rain.R : B.rain.L, out = c ? oR : oL, u = f[c];
        const oth = c ? oL : oR; t1.set(src); u[0].run(t1, n); t2.set(src); u[1].run(t2, n); u[2].run(src, n);
        for (let i = 0; i < n; i++) { const v = t1[i] * gl + t2[i] * gm + src[i] * gh; out[o + i] += v; oth[o + i] += v * X; }
      }
      if (M.live(B.drop)) { M.out(B.drop, 0.9); M.rv(B.drop, 0.5); }
      if (M.live(B.tick)) { tk[0].run(B.tick.L, n); tk[1].run(B.tick.R, n); M.out(B.tick, 0.8); M.rv(B.tick, 0.2); }
      if (M.live(B.th)) { M.out(B.th, 2.2); M.rv(B.th, 1.2); }
      M.end(0.35, 0, 0);
    } };
  }
};

/* Océan : houle régulière, chaque vague monte, déferle puis se retire en écume */
STN.ocean = {
  plan(R, Rt, seed, lang) {
    const E = R.range(0.3, 1), dur = 150, per = 11 - 4 * E, { ev, add } = mkPlan();
    add(0, 'nz', { b: 'deep', dur, o: R.f(), ctl: (t, c) => { c[0] = Math.min(1, t / 4); } });
    let t = 0.5, side = R.chance(0.5) ? 1 : -1, n = 0;
    while (t < dur - 9) {
      const rise = R.range(2.6, 4.2), fall = R.range(4.5, 6.5) * (0.8 + 0.3 * E), g = R.range(0.55, 1) * (0.6 + 0.4 * E), fp = R.range(1500, 2400) + 1200 * E, p = side * R.range(0.25, 0.7), tot = rise + fall;
      add(t, 'nz', { b: 'wave', dur: tot, o: R.f(), ft: 1, q: 0.5, ctl: (x, c) => { if (x < rise) { const u = x / rise; c[0] = g * Math.pow(u, 2.6); c[1] = 220 * Math.pow(fp / 220, u); } else { const u = (x - rise) / fall; c[0] = g * Math.exp(-4.2 * u) * (1 - u); c[1] = fp * Math.pow(380 / fp, Math.min(1, u * 1.4)); } c[2] = p * (1 - 1.5 * x / tot) || 0.001; } });
      add(t + rise - 0.4, 'nz', { b: 'foam', dur: fall * 0.9, o: R.f(), ft: 2, q: 0.6, ctl: (x, c) => { const u = x / (fall * 0.9); c[0] = g * (0.3 + 0.25 * E) * Math.min(1, x / 0.45) * Math.exp(-3.2 * u) * (1 - u); c[1] = 2600 + 1800 * u; c[2] = -p * 0.5 || 0.001; } });
      t += per * R.range(0.82, 1.2); side = -side; n++;
    }
    return { ev, dur, fade: 6, loud: 0.075, title: pick2(Rt, E > 0.66 ? [['Houle longue', 'Mer formée', 'Ressac du large'], ['Long swell', 'Rough sea', 'Offshore surf']] : E > 0.45 ? [['Marée montante', 'Vagues régulières', 'Ressac sur le sable'], ['Rising tide', 'Steady waves', 'Surf on the sand']] : [['Mer calme', 'Clapot', 'Petites vagues'], ['Calm sea', 'Lapping water', 'Small waves']], lang) + ' ' + pick2(Rt, WHEN, lang), sub: tx(lang).waves(n, Math.round(per)) };
  },
  mix() {
    const B = { deep: stereo(), wave: stereo(), foam: stereo() }, M = mkMix({ rt: 2.4, damp: 0.5, size: 1.4, pre: 0.02 });
    const d = [0, 1].map(() => [new Biquad('lp', 160, 0.6), new Biquad('bp', 520, 0.5)]), t1 = new Float32Array(BS);
    return { B, run(oL, oR, o, n) {
      M.begin(oL, oR, o, n);
      if (M.live(B.deep)) for (let c = 0; c < 2; c++) { const src = c ? B.deep.R : B.deep.L, out = c ? oR : oL; const oth = c ? oL : oR; t1.set(src); d[c][0].run(t1, n); d[c][1].run(src, n); for (let i = 0; i < n; i++) { const v = t1[i] * 0.9 + src[i] * 0.16; out[o + i] += v; oth[o + i] += v * 0.25; } }
      if (M.live(B.wave)) { M.outX(B.wave, 1, 0.3); M.rv(B.wave, 0.35); }
      if (M.live(B.foam)) { M.outX(B.foam, 1, 0.3); M.rv(B.foam, 0.25); }
      M.end(0.3, 0, 0);
    } };
  }
};

export const IDS = Object.keys(STN), BUS = { ep: 'keys', sub: 'bass', pno: 'pno', bell: 'bell', pad: 'pad' };

/* ---------- partition, rendu, fichier ---------- */
export function plan(id, seed, lang?: MusicLang) {
  const k = IDS.indexOf(id); if (k < 0) throw new Error('station inconnue : ' + id);
  seed = seed >>> 0;
  const P = STN[id].plan(mkR((seed ^ Math.imul(k + 1, 0x9E3779B1)) >>> 0), mkR((seed ^ Math.imul(k + 11, 0x85EBCA6B)) >>> 0), seed, lang || 'en');
  P.ev.sort((a, b) => a.t - b.t); P.id = id; P.seed = seed; return P;
}
export function describe(id: string, seed: number, lang?: MusicLang) { const P = plan(id, seed, lang); return { title: cap(P.title), sub: P.sub, dur: Math.ceil(P.dur * SR) / SR }; }

function finish(P, L, R) {
  const n = L.length; let sum = 0, cnt = 0, peak = 0;
  for (let i = 0; i < n; i++) { const x = L[i], y = R[i], e = x * x + y * y; if (e > 2e-7) { sum += e; cnt++; } const a = x < 0 ? -x : x, c = y < 0 ? -y : y; if (a > peak) peak = a; if (c > peak) peak = c; }
  const rms = Math.sqrt(sum / Math.max(1, cnt * 2)); let g = P.loud / Math.max(1e-6, rms); if (peak * g > 1.8) g = 1.8 / peak;
  const fi = Math.round(0.01 * SR), fo = Math.min(n, Math.round(P.fade * SR)), buf = new ArrayBuffer(44 + n * 4), dv = new DataView(buf), pcm = new Int16Array(buf, 44, n * 2), NP = 240, pk = new Float64Array(NP), per = n / NP;
  const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + n * 4, true); str(8, 'WAVE'); str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 2, true); dv.setUint32(24, SR, true); dv.setUint32(28, SR * 4, true); dv.setUint16(32, 4, true); dv.setUint16(34, 16, true); str(36, 'data'); dv.setUint32(40, n * 4, true);
  for (let k = 0; k < NP; k++) {
    const i0 = Math.round(k * per), i1 = k === NP - 1 ? n : Math.round((k + 1) * per); let acc = 0;
    for (let i = i0; i < i1; i++) {
      let a = g; if (i < fi) a *= i / fi; else if (i >= n - fo) { const x = (n - i) / fo; a *= x * x * (3 - 2 * x); }
      let x = L[i] * a, y = R[i] * a; const ax = x < 0 ? -x : x, ay = y < 0 ? -y : y;
      if (ax > 0.7) { const u = (ax - 0.7) / 0.3; x = (x < 0 ? -1 : 1) * (0.7 + 0.3 * u / (1 + u)); }
      if (ay > 0.7) { const u = (ay - 0.7) / 0.3; y = (y < 0 ? -1 : 1) * (0.7 + 0.3 * u / (1 + u)); }
      pcm[2 * i] = x * 32000; pcm[2 * i + 1] = y * 32000; acc += x * x + y * y;
    }
    pk[k] = acc;
  }
  let mx = 0; for (let i = 0; i < NP; i++) { pk[i] = Math.sqrt(pk[i] / (2 * per)); if (pk[i] > mx) mx = pk[i]; }
  const peaks = new Uint8Array(NP); for (let i = 0; i < NP; i++) peaks[i] = Math.round(255 * pk[i] / (mx || 1));
  return { wav: buf, peaks, dur: n / SR, title: cap(P.title), sub: P.sub, gain: g, rms, peak };
}

function start(id, seed, lang?: MusicLang) {
  const P = plan(id, seed, lang), N = Math.ceil(P.dur * SR), L = new Float32Array(N), R = new Float32Array(N), mx = STN[id].mix(P), B = mx.B, buses: any[] = Object.values(B), ev = P.ev;
  for (const e of ev) e.n = Math.round(e.t * SR);
  let n0 = 0, ei = 0, voices = [];
  return {
    step(ms) {
      const t0 = Date.now();
      while (n0 < N) {
        const n = Math.min(BS, N - n0), n1 = n0 + n; let w = 0;
        for (let k = 0; k < voices.length; k++) { const v = voices[k]; if (!v.f(0, (n + v.m) >> v.s)) voices[w++] = v; }
        voices.length = w;
        while (ei < ev.length && ev[ei].n < n1) { const e = ev[ei++], f = V[e.v](e, B), bus = B[BUS[e.v] || e.b], s = bus ? bus.sh : 0, m = (1 << s) - 1; if (!f(Math.max(0, e.n - n0) >> s, (n + m) >> s)) voices.push({ f, s, m }); }
        mx.run(L, R, n0, n);
        for (const b of buses) { b.l.fill(0); if (b.r) b.r.fill(0); b.on = 0; }
        n0 = n1;
        if (ms && (n0 & 0x3fff) === 0 && Date.now() - t0 > ms) return n0 / N;
      }
      return 1;
    },
    done: () => finish(P, L, R)
  };
}
export const renderSync = (id: string, seed: number, onProg?: (p: number) => void, lang?: MusicLang) => { const job = start(id, seed, lang); let p; while ((p = job.step(60)) < 1) if (onProg) onProg(p); return job.done(); };
// Rendu par petites tranches : la page (ou le Worker) reste disponible entre deux, et un rendu devenu inutile peut être abandonné.
let chan = null; const waiters = [];
const tick = () => new Promise(r => {
  if (typeof MessageChannel === 'undefined') { setTimeout(r, 0); return; }
  if (!chan) { chan = new MessageChannel(); chan.port1.onmessage = () => { const f = waiters.shift(); if (f) f(); }; }
  waiters.push(r); chan.port2.postMessage(0);
});
export const renderAsync = async (id: string, seed: number, onProg?: (p: number) => void, isDead?: () => boolean, slice?: number, lang?: MusicLang) => {
  const job = start(id, seed, lang); let p;
  while ((p = job.step(slice || 14)) < 1) { if (onProg) onProg(p); await tick(); if (isDead && isDead()) throw new Error('abandon'); }
  return job.done();
};
