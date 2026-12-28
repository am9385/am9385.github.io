/* app.js: the steps, the words and the buttons.
   idle -> ask -> rec -> mixed -> seen -> (work) -> cut -> done
   auto = the page walks through these steps alone; otherwise the person presses the button at each step */
{
  const $ = id => document.getElementById(id), body = document.body, D = Stage.data;
  const SITE = 'https://am9385.github.io/fourier-next/', framed = self !== top;
  let state = 'idle', kind = 'whistle', deep = true, side = 'after', run = 0;
  let auto = false, cuts = [], tonesFound = [], editing = 0, listening = false, quieter = 0;            // cuts = the red bars: { f, lo, hi, own }
  let before = null, after = null, X = null, job = null, removed = 0, heard = true, far = false, problem = '', cleanNote = '', at = 0, ticking = false;
  const waves = { before: null, after: null }, loud = { before: null, after: null };   // loud = the versions that you hear

  try { const s = JSON.parse(localStorage.getItem('fourier') || '{}'); kind = Noise.KINDS[s.kind] ? s.kind : kind; deep = s.deep ?? deep; if (s.volume) $('volume').value = s.volume; } catch {}
  const keep = () => { try { localStorage.setItem('fourier', JSON.stringify({ kind, deep, volume: $('volume').value })); } catch {} };
  const noise = () => Noise.KINDS[kind], outside = () => kind === 'none' || deep;

  /* ---------- words ---------- */
  const TITLE = {
    idle: () => kind === 'none' ? 'Record your voice in a noisy room' : `Record your voice over ${kind === 'music' ? 'music' : 'a whistle'}`,
    ask: () => 'Allow the microphone', rec: () => 'Speak now',
    mixed: () => kind === 'none' ? 'Your voice and the noise are mixed' : `Your voice and the ${noise().word} are mixed`,
    seen: () => !heard ? `The microphone did not hear the ${noise().word}` : !cuts.length ? kind === 'none' && !editing ? 'The noise is hiding in the same bars' : 'No bar is marked' : editing ? `${cuts.length === 1 ? 'One bar is' : `${cuts.length} bars are`} marked in red` : kind === 'music' ? `The music is ${count(cuts.length)}` : cuts.length > 1 ? `The page found ${cuts.length} steady sounds` : kind === 'whistle' && Math.abs(cuts[0].f - 1000) < 3 ? 'The whistle is one bar' : `The page found a whistle at ${hertz(cuts[0].f)}`,
    work: () => 'Removing the noise', cut: () => cleanNote ? 'The red bars are deleted' : 'Only your voice is left',
    done: () => quieter >= 40 ? 'The noise is more than 40 dB quieter' : quieter >= 3 ? `The noise is ${Math.round(quieter)} dB quieter` : 'Listen to the difference',
  };
  const SUB = {
    idle: () => problem || (kind === 'none' ? 'Play any music near you, then speak for 5 seconds.' : `The ${noise().word} plays from your speaker while you speak for 5 seconds. Do not use headphones.`),
    ask: () => 'Your voice stays on this device.', rec: () => kind === 'none' ? 'Keep the music on.' : `The ${noise().word} is playing.`,
    mixed: () => 'In time, every bar holds both sounds. There is no place to cut.',
    seen: () => !heard ? 'Turn the volume up and record again, or let the computer add it.' : !cuts.length && kind === 'none' && !editing ? 'A small neural network decides how much of each bar is your voice.' : 'Tap any bar to mark it in red, or to bring it back.',
    work: () => VoiceModel.ready ? 'Looking at windows of 20 milliseconds.' : 'Loading the voice model. This happens only once.',
    cut: () => cleanNote || 'Add these waves together again to get a sound.', done: () => far ? 'Your voice was very quiet. Come closer to the microphone and record again.' : quieter >= 3 ? 'Measured between your words. Hold Before to compare.' : 'Hold Before to compare it with the clean sound.',
  };
  const E = s => `e<sup>${s}j2πft</sup>`;
  const FORMULA = { mixed: 'x(t)', seen: `X(f) = ∫ x(t) ${E('−')} dt`, work: `X(f) = ∫ x(t) ${E('−')} dt`, cut: () => !cuts.length ? 'X(f) × voice part, from 0 to 1' : `X(f) = 0 at ${cuts.length === 1 ? hertz(cuts[0].f) : cuts.length + ' frequencies'}`, done: `x(t) = ∫ X(f) ${E('')} df` };
  const num = n => Math.round(n).toLocaleString('en-US');
  const hertz = f => num(f) + ' Hz', count = n => n === 1 ? 'one bar' : `${['', '', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][n] || n} bars`;
  const FACTS = {
    mixed: () => `${num(before.length)} samples, ${num(Sound.rate)} every second`, seen: () => `one value every ${X.hz.toFixed(2)} Hz`, work: () => '',
    cut: () => !cuts.length ? 'for every frequency, every 20 ms' : `${num(removed)} values set to zero`, done: () => { const over = a => Loudness.level(a, Sound.rate) - Loudness.quiet(a, Sound.rate), say = d => d > 40 ? 'over 40 dB' : `${Math.max(0, Math.round(d))} dB`; return `voice above noise: ${say(over(before))} before, ${say(over(after))} after`; },
  };
  const LABEL = { idle: () => 'Record and clean', ask: () => 'Waiting', rec: () => 'Speak now', mixed: () => 'Transform', seen: () => cuts.length ? kind === 'whistle' && !editing && cuts.length === 1 ? 'Remove the whistle' : `Remove ${count(cuts.length)}` : outside() ? 'Remove the noise' : 'Mark a bar first', work: () => 'Working', cut: () => 'Go back to sound', done: () => Sound.position() !== null ? 'Pause' : 'Play' };
  const ICON = {
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>', bars: '<path d="M4 20V13M9 20V5M14 20v-9M19 20V9"/>',
    erase: '<path d="M4.5 7h15M9.5 7V4h5v3M6.5 7l1 13h9l1-13M10.3 11v5M13.7 11v5"/>', wave: '<path d="M2.5 12c2-8 4.5-8 6.3 0s4.4 8 6.4 0 4.3-8 6.3 0"/>',
    play: '<path d="M8.7 5.5l10.6 6.5-10.6 6.5z" fill="#fff"/>', pause: '<path d="M8.5 5v14M15.5 5v14" stroke-width="4"/>',
  };
  const icon = () => ({ idle: 'mic', ask: 'mic', rec: null, mixed: 'bars', seen: 'erase', work: 'erase', cut: 'wave', done: Sound.position() !== null ? 'pause' : 'play' })[state];

  /* switch the main button off or on, and give it the keyboard focus back */
  let hadFocus = false;
  function lock(off) { const b = $('go'); off ||= (auto && !['idle', 'done'].includes(state)) || (state === 'seen' && !cuts.length && !outside()); if (off && document.activeElement === b) hadFocus = true; b.disabled = off; if (!off && hadFocus) { hadFocus = false; b.focus({ preventScroll: true }); } }
  function ring(part) { $('ring').firstElementChild.style.strokeDashoffset = 302 * (1 - part); }
  function text(id, value) { if ($(id).textContent !== value) $(id).textContent = value; }

  function show(next, words = true) {
    const changed = next !== undefined && next !== state; if (next) state = next;
    body.dataset.state = state;
    const busy = ['ask', 'rec', 'work'].includes(state), index = { idle: 0, ask: 0, rec: 0, mixed: 1, seen: 2, work: 2, cut: 3, done: 4 }[state];
    [...$('rail').children].forEach((li, i) => { li.className = i < index ? 'done' : i === index ? 'now' : ''; i === index ? li.setAttribute('aria-current', 'step') : li.removeAttribute('aria-current'); });
    if (words) {
      if (changed) { $('say').classList.remove('swap'); void $('say').offsetWidth; $('say').classList.add('swap'); }
      text('title', TITLE[state]()); text('sub', SUB[state]());
      const f = FORMULA[state]; $('formula').innerHTML = f ? typeof f === 'function' ? f() : f : ''; text('facts', FACTS[state]?.() || '');
    }
    text('label', LABEL[state]()); const name = icon(); if (name && $('icon').dataset.name !== name) { $('icon').dataset.name = name; $('icon').innerHTML = ICON[name]; }
    if (state !== 'rec') { $('icon').style.display = ''; $('count')?.remove(); }
    lock(busy); $('go').classList.toggle('busy', ['rec', 'work'].includes(state) || (state === 'done' && Sound.position() !== null));
    $('restart').hidden = ['idle', 'ask', 'rec', 'done'].includes(state);
    $('compare').hidden = $('after').hidden = state !== 'done'; $('slow').hidden = state !== 'idle'; $('listen').hidden = state !== 'seen' || auto || !heard; $('listen').setAttribute('aria-pressed', listening); text('listen', listening ? 'Stop listening' : 'Listen while you edit'); $('setup').hidden = state !== 'idle';
    $('options').hidden = !(state === 'idle' || (state === 'seen' && !heard)); $('sample').textContent = state === 'seen' ? `Add the ${noise().word} by computer` : 'Use a sample voice';
    document.querySelector('.switch').hidden = $('model').hidden = state !== 'idle';
    $('open').hidden = !(state === 'idle' && problem && !location.href.startsWith(SITE)); $('save').hidden = framed; body.classList.toggle('problem', state === 'idle' && !!problem);
    for (const b of document.querySelectorAll('[data-noise]')) b.setAttribute('aria-pressed', b.dataset.noise === kind);
    for (const b of document.querySelectorAll('[data-side]')) b.setAttribute('aria-pressed', b.dataset.side === side);
    $('level').style.visibility = kind === 'none' ? 'hidden' : ''; $('deep').checked = outside(); $('deep').disabled = kind === 'none';
    $('hear').classList.toggle('on', Sound.noiseOn()); $('hear').setAttribute('aria-label', Sound.noiseOn() ? 'Stop the noise' : 'Hear the noise');
    $('volume').style.setProperty('--v', ($('volume').value - 5) / .95 + '%');
    Stage.canvas.style.cursor = state === 'seen' && heard && !auto ? 'pointer' : state === 'done' ? 'col-resize' : '';
  }

  /* ---------- the model loads quietly; say how far it is ---------- */
  function modelText() { text('model', !outside() ? '' : VoiceModel.ready ? '' : failed ? 'Voice model could not load' : `Loading the voice model, ${Math.round(VoiceModel.progress * 100)}%`); }
  let failed = false;
  function loadModel() {
    if (!outside() || VoiceModel.ready) return modelText(); failed = false;
    const timer = setInterval(modelText, 250); VoiceModel.load().catch(e => { console.warn(e); failed = true; }).finally(() => { clearInterval(timer); modelText(); });
  }

  /* ---------- the steps ---------- */
  function reset() {
    run++; Sound.stop(); Sound.stopNoise(); before = after = X = job = null; at = 0; side = 'after'; cuts = []; editing = 0; listening = false; quieter = 0; Fourier.fit(0); heard = true; cleanNote = ''; ring(0);
    Object.assign(D, { wave: null, waveTo: null, filled: 1, voice: null, voiceTo: null, noise: null, tones: [], play: null, idle: true });
    Stage.set({ view: 0, split: 0, fall: 0, swap: 0, tint: 0 }); show('idle'); Stage.idle();
  }

  async function record(alone = true) {
    reset(); problem = ''; auto = alone; const me = run; show('ask');
    try {
      before = await Sound.record({
        kind, volume: $('volume').value,
        onOpen() { D.idle = false; D.wave = new Array(Fourier.COUNT).fill(0); D.filled = 0; D.seconds = Sound.size() / Sound.rate; $('icon').style.display = 'none'; $('disc').insertAdjacentHTML('beforeend', '<span id="count" style="position:relative;z-index:1;color:#fff"></span>'); show('rec'); text('title', 'Get ready'); },
        onProgress: (() => { let last = 0; return (data, part, left) => {
          const t = performance.now(); if (t - last < 40 && part < 1) return; last = t;
          text('title', part < 0 ? 'Get ready' : 'Speak now'); text('label', part < 0 ? 'Get ready' : 'Speak now'); if ($('count')) text('count', part < 0 ? '' : String(Math.max(1, left)));
          ring(Math.max(0, Math.min(1, part))); D.filled = Math.max(0, part); const p = Stage.peaks(data); D.wave = Stage.level(p, Math.max(.05, ...p)); Stage.draw();
        }; })(),
      });
    } catch (e) {
      if (me !== run) return;
      problem = e.name === 'NotFoundError' ? 'No microphone was found. Connect one, or use the sample voice.' : location.href.startsWith(SITE) ? 'The microphone is blocked. Allow it for this website in the browser settings, or use the sample voice.' : 'This window cannot use the microphone. Open the website in Safari or Chrome, or use the sample voice.';
      auto = false; show('idle'); return;
    }
    if (me === run) recorded();
  }
  async function sample() {
    reset(); problem = ''; auto = false; await Sound.open();
    const packed = window.OFFLINE?.['assets/sample-voice.mp3'];
    let bytes; try { bytes = packed ? Uint8Array.from(atob(packed), c => c.charCodeAt(0)).buffer : await (await fetch('assets/sample-voice.mp3')).arrayBuffer(); }
    catch { problem = 'The sample voice needs a local server. See README.md.'; show('idle'); return; }
    const voice = (await Sound.decode(bytes)).getChannelData(0); before = new Float32Array(Sound.size()); before.set(voice.subarray(0, before.length)); addNoise();
  }
  function addNoise() {                                // mix by computer: the noise gets the same power as the voice
    const any = 2 * Math.PI * (600 + 1700 * Math.random()) / Sound.rate;   // Real noise: a whistle that the page does not know
    const n = kind === 'none' ? before.map((_, i) => Math.sin(any * i)) : Noise.samples(kind, before.length / Sound.rate, Sound.rate); let power = 0; for (const v of before) power += v * v;
    const a = Math.sqrt(2 * power / before.length) || .05; before = Sound.fade(before.map((v, i) => v + a * n[i])); recorded();
  }

  function recorded() {
    const me = ++run, { tones } = noise(); D.idle = false; D.filled = 1; D.seconds = before.length / Sound.rate;
    const p = Stage.peaks(before); waves.max = Math.max(...p); waves.before = D.wave = Stage.level(p, waves.max); D.voice = null;
    Stage.set({ view: 0, split: 0, fall: 0, swap: 0, tint: 0 }); show('mixed'); ring(0);
    (async () => {                                     // work ahead while the person looks at the wave
      await new Promise(r => setTimeout(r, 60)); if (me !== run) return;
      loud.before = Loudness.strong(before, Sound.rate); X = Fourier.transform(before, Sound.rate);
      cuts = Fourier.findTones(X, before, Sound.rate, tones).map(t => ({ f: t.f, lo: t.f - t.width, hi: t.f + t.width })); tonesFound = cuts; Fourier.fit(Math.max(0, ...cuts.map(c => c.f)));
      heard = !tones.length || cuts.length > 0; prepare(); ready();
    })();
    found = new Promise(r => ready = r);
    if (auto) walk(me);
  }
  let found = null, ready = null;
  const wait = ms => new Promise(r => setTimeout(r, ms)), bands = () => cuts.map(c => [c.lo, c.hi]);

  async function walk(me) {                            // Record and clean: the same steps, without presses
    for (const [step, pause] of [[transform, 1100], [remove, 1300], [goBack, 900]]) {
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
      const cut = Fourier.removeBands(X, bands()); mine.removed = cut.removed; let sound = Fourier.goBack(cut), note = '';
      if (outside()) try { sound = await VoiceModel.clean(sound, Sound.rate, alive, q => mine.progress = q); if (!sound) return null; }
        catch (e) { console.warn(e); note = 'The outside sounds stayed, because the voice model could not load.'; }
      Sound.fade(sound); return { sound, strong: Loudness.strong(sound, Sound.rate), note };
    })();
  }

  /* send the bars to the picture */
  function paint() {
    const b = Fourier.bars(X, bands(), D.scale), own = cuts.filter(c => c.own).length, n = cuts.length;
    const name = n === 1 && !own ? `${kind === 'music' ? 'Music' : 'Whistle'}, ${hertz(cuts[0].f)}` : kind === 'music' && !own && n > 1 ? 'Music' : n === 1 ? hertz(cuts[0].f) : `${n} bars`;
    Object.assign(D, { scale: b.scale, voice: b.rest, voiceTo: null, noise: b.all.map((v, i) => v - b.rest[i]), tones: cuts.map(c => c.f), label: name, cut: `${n === 1 && !own ? kind === 'music' ? 'Music' : 'Whistle' : name} deleted` });
  }

  async function transform() {
    const me = run; await found; if (me !== run) return;
    D.scale = 0; paint(); show('seen'); lock(true); await Stage.set({ view: 1, split: cuts.length ? 1 : 0 }, 1500); if (me === run) lock(false);
  }

  /* mark a bar in red, or bring it back; the sound changes at once */
  function toggle(i) {
    const f = Fourier.LOW + i * Fourier.STEP, half = Fourier.STEP / 2, hit = cuts.filter(c => Math.abs(c.f - f) <= half + .01);
    cuts = hit.length ? cuts.filter(c => !hit.includes(c)) : [...cuts, tonesFound.find(c => Math.abs(c.f - f) <= half + .01) || { f, lo: f - half, hi: f + half, own: true }].sort((a, b) => a.f - b.f);
    editing++; Stage.now.split = 1; paint(); Stage.draw(); prepare(); show('seen'); if (listening) hearEdit();
  }
  let turn = 0;
  async function hearEdit() {
    const me = run, mine = ++turn; await wait(20);     // let the picture change first
    const sound = Loudness.strong(Sound.fade(Fourier.goBack(Fourier.removeBands(X, bands()))), Sound.rate);
    if (me !== run || mine !== turn || !listening || state !== 'seen') return;
    const from = Sound.position() || 0, again = start => Sound.play(sound, start, () => { if (listening && state === 'seen' && mine === turn) again(0); }); again(from < .98 ? from : 0);
  }

  async function remove() {
    const me = run; if (listening) { listening = false; Sound.stop(); } Stage.hover(-1); show('work');
    const timer = setInterval(() => { ring(job.progress); text('sub', SUB.work()); if (!VoiceModel.ready && outside() && !failed) text('label', `Loading ${Math.round(VoiceModel.progress * 100)}%`); else text('label', `${Math.round(job.progress * 100)}%`); }, 80);
    const result = await job.promise; clearInterval(timer); if (me !== run || !result) return;
    after = result.sound; loud.after = result.strong; cleanNote = result.note; removed = job.removed; far = Loudness.level(after, Sound.rate) < -62; quieter = Loudness.quiet(before, Sound.rate) - Loudness.quiet(after, Sound.rate);
    D.voiceTo = Fourier.bars(Fourier.transform(after, Sound.rate), [], D.scale).all.map((v, i) => Math.min(v, D.voice[i] + D.noise[i]));
    const p = Stage.peaks(after); waves.after = Stage.level(p, waves.max);
    show('cut'); ring(0); lock(true); if (!cuts.length) await Stage.set({ split: 1 }, 700); if (me !== run) return;
    await Stage.set({ fall: 1 }, 1400); if (me !== run) return;
    Object.assign(D, { voice: D.voiceTo, voiceTo: null, noise: new Array(Fourier.COUNT).fill(0) }); Stage.now.tint = 1; lock(false);
  }

  async function goBack() { const me = run; D.wave = waves.after; D.play = null; side = 'after'; show('done'); lock(true); await Stage.set({ view: 0 }, 1500); if (me === run) lock(false); }

  /* ---------- before and after ---------- */
  function tick() { const p = Sound.position(); if (p !== null) { at = p; D.play = p; ring(p); if (Stage.now.swap === 0) Stage.draw(); requestAnimationFrame(tick); } else ticking = false; }
  function play() { listening = false; if (at > .985) at = 0; Sound.play(loud[side], at, () => { at = 0; D.play = null; ring(0); Stage.draw(); show(); }); show(); if (!ticking) { ticking = true; tick(); } }
  async function choose(next) {
    if (next === side) return; const playing = Sound.position() !== null; if (playing) at = Sound.position(); side = next; if (playing) play(); show();
    D.wave = waves[next === 'before' ? 'after' : 'before']; D.waveTo = waves[next]; Stage.now.swap = 0;
    const me = run; await Stage.set({ swap: 1, tint: next === 'after' ? 1 : 0 }, 450); if (me === run && side === next) { D.wave = waves[next]; D.waveTo = null; Stage.now.swap = 0; Stage.draw(); }
  }

  /* ---------- buttons, taps and keys ---------- */
  const main = { idle: () => record(true), mixed: transform, seen: remove, cut: goBack, done() { if (Sound.position() !== null) { at = Sound.position(); Sound.stop(); show(); } else play(); } };
  $('go').onclick = () => main[state]?.();
  $('sample').onclick = () => state === 'seen' ? addNoise() : sample();
  $('restart').onclick = $('again').onclick = reset;
  $('slow').onclick = () => record(false);
  $('listen').onclick = () => { listening = !listening; listening ? hearEdit() : Sound.stop(); show(undefined, false); };
  $('edit').onclick = async () => {                      // from the result back to the bars
    const me = run; Sound.stop(); at = 0; auto = false; editing++; Object.assign(D, { play: null, wave: waves.before, waveTo: null }); Stage.set({ fall: 0, tint: 0, swap: 0, view: 0, split: 1 }); paint(); ring(0); show('seen'); lock(true); await Stage.set({ view: 1 }, 900); if (me === run) lock(false);
  };
  $('save').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(Sound.wav(loud.after)); a.download = 'clean-voice.wav'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  for (const b of document.querySelectorAll('[data-noise]')) b.onclick = () => { kind = b.dataset.noise; problem = ''; keep(); Sound.stopNoise(); show(); loadModel(); };
  /* tap = switch and play. Hold Before = hear the noisy sound only while the finger is down. */
  for (const b of document.querySelectorAll('[data-side]')) {
    let since = 0;
    const press = () => { if ($('go').disabled) return; choose(b.dataset.side); if (Sound.position() === null) play(); };
    b.onpointerdown = e => { if (e.button) return; since = performance.now(); try { b.setPointerCapture(e.pointerId); } catch {} press(); };
    b.onpointerup = b.onpointercancel = () => { if (since && performance.now() - since > 450 && b.dataset.side === 'before') choose('after'); since = 0; };
    b.onclick = e => { if (!e.detail) press(); };          // keyboard
    b.oncontextmenu = e => e.preventDefault();
  }
  $('deep').onchange = () => { deep = $('deep').checked; keep(); show(); loadModel(); };
  $('volume').oninput = () => { Sound.setVolume($('volume').value); keep(); show(undefined, false); };
  $('hear').onclick = async () => { await Sound.open(); if (Sound.noiseOn()) Sound.stopNoise(); else Sound.startNoise(kind, 8, $('volume').value, () => show(undefined, false)); show(undefined, false); };
  Stage.canvas.onpointermove = e => Stage.hover(state === 'seen' && heard && !auto && e.pointerType !== 'touch' ? Stage.which(e) : -1);
  Stage.canvas.onpointerleave = () => Stage.hover(-1);
  Stage.canvas.onclick = e => {
    if (state === 'seen' && heard && !auto && Stage.now.view === 1) toggle(Stage.which(e));
    if (state === 'done' && !$('go').disabled) { at = Stage.at(e); D.play = at; if (Sound.position() !== null) play(); else Stage.draw(); }
  };
  addEventListener('keydown', e => {
    if (e.target.closest('button,input,a')) return;
    if (e.code === 'Space' && !$('go').disabled) { e.preventDefault(); $('go').click(); }
    if (state === 'done' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) choose(side === 'before' ? 'after' : 'before');
  });

  show('idle'); Stage.idle(); setTimeout(loadModel, 600);
}
