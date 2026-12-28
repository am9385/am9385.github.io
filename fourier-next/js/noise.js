/* noise.js: the sounds that the page itself plays.
   Whistle = one sine wave. Music = five sine waves (Ode to Joy, Beethoven), one at a time. */
const Noise = (() => {
  const NOTES = { C: 1046.5, D: 1174.66, E: 1318.51, F: 1396.91, G: 1567.98 };
  const TUNE = 'E1 E1 F1 G1 G1 F1 E1 D1 C1 C1 D1 E1 E1.5 D.5 D2 E1 E1 F1 G1 G1 F1 E1 D1 C1 C1 D1 E1 D1.5 C.5 C2'.split(' ');
  const BEAT = .42;                                    // seconds
  const KINDS = {
    whistle: { word: 'whistle', tones: [1000] },
    music: { word: 'music', tones: Object.values(NOTES) },
    none: { word: 'noise', tones: [] },
  };

  function samples(kind, seconds, rate) {
    const out = new Float32Array(Math.ceil(seconds * rate));
    if (kind === 'whistle') for (let i = 0; i < out.length; i++) out[i] = Math.sin(2 * Math.PI * 1000 * i / rate);
    if (kind === 'music') for (let t = 0, k = 0; t < seconds; k++) {
      const note = TUNE[k % TUNE.length], f = NOTES[note[0]], length = parseFloat(note.slice(1)) * BEAT;
      const start = Math.round(t * rate), n = Math.round((length + .05) * rate), fade = .09 * rate;
      for (let i = 0; i < n && start + i < out.length; i++) {
        const edge = Math.min(1, i / fade, (n - i) / fade);
        out[start + i] += Math.sin(2 * Math.PI * f * i / rate) * (.5 - .5 * Math.cos(Math.PI * edge));
      }
      t += length;
    }
    return out;
  }
  /* the same sound, made to repeat for ever without a click */
  function loop(kind, rate) {
    if (kind !== 'music') return samples(kind, 1, rate);
    const seconds = TUNE.reduce((s, n) => s + parseFloat(n.slice(1)) * BEAT, 0), n = Math.round(seconds * rate), long = samples(kind, seconds + .06, rate), out = long.slice(0, n);
    const first = samples(kind, .06, rate); for (let i = 0; i < long.length - n; i++) out[i] += long[n + i] - (first[i] || 0);   // the end of the last note goes under the first note
    return out;
  }
  return { KINDS, samples, loop };
})();
