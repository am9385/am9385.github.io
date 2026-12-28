/* loudness.js: measures how loud a sound is, in dB.
   The page also makes every sound loud and clear before you hear it: tone, balance, loudness and a limiter. That part is
   "strong" in engine/engine.c. It is not one of the Fourier steps. Before and After get the same loudness. */
const Loudness = (() => {
  const db = x => 20 * Math.log10(x + 1e-9);

  /* average level of the parts where somebody speaks: windows of 50 ms, without the pauses */
  function level(a, rate) {
    const n = Math.round(.05 * rate), power = [];
    for (let i = 0; i + n <= a.length; i += n) { let p = 0; for (let j = i; j < i + n; j++) p += a[j] * a[j]; power.push(p / n); }
    const mean = l => l.reduce((s, p) => s + p, 0) / (l.length || 1), gate = mean(power) / 10;
    return db(Math.sqrt(mean(power.filter(p => p >= gate))));
  }

  /* level of the quietest moments, the pauses between the words: only noise is left there */
  function quiet(a, rate) {
    const n = Math.round(.05 * rate), power = [];
    for (let i = 2 * n; i + 3 * n <= a.length; i += n) { let p = 0; for (let j = i; j < i + n; j++) p += a[j] * a[j]; power.push(p / n); }
    power.sort((x, y) => x - y); return db(Math.sqrt(power[Math.floor(power.length * .1)]));
  }
  return { level, quiet };
})();
