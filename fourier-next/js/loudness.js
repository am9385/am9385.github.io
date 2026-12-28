/* loudness.js: makes a recording loud and clear before it is played or saved.
   This is not part of the Fourier steps. Before and After pass through the same four stages and
   reach the same loudness, so the only difference that you hear is the noise.
   1. tone      cut the rumble under 90 Hz, lift the consonants around 3 kHz
   2. balance   bring quiet words closer to loud words, and keep the pauses quiet
   3. loudness  raise the average level of the speech to TARGET
   4. limiter   hold back short peaks, so that the speaker never distorts */
const Loudness = (() => {
  const TARGET = -12, CEILING = .94, MAX_GAIN = 50;    // dB, highest sample, dB
  const db = x => 20 * Math.log10(x + 1e-9), amp = d => 10 ** (d / 20);

  /* one second-order filter: "high" lets the high frequencies pass, "peak" lifts or cuts around f */
  function filter(a, rate, type, f, q, gain = 0) {
    const w = 2 * Math.PI * f / rate, c = Math.cos(w), s = Math.sin(w) / (2 * q), A = 10 ** (gain / 40);
    const [b0, b1, b2, a0, a2] = type === 'high' ? [(1 + c) / 2, -1 - c, (1 + c) / 2, 1 + s, 1 - s] : [1 + s * A, -2 * c, 1 - s * A, 1 + s / A, 1 - s / A];
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < a.length; i++) {
      const x = a[i], y = (b0 * x + b1 * x1 + b2 * x2 + 2 * c * y1 - a2 * y2) / a0;
      x2 = x1; x1 = x; y2 = y1; y1 = y; a[i] = y;
    }
  }

  /* average level of the parts where somebody speaks: windows of 50 ms, without the pauses */
  function level(a, rate) {
    const n = Math.round(.05 * rate), power = [];
    for (let i = 0; i + n <= a.length; i += n) { let p = 0; for (let j = i; j < i + n; j++) p += a[j] * a[j]; power.push(p / n); }
    const mean = l => l.reduce((s, p) => s + p, 0) / (l.length || 1), gate = mean(power) / 10;
    return db(Math.sqrt(mean(power.filter(p => p >= gate))));
  }

  function balance(a, rate) {
    const middle = level(a, rate), up = Math.exp(-1 / (.004 * rate)), down = Math.exp(-1 / (.12 * rate)), smooth = Math.exp(-1 / (.008 * rate));
    let e = 0, g = 0;
    for (let i = 0; i < a.length; i++) {
      const p = a[i] * a[i]; e = p + (e - p) * (p > e ? up : down);
      const d = 10 * Math.log10(e + 1e-12) - middle;   // how far this moment is from the middle level
      const want = d > -12 ? -(d + 12) * .4 : d < -30 ? Math.max(-14, (d + 30) * .8) : 0;
      g = want + (g - want) * smooth; a[i] *= amp(g);
    }
  }

  /* look 4 ms ahead, turn the sound down before a peak arrives, then let it come back slowly */
  function limit(a, rate, gain) {
    const n = Math.round(.004 * rate), out = new Float32Array(a.length), need = new Float32Array(a.length + n).fill(1), back = 1 - Math.exp(-1 / (.06 * rate));
    for (let i = 0; i < a.length; i++) need[i] = Math.min(1, CEILING / (Math.abs(a[i]) * gain + 1e-9));
    const queue = new Int32Array(a.length + n); let head = 0, tail = 0, hold = 1, sum = n; const last = new Float32Array(n).fill(1);
    for (let i = 0; i < a.length + n; i++) {
      while (tail > head && need[queue[tail - 1]] >= need[i]) tail--;
      queue[tail++] = i; if (queue[head] <= i - n) head++;
      const least = need[queue[head]]; hold = Math.min(least, hold + (1 - hold) * back);
      sum += hold - last[i % n]; last[i % n] = hold;   // average over 4 ms, so that the change makes no click
      if (i >= n - 1 && i - n + 1 < a.length) out[i - n + 1] = Math.max(-CEILING, Math.min(CEILING, a[i - n + 1] * gain * sum / n));
    }
    return out;
  }

  function strong(sound, rate) {
    const a = Float64Array.from(sound);
    filter(a, rate, 'high', 90, .71); filter(a, rate, 'peak', 280, .9, -2); filter(a, rate, 'peak', 3000, .8, 3);
    balance(a, rate);
    let gain = Math.min(MAX_GAIN, TARGET - level(a, rate)), out;
    for (let i = 0; i < 4; i++) {                      // the limiter takes some level away: measure, then correct
      out = limit(a, rate, amp(gain)); const miss = TARGET - level(out, rate);
      if (Math.abs(miss) < .3 || gain >= MAX_GAIN) break; gain = Math.min(MAX_GAIN, gain + miss);
    }
    return out;
  }
  /* level of the quietest moments, the pauses between the words: only noise is left there */
  function quiet(a, rate) {
    const n = Math.round(.05 * rate), power = [];
    for (let i = 2 * n; i + 3 * n <= a.length; i += n) { let p = 0; for (let j = i; j < i + n; j++) p += a[j] * a[j]; power.push(p / n); }
    power.sort((x, y) => x - y); return db(Math.sqrt(power[Math.floor(power.length * .1)]));
  }
  return { strong, level, quiet };
})();
