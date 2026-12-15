/* Adaptador de OCR: ML Kit nativo (Android) + Tesseract offline como reserva. */
(function () {
  'use strict';
  const base = location.href.replace(/[^/]*$/, '');

  let pending = {}, seq = 0;

  // callback chamado pelo lado nativo
  window.__mlkitDone = function (id, json) {
    const p = pending[id]; if (!p) return; delete pending[id];
    try { p.resolve(typeof json === 'string' ? JSON.parse(json) : json); } catch (e) { p.resolve(null); }
  };

  function hasNative() { return !!(window.AndroidOCR && window.AndroidOCR.recognize); }

  // OCR da imagem inteira pelo ML Kit -> elementos [{text,x0,y0,x1,y1}] nas coordenadas da imagem original
  async function nativeElements(canvas) {
    if (!hasNative()) return [];
    // ML Kit gosta de letras com >= 16px: amplia prints pequenos
    const scale = canvas.width < 2200 ? Math.min(3, 2600 / canvas.width) : 1;
    let src = canvas;
    if (scale > 1.05) {
      src = document.createElement('canvas');
      src.width = Math.round(canvas.width * scale); src.height = Math.round(canvas.height * scale);
      const cx = src.getContext('2d'); cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
      cx.drawImage(canvas, 0, 0, src.width, src.height);
    }
    const b64 = src.toDataURL('image/png').split(',')[1];
    const id = 'r' + (++seq);
    const res = await new Promise(resolve => {
      pending[id] = { resolve };
      try { window.AndroidOCR.recognize(id, b64); } catch (e) { delete pending[id]; resolve(null); }
      setTimeout(() => { if (pending[id]) { delete pending[id]; resolve(null); } }, 30000);
    });
    if (!res || !res.elements) return [];
    const k = src.width / canvas.width;
    return res.elements.map(e => ({ text: e.text, x0: e.x0 / k, y0: e.y0 / k, x1: e.x1 / k, y1: e.y1 / k }));
  }

  // dois leitores: inglês para nomes (mais preciso nesses prints), português para horários/dias/status
  const workers = {}, kinds = {};
  const PARAMS = {
    name: { tessedit_char_whitelist: '', tessedit_pageseg_mode: '7' },
    namePor: { tessedit_char_whitelist: '', tessedit_pageseg_mode: '7' },
    time: { tessedit_char_whitelist: '0123456789hHAaSs ', tessedit_pageseg_mode: '7' },
    header: { tessedit_char_whitelist: '0123456789SEGTRQUAIXBDOM', tessedit_pageseg_mode: '7' },
    value: { tessedit_char_whitelist: 'TFOÉERIASDYNL', tessedit_pageseg_mode: '7' },
    group: { tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', tessedit_pageseg_mode: '10' }
  };
  const LANG_OF = { name: 'eng', group: 'eng', namePor: 'por', time: 'por', header: 'por', value: 'por' };
  async function getWorker(lang, onStatus) {
    if (workers[lang]) return workers[lang];
    onStatus && onStatus('Preparando leitor…');
    workers[lang] = (async () => {
      const w = await Tesseract.createWorker(lang, 1, {
        workerPath: base + 'vendor/worker.min.js',
        corePath: base + 'vendor/core/',
        langPath: base + 'lang',
        gzip: false,
        cacheMethod: 'none',
        workerBlobURL: false
      });
      await w.setParameters({ tessedit_pageseg_mode: '7', user_defined_dpi: '300' });
      return w;
    })();
    return workers[lang];
  }

  const scratch = document.createElement('canvas');
  async function tessOCR(cell, kind) {
    const lang = LANG_OF[kind] || 'por';
    const w = await getWorker(lang);
    if (kinds[lang] !== kind) { await w.setParameters(PARAMS[kind]); kinds[lang] = kind; }
    scratch.width = cell.width; scratch.height = cell.height;
    scratch.getContext('2d').putImageData(new ImageData(cell.data, cell.width, cell.height), 0, 0);
    const t0 = performance.now();
    const r = await w.recognize(scratch);
    const st = (window.__ocrStats = window.__ocrStats || {}); const k = st[kind] = st[kind] || { n: 0, ms: 0 }; k.n++; k.ms += performance.now() - t0;
    return { text: r.data.text, conf: r.data.confidence };
  }

  async function decode(file) {
    try { return await createImageBitmap(file); } catch (e) {
      // Safari/HEIC: usa <img> como alternativa
      const url = URL.createObjectURL(file);
      try {
        const im = new Image(); im.src = url; await im.decode(); return im;
      } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    }
  }
  async function fileToCanvas(file) {
    const bmp = await decode(file);
    let w = bmp.naturalWidth || bmp.width, h = bmp.naturalHeight || bmp.height;
    const max = 2600;
    if (w > max) { h = Math.round(h * max / w); w = max; }
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const cx = c.getContext('2d', { willReadFrequently: true });
    cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h);
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(bmp, 0, 0, w, h);
    return c;
  }

  async function readImage(file, onProgress, onStatus) {
    const canvas = await fileToCanvas(file);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    onStatus && onStatus('Lendo a imagem…');
    let elements = [];
    try { elements = await nativeElements(canvas); } catch (e) { elements = []; }
    await Promise.all([getWorker('por', onStatus), getWorker('eng', onStatus)]);
    onStatus && onStatus('Montando a escala…');
    const res = await EscalaEngine.readSchedule(img, tessOCR, { elements, onProgress });
    res.thumb = canvas.toDataURL('image/jpeg', 0.7);
    res.engine = elements.length ? 'ML Kit + Tesseract' : 'Tesseract';
    return res;
  }

  window.EscalaOCR = { readImage, hasNative, preload: () => Promise.all([getWorker('por'), getWorker('eng')]).catch(() => {}) };
})();
