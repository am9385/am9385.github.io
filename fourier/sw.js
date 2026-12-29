/* sw.js: keeps a copy of the page on the device, so that it works without internet.
   With internet the newest files are always used. Change NAME when a file in BIG changes. */
const NAME = 'fourier-4', BIG = /\/(models|vendor|assets)\/|\.wasm$/;
const FILES = ['./', 'css/style.css', 'js/fourier.js', 'js/noise.js', 'js/recorder.js', 'js/voice-model.js', 'js/worker.js', 'js/loudness.js', 'js/long.js', 'js/long-worker.js', 'js/live.js', 'js/terms.js', 'js/scribe.js', 'js/scribe-worker.js', 'models/terms.txt', 'js/words.js', 'js/stage.js', 'js/app.js', 'engine/voice.wasm', 'models/voice.bin', 'models/bands.bin', 'models/fast.bin', 'engine/fast.wasm', 'engine/mp3.wasm', 'vendor/media.js', 'assets/aiu-logo.png', 'assets/outfit.woff2', 'assets/arabic-400.woff2', 'assets/arabic-600.woff2', 'assets/sample-voice.mp3', 'assets/icon-192.png', 'assets/icon-180.png', 'manifest.webmanifest'];
addEventListener('install', e => e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES)).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(all => Promise.all(all.filter(n => n.startsWith('fourier-') && n !== NAME).map(n => caches.delete(n)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  /* Share in another app (manifest: share_target) sends the file here. Keep it until the page has opened */
  if (e.request.method === 'POST' && new URL(e.request.url).searchParams.has('share')) return e.respondWith((async () => {
    const f = (await e.request.formData()).get('sound'); if (f?.size) await (await caches.open('shared-file')).put('file', new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream', 'x-name': encodeURIComponent(f.name || 'recording') } }));
    return Response.redirect('./?shared', 303);
  })());
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const saved = () => caches.match(e.request, { ignoreSearch: true }), fresh = () => fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); caches.open(NAME).then(c => c.put(e.request.url.split('?')[0], copy)); } return r; });
  e.respondWith(BIG.test(e.request.url) ? saved().then(r => r || fresh()) : fresh().catch(async () => await saved() || Response.error()));
});
