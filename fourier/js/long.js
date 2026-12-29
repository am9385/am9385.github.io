/* long.js: cleans a recording of any length, for example a lecture of two hours.
   The file is never opened as a whole: every processor core reads, cleans and writes its own part of it (js/long-worker.js),
   and the parts are put one after the other. First 16 short looks tell how loud the voice is and which whistles are there. */
const Long = (() => {
  const RATE = 32000, GRID = 4608, EARLY = 32 * GRID, LATE = 3.2 * RATE | 0, TARGET = -16;   // GRID = 4 MP3 frames = 9 windows
  const phone = matchMedia('(pointer: coarse)').matches, cores = Math.max(2, Math.min(phone ? 6 : 12, navigator.hardwareConcurrency || 4));
  const get = async (name, type = 'arrayBuffer') => { const packed = window.OFFLINE?.[name]; if (packed) { const b = Uint8Array.from(atob(packed), c => c.charCodeAt(0)); return type === 'text' ? new TextDecoder().decode(b) : b.buffer; } const r = await fetch(name); if (!r.ok) throw Error(name + ' was not found'); return r[type](); };
  let library = null, team = null, files = 0;

  /* the part that knows MP4, MP3, WAV, OGG ... It loads only when somebody opens a file */
  const media = () => library ??= (async () => { if (!window.Media) { const code = await get('vendor/media.js', 'text'), s = document.createElement('script'); s.textContent = code + ';window.Media=Media'; document.head.append(s); s.remove(); } return window.Media; })().catch(e => { library = null; throw e; });
  /* how long is it, and is there a picture? null = this file needs the other way */
  async function info(file) {
    try {
      const M = await media(), input = new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS }), sound = await input.getPrimaryAudioTrack(); if (!sound) return { seconds: 0, silent: true };
      const seconds = await input.getDurationFromMetadata([sound]) || await sound.computeDuration(), video = await input.getPrimaryVideoTrack();
      return { input, sound, video, seconds, able: typeof AudioDecoder !== 'undefined' && await sound.canDecode() };
    } catch (e) { console.warn('Not readable in parts:', e.message); return null; }
  }

  let many = cores;
  function start(n = cores) {
    many = n; return team ??= (async () => {
      const [lib, fourier, code, fast, mp3, weights] = await Promise.all([get('vendor/media.js', 'text'), get('js/fourier.js', 'text'), get('js/long-worker.js', 'text'), get('engine/fast.wasm'), get('engine/mp3.wasm'), get('models/fast.bin')]);
      const [f, m] = await Promise.all([WebAssembly.compile(fast), WebAssembly.compile(mp3)]), url = URL.createObjectURL(new Blob([lib, '\n', fourier, '\n', code], { type: 'text/javascript' }));
      const one = () => new Promise((ok, no) => {
        const w = new Worker(url), open = new Map(); let n = 0;
        w.onmessage = ({ data }) => { const q = open.get(data.n); open.delete(data.n); data.error ? q.no(Error(data.error)) : q.ok(data.r); };
        w.onerror = e => { no(Error(e.message)); for (const q of open.values()) q.no(Error(e.message || 'A helper stopped')); };
        const ask = (type, data, give = []) => new Promise((ok, no) => { open.set(++n, { ok, no }); w.postMessage({ n, type, data }, give); });
        ask('start', { fast: f, mp3: m, weights }).then(() => ok({ ask, end: () => w.terminate() }), no);
      });
      return Promise.all(Array.from({ length: many }, one));
    })().catch(e => { team = null; throw e; });
  }
  /* give the memory back when the work is done */
  async function stop() { const t = team; team = null; (await t?.catch(() => []))?.forEach(h => h.end()); }

  /* Old browsers cannot read parts of a file in a helper. The page then reads small pieces itself: AAC or MP3 packets, one minute each */
  async function reader({ sound }) {
    const M = await media(), sink = new M.EncodedPacketSink(sound), config = await sound.getDecoderConfig(), codec = await sound.getCodec(), ctx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 48000);
    if (!['aac', 'mp3'].includes(codec)) throw Error('codec ' + codec);
    let head = null; if (codec === 'aac') { const d = new Uint8Array(ArrayBuffer.isView(config.description) ? config.description.buffer.slice(config.description.byteOffset, config.description.byteOffset + config.description.byteLength) : config.description); const type = d[0] >> 3, rate = (d[0] & 7) << 1 | d[1] >> 7, ch = d[1] >> 3 & 15; head = n => { const l = n + 7; return [255, 241, (Math.min(type, 4) - 1 & 3) << 6 | rate << 2 | ch >> 2, (ch & 3) << 6 | l >> 11, l >> 3 & 255, (l & 7) << 5 | 31, 252]; }; }
    let queue = Promise.resolve();
    return (a, b) => queue = queue.catch(() => {}).then(async () => {
      const parts = []; let zero = null; for await (const p of sink.packets(await sink.getPacket(Math.max(0, a - .1)) || await sink.getFirstPacket())) { if (p.timestamp > b) break; zero ??= p.timestamp; if (head) parts.push(new Uint8Array(head(p.data.length))); parts.push(p.data); }
      const s = await ctx.decodeAudioData(await new Blob(parts).arrayBuffer()), n = s.length, pcm = new Float32Array(n), many = s.numberOfChannels; for (let c = 0; c < many; c++) { const d = s.getChannelData(c); for (let i = 0; i < n; i++) pcm[i] += d[i] / many; }
      return { pcm, rate: s.sampleRate, from: Math.round(zero * s.sampleRate) };
    });
  }

  const db = p => 10 * Math.log10(p + 1e-18), mean = l => l.reduce((s, v) => s + v, 0) / (l.length || 1);
  const loudness = p => { const gate = mean(p) / 10; return db(mean(p.filter(v => v >= gate))); }, quiet = p => db([...p].sort((x, y) => x - y)[Math.floor(p.length * .1)] || 0);

  /* alive() = false stops the work. onPart(from, to, before, after) = a part is ready, 0..1. onWave = pieces of sound in the right order, instead of an MP3 */
  async function clean(file, about, { alive = () => true, onProgress, onPart, onWave } = {}) {
    const helpers = await start(), id = ++files, total = Math.floor(about.seconds * RATE), read = about.able ? null : await reader(about); if (!alive()) return null;
    const run = async (h, job) => { if (read) Object.assign(job, await read((job.a - job.early) / RATE - .05, (job.b + job.late) / RATE + .05)); else Object.assign(job, { id, file }); return h.ask('part', job, job.pcm ? [job.pcm.buffer] : []); };
    const each = async (list, work) => { let next = 0, bad = null; await Promise.all(helpers.map(async h => { while (next < list.length && alive() && !bad) { const i = next++; try { await work(h, list[i], i); } catch (e) { bad = e; } } })); if (bad) throw bad; };

    /* 1. look at 16 places */
    const size = Math.min(8 * RATE, total), looks = Array.from({ length: Math.max(1, Math.min(16, Math.floor(total / size))) }, (_, i, ) => i), gap = (total - size) / Math.max(1, looks.length - 1 || 1), all = { before: [], after: [], power: new Float64Array(1026) }, tones = [];
    const seen = []; await each(looks, async (h, i) => { const a = Math.floor(i * gap), r = await run(h, { probe: true, a, b: a + size, early: 0, late: 0 }); seen[i] = r; onProgress?.(.04 * (i + 1) / looks.length); }); if (!alive()) return null;
    for (const r of seen) { all.before.push(...r.before); all.after.push(...r.after); for (let k = 0; k < 1026; k++) all.power[k] += r.power[k]; }
    for (const r of seen) for (const f of r.tones) { const o = tones.find(q => Math.abs(q.f - f) < 6); o ? o.times++ : tones.push({ f, times: 1 }); }
    const whistles = tones.filter(t => t.times >= Math.max(2, looks.length * .25)).sort((a, b) => b.times - a.times).slice(0, 8).map(t => t.f);
    const level = Math.max(-75, loudness(all.after)), gain = Math.min(60, 10 ** ((-25 - loudness(all.before)) / 20)), after = { hz: 31.25, power: all.power.slice(513) }, tone = VoiceModel.tone(after).map((v, i) => v * [1, .7, .5][i]);

    /* 2. clean every part */
    const long = Math.max(20, Math.min(120, about.seconds / (cores * 4))), step = Math.max(1, Math.round(long * RATE / GRID)) * GRID, count = Math.max(1, Math.round(total / step)), list = Array.from({ length: count }, (_, i) => ({ a: i * step, b: i === count - 1 ? total : (i + 1) * step }));
    const mp3 = [], tenth = Math.ceil(total / 3200) + 1, peak = [new Float32Array(tenth), new Float32Array(tenth)], power = { before: [], after: [] }; let done = 0, sent = 0, turn = Promise.resolve(); const wait = [];
    await each(list, async (h, { a, b }, i) => {
      const r = await run(h, { a, b, early: Math.min(a, EARLY), late: b === total ? 0 : LATE, first: !i, last: b === total, notches: whistles, gain, mean: level, tone, target: TARGET, wave: !!onWave }); if (!alive()) return;
      const o = Math.round(a / 3200); r.peakBefore.forEach((v, k) => { if (o + k < tenth) { peak[0][o + k] = Math.max(peak[0][o + k], v); peak[1][o + k] = Math.max(peak[1][o + k], r.peakAfter[k]); } }); power.before.push(...r.before); power.after.push(...r.after); done += b - a;
      mp3[i] = r.mp3; onProgress?.(.04 + .96 * done / total); onPart?.(a / total, b / total, peak);
      if (onWave) { wait[i] = r.pcm; const go = async () => { while (wait[sent]) { const p = wait[sent]; wait[sent++] = null; await onWave(p, list[sent - 1].a / RATE); } }; turn = turn.then(go); await turn; }
    });
    if (!alive()) return null; await turn;
    return { mp3: onWave ? null : new Blob(mp3, { type: 'audio/mpeg' }), seconds: about.seconds, peak, whistles, quieter: quiet(power.before) - quiet(power.after), over: [power.before, power.after].map(p => loudness(p) - quiet(p)), level };
  }
  /* the same film with the clean sound. The pictures are copied as they are, so nothing in them changes */
  async function film(file, about, options = {}) {
    const M = await media(), { alive = () => true } = options, video = about.video, codec = await video.getCodec(), webm = codec === 'vp8', type = webm ? 'video/webm' : 'video/mp4';
    const want = webm ? ['opus'] : ['aac', 'opus'], can = await Promise.all(want.map(c => M.canEncodeAudio(c, { numberOfChannels: 1, sampleRate: 48000, bitrate: 96000 }))), sound = want.find((_, i) => can[i]); if (!sound || !codec) throw Error('no encoder');
    let disk = null, target; try { disk = await (await navigator.storage.getDirectory()).getFileHandle('film', { create: true }); target = new M.StreamTarget(await disk.createWritable(), { chunked: true }); } catch { disk = null; target = new M.BufferTarget(); }   // a big film is written to the disk, not to the memory
    const out = new M.Output({ format: webm ? new M.WebMOutputFormat() : new M.Mp4OutputFormat({ fastStart: disk ? false : 'in-memory' }), target }), pictures = new M.EncodedVideoPacketSource(codec), voice = new M.AudioSampleSource({ codec: sound, bitrate: 96000, transform: { sampleRate: 48000 } });
    out.addVideoTrack(pictures, { rotation: await video.getRotation?.() ?? video.rotation ?? 0 }); out.addAudioTrack(voice); await out.start();
    const config = await video.getDecoderConfig(), packets = new M.EncodedPacketSink(video).packets(); let next = await packets.next(), first = true;
    const show = async until => { while (!next.done && next.value.timestamp < until && alive()) { await pictures.add(next.value.timestamp < 0 ? next.value.clone({ timestamp: 0 }) : next.value, first ? { decoderConfig: config } : undefined); first = false; next = await packets.next(); } };
    const r = await clean(file, about, { ...options, async onWave(pcm, at) { for (let i = 0; i < pcm.length && alive(); i += RATE) { const part = pcm.subarray(i, i + RATE), s = new M.AudioSample({ data: part, format: 'f32', numberOfChannels: 1, sampleRate: RATE, timestamp: at + i / RATE }); await voice.add(s); s.close(); await show(at + (i + part.length) / RATE); } } });
    if (!r) { await packets.return?.(); await out.cancel().catch(() => {}); return null; }
    await show(Infinity); await out.finalize(); return { ...r, film: disk ? new Blob([await disk.getFile()], { type }) : new Blob([target.buffer], { type }), kind: webm ? 'webm' : 'mp4' };
  }
  /* any piece of the original sound, for the text */
  const listener = {};
  async function speech(file, about, a, b) {
    const [h] = await start(1), job = { id: listener.file === file ? listener.id : (listener.file = file, listener.id = ++files), file, a, b }; if (!about.able) { listener.read = listener.about === about ? listener.read : (listener.about = about, await reader(about)); Object.assign(job, await listener.read(a - .05, b + .05)); }
    return (await h.ask('speech', job)).sound;
  }
  const possible = location.protocol !== 'file:' || !!window.OFFLINE;
  return { info, clean, film, speech, possible, start, stop, cores, get ready() { return !!team; } };
})();
