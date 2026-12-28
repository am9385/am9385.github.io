/* app.js: the steps, the words and the buttons.
   idle -> ask -> rec -> mixed -> seen -> (work) -> cut -> done */
{
  const $ = id => document.getElementById(id), body = document.body, D = Stage.data;
  const SITE = 'https://am9385.github.io/fourier/', framed = self !== top;
  let state = 'idle', kind = 'whistle', deep = true, side = 'after', run = 0;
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
    seen: () => !heard ? `The microphone did not hear the ${noise().word}` : kind === 'none' ? 'The noise is hiding in the same bars' : kind === 'music' ? 'The music is five bars' : 'The whistle is one bar',
    work: () => 'Removing the noise', cut: () => cleanNote ? `The ${noise().word} is deleted` : 'Only your voice is left', done: () => 'Listen to the difference',
  };
  const SUB = {
    idle: () => problem || (kind === 'none' ? 'Play any music near you, then speak for 5 seconds.' : `The ${noise().word} plays from your speaker while you speak for 5 seconds. Do not use headphones.`),
    ask: () => 'Your voice stays on this device.', rec: () => kind === 'none' ? 'Keep the music on.' : `The ${noise().word} is playing.`,
    mixed: () => 'In time, every bar holds both sounds. There is no place to cut.',
    seen: () => !heard ? 'Turn the volume up and record again, or let the computer add it.' : kind === 'none' ? 'A small neural network decides how much of each bar is your voice.' : `Your voice is many small bars. Tap ${kind === 'music' ? 'a' : 'the'} red bar to delete it.`,
    work: () => VoiceModel.ready ? 'Looking at windows of 20 milliseconds.' : 'Loading the voice model. This happens only once.',
    cut: () => cleanNote || 'Add these waves together again to get a sound.', done: () => far ? 'Your voice was very quiet. Come closer to the microphone and record again.' : 'Press play, then switch between Before and After.',
  };
  const E = s => `e<sup>${s}j2πft</sup>`;
  const FORMULA = { mixed: 'x(t)', seen: `X(f) = ∫ x(t) ${E('−')} dt`, work: `X(f) = ∫ x(t) ${E('−')} dt`, cut: () => kind === 'none' ? 'X(f) × voice part, from 0 to 1' : `X(f) = 0 ${kind === 'music' ? 'at 5 notes' : 'at 1,000 Hz'}`, done: `x(t) = ∫ X(f) ${E('')} df` };
  const num = n => Math.round(n).toLocaleString('en-US');
  const FACTS = {
    mixed: () => `${num(before.length)} samples, ${num(Sound.rate)} every second`, seen: () => `one value every ${X.hz.toFixed(2)} Hz`, work: () => '',
    cut: () => kind === 'none' ? 'for every frequency, every 20 ms' : `${num(removed)} values set to zero`, done: () => 'the sum of the waves that we kept',
  };
  const LABEL = { idle: () => 'Record', ask: () => 'Waiting', rec: () => 'Speak now', mixed: () => 'Transform', seen: () => `Remove the ${noise().word}`, work: () => 'Working', cut: () => 'Go back to sound', done: () => Sound.position() !== null ? 'Pause' : 'Play' };
  const ICON = {
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>', bars: '<path d="M4 20V13M9 20V5M14 20v-9M19 20V9"/>',
    erase: '<path d="M4.5 7h15M9.5 7V4h5v3M6.5 7l1 13h9l1-13M10.3 11v5M13.7 11v5"/>', wave: '<path d="M2.5 12c2-8 4.5-8 6.3 0s4.4 8 6.4 0 4.3-8 6.3 0"/>',
    play: '<path d="M8.7 5.5l10.6 6.5-10.6 6.5z" fill="#fff"/>', pause: '<path d="M8.5 5v14M15.5 5v14" stroke-width="4"/>',
  };
  const icon = () => ({ idle: 'mic', ask: 'mic', rec: null, mixed: 'bars', seen: 'erase', work: 'erase', cut: 'wave', done: Sound.position() !== null ? 'pause' : 'play' })[state];

  /* switch the main button off or on, and give it the keyboard focus back */
  let hadFocus = false;
  function lock(off) { const b = $('go'); if (off && document.activeElement === b) hadFocus = true; b.disabled = off; if (!off && hadFocus) { hadFocus = false; b.focus({ preventScroll: true }); } }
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
    $('compare').hidden = $('after').hidden = state !== 'done'; $('setup').hidden = state !== 'idle';
    $('options').hidden = !(state === 'idle' || (state === 'seen' && !heard)); $('sample').textContent = state === 'seen' ? `Add the ${noise().word} by computer` : 'Use a sample voice';
    document.querySelector('.switch').hidden = $('model').hidden = state !== 'idle';
    $('open').hidden = !(state === 'idle' && problem && !location.href.startsWith(SITE)); $('save').hidden = framed; body.classList.toggle('problem', state === 'idle' && !!problem);
    for (const b of document.querySelectorAll('[data-noise]')) b.setAttribute('aria-pressed', b.dataset.noise === kind);
    for (const b of document.querySelectorAll('[data-side]')) b.setAttribute('aria-pressed', b.dataset.side === side);
    $('level').style.visibility = kind === 'none' ? 'hidden' : ''; $('deep').checked = outside(); $('deep').disabled = kind === 'none';
    $('hear').classList.toggle('on', Sound.noiseOn()); $('hear').setAttribute('aria-label', Sound.noiseOn() ? 'Stop the noise' : 'Hear the noise');
    $('volume').style.setProperty('--v', ($('volume').value - 5) / .95 + '%');
    Stage.canvas.style.cursor = state === 'seen' && heard && kind !== 'none' ? 'pointer' : state === 'done' ? 'col-resize' : '';
  }

  /* ---------- the model loads quietly; say how far it is ---------- */
  function modelText() { text('model', !outside() ? '' : VoiceModel.ready ? 'Voice model ready' : failed ? 'Voice model could not load' : `Loading the voice model, ${Math.round(VoiceModel.progress * 100)}%`); }
  let failed = false;
  function loadModel() {
    if (!outside() || VoiceModel.ready) return modelText(); failed = false;
    const timer = setInterval(modelText, 250); VoiceModel.load().catch(e => { console.warn(e); failed = true; }).finally(() => { clearInterval(timer); modelText(); });
  }

  /* ---------- the steps ---------- */
  function reset() {
    run++; Sound.stop(); Sound.stopNoise(); before = after = X = job = null; at = 0; side = 'after'; heard = true; cleanNote = ''; ring(0);
    Object.assign(D, { wave: null, waveTo: null, filled: 1, voice: null, voiceTo: null, noise: null, tones: [], play: null, idle: true });
    Stage.set({ view: 0, split: 0, fall: 0, swap: 0, tint: 0 }); show('idle'); Stage.idle();
  }

  async function record() {
    reset(); problem = ''; const me = run; show('ask');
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
      show('idle'); return;
    }
    if (me === run) recorded();
  }
  async function sample() {
    reset(); problem = ''; await Sound.open();
    const packed = window.OFFLINE?.['assets/sample-voice.mp3'];
    let bytes; try { bytes = packed ? Uint8Array.from(atob(packed), c => c.charCodeAt(0)).buffer : await (await fetch('assets/sample-voice.mp3')).arrayBuffer(); }
    catch { problem = 'The sample voice needs a local server. See README.md.'; show('idle'); return; }
    const voice = (await Sound.decode(bytes)).getChannelData(0); before = new Float32Array(Sound.size()); before.set(voice.subarray(0, before.length)); addNoise();
  }
  function addNoise() {                                // mix by computer: the noise gets the same power as the voice
    const n = Noise.samples(kind, before.length / Sound.rate, Sound.rate); let power = 0; for (const v of before) power += v * v;
    const a = Math.sqrt(2 * power / before.length) || .05; before = Sound.fade(before.map((v, i) => v + a * n[i])); recorded();
  }

  function recorded() {
    const me = ++run, { tones, width } = noise(); D.idle = false; D.filled = 1; D.seconds = before.length / Sound.rate;
    const p = Stage.peaks(before); waves.max = Math.max(...p); waves.before = D.wave = Stage.level(p, waves.max); D.voice = null;
    Stage.set({ view: 0, split: 0, fall: 0, swap: 0, tint: 0 }); show('mixed'); ring(0);
    // work ahead while the person looks at the wave, so that every step answers at once
    job = { progress: 0 };
    job.promise = (async () => {
      await new Promise(r => setTimeout(r, 60)); loud.before = Loudness.strong(before, Sound.rate); const full = Fourier.transform(before, Sound.rate), cut = Fourier.removeTones(full, tones, width); removed = cut.removed;
      job.full = full; let sound = Fourier.goBack(cut), note = '';
      if (outside()) try { sound = await VoiceModel.clean(sound, Sound.rate, () => me === run, q => { if (me === run) job.progress = q; }); if (!sound) return null; }
        catch (e) { console.warn(e); note = 'The outside sounds stayed, because the voice model could not load.'; }
      Sound.fade(sound); return { sound, strong: Loudness.strong(sound, Sound.rate), note };
    })();
  }

  async function transform() {
    const me = run, { tones, width, word } = noise(); X = job?.full || Fourier.transform(before, Sound.rate);
    heard = !tones.length || Fourier.heard(X, tones) > 0;
    const b = Fourier.bars(X, tones, width); job.scale = b.scale;
    Object.assign(D, { voice: b.rest, voiceTo: null, noise: b.all.map((v, i) => v - b.rest[i]), tones, label: kind === 'music' ? 'Music' : 'Whistle', cut: `${kind === 'music' ? 'Music' : 'Whistle'} deleted` });
    show('seen'); lock(true); await Stage.set({ view: 1, split: kind === 'none' ? 0 : 1 }, 1500); if (me === run) lock(false);
  }

  async function remove() {
    const me = run; show('work');
    let settled = false; const timer = setInterval(() => { ring(job.progress); text('sub', SUB.work()); if (!VoiceModel.ready && outside() && !failed) text('label', `Loading ${Math.round(VoiceModel.progress * 100)}%`); else text('label', `${Math.round(job.progress * 100)}%`); }, 80);
    const result = await job.promise; clearInterval(timer); if (me !== run || !result) return;
    after = result.sound; loud.after = result.strong; cleanNote = result.note; far = Loudness.level(after, Sound.rate) < -62; const { tones, width } = noise();
    D.voiceTo = Fourier.bars(Fourier.transform(after, Sound.rate), [], 0, job.scale).all.map((v, i) => Math.min(v, D.voice[i] + D.noise[i]));
    const p = Stage.peaks(after); waves.after = Stage.level(p, waves.max);
    show('cut'); ring(0); lock(true); if (kind === 'none') await Stage.set({ split: 1 }, 700); if (me !== run) return;
    await Stage.set({ fall: 1 }, 1400); if (me !== run) return;
    Object.assign(D, { voice: D.voiceTo, voiceTo: null, noise: new Array(Fourier.COUNT).fill(0) }); Stage.now.tint = 1; lock(false);
  }

  async function goBack() { const me = run; D.wave = waves.after; D.play = null; side = 'after'; show('done'); lock(true); await Stage.set({ view: 0 }, 1500); if (me === run) lock(false); }

  /* ---------- before and after ---------- */
  function tick() { const p = Sound.position(); if (p !== null) { at = p; D.play = p; ring(p); if (Stage.now.swap === 0) Stage.draw(); requestAnimationFrame(tick); } else ticking = false; }
  function play() { if (at > .985) at = 0; Sound.play(loud[side], at, () => { at = 0; D.play = null; ring(0); Stage.draw(); show(); }); show(); if (!ticking) { ticking = true; tick(); } }
  async function choose(next) {
    if (next === side) return; const playing = Sound.position() !== null; if (playing) at = Sound.position(); side = next; if (playing) play(); show();
    D.wave = waves[next === 'before' ? 'after' : 'before']; D.waveTo = waves[next]; Stage.now.swap = 0;
    const me = run; await Stage.set({ swap: 1, tint: next === 'after' ? 1 : 0 }, 450); if (me === run && side === next) { D.wave = waves[next]; D.waveTo = null; Stage.now.swap = 0; Stage.draw(); }
  }

  /* ---------- buttons, taps and keys ---------- */
  const main = { idle: record, mixed: transform, seen: remove, cut: goBack, done() { if (Sound.position() !== null) { at = Sound.position(); Sound.stop(); show(); } else play(); } };
  $('go').onclick = () => main[state]?.();
  $('sample').onclick = () => state === 'seen' ? addNoise() : sample();
  $('restart').onclick = $('again').onclick = reset;
  $('save').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(Sound.wav(loud.after)); a.download = 'clean-voice.wav'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  for (const b of document.querySelectorAll('[data-noise]')) b.onclick = () => { kind = b.dataset.noise; problem = ''; keep(); Sound.stopNoise(); show(); loadModel(); };
  for (const b of document.querySelectorAll('[data-side]')) b.onclick = () => choose(b.dataset.side);
  $('deep').onchange = () => { deep = $('deep').checked; keep(); show(); loadModel(); };
  $('volume').oninput = () => { Sound.setVolume($('volume').value); keep(); show(undefined, false); };
  $('hear').onclick = async () => { await Sound.open(); if (Sound.noiseOn()) Sound.stopNoise(); else Sound.startNoise(kind, 8, $('volume').value, () => show(undefined, false)); show(undefined, false); };
  Stage.canvas.onpointermove = e => Stage.hover(state === 'seen' && heard && !$('go').disabled && Stage.onNoise(e));
  Stage.canvas.onpointerleave = () => Stage.hover(false);
  Stage.canvas.onclick = e => {
    if (state === 'seen' && heard && !$('go').disabled && kind !== 'none' && Stage.onNoise(e)) { Stage.hover(false); remove(); }
    if (state === 'done' && !$('go').disabled) { at = Stage.at(e); D.play = at; if (Sound.position() !== null) play(); else Stage.draw(); }
  };
  addEventListener('keydown', e => {
    if (e.target.closest('button,input,a')) return;
    if (e.code === 'Space' && !$('go').disabled) { e.preventDefault(); $('go').click(); }
    if (state === 'done' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) choose(side === 'before' ? 'after' : 'before');
  });

  show('idle'); Stage.idle(); setTimeout(loadModel, 600);
}
