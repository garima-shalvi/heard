import { inRoom } from './dsp.js';

// The learning part. Nothing here knows any words or any language: it only
// compares how a new recording sounds with recordings the person made before.

// Dynamic time warping: the cheapest way to line two recordings up in time,
// so "waaa-ter" and "water" can match. Returns average cost per frame.
export function dtw(A, B, weights, wantPath = false) {
  const { n, d, v: a } = A, m = B.n, b = B.v;
  const slope = n / m, band = Math.max(12, Math.ceil(0.25 * Math.max(n, m)));
  const W = weights || null, INF = 1e30;
  let prev = new Float64Array(m + 1).fill(INF), cur = new Float64Array(m + 1);
  const step = wantPath ? new Uint8Array((n + 1) * (m + 1)) : null;
  prev[0] = 0;
  for (let i = 1; i <= n; i++) {
    cur.fill(INF);
    const mid = i / slope, lo = Math.max(1, Math.floor(mid - band)), hi = Math.min(m, Math.ceil(mid + band));
    for (let j = lo; j <= hi; j++) {
      let s = 0; const ia = (i - 1) * d, jb = (j - 1) * d;
      if (W) for (let k = 0; k < d; k++) { const e = a[ia + k] - b[jb + k]; s += W[k] * e * e; }
      else for (let k = 0; k < d; k++) { const e = a[ia + k] - b[jb + k]; s += e * e; }
      const c = Math.sqrt(s);
      const diag = prev[j - 1] + 2 * c, up = prev[j] + c, left = cur[j - 1] + c;
      let best = diag, how = 1;
      if (up < best) { best = up; how = 2; }
      if (left < best) { best = left; how = 3; }
      cur[j] = best;
      if (step) step[i * (m + 1) + j] = how;
    }
    [prev, cur] = [cur, prev];
  }
  const cost = prev[m] / (n + m);
  if (!wantPath) return cost;
  const path = [];
  for (let i = n, j = m; i > 0 && j > 0;) {
    path.push([i - 1, j - 1]);
    const h = step[i * (m + 1) + j];
    if (h === 1) { i--; j--; } else if (h === 2) i--; else if (h === 3) j--; else break;
  }
  return { cost, path };
}

// Learns which sound features THIS person keeps steady between takes and which
// wander. Steady features count more. (Within-class variance along the warping
// path, shrunk towards the average so a handful of takes is enough.)
export function learnWeights(phrases, shrink = 0.3) {
  let d = 0, count = 0, sum = null;
  for (const p of phrases) for (let i = 0; i < p.takes.length; i++) for (let j = i + 1; j < p.takes.length; j++) {
    const A = p.takes[i], B = p.takes[j];
    if (!sum) { d = A.d; sum = new Float64Array(d); }
    for (const [x, y] of dtw(A, B, null, true).path) {
      for (let k = 0; k < d; k++) sum[k] += (A.v[x * d + k] - B.v[y * d + k]) ** 2;
      count++;
    }
  }
  if (!count) return null;
  const mean = sum.reduce((a, b) => a + b, 0) / d / count;
  const w = Float64Array.from(sum, s => 1 / ((1 - shrink) * s / count + shrink * mean));
  const avg = w.reduce((a, b) => a + b, 0) / d;
  return w.map(x => x / avg);
}

const score = ds => { const s = [...ds].sort((a, b) => a - b); return s.length > 1 ? (s[0] + s[1]) / 2 : s[0]; };

// Confidence limits: lower is stricter. Tuned on recordings that are not in the final test.
// lead: how far ahead (about 4%) the best phrase must be before Heard speaks for someone.
// Chosen on EasyCall commands that are not in the reported test.
export const SETTINGS = { lead: 0.04, speak: 0.07, handsFree: 0.0, ask: 0.25, noisePenalty: 0.10 };
const TYPICAL = 4.2; // usual distance between two takes, used until a phrase has two of its own

export class Matcher {
  // phrases: [{ id, takes: [features] }]
  constructor(phrases, { personal = true, room = true, settings = SETTINGS } = {}) {
    this.phrases = phrases.filter(p => p.takes.length);
    this.settings = settings;
    this.room = room;
    this.w = personal ? learnWeights(this.phrases) : null;
    this.#learnSpread();
  }

  // How much do this person's own takes of each phrase vary? Some phrases come out
  // almost the same every time, others don't, so each gets its own yardstick.
  // Half of it comes from the average phrase, because five takes is a small sample.
  #learnSpread() {
    const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
    const own = this.phrases.map(p => (p.takes.length < 2 ? [] : p.takes.map((t, i) =>
      score(p.takes.filter((_, j) => j !== i).map(u => dtw(t, u, this.w))))));
    const all = own.flat(), typical = all.length ? mean(all) : TYPICAL;
    this.spread = new Map(this.phrases.map((p, i) => [p.id, own[i].length ? (mean(own[i]) + typical) / 2 : typical]));
  }

  // In a noisy room, compare like with like: add the same noise to the saved takes.
  rank(f, skip) {
    const noisy = this.room && f.noise && f.snr < 32;
    return this.phrases.map(p => {
      const takes = skip ? p.takes.filter(t => t !== skip) : p.takes;
      const near = noisy ? takes.map(t => (t.mel ? inRoom(t, f.noise) : t)) : takes;
      return { id: p.id, distance: near.length ? score(near.map(t => dtw(f, t, this.w))) : Infinity };
    }).sort((a, b) => a.distance - b.distance);
  }

  // decision: "speak" (sure), "ask" (show choices), "unknown" (not a saved phrase)
  // Two things must hold to speak: it is close to how this phrase usually sounds,
  // and clearly closer than to any other phrase. They are added into one doubt score.
  match(f, { skip, handsFree = false } = {}) {
    const ranked = this.rank(f, skip);
    if (!ranked.length || ranked[0].distance === Infinity) return { decision: 'unknown', ranked, doubt: Infinity };
    const [a, b] = ranked, S = this.settings;
    const ahead = b ? Math.log(b.distance / a.distance) : Infinity;
    const doubt = Math.log(a.distance / this.spread.get(a.id)) - (b ? ahead : 0);
    const loud = Math.min(1, Math.max(0, (32 - (f.snr ?? 99)) / 22));
    const limit = (handsFree ? S.handsFree : S.speak) - S.noisePenalty * loud;
    return { decision: doubt <= limit && ahead >= S.lead ? 'speak' : doubt <= S.ask ? 'ask' : 'unknown', ranked, doubt };
  }

  // Tests every saved take against the others, so a person (or carer) can see
  // which phrases are reliable and which two get mixed up.
  selfCheck() {
    return this.phrases.map(p => {
      let right = 0, spoke = 0, wrong = 0; const mixed = {};
      if (p.takes.length < 2) return { id: p.id, takes: p.takes.length, right: 0, spoke: 0, wrong: 0, mixedWith: null, enough: false };
      for (const t of p.takes) {
        const r = this.match(t, { skip: t }), top = r.ranked[0].id;
        if (top === p.id) right++; else mixed[top] = (mixed[top] || 0) + 1;
        if (r.decision === 'speak') top === p.id ? spoke++ : wrong++;
      }
      const m = Object.entries(mixed).sort((a, b) => b[1] - a[1])[0];
      return { id: p.id, takes: p.takes.length, right, spoke, wrong, mixedWith: m ? m[0] : null, enough: true };
    });
  }
}
