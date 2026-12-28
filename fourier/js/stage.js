/* stage.js: the picture. The same 97 bars show the sound in two ways:
   in time (a wave around the middle line) and in frequency (bars standing on the floor).
   view 0 = time, view 1 = frequency; Stage.set({view: 1}, 1200) moves the bars from one to the other. */
const Stage = (() => {
  const N = Fourier.COUNT, canvas = document.getElementById('canvas'), g = canvas.getContext('2d');
  const NAVY = [15, 15, 109], RED = [203, 33, 39], PLUM = [122, 27, 74], LINE = [217, 220, 238], SOFT = '#5b5f86';
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lerp = (a, b, t) => a + (b - a) * t, mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t)), rgb = c => `rgb(${c.map(Math.round).join()})`;
  const clamp = t => Math.max(0, Math.min(1, t)), ease = t => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;

  /* animated values, all 0..1. view: time to frequency. split: plum to navy and red. fall: the noise disappears.
     swap: one wave to another. tint: plum wave to navy wave */
  const now = { view: 0, split: 0, fall: 0, swap: 0, tint: 0 };
  const data = { wave: null, waveTo: null, filled: 1, voice: null, voiceTo: null, noise: null, tones: [], label: '', cut: '', play: null, seconds: 5.5, idle: true };
  let W = 0, H = 0, move = null, hot = false, frame = 0;

  const peaks = a => { const s = a.length / N, out = new Array(N).fill(0); for (let i = 0; i < N; i++) for (let k = Math.floor(i * s); k < (i + 1) * s; k += 2) out[i] = Math.max(out[i], Math.abs(a[k] || 0)); return out; };
  const level = (p, max) => p.map(v => (v / (max || 1)) ** .8);

  function resize() {
    const r = canvas.getBoundingClientRect(), d = Math.min(3, window.devicePixelRatio || 1);
    W = r.width; H = r.height; canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); g.setTransform(d, 0, 0, d, 0, 0); draw();
  }
  function bar(x, top, bottom, w, color, alpha = 1) {
    const h = Math.max(w * .9, bottom - top), y = bottom - top < w * .9 ? (top + bottom - h) / 2 : top;
    g.globalAlpha = alpha; g.fillStyle = color; g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, Math.min(w / 2, 5)) : g.rect(x, y, w, h); g.fill(); g.globalAlpha = 1;
  }
  const X = f => { const p = pad(); return p + ((f - Fourier.LOW) / Fourier.STEP + .5) * (W - 2 * p) / N; };
  const pad = () => W < 600 ? 4 : 10;

  function draw() {
    if (!W) return;
    g.clearRect(0, 0, W, H);
    const small = W < 600, big = W > 1400, floor = H - 30, top = small ? 46 : 54, mid = (H - 26) / 2, p = pad(), slot = (W - 2 * p) / N, w = slot * .62, t = performance.now() / 1000;
    const fonts = 'Outfit, Segoe UI, Arial, sans-serif';
    // axis
    g.fillStyle = SOFT; g.font = `${small ? 13 : big ? 19 : 15}px ${fonts}`; g.textAlign = 'center';
    g.globalAlpha = clamp(now.view * 2 - 1); for (const f of [500, 1000, 1500, 2000]) g.fillText(f.toLocaleString('en-US') + (f === 2000 ? ' Hz' : ''), X(f), H - 8);
    if (!data.idle) { g.globalAlpha = clamp(1 - now.view * 2); const s = Math.floor(data.seconds); for (let i = 0; i <= s; i++) { g.textAlign = i ? 'center' : 'left'; g.fillText(i + (i === s ? ' s' : ''), p + i / data.seconds * (W - 2 * p), H - 8); } }
    g.globalAlpha = 1;
    for (let i = 0; i < N; i++) {
      const x = p + i * slot + (slot - w) / 2, v = ease(clamp(now.view * 1.7 - .7 * i / N));
      // time: a wave around the middle
      let a = data.wave ? data.waveTo ? lerp(data.wave[i], data.waveTo[i], ease(now.swap)) : data.wave[i] : 0, known = data.wave && i / N < data.filled;
      if (!known) a = data.idle && !calm ? .05 + .34 * Math.abs(Math.sin(i * .19 - t * .5) * Math.sin(i * .047 + t * .23)) * Math.sin(Math.PI * i / N) + .05 * Math.sin(i * 1.7 + t * 1.1) ** 2 : data.idle ? .1 : .012;
      const half = a * (mid - 8);
      const wave = mix(PLUM, NAVY, now.tint), dim = data.play !== null && i / N > data.play ? .28 : 1;
      if (!data.voice || now.view === 0) { bar(x, mid - half, mid + half, w, rgb(known ? wave : data.idle ? mix(RED, NAVY, i / N) : LINE), data.idle ? .2 : dim); continue; }
      // frequency: voice on the floor, noise on top of it
      const vb = data.voiceTo ? lerp(data.voice[i], data.voiceTo[i], clamp(now.fall * 3)) : data.voice[i];
      const vh = vb * (floor - top), nh = Math.max(0, data.voice[i] + data.noise[i] - vb) * (floor - top) * (1 - ease(clamp(now.fall * 1.4 - .4))), total = vh + nh;
      const y0 = mid - half + (floor - total - mid + half) * v, y1 = mid + half + (floor - mid - half) * v, cut = total ? y0 + (y1 - y0) * nh / total : y0;
      const part = v * now.split;
      if (nh > .5) bar(x, y0, cut + (vh > w ? w * .4 : 0), w, rgb(mix(wave, RED, part)));
      if (vh > .5 || nh <= .5) bar(x, cut, y1, w, rgb(mix(wave, NAVY, part)));
    }
    // names in the frequency view
    const show = clamp(now.view * 3 - 2);
    if (data.voice && show && data.tones.length) {
      g.globalAlpha = show; g.fillStyle = rgb(RED); g.font = `600 ${small ? 18 : big ? 32 : 24}px ${fonts}`;
      const x = X(data.tones[0]), one = data.tones.length === 1, text = now.fall > .5 ? data.cut : data.label;
      if (now.fall > 0) { g.strokeStyle = rgb(RED); g.lineWidth = 1.5; g.setLineDash([4, 5]); for (const f of data.tones) g.strokeRect(X(f) - slot * .95, top, slot * 1.9, floor - top); g.setLineDash([]); }
      g.textAlign = one ? 'left' : 'center'; g.fillText(text, one ? x + slot * 1.6 + 4 : (X(data.tones[0]) + X(data.tones[4])) / 2, one ? top + (small ? 16 : 20) : top - (small ? 14 : 16));
      if (hot && now.fall === 0) { g.globalAlpha = .1 * show; g.fillStyle = rgb(RED); for (const f of data.tones) g.fillRect(X(f) - slot * 2, top - 6, slot * 4, floor - top + 6); }
      g.globalAlpha = 1;
    }
    if (data.play !== null && now.view === 0) { const x = p + data.play * (W - 2 * p); g.fillStyle = rgb(RED); g.fillRect(x - 1, 4, 2, H - 34); }
  }

  /* move the animated values; returns a promise */
  function set(target, ms = 0) {
    move?.();
    return new Promise(done => {
      const from = { ...now }, start = performance.now();
      if (!ms || calm) { Object.assign(now, target); draw(); done(); return; }
      let live = true; move = () => { live = false; Object.assign(now, target); done(); };
      (function step(at) {
        if (!live) return; const q = clamp((at - start) / ms);
        for (const k in target) now[k] = from[k] + (target[k] - from[k]) * q;
        draw(); if (q < 1) requestAnimationFrame(step); else { live = false; move = null; done(); }
      })(start);
    });
  }
  /* idle ripple: runs only while nothing is recorded and the page is visible */
  function idle() { cancelAnimationFrame(frame); if (data.idle && !calm) { draw(); frame = requestAnimationFrame(idle); } else draw(); }

  /* is this point on a red bar? */
  const onNoise = e => { const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, d = Math.max(22, W / N * 2.5); return data.tones.some(f => Math.abs(X(f) - x) < d); };
  const at = e => { const r = canvas.getBoundingClientRect(), p = pad(); return clamp((e.clientX - r.left - p) / (W - 2 * p)); };
  new ResizeObserver(resize).observe(canvas);
  document.fonts?.ready.then(() => draw());
  return { data, now, set, draw, idle, peaks, level, onNoise, at, canvas, hover(v) { if (v !== hot) { hot = v; draw(); } } };
})();
