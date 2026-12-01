/* Carrinho Certo — versão web (iPhone / Safari).
   No app Android quem lê a etiqueta é o ML Kit; aqui usamos o Tesseract (roda no próprio celular). */
(function () {
  if (window.Android) return;

  // guarda os dados de forma persistente (evita o Safari apagar)
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (_) {}

  // service worker: funciona offline e se atualiza sozinho
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').then(reg => {
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw && nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller && window.toast) toast('Nova versão instalada — reabra o app');
        });
      });
      setInterval(() => reg.update().catch(() => {}), 30 * 60 * 1000);
    }).catch(() => {});
  }

  let workerP = null;
  function getWorker() {
    if (!workerP) {
      const base = new URL('ocr/', location.href).href;
      workerP = Tesseract.createWorker('por', 1, {
        workerPath: base + 'worker.min.js', corePath: base, langPath: base,
        gzip: true, workerBlobURL: false, cacheMethod: 'write'
      }).then(async w => { await w.setParameters({ tessedit_pageseg_mode: '11' }); return w; })
        .catch(e => { workerP = null; throw e; });
    }
    return workerP;
  }

  function loadImg(blob) {
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => { res(i); URL.revokeObjectURL(i.src); }; i.onerror = rej; i.src = URL.createObjectURL(blob); });
  }
  // imagem em tons de cinza (base) e versão com contraste alto (para a 1ª leitura)
  function grayCanvas(img) {
    const M = 1600, k = Math.min(1, M / Math.max(img.width, img.height));
    const w = Math.round(img.width * k), h = Math.round(img.height * k);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h), p = d.data;
    for (let i = 0; i < p.length; i += 4) { const g = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; p[i] = p[i + 1] = p[i + 2] = g; }
    x.putImageData(d, 0, 0); return c;
  }
  function contrast(src) {
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    const x = c.getContext('2d'); x.drawImage(src, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
    for (let i = 0; i < p.length; i += 4) { const g = Math.max(0, Math.min(255, (p[i] - 128) * 1.5 + 128)); p[i] = p[i + 1] = p[i + 2] = g; }
    x.putImageData(d, 0, 0); return c;
  }
  // recorta uma região, inverte se for fundo escuro (caixa preta do Passaí), amplia e binariza
  function cropBin(src, r) {
    const sx = Math.max(0, Math.round(r.x)), sy = Math.max(0, Math.round(r.y));
    const sw = Math.min(src.width - sx, Math.round(r.w)), sh = Math.min(src.height - sy, Math.round(r.h));
    if (sw < 8 || sh < 8) return null;
    const k = Math.max(1, 160 / sh);
    const c = document.createElement('canvas'); c.width = Math.round(sw * k) + 40; c.height = Math.round(sh * k) + 40;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.imageSmoothingQuality = 'high'; x.drawImage(src, sx, sy, sw, sh, 20, 20, sw * k, sh * k);
    const d = x.getImageData(20, 20, Math.round(sw * k), Math.round(sh * k)), p = d.data, n = p.length / 4;
    const hist = new Array(256).fill(0); let mean = 0;
    for (let i = 0; i < p.length; i += 4) { hist[p[i] | 0]++; mean += p[i]; }
    mean /= n;
    let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
    let sB = 0, wB = 0, best = 0, th = 128;
    for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += t * hist[t];
      const v = wB * wF * (sB / wB - (sum - sB) / wF) ** 2; if (v > best) { best = v; th = t; } }
    const inv = mean < th;  // maioria escura = texto claro em fundo escuro
    for (let i = 0; i < p.length; i += 4) { let v = p[i] > th ? 255 : 0; if (inv) v = 255 - v; p[i] = p[i + 1] = p[i + 2] = v; }
    // apaga bordas das caixas (linhas pretas longas) para não virarem "1"
    const W = Math.round(sw * k), H = Math.round(sh * k);
    const edge = (v, M) => v < M * 0.12 || v > M * 0.88;
    for (let cx = 0; cx < W; cx++) { if (!edge(cx, W)) continue; let dark = 0; for (let cy = 0; cy < H; cy++) if (!p[(cy * W + cx) * 4]) dark++;
      if (dark > H * 0.7) for (let cy = 0; cy < H; cy++) { const i = (cy * W + cx) * 4; p[i] = p[i + 1] = p[i + 2] = 255; } }
    for (let cy = 0; cy < H; cy++) { if (!edge(cy, H)) continue; let dark = 0; for (let cx = 0; cx < W; cx++) if (!p[(cy * W + cx) * 4]) dark++;
      if (dark > W * 0.7) for (let cx = 0; cx < W; cx++) { const i = (cy * W + cx) * 4; p[i] = p[i + 1] = p[i + 2] = 255; } }
    x.putImageData(d, 20, 20); return c;
  }

  function toLines(data) {
    let lines = [];
    (data.blocks || []).forEach(b => (b.paragraphs || []).forEach(p => (p.lines || []).forEach(l => lines.push(l))));
    if (!lines.length && data.lines) lines = data.lines;
    return lines.filter(l => l.text && l.text.trim() && (l.confidence == null || l.confidence > 30))
      .map(l => ({ t: l.text.trim(), c: l.confidence, x: l.bbox.x0, y: l.bbox.y0, w: l.bbox.x1 - l.bbox.x0, h: l.bbox.y1 - l.bbox.y0 }));
  }
  const strip = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const LABEL = /PASSA[I1L]|CRED\b|CARTA[O0]|ATACAD|[VW]AREJ|AREJO\b/;
  const inside = (l, r) => { const cx = l.x + l.w / 2, cy = l.y + l.h / 2; return cx > r.x && cx < r.x + r.w && cy > r.y && cy < r.y + r.h; };

  async function readDigits(w, src, r, allowComma) {
    const c = cropBin(src, r); if (!c) return '';
    await w.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: allowComma ? '0123456789,.' : '0123456789' });
    const { data } = await w.recognize(c);
    return (data.text || '').replace(/\s+/g, '');
  }

  async function readLabel(blob) {
    const w = await getWorker();
    const img = await loadImg(blob), gray = grayCanvas(img);
    await w.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '' });
    const { data } = await w.recognize(contrast(gray), {}, { text: true, blocks: true });
    let lines = toLines(data);
    // 2ª leitura: só os números embaixo de cada rótulo (ATACADO / PASSAI CRED / VAREJO)
    const labels = lines.filter(l => LABEL.test(strip(l.t)) && !/\d[,.]\d/.test(l.t));
    for (const k of labels) {
      // altura real da letra (a caixa do OCR às vezes vem esticada)
      const ch = Math.max(10, Math.min(k.h, k.w / Math.max(4, k.t.length) * 1.5));
      const r = { x: k.x - k.w * 0.08, y: k.y + k.h - ch * 0.2, w: k.w * 1.16, h: ch * 4.6 };
      const lh = ch;
      let t = await readDigits(w, gray, r, true);
      let m = t.match(/(\d{1,4})[,.](\d{2})/);
      if (!m) { const d = t.replace(/\D/g, ''); if (d.length >= 3 && d.length <= 6) m = [0, d.slice(0, -2), d.slice(-2)]; }
      if (m && m[1].length === 2 && m[1][0] === '1' && +m[1] > 9 && !/\d{2},/.test((lines.find(l => inside(l, r) && /\d[,.]\d\d/.test(l.t)) || {}).t || '')) {
        // "12,09" com o 1 vindo de borda: confere com a 1ª leitura
        const first = lines.find(l => inside(l, r) && /\d[,.]\d\d/.test(l.t));
        if (first && first.t.replace(/\D/g, '').endsWith(m[1].slice(1) + m[2])) m = [0, m[1].slice(1), m[2]];
      }
      if (m) {
        lines = lines.filter(l => !(inside(l, r) && /\d/.test(l.t)));
        lines.push({ t: m[1] + ',' + m[2], x: r.x + 2, y: r.y, w: r.w, h: lh * 2.6 });
      }
    }
    // quantidade do atacado: número embaixo de "A PARTIR DE"
    const ap = lines.find(l => /A ?PARTIR|ACIMA DE/.test(strip(l.t)) && !/\d/.test(l.t));
    if (ap) {
      const ch = Math.max(8, Math.min(ap.h, ap.w / Math.max(4, ap.t.length) * 1.5));
      const r = { x: ap.x, y: ap.y + ap.h - ch * 0.5, w: ap.w, h: ch * 3.2 };
      const t = (await readDigits(w, gray, r, false)).replace(/\D/g, '');
      if (t && +t >= 2 && +t <= 999) { lines = lines.filter(l => !(inside(l, r) && /^\d+$/.test(l.t))); lines.push({ t: 'A PARTIR DE ' + t + ' UNIDADES', x: ap.x, y: ap.y, w: ap.w, h: ap.h }); lines = lines.filter(l => l !== ap); }
    }
    // 3ª leitura: linhas de texto logo acima dos preços (nome do produto), ampliadas
    const anchors = lines.filter(l => LABEL.test(strip(l.t)) || /PRECO POR|\d[,.]\d\d/.test(strip(l.t)));
    if (anchors.length) {
      const top = Math.min(...anchors.map(a => a.y));
      const names = lines.filter(l => l.y < top && l.y > top - 260 && (l.t.match(/[A-Za-zÀ-ÿ]/g) || []).length >= 5)
        .sort((a, b) => b.y - a.y).slice(0, 3);
      await w.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '' });
      for (const l of names) {
        const pad = l.h * 0.15, c = cropBin(gray, { x: l.x - pad, y: l.y - pad, w: l.w + pad * 2, h: l.h + pad * 2 });
        if (!c) continue;
        const { data: d2 } = await w.recognize(c);
        const t2 = (d2.text || '').replace(/\s+/g, ' ').trim();
        if (t2.length >= l.t.length * 0.6 && (d2.confidence || 0) > (l.c || 0)) l.t = t2;
      }
    }
    await w.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '' });
    return lines;
  }

  window.webOcr = async function (blob) {
    if (!window.Tesseract) return;
    try {
      window.onOcrStart && onOcrStart();
      window.onOcr && onOcr(await readLabel(blob));
    } catch (e) {
      console.log('OCR erro', e);
      window.onOcrFail && onOcrFail();
    }
  };
  window.webOcrLines = readLabel;   // usado nos testes

  // pré-carrega o leitor em segundo plano
  setTimeout(() => { if (window.Tesseract) getWorker().catch(() => {}); }, 2500);
})();
