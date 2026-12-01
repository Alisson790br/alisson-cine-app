/* Carrinho Certo — leitor de etiquetas (modelo Assaí e similares).
   Entrada: linhas do OCR [{t:texto, x, y, w, h}] (pixels).
   Saída: {name, varejo, atac, atMin, cartao, kg} */
(function (root) {
  const strip = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  // rótulos das caixas de preço
  const KW = {
    cartao: /PASSA[I1L]|CRED\b|CARTA[O0]/,
    atac: /ATACAD|ATAC\b/,
    varejo: /[VW]AREJ|AREJO\b/
  };
  // linhas que nunca são nome do produto
  const NOT_NAME = /VAREJ|AREJO|ATACAD|CART|PASSA[I1]|CRED\b|A PARTIR|ACIMA DE|R\$|PRECO|UNIDADE|EMISSAO|REF\b|LT\/KG|APROVEITE|OFERTA|ASSAI|ATACADISTA|^LJ\b|VALIDO|^KG$|^UN$/;
  // preços de embalagem fechada (fardo, amarrado, caixa, display, pacote) — ignorar
  const PACK = /^\s*(FD|AM|CX|DP|PC|PCT|FARDO|CAIXA|DZ|KIT)\s*\d{1,3}\b/;

  const fixDigits = s => s.replace(/(?<=\d\s?[,.]\s?\d?)O|O(?=\s?[,.]\s?\d)|(?<=\d)O(?=\d)/g, '0');

  function prepare(lines) {
    lines = (lines || []).filter(l => l && l.t && l.t.trim())
      .map(l => ({ x: 0, y: 0, w: 0, h: 10, ...l, s: fixDigits(strip(l.t))
        .replace(/\b\d{1,2}\s*[\/.-]\s*\d{1,2}\s*[\/.-]\s*\d{2,4}\b,?/g, ' ')     // datas 30/11/2026
        .replace(/\b\d{1,2}\s*:\s*\d{2}(\s*:\s*\d{2})?\b/g, ' ')                  // horas 22:22
        .replace(/\b(19|20)\d{2}\s*,\s*(?=\d)/g, ' ')                                 // "2026, 22"
        .replace(/\s+/g, ' ').trim() }));
    // Tudo abaixo de "Preco Ref. LT/KG" é preço de referência por kg/litro: corta.
    const ref = lines.find(l => /PRECO\s*REF|REF\.?\s*LT|LT\s*\/\s*KG/.test(l.s));
    if (ref) lines = lines.filter(l => l === ref || l.y < ref.y - (ref.h || 10) * 0.3 || l.x > ref.x + (ref.w || 100) * 2.2);
    return lines;
  }

  // só aceita número como preço se a linha for só o preço, ou tiver R$ / rótulo de preço
  const PURE = /^[^A-Z0-9]{0,3}(R\s?\$|RS|R5)?\s*\d{1,4}\s*[,.]\s*\d{2}[^A-Z0-9]{0,3}$/;
  const PRICE_CTX = /R\s?\$|VAREJ|ATACAD|PASSA[I1]|CRED\b|CARTA[O0]|PRECO|POR\s*UNID|A UNIDADE|\bKG\b|OFERTA|PROMO/;
  function findPrices(lines) {
    const out = [];
    lines.forEach((l, i) => {
      const s = l.s;
      if (PACK.test(s)) return;
      if (!PURE.test(s) && !PRICE_CTX.test(s)) return;
      if (l.c != null && l.c < 50 && !PRICE_CTX.test(s)) return;   // leitura incerta sem contexto
      if (/\bPOR\s*(KG|L|LT|LITRO|100\s*G|M)\b.*\d|\/\s*(KG|L|LT|100G)\b.*\d/.test(s)) return;
      const re = /(R\$\s*)?(\d{1,4})\s*[,.]\s*(\d{2})(?!\d)|R\$\s*(\d{1,4})\s+(\d{2})(?!\d)/g;
      let m;
      while ((m = re.exec(s))) {
        const v = m[2] ? +(m[2] + '.' + m[3]) : +(m[4] + '.' + m[5]);
        if (v > 0 && v < 5000) out.push({ v, line: i, x: l.x, y: l.y, h: l.h, w: l.w });
      }
    });
    if (!out.length) return out;
    // Preços da etiqueta são os maiores números; os pequenos são de embalagem/referência.
    const maxH = Math.max(...out.map(p => p.h || 1));
    return out.filter(p => (p.h || 1) >= maxH * 0.5);
  }

  // "A PARTIR DE 10 UNIDADES" pode vir em 1, 2 ou 3 linhas
  function findMinQty(lines) {
    const ok = n => n >= 2 && n <= 999;
    const tryText = s => {
      const m = s.match(/(A ?PARTIR DE|ACIMA DE|LEVANDO|MINIMO|COMPRANDO)\s*(\d{1,3})/) ||
                s.match(/(\d{1,3})\s*(UN|UND|UNID|UNIDADES|UNIDS)\b/);
      return m ? +(/^\d+$/.test(m[2]) ? m[2] : m[1]) : 0;
    };
    const idx = lines.findIndex(l => /A ?PARTIR|ACIMA DE|LEVANDO|MINIMO/.test(l.s));
    if (idx >= 0) {
      const a = lines[idx];
      let n = tryText(a.s); if (ok(n)) return n;
      const below = lines.filter(l => l.y > a.y && l.y < a.y + (a.h || 10) * 3 &&
        Math.abs((l.x + l.w / 2) - (a.x + a.w / 2)) < Math.max(a.w, 60)).sort((p, q) => p.y - q.y);
      for (const l of below) { const m = l.s.match(/^(\d{1,3})$/); if (m && ok(+m[1])) return +m[1]; n = tryText(l.s); if (ok(n)) return n; }
    }
    for (const l of lines) { if (PACK.test(l.s)) continue; const n = tryText(l.s); if (ok(n)) return n; }
    return 0;
  }

  function findName(lines, anchorY) {
    const isName = l => {
      const s = l.s, letters = (s.match(/[A-Z]/g) || []).length;
      return s.length >= 3 && letters >= 3 && letters / s.replace(/\s/g, '').length >= 0.5 &&
        !NOT_NAME.test(s) && !PACK.test(s) && !/\d{8,}/.test(s);
    };
    const key = s => s.replace(/[^A-Z0-9]/g, '');
    const cand = lines.filter(isName);
    // 1) Assaí imprime o nome duas vezes (grande e pequeno): esse é o nome
    for (let i = 0; i < cand.length; i++) for (let j = i + 1; j < cand.length; j++) {
      const a = key(cand[i].s), b = key(cand[j].s);
      if (a.length >= 6 && b.length >= 6 && (a === b || a.startsWith(b) || b.startsWith(a)))
        return (a.length > b.length ? cand[i] : a.length < b.length ? cand[j] : (cand[i].h >= cand[j].h ? cand[i] : cand[j])).t;
    }
    // 2) senão, linhas em MAIÚSCULAS logo acima dos preços
    let above = cand.filter(l => l.y < anchorY);
    if (!above.length) above = cand;
    above.sort((a, b) => b.y - a.y);
    const upper = above.filter(l => { const u = l.t.replace(/[^A-Za-zÀ-ÿ]/g, ''); return u.length >= 3 && (u.match(/[A-ZÀ-Þ]/g) || []).length / u.length >= 0.75; });
    const pool = upper.length ? upper : above;
    const picked = [];
    for (const l of pool) {
      if (!picked.length) { picked.push(l); continue; }
      const prev = picked[picked.length - 1];
      if (picked.length < 2 && prev.y - (l.y + l.h) <= Math.max(prev.h, l.h) * 1.2) picked.push(l); else break;
    }
    picked.sort((a, b) => a.y - b.y);
    // nome grande em cima e repetição pequena embaixo: fica só o grande
    if (picked.length === 2 && picked[0].h >= picked[1].h * 1.8) picked.pop();
    return picked.map(l => l.t.trim()).join(' ');
  }

  // OCR costuma ler "500g" como "5009" ou "4001"
  const fixWeight = n => n.replace(/\b(\d{1,3}0)[9gq01]\b(?=\s*$|\s+[A-Za-z(c]|\))/g, (m, a) => a + 'g').replace(/\b(\d+)\s?(9)\b$/, (m, a) => /0$/.test(a) ? a + 'g' : m);
  const nice = n => fixWeight(n).replace(/\s+/g, ' ').replace(/[|_*#~]/g, '').trim().toLowerCase()
    .replace(/(^|\s)(\S)/g, (m, a, b) => a + b.toUpperCase())
    .replace(/\b(\d+(?:,\d+)?)(kg|g|ml|l|un)\b/gi, (m, n, u) => n + (/^l$/i.test(u) ? 'L' : u.toLowerCase()))
    .replace(/\bC\/(\d+)/gi, 'c/$1').replace(/\b(Xxg|Xg|Xxxg|Pp|Rn|Gg)\b/g, s => s.toUpperCase());

  function parse(input) {
    const lines = prepare(input);
    const res = { name: '', varejo: 0, atac: 0, atMin: 0, cartao: 0, kg: false };
    if (!lines.length) return res;
    let prices = findPrices(lines);
    // sem nenhum sinal de etiqueta (R$, VAREJO, PREÇO…) só aceita um preço grande e nítido
    const hasCtx = lines.some(l => PRICE_CTX.test(l.s));
    if (!hasCtx) {
      const maxH = Math.max(0, ...lines.filter(l => l.c == null || l.c >= 60).map(l => l.h || 0));
      prices = prices.filter(p => { const l = lines[p.line]; return PURE.test(l.s) && (l.c == null || l.c >= 85) && (p.h || 0) >= maxH * 0.6; });
      if (prices.length > 1) prices = [];   // vários números soltos sem rótulo = não é etiqueta
    }

    const keys = [];
    lines.forEach((l, i) => { for (const k of ['cartao', 'atac', 'varejo']) if (KW[k].test(l.s)) { keys.push({ k, i, x: l.x, y: l.y, w: l.w, h: l.h }); break; } });

    // associa preço ↔ rótulo: rótulo na mesma linha, ou logo acima na mesma coluna
    const pairs = [];
    prices.forEach((p, pi) => keys.forEach((k, ki) => {
      let d;
      if (k.i === p.line) d = 0;
      else {
        const dy = p.y - k.y, cx = Math.abs((p.x + p.w / 2) - (k.x + k.w / 2));
        if (dy < -(k.h || 10) * 1.5) return;
        d = Math.abs(dy) + cx * 0.6 + (dy < 0 ? 40 : 0);
      }
      pairs.push({ pi, ki, d });
    }));
    pairs.sort((a, b) => a.d - b.d);
    const usedP = new Set(), got = {};
    for (const { pi, ki } of pairs) {
      const k = keys[ki].k;
      if (usedP.has(pi) || got[k] != null) continue;
      usedP.add(pi); got[k] = prices[pi].v;
    }
    // preços sem rótulo ("Preco Por Unidade" ou plaquinha): o maior é o varejo
    const free = prices.filter((_, i) => !usedP.has(i)).sort((a, b) => b.h - a.h || b.v - a.v);
    if (got.varejo == null && free.length) got.varejo = free.shift().v;
    // preço sem rótulo perto de "A PARTIR DE / ACIMA DE" = atacado
    if (got.atac == null && free.length && lines.some(l => /A ?PARTIR|ACIMA DE|LEVANDO/.test(l.s))) {
      const lower = free.filter(p => !got.varejo || p.v < got.varejo).sort((a, b) => b.h - a.h)[0];
      if (lower) { got.atac = lower.v; free.splice(free.indexOf(lower), 1); }
    }
    if (got.varejo == null) { const all = Object.entries(got).sort((a, b) => b[1] - a[1]); if (all.length) { got.varejo = all[0][1]; delete got[all[0][0]]; } }

    res.varejo = got.varejo || 0;
    res.atac = got.atac && got.atac < res.varejo ? got.atac : 0;
    res.cartao = got.cartao && got.cartao < res.varejo ? got.cartao : 0;
    if (res.atac) res.atMin = findMinQty(lines) || 3;

    // vendido por quilo? (placa com KG perto do preço e sem "Preco Por Unidade")
    if (res.varejo && !lines.some(l => /PRECO POR UNIDADE|A UNIDADE/.test(l.s))) {
      const big = [...prices].sort((a, b) => b.h - a.h)[0];
      res.kg = lines.some(l => /(^|\s|\/|\$)KG\b|\bQUILO|\bKILO/.test(l.s) && !/LT\/KG|REF|POR\s*KG.*\d/.test(l.s) &&
        (!big || Math.abs(l.y - big.y) < (big.h || 20) * 3));
    }

    const anchorY = Math.min(Infinity, ...prices.map(p => p.y), ...keys.map(k => k.y),
      ...lines.filter(l => /PRECO POR UNIDADE/.test(l.s)).map(l => l.y));
    res.name = res.varejo ? nice(findName(lines, anchorY)) : '';
    return res;
  }

  root.parseLabel = parse;
  if (typeof module !== 'undefined') module.exports = parse;
})(typeof window !== 'undefined' ? window : globalThis);
