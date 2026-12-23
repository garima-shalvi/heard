import { analyse } from './dsp.js';
import { Matcher, dtw } from './engine.js';
import * as store from './store.js';
import { RATE, listen, play, loadWav, speak, voices, context } from './audio.js';

const $ = s => document.querySelector(s), main = $('#main'), dialog = $('#dialog');
const GOAL = 3, MAX_TAKES = 12;

// Small DOM helper. Text is always set as text, never as HTML.
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter(x => x != null && x !== false));
  return e;
}
let toastTimer;
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => e.classList.remove('on'), 4500); }
const saved = k => { try { return localStorage.getItem('heard-' + k); } catch { return null; } };
const save = (k, v) => { try { localStorage.setItem('heard-' + k, v); } catch { /* private window */ } };

// ---------- data ----------
const settings = { pause: +saved('pause') || 1.5, voice: saved('voice') || '' };
let mine = [], sample = null, canSave = true, matcher = null;
const feats = new WeakMap(); // recording -> features
const feat = t => { if (!feats.has(t)) feats.set(t, analyse(store.fromPcm16(t), RATE)); return feats.get(t); };
const phrases = () => (sample ? sample.phrases : mine);
const byId = id => phrases().find(p => p.id === id);
const ready = () => phrases().filter(p => p.takes.length);
const engine = () => matcher ??= new Matcher(phrases().map(p => ({ id: p.id, takes: p.takes.map(feat).filter(Boolean) })));
async function keep(p) {
  matcher = null;
  if (sample) return;
  try { await store.put(p); } catch { if (canSave) toast('This browser is not letting Heard save. Your phrases will be lost when you close the page.'); canSave = false; }
}

// ---------- speaking ----------
async function say(p) {
  if (p.clip) return play(store.fromPcm16(p.clip));
  if (!(await speak(p.text, settings.voice))) toast('This device has no voice for that. Record a clear version under Phrases.');
}

// ---------- microphone button ----------
const BARS = [.5, .9, 1, .7, .45];
function micButton(label, onclick) {
  const text = h('span', {}, label);
  const b = h('button', { class: 'mic', onclick }, h('span', { class: 'bars', 'aria-hidden': 'true' }, BARS.map(k => h('i', { style: `--k:${k}` }))), text);
  b.level = l => b.style.setProperty('--l', l.toFixed(2));
  b.label = t => { text.textContent = t; };
  return b;
}
let live = null;
async function record(button, idle) {
  if (live) { live.stop(); return undefined; }
  window.speechSynthesis?.cancel();
  button.label('Listening. Tap to stop');
  live = listen({ pause: settings.pause, onLevel: l => button.level(l) });
  try { return await live.promise; }
  catch (e) {
    toast(e.name === 'NotFoundError' ? 'No microphone found.' : 'Heard cannot use the microphone here. Allow it in your browser, or try the sample voice.');
    return undefined;
  } finally { live = null; button.level(0); button.label(idle); }
}

// ---------- Talk ----------
let turn = { kind: 'idle' }, sampleTurn = {};
const IDLE = 'Tap and speak';

async function heard(pcm, handsFree = false) {
  const f = pcm && analyse(pcm, RATE);
  if (!f) { if (handsFree) return; turn = { kind: 'quiet' }; return render(); }
  const r = engine().match(f, { handsFree });
  if (handsFree && r.decision === 'unknown') return; // other people talking, TV, a cough
  turn = { kind: r.decision, take: store.toPcm16(pcm), options: r.ranked.slice(0, 3).map(x => x.id) };
  render();
  if (r.decision === 'speak') await say(byId(r.ranked[0].id));
}

// Choosing the right phrase speaks it and teaches Heard that recording.
async function choose(id) {
  const p = byId(id), take = turn.take;
  turn = { kind: 'speak', options: [id], taught: !!take };
  if (take) { p.takes.push(take); if (p.takes.length > MAX_TAKES) p.takes.splice(0, 1); await keep(p); }
  render(); say(p);
}

// Hands-free: keeps listening, so nobody has to tap. It is stricter about speaking,
// and the microphone is off while Heard itself talks, so it never answers itself.
let free = false, awake = null;
async function handsFree() {
  free = true; render();
  try { awake = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ }
  const mic = () => main.querySelector('.talk .mic');
  const b = { level: l => mic()?.level(l), label: () => mic()?.label(FREE) };
  while (free) {
    const pcm = await record(b, FREE);
    if (pcm === undefined) break;
    if (free && pcm) await heard(pcm, true);
  }
  free = false; awake?.release?.().catch(() => {}); awake = null; if (shown === 'talk') render();
}
function stopFree() { free = false; live?.cancel(); }
const FREE = 'Always listening. Tap to stop';

function talkView() {
  const list = phrases(), can = ready().length > 1;
  if (!list.length) return [welcome()];
  const mic = micButton(free ? FREE : IDLE, async () => { if (free) return stopFree(); const pcm = await record(mic, IDLE); if (pcm !== undefined) heard(pcm); });
  mic.disabled = !can;
  const option = id => h('button', { onclick: () => choose(id) }, byId(id).text);
  const said = h('section', { class: 'said', 'aria-live': 'polite' });
  if (!can) said.append(h('h1', {}, 'Record two phrases to begin'), h('div', {}, h('button', { onclick: () => { location.hash = 'phrases'; } }, 'Go to phrases')));
  else if (turn.kind === 'speak') {
    const p = byId(turn.options[0]);
    said.append(h('p', { class: 'big' }, p.text),
      h('div', { class: 'row' }, h('button', { onclick: () => say(p) }, 'Say it again'), turn.take && h('button', { class: 'quiet', onclick: () => { turn = { ...turn, kind: 'fix' }; render(); } }, 'That’s not it')),
      h('div', {}, h('a', { class: 'btn', href: `https://wa.me/?text=${encodeURIComponent(p.text)}`, target: '_blank', rel: 'noopener' }, 'Send it on WhatsApp')),
      turn.taught ? h('p', { class: 'note' }, 'Learned. Heard will use that recording next time.') : '');
  } else if (turn.kind === 'ask') said.append(h('h1', {}, 'Did you mean…'), h('div', { class: 'choices' }, turn.options.map(option)), h('div', {}, h('button', { class: 'quiet', onclick: reset }, 'None of these')));
  else if (turn.kind === 'fix') said.append(h('h1', {}, 'What did you mean?'), h('div', { class: 'choices' }, list.filter(p => p.id !== turn.options[0]).map(p => option(p.id))), h('div', {}, h('button', { class: 'quiet', onclick: reset }, 'Cancel')));
  else if (turn.kind === 'unknown') said.append(h('h1', {}, 'I don’t know that one yet'), h('p', {}, 'Try again, or tap the phrase you want below.'));
  else if (turn.kind === 'quiet') said.append(h('h1', {}, 'I didn’t hear anything'), h('p', {}, 'Tap the button, then speak when the bars move.'));
  else said.append(h('h1', {}, 'Say it your way. Heard will say it clearly.'), h('p', { class: 'note' }, 'If Heard isn’t sure, it asks before it speaks.'));
  return [
    h('section', { class: 'talk' }, mic, said),
    !sample && can && h('section', { class: 'row free' }, h('button', { class: free ? '' : 'quiet', 'aria-pressed': String(free), onclick: () => (free ? stopFree() : live || handsFree()) }, free ? 'Stop hands-free' : 'Hands-free'),
      h('p', { class: 'note' }, free ? 'Just speak. Heard ignores sounds it doesn’t know.' : 'No tapping: Heard keeps listening until you stop it. On a keyboard or switch, press Space to speak.')),
    sample && sampleBox(),
    h('section', { class: 'list' }, h('h2', {}, 'Or tap a phrase'), h('div', { class: 'tiles' }, list.map(p => h('button', { onclick: () => say(p) }, p.text)))),
  ];
}
const reset = () => { turn = { kind: 'idle' }; render(); };

function welcome() {
  return h('section', { class: 'talk' },
    h('div', { class: 'mic', style: 'display:flex;align-items:center;justify-content:center;background:var(--main);color:var(--on-main);--l:.35', 'aria-hidden': 'true' }, h('span', { class: 'bars', style: 'height:120px' }, BARS.map(k => h('i', { style: `--k:${k * 2.2};width:18px;border-radius:9px` })))),
    h('div', { class: 'said' }, h('h1', {}, 'Say it your way. Heard will say it clearly.'),
      h('p', {}, 'For people whose speech others find hard to understand. Record a phrase three times, however it comes out. Heard learns your sounds, in any language.'),
      h('div', { class: 'row' }, h('button', { onclick: () => edit() }, 'Add my first phrase'), h('button', { class: 'quiet', onclick: startSample }, 'Try a sample voice')),
      h('p', { class: 'note' }, 'Your recordings stay on this device.')));
}

// ---------- sample voice ----------
async function startSample(e) {
  const b = e?.currentTarget; if (b) { b.disabled = true; b.textContent = 'Loading…'; }
  try {
    const info = await (await fetch('samples/index.json')).json();
    const list = await Promise.all(info.phrases.map(async (p, i) => {
      const all = await Promise.all(Array.from({ length: info.takes }, (_, k) => loadWav(`samples/${p.id}_${k}.wav`)));
      return { id: p.id, text: p.text, order: i, clip: null, takes: all.slice(0, info.saved).map(store.toPcm16), tries: all.slice(info.saved) };
    }));
    const others = await Promise.all(info.others.map(o => loadWav(`samples/${o}.wav`)));
    sample = { phrases: list, others }; matcher = null; sampleTurn = {}; turn = { kind: 'idle' };
    if (location.hash !== '#talk') location.hash = 'talk'; else render();
    render();
  } catch (err) { console.error(err); toast('The sample voice could not load. Check your connection and try again.'); if (b) { b.disabled = false; b.textContent = 'Try a sample voice'; } }
}
function stopSample() { sample = null; matcher = null; turn = { kind: 'idle' }; render(); }
let busy = false;
async function trySample(key, list) {
  if (busy) return; busy = true;
  const pcm = list[(sampleTurn[key] = (sampleTurn[key] ?? -1) + 1) % list.length];
  window.scrollTo({ top: 0 });
  try { await play(pcm).catch(() => {}); await heard(pcm); } finally { busy = false; }
}
function sampleBox() {
  return h('section', { class: 'sample' },
    h('h2', {}, 'Sample voice: pick something for it to try to say'),
    h('p', { class: 'note' }, 'You’ll hear an unclear attempt, then what Heard makes of it. These are new recordings, not the ones it learned from. The voice is computer-made, not a real person.'),
    h('div', { class: 'tiles' }, sample.phrases.map(p => h('button', { onclick: () => trySample(p.id, p.tries) }, p.text)),
      h('button', { onclick: () => trySample('others', sample.others) }, 'Something it never learned')),
    h('div', {}, h('button', { class: 'quiet', onclick: stopSample }, 'Stop the sample and use my own voice')));
}

// ---------- Phrases ----------
const STARTERS = {
  English: ['Yes', 'No', 'I need water', 'I am in pain', 'I need the toilet', 'Please call my family', 'Please give me time to speak', 'Thank you'],
  'हिन्दी': ['हाँ', 'नहीं', 'मुझे पानी चाहिए', 'मुझे दर्द हो रहा है', 'मुझे शौचालय जाना है', 'मेरे परिवार को फ़ोन कीजिए', 'मुझे बोलने का समय दीजिए', 'धन्यवाद'],
  'தமிழ்': ['ஆம்', 'இல்லை', 'எனக்கு தண்ணீர் வேண்டும்', 'எனக்கு வலிக்கிறது', 'நான் கழிப்பறைக்கு போக வேண்டும்', 'என் குடும்பத்தை அழையுங்கள்', 'பேச எனக்கு நேரம் கொடுங்கள்', 'நன்றி'],
};
let lang = STARTERS[saved('lang')] ? saved('lang') : 'English';
function phrasesView() {
  const left = STARTERS[lang].filter(s => !phrases().some(p => p.text === s));
  return [
    h('div', { class: 'row', style: 'justify-content:space-between' }, h('h1', {}, sample ? 'Sample phrases' : 'Your phrases'), h('button', { onclick: () => edit() }, 'Add a phrase')),
    sample && h('p', { class: 'note' }, 'You are using the sample voice. Changes here are not kept.'),
    h('div', { class: 'list' }, phrases().map(p => h('article', { class: 'item' }, h('strong', {}, p.text),
      h('span', { class: 'sub' }, p.takes.length >= GOAL ? `${p.takes.length} recordings` : `${p.takes.length} of ${GOAL} recordings`, p.clip ? ', with a recorded clear voice' : ''),
      h('div', { class: 'row' }, h('button', { class: 'quiet', onclick: () => say(p), 'aria-label': `Hear: ${p.text}` }, 'Hear'), h('button', { onclick: () => edit(p), 'aria-label': `Record or change: ${p.text}` }, p.takes.length < GOAL ? 'Record' : 'Change'))))),
    !sample && h('section', { class: 'list' }, h('h2', {}, 'Phrases people often need'),
      h('div', { class: 'row', role: 'group', 'aria-label': 'Language' }, Object.keys(STARTERS).map(l => h('button', { class: l === lang ? '' : 'quiet', 'aria-pressed': String(l === lang), onclick: () => { lang = l; save('lang', l); render(); } }, l))), h('div', { class: 'tiles' }, left.map(t => h('button', { onclick: () => edit(null, t) }, t)))),
  ];
}

// A recording that sounds unlike the others usually means a cough or a false start.
function oddOne(takes) {
  const f = takes.map(feat); if (f.filter(Boolean).length < 4) return -1;
  const d = f.map((a, i) => { if (!a) return Infinity; const s = f.filter((b, j) => b && j !== i).map(b => dtw(a, b)).sort((x, y) => x - y); return s[s.length >> 1]; });
  const mid = [...d].sort((a, b) => a - b)[d.length >> 1], worst = d.indexOf(Math.max(...d));
  return d[worst] > mid * 1.35 ? worst : -1;
}

function edit(existing, text = '') {
  const p = existing || { id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, text, order: Date.now(), clip: null, takes: [] };
  let stored = !!existing, sure = false;
  const name = h('input', { id: 'phrase-text', maxlength: 120, autocomplete: 'off', placeholder: 'For example: I need water' }); name.value = p.text;
  const update = async () => {
    p.text = name.value.trim(); if (!p.text) return false;
    if (!stored) { (sample ? sample.phrases : mine).push(p); stored = true; }
    await keep(p); return true;
  };
  name.addEventListener('change', () => { if (stored) update(); });
  const need = () => { if (name.value.trim()) return true; toast('Type the phrase first.'); name.focus(); return false; };
  const idle = () => (p.takes.length < GOAL ? `Record ${p.takes.length + 1} of ${GOAL}` : 'Record another');
  const mic = micButton(idle(), async () => {
    if (!live && !need()) return;
    const pcm = await record(mic, idle()); if (pcm === undefined || !dialog.open) return;
    if (!pcm || !analyse(pcm, RATE)) return toast('I didn’t hear anything. Please try again.');
    p.takes.push(store.toPcm16(pcm)); if (p.takes.length > MAX_TAKES) p.takes.shift();
    await update(); paint();
  });
  const tip = h('p', { class: 'note', role: 'status' }), body = h('div'), clipBox = h('div', { class: 'row' });
  function paint() {
    tip.textContent = p.takes.length < GOAL ? '' : p.takes.length < 5 ? 'Ready to use. Add more recordings for better accuracy.' : 'Ready to use.';
    mic.label(idle()); const odd = oddOne(p.takes);
    body.replaceChildren(h('ul', { class: 'takes' }, p.takes.map((t, i) => h('li', {}, h('span', {}, `Recording ${i + 1}`, i === odd && h('span', { class: 'warn' }, ' sounds different from the rest')),
      h('span', { class: 'row' }, h('button', { class: 'quiet', onclick: () => play(store.fromPcm16(t)), 'aria-label': `Play recording ${i + 1}` }, 'Play'),
        h('button', { class: 'bad', onclick: async () => { p.takes.splice(i, 1); await update(); paint(); }, 'aria-label': `Remove recording ${i + 1}` }, 'Remove'))))));
    const rec = h('button', { class: 'quiet', onclick: async () => {
      if (live) return live.stop(); if (!need()) return;
      const pcm = await record({ level() {}, label: t => { rec.textContent = t; } }, 'Record a clear voice');
      if (pcm && analyse(pcm, RATE)) { p.clip = store.toPcm16(pcm); await update(); paint(); }
    } }, p.clip ? 'Replace the clear voice' : 'Record a clear voice');
    clipBox.replaceChildren(rec, p.clip ? h('button', { class: 'quiet', onclick: () => play(store.fromPcm16(p.clip)) }, 'Play it') : '', p.clip ? h('button', { class: 'bad', onclick: async () => { p.clip = null; await update(); paint(); } }, 'Use the device voice') : '');
  }
  paint();
  const del = h('button', { class: 'bad', onclick: async () => {
    if (!sure) { sure = true; del.textContent = 'Delete this phrase and its recordings?'; return; }
    const arr = phrases(); arr.splice(arr.indexOf(p), 1); matcher = null; stored = false;
    if (!sample) await store.remove(p.id).catch(() => {});
    if (turn.options?.includes(p.id)) turn = { kind: 'idle' };
    deleted = true; dialog.close();
  } }, 'Delete phrase');
  let deleted = false;
  dialog.replaceChildren(h('div', { class: 'in' }, h('h2', {}, existing ? 'Change phrase' : 'New phrase'),
    h('label', { for: 'phrase-text' }, 'What should Heard say?', name),
    h('p', { class: 'note' }, 'Say it the way it naturally comes out. It doesn’t need to sound like the words.'), mic, tip, body,
    h('h2', {}, 'Who says it clearly?'), h('p', { class: 'note' }, 'Heard uses this device’s voice. Or a relative can record it once, which works in any language.'), clipBox,
    h('div', { class: 'row', style: 'justify-content:space-between' }, h('button', { onclick: async () => { if (!name.value.trim() && !stored) return dialog.close(); if (need()) { await update(); dialog.close(); } } }, 'Done'), existing && del)));
  dialog.onclose = async () => { live?.cancel(); if (!deleted && stored && name.value.trim()) await update(); render(); };
  dialog.showModal(); if (!p.text) name.focus();
}

// ---------- Reliability ----------
function checkView() {
  if (ready().length < 2) return [h('h1', {}, 'Record two phrases first'), h('p', {}, 'Then this page shows how reliably Heard can tell them apart.')];
  const rows = engine().selfCheck(), tested = rows.filter(r => r.enough), total = tested.reduce((s, r) => s + r.takes, 0), right = tested.reduce((s, r) => s + r.right, 0), wrong = tested.reduce((s, r) => s + r.wrong, 0);
  return [
    h('h1', {}, total ? `Heard told ${right} of ${total} recordings apart correctly` : 'Record each phrase at least twice'),
    h('p', { class: 'note' }, `Each recording is hidden in turn and guessed from the others. ${wrong ? `It would have said the wrong phrase aloud ${wrong} ${wrong === 1 ? 'time' : 'times'}.` : 'It would not have said the wrong phrase aloud.'} Everyday use can be harder, especially with noise.`),
    h('div', { class: 'list' }, rows.map(r => {
      const p = byId(r.id), mix = r.mixedWith && byId(r.mixedWith);
      return h('article', { class: 'item' }, h('strong', {}, p.text),
        h('div', { class: 'sub' }, r.enough ? [h('div', { class: 'meter', 'aria-hidden': 'true' }, Array.from({ length: r.takes }, (_, i) => h('i', { class: i < r.right ? 'on' : 'off' }))), `${r.right} of ${r.takes} right`] : 'Needs at least two recordings',
          mix && h('div', { class: 'warn' }, `Gets mixed up with “${mix.text}”. Add recordings, or use a different sound for one of them.`)),
        h('div', { class: 'row' }, h('button', { class: 'quiet', onclick: () => edit(p), 'aria-label': `Record more: ${p.text}` }, 'Record more')));
    })),
  ];
}

// ---------- Settings ----------
function settingsView() {
  const out = h('output', {}, `${settings.pause} seconds`);
  const pause = h('input', { type: 'range', id: 'pause', min: 0.8, max: 4, step: 0.1, value: settings.pause, oninput: e => { settings.pause = +e.target.value; out.textContent = `${settings.pause} seconds`; save('pause', settings.pause); } });
  const voice = h('select', { id: 'voice', onchange: e => { settings.voice = e.target.value; save('voice', settings.voice); speak('This is my voice.', settings.voice); } }, h('option', { value: '' }, 'Device default'), voices().map(v => h('option', { value: v.name, selected: v.name === settings.voice }, `${v.name} (${v.lang})`)));
  const file = h('input', { type: 'file', id: 'restore', accept: '.json,application/json', style: 'position:absolute;opacity:0;width:1px;min-height:1px;padding:0', onchange: async e => {
    try { const list = store.importJson(await e.target.files[0].text()); for (const p of list) { const i = mine.findIndex(x => x.id === p.id); i < 0 ? mine.push(p) : mine[i] = p; await store.put(p); } sample = null; matcher = null; toast(`Restored ${list.length} phrases.`); render(); }
    catch (err) { toast(err.message?.includes('Heard') ? err.message : 'That file could not be read.'); } e.target.value = '';
  } });
  let sure = false;
  const wipe = h('button', { class: 'bad', onclick: async () => { if (!sure) { sure = true; wipe.textContent = `Delete all ${mine.length} phrases for good?`; return; } await store.clear().catch(() => {}); mine = []; matcher = null; turn = { kind: 'idle' }; toast('Everything was deleted from this device.'); render(); } }, 'Delete everything');
  return [h('h1', {}, 'Settings'),
    h('section', { class: 'panel' }, h('label', { for: 'pause' }, 'How long a pause means you’ve finished?', pause), out, h('p', { class: 'note' }, 'Choose longer if you pause in the middle of a phrase.'), h('label', { for: 'voice' }, 'Speaking voice', voice)),
    h('section', { class: 'panel' }, h('h2', {}, 'Your recordings'), h('p', { class: 'note' }, 'They are stored only in this browser. Clearing browser data removes them, so keep a backup. The backup contains recordings of your voice.'),
      h('div', { class: 'row' }, h('button', { disabled: !mine.length, onclick: () => { const u = URL.createObjectURL(new Blob([store.exportJson(mine)], { type: 'application/json' })); h('a', { href: u, download: 'heard-backup.json' }).click(); setTimeout(() => URL.revokeObjectURL(u), 5000); } }, 'Save a backup'),
        h('label', { class: 'file', for: 'restore' }, 'Restore a backup', file), mine.length > 0 && wipe)),
    h('section', { class: 'panel' }, h('h2', {}, 'What Heard is not'), h('p', { class: 'note' }, 'Heard is not a medical device, and it makes mistakes. Do not rely on it to call for help in an emergency. It only knows the phrases you save, and your voice may need new recordings if it changes.'),
      h('div', {}, sample ? h('button', { class: 'quiet', onclick: stopSample }, 'Stop the sample voice') : h('button', { class: 'quiet', onclick: startSample }, 'Try a sample voice')))];
}

// ---------- routing ----------
const VIEWS = { talk: talkView, phrases: phrasesView, check: checkView, settings: settingsView };
let shown = '';
function render() {
  const v = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'talk';
  if (v !== shown) { free = false; live?.cancel(); window.scrollTo(0, 0); }
  document.querySelectorAll('nav a').forEach(a => (a.getAttribute('href') === '#' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  main.replaceChildren(...VIEWS[v]().filter(Boolean));
  if (shown && v !== shown) main.focus({ preventScroll: true });
  shown = v;
}
addEventListener('hashchange', render);
// One switch or one key is enough to use the Talk page.
addEventListener('keydown', e => {
  if (e.key !== ' ' || e.repeat || shown !== 'talk' || dialog.open || e.target.closest?.('button,a,input,select')) return;
  const mic = main.querySelector('button.mic'); if (mic && !mic.disabled) { e.preventDefault(); mic.click(); }
});
window.speechSynthesis?.addEventListener?.('voiceschanged', () => { if (shown === 'settings') render(); });
try { mine = (await store.all()).sort((a, b) => a.order - b.order); } catch { canSave = false; }
render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
