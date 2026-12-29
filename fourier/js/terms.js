/* terms.js: a lecturer says "sample space", and the text says "سامبل سبيس". This puts the English word back.
   Every term has its sounds. A word in Arabic letters is compared with these sounds: how much must change to get from one to the other? */
const Terms = (() => {
  const SAY = {                                        // sound -> letters that people write for it, "" = often left out
    P: ['ب'], B: ['ب'], T: ['ت', 'ط'], D: ['د', 'ض'], K: ['ك', 'ق'], G: ['ج', 'غ', 'ق', 'ك'], F: ['ف'], V: ['ف'], S: ['س', 'ص'], Z: ['ز', 'س'], SH: ['ش'], CH: ['تش', 'ش'], JH: ['ج', 'دج'], ZH: ['ج', 'ش'], TH: ['ث', 'س', 'ت'], DH: ['ذ', 'ز', 'د'],
    M: ['م'], N: ['ن'], NG: ['نج', 'ن', 'نك'], L: ['ل'], R: ['ر'], W: ['و'], Y: ['ي'], HH: ['ه', 'ح'],
    AA: ['ا', 'و'], AE: ['ا'], AH: ['ا', ''], AO: ['و', 'ا'], AW: ['او', 'ا'], AY: ['اي', 'ي'], EH: ['ي', 'ا', ''], ER: ['ر', 'ير', 'ور', 'ار'], EY: ['ي', 'اي'], IH: ['ي', ''], IY: ['ي'], OW: ['و'], OY: ['وي'], UH: ['و'], UW: ['و', 'يو'],
  };
  const SOFT = { 'ا': 1, 'و': 1, 'ي': 1 }, VOWEL = {}; for (const p in SAY) VOWEL[p] = 'AEIOU'.includes(p[0]);
  const plain = w => w.replace(/[\u064b-\u0652\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ئ/g, 'ي').replace(/ؤ/g, 'و').replace(/ة/g, 'ه').replace(/ڤ/g, 'ف').replace(/چ/g, 'ج').replace(/پ/g, 'ب');
  /* the price of turning the sounds into these letters; it stops early when the price is already over max */
  const A = new Float64Array(40), B = new Float64Array(40);
  function price(sounds, w, max = 99) {
    const n = sounds.length, m = w.length; let row = A, next = B; row.fill(99); row[0] = 0;
    const slip = r => { let low = 99; for (let j = 0; j < m; j++) { const c = w[j], q = r[j] + (SOFT[c] ? (j === 0 && c === 'ا' ? .25 : .45) : j && w[j - 1] === c ? .3 : 1.3); if (q < r[j + 1]) r[j + 1] = q; if (r[j] < low) low = r[j]; } return Math.min(low, r[m]); };
    slip(row);
    for (let i = 0; i < n; i++) {
      const p = sounds[i], v = VOWEL[p], out = v ? (p === 'AH' || p === 'IH' ? .12 : p === 'EH' ? .25 : .7) : 1.4, says = SAY[p]; next.fill(99);
      for (let j = 0; j <= m; j++) {
        const at = row[j]; if (at > max) continue; let q = at + out; if (q < next[j]) next[j] = q; if (j === m) continue;
        for (let k = 0; k < says.length; k++) { const s = says[k]; if (s && w[j] === s[0] && (s.length === 1 || w[j + 1] === s[1])) { q = at + (k ? .12 : 0); if (q < next[j + s.length]) next[j + s.length] = q; } }
        if (v === !!SOFT[w[j]]) { q = at + (v ? .35 : 1.5); if (q < next[j + 1]) next[j + 1] = q; }
      }
      if (slip(next) > max) return 99; const t = row; row = next; next = t;
    }
    return row[m];
  }
  let list = [], keep = new Set(), never = new Set(), heard = [], bySize = null; const memory = new Map(), general = new Map();   // answers that were found before; general does not depend on the recording
  /* text: "word sounds count" on each line, then an empty line, then Arabic words that stay as they are, then the ones among them that are so common that only a person may change them */
  function load(text) { const [a, b, c = ''] = text.split('\n\n'); never = new Set(c.split(/\s+/)); list = a.split('\n').map(l => { const [word, sounds, n] = l.split(' '); return { word, sounds: sounds.split('-'), n: +n }; }); keep = new Set(b.split(/\s+/)); own(typed); }
  function best(w) {                                   // w = letters without a prefix
    let top = null, second = 9; for (const t of list) { if (Math.abs(t.sounds.length - w.length) > 4) continue; const size = Math.max(3, Math.min(t.sounds.length, w.length + 1)), c = price(t.sounds, w, .22 * size) / size - .012 * Math.log10(t.n); if (!top || c < top.c) { second = top ? top.c : 9; top = { word: t.word, c }; } else if (c < second) second = c; }
    return top && { ...top, second };
  }
  /* Words that the person typed for this recording. They win over the list of Arabic words, and "wrong = right" changes one word into another */
  let mine = [], swaps = [], typed = '';
  const RULES = [['tion', 'SH-AH-N'], ['sion', 'ZH-AH-N'], ['ture', 'CH-ER'], ['ph', 'F'], ['sh', 'SH'], ['ch', 'CH'], ['th', 'TH'], ['ck', 'K'], ['qu', 'K-W'], ['ng', 'NG'], ['ee', 'IY'], ['ea', 'IY'], ['oo', 'UW'], ['ou', 'AW'], ['ow', 'OW'], ['ai', 'EY'], ['ay', 'EY'], ['oi', 'OY'], ['oy', 'OY'], ['au', 'AO'], ['er', 'ER'], ['ie', 'AY'],
    ...Object.entries({ a: 'AE', b: 'B', c: 'K', d: 'D', e: 'EH', f: 'F', g: 'G', h: 'HH', i: 'IH', j: 'JH', k: 'K', l: 'L', m: 'M', n: 'N', o: 'AA', p: 'P', q: 'K', r: 'R', s: 'S', t: 'T', u: 'AH', v: 'V', w: 'W', x: 'K-S', y: 'IY', z: 'Z' })];
  function spell(word) {                               // the sounds of a word that is not in the list, from its letters
    let s = word.toLowerCase().replace(/([a-z])\1/g, (m, c) => 'eo'.includes(c) ? m : c).replace(/c(?=[eiy])/g, 's').replace(/(?<=[a-z]{2})e$/, m => /[iou]e$/.test(word) ? m : ''); const out = [];
    while (s) { const r = RULES.find(([a]) => s.startsWith(a)); if (r) out.push(...r[1].split('-')); s = s.slice(r ? r[0].length : 1); } return out;
  }
  function own(text) {
    typed = text; mine = []; swaps = []; memory.clear();
    for (const part of text.split(/[\n,،;؛]+/)) {
      const [a, b] = part.split('=').map(x => x.trim()); if (b && a) { swaps.push([a.split(/\s+/).map(plain).join(' '), b]); continue; }
      for (const word of a.match(/[a-z][a-z'-]+/gi) || []) { const known = list.filter(t => t.word === word.toLowerCase()); for (const sounds of known.length ? known.map(t => t.sounds) : [spell(word)]) if (sounds.length > 1) mine.push({ word, sounds }); }
    }
  }
  function ownBest(w, words, limit) { let top = null; for (const t of words) { if (Math.abs(t.sounds.length - w.length) > 4) continue; const size = Math.max(3, Math.min(t.sounds.length, w.length + 1)), c = price(t.sounds, w, limit * size) / size; if (c < (top ? top.c : limit)) top = { word: t.word, c }; } return top; }
  /* learn: an English term that was written well twice in this recording is also looked for where it was written in Arabic letters */
  const SMALL = new Set('the and for are was can not but has had have this that with you all one two from they what when will she his her how now out our who get let see yes'.split(' '));
  let known = new Set(), met = new Map();              // met: word -> the best term of this recording so far
  function learn(texts) {
    const count = new Map(); for (const t of texts) for (const w of t.toLowerCase().match(/[a-z]{3,}/g) || []) if (!SMALL.has(w)) count.set(w, (count.get(w) || 0) + 1);
    if (!texts.length) { known = new Set(); met.clear(); heard = []; memory.clear(); return true; }
    const fresh = new Set([...count].filter(([w, n]) => n >= 2 && !known.has(w)).map(([w]) => w)); for (const w of fresh) known.add(w); const terms = list.filter(t => fresh.has(t.word)); if (!terms.length) return false;
    heard.push(...terms); for (const [w, old] of met) { const b = ownFind(w, terms, false); if (b && (!old || b.c < old.c)) { met.set(w, b); memory.delete(w); } } return true;
  }
  const HEADS = ['', 'ال', 'لل', 'و', 'ف', 'ب', 'ل', 'وال', 'فال', 'بال', 'كال', 'ولل'];
  function ownFind(w, words, person) { let win = null; if (!person && never.has(w)) return null; for (const head of HEADS) { if (!w.startsWith(head) || w.length - head.length < 3) continue; const rest = w.slice(head.length), b = ownBest(rest, words, person ? .15 : .06); if (!person && never.has(rest)) continue; if (b && b.c > .05 && (keep.has(w) || keep.has(rest))) continue;   // a real Arabic word changes only when the sounds fit exactly
    if (b && b.c + (head ? .02 : 0) < (win ? win.c : 9)) win = { head, word: b.word, c: b.c + (head ? .02 : 0) }; } return win; }
  const LIMIT = .1, SHORT = .7;                          // chosen with real lectures: a higher limit changes real Arabic words
  function find(token) {
    const w = plain(token); if (w.length < 3) return null; if (memory.has(w)) return memory.get(w); let win = (mine.length && ownFind(w, mine, true)) || null; if (!win) { if (!met.has(w)) met.set(w, ownFind(w, heard, false)); win = met.get(w); } if (win) { memory.set(w, win); return win; } if (keep.has(w)) return null; if (general.has(w)) return general.get(w);
    for (const [head, more] of [['', 0], ['ال', 0], ['لل', 0], ['و', .03], ['ف', .03], ['ب', .03], ['ل', .03], ['ك', .05], ['وال', 0], ['فال', 0], ['بال', 0], ['كال', .02], ['ولل', 0]]) {
      if (!w.startsWith(head)) continue; const rest = w.slice(head.length); if (rest.length < 3 || (head && keep.has(rest))) continue;
      if (!head && /^ال/.test(rest) && rest.length < 7) continue;      // "ال" is "the" here, not the start of an English word
      const b = best(rest); if (b && b.c + more < (win ? win.c : rest.length < 4 ? LIMIT * SHORT : LIMIT)) win = { head, word: b.word, c: b.c + more };
    }
    general.set(w, win); return win;
  }
  const HEAD = { 'لل': 'لل', 'ولل': 'ولل' };
  /* swaps work on whole words, with any way of writing أ, ى and ة */
  const swap = text => { for (const [a, b] of swaps) { const n = a.split(' ').length, parts = text.split(/(\s+)/); for (let i = 0; i < parts.length; i += 2) { const some = parts.slice(i, i + n * 2 - 1), end = (some[some.length - 1] || '').match(/[^\p{L}\p{N}]*$/u)[0]; if (plain(some.filter((x, k) => k % 2 === 0).join(' ')).slice(0, end ? -end.length : undefined) === a) parts.splice(i, some.length, b + end); } text = parts.join(''); } return text; };
  const fix = text => swap(text).replace(/[\u0621-\u0652\u0671-\u06d3]+/g, t => { const r = find(t); return r ? (r.head ? (HEAD[r.head] || r.head) + ' ' : '') + r.word : t; }).replace(/([\u0621-\u064a])(?=[a-z])/gi, '$1 ');
  return { load, own, learn, fix, find, best, price, plain };
})();
