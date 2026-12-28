/* recorder.js: microphone in, loudspeaker out. Nothing is uploaded: every sound stays on this device. */
const Sound = (() => {
  const RATE = 48000;                                  // samples every second, everywhere in the page
  let ctx, current = null, noise = null;
  const session = type => { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch {} };   // iPhone: use the loud speaker

  async function open(type = 'playback') {
    session(type);
    if (!ctx) { const A = window.AudioContext || window.webkitAudioContext; try { ctx = new A({ sampleRate: RATE }); } catch { ctx = new A(); } }
    if (ctx.state !== 'running') await ctx.resume();
    return ctx;
  }
  function fade(a, seconds = .06) {
    const n = Math.round(seconds * RATE);
    for (let i = 0; i < n; i++) { a[i] *= i / n; a[a.length - 1 - i] *= i / n; }
    return a;
  }
  const ready = new WeakMap();                         // sounds that the player already knows
  function source(a) {
    const s = ctx.createBufferSource(); let b = ready.get(a);
    if (!b) { b = ctx.createBuffer(1, a.length, RATE); b.copyToChannel(a instanceof Float32Array ? a : Float32Array.from(a), 0); ready.set(a, b); }
    s.buffer = b;
    return s;
  }

  /* noise from the loudspeaker */
  const loud = v => (v / 100) ** 1.5;
  function startNoise(kind, seconds, volume, ended) {
    stopNoise();
    const s = source(Noise.loop(kind, RATE)), g = ctx.createGain(); s.loop = true;
    g.gain.value = loud(volume); s.connect(g).connect(ctx.destination); s.start(); if (seconds) s.stop(ctx.currentTime + seconds);
    const me = noise = { s, g };
    s.onended = () => { if (noise === me) { noise = null; ended?.(); } };
  }
  function stopNoise() { const n = noise; noise = null; try { n?.s.stop(); } catch {} }
  function setVolume(v) { if (noise) noise.g.gain.value = loud(v); }

  /* raw microphone samples, through an audio worklet, or a script node in old browsers */
  const WORKLET = 'registerProcessor("tap",class extends AudioWorkletProcessor{process(i){const c=i[0][0];if(c)this.port.postMessage(c.slice());return true}})';
  async function tap(ctx, src, onData) {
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

  async function microphone() {
    await open('play-and-record');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    } catch (e) { session('playback'); throw e; }
    try { return { ctx, stream, src: ctx.createMediaStreamSource(stream) }; }
    catch { const own = new (window.AudioContext || window.webkitAudioContext)(); return { ctx: own, stream, src: own.createMediaStreamSource(stream) }; }   // some browsers want the rate of the microphone
  }
  async function release(mic) { if (mic !== ctx) mic.close(); session('playback'); if (ctx.state !== 'running') await ctx.resume(); }

  /* Record while the noise plays, until finish() or MAX seconds. onProgress(samples, how many, seconds); fewer than 0 means "get ready". */
  const MAX = 300; let finish = null;
  async function record({ kind, volume, onOpen, onProgress }) {
    const { ctx: mic, stream, src } = await microphone(), rate = mic.sampleRate, most = MAX * rate; let data = new Float32Array(rate * 20), got = -Math.round(.7 * rate);
    const end = new Promise(r => finish = r);
    onOpen?.();
    if (kind !== 'none') startNoise(kind, 0, volume);
    const stop = await tap(mic, src, chunk => {
      if (got + chunk.length > data.length) { const more = new Float32Array(Math.min(most, data.length * 2) + 8192); more.set(data); data = more; }
      for (let i = 0; i < chunk.length; i++, got++) if (got >= 0) data[got] = chunk[i];
      onProgress(data, got, got / rate, rate);
      if (got >= most) finish();
    });
    stream.getAudioTracks()[0].onended = finish;
    await end; finish = null;
    stop(); stream.getTracks().forEach(t => t.stop()); stopNoise(); await release(mic);
    // the last moment holds the tap on the Stop button
    const sound = data.slice(0, Math.max(0, Math.min(got, most) - Math.round(.12 * rate)));
    return fade(rate === RATE || !sound.length ? sound : await resample(sound, rate, RATE));
  }

  /* a sound or video file -> one channel, at most MAX seconds */
  async function read(bytes) {
    const copy = bytes.slice(0), name = String.fromCharCode(...new Uint8Array(copy, 0, 4)); let b;
    // Safari gives an empty error for a file that is not a sound, and some versions never answer: wait 10 seconds, and 2 more for each MB
    try { b = await new Promise((ok, no) => { setTimeout(() => no(Error('no answer')), 10000 + bytes.byteLength / 500); const bad = e => no(e || Error('not a sound')), p = ctx.decodeAudioData(bytes, ok, bad); p?.catch?.(bad); }); }
    catch (e) { if (name !== 'OggS') throw e; b = await voiceMessage(copy); }              // older iPhones cannot read WhatsApp messages
    const rate = b.sampleRate, n = Math.min(b.length, Math.round(MAX * rate)), out = new Float32Array(n), many = b.numberOfChannels;
    for (let c = 0; c < many; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) out[i] += d[i] / many; }
    return { sound: rate === RATE ? out : await resample(out, rate, RATE), seconds: b.length / rate };
  }
  async function voiceMessage(bytes) {
    const lib = () => window['ogg-opus-decoder']; if (!lib()) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/ogg-opus-decoder.min.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
    const d = new (lib().OggOpusDecoder)(); await d.ready; const r = await d.decodeFile(new Uint8Array(bytes)); d.free();
    return { sampleRate: r.sampleRate, length: r.samplesDecoded, numberOfChannels: r.channelData.length, getChannelData: c => r.channelData[c] };
  }

  /* player for the before and after sounds */
  function play(a, from, ended) {
    stop(); session('playback'); if (ctx.state !== 'running') ctx.resume();
    const s = source(a), at = from * a.length / RATE;
    s.connect(ctx.destination); s.start(0, at);
    const me = current = { s, length: a.length / RATE, zero: ctx.currentTime - at };
    s.onended = () => { if (current === me) { current = null; ended?.(); } };
  }
  function stop() { const c = current; current = null; try { c?.s.stop(); } catch {} }
  const position = () => current ? Math.min(1, (ctx.currentTime - current.zero) / current.length) : null;

  async function resample(a, from, to) {
    if (from === to) return Float32Array.from(a);
    const o = new OfflineAudioContext(1, Math.ceil(a.length * to / from), to), b = o.createBuffer(1, a.length, from), s = o.createBufferSource();
    b.copyToChannel(a instanceof Float32Array ? a : Float32Array.from(a), 0); s.buffer = b; s.connect(o.destination); s.start();
    return (await o.startRendering()).getChannelData(0);
  }

  function wav(a) {
    const v = new DataView(new ArrayBuffer(44 + a.length * 2)), text = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    text(0, 'RIFF'); v.setUint32(4, 36 + a.length * 2, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, a.length * 2, true);
    a.forEach((q, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, q)) * 32767, true));
    return new Blob([v], { type: 'audio/wav' });
  }

  return { open, microphone, release, fade, record, read, MAX, finish: () => finish?.(), play, stop, position, startNoise, stopNoise, setVolume, resample, wav, noiseOn: () => !!noise, rate: RATE };
})();
