// Keeps phrases and recordings in this browser only. Nothing is uploaded.
const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('heard', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('phrases', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const run = async (mode, fn) => {
  const db = await open();
  try {
    return await new Promise((ok, no) => {
      const t = db.transaction('phrases', mode), q = fn(t.objectStore('phrases'));
      t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error);
    });
  } finally { db.close(); }
};
export const all = () => run('readonly', s => s.getAll());
export const put = p => run('readwrite', s => s.put(p));
export const remove = id => run('readwrite', s => s.delete(id));
export const clear = () => run('readwrite', s => s.clear());

export const toPcm16 = f => Int16Array.from(f, v => Math.max(-1, Math.min(1, v)) * 32767);
export const fromPcm16 = i => Float32Array.from(i, v => v / 32767);

const b64 = i16 => { const b = new Uint8Array(i16.buffer, i16.byteOffset, i16.byteLength); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
const unb64 = s => { const b = Uint8Array.from(atob(s), c => c.charCodeAt(0)); return new Int16Array(b.buffer, 0, b.length >> 1); };

export const exportJson = phrases => JSON.stringify({ app: 'heard', version: 1, phrases: phrases.map(p => ({ id: p.id, text: p.text, order: p.order, clip: p.clip ? b64(p.clip) : null, takes: p.takes.map(b64) })) });
export function importJson(text) {
  const d = JSON.parse(text);
  if (d.app !== 'heard' || !Array.isArray(d.phrases)) throw new Error('That file is not a Heard backup.');
  return d.phrases.map((p, i) => ({ id: String(p.id), text: String(p.text).slice(0, 120), order: +p.order || i, clip: p.clip ? unb64(p.clip) : null, takes: (p.takes || []).map(unb64) }));
}
