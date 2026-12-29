/* sw.js: keeps a copy of the page on the device, so that it works without internet.
   With internet the newest files are always used. Change NAME when a file in BIG changes. */
const NAME = 'fourier-2', BIG = /\/(models|vendor|assets)\/|voice\.wasm$/;
const FILES = ['./', 'css/style.css', 'js/fourier.js', 'js/noise.js', 'js/recorder.js', 'js/voice-model.js', 'js/worker.js', 'js/loudness.js', 'js/live.js', 'js/words.js', 'js/stage.js', 'js/app.js', 'engine/voice.wasm', 'models/voice.bin', 'models/bands.bin', 'assets/aiu-logo.png', 'assets/outfit.woff2', 'assets/arabic-400.woff2', 'assets/arabic-600.woff2', 'assets/sample-voice.mp3', 'assets/icon-192.png', 'assets/icon-180.png', 'manifest.webmanifest'];
addEventListener('install', e => e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES)).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(all => Promise.all(all.filter(n => n.startsWith('fourier-') && n !== NAME).map(n => caches.delete(n)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const saved = () => caches.match(e.request, { ignoreSearch: true }), fresh = () => fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); caches.open(NAME).then(c => c.put(e.request.url.split('?')[0], copy)); } return r; });
  e.respondWith(BIG.test(e.request.url) ? saved().then(r => r || fresh()) : fresh().catch(async () => await saved() || Response.error()));
});
