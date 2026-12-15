/* Motor de leitura de escalas (grade estilo Excel).
 * Funciona no navegador/WebView e no Node (testes).
 * Entrada: imagem RGBA {data, width, height} + função ocr(cellImage, kind) assíncrona.
 */
(function (root) {
  'use strict';

  const WEEKDAYS = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB'];
  const VALUE_CODES = ['T', 'FO', 'FÉRIAS', 'DAYOFF', 'FONATAL', 'FOANO'];

  function norm(s) {
    return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  }

  // ---------- pixels ----------
  function px(img, x, y) {
    const i = (y * img.width + x) * 4;
    return [img.data[i], img.data[i + 1], img.data[i + 2]];
  }
  function isLinePx(img, x, y) {
    const [r, g, b] = px(img, x, y);
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    return mx < 200 && mx - mn < 45;
  }
  // cinza "de leitura": fundos vivos (amarelo, vermelho dos comentários) viram branco; texto de qualquer cor escura fica escuro
  function inkGray(r, g, b) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx > 190 && mx - mn > 90) return 255;
    return 0.299 * r + 0.587 * g + 0.114 * b;
  }
  function isInk(img, x, y) {
    const [r, g, b] = px(img, x, y);
    return inkGray(r, g, b) < 165;
  }

  // ---------- grade ----------
  function longestRun(arr) {
    let best = 0, cur = 0;
    for (const v of arr) { cur = v ? cur + 1 : 0; if (cur > best) best = cur; }
    return best;
  }
  function groupLines(idx) {
    const out = [];
    for (const v of idx) {
      const last = out[out.length - 1];
      if (last && v - last.end <= 2) last.end = v; else out.push({ start: v, end: v });
    }
    return out.map(l => ({ start: l.start, end: l.end, mid: (l.start + l.end) / 2 }));
  }

  function lumaOf(img) {
    const n = img.width * img.height, L = new Float32Array(n), d = img.data;
    for (let i = 0, j = 0; i < n; i++, j += 4) L[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
    return L;
  }
  // máscaras de "linha": pixel mais escuro que os vizinhos a 3px (funciona com JPEG, fundo colorido e linhas cinzas)
  function lineMasks(img) {
    const W = img.width, H = img.height, L = lumaOf(img);
    const hm = new Uint8Array(W * H), vm = new Uint8Array(W * H);
    const k = 3, th = 18;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, v = L[i];
      if (v > 225) continue;
      const up = y >= k ? L[i - k * W] : 255, dn = y < H - k ? L[i + k * W] : 255;
      if (Math.max(up, dn) - v > th && Math.min(up, dn) - v > th * 0.5) hm[i] = 1;
      const lf = x >= k ? L[i - k] : 255, rt = x < W - k ? L[i + k] : 255;
      if (Math.max(lf, rt) - v > th && Math.min(lf, rt) - v > th * 0.5) vm[i] = 1;
    }
    return { hm, vm, L };
  }
  function runWithGaps(get, n, gap) {
    let best = 0, cur = 0, miss = 0;
    for (let i = 0; i < n; i++) {
      if (get(i)) { cur += 1 + miss; miss = 0; if (cur > best) best = cur; }
      else if (cur > 0 && miss < gap) miss++;
      else { cur = 0; miss = 0; }
    }
    return best;
  }

  // ângulo de inclinação (graus) pela projeção das linhas horizontais
  function estimateSkew(img) {
    const W = img.width, H = img.height;
    const { hm } = lineMasks(img);
    const pts = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x += 2) if (hm[y * W + x]) pts.push(x, y);
    if (pts.length < 200) return 0;
    let best = 0, bestScore = -1;
    for (let a = -4; a <= 4.001; a += 0.1) {
      const t = Math.tan(a * Math.PI / 180), bins = new Float32Array(H + W + 10), off = Math.ceil(W * 0.08) + 4;
      for (let i = 0; i < pts.length; i += 2) { const yy = Math.round(pts[i + 1] - pts[i] * t) + off; if (yy >= 0 && yy < bins.length) bins[yy]++; }
      let sc = 0; for (const v of bins) sc += v * v;
      if (sc > bestScore) { bestScore = sc; best = a; }
    }
    return Math.abs(best) < 0.15 ? 0 : -best;
  }

  // transforma imagem: rotação (graus) + escala, interpolação bilinear; fundo branco
  function transformImage(img, deg, scale) {
    const W = img.width, H = img.height;
    const W2 = Math.round(W * scale), H2 = Math.round(H * scale);
    const out = new Uint8ClampedArray(W2 * H2 * 4);
    const t = -deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
    const cx = W / 2, cy = H / 2, cx2 = W2 / 2, cy2 = H2 / 2, d = img.data;
    for (let Y = 0; Y < H2; Y++) for (let X = 0; X < W2; X++) {
      const ux = (X + 0.5 - cx2) / scale, uy = (Y + 0.5 - cy2) / scale;
      const sx = c * ux - s * uy + cx - 0.5, sy = s * ux + c * uy + cy - 0.5;
      const o = (Y * W2 + X) * 4;
      if (sx < 0 || sy < 0 || sx > W - 1 || sy > H - 1) { out[o] = out[o + 1] = out[o + 2] = 255; out[o + 3] = 255; continue; }
      const ix = Math.floor(sx), iy = Math.floor(sy), fx = sx - ix, fy = sy - iy;
      const i00 = (iy * W + ix) * 4, i10 = i00 + (ix < W - 1 ? 4 : 0), i01 = i00 + (iy < H - 1 ? W * 4 : 0), i11 = i01 + (ix < W - 1 ? 4 : 0);
      for (let ch = 0; ch < 3; ch++) out[o + ch] = d[i00 + ch] * (1 - fx) * (1 - fy) + d[i10 + ch] * fx * (1 - fy) + d[i01 + ch] * (1 - fx) * fy + d[i11 + ch] * fx * fy;
      out[o + 3] = 255;
    }
    const map = (x, y) => { const ux = x + 0.5 - cx, uy = y + 0.5 - cy; return [(Math.cos(-t) * ux - Math.sin(-t) * uy) * scale + cx2 - 0.5, (Math.sin(-t) * ux + Math.cos(-t) * uy) * scale + cy2 - 0.5]; };
    return { img: { data: out, width: W2, height: H2 }, map };
  }

  function detectGrid(img) {
    const W = img.width, H = img.height;
    const { hm, vm } = lineMasks(img);
    const hIdx = [], vIdx = [];
    for (let y = 0; y < H; y++) if (runWithGaps(x => hm[y * W + x] || (y > 0 && hm[(y - 1) * W + x]), W, 4) > W * 0.35) hIdx.push(y);
    for (let x = 0; x < W; x++) if (runWithGaps(y => vm[y * W + x] || (x > 0 && vm[y * W + x - 1]), H, 4) > H * 0.35) vIdx.push(x);
    let hl = groupLines(hIdx), vl = groupLines(vIdx);
    if (!hl.length || hl[0].start > 8) hl.unshift({ start: -1, end: -1, mid: -1 });
    if (hl[hl.length - 1].end < H - 9) hl.push({ start: H, end: H, mid: H });
    if (!vl.length || vl[0].start > 8) vl.unshift({ start: -1, end: -1, mid: -1 });
    if (vl[vl.length - 1].end < W - 9) vl.push({ start: W, end: W, mid: W });

    const rows = [], cols = [];
    for (let i = 0; i < hl.length - 1; i++) {
      const y0 = hl[i].end + 1, y1 = hl[i + 1].start - 1;
      if (y1 - y0 >= 8) rows.push({ y0, y1 });
    }
    for (let i = 0; i < vl.length - 1; i++) {
      const x0 = vl[i].end + 1, x1 = vl[i + 1].start - 1;
      if (x1 - x0 >= 8) cols.push({ x0, x1 });
    }
    return { rows, cols };
  }

  // normaliza a imagem: endireita e ajusta o tamanho para linhas de ~38px
  function normalize(img, elements) {
    let tf = null;
    const deg = estimateSkew(img);
    let g = detectGrid(deg ? transformImage(img, deg, 1).img : img);
    const g0 = g;
    const hs = g.rows.map(r => r.y1 - r.y0).sort((a, b) => a - b);
    const med = hs.length ? hs[hs.length >> 1] : 30;
    let scale = 1;
    if (med < 32) scale = Math.min(3, 38 / med);
    else if (med > 70) scale = 44 / med;
    if (deg || Math.abs(scale - 1) > 0.05) {
      tf = transformImage(img, deg, scale);
      img = tf.img;
    }
    let els = elements || [];
    if (tf && els.length) els = els.map(e => { const [a, b] = tf.map(e.x0, e.y0), [c, d] = tf.map(e.x1, e.y1); return { text: e.text, x0: Math.min(a, c), y0: Math.min(b, d), x1: Math.max(a, c), y1: Math.max(b, d) }; });
    // grade detectada antes de ampliar, convertida para a escala nova (linhas finas às vezes somem ao ampliar)
    const sc = v => Math.round((v + 0.5) * scale - 0.5);
    const grid0 = scale > 1.05 ? { rows: g0.rows.map(r => ({ y0: sc(r.y0) + 1, y1: sc(r.y1) - 1 })), cols: g0.cols.map(c => ({ x0: sc(c.x0) + 1, x1: sc(c.x1) - 1 })) } : null;
    return { img, elements: els, deg, scale, grid0 };
  }

  // ---------- análise de tinta de uma célula ----------
  function cellInk(img, r, c) {
    const m = 2;
    const x0 = c.x0 + m, x1 = c.x1 - m, y0 = r.y0 + 1, y1 = r.y1 - 1;
    const w = Math.max(0, x1 - x0 + 1), h = Math.max(0, y1 - y0 + 1);
    const mask = new Uint8Array(w * h);
    let count = 0, bx0 = w, by0 = h, bx1 = -1, by1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (isInk(img, x0 + x, y0 + y)) {
        mask[y * w + x] = 1; count++;
        if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
      }
    }
    // componentes conectados (8-viz.)
    const lab = new Int32Array(w * h); const comps = [];
    for (let i = 0; i < w * h; i++) {
      if (!mask[i] || lab[i]) continue;
      const id = comps.length + 1; const st = [i]; lab[i] = id;
      let n = 0, cx0 = w, cy0 = h, cx1 = 0, cy1 = 0;
      while (st.length) {
        const p = st.pop(); n++;
        const px_ = p % w, py_ = (p / w) | 0;
        if (px_ < cx0) cx0 = px_; if (px_ > cx1) cx1 = px_; if (py_ < cy0) cy0 = py_; if (py_ > cy1) cy1 = py_;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = px_ + dx, ny = py_ + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const q = ny * w + nx;
          if (mask[q] && !lab[q]) { lab[q] = id; st.push(q); }
        }
      }
      const isRule = cy0 <= 1 && cy1 >= h - 2 && (cx1 - cx0 + 1) <= 4; // resto de linha da grade (atravessa a célula inteira)
      const isEdge = (cx1 - cx0 + 1) >= w * 0.9 && (cy1 - cy0 + 1) <= 4;
      if (n >= 2 && !isRule && !isEdge) comps.push({ n, x0: cx0, y0: cy0, x1: cx1, y1: cy1 });
    }
    // agrupa componentes que se sobrepõem na horizontal (ex.: acento do É, ponto do i)
    comps.sort((a, b) => a.x0 - b.x0);
    const glyphs = [];
    for (const k of comps) {
      const g = glyphs[glyphs.length - 1];
      const ov = g ? Math.min(g.x1, k.x1) - Math.max(g.x0, k.x0) : -1;
      if (g && ov >= Math.min(k.x1 - k.x0, g.x1 - g.x0) * 0.5) {
        g.x0 = Math.min(g.x0, k.x0); g.x1 = Math.max(g.x1, k.x1); g.y0 = Math.min(g.y0, k.y0); g.y1 = Math.max(g.y1, k.y1); g.n += k.n; g.parts++;
      } else glyphs.push(Object.assign({ parts: 1 }, k));
    }
    if (comps.length) {
      bx0 = Math.min(...comps.map(c => c.x0)); bx1 = Math.max(...comps.map(c => c.x1));
      by0 = Math.min(...comps.map(c => c.y0)); by1 = Math.max(...comps.map(c => c.y1));
      count = comps.reduce((a, c) => a + c.n, 0);
    } else count = 0;
    return {
      count, w, h, glyphs,
      bbox: count ? { x0: bx0, y0: by0, x1: bx1, y1: by1, w: bx1 - bx0 + 1, h: by1 - by0 + 1 } : null,
      accent: glyphs.some(g => g.parts > 1),
      rect: { x0, y0, x1, y1 }
    };
  }

  // classificação de um valor da escala pelo formato das letras
  function shapeValue(ink) {
    if (!ink.bbox || ink.count < 6 || ink.bbox.h < 4) return { code: '', sure: true };
    const n = ink.glyphs.length, ar = ink.bbox.w / ink.bbox.h;
    // proporção largura/altura da palavra: T ≈ 0.9, FO ≈ 1.9, FÉRIAS/DAYOFF ≥ 4
    if (ar < 1.2 && n <= 2) return { code: 'T', sure: n === 1 };
    if (ar >= 1.35 && ar < 2.7 && n <= 3) return { code: 'FO', sure: n === 2 || (ar > 1.5 && ar < 2.5) };
    if (ar >= 3.3 || n >= 5) return { code: ink.accent ? 'FÉRIAS' : 'DAYOFF', sure: false };
    return { code: ar < 1.35 ? 'T' : 'FO', sure: false };
  }

  function matchValue(text) {
    const t = norm(text).replace(/[^A-Z0-9]/g, '');
    if (!t) return null;
    if (/NAT|ATAL|NATA/.test(t)) return 'FONATAL';
    if (/^F?O?ANO$|OANO|FOAN|ANON|^.?ANO$/.test(t)) return 'FOANO';
    if (/^(T|I|7|1|L|J|Y|TT)$/.test(t)) return 'T';
    if (/^(FO|F0|EO|E0|PO|RO|FD|FQ|FC|F|O|0|FOO|FOI|TO|FG|FA)$/.test(t)) return 'FO';
    if (/FER|ERIA|RIAS|FERI/.test(t)) return 'FÉRIAS';
    if (/DAY|OFF|YOF/.test(t)) return 'DAYOFF';
    if (/^FOL/.test(t)) return 'FO';
    if (/ATEST/.test(t)) return 'ATESTADO';
    return null;
  }

  // imagem de célula binarizada e ampliada para OCR
  // targetH: altura desejada da célula ampliada (px); o OCR funciona melhor com ~70px
  function cellImage(img, r, c, targetH) {
    const pad = 12, m = 2;
    const x0 = c.x0 + m, y0 = r.y0 + 1, w = c.x1 - c.x0 - 2 * m + 1, h = r.y1 - r.y0 - 1;
    const scale = (targetH || 70) / Math.max(1, h);
    const W2 = Math.max(1, Math.round(w * scale)), H2 = Math.max(1, Math.round(h * scale));
    const W = W2 + pad * 2, H = H2 + pad * 2;
    const out = new Uint8ClampedArray(W * H * 4).fill(255);
    const g = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const [R, G, B] = px(img, x0 + x, y0 + y);
      // canal máximo: fundos coloridos (amarelo, salmão) e marcas vermelhas ficam claros; texto preto continua escuro
      const v = inkGray(R, G, B);
      g[y * w + x] = 255 * Math.pow(v / 255, 1);
    }
    // ampliação separável Lanczos-3 (mais nítida que bilinear; melhora o OCR)
    const sinc = x => x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    const lanczos = x => (x > -3 && x < 3) ? sinc(x) * sinc(x / 3) : 0;
    const weights = (n, N) => { // para cada saída, índices e pesos
      const res = [];
      const sc = N / n;
      for (let o = 0; o < N; o++) {
        const sx = (o + 0.5) / sc - 0.5, base = Math.floor(sx);
        const idx = [], wt = []; let sum = 0;
        const f = Math.min(1, sc); // reduz com filtro mais largo
        for (let k = base - Math.ceil(2 / f); k <= base + Math.ceil(3 / f); k++) { const ww = lanczos((sx - k) * f); idx.push(Math.min(n - 1, Math.max(0, k))); wt.push(ww); sum += ww; }
        res.push({ idx, wt: wt.map(v => v / sum) });
      }
      return res;
    };
    const wx = weights(w, W2), wy = weights(h, H2);
    const tmp = new Float32Array(W2 * h);
    for (let y = 0; y < h; y++) for (let X = 0; X < W2; X++) {
      const { idx, wt } = wx[X]; let v = 0;
      for (let k = 0; k < idx.length; k++) v += g[y * w + idx[k]] * wt[k];
      tmp[y * W2 + X] = v;
    }
    for (let Y = 0; Y < H2; Y++) {
      const { idx, wt } = wy[Y];
      for (let X = 0; X < W2; X++) {
        let v = 0;
        for (let k = 0; k < idx.length; k++) v += tmp[idx[k] * W2 + X] * wt[k];
        const o = ((Y + pad) * W + (X + pad)) * 4;
        out[o] = out[o + 1] = out[o + 2] = v < 0 ? 0 : v > 255 ? 255 : v; out[o + 3] = 255;
      }
    }
    return { data: out, width: W, height: H };
  }

  // ---------- textos ----------
  function parseHours(text) {
    let t = (text || '').toUpperCase().replace(/[OQD]/g, '0').replace(/[IL|]/g, '1').replace(/S(?=\d)/g, '5');
    const m = t.match(/(\d{1,2})\s*[H:.,]?\s*(\d{2})\D+?(\d{1,2})\s*[H:.,]?\s*(\d{2})/);
    if (!m) return null;
    const p = n => String(parseInt(n, 10)).padStart(2, '0');
    const h1 = +m[1], h2 = +m[3];
    if (h1 > 23 || h2 > 23 || +m[2] > 59 || +m[4] > 59) return null;
    return `${p(m[1])}:${m[2]} – ${p(m[3])}:${m[4]}`;
  }
  function parseDayNum(text) {
    const t = (text || '').replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/[^0-9]/g, '');
    if (!t) return null;
    const n = parseInt(t.slice(0, 2), 10);
    return n >= 1 && n <= 31 ? n : null;
  }
  function parseWeekday(text) {
    const t = norm(text).replace(/[^A-Z]/g, '');
    if (!t) return null;
    const fix = { SAS: 'SAB', SA8: 'SAB', 'D0M': 'DOM', 'QUL': 'QUI' };
    if (fix[t]) return WEEKDAYS.indexOf(fix[t]);
    let best = -1, bs = 0;
    WEEKDAYS.forEach((w, i) => {
      let s = 0; for (let k = 0; k < 3; k++) if (t[k] === w[k]) s++;
      if (s > bs) { bs = s; best = i; }
    });
    return bs >= 2 ? best : null;
  }
  function cleanName(text) {
    let t = (text || '').replace(/[|_\[\]{}()<>"“”'`~^*#@$%&=+\\\/;:,.!?0-9]/g, ' ').replace(/\s+/g, ' ').trim();
    // remove letras soltas no fim/início (ruído)
    t = t.split(' ').filter((w, i, a) => w.length > 1 || (a.length > 1 && /[A-ZÀ-Ý]/.test(w) && i > 0)).join(' ');
    return t.split(' ').map(w => w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w).join(' ').replace(/\b(Da|De|Do|Dos|Das|E)\b/g, s => s.toLowerCase());
  }

  // ---------- datas ----------
  function addDays(d, n) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); return x; }
  function iso(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
  function inferStart(nums, wds, today) {
    today = today || new Date();
    const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    let best = null;
    for (let off = -200; off <= 200; off++) {
      const s = addDays(base, off);
      let score = 0;
      for (let j = 0; j < nums.length; j++) {
        const d = addDays(s, j);
        if (nums[j] != null) score += d.getDate() === nums[j] ? 3 : -1;
        if (wds[j] != null) score += d.getDay() === wds[j] ? 1 : 0;
      }
      const dist = Math.abs(off);
      if (!best || score > best.score || (score === best.score && dist < best.dist)) best = { start: s, score, dist };
    }
    return best.start;
  }

  // ---------- leitura completa ----------
  async function readSchedule(img, ocr, opts) {
    opts = opts || {};
    const progress = opts.onProgress || (() => {});
    const nz = normalize(img, opts.elements);
    img = nz.img; opts = Object.assign({}, opts, { elements: nz.elements });
    let grid = detectGrid(img);
    if (nz.grid0 && nz.grid0.rows.length + nz.grid0.cols.length > grid.rows.length + grid.cols.length) grid = nz.grid0;
    const { rows } = grid;
    let cols = grid.cols;
    // recupera colunas de dias que se fundiram (linha vertical apagada na foto)
    {
      const ws = cols.map(c => c.x1 - c.x0), srt = ws.slice().sort((a, b) => a - b);
      const unit = srt[srt.length >> 1];
      const k = ws.map(w => Math.round(w / unit)), dev = ws.map((w, i) => Math.abs(w / unit - k[i]));
      let first1 = -1;
      for (let i = 0; i + 2 < cols.length; i++) if (k[i] === 1 && k[i + 1] === 1 && k[i + 2] === 1) { first1 = i; break; }
      if (first1 >= 0) {
        const out = [];
        cols.forEach((c, i) => {
          if (i >= first1 && k[i] >= 2 && k[i] <= 4 && dev[i] < 0.3) {
            const step = (c.x1 - c.x0 + 2) / k[i];
            for (let j = 0; j < k[i]; j++) out.push({ x0: Math.round(c.x0 + j * step + (j ? 1 : 0)), x1: Math.round(c.x0 + (j + 1) * step - 2), split: true });
          } else out.push(c);
        });
        cols = out;
      }
    }
    if (rows.length < 3 || cols.length < 6) throw new Error('Não encontrei a grade da escala nesta imagem. Use um print/foto reta e nítida da tabela.');

    // colunas de dias = maior sequência de colunas com larguras parecidas
    const widths = cols.map(c => c.x1 - c.x0);
    let bestRun = { s: 0, e: -1 };
    for (let s = 0; s < cols.length; s++) {
      let e = s;
      const ref = [widths[s]];
      while (e + 1 < cols.length) {
        const med = ref.slice().sort((a, b) => a - b)[ref.length >> 1];
        const w = widths[e + 1];
        if (w > med * 0.6 && w < med * 1.6) { e++; ref.push(w); } else break;
      }
      if (e - s > bestRun.e - bestRun.s) bestRun = { s, e };
    }
    let dayCols = []; for (let j = bestRun.s; j <= bestRun.e; j++) dayCols.push(j);
    if (dayCols.length < 5) throw new Error('Não identifiquei as colunas dos dias.');
    let timeCol = bestRun.s - 1 >= 0 ? bestRun.s - 1 : null;
    let nameCol = timeCol != null && timeCol - 1 >= 0 ? timeCol - 1 : null;
    const avgDayW = widths.slice(bestRun.s, bestRun.e + 1).reduce((a, b) => a + b, 0) / dayCols.length;
    if (nameCol != null && widths[nameCol] < avgDayW * 1.2) nameCol = null;

    const inks = rows.map(r => cols.map(c => cellInk(img, r, c)));
    const total = rows.length * 4 + 4; let done = 0;
    const tick = () => progress(Math.min(0.95, ++done / total));

    const ocrText = r => (r && typeof r === 'object') ? r : { text: r || '', conf: 50 };
    // textos do OCR nativo (ML Kit) já posicionados na imagem: usados como palpite forte por célula
    const els = (opts.elements || []).map(e => ({ t: e.text, cx: (e.x0 + e.x1) / 2, cy: (e.y0 + e.y1) / 2, w: e.x1 - e.x0 }));
    const hint = (ri, ci) => {
      if (!els.length) return null;
      const r = rows[ri], c = cols[ci];
      const inside = els.filter(e => e.cx >= c.x0 - 2 && e.cx <= c.x1 + 2 && e.cy >= r.y0 - 2 && e.cy <= r.y1 + 2 && e.w <= (c.x1 - c.x0) * 1.4);
      if (!inside.length) return null;
      return inside.sort((a, b) => a.cx - b.cx).map(e => e.t).join(' ');
    };
    const read = async (ri, ci, kind, scale) => {
      const ink = inks[ri][ci];
      if (!ink.bbox || ink.count < 6) return '';
      const r = ocrText(await ocr(cellImage(img, rows[ri], cols[ci], scale || 70), kind));
      return (r.text || '').trim();
    };
    // leitura em várias escalas com votação (mais robusto)
    const readVote = async (ri, ci, kind, parse) => {
      const ink = inks[ri][ci];
      if (!ink.bbox || ink.count < 6) return { raw: '', val: null };
      const votes = new Map(); let firstRaw = '';
      const h = hint(ri, ci);
      if (h) {
        const v = parse(h);
        if (v) { votes.set(v, { n: 2, conf: 190, raw: h }); firstRaw = h; }
      }
      const passes = kind === 'name'
        ? [['name', 50], ['namePor', 36], ['name', 36], ['namePor', 50], ['name', 70]]
        : [[kind, 70], [kind, 92], [kind, 115]];
      for (const [kd, sc] of passes) {
        if (votes.size === 1 && [...votes.values()][0].n >= 2 && h) break; // ML Kit já leu com sucesso
        const r = ocrText(await ocr(cellImage(img, rows[ri], cols[ci], sc), kd));
        const raw = (r.text || '').trim(); if (!firstRaw) firstRaw = raw;
        const v = parse(raw);
        if (v) { const key = kind === 'name' ? norm(v) : v; const e = votes.get(key) || { n: 0, conf: 0, raw, val: v }; e.n++; e.conf += r.conf || 0; votes.set(key, e); }
        if (kind !== 'name' && sc === 92 && votes.size === 1 && [...votes.values()][0].n === 2) break;
        if (kind === 'name' && [...votes.values()].some(e => e.n >= 3)) break; // 3 leituras iguais: decidido
      }
      let best = null;
      for (const [v, e] of votes) if (!best || e.n > best.e.n || (e.n === best.e.n && e.conf > best.e.conf)) best = { v, e };
      if (kind === 'name') { // nomes: a leitura que mais se repete (empate: maior confiança)
        best = null;
        for (const [, e] of votes) if (!best || e.n > best.n || (e.n === best.n && e.conf > best.conf)) best = e;
        return best ? { raw: best.raw, val: best.val, sure: best.n >= 2 } : { raw: firstRaw, val: null, sure: false };
      }
      return best ? { raw: best.e.raw, val: best.v, sure: best.e.n >= 2 } : { raw: firstRaw, val: null, sure: false };
    };

    // ---- rótulos do cabeçalho: Colaborador / Horário / Almoço / Grupo ----
    const LABEL = t => {
      const n = norm(t).replace(/[^A-Z]/g, '');
      if (n.length < 4) return null;
      if (/COLAB|NOME|FUNCION|ATENDENTE|OPERADOR/.test(n)) return 'name';
      if (/ALMO|INTERV|PAUSA|REFEI|LANCHE/.test(n)) return 'lunch';
      if (/HORAR|TURNO|JORNADA|EXPED|ENTRADA/.test(n)) return 'hours';
      if (/GRUP|EQUIP|TURMA|SETOR/.test(n)) return 'group';
      return null;
    };
    const roles = {};
    {
      const lastCand = Math.min(bestRun.e, bestRun.s + 2);
      for (let i = 0; i < Math.min(4, rows.length) && Object.keys(roles).length < 4; i++) {
        let found = 0;
        for (let ci = 0; ci <= lastCand; ci++) {
          if (inks[i][ci].count < 6 || Object.values(roles).includes(ci)) continue;
          const t = (hint(i, ci) && LABEL(hint(i, ci))) ? hint(i, ci) : await read(i, ci, 'name', 70);
          const r = LABEL(t);
          if (r && roles[r] == null) { roles[r] = ci; found++; }
        }
        if (found >= 2) break;
      }
      if (Object.keys(roles).length >= 2) {
        const maxRole = Math.max(...Object.values(roles));
        if (maxRole >= dayCols[0]) dayCols = dayCols.filter(j => j > maxRole);
        if (roles.name != null) nameCol = roles.name;
        timeCol = roles.hours != null ? roles.hours : null;
      }
    }
    const lunchCol = roles.lunch != null ? roles.lunch : null;
    const groupCol = roles.group != null ? roles.group : null;

    // OCR das colunas de nome/horário em todas as linhas
    const nameTxt = [], timeTxt = [], timeVal = [], nameSure = [], timeSure = [];
    for (let i = 0; i < rows.length; i++) {
      if (nameCol != null) { const r = await readVote(i, nameCol, 'name', t => { const c = cleanName(t); return c.length >= 2 ? c : null; }); nameTxt[i] = r.val || r.raw; nameSure[i] = r.sure; } else nameTxt[i] = '';
      tick();
      if (timeCol != null) { const r = await readVote(i, timeCol, 'time', parseHours); timeTxt[i] = r.raw; timeVal[i] = r.val; timeSure[i] = r.sure; } else timeTxt[i] = '';
      tick();
    }
    // Caso sem coluna de horário: a coluna antes dos dias é a de nomes
    let hasTime = timeCol != null && timeVal.filter(Boolean).length >= 1;
    if (!hasTime && timeCol != null && roles.name == null) {
      nameCol = timeCol;
      for (let i = 0; i < rows.length; i++) nameTxt[i] = timeTxt[i];
    }

    const isHeaderWord = t => /COLAB|HORARIO|NOME|FUNCION|ALMOCO|GRUPO/i.test(norm(t));
    // linhas do corpo
    const body = [];
    for (let i = 0; i < rows.length; i++) {
      const nm = cleanName(nameTxt[i]);
      const timeInk = timeCol != null && inks[i][timeCol].count >= 6;
      const valueLike = dayCols.filter(j => { const s = shapeValue(inks[i][j]); return s.code && s.code !== '?'; }).length;
      if (isHeaderWord(nameTxt[i]) || isHeaderWord(timeTxt[i])) continue;
      if (nm.length >= 2 && valueLike >= dayCols.length * 0.5 && (!hasTime || timeInk || timeVal[i])) body.push(i);
    }
    if (!body.length) throw new Error('Não encontrei colaboradores na escala.');
    const firstBody = body[0];

    // cabeçalho: números dos dias e dias da semana
    let nums = dayCols.map(() => null), wds = dayCols.map(() => null), teamName = '';
    let bestNumRow = -1, bestNumCount = 0, bestWdRow = -1, bestWdCount = 0;
    for (let i = 0; i < firstBody; i++) {
      const tn = [], tw = [];
      for (const j of dayCols) {
        const hh = hint(i, j);
        const t = (hh && (parseDayNum(hh) != null || parseWeekday(hh) != null)) ? hh : await read(i, j, 'header');
        tn.push(parseDayNum(t)); tw.push(parseWeekday(t));
      }
      const cn = tn.filter(v => v != null).length, cw = tw.filter(v => v != null).length;
      if (cn > bestNumCount) { bestNumCount = cn; bestNumRow = i; nums = tn; }
      if (cw > bestWdCount) { bestWdCount = cw; bestWdRow = i; wds = tw; }
      tick();
      // nome da equipe: texto nas colunas à esquerda do cabeçalho
      for (let ci = 0; ci < dayCols[0]; ci++) {
        if (inks[i][ci].count < 6 || cols[ci].x1 - cols[ci].x0 < avgDayW) continue;
        const t = (ci === nameCol ? nameTxt[i] : ci === timeCol ? timeTxt[i] : await read(i, ci, 'name'));
        const c = t.replace(/[^A-Za-zÀ-ÿ0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
        if (c.length >= 3 && !isHeaderWord(c) && !LABEL(c) && !teamName) teamName = c.toUpperCase();
      }
    }
    // garante leitura dos dias da semana mesmo se não houve número
    if (bestNumCount === 0 && bestWdCount === 0) throw new Error('Não consegui ler o cabeçalho dos dias.');

    const start = inferStart(nums, wds, opts.today);
    const dates = dayCols.map((_, k) => iso(addDays(start, k)));

    // grupos (A, B, C…): células com o mesmo desenho votam juntas — letras isoladas enganam o OCR
    let groupMap = null;
    const glyphSig = i => {
      const ink = inks[i][groupCol]; if (!ink.bbox) return null;
      const { rect, bbox } = ink, N = 12, sig = new Uint8Array(N * N);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const px_ = rect.x0 + bbox.x0 + Math.floor((x + 0.5) * bbox.w / N), py_ = rect.y0 + bbox.y0 + Math.floor((y + 0.5) * bbox.h / N);
        sig[y * N + x] = isInk(img, px_, py_) ? 1 : 0;
      }
      return { sig, ar: bbox.w / bbox.h };
    };
    async function groupOf(i) {
      if (!groupMap) {
        groupMap = new Map();
        const clusters = [];
        for (const r of body) {
          const g = glyphSig(r); if (!g) continue;
          let best = null, bd = 1e9;
          for (const c of clusters) { let d = 0; for (let q = 0; q < g.sig.length; q++) d += g.sig[q] !== c.sig[q]; d += Math.abs(g.ar - c.ar) * 40; if (d < bd) { bd = d; best = c; } }
          if (best && bd <= 22) best.rows.push(r); else clusters.push({ sig: g.sig, ar: g.ar, rows: [r] });
        }
        for (const c of clusters) {
          const votes = {};
          for (const r of c.rows.slice(0, 8)) for (const sc of [50, 70, 92]) {
            const t = ocrText(await ocr(cellImage(img, rows[r], cols[groupCol], sc), 'group')).text || '';
            const clean = t.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
            if (clean.length === 1) votes[clean] = (votes[clean] || 0) + 2;
            else for (const ch of new Set(clean)) votes[ch] = (votes[ch] || 0) + 1;
          }
          const win = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
          c.win = win ? win[0] : '';
        }
        // se os outros grupos são letras, um dígito parecido vira letra (8→B, 0→D…)
        const lettersUsed = clusters.some(c => /[A-Z]/.test(c.win));
        const DIG = { '8': 'B', '0': 'D', '1': 'I', '5': 'S', '2': 'Z', '6': 'G', '4': 'A' };
        for (const c of clusters) {
          if (lettersUsed && /[0-9]/.test(c.win) && DIG[c.win]) c.win = DIG[c.win];
          for (const r of c.rows) groupMap.set(r, c.win);
        }
      }
      return groupMap.get(i) || '';
    }

    // valores
    const members = [];
    const uncertain = [];
    for (const i of body) {
      const days = {};
      for (let k = 0; k < dayCols.length; k++) {
        const j = dayCols[k];
        const ink = inks[i][j];
        let s = shapeValue(ink), code = s.code;
        if (!s.sure) {
          const r = await readVote(i, j, 'value', matchValue);
          const m = r.val;
          if (m) code = m; else if (s.code === '?') code = norm(r.raw).replace(/[^A-Z]/g, '') || '?';
          if (!m || !r.sure) uncertain.push(`${i}:${k}`);
        }
        if (!code || code === '?') uncertain.push(`${i}:${k}`);
        days[dates[k]] = code;
      }
      const hours = hasTime ? (timeVal[i] || timeTxt[i]) : '';
      if (hasTime && !timeSure[i]) uncertain.push(`${i}:hours`);
      if (!nameSure[i]) uncertain.push(`${i}:name`);
      let lunch = '', group = '';
      if (lunchCol != null) { const r = await readVote(i, lunchCol, 'time', parseHours); lunch = r.val || r.raw || ''; }
      if (groupCol != null) group = (await groupOf(i)) || '';
      members.push({ name: cleanName(nameTxt[i]), hours, lunch, group, days, rowIndex: i });
      tick();
    }
    progress(1);
    return { teamName, dates, members, uncertain, debug: { rows: rows.length, cols: cols.length, dayCols, nameCol, timeCol, lunchCol, groupCol, nums, wds } };
  }

  const api = { readSchedule, detectGrid, normalize, estimateSkew, transformImage, cellInk, cellImage, shapeValue, matchValue, parseHours, parseDayNum, parseWeekday, cleanName, inferStart, iso, addDays, norm, VALUE_CODES, WEEKDAYS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.EscalaEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
