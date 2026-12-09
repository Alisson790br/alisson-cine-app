const C="pmocpro-v1.1.0";
const ASSETS=["./","./index.html","./manifest.json","./icon180.png","./icon192.png","./icon512.png",
"https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
"https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js",
"https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(C).then(c=>Promise.allSettled(ASSETS.map(a=>c.add(new Request(a,{cache:"reload"}))))));self.skipWaiting()});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))));self.clients.claim()});
self.addEventListener("fetch",e=>{const req=e.request;if(req.method!=="GET")return;
 const url=new URL(req.url);if(url.pathname.endsWith("version.json"))return; // sempre direto da rede
 const same=url.origin===location.origin;
 // arquivos do app: sempre buscar a versão mais nova (ignora cache HTTP); offline usa o cache
 e.respondWith(fetch(same?new Request(req,{cache:"no-cache"}):req).then(r=>{if(r.ok){const cp=r.clone();caches.open(C).then(c=>c.put(req,cp)).catch(()=>{})}return r}).catch(()=>caches.match(req,{ignoreSearch:true}).then(r=>r||caches.match("./index.html"))))});
