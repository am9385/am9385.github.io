/* fourier.js: the mathematics.
   fft()        Fast Fourier Transform, x(t) -> X(f), or back with inverse = true
   transform()  one recording -> its spectrum
   removeTones()  X(f) = 0 around chosen frequencies
   goBack()     spectrum -> sound
   bars()       spectrum -> 97 bars of 25 Hz for the picture */
const Fourier = (() => {
  const LOW = 100, HIGH = 2500, STEP = 25, COUNT = (HIGH - LOW) / STEP + 1;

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

  /* Every tone also has weak copies at 2 and 3 times its frequency, made by the loudspeaker. Remove those too. */
  const nearTone = (f, tones, width) => tones.some(t => [1, 2, 3].some(h => Math.abs(f - h * t) < width));

  function removeTones(X, tones, width) {
    const n = X.re.length, re = Float64Array.from(X.re), im = Float64Array.from(X.im);
    let removed = 0;
    for (let k = 1; k < n / 2; k++) if (nearTone(k * X.hz, tones, width)) {
      re[k] = im[k] = 0; re[n - k] = im[n - k] = 0;    // a real sound has mirrored frequencies: clear both
      removed++;
    }
    return { re, im, hz: X.hz, removed };
  }

  function goBack(X) {
    const re = Float64Array.from(X.re), im = Float64Array.from(X.im);
    fft(re, im, true);
    return Float32Array.from(re);
  }

  /* Energy in bands of 25 Hz, split into the part near the tones and the rest. */
  function energy(X, tones, width) {
    const rest = new Float64Array(COUNT), tone = new Float64Array(COUNT);
    for (let k = Math.floor((LOW - STEP) / X.hz); k < (HIGH + STEP) / X.hz; k++) {
      const b = Math.round((k * X.hz - LOW) / STEP);
      if (b >= 0 && b < COUNT) (nearTone(k * X.hz, tones, width) ? tone : rest)[b] += X.re[k] ** 2 + X.im[k] ** 2;
    }
    return { rest, tone };
  }

  function bars(X, tones, width, scale) {
    const { rest, tone } = energy(X, tones, width);
    const all = rest.map((e, i) => e + tone[i]), max = scale || Math.sqrt(Math.max(...all)) || 1;
    const height = e => (Math.sqrt(e) / max) ** .6;    // the power .6 keeps small bars visible beside a tall one
    return { rest: Array.from(rest, height), all: Array.from(all, height), scale: max };
  }

  /* Is there a sharp peak at each tone? Compares the tone with its neighbourhood. */
  function heard(X, tones) {
    const power = k => X.re[k] ** 2 + X.im[k] ** 2;
    return tones.filter(t => {
      let peak = 0, sum = 0, n = 0;
      for (let k = Math.round((t - 4) / X.hz); k <= (t + 4) / X.hz; k++) peak = Math.max(peak, power(k));
      for (const d of [-90, -70, -50, 50, 70, 90]) for (let k = Math.round((t + d - 5) / X.hz); k <= (t + d + 5) / X.hz; k++) { sum += power(k); n++; }
      return peak > 60 * sum / n;
    }).length;
  }

  return { fft, transform, removeTones, goBack, bars, heard, LOW, HIGH, STEP, COUNT };
})();
