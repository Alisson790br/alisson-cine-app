const V = 'cc-2.3-1796087705';
const CORE = ['./', 'index.html', 'parser.js', 'web.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png'];
const OCR = ['ocr/tesseract.min.js', 'ocr/worker.min.js', 'ocr/tesseract-core-simd-lstm.wasm.js', 'ocr/tesseract-core-lstm.wasm.js', 'ocr/por.traineddata.gz'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(CORE).then(() => c.addAll(OCR).catch(() => {})))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.includes('/ocr/')) {   // arquivos grandes do leitor: cache primeiro
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => { const cl = res.clone(); caches.open(V).then(c => c.put(e.request, cl)); return res; })));
    return;
  }
  // app: rede primeiro (pega atualização), cache se estiver sem internet
  e.respondWith(fetch(e.request).then(res => { const cl = res.clone(); caches.open(V).then(c => c.put(e.request, cl)); return res; })
    .catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
});
