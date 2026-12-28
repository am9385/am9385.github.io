/* voice-model.js: gives the work to the helpers and puts the parts together again.
   The voice model is DPDFNet by Ceva (Apache 2.0). It looks at windows of 20 ms and decides how much of each frequency
   is voice, so it can remove sounds that share the same bars with the voice. The steps are still the same: transform,
   remove, go back. The same numbers run in our own small C program (engine/engine.c), one copy on each processor core. */
const VoiceModel = (() => {
  const RATE = 48000, SIZE = 5164256, WARM = 2 * RATE, SEAM = 480;    // bytes; samples; samples
  const phone = matchMedia('(pointer: coarse)').matches, cores = Math.max(2, Math.min(phone ? 4 : 10, navigator.hardwareConcurrency || 4));
  const LOUD = -12;                                     // dB, how loud Before and After are played. -15 is softer
  let team = null, loading = null, ready = false, progress = 0;

  async function file(name, onPart) {
    const packed = window.OFFLINE?.[name]; if (packed) return Uint8Array.from(atob(packed), c => c.charCodeAt(0)).buffer;
    const answer = await fetch(name); if (!answer.ok) throw Error(name + ' was not found');
    if (!onPart) return answer.arrayBuffer();
    const reader = answer.body.getReader(), parts = []; let got = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; onPart(got); }
    return new Blob(parts).arrayBuffer();
  }

  /* ---------- the team ---------- */
  function start() {
    return team ??= (async () => {
      const wasm = await WebAssembly.compile(await file('engine/voice.wasm'));
      const code = window.OFFLINE?.code || (await Promise.all(['js/fourier.js', 'js/worker.js'].map(async n => new TextDecoder().decode(await file(n))))).join('\n');
      const one = () => new Promise((ok, no) => {      // a helper: ask(type, data, buffers to hand over) -> answer
        const w = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))), open = new Map(); let id = 0;
        w.onmessage = ({ data }) => { const q = open.get(data.id); open.delete(data.id); data.error ? q.no(Error(data.error)) : q.ok(data.r); };
        w.onerror = e => { no(Error(e.message)); for (const q of open.values()) q.no(Error(e.message || 'A helper stopped')); };
        const ask = (type, data, give = []) => new Promise((ok, no) => { open.set(++id, { ok, no }); w.postMessage({ id, type, data }, give); });
        ask('start', { wasm }).then(() => ok({ ask }), no);
      });
      let helpers;
      try { helpers = await Promise.all(Array.from({ length: cores }, one)); }
      catch (e) { console.warn('No helpers, the page works alone:', e.message); const s = document.createElement('script'); s.textContent = code.slice(code.indexOf('/* worker.js')); document.head.append(s); await Helper.run('start', { wasm }); helpers = [{ ask: async (type, data) => { await new Promise(r => setTimeout(r)); return Helper.run(type, data); } }]; }
      return { helpers, free: [...helpers], line: [] };
    })().catch(e => { team = null; throw e; });
  }
  /* the next free helper takes the job */
  async function give(type, data, buffers) {
    const t = await start(), h = t.free.pop() || await new Promise(r => t.line.push(r));
    try { return await h.ask(type, data, buffers); } finally { const next = t.line.shift(); next ? next(h) : t.free.push(h); }
  }
  function load() {
    return loading ??= (async () => {
      const [t, weights, bands] = await Promise.all([start(), file('models/voice.bin', got => progress = Math.min(.98, got / SIZE)), file('models/bands.bin').catch(() => null)]);
      await Promise.all(t.helpers.map(h => h.ask('voice', { weights, bands }))); progress = 1; ready = true;
    })().catch(e => { loading = null; progress = 0; throw e; });
  }

  /* ---------- a sound of any length ---------- */
  const BLOCK = 2 ** 18;                               // 5.5 seconds
  /* the average spectrum, and the whistles that are in the sound (hints = null: do not search) */
  async function look(sound, hints, alive = () => true) {
    const n = sound.length <= 2 * BLOCK ? 1 : Math.floor(sound.length / BLOCK), all = []; let sum = null, hz = 0;
    await Promise.all(Array.from({ length: n }, async (_, b) => {
      const part = n === 1 ? sound.slice() : sound.slice(b * BLOCK, (b + 1) * BLOCK), r = await give('look', { sound: part, rate: RATE, hints: hints || [], tones: !!hints }, [part.buffer]); if (!alive()) return;
      hz = r.hz; if (sum) for (let k = 0; k < sum.length; k++) sum[k] += r.power[k]; else sum = r.power;
      for (const t of r.tones) { const old = all.find(o => Math.abs(o.f - t.f) < 8); if (old) { old.times++; old.width = Math.max(old.width, t.width); } else all.push({ ...t, times: 1 }); }
    }));
    if (!alive()) return null; if (n > 1) for (let k = 0; k < sum.length; k++) sum[k] /= n;
    const least = Math.max(1, Math.round(n * .06));    // in a long sound, once is not enough
    return { X: { power: sum, hz, blocks: n > 1 ? n : 0 }, tones: all.filter(t => t.times >= least).sort((a, b) => b.times - a.times).slice(0, 8).sort((a, b) => a.f - b.f) };
  }

  /* Every part starts 2 seconds early, so that the network knows the noise already. Neighbours fade into each other. */
  async function clean(sound, bands, { voice = true, cut = 0 } = {}, alive = () => true, onProgress) {
    if (voice) await load(); const { helpers } = await start(), n = sound.length, out = new Float32Array(n); let removed = 0, done = 0, max = 1e-6;
    for (let i = 0; i < n; i++) { const v = Math.abs(sound[i]); if (v > max) max = v; } const gain = .8 / max;
    const count = Math.max(1, Math.min(Math.ceil(n / (6 * RATE)), helpers.length * (n > 90 * RATE ? 2 : 1))), size = Math.ceil(n / count);
    await Promise.all(Array.from({ length: count }, async (_, i) => {
      const a = i * size, b = Math.min(n, a + size), s = Math.max(0, a - WARM), e = Math.min(n, b + RATE / 2), from = i ? a - SEAM : 0, to = Math.min(n, b + (b < n ? SEAM : 0)); if (b <= a) return;
      const part = sound.slice(s, e); for (let j = 0; j < part.length; j++) part[j] *= gain;
      if (!alive()) return; const r = await give('clean', { sound: part, rate: RATE, bands, voice, cut, from: from - s, to: to - s }, [part.buffer]); if (!alive()) return;
      const y = r.sound, L = 2 * SEAM; removed = Math.max(removed, r.removed);
      for (let j = 0; j < y.length; j++) { let g = 1; if (i && j < L) g = (j + .5) / L; if (b < n && j >= y.length - L) g = (y.length - j - .5) / L; out[from + j] += y[j] * g / gain; }
      onProgress?.(++done / count);
    }));
    return alive() ? { sound: out, removed } : null;
  }
  /* only the whistles, for the live mode */
  const tones = async (sound, rate) => (await give('look', { sound, rate, hints: [], tones: true }, [sound.buffer])).tones;
  const loud = async (sound, tone = [-2, 3, 0]) => { const s = sound.slice(); return (await give('loud', { sound: s, tone: [...tone, LOUD] }, [s.buffer])).sound; };

  /* ---------- how good is the recording? ---------- */
  const inBands = X => Array.from({ length: 46 }, (_, b) => { let p = 0, c = 0; for (let k = Math.ceil((b * 500 + 30) / X.hz); k < Math.min(X.power.length, (b * 500 + 470) / X.hz); k++) { p += X.power[k]; c++; } return 10 * Math.log10(p / (c || 1) + 1e-20); });
  /* first band of 500 Hz that is empty, from phone calls and voice messages. 0 = nothing is missing */
  function missing(X) {
    const p = inBands(X), top = Math.max(...p.slice(0, 6)); let b = 23; while (b > 5 && p[b] < top - 62) b--;
    for (let c = 6; c < 22; c++) if (Math.max(...p.slice(c + 1, 24)) < Math.max(p[c - 2], p[c - 1]) - 24) return c;   // a cliff
    return b < 21 ? Math.max(6, b + 1) : 0;
  }
  /* how to turn a dull or thin voice into a balanced one: dB for low, middle and high tones */
  function tone(X) {
    const p = inBands(X), mean = (a, b) => p.slice(a, b).reduce((s, v) => s + v, 0) / (b - a), body = 10 * Math.log10(10 ** (p[1] / 10) / 2 + 10 ** (p[2] / 10) / 2), want = (level, target, lo, hi) => Math.max(lo, Math.min(hi, (target - (level - body)) * .6));
    return [want(p[0], 5, -6, 1), want(mean(4, 9), -13, 1, 7), want(mean(12, 18), -18, -3, 6)];
  }
  return { start, load, look, tones, clean, loud, missing, tone, cores, RATE, get ready() { return ready; }, get progress() { return progress; } };
})();
