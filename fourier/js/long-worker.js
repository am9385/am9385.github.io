/* long-worker.js: one helper for long recordings. Every processor core runs one, and each takes a part of the file:
   read -> 32,000 samples a second -> Fourier transform -> the light voice model -> inverse transform -> loudness -> MP3.
   A part starts 4.6 seconds early, so that the network knows the noise already; those seconds are thrown away.
   Media (vendor/media.js) reads the file, Fourier (js/fourier.js) finds the whistles; engine/fast.c and engine/mp3.c do the rest. */
const RATE = 32000, FRAME = 1152, BYTES = 288, KBPS = 64;   // one MP3 frame: 1152 samples in 288 bytes
let F = null, E = null; const files = new Map();
const floats = (C, p, n) => new Float32Array(C.memory.buffer, p, n);
const gcd = (a, b) => b ? gcd(b, a % b) : a;

function half(bytes) { const h = new Uint16Array(bytes), out = new Float32Array(h.length); for (let i = 0; i < h.length; i++) { const s = h[i] & 32768 ? -1 : 1, e = h[i] >> 10 & 31, m = h[i] & 1023; out[i] = e ? s * 2 ** (e - 15) * (1 + m / 1024) : s * 2 ** -14 * m / 1024; } return out; }

async function track(id, file) {
  if (!files.has(id)) { files.clear(); files.set(id, (async () => { const input = new Media.Input({ source: new Media.BlobSource(file), formats: Media.ALL_FORMATS }); return new Media.AudioSampleSink(await input.getPrimaryAudioTrack()); })()); }
  return files.get(id);
}
/* the sound between two moments (seconds), all channels mixed into one. from = the place of the first sample */
async function decode({ id, file }, a, b) {
  const sink = await track(id, file); let out = null, rate = 0, from = 0, plane = new Float32Array(8192);
  for await (const s of sink.samples(Math.max(0, a), b)) {
    if (!out) { rate = s.sampleRate; from = Math.round(Math.max(0, a) * rate); out = new Float32Array(Math.ceil((b - Math.max(0, a)) * rate) + 64); }
    const n = s.numberOfFrames, at = Math.round(s.timestamp * rate) - from; if (plane.length < n) plane = new Float32Array(n);
    for (let c = 0; c < s.numberOfChannels; c++) { s.copyTo(plane.subarray(0, n), { planeIndex: c, format: 'f32-planar' }); const g = 1 / s.numberOfChannels; for (let i = Math.max(0, -at), e = Math.min(n, out.length - at); i < e; i++) out[at + i] += plane[i] * g; }
    s.close();
  }
  return { pcm: out || new Float32Array(64), rate: rate || 48000, from };
}

const jobs = {
  /* a piece of the original sound for the text: 16,000 samples a second */
  async speech(j) {
    const { pcm, rate, from } = j.pcm ? j : await decode(j, j.a - .05, j.b + .05), m = F.mark(), n = Math.floor((j.b - j.a) * 16000), px = F.alloc(pcm.length * 4), x = F.alloc(n * 4), g = gcd(16000, rate), L = 16000 / g, M = rate / g, first = Math.round(j.a * 16000) * M;
    floats(F, px, pcm.length).set(pcm); F.resample(px, pcm.length, L, M, Math.floor(first / L) - from, first % L, x, n); const sound = floats(F, x, n).slice(); F.release(m); return { sound };
  },
  async start({ fast, mp3, weights }) {
    F = (await WebAssembly.instantiate(fast, {})).exports; const w = half(weights), p = F.alloc(w.length * 4); floats(F, p, w.length).set(w); F.init(p);
    const none = {}; for (const i of WebAssembly.Module.imports(mp3)) (none[i.module] ??= {})[i.name] = () => 0; E = (await WebAssembly.instantiate(mp3, none)).exports;
  },
  /* samples a..b (32,000 a second). early, late = extra samples around them. probe = only look, do not write an MP3 */
  async part(j) {
    const { a, b, early, late, notches = [], gain = 1, probe } = j, s = a - early, n = b + late - s, sec = [s / RATE - .05, (b + late) / RATE + .05];
    const { pcm, rate, from } = j.pcm ? j : await decode(j, ...sec);
    const m = F.mark(), px = F.alloc(pcm.length * 4), x = F.alloc(n * 4), y = F.alloc(n * 4), z = F.alloc(n * 4), pw = F.alloc(2 * 513 * 8), g = gcd(RATE, rate), L = RATE / g, M = rate / g, first = s * M;
    floats(F, px, pcm.length).set(pcm); new Float64Array(F.memory.buffer, pw, 1026).fill(0);
    F.resample(px, pcm.length, L, M, Math.floor(first / L) - from, first % L, x, n); for (const f of notches) F.notch(x, n, f);
    const raw = probe ? floats(F, x, n).slice() : null; F.clean(x, n, y, gain, pw);
    const back = {}, many = Math.floor((b - a) / 3200), q = F.alloc(many * 4 + 16);
    F.blocks(x + early * 4, b - a, q); back.before = floats(F, q, many).slice(); F.blocks(y + early * 4, b - a, q); back.after = floats(F, q, many).slice();
    if (probe) { back.power = new Float64Array(F.memory.buffer, pw, 1026).slice(); F.release(m); back.tones = Fourier.findTones(Fourier.transform(Fourier.pad(raw), RATE), raw, RATE).map(t => t.f); return back; }
    F.strong(y, n, z, j.mean, ...j.tone, j.target);
    const peaks = p => { const v = floats(F, p + early * 4, b - a), k = 3200, out = new Float32Array(Math.ceil(v.length / k)); for (let i = 0; i < v.length; i++) { const c = Math.abs(v[i]), o = i / k | 0; if (c > out[o]) out[o] = c; } return out; };
    back.peakBefore = peaks(x); back.peakAfter = peaks(y);
    if (j.wave) { back.pcm = floats(F, z + early * 4, b - a).slice(); F.release(m); return back; }        // for a video: the sound goes into the film
    /* MP3: 12 frames early, and 2 late, so that the parts fit together without a gap */
    const lead = j.first ? 0 : 12, end = j.last ? b : b + 4 * FRAME, start = a - lead * FRAME; E.open(RATE, KBPS, 5);
    const piece = 64 * FRAME, i = E.get(piece * 4), o = E.get(piece * 2 + 20000), bits = []; const take = r => { if (r < 0) throw Error('mp3 ' + r); bits.push(new Uint8Array(E.memory.buffer, o, r).slice()); };
    for (let t = start; t < end; t += piece) { const c = Math.min(piece, end - t); floats(E, i, c).set(floats(F, z + (t - s) * 4, c)); take(E.encode(i, c, o, piece * 2 + 20000)); }
    take((j.last ? E.finish : E.flush)(o, piece * 2 + 20000)); E.put(i); E.put(o); F.release(m);
    const all = new Uint8Array(bits.reduce((s, q) => s + q.length, 0)); let at = 0; for (const q of bits) { all.set(q, at); at += q.length; }
    back.mp3 = all.slice(lead * BYTES, j.last ? all.length : (lead + (b - a) / FRAME) * BYTES); return back;
  },
};
self.onmessage = async ({ data: { n, type, data } }) => {
  try { const r = await jobs[type](data) || {}; postMessage({ n, r }, Object.values(r).filter(v => v?.buffer).map(v => v.buffer)); } catch (e) { postMessage({ n, error: String(e?.message || e) }); }
};
