/* recorder.js: microphone in, loudspeaker out. Nothing is uploaded: every sound stays on this device. */
const Sound = (() => {
  let ctx, current = null, noise = null;
  const session = type => { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch {} };   // iPhone: use the loud speaker

  async function open(type = 'playback') {
    session(type);
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state !== 'running') await ctx.resume();
    return ctx;
  }
  /* The FFT needs a power of 2: 262,144 samples are 5.5 to 6 seconds. */
  const size = () => ctx.sampleRate > 50000 ? 2 ** 19 : 2 ** 18;

  function fade(a, seconds = .06) {
    const n = Math.round(seconds * ctx.sampleRate);
    for (let i = 0; i < n; i++) { a[i] *= i / n; a[a.length - 1 - i] *= i / n; }
    return a;
  }
  function source(a) {
    const b = ctx.createBuffer(1, a.length, ctx.sampleRate), s = ctx.createBufferSource();
    b.copyToChannel(Float32Array.from(a), 0); s.buffer = b;
    return s;
  }

  /* noise from the loudspeaker */
  const loud = v => (v / 100) ** 1.5;
  function startNoise(kind, seconds, volume, ended) {
    stopNoise();
    const s = source(Noise.samples(kind, seconds, ctx.sampleRate)), g = ctx.createGain();
    g.gain.value = loud(volume); s.connect(g).connect(ctx.destination); s.start();
    const me = noise = { s, g };
    s.onended = () => { if (noise === me) { noise = null; ended?.(); } };
  }
  function stopNoise() { const n = noise; noise = null; try { n?.s.stop(); } catch {} }
  function setVolume(v) { if (noise) noise.g.gain.value = loud(v); }

  /* raw microphone samples, through an audio worklet, or a script node in old browsers */
  const WORKLET = 'registerProcessor("tap",class extends AudioWorkletProcessor{process(i){const c=i[0][0];if(c)this.port.postMessage(c.slice());return true}})';
  async function tap(src, onData) {
    if (ctx.audioWorklet) try {
      if (!ctx.tapReady) {
        try { await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))); }
        catch { await ctx.audioWorklet.addModule('data:text/javascript;charset=utf-8,' + encodeURIComponent(WORKLET)); }
        ctx.tapReady = true;
      }
      const node = new AudioWorkletNode(ctx, 'tap', { numberOfOutputs: 1 }), mute = ctx.createGain();
      mute.gain.value = 0; node.port.onmessage = e => onData(e.data);
      src.connect(node); node.connect(mute).connect(ctx.destination);
      return () => { node.port.onmessage = null; src.disconnect(); node.disconnect(); };
    } catch (e) { console.warn('Audio worklet not available:', e.message); }
    const node = ctx.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = e => onData(e.inputBuffer.getChannelData(0).slice());
    src.connect(node); node.connect(ctx.destination);
    return () => { node.onaudioprocess = null; src.disconnect(); node.disconnect(); };
  }

  /* Record while the noise plays. onProgress(samples so far, done part 0..1, seconds left); done < 0 means "get ready". */
  async function record({ kind, volume, onOpen, onProgress }) {
    await open('play-and-record');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    } catch (e) { session('playback'); throw e; }
    const n = size(), rate = ctx.sampleRate, data = new Float32Array(n);
    let got = -Math.round(.9 * rate), finish;
    const end = new Promise(r => finish = r), src = ctx.createMediaStreamSource(stream);
    onOpen?.();
    if (kind !== 'none') startNoise(kind, n / rate + 3, volume);
    const stop = await tap(src, chunk => {
      for (let i = 0; i < chunk.length; i++, got++) if (got >= 0 && got < n) data[got] = chunk[i];
      onProgress(data, got / n, Math.ceil((n - got) / rate));
      if (got >= n) finish();
    });
    stream.getAudioTracks()[0].onended = finish;
    await end;
    stop(); stream.getTracks().forEach(t => t.stop()); stopNoise(); session('playback');
    if (ctx.state !== 'running') await ctx.resume();
    return fade(data);
  }

  /* player for the before and after sounds */
  function play(a, from, ended) {
    stop();
    let max = 1e-6; for (const v of a) max = Math.max(max, Math.abs(v));
    const s = source(Float32Array.from(a, v => v / max * .85)), at = from * a.length / ctx.sampleRate;
    s.connect(ctx.destination); s.start(0, at);
    const me = current = { s, length: a.length / ctx.sampleRate, zero: ctx.currentTime - at };
    s.onended = () => { if (current === me) { current = null; ended?.(); } };
  }
  function stop() { const c = current; current = null; try { c?.s.stop(); } catch {} }
  const position = () => current ? Math.min(1, (ctx.currentTime - current.zero) / current.length) : null;

  async function resample(a, from, to) {
    if (from === to) return Float32Array.from(a);
    const o = new OfflineAudioContext(1, Math.ceil(a.length * to / from), to), b = o.createBuffer(1, a.length, from), s = o.createBufferSource();
    b.copyToChannel(Float32Array.from(a), 0); s.buffer = b; s.connect(o.destination); s.start();
    return (await o.startRendering()).getChannelData(0);
  }

  function wav(a) {
    const v = new DataView(new ArrayBuffer(44 + a.length * 2)), text = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    let max = 1e-6; for (const q of a) max = Math.max(max, Math.abs(q));
    text(0, 'RIFF'); v.setUint32(4, 36 + a.length * 2, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, ctx.sampleRate, true); v.setUint32(28, ctx.sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, a.length * 2, true);
    a.forEach((q, i) => v.setInt16(44 + i * 2, q / max * .9 * 32767, true));
    return new Blob([v], { type: 'audio/wav' });
  }

  return { open, size, fade, record, play, stop, position, startNoise, stopNoise, setVolume, resample, wav, noiseOn: () => !!noise, get rate() { return ctx.sampleRate; }, decode: b => ctx.decodeAudioData(b) };
})();
