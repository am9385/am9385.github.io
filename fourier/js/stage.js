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
  const data = { wave: null, waveTo: null, ghost: null, filled: 1, voice: null, voiceTo: null, noise: null, tones: [], label: '', cut: '', play: null, seconds: 5.5, from: 0, idle: true };
  let W = 0, H = 0, move = null, hot = -1, frame = 0;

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
    const fonts = 'Outfit, PlexArabic, Segoe UI, Arial, sans-serif';
    // axis
    g.fillStyle = SOFT; g.font = `${small ? 13 : big ? 19 : 15}px ${fonts}`; g.textAlign = 'center';
    g.globalAlpha = clamp(now.view * 2 - 1); for (const n of [1, 2, 3, 4]) { const f = n * Fourier.STEP * 20; g.fillText(f.toLocaleString('en-US') + (n === 4 ? ' Hz' : ''), X(f), H - 8); }
    if (!data.idle) { g.globalAlpha = clamp(1 - now.view * 2); const all = data.seconds, every = [.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800].find(s => all / s <= (small ? 6 : 10)) || 3600, from = Math.ceil(data.from / every) * every, name = t => data.from + all >= 60 ? `${all >= 3600 ? Math.floor(t / 3600) + ':' + String(Math.floor(t / 60) % 60).padStart(2, '0') : Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : t + ' s'; for (let t = from; t <= data.from + all; t += every) { const x = p + (t - data.from) / all * (W - 2 * p); g.textAlign = x < 20 ? 'left' : x > W - 24 ? 'right' : 'center'; g.fillText(name(t), x, H - 8); } }
    g.globalAlpha = 1;
    for (let i = 0; i < N; i++) {
      const x = p + i * slot + (slot - w) / 2, v = ease(clamp(now.view * 1.7 - .7 * i / N));
      // time: a wave around the middle
      let a = data.wave ? data.waveTo ? lerp(data.wave[i], data.waveTo[i], ease(now.swap)) : data.wave[i] : 0, known = data.wave && i / N < data.filled;
      if (!known) a = data.idle && !calm ? .05 + .34 * Math.abs(Math.sin(i * .19 - t * .5) * Math.sin(i * .047 + t * .23)) * Math.sin(Math.PI * i / N) + .05 * Math.sin(i * 1.7 + t * 1.1) ** 2 : data.idle ? .1 : .012;
      const half = a * (mid - 8);
      if (data.ghost && now.view === 0) { const h = data.ghost[i] * (mid - 8); bar(x, mid - h, mid + h, w, rgb(PLUM), .22); }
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
    if (data.voice && show && hot >= 0 && now.fall === 0) { g.globalAlpha = .09 * show; g.fillStyle = rgb(NAVY); g.beginPath(); g.rect(p + hot * slot - slot * .4, top - 4, slot * 1.8, floor - top + 4); g.fill(); g.globalAlpha = 1; }
    if (data.voice && show && data.tones.length) {
      g.globalAlpha = show; g.fillStyle = rgb(RED); g.font = `600 ${small ? 18 : big ? 32 : 24}px ${fonts}`;
      const text = now.fall > .5 ? data.cut : data.label, xs = data.tones.map(X), one = xs.length === 1, wide = g.measureText(text).width;
      if (now.fall > 0) { g.strokeStyle = rgb(RED); g.lineWidth = 1.5; g.setLineDash([4, 5]); for (const x of xs) g.strokeRect(x - slot * .95, top, slot * 1.9, floor - top); g.setLineDash([]); }
      const right = xs[0] + slot * 1.6 + 4; g.textAlign = 'left';
      if (one) g.fillText(text, right + wide < W - 4 ? right : xs[0] - slot * 1.6 - 4 - wide, top + (small ? 16 : 20));
      else g.fillText(text, Math.max(4, Math.min(W - wide - 4, (xs[0] + xs[xs.length - 1] - wide) / 2)), top - (small ? 14 : 16));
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

  /* which bar is under this point? A red bar is easier to hit, because a finger is wider than a bar. */
  const which = e => {
    const x = e.clientX - canvas.getBoundingClientRect().left, slot = (W - 2 * pad()) / N, near = data.tones.filter(f => Math.abs(X(f) - x) < Math.max(slot * .7, e.pointerType === 'touch' ? 12 : 0)).sort((a, b) => Math.abs(X(a) - x) - Math.abs(X(b) - x))[0];
    if (near !== undefined) return Math.round((near - Fourier.LOW) / Fourier.STEP);
    let i = Math.max(0, Math.min(N - 1, Math.floor((x - pad()) / slot))); const reach = e.pointerType === 'touch' ? Math.ceil(12 / slot) : 0, tall = k => data.voice[k] + data.noise[k];
    for (let k = Math.max(0, i - reach); k <= Math.min(N - 1, i + reach); k++) if (tall(k) > 2 * tall(i)) i = k;    // a tall bar nearby is what the finger wanted
    return i;
  };
  const at = e => { const r = canvas.getBoundingClientRect(), p = pad(); return clamp((e.clientX - r.left - p) / (W - 2 * p)); };
  new ResizeObserver(resize).observe(canvas);
  document.fonts?.ready.then(() => draw());
  return { data, now, set, draw, idle, peaks, level, which, at, canvas, hover(v) { if (v !== hot) { hot = v; draw(); } } };
})();
