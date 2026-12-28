/* live.js: the three steps while you speak. The microphone sound goes through windows of 43 ms:
   Fourier transform, X(f) = 0 at the red bars, inverse transform. The windows overlap, so the sound has no holes. */
const Live = (() => {
  const CODE = `registerProcessor('live', class extends AudioWorkletProcessor {
    constructor() {
      super(); const N = this.N = 2048; this.H = N / 4; this.in = new Float32Array(N); this.out = new Float32Array(N); this.at = 0; this.bins = []; this.on = false; this.gain = 0; this.sum = 0; this.count = 0;
      this.win = Float32Array.from({ length: N }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / N)); this.re = new Float64Array(N); this.im = new Float64Array(N); this.tail = new Float32Array(N);
      this.cos = Float64Array.from({ length: N / 2 }, (_, k) => Math.cos(2 * Math.PI * k / N)); this.sin = Float64Array.from({ length: N / 2 }, (_, k) => Math.sin(2 * Math.PI * k / N));
      this.port.onmessage = e => { if (e.data.bands) { const hz = sampleRate / N, s = new Set(); for (const [lo, hi] of e.data.bands) for (let k = Math.max(1, Math.round(lo / hz) - 2); k <= Math.round(hi / hz) + 2 && k < N / 2; k++) s.add(k); this.bins = [...s]; } if ('on' in e.data) this.on = e.data.on; };
    }
    fft(dir) { const { re, im, N, cos, sin } = this; for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
      for (let s = 2; s <= N; s *= 2) { const h = s / 2, d = N / s; for (let i = 0; i < N; i += s) for (let k = 0; k < h; k++) { const c = cos[k * d], q = dir * sin[k * d], a = i + k, b = a + h, r = re[b] * c - im[b] * q, m = re[b] * q + im[b] * c; re[b] = re[a] - r; im[b] = im[a] - m; re[a] += r; im[a] += m; } } }
    turn() { const { N, H, re, im, win, tail } = this;                    // one window: transform, remove, go back
      for (let i = 0; i < N; i++) { re[i] = this.in[i] * win[i]; im[i] = 0; } this.fft(-1); for (const k of this.bins) re[k] = im[k] = re[N - k] = im[N - k] = 0; this.fft(1);
      for (let i = 0; i < N; i++) tail[i] += re[i] / N * win[i] / 1.5; this.out.set(tail.subarray(0, H)); tail.copyWithin(0, H); tail.fill(0, N - H); }
    process(inputs, outputs) { const x = inputs[0][0], y = outputs[0][0]; if (!x) return true; this.port.postMessage(x.slice());
      for (let i = 0; i < x.length; i++) { this.gain += ((this.on ? 1 : 0) - this.gain) * .0005; y[i] = this.out[this.at] * this.gain; this.sum += y[i] * y[i]; this.in[this.N - this.H + this.at] = x[i];
        if (++this.at === this.H) { if (this.on || this.gain > .001) this.turn(); this.in.copyWithin(0, this.H); this.at = 0; } }
      if (++this.count === 40) { if (this.sum / 5120 > .06 && this.on) { this.loud = (this.loud || 0) + 1; if (this.loud > 5) { this.on = false; this.gain = 0; this.port.postMessage('squeal'); } } else this.loud = 0; this.sum = this.count = 0; } return true; }
  });`;
  const SIZE = 8192, LONG = 65536;                     // one picture; one search for whistles (1.4 seconds)
  let now = null;

  async function start({ onBars, onTones, onSqueal, onEnd }) {
    stop(); const me = now = { ring: new Float32Array(LONG), at: 0, got: 0 };
    const { ctx, stream, src } = await Sound.microphone(); if (me !== now) { stream.getTracks().forEach(t => t.stop()); return false; }
    Object.assign(me, { ctx, stream, src });
    if (!ctx.liveReady) { try { await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([CODE], { type: 'text/javascript' }))); } catch { await ctx.audioWorklet.addModule('data:text/javascript;charset=utf-8,' + encodeURIComponent(CODE)); } ctx.liveReady = true; }
    if (me !== now) return false;
    const node = me.node = new AudioWorkletNode(ctx, 'live', { numberOfOutputs: 1, outputChannelCount: [1] }), soft = ctx.createDynamicsCompressor(); src.connect(node); node.connect(soft).connect(ctx.destination);
    node.port.onmessage = ({ data }) => { if (data === 'squeal') return onSqueal(); for (const v of data) { me.ring[me.at] = v; me.at = (me.at + 1) % LONG; } me.got += data.length; };
    stream.getAudioTracks()[0].onended = () => { if (me === now) onEnd(); };
    const last = n => { const a = new Float32Array(n), s = (me.at - n + LONG) % LONG, k = Math.min(n, LONG - s); a.set(me.ring.subarray(s, s + k)); if (k < n) a.set(me.ring.subarray(0, n - k), k); return a; };
    const win = Float64Array.from({ length: SIZE }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / SIZE)); let next = 0, busy = false, seen = performance.now();
    (function frame(t) {
      if (me !== now) return; requestAnimationFrame(frame); if (!(t - next >= 0) || me.got < SIZE) return; next = t + 45;
      const a = Float64Array.from(last(SIZE), (v, i) => v * win[i]), X = Fourier.transform(a, ctx.sampleRate); onBars(X);
      if (!busy && me.got >= LONG && t - seen > 500) { busy = true; seen = t; VoiceModel.tones(last(LONG), ctx.sampleRate).then(r => { if (me === now) onTones(r); }).catch(e => console.warn(e)).finally(() => busy = false); }
    })(performance.now());
    return true;
  }
  const tell = m => now?.node?.port.postMessage(m);
  function stop() { const m = now; now = null; if (!m) return; m.node?.disconnect(); m.src?.disconnect(); m.stream?.getTracks().forEach(t => t.stop()); if (m.stream) Sound.release(m.ctx); }
  return { start, stop, setBands: bands => tell({ bands }), hear: on => tell({ on }), possible: !!window.AudioWorkletNode && !!navigator.mediaDevices };
})();
