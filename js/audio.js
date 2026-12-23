// Microphone, playback and the speaking voice.
import { resample } from './dsp.js';
export const RATE = 16000;

let ctx;
export async function context() {
  ctx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') await ctx.resume();
  return ctx;
}

// Decides when someone has finished speaking. Separate from the mic so it can be tested.
export class EndDetector {
  constructor({ pause = 1.5, max = 12, wait = 6 } = {}) { Object.assign(this, { pause, max, wait, t: 0, floor: -50, loud: 0, quiet: 0, started: false }); }
  push(db, dt) {
    this.t += dt;
    if (!this.started) this.floor = this.t < 0.15 ? Math.min(-35, db) : Math.min(-35, db < this.floor ? db : this.floor + 0.02 * (db - this.floor));
    const speech = db > Math.max(-55, this.floor + 10);
    if (speech) { this.loud += dt; this.quiet = 0; } else { this.quiet += dt; if (!this.started && this.quiet > 0.1) this.loud = 0; }
    if (this.loud > 0.08) this.started = true;
    if (this.t >= this.max) return 'done';
    if (this.started && this.quiet >= this.pause) return 'done';
    if (!this.started && this.t >= this.wait) return 'silent';
    return null;
  }
}

// Records until the speaker stops. Returns { promise, stop, cancel }.
export function listen({ pause, onLevel = () => {} } = {}) {
  let finish, fail, stream, node, src, over = false;
  const blocks = [];
  const promise = new Promise((a, b) => { finish = a; fail = b; });
  const close = () => { over = true; stream?.getTracks().forEach(t => t.stop()); src?.disconnect(); node?.disconnect(); };
  const end = result => {
    if (over) return;
    const sr = ctx?.sampleRate; close();
    if (result !== 'ok') return finish(null);
    const n = blocks.reduce((s, b) => s + b.length, 0), all = new Float32Array(n);
    let o = 0; for (const b of blocks) { all.set(b, o); o += b.length; }
    finish(resample(all, sr, RATE));
  };
  (async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('No microphone access here', 'NotAllowedError');
      const c = await context();
      // Noise suppression is off on purpose: it can erase unusual speech sounds.
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1 } });
      if (over) return stream.getTracks().forEach(t => t.stop());
      if (!c.heardTap) { await c.audioWorklet.addModule('js/worklet.js'); c.heardTap = true; }
      if (over) return stream.getTracks().forEach(t => t.stop());
      src = c.createMediaStreamSource(stream); node = new AudioWorkletNode(c, 'tap');
      const det = new EndDetector({ pause });
      let acc = [], len = 0; const hop = Math.round(c.sampleRate * 0.03);
      node.port.onmessage = e => {
        if (over) return;
        blocks.push(e.data); acc.push(e.data); len += e.data.length;
        if (len < hop) return;
        let s = 0; for (const b of acc) for (const v of b) s += v * v;
        const db = 10 * Math.log10(s / len + 1e-10), r = det.push(db, len / c.sampleRate);
        acc = []; len = 0;
        onLevel(Math.max(0, Math.min(1, (db + 55) / 45)), det.started);
        if (r === 'done') end('ok'); else if (r === 'silent') end('silent');
      };
      src.connect(node);
    } catch (err) { if (!over) { close(); fail(err); } }
  })();
  return { promise, stop: () => end('ok'), cancel: () => end('cancel') };
}

export async function play(pcm, sr = RATE) {
  const c = await context(), b = c.createBuffer(1, pcm.length, sr);
  b.copyToChannel(pcm, 0);
  const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start();
  return new Promise(r => { s.onended = r; setTimeout(r, pcm.length / sr * 1000 + 400); });
}

// Reads the 16-bit wav files of the sample voice without needing the browser's
// audio decoder. Tries again if the connection drops one of the many small files.
export async function loadWav(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url); if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
      return parseWav(await res.arrayBuffer());
    } catch (err) {
      if (attempt === 4) throw err;
      await new Promise(r => setTimeout(r, 300 * attempt));
    }
  }
}
export function parseWav(buffer) {
  const v = new DataView(buffer), tag = p => String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3));
  let sr = RATE, ch = 1;
  for (let p = 12; p + 8 <= v.byteLength;) {
    const id = tag(p), size = v.getUint32(p + 4, true);
    if (id === 'fmt ') { ch = v.getUint16(p + 10, true); sr = v.getUint32(p + 12, true); }
    if (id === 'data') {
      const n = Math.floor(Math.min(size, v.byteLength - p - 8) / 2 / ch);
      return resample(Float32Array.from({ length: n }, (_, i) => v.getInt16(p + 8 + i * 2 * ch, true) / 32768), sr, RATE);
    }
    p += 8 + size + (size & 1);
  }
  throw new Error('Not a wav file');
}

const SCRIPTS = [[/[\u0900-\u097F]/, 'hi'], [/[\u0B80-\u0BFF]/, 'ta'], [/[\u0C00-\u0C7F]/, 'te'], [/[\u0980-\u09FF]/, 'bn'], [/[\u0A80-\u0AFF]/, 'gu'],
  [/[\u0C80-\u0CFF]/, 'kn'], [/[\u0D00-\u0D7F]/, 'ml'], [/[\u0A00-\u0A7F]/, 'pa'], [/[\u0600-\u06FF]/, 'ur'], [/[\u3040-\u30FF]/, 'ja'], [/[\u4E00-\u9FFF]/, 'zh']];
export const scriptLang = text => SCRIPTS.find(([r]) => r.test(text))?.[1] || null;
export const voices = () => window.speechSynthesis?.getVoices() || [];

// Says text with the device's voice. Resolves false when the device has no suitable voice.
export function speak(text, voiceName) {
  const S = window.speechSynthesis; if (!S) return Promise.resolve(false);
  S.cancel();
  const u = new SpeechSynthesisUtterance(text), all = voices(), lang = scriptLang(text);
  const v = lang ? all.find(x => x.lang.toLowerCase().startsWith(lang)) : all.find(x => x.name === voiceName);
  if (lang && !v) return Promise.resolve(false);
  if (v) { u.voice = v; u.lang = v.lang; }
  u.rate = 0.95;
  return new Promise(r => {
    u.onend = () => r(true); u.onerror = () => r(false);
    setTimeout(() => r(all.length > 0), 1500 + text.length * 120);
    S.speak(u);
  });
}
