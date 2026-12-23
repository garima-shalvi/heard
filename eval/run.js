// Accuracy test. Usage:  node eval/run.js <folder of wavs> [--enrol 5] [--out eval/results.json]
// Files are named  <phrase>_<speaker>_<take>.wav  (the Free Spoken Digit Dataset layout).
// Each speaker gets their own model. Nothing is shared between speakers.
import fs from 'node:fs';
import path from 'node:path';
import { readWav } from './wav.js';
import { analyse, resample } from '../js/dsp.js';
import { Matcher } from '../js/engine.js';

const dir = process.argv[2];
if (!dir) { console.error('Usage: node eval/run.js <folder of wavs>'); process.exit(1); }
const outAt = process.argv.indexOf('--out'), out = outAt > 0 ? process.argv[outAt + 1] : 'eval/results.json';
const enrolAt = process.argv.indexOf('--enrol'), MAX_ENROL = enrolAt > 0 ? +process.argv[enrolAt + 1] : 5, MAX_TAKES = 25;
const FULL = `${MAX_ENROL} takes`;

const data = {};
for (const f of fs.readdirSync(dir).sort()) {
  const m = f.match(/^(.+)_([^_]+)_(\d+)\.wav$/); if (!m) continue;
  ((data[m[2]] ??= {})[m[1]] ??= []).push([+m[3], path.join(dir, f)]);
}
const speakers = Object.keys(data);
for (const s of speakers) for (const p in data[s])
  data[s][p] = data[s][p].sort((a, b) => a[0] - b[0]).slice(0, MAX_TAKES).map(([, f]) => readWav(f));

let seed = 7;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());

// Stress versions of a recording. These are simple signal changes, NOT simulated dysarthria.
const changes = {
  clean: x => x,
  noise20: x => noisy(x, 20),
  noise10: x => noisy(x, 10),
  // speed drifts between 0.6x and 1.6x inside the same word, pitch unchanged
  tempo: (x, sr) => stretch(x, sr, Array.from({ length: 4 }, () => 0.6 + rnd())),
  // the same, but pitch and resonance move with the speed, like a tape (very harsh)
  tape: x => {
    const parts = 4, size = Math.floor(x.length / parts), r = [];
    for (let i = 0; i < parts; i++) r.push(resample(x.subarray(i * size, i === parts - 1 ? x.length : (i + 1) * size), 1000, 1000 * (0.6 + rnd())));
    const y = new Float32Array(r.reduce((n, a) => n + a.length, 0));
    let o = 0; for (const a of r) { y.set(a, o); o += a.length; }
    return y;
  },
};
// Overlap-add time stretch that looks for the best-matching splice point (WSOLA).
function stretch(x, sr, rates) {
  const w = Math.round(sr * 0.03), h = w >> 1, seek = Math.round(sr * 0.008), out = [];
  let pos = 0, last = 0;
  const y = new Float32Array(Math.ceil(x.length / Math.min(...rates)) + 2 * w);
  for (let o = 0; pos + w < x.length && o + w < y.length; o += h) {
    let at = Math.floor(pos);
    if (o) {
      let best = -Infinity, want = last + h;
      for (let c = Math.max(0, at - seek); c <= Math.min(x.length - w, at + seek); c++) {
        let s = 0; for (let k = 0; k < h; k += 2) s += x[c + k] * (x[want + k] || 0);
        if (s > best) { best = s; at = c; }
      }
    }
    for (let k = 0; k < w; k++) y[o + k] += x[at + k] * (0.5 - 0.5 * Math.cos(2 * Math.PI * k / w));
    last = at; out.length = o + w;
    pos += h * rates[Math.min(rates.length - 1, Math.floor(rates.length * pos / x.length))];
  }
  return y.subarray(0, out.length);
}
function noisy(x, snr) {
  let e = 0; for (const s of x) e += s * s;
  const sd = Math.sqrt(e / x.length / 10 ** (snr / 10));
  const pad = 1600, y = new Float32Array(x.length + 2 * pad); // quiet room before and after
  y.set(x, pad); for (let i = 0; i < y.length; i++) y[i] += sd * gauss();
  return y;
}

function run({ takes = MAX_ENROL, opts = {}, personal = true, change = 'clean', leaveOut = 0, fold = 0, room = true, handsFree = false }) {
  const t = { tests: 0, top: 0, top3: 0, spokeRight: 0, spokeWrong: 0, asked: 0, unknown: 0, notHeard: 0, strangers: 0, strangersSpoken: 0, perSpeaker: {} };
  for (const s of speakers) {
    const names = Object.keys(data[s]).sort(), known = leaveOut ? names.filter((_, i) => Math.floor(i / leaveOut) !== fold) : names;
    const feat = r => analyse(changes[change](r.x, r.sr), r.sr, opts);
    const phrases = known.map(id => ({ id, takes: data[s][id].slice(0, takes).map(r => analyse(r.x, r.sr, opts)).filter(Boolean) }));
    const m = new Matcher(phrases, { personal, room });
    let right = 0, n = 0;
    for (const id of names) for (const r of data[s][id].slice(MAX_ENROL)) {
      const f = feat(r);
      if (!known.includes(id)) { t.strangers++; if (f && m.match(f, { handsFree }).decision === 'speak') t.strangersSpoken++; continue; }
      t.tests++; n++;
      if (!f) { t.notHeard++; continue; } // counted as a failure
      const q = m.match(f, { handsFree }), ok = q.ranked[0].id === id;
      if (ok) { t.top++; right++; }
      if (q.ranked.slice(0, 3).some(z => z.id === id)) t.top3++;
      if (q.decision === 'speak') ok ? t.spokeRight++ : t.spokeWrong++; else if (q.decision === 'ask') t.asked++; else t.unknown++;
    }
    t.perSpeaker[s] = +(100 * right / n).toFixed(1);
  }
  const pc = k => +(100 * t[k] / t.tests).toFixed(1);
  return { tests: t.tests, top1: pc('top'), top3: pc('top3'), spokeRight: pc('spokeRight'), spokeWrong: pc('spokeWrong'), asked: pc('asked'), unknown: pc('unknown'), notHeard: pc('notHeard'),
    ...(leaveOut ? { strangers: t.strangers, strangersSpoken: +(100 * t.strangersSpoken / t.strangers).toFixed(1) } : {}), perSpeaker: t.perSpeaker };
}

const R = { dataset: path.resolve(dir).split(path.sep).slice(-2).join('/'), speakers: speakers.length, phrases: Object.keys(data[speakers[0]]).length, results: {} };
const show = (name, cfg) => {
  const r = R.results[name] = run(cfg);
  console.log(name.padEnd(34), `top-1 ${r.top1}%  top-3 ${r.top3}%  spoke right ${r.spokeRight}%  spoke WRONG ${r.spokeWrong}%` + (r.strangers ? `  unsaved words spoken ${r.strangersSpoken}%` : ''));
};
show(FULL, {});
for (let k = MAX_ENROL - 1; k >= 1; k--) show(k === 1 ? '1 take' : `${k} takes`, { takes: k });
show('without personal weighting', { personal: false });
show('without deltas', { opts: { deltas: false } });
show('without normalising', { opts: { normalise: false }, personal: false });
show('background noise, 20 dB SNR', { change: 'noise20' });
show('background noise, 10 dB SNR', { change: 'noise10' });
show('uneven speed, 0.6x to 1.6x', { change: 'tempo' });
show('uneven speed and pitch together', { change: 'tape' });
show('10 dB, without room matching', { change: 'noise10', room: false });
show('hands-free (stricter)', { handsFree: true });
// Unsaved words: hide two words at a time until every word has had a turn, then average.
for (const [name, handsFree] of [['never-saved words', false], ['never-saved words, hands-free', true]]) {
  const folds = Math.floor(R.phrases / 2), rs = Array.from({ length: folds }, (_, fold) => run({ leaveOut: 2, fold, handsFree }));
  const avg = k => +(rs.reduce((s, r) => s + r[k], 0) / folds).toFixed(1);
  R.results[name] = { unsavedTests: rs.reduce((s, r) => s + r.strangers, 0), unsavedSpoken: avg('strangersSpoken'), savedSpokenRight: avg('spokeRight') };
  console.log(name.padEnd(34), `spoken aloud by mistake ${avg('strangersSpoken')}%   saved words spoken right ${avg('spokeRight')}%`);
}
fs.writeFileSync(out, JSON.stringify(R, null, 1));
console.log('\nPer speaker:', R.results[FULL].perSpeaker, '\nSaved to', out);
