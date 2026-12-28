/* fourier.js: the mathematics.
   fft()        Fast Fourier Transform, x(t) -> X(f), or back with inverse = true
   transform()  one recording -> its spectrum
   findTones()  finds whistles and beeps at any frequency
   removeBands()  X(f) = 0 inside chosen bands of frequencies
   goBack()     spectrum -> sound
   Long        the same steps for a sound of any length, in blocks of about 5 seconds
   bars()       spectrum -> 97 bars for the picture, 25 Hz each (wider when a tone is very high) */
const Fourier = (() => {
  const LOW = 100, COUNT = 97;
  let step = 25;                                       // Hz in one bar

  /* Radix 2 FFT, in place. re and im are the real and imaginary parts; the length is a power of 2. */
  function fft(re, im, inverse = false) {
    const n = re.length;
    // put the samples in bit-reversed order: this is the "split into even and odd" step, done at once
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    // join the halves: 2, 4, 8, ... samples
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, angle = (inverse ? 2 : -2) * Math.PI / size;
      const cos = new Float64Array(half), sin = new Float64Array(half);
      for (let k = 0; k < half; k++) { cos[k] = Math.cos(angle * k); sin[k] = Math.sin(angle * k); }
      for (let i = 0; i < n; i += size) for (let k = 0; k < half; k++) {
        const p = i + k, q = p + half;
        const r = re[q] * cos[k] - im[q] * sin[k], m = re[q] * sin[k] + im[q] * cos[k];
        re[q] = re[p] - r; im[q] = im[p] - m; re[p] += r; im[p] += m;
      }
    }
    if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }

  function transform(sound, rate) {
    const re = Float64Array.from(sound), im = new Float64Array(sound.length);
    fft(re, im);
    return { re, im, hz: rate / sound.length };        // hz = distance between two neighbouring frequencies
  }

  /* energy of every frequency, |X(f)|² */
  const power = X => X.power ??= Float64Array.from({ length: X.re.length / 2 }, (_, k) => X.re[k] ** 2 + X.im[k] ** 2);
  const inside = (f, bands) => bands.some(b => f >= b[0] && f <= b[1]);

  function removeBands(X, bands) {
    const n = X.re.length, re = Float64Array.from(X.re), im = Float64Array.from(X.im);
    let removed = 0;
    for (const [lo, hi] of bands) for (let k = Math.max(1, Math.ceil(lo / X.hz)); k <= hi / X.hz && k < n / 2; k++) {
      if (re[k] || im[k]) removed++;
      re[k] = im[k] = 0; re[n - k] = im[n - k] = 0;    // a real sound has mirrored frequencies: clear both
    }
    return { re, im, hz: X.hz, removed };
  }
  const removeTones = (X, tones, width) => removeBands(X, tones.map(f => [f - width, f + width]));

  /* Which frequencies are a whistle or a beep, and not a voice? A voice always moves a little, so its energy
     spreads around each frequency. A machine tone stays on one frequency, so it is a very sharp peak.
     sharp  = energy within 3 Hz compared with the energy around it, in dB. Voices reach about 15.
     steady = the wave keeps the same rhythm (phase) from the start to the end, also between the words.
     hints  = frequencies where a weaker peak is enough (the notes that this page plays itself). */
  function findTones(X, sound, rate, hints = []) {
    const P = power(X), top = Math.min(P.length - 1, Math.floor(8200 / X.hz)), sum = new Float64Array(top + 1);
    for (let k = 1; k <= top; k++) sum[k] = sum[k - 1] + P[k];
    const energy = (lo, hi) => sum[Math.min(top, Math.round(hi / X.hz))] - sum[Math.max(0, Math.round(lo / X.hz))], all = energy(80, 8200) || 1;
    const sharp = f => 10 * Math.log10(energy(f - 3, f + 3) / ((energy(f - 60, f - 14) + energy(f + 14, f + 60)) * 6 / 92 + 1e-12) + 1e-12);
    const steady = f => {
      const n = Math.round(.12 * rate), w = 2 * Math.PI * f / rate; let re = 0, im = 0, length = 0;
      for (let i = n; i + 2 * n <= sound.length; i += n) {
        let c = 0, s = 0; for (let j = i; j < i + n; j++) { c += sound[j] * Math.cos(w * j); s += sound[j] * Math.sin(w * j); }
        const l = Math.hypot(c, s) || 1e-12; re += c / l; im += s / l; length++;
      }
      return Math.hypot(re, im) / length > (length < 13 ? .93 : .6);   // a very short sound needs more proof
    };
    const peak = f => { let best = 0, at = f; for (let k = Math.round((f - 4) / X.hz); k <= (f + 4) / X.hz; k++) if (sum[k] - sum[k - 1] > best) { best = sum[k] - sum[k - 1]; at = k * X.hz; } return at; };
    const list = [];
    for (let f = 160; f < 8100; f += 1.5) { const q = sharp(f); if (q > 8 && energy(f - 3, f + 3) > all * 2e-4) list.push([f, q]); }
    list.sort((a, b) => energy(b[0] - 3, b[0] + 3) - energy(a[0] - 3, a[0] + 3));
    const found = [], free = f => found.every(t => Math.abs(t.f - f) > 45);
    for (const [f0, q] of list) {
      if (found.length === 8) break; if (!free(f0)) continue;
      const f = peak(f0), still = steady(f), note = hints.some(h => Math.abs(h - f) < 6), copy = found.some(t => [2, 3].some(h => Math.abs(h * t.f - f) < 6));
      if (still ? q > 9 : q > 17.5 || note || copy) found.push({ f, width: still ? 10 : 26, copy });
    }
    return found.sort((a, b) => a.f - b.f);
  }

  function goBack(X) {
    const re = Float64Array.from(X.re), im = Float64Array.from(X.im);
    fft(re, im, true);
    return Float32Array.from(re);
  }

  /* Energy in each bar, split into the part that will be deleted and the rest. */
  function bars(X, bands, scale) {
    const rest = new Float64Array(COUNT), cut = new Float64Array(COUNT), P = power(X);
    for (let k = Math.floor((LOW - step) / X.hz); k < (LOW + step * COUNT) / X.hz; k++) {
      const b = Math.round((k * X.hz - LOW) / step);
      if (b >= 0 && b < COUNT) (inside(k * X.hz, bands) ? cut : rest)[b] += P[k];
    }
    const all = rest.map((e, i) => e + cut[i]), max = scale || Math.sqrt(Math.max(...all)) || 1;
    const height = e => (Math.sqrt(e) / max) ** .6;    // the power .6 keeps small bars visible beside a tall one
    return { rest: Array.from(rest, height), all: Array.from(all, height), scale: max };
  }
  /* make the bars wide enough to show this frequency */
  function fit(highest) { step = [25, 50, 85].find(s => LOW + s * (COUNT - 2) >= highest) || 85; }

  /* ---------- a sound of any length ----------
     An FFT needs 2^n samples. A short sound gets zeros at the end. A long sound is cut into blocks that
     overlap by half; every block fades in and out, and two neighbours always add up to 1. */
  const Long = (() => {
    const rest = () => new Promise(r => setTimeout(r));                                    // let the page breathe
    const size = rate => rate > 50000 ? 2 ** 19 : 2 ** 18, single = (n, rate) => n <= 2 * size(rate);
    const pad = sound => { let n = 2 ** 16; while (n < sound.length) n *= 2; const a = new Float64Array(n); a.set(sound); return a; };

    async function spectrum(sound, rate, alive = () => true, each) {
      const B = size(rate);
      if (single(sound.length, rate)) { const X = transform(pad(sound), rate); each?.(X, sound); return X; }
      const blocks = Math.floor(sound.length / B), every = Math.max(1, Math.ceil(blocks / 32)), sum = new Float64Array(B / 2); let n = 0;
      for (let b = 0; b < blocks; b += every) {
        const part = sound.subarray(b * B, (b + 1) * B), X = transform(part, rate), P = power(X);
        for (let k = 0; k < sum.length; k++) sum[k] += P[k];
        each?.(X, part); n++; await rest(); if (!alive()) return null;
      }
      return { power: sum.map(v => v / n), hz: rate / B, blocks: n };
    }

    /* the spectrum of the whole sound, and the whistles that are in it */
    async function look(sound, rate, hints, alive) {
      const all = [];
      const X = await spectrum(sound, rate, alive, (Y, part) => { for (const t of findTones(Y, part, rate, hints)) { const old = all.find(o => Math.abs(o.f - t.f) < 8); if (old) { old.times++; old.width = Math.max(old.width, t.width); } else all.push({ ...t, times: 1 }); } });
      if (!X) return null;
      const least = Math.max(1, Math.round((X.blocks || 1) * .06));                         // in a long sound, once is not enough
      return { X, tones: all.filter(t => t.times >= least).sort((a, b) => b.times - a.times).slice(0, 8).sort((a, b) => a.f - b.f) };
    }

    /* X(f) = 0 inside the bands, and back to sound */
    async function clean(sound, rate, bands, alive = () => true) {
      if (!bands.length) return { sound: Float32Array.from(sound), removed: 0 };
      if (single(sound.length, rate)) { const Y = removeBands(transform(pad(sound), rate), bands); return { sound: goBack(Y).slice(0, sound.length), removed: Y.removed }; }
      const B = size(rate), H = B / 2, out = new Float32Array(sound.length), fade = Float64Array.from({ length: B }, (_, i) => Math.sin(Math.PI * (i + .5) / B) ** 2); let removed = 0;
      // two blocks at once: one in the real part and one in the imaginary part
      for (let s = -H; s < sound.length; s += B) {
        const re = new Float64Array(B), im = new Float64Array(B);
        for (let i = 0; i < B; i++) { re[i] = (sound[s + i] || 0) * fade[i]; im[i] = (sound[s + H + i] || 0) * fade[i]; }
        fft(re, im); const Y = removeBands({ re, im, hz: rate / B }, bands); removed += 2 * Y.removed; fft(Y.re, Y.im, true);
        for (let i = 0; i < B; i++) { if (s + i >= 0 && s + i < out.length) out[s + i] += Y.re[i]; if (s + H + i < out.length) out[s + H + i] += Y.im[i]; }
        await rest(); if (!alive()) return null;
      }
      return { sound: out, removed };
    }
    return { spectrum, look, clean };
  })();

  return { Long, fft, transform, findTones, removeBands, removeTones, goBack, bars, fit, LOW, COUNT, get STEP() { return step; } };
})();
