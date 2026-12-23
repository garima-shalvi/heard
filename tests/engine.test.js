import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readWav } from '../eval/wav.js';
import { analyse, trim, resample, fft, inRoom } from '../js/dsp.js';
import { dtw, learnWeights, Matcher } from '../js/engine.js';

const info = JSON.parse(fs.readFileSync(new URL('../samples/index.json', import.meta.url)));
const load = n => { const { x, sr } = readWav(new URL(`../samples/${n}.wav`, import.meta.url)); return analyse(x, sr); };
const matcher = () => new Matcher(info.phrases.map(p => ({ id: p.id, takes: [0, 1, 2, 3, 4].map(k => load(`${p.id}_${k}`)) })));

test('fft finds the frequency of a sine wave', () => {
  const n = 256, re = Float64Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * 10 * i / n)), im = new Float64Array(n);
  fft(re, im);
  const mag = Array.from({ length: n / 2 }, (_, k) => Math.hypot(re[k], im[k]));
  assert.equal(mag.indexOf(Math.max(...mag)), 10);
});
test('silence and near-silence give no result', () => {
  assert.equal(analyse(new Float32Array(16000), 16000), null);
  assert.equal(analyse(new Float32Array(10), 16000), null);
});
test('trim keeps a pause inside a phrase', () => {
  const sr = 16000, x = new Float32Array(sr * 3);
  for (let i = 0; i < x.length; i++) { const t = i / sr; x[i] = (t > .5 && t < 1) || (t > 2 && t < 2.5) ? Math.sin(2 * Math.PI * 220 * t) * .5 : 1e-4 * Math.sin(i); }
  const t = trim(x, sr);
  assert.ok(t.start / sr > .35 && t.start / sr < .55 && t.end / sr > 2.4 && t.end / sr < 2.65);
});
test('resample changes length by the rate', () => { assert.equal(resample(new Float32Array(48000), 48000, 16000).length, 16000); });
test('dtw: zero to itself, symmetric, positive to others', () => {
  const a = load('water_0'), b = load('pain_0');
  assert.ok(dtw(a, a) < 1e-9); assert.ok(dtw(a, b) > 0.5);
  assert.ok(Math.abs(dtw(a, b) - dtw(b, a)) < 0.05);
});
test('a stretched recording stays closest to its own phrase', () => {
  const { x, sr } = readWav(new URL('../samples/water_6.wav', import.meta.url));
  assert.equal(matcher().rank(analyse(resample(x, 1, 1.15), sr))[0].id, 'water');
});
test('personal weights are positive and average to one', () => {
  const w = learnWeights([{ takes: [load('yes_0'), load('yes_1'), load('yes_2')] }]);
  assert.ok(w.every(v => v > 0)); assert.ok(Math.abs(w.reduce((a, b) => a + b) / w.length - 1) < 1e-9);
});
test('unseen sample attempts never speak the wrong phrase', () => {
  const m = matcher(); let right = 0;
  for (const p of info.phrases) for (const k of [5, 6, 7]) {
    const r = m.match(load(`${p.id}_${k}`));
    if (r.decision === 'speak') assert.equal(r.ranked[0].id, p.id);
    if (r.ranked[0].id === p.id) right++;
  }
  assert.ok(right >= 22, `${right} of 24`);
});
test('a sound that was never saved is not spoken', () => {
  const m = matcher(); for (const o of info.others) assert.notEqual(m.match(load(o)).decision, 'speak');
});
test('two phrases that sound the same are asked about, not guessed', () => {
  const t = k => load(`water_${k}`), m = new Matcher([{ id: 'a', takes: [t(0), t(1), t(2)] }, { id: 'b', takes: [t(0), t(1), t(2)] }]);
  assert.equal(m.match(t(5)).decision, 'ask');
});
test('hands-free is never looser than tapping', () => {
  const m = matcher(), sure = o => m.match(load('no_6'), o).decision === 'speak';
  assert.ok(!sure({ handsFree: true }) || sure({}));
  for (const o of info.others) assert.notEqual(m.match(load(o), { handsFree: true }).decision, 'speak');
});
test('room matching brings a saved recording closer to a noisy attempt', () => {
  const { x, sr } = readWav(new URL('../samples/water_6.wav', import.meta.url));
  let s = 1; const hiss = () => { s = (s * 1664525 + 1013904223) >>> 0; return (s / 2 ** 32 - .5) * .12; };
  const f = analyse(x.map(v => v + hiss()), sr), saved = load('water_0');
  assert.ok(f.noise && f.snr < 32);
  assert.ok(dtw(f, inRoom(saved, f.noise)) < dtw(f, saved));
});
test('empty and single-take libraries do not crash', () => {
  const f = load('yes_0');
  assert.equal(new Matcher([]).match(f).decision, 'unknown');
  assert.equal(new Matcher([{ id: 'a', takes: [f] }]).selfCheck()[0].enough, false);
});
