// Turns raw audio into a sequence of feature vectors, one every 10 ms.
// Plain JavaScript, no dependencies, same code in the browser and in Node.

const MELS = 26, CEPS = 13;
export const DIMS = CEPS * 2; // 13 cepstra + 13 deltas

export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1, ang = -2 * Math.PI / len;
    for (let k = 0; k < half; k++) {
      const c = Math.cos(ang * k), s = Math.sin(ang * k);
      for (let i = k; i < n; i += len) {
        const j = i + half;
        const xr = re[j] * c - im[j] * s, xi = re[j] * s + im[j] * c;
        re[j] = re[i] - xr; im[j] = im[i] - xi; re[i] += xr; im[i] += xi;
      }
    }
  }
}

const mel = f => 2595 * Math.log10(1 + f / 700), unmel = m => 700 * (10 ** (m / 2595) - 1);

const cache = new Map();
function tables(sr) {
  if (cache.has(sr)) return cache.get(sr);
  const win = Math.round(sr * 0.025), hop = Math.round(sr * 0.010);
  let nfft = 1; while (nfft < win) nfft <<= 1;
  const ham = Float32Array.from({ length: win }, (_, i) => 0.54 - 0.46 * Math.cos(2 * Math.PI * i / (win - 1)));
  const lo = mel(80), hi = mel(Math.min(7600, sr / 2 - 100));
  const pts = Array.from({ length: MELS + 2 }, (_, i) => unmel(lo + (hi - lo) * i / (MELS + 1)) * nfft / sr);
  const bank = [];
  for (let m = 1; m <= MELS; m++) {
    const f = [];
    for (let k = Math.ceil(pts[m - 1]); k <= pts[m + 1] && k <= nfft / 2; k++) {
      const w = k < pts[m] ? (k - pts[m - 1]) / (pts[m] - pts[m - 1]) : (pts[m + 1] - k) / (pts[m + 1] - pts[m]);
      if (w > 0) f.push([k, w]);
    }
    bank.push(f);
  }
  const dct = Array.from({ length: CEPS }, (_, c) =>
    Float32Array.from({ length: MELS }, (_, m) => Math.cos(Math.PI * c * (m + 0.5) / MELS) * Math.sqrt(2 / MELS)));
  const t = { win, hop, nfft, ham, bank, dct };
  cache.set(sr, t);
  return t;
}

// Average-and-interpolate resampler. Good enough for speech features.
export function resample(x, from, to) {
  if (from === to) return Float32Array.from(x);
  const r = from / to, n = Math.floor(x.length / r), y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = i * r, b = a + r;
    if (r > 1) {
      let s = 0, w = 0;
      for (let k = Math.floor(a); k < b && k < x.length; k++) {
        const g = Math.min(k + 1, b) - Math.max(k, a); s += x[k] * g; w += g;
      }
      y[i] = w ? s / w : 0;
    } else {
      const k = Math.floor(a), f = a - k;
      y[i] = x[k] * (1 - f) + (x[k + 1] ?? x[k]) * f;
    }
  }
  return y;
}

// Finds where speech starts and ends. Pauses inside the phrase are kept,
// because long pauses are part of how some people speak.
export function trim(x, sr) {
  const hop = Math.round(sr * 0.010), n = Math.floor(x.length / hop);
  if (n < 5) return null;
  const db = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0; for (let k = i * hop; k < (i + 1) * hop; k++) s += x[k] * x[k];
    db[i] = 10 * Math.log10(s / hop + 1e-10);
  }
  const sorted = Float32Array.from(db).sort();
  const peak = sorted[Math.floor(n * 0.98)], floor = sorted[Math.floor(n * 0.1)];
  const range = peak - floor;
  const thr = Math.max(peak - 35, floor + Math.min(10, range * 0.3));
  const on = i => db[i] > thr;
  let a = -1, b = -1, run = 0;
  for (let i = 0; i < n; i++) { run = on(i) ? run + 1 : 0; if (run >= 4) { if (a < 0) a = i - 3; b = i; } }
  if (a < 0) return null;
  a = Math.max(0, a - 5); b = Math.min(n - 1, b + 5);
  return { start: a * hop, end: (b + 1) * hop, peakDb: peak, floorDb: floor, seconds: (b - a + 1) / 100 };
}

// Sound energy in each mel band, every 10 ms, before any logarithm. Keeping this
// lets us add a room's background noise to an old recording later on.
export function melFrames(x, sr) {
  const { win, hop, nfft, ham, bank } = tables(sr);
  const n = Math.max(1, 1 + Math.floor((x.length - win) / hop));
  const e = new Float32Array(n * MELS), re = new Float64Array(nfft), im = new Float64Array(nfft);
  for (let i = 0; i < n; i++) {
    re.fill(0); im.fill(0);
    const o = i * hop;
    for (let k = 0; k < win; k++) re[k] = ((x[o + k] || 0) - 0.97 * (x[o + k - 1] || 0)) * ham[k];
    fft(re, im);
    for (let m = 0; m < MELS; m++) { let s = 0; for (const [k, w] of bank[m]) s += w * (re[k] * re[k] + im[k] * im[k]); e[i * MELS + m] = s; }
  }
  return { n, e };
}

const loudness = ({ n, e }) => { // energy of the louder frames
  const t = new Float64Array(n); for (let i = 0; i < n; i++) for (let m = 0; m < MELS; m++) t[i] += e[i * MELS + m];
  t.sort(); return t[Math.floor(n * 0.9)] + 1e-9;
};

// mel energies -> { n, d, v }: v is an n*d array of normalised features.
// noise: average energy per band to mix in, relative to this recording's loudness.
export function cepstra({ n, e }, { deltas = true, normalise = true, noise = null, level = 1 } = {}) {
  const { dct } = tables(16000), c = new Float32Array(n * CEPS), lm = new Float64Array(MELS);
  for (let i = 0; i < n; i++) {
    for (let m = 0; m < MELS; m++) lm[m] = Math.log(e[i * MELS + m] + (noise ? noise[m] * level : 0) + 1e-7);
    for (let q = 0; q < CEPS; q++) { let s = 0; for (let m = 0; m < MELS; m++) s += dct[q][m] * lm[m]; c[i * CEPS + q] = s; }
  }
  const d = deltas ? DIMS : CEPS, v = new Float32Array(n * d);
  const at = (i, q) => c[Math.min(n - 1, Math.max(0, i)) * CEPS + q];
  for (let i = 0; i < n; i++) for (let q = 0; q < CEPS; q++) {
    v[i * d + q] = c[i * CEPS + q];
    if (deltas) v[i * d + CEPS + q] = (at(i + 1, q) - at(i - 1, q) + 2 * (at(i + 2, q) - at(i - 2, q))) / 10;
  }
  if (normalise) for (let q = 0; q < d; q++) {
    let m = 0, s = 0;
    for (let i = 0; i < n; i++) m += v[i * d + q]; m /= n;
    for (let i = 0; i < n; i++) s += (v[i * d + q] - m) ** 2; s = Math.sqrt(s / n) + 1e-3;
    for (let i = 0; i < n; i++) v[i * d + q] = (v[i * d + q] - m) / s;
  }
  return { n, d, v };
}
export const features = (x, sr, opts) => cepstra(melFrames(x, sr), opts);

// Listens to the quiet parts around the speech to learn what the room sounds like.
function roomNoise(x, sr, t) {
  const gap = Math.round(sr * 0.03), need = Math.round(sr * 0.06), N = new Float64Array(MELS); let c = 0;
  for (const part of [x.subarray(0, Math.max(0, t.start - gap)), x.subarray(Math.min(x.length, t.end + gap))]) {
    if (part.length < need) continue;
    const { n, e } = melFrames(part, sr);
    for (let i = 0; i < n; i++) for (let m = 0; m < MELS; m++) N[m] += e[i * MELS + m]; c += n;
  }
  return c >= 4 ? N.map(v => v / c) : null;
}

// Raw recording -> features, or null when there is no speech in it
export function analyse(x, sr, opts) {
  const t = trim(x, sr);
  if (!t || t.seconds < 0.15) return null;
  const mel = melFrames(x.subarray(t.start, t.end), sr), room = roomNoise(x, sr, t), loud = loudness(mel);
  const noise = room && room.map(v => v / loud);
  return { ...cepstra(mel, opts), mel, loud, noise, opts, seconds: t.seconds, peakDb: t.peakDb, floorDb: t.floorDb,
    snr: noise ? -10 * Math.log10(noise.reduce((a, b) => a + b, 0) + 1e-9) : 99 };
}

// The same recording as it would have sounded in a noisier room.
export const inRoom = (f, noise) => ({ ...f, ...cepstra(f.mel, { ...f.opts, noise, level: f.loud }) });
