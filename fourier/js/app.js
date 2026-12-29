/* app.js: the steps, the words and the buttons.
   idle -> ask -> rec -> mixed -> seen -> (work) -> cut -> done
   live = the microphone moves the bars, without a recording
   auto = the page walks through these steps alone; otherwise the person presses the button at each step */
{
  const $ = id => document.getElementById(id), body = document.body, D = Stage.data;
  const framed = self !== top;
  let sealed = !navigator.mediaDevices?.getUserMedia || (framed && !!window.OFFLINE);   // this window can never use the microphone, for example a preview inside another app
  let state = 'idle', kind = 'whistle', deep = true, side = 'after', run = 0;
  let weak = 0, began = 0, took = 0;                  // weak = first empty band, in 500 Hz
  let file = '', long = 0, mine = false, over = [0, 0];   // name of the uploaded recording, its full length, "the page made this noise itself", voice above noise
  let lang = 'en', clock = 0, looking = false, cutting = false, hearing = false, squeal = false;
  let auto = false, cuts = [], tonesFound = [], editing = 0, listening = false, quieter = 0;            // cuts = the red bars: { f, lo, hi, own }
  let big = null, gift = null;                          // big = a long recording or a film: { seconds, film }. gift = a file that another app sent
  let before = null, after = null, X = null, job = null, removed = 0, heard = true, far = false, problem = '', cleanNote = '', at = 0, ticking = false;
  const waves = { before: null, after: null }, loud = { before: null, after: null };   // loud = the versions that you hear

  try { const s = JSON.parse(localStorage.getItem('fourier') || '{}'); kind = Noise.KINDS[s.kind] ? s.kind : kind; deep = s.deep ?? deep; if (s.volume) $('volume').value = s.volume; lang = s.lang || lang; } catch {}
  const keep = () => { try { localStorage.setItem('fourier', JSON.stringify({ kind, deep, lang, volume: $('volume').value })); } catch {} };
  const noise = () => Noise.KINDS[now()], outside = () => now() === 'none' || deep;
  const now = () => file ? 'none' : kind;

  /* ---------- words: words.js has every sentence in two languages; this is what it may ask about ---------- */
  const say = {
    get state() { return state; }, get kind() { return now(); }, get file() { return file; }, get problem() { return problem || (sealed ? 'window' : ''); }, get sealed() { return sealed; }, get late() { return late; }, get cuts() { return cuts; }, get own() { return cuts.some(c => c.own); }, get mine() { return mine; }, get heard() { return heard; }, get editing() { return editing; },
    get outside() { return outside(); }, get cleanNote() { return cleanNote; }, get long() { return long; }, get X() { return X; }, get big() { return big; }, get gift() { return gift?.name; }, get samples() { return before.length; }, get seconds() { return big ? big.seconds : before.length / Sound.rate; }, get removed() { return removed; }, get quieter() { return quieter; }, get far() { return far; }, get took() { return took; },
    get filled() { return !big && weak && outside() && !cleanNote; }, get over() { return over; }, get left() { return left(); }, get loading() { return !big && !VoiceModel.ready && outside() && !failed; }, get percent() { return Math.round((state === 'work' && !this.loading ? job.progress : VoiceModel.progress) * 100); }, get modelFailed() { return failed; },
    get playing() { return where() !== null; }, get noiseOn() { return Sound.noiseOn(); }, get listening() { return listening; }, get looking() { return looking; }, get clock() { return clock; }, get ending() { return clock > Sound.MAX - 30; }, get cutting() { return cutting; }, get hearing() { return hearing; }, get squeal() { return squeal; },
  };
  const book = Words(say); let T = book[lang];
  function speak(next) {                               // change the language of the page
    lang = next; T = book[lang]; document.documentElement.lang = lang; document.documentElement.dir = T.dir; $('lang').textContent = T.other; $('lang').setAttribute('aria-label', T.otherName); $('install').setAttribute('aria-label', T.still.install); body.dataset.drop = T.still.drop;
    for (const e of document.querySelectorAll('[data-t]')) e.textContent = T.still[e.dataset.t]; show(undefined); if (D.voice && cuts.length) { D.label = T.bar(); D.cut = T.gone(); } Stage.draw(); modelText();
  }
  const ICON = {
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>', bars: '<path d="M4 20V13M9 20V5M14 20v-9M19 20V9"/>',
    erase: '<path d="M4.5 7h15M9.5 7V4h5v3M6.5 7l1 13h9l1-13M10.3 11v5M13.7 11v5"/>', wave: '<path d="M2.5 12c2-8 4.5-8 6.3 0s4.4 8 6.4 0 4.3-8 6.3 0"/>',
    back: '<path d="M8 5L4 9l4 4M4.5 9H14a5.5 5.5 0 0 1 0 11H8"/>',
    stop: '<rect x="7" y="7" width="10" height="10" rx="1.5" fill="#fff"/>', play: '<path d="M8.7 5.5l10.6 6.5-10.6 6.5z" fill="#fff"/>', pause: '<path d="M8.5 5v14M15.5 5v14" stroke-width="4"/>',
  };
  const icon = () => ({ idle: gift ? 'wave' : 'mic', ask: 'mic', rec: 'stop', mixed: 'bars', seen: 'erase', work: 'erase', cut: 'wave', done: where() !== null ? 'pause' : 'play', live: cutting && cuts.length ? 'back' : 'erase' })[state];

  /* switch the main button off or on, and give it the keyboard focus back */
  let hadFocus = false;
  let late = false;                                    // the microphone does not answer: say what to do and show the way back
  function patience(me) { setTimeout(() => { if (me === run && state === 'ask') { late = true; show(); } }, 5000); }
  let held = false;                                    // a step holds the button until its picture is ready, even if the language changes
  function lock(off, step = true) { const b = $('go'); if (step) held = off; off ||= (auto && !['idle', 'rec', 'done'].includes(state)) || (state === 'seen' && !cuts.length && !outside()) || (state === 'live' && !cuts.length); if (off && document.activeElement === b) hadFocus = true; b.disabled = off; if (!off && hadFocus) { hadFocus = false; b.focus({ preventScroll: true }); } }
  function ring(part) { $('ring').firstElementChild.style.strokeDashoffset = 302 * (1 - part); }
  function text(id, value) { if ($(id).textContent !== value) $(id).textContent = value; }

  function show(next, words = true) {
    const changed = next !== undefined && next !== state; if (next) state = next;
    body.dataset.state = state;
    const busy = ['ask', 'work'].includes(state), index = { idle: 0, ask: 0, rec: 0, mixed: 1, seen: 2, work: 2, cut: 3, done: 4, live: 2 }[state];
    [...$('rail').children].forEach((li, i) => { li.className = i < index ? 'done' : i === index ? 'now' : ''; i === index ? li.setAttribute('aria-current', 'step') : li.removeAttribute('aria-current'); });
    if (words) {
      if (changed) { $('say').classList.remove('swap'); void $('say').offsetWidth; $('say').classList.add('swap'); }
text('title', T.title[state]()); text('sub', T.sub[state]()); const f = T.formula[state]?.() || ''; if ($('formula').innerHTML !== f) $('formula').innerHTML = f; text('facts', T.facts[state]?.() || '');
    }
    text('label', T.label[state]()); const name = icon(); if (name && $('icon').dataset.name !== name) { $('icon').dataset.name = name; $('icon').innerHTML = ICON[name]; }
    if (next !== undefined) held = false; lock(busy || held, false); $('go').classList.toggle('busy', state === 'work' || (state === 'done' && where() !== null));
    $('restart').hidden = ['idle', 'rec', 'done'].includes(state) || (state === 'ask' && !late);
    $('compare').hidden = $('after').hidden = state !== 'done'; $('slow').hidden = $('upload').hidden = state !== 'idle'; $('live').hidden = state !== 'idle' || !Live.possible; if (state === 'idle' && gift) $('slow').hidden = $('live').hidden = true; $('listen').hidden = !(state === 'live' || (state === 'seen' && !auto && heard)); $('listen').setAttribute('aria-pressed', state === 'live' ? hearing : listening); text('listen', T.listen()); text('restart', T.restart()); $('setup').hidden = state !== 'idle' || !!gift;
    $('options').hidden = state !== 'idle'; $('sample').hidden = !((state === 'idle' && !gift) || (state === 'seen' && !heard)); text('sample', T.sample());
    document.querySelector('.switch').hidden = $('model').hidden = state !== 'idle';
    const blocked = state === 'idle' && sealed && !gift; $('gate').hidden = !blocked; $('go').hidden = blocked; if (blocked) $('slow').hidden = $('live').hidden = $('setup').hidden = true; $('save').hidden = framed; $('edit').hidden = !!big; text('save', T.save()); paper(); document.querySelector('.switch').style.visibility = gift ? 'hidden' : '';
    for (const b of document.querySelectorAll('[data-noise]')) b.setAttribute('aria-pressed', b.dataset.noise === kind);
    for (const b of document.querySelectorAll('[data-side]')) b.setAttribute('aria-pressed', b.dataset.side === side);
    $('level').style.visibility = now() === 'none' ? 'hidden' : ''; $('deep').checked = outside(); $('deep').disabled = now() === 'none';
    $('hear').classList.toggle('on', Sound.noiseOn()); $('hear').setAttribute('aria-label', T.hear());
    $('volume').style.setProperty('--v', ($('volume').value - 5) / .95 + '%');
    Stage.canvas.style.cursor = state === 'live' || (state === 'seen' && heard && !auto) ? 'pointer' : state === 'done' ? 'col-resize' : '';
  }

  /* ---------- the model loads quietly; say how far it is ---------- */
  function modelText() { text('model', !outside() || VoiceModel.ready ? '' : T.model()); }
  let failed = false;
  function loadModel() {
    if (!outside() || VoiceModel.ready) return modelText(); failed = false;
    const timer = setInterval(modelText, 250); VoiceModel.load().catch(e => { console.warn(e); failed = true; }).finally(() => { clearInterval(timer); modelText(); });
  }

  /* a long recording is played from its file, not from the memory. Sound.play is only for sounds under 5 minutes */
  let tape = null;                                     // { before, after: <audio>, on, seconds, blob, name }
  const where = () => tape ? tape.on ? Math.min(1, tape.on.currentTime / tape.seconds) : null : Sound.position();
  const quietNow = () => { if (tape) { tape.on?.pause(); tape.on = null; } Sound.stop(); };
  function roll(from, ended) { const a = tape[side], me = tape; tape.on?.pause(); tape.on = a; a.currentTime = from * tape.seconds; a.onended = () => { if (me.on === a) { me.on = null; ended(); } }; a.play().catch(e => { if (e.name !== 'AbortError' && me.on === a) { me.on = null; show(); } }); }
  function eject() { if (tape) { quietNow(); for (const a of [tape.before, tape.after]) { URL.revokeObjectURL(a.src); a.removeAttribute('src'); a.load(); } tape = null; } }

  /* ---------- the steps ---------- */
  function reset() {
    run++; late = false; Sound.finish(); Live.stop(); cutting = hearing = squeal = looking = false; tear(); eject(); source = null; big = gift = null; awake?.release?.().catch(() => {}); awake = null; Sound.stop(); Sound.stopNoise(); before = after = X = job = null; at = 0; side = 'after'; file = ''; long = 0; cuts = []; editing = 0; listening = false; quieter = 0; Fourier.fit(0); heard = true; cleanNote = ''; ring(0);
    Object.assign(D, { wave: null, waveTo: null, ghost: null, filled: 1, voice: null, voiceTo: null, noise: null, tones: [], play: null, idle: true, from: 0 });
    Stage.set({ view: 0, split: 0, fall: 0, swap: 0, tint: 0 }); show('idle'); Stage.idle();
  }

  const refused = e => { console.warn(e); return e?.name === 'NotFoundError' ? 'nomic' : (sealed ||= framed || (!!window.OFFLINE && location.protocol !== 'file:')) ? 'window' : 'blocked'; };
  async function record(alone = true) {
    reset(); problem = ''; auto = alone; const me = run; show('ask'); patience(me);
    try {
      before = await Sound.record({
        kind, volume: $('volume').value,
        onOpen() { if (me !== run) return Sound.finish(); D.idle = false; D.wave = new Array(Fourier.COUNT).fill(0); D.filled = 0; D.from = 0; D.seconds = 6; clock = 0; show('rec'); lock(true); text('title', T.title.ready()); text('label', T.label.ready()); },
        onProgress: (() => { let last = 0; return (data, got, seconds, rate) => {
          const t = performance.now(); if (t - last < 40 || got < 0 || me !== run) return;
          clock = seconds; if (!last) { text('title', T.title.rec()); lock(false); } last = t;
          text('label', T.label.rec()); text('sub', T.sub.rec());
          // the picture shows the last 6 seconds
          const long = 6 * rate, from = Math.max(0, got - long), p = Stage.peaks(data.subarray(from, from + long)); D.from = from / rate; D.filled = Math.min(1, got / long); D.wave = Stage.level(p, Math.max(.05, ...p)); Stage.draw();
        }; })(),
      });
    } catch (e) {
      if (me !== run) return;
problem = refused(e);
      auto = false; show('idle'); return;
    }
    if (me !== run) return;
    if (before.length < Sound.rate) { problem = 'short'; auto = false; before = null; show('idle'); Object.assign(D, { wave: null, filled: 1, idle: true }); Stage.idle(); return; }
    recorded();
  }
  /* ---------- a recording that the person already has ---------- */
  async function openFile(f) {
    if (!f) return; reset(); problem = ''; const me = run; file = f.name; show('ask');
    if (Long.possible) { const about = await Long.info(f); if (me !== run) return;     // long recordings and films go another way
      if (about?.silent) { file = ''; problem = 'badfile'; return show('idle'); }
      if (about && (about.seconds > Sound.MAX + 1 || about.video)) return whole(f, about, me); }
    try { await Sound.open(); const { sound, seconds } = await Sound.read(await f.arrayBuffer()); if (me !== run) return;
      if (seconds < 1) throw Error('short');
      if (seconds > Sound.MAX + 1) long = seconds;
      before = Sound.fade(sound);
    } catch (e) { if (me !== run) return; file = ''; problem = e?.message === 'short' ? 'shortfile' : 'badfile'; show('idle'); return; }
    auto = true; loadModel(); recorded();
  }
  /* ---------- a lecture, or a film: js/long.js cleans it part by part ---------- */
  let awake = null;
  async function whole(f, about, me) {
    big = { seconds: about.seconds, film: !!about.video }; job = { progress: 0, start: performance.now() }; const mine = job, N = Fourier.COUNT, tall = new Array(N).fill(0), low = new Array(N).fill(0); let top = .05;
    navigator.wakeLock?.request('screen').then(w => me === run ? awake = w : w.release()).catch(() => {});       // the phone must not fall asleep
    Object.assign(D, { idle: false, wave: low, ghost: tall, filled: 1, from: 0, seconds: about.seconds, voice: null }); Object.assign(Stage.now, { view: 0, split: 0, fall: 0, swap: 0, tint: 1 }); show('work'); Stage.draw();
    const timer = setInterval(() => { if (me !== run) return clearInterval(timer); ring(mine.progress); text('sub', T.sub.work()); text('label', T.label.work()); }, 100), raw = [new Array(N).fill(0), new Array(N).fill(0)];
    const options = { alive: () => me === run, onProgress: p => mine.progress = p, onPart(a, b, peak) {
      if (me !== run) return; const m = peak[0].length; for (const s of [0, 1]) for (let i = Math.floor(a * N); i < Math.min(N, Math.ceil(b * N)); i++) { let v = 0; for (let k = Math.floor(i * m / N); k < (i + 1) * m / N; k++) v = Math.max(v, peak[s][k] || 0); raw[s][i] = v; }
      top = Math.max(top, ...raw[0]); D.ghost = waves.before = Stage.level(raw[0], top); D.wave = waves.after = Stage.level(raw[1], top); Stage.draw(); } };
    let r; try { r = await (about.video ? Long.film(f, about, options) : Long.clean(f, about, options)); } catch (e) { console.warn(e); if (me === run) { reset(); problem = 'badfile'; show('idle'); } return; } finally { clearInterval(timer); setTimeout(() => { if (state !== 'work') Long.stop(); }, 1000); }
    if (!r || me !== run) return; awake?.release?.().catch(() => {}); awake = null;
    const blob = r.film || r.mp3, media = b => { const a = document.createElement('audio'); a.preload = 'auto'; a.src = URL.createObjectURL(b); return a; }; took = (performance.now() - mine.start) / 1000; quieter = r.quieter; over = r.over; far = r.level < -62; at = 0; side = 'after';
    source = { f, about };
    tape = { before: media(f), after: media(blob), on: null, seconds: about.seconds, blob, name: file.replace(/\.[^.]+$/, '') + ' clean.' + (r.kind || 'mp3') }; D.ghost = null; ring(0); show('done'); Stage.draw();
  }
  async function sample() {
    reset(); problem = ''; auto = false; const me = run; await Sound.open();
    const packed = window.OFFLINE?.['assets/sample-voice.mp3'];
    let bytes; try { bytes = packed ? Uint8Array.from(atob(packed), c => c.charCodeAt(0)).buffer : await (await fetch('assets/sample-voice.mp3')).arrayBuffer(); }
    catch { if (me === run) { problem = 'server'; show('idle'); } return; }
    const { sound } = await Sound.read(bytes); if (me !== run) return;
    before = sound; addNoise();
  }
  function addNoise() {                                // mix by computer: the noise gets the same power as the voice
    const any = 2 * Math.PI * (600 + 1700 * Math.random()) / Sound.rate;   // Real noise: a whistle that the page does not know
    const n = now() === 'none' ? before.map((_, i) => Math.sin(any * i)) : Noise.samples(kind, before.length / Sound.rate, Sound.rate); let power = 0; for (const v of before) power += v * v;
    const a = Math.sqrt(2 * power / before.length) || .05; before = Sound.fade(before.map((v, i) => v + a * n[i])); recorded();
  }

  function recorded() {
    const me = ++run, { tones } = noise(); D.idle = false; D.filled = 1; D.from = 0; D.seconds = before.length / Sound.rate;
    const p = Stage.peaks(before); waves.max = Math.max(...p); waves.before = D.wave = Stage.level(p, waves.max); D.voice = null;
    Stage.set({ view: 0, split: 0, fall: 0, swap: 0, tint: 0 }); show('mixed'); ring(0);
    (async () => {                                     // work ahead while the person looks at the wave
      await new Promise(r => setTimeout(r, 60)); if (me !== run) return;
      const strong = VoiceModel.loud(before), seen = await VoiceModel.look(before, tones, () => me === run); if (!seen) return; X = seen.X; weak = VoiceModel.missing(X);
      cuts = seen.tones.map(t => ({ f: t.f, lo: t.f - t.width, hi: t.f + t.width })); tonesFound = cuts; Fourier.fit(Math.max(0, ...cuts.map(c => c.f)));
      began = performance.now(); heard = !tones.length || cuts.length > 0; mine = tones.length > 0 && cuts.every(c => tones.some(t => Math.abs(t - c.f) < 6)); prepare(); ready(); const s = await strong; if (me === run) loud.before = s;
    })().catch(e => broken(me, e));
    found = new Promise(r => ready = r);
    if (auto) walk(me);
  }
  function broken(me, e) { console.warn(e); if (me !== run) return; reset(); problem = 'failed'; show('idle'); }   // never leave the person waiting
  let found = null, ready = null;
  const wait = ms => new Promise(r => setTimeout(r, ms)), bands = () => cuts.map(c => [c.lo, c.hi]);

  async function walk(me) {                            // Record and clean: the same steps, without presses
    for (const [step, pause] of [[transform, 700], [remove, 900], [goBack, 500]]) {
      await wait(pause); if (me !== run) return;
      await step(); if (me !== run) return;
      if (step === transform && !heard) { auto = false; show(); return; }
    }
    auto = false; show(); play();
  }

  /* delete the red bars and clean the rest; starts again when the person changes a bar */
  function prepare() {
    const me = run, mine = job = { progress: 0 }, alive = () => me === run && mine === job;
    mine.promise = (async () => {
      await wait(editing ? 350 : 0); if (!alive()) return null;
      mine.start = performance.now(); let note = false, r;
      const go = voice => VoiceModel.clean(before, bands(), { voice, cut: weak }, alive, q => mine.progress = q);
      try { r = await go(outside()); } catch (e) { if (!outside()) throw e; console.warn(e); note = true; r = await go(false); }
      if (!r) return null; Sound.fade(r.sound); mine.removed = r.removed;
      const Y = (await VoiceModel.look(r.sound, null, alive))?.X; if (!Y) return null;
      const strong = await VoiceModel.loud(r.sound, VoiceModel.tone(Y)); mine.took = (performance.now() - (editing ? mine.start : began)) / 1000;
      return alive() ? { sound: r.sound, strong, note, Y } : null;
    })();
    mine.promise.catch(() => {});                      // remove() gives the message
  }

  /* send the bars to the picture */
  function paint() {
    const b = Fourier.bars(X, bands(), D.scale);
    Object.assign(D, { scale: b.scale, voice: b.rest, voiceTo: null, noise: b.all.map((v, i) => v - b.rest[i]), tones: cuts.map(c => c.f), label: cuts.length ? T.bar() : '', cut: cuts.length ? T.gone() : '' });
  }

  async function transform() {
    const me = run; lock(true); let slow = setTimeout(() => { if (me === run) { looking = true; show(); lock(true); } }, 200); await found; clearTimeout(slow); looking = false; if (me !== run) return;
    D.scale = 0; paint(); show('seen'); lock(true); await Stage.set({ view: 1, split: cuts.length ? 1 : 0 }, 1500); if (me === run) lock(false);
  }

  /* mark a bar in red, or bring it back; the sound changes at once */
  function toggle(i) {
    const f = Fourier.LOW + i * Fourier.STEP, half = Fourier.STEP / 2, hit = cuts.filter(c => Math.abs(c.f - f) <= half + .01);
    cuts = hit.length ? cuts.filter(c => !hit.includes(c)) : [...cuts, tonesFound.find(c => Math.abs(c.f - f) <= half + .01) || { f, lo: f - half, hi: f + half, own: true }].sort((a, b) => a.f - b.f);
    editing++; Stage.now.split = 1; paint(); Stage.draw(); prepare(); show('seen'); if (listening) hearEdit();
  }
  let turn = 0;
  /* while you edit, a long sound repeats its loudest 8 seconds */
  function excerpt() {
    const n = 8 * Sound.rate; if (before.length <= 1.4 * n) return before; let best = 0, from = 0;
    for (let s = 0; s + n <= before.length; s += n >> 1) { let p = 0; for (let i = s; i < s + n; i += 7) p += before[i] ** 2; if (p > best) { best = p; from = s; } }
    return before.slice(from, from + n);
  }
  /* how long the neural network still needs */
  function left() {
    const p = job?.progress || 0, t = job?.start ? (performance.now() - job.start) / 1000 : 0, s = p > .03 && t > 1 ? t * (1 - p) / p : 0;
return s;
  }
  async function hearEdit() {
    const me = run, mine = ++turn; await wait(20); if (me !== run || mine !== turn) return;     // let the picture change first
    const part = excerpt(), sound = await VoiceModel.loud(Sound.fade((await VoiceModel.clean(part, bands(), { voice: false })).sound));
    if (me !== run || mine !== turn || !listening || state !== 'seen') return;
    const from = Sound.position() || 0, again = start => Sound.play(sound, start, () => { if (listening && state === 'seen' && mine === turn) again(0); }); again(from < .98 ? from : 0);
  }

  async function remove() {
    const me = run; if (listening) { listening = false; Sound.stop(); } Stage.hover(-1); show('work'); const mine = job;
    const timer = setInterval(() => { if (me !== run) return clearInterval(timer); ring(mine.progress); text('sub', T.sub.work()); text('label', T.label.work()); }, 80);
    let result; try { result = await mine.promise; } catch (e) { clearInterval(timer); return broken(me, e); } clearInterval(timer); if (me !== run || !result) return;
    after = result.sound; loud.after = result.strong; cleanNote = result.note; removed = job.removed; far = Loudness.level(after, Sound.rate) < -62; quieter = Loudness.quiet(before, Sound.rate) - Loudness.quiet(after, Sound.rate);
over = [before, after].map(a => Loudness.level(a, Sound.rate) - Loudness.quiet(a, Sound.rate));
    took = job.took; D.voiceTo = Fourier.bars(result.Y, [], D.scale).all.map((v, i) => Math.min(v, D.voice[i] + D.noise[i]));
    const p = Stage.peaks(after); waves.after = Stage.level(p, waves.max);
    show('cut'); ring(0); lock(true); if (!cuts.length) await Stage.set({ split: 1 }, 700); if (me !== run) return;
    await Stage.set({ fall: 1 }, 1400); if (me !== run) return;
    Object.assign(D, { voice: D.voiceTo, voiceTo: null, noise: new Array(Fourier.COUNT).fill(0) }); Stage.now.tint = 1; lock(false);
  }

  async function goBack() { const me = run; D.wave = waves.after; D.play = null; side = 'after'; show('done'); lock(true); await Stage.set({ view: 0 }, 1500); if (me === run) lock(false); }

  /* ---------- live: the bars move while you speak ---------- */
  async function live() {
    reset(); problem = ''; const me = run, count = new Map(), dropped = []; let calm = null, top = 0; show('ask'); patience(me);
    const send = () => { Live.setBands(cutting ? bands() : []); if (X) paint2(X); };
    const paint2 = Y => {                              // one picture. The short window makes every tone a little wider
      X = Y; const wide = cuts.map(c => [c.lo - 16, c.hi + 16]), raw = Fourier.bars(Y, wide); top = Math.max(raw.scale, top * .985, .4); const b = Fourier.bars(Y, wide, top), all = b.all.map((v, i) => Math.min(1, Math.max(v, calm ? calm[i] * .82 : 0))); calm = all;
      const rest = b.rest.map((v, i) => b.all[i] ? all[i] * v / b.all[i] : 0); Object.assign(D, { voice: rest, voiceTo: null, noise: all.map((v, i) => v - rest[i]), tones: cuts.map(c => c.f), label: cuts.length ? T.bar() : '', cut: cuts.length ? T.gone() : '' }); Stage.draw();
    };
    try {
      const ok = await Live.start({
        onBars: Y => { if (me === run && state === 'live') paint2(Y); },
        onTones(list) {                                // the same whistle two times: it is real
          if (state !== 'live') return; const t = performance.now(); let changed = false;
          for (const [f, c] of count) if (t - c.t > 4000) { count.delete(f); const n = cuts.length; cuts = cuts.filter(q => q.own || Math.abs(q.f - f) > 12); changed ||= n !== cuts.length; }
          for (const { f } of list) { const old = [...count.keys()].find(q => Math.abs(q - f) < 12), c = old ? count.get(old) : { n: 0 }; c.n++; c.t = t; count.set(old || f, c);
            if (c.n === 2 && cuts.length < 6 && !cuts.some(q => Math.abs(q.f - f) < 20) && !dropped.some(q => Math.abs(q - f) < 20)) { cuts = [...cuts, { f, lo: f - 10, hi: f + 10 }].sort((a, b) => a.f - b.f); changed = true; } }
          if (changed) { Fourier.fit(Math.max(0, ...cuts.map(q => q.f))); calm = null; if (!cuts.length) { cutting = false; Stage.now.fall = 0; } send(); show(); }
        },
        onSqueal() { hearing = false; squeal = true; show(); },
        onEnd: reset,
      });
      if (!ok || me !== run) return;
    } catch (e) { if (me !== run) return; reset(); problem = refused(e); show('idle'); return; }
    D.idle = false; D.voice = D.noise = new Array(Fourier.COUNT).fill(0); D.wave = D.voice; D.tones = []; Object.assign(Stage.now, { view: 1, split: 1, fall: 0 }); show('live');
    liveTap = i => {
      const f = Fourier.LOW + i * Fourier.STEP, half = Fourier.STEP / 2 + .01, hit = cuts.filter(c => Math.abs(c.f - f) <= half);
      if (hit.length) { cuts = cuts.filter(c => !hit.includes(c)); dropped.push(...hit.map(c => c.f)); } else { cuts = [...cuts, { f, lo: f - 10, hi: f + 10, own: true }].sort((a, b) => a.f - b.f); for (let k = dropped.length; k--;) if (Math.abs(dropped[k] - f) < 20) dropped.splice(k, 1); }
      if (!cuts.length) { cutting = false; Stage.now.fall = 0; } send(); show();
    };
    liveCut = async () => { cutting = !cutting; Live.setBands(cutting ? bands() : []); show(); Stage.set({ fall: cutting ? 1 : 0 }, 700); };
  }
  let liveTap = null, liveCut = null;

  /* ---------- the text of the recording: js/scribe.js ---------- */
  let source = null;                                   // the file, when it is long; a short sound is in the memory (before)
  const P = { state: 'new', part: 0, left: 0, all: [], kind: 'fast', used: '', run: 0 }; try { if (localStorage.getItem('fourier-kind') === 'exact') P.kind = 'exact'; } catch {}
  function tear() { P.run++; if (P.state !== 'new') { if (P.state !== 'done') Scribe.stop(); Object.assign(P, { state: 'new', part: 0, left: 0, all: [] }); $('paper-text').textContent = ''; } if ($('paper').open) $('paper').close(); }
  function paper() {
    const W = T.paper, on = state === 'done' && Scribe.possible; $('write').hidden = !on; if (!on) return; const has = P.all.length > 0, done = P.state === 'done';
    for (const [id, value] of [['write', W.open(P)], ['paper-title', W.title], ['paper-lead', W.lead(P)], ['paper-close', W.close], ['paper-go', W.go(P)], ['paper-copy', W.copy], ['paper-save', W.save], ['paper-srt', W.srt], ['paper-hint', W.hint]]) text(id, value); document.querySelector('#paper-words label').textContent = W.own; $('paper-own').placeholder = W.sample;
    const idle = !['load', 'ready', 'busy'].includes(P.state); $('paper-kind').hidden = !idle; $('paper-kind').setAttribute('aria-label', W.kinds.label); for (const b of $('paper-kind').children) { [b.children[0].textContent, b.children[1].textContent] = W.kinds[b.dataset.kind]; b.setAttribute('aria-checked', b.dataset.kind === P.kind); b.tabIndex = b.dataset.kind === P.kind ? 0 : -1; }
    $('paper-go').hidden = (done && P.used === P.kind) || ['load', 'ready'].includes(P.state); $('paper-copy').hidden = $('paper-save').hidden = !has; $('paper-srt').hidden = !done; $('paper-bar').firstElementChild.style.width = P.part * 100 + '%';
  }
  const time = t => t >= 3600 ? `${Math.floor(t / 3600)}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}` : `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  function piece(i, p) {
    const box = $('paper-text'); let s = box.children[i]; const low = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    if (!s) { s = document.createElement('section'); const b = document.createElement('button'), t = document.createElement('p'); b.textContent = time(p.at); t.contentEditable = 'plaintext-only'; if (t.contentEditable !== 'plaintext-only') t.contentEditable = 'true'; t.spellcheck = false; t.oninput = () => { if (!P.all[i]) return; P.all[i].text = t.textContent; P.all[i].edited = true; };
      b.onclick = () => { at = p.at / (big ? big.seconds : before.length / Sound.rate); play(); }; s.append(b, t); box.append(s); }
    if (!P.all[i]?.edited) { if (p.raw !== undefined) P.all[i] = p; s.lastChild.textContent = p.text; } if (low) box.scrollTop = box.scrollHeight;
  }
  async function listen() {
    const me = ++P.run, live = () => me === P.run, seconds = big ? big.seconds : before.length / Sound.rate, src = source, wave = before; Object.assign(P, { state: 'load', part: 0, all: [] }); $('paper-text').textContent = ''; paper();
    let lock_ = null; navigator.wakeLock?.request('screen').then(w => live() ? lock_ = w : w.release()).catch(() => {});
    try {
      P.used = P.kind; await Scribe.load(P.kind, p => { if (live()) { P.part = p; if (p >= 1) { P.state = 'ready'; } paper(); } }); if (!live()) return;
      const small = src ? null : await Sound.resample(wave, Sound.rate, 16000), start = performance.now(); Object.assign(P, { state: 'busy', part: 0, left: 0 }); paper();
      const all = await Scribe.write((a, b) => src ? Long.speech(src.f, src.about, a, b) : small.slice(a * 16000, b * 16000), seconds, { alive: live, onPiece: (i, p) => { if (live()) piece(i, p); }, onLive: piece, onProgress(q) { if (!live()) return; P.part = q; P.left = (performance.now() - start) / 1000 * (1 - q) / q; paper(); } });
      if (!all || !live()) return; P.state = 'done'; P.part = 1; paper();
    } catch (e) { console.warn(e); if (live()) { P.state = e.card ? 'card' : 'bad'; P.part = 0; Scribe.stop(); paper(); } } finally { lock_?.release().catch(() => {}); if (src && live()) Long.stop(); }
  }
  /* words that the person typed: put them into the text that is already there */
  let later = 0; const own = $('paper-own'); try { own.value = localStorage.getItem('fourier-own') || ''; } catch {} Terms.own(own.value);
  own.oninput = () => { clearTimeout(later); later = setTimeout(() => { Terms.own(own.value); try { localStorage.setItem('fourier-own', own.value); } catch {} P.all.forEach((p, i) => { if (!p.edited) piece(i, { ...p, text: Terms.fix(p.raw) }); }); }, 300); };
  const script = () => P.all.map(p => `[${time(p.at)}] ${p.text}`).join('\n\n'), base = () => (file || 'recording').replace(/\.[^.]+$/, '');
  const hand = (value, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + value], { type: 'text/plain;charset=utf-8' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  $('write').onclick = () => { paper(); $('paper').showModal(); };
  const pick = kind => { P.kind = kind; try { localStorage.setItem('fourier-kind', kind); } catch {} paper(); };
  for (const b of $('paper-kind').children) { b.onclick = () => pick(b.dataset.kind); b.onkeydown = e => { if (!/^Arrow/.test(e.key)) return; e.preventDefault(); pick(P.kind === 'fast' ? 'exact' : 'fast'); document.querySelector('#paper-kind [aria-checked=true]').focus(); }; }
  $('paper-close').onclick = () => $('paper').close(); $('paper').onclick = e => { if (e.target === $('paper')) $('paper').close(); };
  $('paper-go').onclick = () => { if (P.state === 'busy') { P.run++; Scribe.stop(); P.state = P.all.length ? 'done' : 'new'; paper(); } else listen(); };
  $('paper-copy').onclick = async () => { const ok = await copy(script()); text('paper-copy', ok ? T.paper.copied : T.paper.copy); setTimeout(paper, 2000); };
  $('paper-save').onclick = () => hand(script(), base() + '.txt'); $('paper-srt').onclick = () => hand(Scribe.subtitles(P.all), base() + '.srt');

  /* ---------- before and after ---------- */
  function tick() { const p = where(); if (p !== null) { at = p; D.play = p; ring(p); if (Stage.now.swap === 0) Stage.draw(); requestAnimationFrame(tick); } else ticking = false; }
  function play() { listening = false; if (at > .9995 || (!tape && at > .985)) at = 0; const ended = () => { at = 0; D.play = null; ring(0); Stage.draw(); show(); }; tape ? roll(at, ended) : Sound.play(loud[side], at, ended); show(); if (!ticking) { ticking = true; tick(); } }
  async function choose(next) {
    if (next === side) return; const playing = where() !== null; if (playing) at = where(); side = next; if (playing) play(); show();
    D.wave = waves[next === 'before' ? 'after' : 'before']; D.waveTo = waves[next]; Stage.now.swap = 0;
    const me = run; await Stage.set({ swap: 1, tint: next === 'after' ? 1 : 0 }, 450); if (me === run && side === next) { D.wave = waves[next]; D.waveTo = null; Stage.now.swap = 0; Stage.draw(); }
  }

  /* ---------- buttons, taps and keys ---------- */
  const main = { idle: () => gift ? openFile(gift) : record(true), rec: () => Sound.finish(), mixed: transform, seen: remove, cut: goBack, live: () => liveCut(), done() { if (where() !== null) { at = where(); quietNow(); show(); } else play(); } };
  $('go').onclick = () => main[state]?.();
  $('sample').onclick = () => state === 'seen' ? addNoise() : sample();
  $('restart').onclick = $('again').onclick = reset;
  $('upload').onclick = () => { Sound.open().catch(() => {}); $('file').click(); };
  $('file').onchange = () => { const f = $('file').files[0]; openFile(f); $('file').value = ''; };
  addEventListener('dragover', e => { e.preventDefault(); body.classList.toggle('drop', state === 'idle' || state === 'done'); });
  addEventListener('dragleave', e => { if (!e.relatedTarget) body.classList.remove('drop'); });
  addEventListener('drop', e => { e.preventDefault(); body.classList.remove('drop'); if (state === 'idle' || state === 'done') openFile(e.dataTransfer.files[0]); });
  $('slow').onclick = () => record(false);
  $('live').onclick = live;
  $('lang').onclick = () => { speak(lang === 'en' ? 'ar' : 'en'); keep(); };
  $('listen').onclick = () => { if (state === 'live') { hearing = !hearing; squeal = false; Live.hear(hearing); return show(); } listening = !listening; listening ? hearEdit() : Sound.stop(); show(undefined, false); };
  $('edit').onclick = async () => {                      // from the result back to the bars
    const me = run; Sound.stop(); at = 0; auto = false; editing++; Object.assign(D, { play: null, wave: waves.before, waveTo: null }); Stage.set({ fall: 0, tint: 0, swap: 0, view: 0, split: 1 }); paint(); ring(0); show('seen'); lock(true); await Stage.set({ view: 1 }, 900); if (me === run) lock(false);
  };
  $('save').onclick = async () => {
    const sound = tape ? tape.blob : Sound.wav(loud.after), name = tape ? tape.name : (file ? file.replace(/\.[^.]+$/, '') + ' clean' : 'clean-voice') + '.wav';
    if (navigator.standalone === true) {                  // the installed app on an iPhone has no download list: use the Share window (Files, WhatsApp ...)
      const files = [new File([sound], name, { type: sound.type })];
      if (navigator.canShare?.({ files })) try { return await navigator.share({ files }); } catch (e) { if (e.name === 'AbortError') return; console.warn(e); }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(sound); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  for (const b of document.querySelectorAll('[data-noise]')) b.onclick = () => { kind = b.dataset.noise; problem = ''; keep(); Sound.stopNoise(); show(); loadModel(); };
  /* tap = switch and play. Hold Before = hear the noisy sound only while the finger is down. */
  for (const b of document.querySelectorAll('[data-side]')) {
    let since = 0;
    const press = () => { if ($('go').disabled) return; choose(b.dataset.side); if (where() === null) play(); };
    b.onpointerdown = e => { if (e.button) return; since = performance.now(); try { b.setPointerCapture(e.pointerId); } catch {} press(); };
    b.onpointerup = b.onpointercancel = () => { if (since && performance.now() - since > 450 && b.dataset.side === 'before') choose('after'); since = 0; };
    b.onclick = e => { if (!e.detail) press(); };          // keyboard
    b.oncontextmenu = e => e.preventDefault();
  }
  async function copy(link) {
    try { await navigator.clipboard.writeText(link); return true; } catch {}
    const box = document.createElement('textarea'); box.value = link; box.readOnly = true; box.style.cssText = 'position:fixed;top:0;opacity:0;font-size:16px'; ([...document.querySelectorAll('dialog')].find(d => d.open) || body).append(box); box.select(); box.setSelectionRange(0, 99);
    try { return document.execCommand('copy'); } catch { return false; } finally { box.remove(); }
  }
  $('copy').onclick = async () => { const link = $('open').href, ok = await copy(link); text('copy', ok ? T.still.copied : link); setTimeout(() => text('copy', T.still.copy), ok ? 2500 : 9000); };
  $('deep').onchange = () => { deep = $('deep').checked; keep(); show(); loadModel(); };
  $('volume').oninput = () => { Sound.setVolume($('volume').value); keep(); show(undefined, false); };
  $('hear').onclick = async () => { await Sound.open(); if (Sound.noiseOn()) Sound.stopNoise(); else Sound.startNoise(kind, 8, $('volume').value, () => show(undefined, false)); show(undefined, false); };
  Stage.canvas.onpointermove = e => Stage.hover((state === 'live' || (state === 'seen' && heard && !auto)) && e.pointerType !== 'touch' ? Stage.which(e) : -1);
  Stage.canvas.onpointerleave = () => Stage.hover(-1);
  Stage.canvas.onclick = e => {
    if (state === 'live') liveTap(Stage.which(e));
    if (state === 'seen' && heard && !auto && Stage.now.view === 1) toggle(Stage.which(e));
    if (state === 'done' && !$('go').disabled) { at = Stage.at(e); D.play = at; if (where() !== null) play(); else Stage.draw(); }
  };
  addEventListener('keydown', e => {
    if (e.target.closest('button,input,a')) return;
    if (e.code === 'Space' && !$('go').disabled) { e.preventDefault(); $('go').click(); }
    if (state === 'done' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) choose(side === 'before' ? 'after' : 'before');
  });

  /* works without internet, and can be installed like an app */
  if ('serviceWorker' in navigator && location.protocol !== 'file:' && !framed && !window.OFFLINE) navigator.serviceWorker.register('sw.js').catch(e => console.warn(e));
  /* Android and laptops: the browser gives us its own install window (beforeinstallprompt).
     iPhone and iPad have no such window, so a sheet shows the three things to press. */
  const UA = navigator.userAgent, apple = /iPhone|iPad|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), android = /Android/.test(UA);
  const app = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches, inside = /FBAN|FBAV|Instagram|Snapchat|musical_ly|Line\/|; wv\)/.test(UA) || (apple && !/Safari\//.test(UA));
  const PICTURES = { share: '<path d="M12 15V3M8 6.6 12 3l4 3.6M7 10H5.5v11h13V10H17"/>', add: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M12 8v8M8 12h8"/>', check: '<path d="m5 12.5 4.6 4.6L19 7.5"/>', dots: '<path d="M12 5v.01M12 12v.01M12 19v.01" stroke-width="3.4"/>', copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="3"/><path d="M5 15.5A2 2 0 0 1 3.5 13.6V6a2.5 2.5 0 0 1 2.5-2.500h7.600a2 2 0 0 1 1.900 1.500"/>', open: '<circle cx="12" cy="12" r="9"/><path d="m15.500 8.500-2 5-5 2 2-5z"/>' };
  let offer = null; const can = !app && !framed && !window.OFFLINE && location.protocol !== 'file:', home = $('home');
  function steps() {
    const H = T.home, list = H[inside ? 'inside' : apple ? (/CriOS|EdgiOS|FxiOS/.test(UA) ? 'iosChrome' : 'safari') : 'android'];
    $('home-title').textContent = H.title; $('home-lead').textContent = H.lead; $('home-now').textContent = H.now; $('home-copy').textContent = H.copy; $('home-close').textContent = H.close;
    $('home-steps').innerHTML = list.map(([p, b, s]) => `<li><svg viewBox="0 0 24 24" aria-hidden="true">${PICTURES[p]}</svg><div><b>${b}</b>${s && `<small>${s}</small>`}</div></li>`).join('');
    $('home-copy').hidden = !inside; $('home-now').hidden = !offer; home.showModal ? home.showModal() : home.setAttribute('open', '');
  }
  const shut = () => home.close ? home.close() : home.removeAttribute('open');
  const ask = async () => { const window = offer; offer = null; $('home-now').hidden = true; await window.prompt(); const { outcome } = await window.userChoice; if (outcome === 'accepted' || !(apple || android)) $('install').hidden = true; };
  $('install').hidden = !(can && (apple || android));
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); if (!can) return; offer = e; $('install').hidden = $('home-now').hidden = false; });
  addEventListener('appinstalled', () => { $('install').hidden = true; if (home.open) shut(); });
  navigator.getInstalledRelatedApps?.().then(all => { if (all.length) $('install').hidden = true; }).catch(() => {});   // already on this phone
  $('install').onclick = () => offer ? ask().catch(steps) : steps();
  $('home-now').onclick = () => { shut(); ask().catch(e => console.warn(e)); };
  $('home-close').onclick = shut; home.onclick = e => { if (e.target === home) shut(); };
  $('home-copy').onclick = async () => { $('home-copy').textContent = await copy($('open').href) ? T.home.copied : $('open').href; };

  /* a recording that WhatsApp or another app sent with Share (Android, installed app): sw.js keeps it for this moment */
  if (new URLSearchParams(location.search).has('shared')) (async () => {
    history.replaceState(null, '', location.pathname); const box = await caches.open('shared-file'), r = await box.match('file'); if (!r) return; await box.delete('file');
    const type = r.headers.get('content-type') || ''; gift = new File([await r.blob()], decodeURIComponent(r.headers.get('x-name') || 'recording'), { type }); if (state === 'idle') show();
  })().catch(e => console.warn(e));

  speak(lang); Stage.idle(); setTimeout(loadModel, 600);
}
