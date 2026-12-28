/* worker.js: one helper. The page starts one helper for each processor core and gives each of them a part of the sound.
   Fourier (fourier.js) is already here; the voice model is the small C program in engine/engine.c. */
const Helper = (() => {
  let C = null, hasVoice = false;
  const mem = () => new Float32Array(C.memory.buffer);
  const half = bytes => {                              // the weights are stored as 16-bit numbers
    const h = new Uint16Array(bytes), out = new Float32Array(h.length), table = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) { const s = i & 0x8000 ? -1 : 1, e = i >> 10 & 31, m = i & 1023; table[i] = e ? s * 2 ** (e - 15) * (1 + m / 1024) : s * 2 ** -14 * m / 1024; }
    for (let i = 0; i < h.length; i++) out[i] = table[h[i]]; return out;
  };
  const put = a => { const p = C.alloc(a.length * 4); mem().set(a, p / 4); return p; };

  const jobs = {
    async start({ wasm }) { C = (await WebAssembly.instantiate(wasm, {})).exports; },
    voice({ weights, bands }) { const w = half(weights), far = 9e6; if (C.memory.buffer.byteLength < 4 * (far + w.length)) C.memory.grow(Math.ceil((4 * (far + w.length) - C.memory.buffer.byteLength) / 65536)); mem().set(w, far); C.init(4 * far); if (bands) C.init_bands(put(half(bands))); hasVoice = true; },
    /* the spectrum of one block, and the whistles in it */
    look({ sound, rate, hints, tones }) { const X = Fourier.transform(Fourier.pad(sound), rate); return { power: Fourier.power(X), hz: X.hz, tones: tones ? Fourier.findTones(X, sound, rate, hints) : [] }; },
    /* delete the red bars, keep only the voice; send back the samples from..to */
    async clean({ sound, rate, bands, voice, cut, from, to }) {
      const Y = await Fourier.Long.clean(sound, rate, bands); let out = Y.sound;
      if (voice) { const m = C.mark(), n = out.length, a = put(out), b = C.alloc(n * 4); C.clean(a, n, b, cut || 0); out = mem().slice(b / 4, b / 4 + n); C.release(m); }
      return { sound: out.slice(from, to), removed: Y.removed };
    },
    loud({ sound, tone }) { const m = C.mark(), n = sound.length, a = put(sound), b = C.alloc(n * 4); C.strong(a, n, b, ...tone); const out = mem().slice(b / 4, b / 4 + n); C.release(m); return { sound: out }; },
  };
  return { run: async (type, data) => jobs[type](data) };
})();
if (typeof WorkerGlobalScope !== 'undefined') self.onmessage = async ({ data: { id, type, data } }) => {
  try { const r = await Helper.run(type, data) || {}; postMessage({ id, r }, [r.sound?.buffer, r.power?.buffer].filter(Boolean)); } catch (e) { postMessage({ id, error: String(e?.message || e) }); }
};
