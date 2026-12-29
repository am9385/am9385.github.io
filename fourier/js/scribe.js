/* scribe.js: turns a recording into text, piece by piece (js/scribe-worker.js), and puts English terms back (js/terms.js) */
const Scribe = (() => {
  const RATE = 16000, PIECE = 30, possible = !!navigator.gpu && !window.OFFLINE && self === top && location.protocol !== 'file:' && !matchMedia('(pointer: coarse)').matches;
  let worker = null, open = new Map(), n = 0, onLoad = null, onBit = null, ready = null;
  const ask = (type, data, give = []) => new Promise((ok, no) => { open.set(++n, { ok, no }); worker.postMessage({ n, type, data }, give); });
  let kind = '';
  /* model: 'fast' or 'exact' */
  function load(model, progress) {
    if (ready && model !== kind) stop(); kind = model; onLoad = progress;
    return ready ??= (async () => {
      const terms = await (await fetch('models/terms.txt')).text(); Terms.load(terms);
      await new Promise((ok, no) => {
        worker = new Worker('js/scribe-worker.js', { type: 'module' }); worker.onerror = e => { const x = Error(e.message || 'The text helper did not start'); no(x); for (const q of open.values()) q.no(x); };
        worker.onmessage = ({ data }) => { if (data.ready) return ok(); if (data.bit !== undefined) return onBit?.(data.bit); if (data.total) return onLoad?.(data.loaded / data.total); const q = open.get(data.n); open.delete(data.n); data.error ? q.no(Error(data.error)) : q.ok(data.r); };
      });
      await ask('load', model);
      /* Some graphics cards give wrong numbers without an error (a GTX 1650 Ti with an old driver did). One known sentence shows it */
      const known = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await (await fetch('assets/sample-voice.mp3')).arrayBuffer()), r = await ask('write', { sound: known.getChannelData(0).slice() });
      if (!['everyone', 'short', 'voice', 'message', 'every', 'word'].every(w => r.text.toLowerCase().includes(w))) throw Object.assign(Error('This graphics card gives wrong words: ' + r.text.slice(0, 80)), { card: true });
    })().catch(e => { stop(); throw e; });
  }
  function stop() { worker?.terminate(); worker = null; ready = null; for (const q of open.values()) q.no(Error('stopped')); open.clear(); }

  /* cut at the quietest moment of the last 10 seconds, not in the middle of a word */
  function cut(s) {
    if (s.length < PIECE * RATE) return s.length; const w = .3 * RATE | 0; let best = s.length, low = Infinity;
    for (let a = (PIECE - 10) * RATE; a + w <= s.length; a += w >> 2) { let p = 0; for (let i = a; i < a + w; i++) p += s[i] * s[i]; if (p < low) { low = p; best = a + (w >> 1); } } return best;
  }
  const arabic = t => (t.match(/[\u0621-\u064a]/g) || []).length, latin = t => (t.match(/[a-z]/gi) || []).length;
  /* sound(from, to) gives 16,000 samples a second. onPiece(i, { at, text, lines }) comes after every piece, and again when a piece was corrected */
  async function write(sound, seconds, { alive = () => true, onPiece, onProgress, onLive } = {}) {
    const all = []; let at = 0; Terms.learn([]); const say = (i, r) => { const p = { ...all[i], ...r }; all[i] = { ...p, text: Terms.fix(p.raw) }; onPiece?.(i, all[i]); };
    /* a new term was learned from this recording: look at the older pieces again */
    const again = () => { if (Terms.learn(all.map(p => p.text))) all.forEach((p, i) => { const t = Terms.fix(p.raw); if (t !== p.text) say(i, {}); }); };
    const hear = async (s, language) => { const r = await ask('write', { sound: s, language }); return { raw: r.text.trim(), words: r.words }; };
    /* The model guesses the language of every piece. In an Arabic lecture, a piece in English only is nearly always a wrong guess */
    const mostly = () => { let a = 0, l = 0; for (const p of all) { a += arabic(p.raw); l += latin(p.raw); } return a > l ? 'ar' : ''; };
    const wrong = p => p.raw && !arabic(p.raw) && p.raw.split(' ').length > 3 && !p.again;
    while (at < seconds - .3 && alive()) {
      const s = await sound(at, Math.min(seconds, at + PIECE)); if (!alive()) return null; const end = at + PIECE >= seconds ? s.length : cut(s), piece = s.slice(0, end); let live = ''; const here = at; onBit = bit => { live += bit; if (alive()) onLive?.(all.length, { at: here, text: Terms.fix(live.trim()) }); }; let r = await hear(piece); onBit = null; if (!alive()) return null;
      const i = all.length; all.push({ at, end: at + end / RATE }); say(i, r);
      for (let k = Math.max(0, i - 3); k <= i; k++) if (mostly() && wrong(all[k])) { const p = all[k], t = await sound(p.at, p.end); if (!alive()) return null; say(k, { ...await hear(t, 'ar'), again: true }); }
      again();
      at += end / RATE; onProgress?.(Math.min(1, at / seconds));
    }
    return alive() ? all : null;
  }

  /* subtitles: lines of up to 7 words, with their times */
  const two = v => String(Math.floor(v)).padStart(2, '0'), stamp = t => `${two(t / 3600)}:${two(t / 60 % 60)}:${two(t % 60)},${String(Math.floor(t % 1 * 1000)).padStart(3, '0')}`;
  function subtitles(all) {
    const out = []; for (const p of all) { let line = []; const end = () => { if (line.length) out.push([p.at + line[0][1], p.at + line[line.length - 1][2], Terms.fix(line.map(w => w[0].trim()).join(' '))]); line = []; };
      const typed = p.edited && p.text.split(/\s+/).filter(Boolean), step = typed && (p.end - p.at) / typed.length;
      for (const w of typed ? typed.map((t, i) => [t, i * step, (i + 1) * step]) : p.words || []) { if (line.length && (line.length >= 7 || w[1] - line[line.length - 1][2] > .8)) end(); line.push(w); if (/[.؟?!]$/.test(w[0])) end(); } end(); }
    return out.map(([a, b, t], i) => { const next = out[i + 1]?.[0] ?? Infinity; return `${i + 1}\n${stamp(a)} --> ${stamp(Math.max(a + .1, Math.min(next, Math.max(b, a + .4))))}\n${t}\n`; }).join('\n');
  }
  return { possible, load, write, stop, subtitles, get ready() { return !!ready; } };
})();
