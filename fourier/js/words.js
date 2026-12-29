/* words.js: every sentence of the page in English and Arabic. s = what is happening now (see app.js). */
const Words = s => {
  const num = n => Math.round(n).toLocaleString('en-US'), two = n => String(Math.floor(n) % 60).padStart(2, '0'), clock = t => t >= 3600 ? `${Math.floor(t / 3600)}:${two(t / 60)}:${two(t)}` : `${Math.floor(t / 60)}:${two(t)}`;
  const E = q => `e<sup>${q}j2πft</sup>`, one = () => s.cuts.length === 1, none = () => !s.cuts.length;
  const plain = () => s.kind === 'whistle' && Math.abs(s.cuts[0].f - 1000) < 3;

  /* ---------------- English ---------------- */
  const en = (() => {
    const hz = f => num(f) + ' Hz', bars = n => n === 1 ? 'one bar' : `${['', '', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][n] || n} bars`, noise = () => ({ whistle: 'whistle', music: 'music', none: 'noise' })[s.kind], db = d => d > 40 ? 'over 40 dB' : `${Math.max(0, Math.round(d))} dB`;
    const problem = { nomic: 'No microphone was found. Connect one, or use the sample voice.', blocked: 'The microphone is blocked. Allow it for this website in the browser settings, or use the sample voice.', window: 'The microphone does not work inside this window. Here you can still use the sample voice or upload a recording.', short: 'That was shorter than one second. Press Record, speak, then press Stop.', shortfile: 'This recording is shorter than one second. Choose a longer one.', badfile: 'This file has no sound that the browser can read. Try an MP3, M4A or WAV file.', failed: 'The cleaning stopped before the end. Please try again.', server: 'The sample voice needs a local server. See README.md.' };
    return {
      dir: 'ltr', other: 'عربي', otherName: 'العربية',
      title: {
        idle: () => s.gift ? 'Your recording is here' : s.sealed ? 'Open the website to record' : s.kind === 'none' ? 'Record your voice in a noisy room' : `Record your voice over ${s.kind === 'music' ? 'music' : 'a whistle'}`,
        ask: () => s.file ? 'Opening your recording' : 'Allow the microphone', rec: () => 'Speak now', ready: () => 'Get ready',
        mixed: () => s.file ? 'The voice and the noise are mixed' : `Your voice and the ${noise()} are mixed`,
        seen: () => !s.heard ? `The microphone did not hear the ${noise()}` : none() ? s.kind === 'none' && !s.editing ? 'The noise is hiding in the same bars' : 'No bar is marked' : s.editing ? `${one() ? 'One bar is' : `${s.cuts.length} bars are`} marked in red` : s.kind === 'music' && s.mine ? `The music is ${bars(s.cuts.length)}` : !one() ? `The page found ${s.cuts.length} steady sounds` : plain() ? 'The whistle is one bar' : `The page found a whistle at ${hz(s.cuts[0].f)}`,
        work: () => s.big ? s.big.film ? 'Cleaning the sound of the video' : 'Cleaning the whole recording' : 'Removing the noise', cut: () => s.cleanNote ? 'The red bars are deleted' : s.file ? 'Only the voice is left' : 'Only your voice is left',
        done: () => s.quieter >= 40 ? 'The noise is more than 40 dB quieter' : s.quieter >= 3 ? `The noise is ${Math.round(s.quieter)} dB quieter` : 'Listen to the difference',
        live: () => none() ? 'Speak, and play a whistle' : s.cutting ? one() ? 'The bar is gone, live' : 'The bars are gone, live' : one() && !s.own ? `Found a whistle at ${hz(s.cuts[0].f)}` : one() ? 'One bar is marked in red' : `${s.cuts.length} bars are marked in red`,
      },
      sub: {
        idle: () => s.gift || problem[s.problem] || (s.kind === 'none' ? 'Speak as long as you want, then press Stop.' : `The ${noise()} plays while you speak. Press Stop when you finish. Do not use headphones.`),
        ask: () => s.file || (s.late ? 'Press Allow at the top of the browser, and keep this page open in front.' : 'Your voice stays on this device.'), rec: () => s.ending ? 'The recording stops at 5 minutes.' : 'Press Stop when you finish.',
        mixed: () => s.long ? `This recording is ${clock(s.long)} long. The page cleans the first 5 minutes.` : 'In time, every bar holds both sounds. There is no place to cut.',
        seen: () => !s.heard ? 'Turn the volume up and record again, or let the computer add it.' : none() && s.kind === 'none' && !s.editing ? 'A small neural network decides how much of each bar is your voice.' : 'Tap any bar to mark it in red, or to bring it back.',
        work: () => s.big && s.left <= 4 ? `${clock(s.seconds)} of sound, in small parts.` : s.loading ? 'Loading the voice model. This happens only once.' : s.left > 4 ? `About ${s.left > 90 ? `${Math.round(s.left / 60)} minutes` : `${Math.ceil(s.left / 5) * 5} seconds`} left.` : 'Looking at windows of 20 milliseconds.',
        cut: () => s.cleanNote ? 'The outside sounds stayed, because the voice model could not load.' : 'Add these waves together again to get a sound.',
        done: () => s.far ? s.file ? 'The voice in this recording is very quiet.' : 'Your voice was very quiet. Come closer to the microphone and record again.' : `${s.seconds > 20 ? `${clock(s.seconds)} of sound, cleaned in ${Math.max(1, Math.round(s.took))} seconds. ` : ''}${s.filled ? 'The page also filled in the missing high tones. ' : ''}Hold Before to compare.`,
        live: () => s.squeal ? 'That loud sound was feedback. Put on headphones, then try again.' : none() ? 'Use another phone for the whistle. You can also tap any bar.' : s.hearing ? 'You hear the microphone without the red bars.' : s.cutting ? 'Keep speaking. Your voice is still there.' : 'Press the button and watch the red bar fall.',
      },
      formula: { mixed: () => 'x(t)', seen: () => `X(f) = ∫ x(t) ${E('−')} dt`, work: () => `X(f) = ∫ x(t) ${E('−')} dt`, cut: () => none() ? 'X(f) × voice part, from 0 to 1' : `X(f) = 0 at ${one() ? hz(s.cuts[0].f) : s.cuts.length + ' frequencies'}`, done: () => `x(t) = ∫ X(f) ${E('')} df`, live: () => s.cutting && !none() ? `X(f) = 0 at ${one() ? hz(s.cuts[0].f) : s.cuts.length + ' frequencies'}` : `X(f) = ∫ x(t) ${E('−')} dt` },
      facts: { mixed: () => `${num(s.samples)} samples, 48,000 every second`, seen: () => `one value every ${s.X.hz.toFixed(2)} Hz${s.X.blocks ? `, average of ${s.X.blocks} parts` : ''}`, cut: () => none() ? 'for every frequency, every 20 ms' : `${num(s.removed)} values set to zero`, done: () => `voice above noise: ${db(s.over[0])} before, ${db(s.over[1])} after`, live: () => 'a new Fourier transform about 20 times a second' },
      label: { idle: () => s.gift ? 'Clean it' : 'Record and clean', ask: () => 'Waiting', ready: () => 'Get ready', rec: () => `Stop, ${clock(s.clock)}`, mixed: () => s.looking ? 'Looking at the sound' : 'Transform', seen: () => none() ? s.outside ? 'Remove the noise' : 'Mark a bar first' : s.kind === 'whistle' && !s.editing && one() ? 'Remove the whistle' : `Remove ${bars(s.cuts.length)}`, work: () => s.loading ? `Loading ${s.percent}%` : `${s.percent}%`, cut: () => 'Go back to sound', done: () => s.playing ? 'Pause' : 'Play', live: () => none() ? 'Listening' : s.cutting ? 'Bring it back' : `Remove ${bars(s.cuts.length)}` },
      /* the text of the recording. p = what is happening now */
      paper: {
        open: p => p.state === 'busy' ? `Text, ${Math.round(p.part * 100)}%` : p.state === 'done' ? 'Open the text' : 'Write the text', title: 'What was said', close: 'Close', go: p => p.state === 'busy' ? 'Stop' : p.state === 'done' ? 'Write again' : 'Start', copy: 'Copy', copied: 'Copied', save: 'Save the text', srt: 'Save subtitles', kinds: { label: 'Quality', fast: ['Fast', '400 MB the first time'], exact: ['Most accurate', '1.7 GB the first time, takes about twice as long'] }, own: 'Special words in this recording', sample: 'head, tail, sample space', hint: 'Type them in English and the page looks for them. To change one word everywhere: wrong = right',
        lead: p => ({ new: `The page listens and writes, in Arabic and English. The sound stays on this computer.`, load: `Loading the model, ${Math.round(p.part * 100)}%. This happens only once.`, ready: 'Starting the graphics card.', busy: p.left > 8 ? `About ${p.left > 100 ? `${Math.round(p.left / 60)} minutes` : `${Math.ceil(p.left / 10) * 10} seconds`} left. You can close this window; the work goes on.` : 'Listening to the recording.', done: 'Some words are wrong. Press a time to hear that place, and press the text to correct it.', card: 'This graphics card writes wrong words. In Windows, open Settings, Display, Graphics, choose Chrome, and pick Power saving. Then restart Chrome.', bad: 'The text could not be written on this computer. It needs a graphics card with free memory.' })[p.state],
      },
      save: () => s.big ? s.big.film ? 'Save the video' : 'Save the MP3' : 'Save sound',
      listen: () => s.state === 'live' ? s.hearing ? 'Stop the sound' : 'Hear it, with headphones' : s.listening ? 'Stop listening' : 'Listen while you edit',
      sample: () => s.state === 'seen' ? `Add the ${noise()} by computer` : 'Sample voice', restart: () => s.state === 'live' ? 'Stop live' : 'Start over', hear: () => s.noiseOn ? 'Stop the noise' : 'Hear the noise',
      model: () => s.modelFailed ? 'Voice model could not load' : `Loading the voice model, ${s.percent}%`,
      bar: () => one() && !s.own ? `${s.kind === 'music' && s.mine ? 'Music' : 'Whistle'}, ${hz(s.cuts[0].f)}` : s.kind === 'music' && s.mine && !s.own && !one() ? 'Music' : one() ? hz(s.cuts[0].f) : `${s.cuts.length} bars`,
      gone: () => `${one() && !s.own ? s.kind === 'music' && s.mine ? 'Music' : 'Whistle' : one() ? hz(s.cuts[0].f) : `${s.cuts.length} bars`} deleted`,
      /* the steps for this phone. Each step: [picture, what to press, a hint] */
      home: {
        title: 'Add it to your Home Screen', lead: 'It opens like an app. After the first time, it works without internet.', now: 'Install now', close: 'Done', copy: 'Copy the link', copied: 'Link copied',
        safari: [['share', 'Press Share', 'No Share button? Press the three dots first.'], ['add', 'Choose Add to Home Screen', 'Scroll down the list if you do not see it.'], ['check', 'Press Add', 'If you see Open as Web App, keep it on.']],
        iosChrome: [['share', 'Press Share', 'It is next to the address, at the top.'], ['add', 'Choose Add to Home Screen', 'Scroll down the list if you do not see it.'], ['check', 'Press Add', 'If you see Open as Web App, keep it on.']],
        android: [['dots', 'Open the browser menu', 'The three dots or lines, near the address.'], ['add', 'Choose Add to Home screen', 'Some phones call it Install app.'], ['check', 'Press Install or Add', '']],
        inside: [['copy', 'Copy the link', 'This window belongs to another app and cannot install.'], ['open', 'Open Safari or Chrome', 'Paste the link there.'], ['add', 'Press Install app again', 'The page then shows the next steps.']],
      },
      still: { s1: 'Record', s2: 'Transform', s3: 'Remove', s4: 'Go back', whistle: 'Whistle', music: 'Music', none: 'Real noise', volume: 'Noise volume', before: 'Before', after: 'After', live: 'Live mode', slow: 'Step by step', deep: 'Remove outside sounds too', upload: 'Upload audio or video', save: 'Save sound', edit: 'Edit the bars', again: 'Record again', open: 'Open in the browser', copy: 'Copy the link', copied: 'Link copied', footer: 'MAT312, a live test of the Fourier Transform', install: 'Install app', drop: 'Drop the recording here' },
    };
  })();

  /* ---------------- Arabic ---------------- */
  const ar = (() => {
    const hz = f => `\u2066${num(f)} Hz\u2069`, bars = n => n === 1 ? 'عمود واحد' : n === 2 ? 'عمودين' : n < 11 ? `${n} أعمدة` : `${n} عمودًا`, noise = () => ({ whistle: 'الصفارة', music: 'الموسيقى', none: 'الضوضاء' })[s.kind], db = d => d > 40 ? 'أكثر من \u206640 dB\u2069' : `\u2066${Math.max(0, Math.round(d))} dB\u2069`;
    const secs = n => n === 1 ? 'ثانية واحدة' : n === 2 ? 'ثانيتين' : n < 11 ? `${n} ثوانٍ` : `${n} ثانية`, mins = n => n === 1 ? 'دقيقة' : n === 2 ? 'دقيقتان' : `${n} دقائق`;
    const problem = { nomic: 'لم نجد ميكروفونًا. وصّل واحدًا أو استخدم الصوت الجاهز.', blocked: 'الميكروفون ممنوع. اسمح به لهذا الموقع من إعدادات المتصفح، أو استخدم الصوت الجاهز.', window: 'الميكروفون لا يعمل داخل هذه النافذة. يمكنك هنا استخدام الصوت الجاهز أو رفع تسجيل.', short: 'التسجيل أقصر من ثانية. اضغط سجّل، تكلم، ثم اضغط إيقاف.', shortfile: 'هذا الملف أقصر من ثانية. اختر تسجيلًا أطول.', badfile: 'لا يوجد في هذا الملف صوت يستطيع المتصفح قراءته. جرّب MP3 أو M4A أو WAV.', failed: 'توقف التنظيف قبل النهاية. حاول مرة أخرى.', server: 'الصوت الجاهز يحتاج إلى خادم محلي. اقرأ README.md.' };
    return {
      dir: 'rtl', other: 'EN', otherName: 'English',
      title: {
        idle: () => s.gift ? 'وصل التسجيل' : s.sealed ? 'افتح الموقع لتسجّل صوتك' : s.kind === 'none' ? 'سجّل صوتك في مكان به ضوضاء' : s.kind === 'music' ? 'سجّل صوتك مع الموسيقى' : 'سجّل صوتك مع صفارة',
        ask: () => s.file ? 'نفتح التسجيل' : 'اسمح باستخدام الميكروفون', rec: () => 'تكلم الآن', ready: () => 'استعد',
        mixed: () => s.file ? 'الصوت والضوضاء مختلطان' : s.kind === 'none' ? 'صوتك والضوضاء مختلطان' : `صوتك و${noise()} مختلطان`,
        seen: () => !s.heard ? `الميكروفون لم يسمع ${noise()}` : none() ? s.kind === 'none' && !s.editing ? 'الضوضاء مختبئة في نفس الأعمدة' : 'لا يوجد عمود محدد' : s.editing ? `حددت ${bars(s.cuts.length)} بالأحمر` : s.kind === 'music' && s.mine ? `الموسيقى هي ${bars(s.cuts.length)}` : !one() ? `وجدنا ${bars(s.cuts.length)} لأصوات ثابتة` : plain() ? 'الصفارة عمود واحد' : `وجدنا صفارة عند ${hz(s.cuts[0].f)}`,
        work: () => s.big ? s.big.film ? 'ننظف صوت الفيديو' : 'ننظف التسجيل كله' : 'نحذف الضوضاء', cut: () => s.cleanNote ? 'حذفنا الأعمدة الحمراء' : s.file ? 'بقي الصوت فقط' : 'بقي صوتك فقط',
        done: () => s.quieter >= 40 ? 'انخفضت الضوضاء أكثر من \u206640 dB\u2069' : s.quieter >= 3 ? `انخفضت الضوضاء ${db(s.quieter)}` : 'اسمع الفرق',
        live: () => none() ? 'تكلم وشغّل صفارة' : s.cutting ? one() ? 'اختفى العمود مباشرة' : 'اختفت الأعمدة مباشرة' : one() && !s.own ? `وجدنا صفارة عند ${hz(s.cuts[0].f)}` : `حددنا ${bars(s.cuts.length)} بالأحمر`,
      },
      sub: {
        idle: () => s.gift || problem[s.problem] || (s.kind === 'none' ? 'تكلم كما تريد، ثم اضغط إيقاف.' : `نشغّل ${noise()} وأنت تتكلم. اضغط إيقاف عندما تنتهي. لا تستخدم سماعات الأذن.`),
        ask: () => s.file || (s.late ? 'اضغط سماح أعلى المتصفح، وأبقِ هذه الصفحة مفتوحة أمامك.' : 'صوتك يبقى على هذا الجهاز.'), rec: () => s.ending ? 'يتوقف التسجيل عند 5 دقائق.' : 'اضغط إيقاف عندما تنتهي.',
        mixed: () => s.long ? `مدة التسجيل ${clock(s.long)}. ننظف أول 5 دقائق.` : 'مع الزمن، كل عمود فيه الصوتان معًا، فلا يوجد مكان نقصه.',
        seen: () => !s.heard ? 'ارفع الصوت وسجّل مرة أخرى، أو دع الكمبيوتر يضيفها.' : none() && s.kind === 'none' && !s.editing ? 'شبكة عصبية صغيرة تحدد كم في كل عمود من صوتك.' : 'اضغط على أي عمود لتحدده بالأحمر أو لترجعه.',
        work: () => s.big && s.left <= 4 ? `${clock(s.seconds)} من الصوت، جزءًا بعد جزء.` : s.loading ? 'نحمّل نموذج الصوت. هذا يحدث مرة واحدة.' : s.left > 4 ? `باقٍ حوالي ${s.left > 90 ? mins(Math.round(s.left / 60)) : secs(Math.ceil(s.left / 5) * 5)}.` : 'ننظر في نوافذ مدتها 20 ملي ثانية.',
        cut: () => s.cleanNote ? 'بقيت الأصوات الخارجية لأن نموذج الصوت لم يُحمَّل.' : 'اجمع هذه الموجات مرة أخرى لتحصل على الصوت.',
        done: () => s.far ? s.file ? 'الصوت في هذا التسجيل منخفض جدًا.' : 'صوتك كان منخفضًا جدًا. اقترب من الميكروفون وسجّل مرة أخرى.' : `${s.seconds > 20 ? `نظفنا ${clock(s.seconds)} من الصوت في ${secs(Math.max(1, Math.round(s.took)))}. ` : ''}${s.filled ? 'وأكملنا النغمات العالية الناقصة. ' : ''}اضغط مطولًا على قبل للمقارنة.`,
        live: () => s.squeal ? 'هذا الصوت العالي صفير ارتداد. البس سماعات الأذن ثم جرّب مرة أخرى.' : none() ? 'شغّل الصفارة من هاتف آخر، أو اضغط على أي عمود.' : s.hearing ? 'تسمع الميكروفون بدون الأعمدة الحمراء.' : s.cutting ? 'استمر في الكلام. صوتك ما زال موجودًا.' : 'اضغط الزر وشاهد العمود الأحمر يسقط.',
      },
      formula: { ...en.formula, cut: () => none() ? 'X(f) × (0 … 1)' : one() ? `X(${num(s.cuts[0].f)} Hz) = 0` : 'X(f) = 0', live: () => s.cutting && !none() ? one() ? `X(${num(s.cuts[0].f)} Hz) = 0` : 'X(f) = 0' : `X(f) = ∫ x(t) ${E('−')} dt` },
      facts: { mixed: () => `${num(s.samples)} عينة، بمعدل 48,000 في الثانية`, seen: () => `قيمة كل \u2066${s.X.hz.toFixed(2)} Hz\u2069${s.X.blocks ? `، متوسط ${s.X.blocks} جزءًا` : ''}`, cut: () => none() ? 'لكل تردد، كل 20 ملي ثانية' : `${num(s.removed)} قيمة أصبحت صفرًا`, done: () => `الصوت فوق الضوضاء: قبل ${db(s.over[0])}، بعد ${db(s.over[1])}`, live: () => 'تحويل فورييه جديد نحو 20 مرة في الثانية' },
      label: { idle: () => s.gift ? 'نظّفه' : 'سجّل ونظّف', ask: () => 'ننتظر', ready: () => 'استعد', rec: () => `إيقاف، ${clock(s.clock)}`, mixed: () => s.looking ? 'نفحص الصوت' : 'حوّل', seen: () => none() ? s.outside ? 'احذف الضوضاء' : 'حدد عمودًا أولًا' : s.kind === 'whistle' && !s.editing && one() ? 'احذف الصفارة' : one() ? 'احذف العمود' : `احذف ${bars(s.cuts.length)}`, work: () => `\u2066${s.percent}%\u2069`, cut: () => 'ارجع إلى الصوت', done: () => s.playing ? 'إيقاف مؤقت' : 'تشغيل', live: () => none() ? 'نستمع' : s.cutting ? one() ? 'أرجع العمود' : 'أرجع الأعمدة' : one() ? 'احذف العمود' : `احذف ${bars(s.cuts.length)}` },
      paper: {
        open: p => p.state === 'busy' ? `النص، \u2066${Math.round(p.part * 100)}%\u2069` : p.state === 'done' ? 'افتح النص' : 'اكتب النص', title: 'ما قيل في التسجيل', close: 'إغلاق', go: p => p.state === 'busy' ? 'إيقاف' : p.state === 'done' ? 'اكتب من جديد' : 'ابدأ', copy: 'انسخ', copied: 'تم النسخ', save: 'احفظ النص', srt: 'احفظ الترجمة', kinds: { label: 'الجودة', fast: ['سريع', '400 ميجابايت أول مرة'], exact: ['الأدق', '1.7 جيجابايت أول مرة، ويأخذ ضعف الوقت تقريبًا'] }, own: 'كلمات خاصة بهذا التسجيل', sample: 'head, tail, sample space', hint: 'اكتبها بالإنجليزية فتبحث عنها الصفحة. لتغيير كلمة في النص كله اكتب: الخطأ = الصواب',
        lead: p => ({ new: `تستمع الصفحة وتكتب بالعربية والإنجليزية. الصوت يبقى على هذا الجهاز.`, load: `نحمّل النموذج، \u2066${Math.round(p.part * 100)}%\u2069. هذا يحدث مرة واحدة.`, ready: 'نشغّل كارت الشاشة.', busy: p.left > 8 ? `باقٍ حوالي ${p.left > 100 ? mins(Math.round(p.left / 60)) : secs(Math.ceil(p.left / 10) * 10)}. يمكنك إغلاق هذه النافذة وسيستمر العمل.` : 'نستمع إلى التسجيل.', done: 'بعض الكلمات فيها أخطاء. اضغط على الوقت لتسمع الموضع، واضغط على النص لتصححه.', card: 'كارت الشاشة هذا يكتب كلمات خاطئة. في ويندوز افتح Settings ثم Display ثم Graphics، واختر Chrome ثم Power saving، ثم أعد تشغيل Chrome.', bad: 'لم نستطع كتابة النص على هذا الجهاز. يحتاج إلى كارت شاشة به ذاكرة كافية.' })[p.state],
      },
      save: () => s.big ? s.big.film ? 'احفظ الفيديو' : 'احفظ MP3' : 'احفظ الصوت',
      listen: () => s.state === 'live' ? s.hearing ? 'أوقف الصوت' : 'اسمعه بسماعات الأذن' : s.listening ? 'أوقف الاستماع' : 'استمع وأنت تعدّل',
      sample: () => s.state === 'seen' ? `دع الكمبيوتر يضيف ${noise()}` : 'صوت جاهز', restart: () => s.state === 'live' ? 'أنهِ المباشر' : 'ابدأ من جديد', hear: () => s.noiseOn ? 'أوقف الضوضاء' : 'اسمع الضوضاء',
      model: () => s.modelFailed ? 'لم نستطع تحميل نموذج الصوت' : `نحمّل نموذج الصوت، \u2066${s.percent}%\u2069`,
      bar: () => one() && !s.own ? `\u2067${s.kind === 'music' && s.mine ? 'موسيقى' : 'صفارة'}، ${hz(s.cuts[0].f)}\u2069` : s.kind === 'music' && s.mine && !s.own && !one() ? 'موسيقى' : one() ? hz(s.cuts[0].f) : bars(s.cuts.length),
      gone: () => one() ? 'حذفنا العمود' : `حذفنا ${bars(s.cuts.length)}`,
      home: {
        title: 'أضفه إلى الشاشة الرئيسية', lead: 'يفتح مثل أي تطبيق، ويعمل دون إنترنت بعد أول مرة.', now: 'ثبّت الآن', close: 'تم', copy: 'انسخ الرابط', copied: 'تم نسخ الرابط',
        safari: [['share', 'اضغط مشاركة (Share)', 'إن لم تجد الزر، فاضغط النقاط الثلاث أولًا.'], ['add', 'اختر إضافة إلى الشاشة الرئيسية', 'Add to Home Screen، وقد تكون أسفل القائمة.'], ['check', 'اضغط إضافة (Add)', 'إن ظهر Open as Web App فاتركه مفعّلًا.']],
        iosChrome: [['share', 'اضغط مشاركة (Share)', 'الزر بجانب العنوان في الأعلى.'], ['add', 'اختر إضافة إلى الشاشة الرئيسية', 'Add to Home Screen، وقد تكون أسفل القائمة.'], ['check', 'اضغط إضافة (Add)', 'إن ظهر Open as Web App فاتركه مفعّلًا.']],
        android: [['dots', 'افتح قائمة المتصفح', 'النقاط أو الخطوط الثلاثة بجانب العنوان.'], ['add', 'اختر إضافة إلى الشاشة الرئيسية', 'اسمها في بعض الهواتف تثبيت التطبيق (Install app).'], ['check', 'اضغط تثبيت أو إضافة', '']],
        inside: [['copy', 'انسخ الرابط', 'هذه النافذة داخل تطبيق آخر ولا يمكنها التثبيت.'], ['open', 'افتح Safari أو Chrome', 'الصق الرابط هناك.'], ['add', 'اضغط ثبّت التطبيق مرة أخرى', 'ستظهر لك الخطوات التالية.']],
      },
      still: { s1: 'سجّل', s2: 'حوّل', s3: 'احذف', s4: 'ارجع', whistle: 'صفارة', music: 'موسيقى', none: 'ضوضاء حقيقية', volume: 'مستوى الضوضاء', before: 'قبل', after: 'بعد', live: 'مباشر', slow: 'خطوة بخطوة', deep: 'احذف الأصوات الخارجية أيضًا', upload: 'ارفع صوتًا أو فيديو', save: 'احفظ الصوت', edit: 'عدّل الأعمدة', again: 'سجّل مرة أخرى', open: 'افتح في المتصفح', copy: 'انسخ الرابط', copied: 'تم نسخ الرابط', footer: 'MAT312، تجربة حية لتحويل فورييه', install: 'ثبّت التطبيق', drop: 'أفلت التسجيل هنا' },
    };
  })();
  return { en, ar };
};
