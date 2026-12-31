// Guarda só a "casca" do app para abrir sem internet. As contas ficam no IndexedDB, fora daqui.
// Mudou algum arquivo? Suba o número da versão.
const P = 'contas-irmao-', C = P + 'v3';
const SHELL = ['./', 'index.html', 'manifest.json', 'icon180.png', 'icon192.png', 'icon512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
// Apaga só versões antigas deste app: os outros apps do repositório dividem o mesmo endereço.
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith(P) && x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
const guarda = r => { if (r.ok || r.type === 'opaque') return caches.open(C); };
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || !(u.origin === location.origin || /^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname))) return;
  const rede = fetch(e.request).then(r => { const k = guarda(r); if (k) { const cp = r.clone(); e.waitUntil(k.then(c => c.put(e.request, cp)).catch(() => {})); } return r; });
  const salvo = () => caches.open(C).then(c => c.match(e.request, { ignoreSearch: u.origin === location.origin })).then(r => r || (e.request.mode === 'navigate' ? caches.open(C).then(c => c.match('index.html')) : undefined));
  // Rede primeiro; se demorar mais de 3 s ou falhar, abre o que está guardado.
  const espera = new Promise(ok => setTimeout(ok, 3000)).then(salvo).then(r => r || rede);
  e.respondWith(Promise.race([rede.catch(() => salvo().then(r => r || Response.error())), espera.catch(() => Response.error())]));
});
