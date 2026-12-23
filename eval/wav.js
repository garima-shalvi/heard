import fs from 'node:fs';
// Reads mono or stereo 16-bit PCM wav files.
export function readWav(file) {
  const b = fs.readFileSync(file);
  let p = 12, sr = 0, ch = 1, bits = 16;
  while (p < b.length - 8) {
    const id = b.toString('ascii', p, p + 4), size = b.readUInt32LE(p + 4);
    if (id === 'fmt ') { ch = b.readUInt16LE(p + 10); sr = b.readUInt32LE(p + 12); bits = b.readUInt16LE(p + 22); }
    if (id === 'data') {
      if (bits !== 16) throw new Error(`${file}: need 16-bit PCM, got ${bits}-bit`);
      const n = Math.floor(Math.min(size, b.length - p - 8) / 2 / ch), x = new Float32Array(n);
      for (let i = 0; i < n; i++) x[i] = b.readInt16LE(p + 8 + i * 2 * ch) / 32768;
      return { x, sr };
    }
    p += 8 + size + (size & 1);
  }
  throw new Error(`${file}: no audio data`);
}
