/* Contas Alisson — interface */
(function () {
  'use strict';
  const C = window.Core;
  const $ = s => document.querySelector(s);
  const h = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const TIPOS = { fixa: 'Fixa', variavel: 'Varia todo mês', parcelada: 'Parcelada', avulsa: 'Só uma vez' };
  const nomeMes = s => { const [y, m] = s.split('-').map(Number); return MESES[m - 1] + ' ' + y; };
  const mesCurto = s => MESES[+s.split('-')[1] - 1].slice(0, 3);
  const hojeD = () => new Date();
  const hojeYM = () => C.ymDe(hojeD());
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const dataLonga = d => SEM[d.getDay()] + ', ' + d.getDate() + ' de ' + MESES[d.getMonth()];
  const compacto = v => v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1).replace('.', ',') + 'k' : String(Math.round(v));
  const vib = () => { try { navigator.vibrate && navigator.vibrate(12); } catch (e) {} };

  // ---------------- dados ----------------
  const VERSAO = '1.2';
  const KEY = 'contas-alisson-v1';
  const PADRAO = () => ({ v: 1, bills: [], mes: {}, cfg: { renda: 0, avisos: [1, 0], hora: 9 }, agenda: {} });
  function carregar() {
    try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && Array.isArray(s.bills)) return Object.assign(PADRAO(), s, { cfg: Object.assign(PADRAO().cfg, s.cfg || {}) }); } catch (e) {}
    return PADRAO();
  }
  let st = carregar();
  function salvar() {
    try { localStorage.setItem(KEY, JSON.stringify(st)); }
    catch (e) { aviso('Não foi possível salvar', 'O armazenamento do aparelho está cheio. Faça um backup em Ajustes e apague anexos grandes.'); }
  }
  const reg = (id, s, criar) => { if (!st.mes[id]) { if (!criar) return null; st.mes[id] = {}; } if (!st.mes[id][s] && criar) st.mes[id][s] = {}; return st.mes[id][s] || null; };
  const limparReg = (id, s) => { const r = st.mes[id] && st.mes[id][s]; if (r && !Object.keys(r).some(k => r[k] != null && !(Array.isArray(r[k]) && !r[k].length))) { delete st.mes[id][s]; } };

  // anexos ficam no IndexedDB (fotos/PDF), fora do localStorage
  const DB = (() => {
    let p;
    const db = () => p || (p = new Promise((res, rej) => {
      const r = indexedDB.open('contas-alisson', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('anexos', { keyPath: 'id' });
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
    const tx = (mode, fn) => db().then(d => new Promise((res, rej) => {
      const t = d.transaction('anexos', mode); const q = fn(t.objectStore('anexos'));
      t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error);
    }));
    return { put: o => tx('readwrite', s => s.put(o)), get: id => tx('readonly', s => s.get(id)), del: id => tx('readwrite', s => s.delete(id)), all: () => tx('readonly', s => s.getAll()), clear: () => tx('readwrite', s => s.clear()) };
  })();
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}

  // ---------------- estado da tela ----------------
  let mesV = hojeYM(), aba = 'mes', filtro = 'todas', diaSel = null, busca = '', animar = null; // animar = 'AAAA-MM-DD' do carimbo novo

  // ---------------- utilidades de interface ----------------
  let toastT;
  function toast(msg, desfazer) {
    const t = $('#toast');
    t.innerHTML = '<span>' + h(msg) + '</span>' + (desfazer ? '<button>Desfazer</button>' : '');
    if (desfazer) t.querySelector('button').onclick = () => { t.classList.remove('on'); desfazer(); };
    t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), desfazer ? 4500 : 2600);
  }
  function perguntar(titulo, texto, botoes) { // botoes: [{t, v, cls}]
    return new Promise(res => {
      const m = $('#modal'), b = $('#modalBox');
      b.innerHTML = '<h3>' + h(titulo) + '</h3>' + (texto ? '<p>' + texto + '</p>' : '') + botoes.map((x, i) => '<button class="btn sm ' + (x.cls || '') + '" data-i="' + i + '">' + h(x.t) + '</button>').join('');
      b.querySelectorAll('button').forEach(el => el.onclick = () => { m.classList.remove('on'); res(botoes[+el.dataset.i].v); });
      m.onclick = e => { if (e.target === m) { m.classList.remove('on'); res(null); } };
      m.classList.add('on');
    });
  }
  const aviso = (t, x) => perguntar(t, h(x), [{ t: 'Entendi', v: 1, cls: 'pri' }]);

  let sheetFechar = null;
  function abrirSheet(html, aoFechar) {
    const s = $('#sheet');
    s.innerHTML = '<div class="grab"></div>' + html; s.scrollTop = 0;
    $('#ov').classList.add('on'); s.classList.add('on'); document.body.style.overflow = 'hidden';
    sheetFechar = aoFechar || null;
    s.querySelectorAll('[data-x]').forEach(b => b.onclick = fecharSheet);
    return s;
  }
  function fecharSheet() {
    $('#ov').classList.remove('on'); $('#sheet').classList.remove('on'); document.body.style.overflow = '';
    const f = sheetFechar; sheetFechar = null; if (f) f();
  }
  $('#ov').onclick = fecharSheet;
  // arrastar a alça para baixo fecha
  (() => { let y0 = null; const s = $('#sheet');
    s.addEventListener('touchstart', e => { y0 = s.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
    s.addEventListener('touchend', e => { if (y0 != null && e.changedTouches[0].clientY - y0 > 110 && s.scrollTop <= 0) fecharSheet(); y0 = null; }, { passive: true });
  })();

  function campoValor(inp, valor) {
    const set = c => { inp.dataset.c = c; inp.value = c ? C.brl(c / 100) : ''; };
    set(Math.round((valor || 0) * 100));
    inp.addEventListener('input', () => set(C.centavosDe(inp.value)));
    return () => (+inp.dataset.c || 0) / 100;
  }

  // ---------------- cálculos do mês ----------------
  function totais(lista) {
    const t = { total: 0, pago: 0, aPagar: 0, atrasado: 0, n: lista.length, nPagas: 0 };
    for (const o of lista) {
      t.total += o.valor;
      if (o.status === 'paga') { t.pago += o.valor; t.nPagas++; }
      else { t.aPagar += o.valor; if (o.status === 'atrasada') t.atrasado += o.valor; }
    }
    return t;
  }
  // contas não pagas de meses anteriores (até 24 meses)
  function atrasadasAnteriores() {
    const hoje = hojeD(), atual = hojeYM(), out = [];
    for (let i = 1; i <= 24; i++) {
      const s = C.ymAdd(atual, -i);
      for (const o of C.contasDoMes(st, s, hoje)) if (o.status !== 'paga') out.push(o);
    }
    return out.sort((a, b) => a.data - b.data);
  }

  function insights(lista, s, t) {
    const out = [];
    if (!lista.length) return out;
    const dim = C.diasNoMes(s);
    const q1 = lista.filter(o => o.dia <= 15).reduce((a, o) => a + o.valor, 0);
    out.push(['⚖️', 'Até o dia 15 vencem <b>' + C.brl(q1) + '</b>; do dia 16 ao ' + dim + ', <b>' + C.brl(t.total - q1) + '</b>.']);
    // semana mais pesada
    const sem = [0, 0, 0, 0, 0];
    lista.forEach(o => sem[Math.min(4, Math.floor((o.dia - 1) / 7))] += o.valor);
    const iMax = sem.indexOf(Math.max(...sem));
    if (lista.length > 2 && t.total > 0) {
      const a = iMax * 7 + 1, b = Math.min(dim, a + 6);
      out.push(['🔥', 'Semana mais pesada: <b>dias ' + a + ' a ' + b + '</b>, com ' + C.brl(sem[iMax]) + ' (' + Math.round(sem[iMax] / t.total * 100) + '% do mês).']);
    }
    // comparação com o mês anterior
    const ant = totais(C.contasDoMes(st, C.ymAdd(s, -1), hojeD()));
    if (ant.total > 0) {
      const d = t.total - ant.total;
      if (Math.abs(d) >= 1) out.push([d > 0 ? '📈' : '📉', 'Este mês está <b>' + C.brl(Math.abs(d)) + (d > 0 ? ' acima' : ' abaixo') + '</b> de ' + MESES[+C.ymAdd(s, -1).split('-')[1] - 1] + ' (' + C.brl(ant.total) + ').']);
    }
    const est = lista.filter(o => o.est && o.status !== 'paga');
    if (est.length) out.push(['✏️', 'Valor estimado em: <b>' + est.map(o => h(o.b.nome)).join(', ') + '</b>. Toque na conta e confirme o valor quando a fatura chegar.']);
    const fds = lista.filter(o => o.status !== 'paga' && (o.data.getDay() === 0 || o.data.getDay() === 6));
    if (fds.length) out.push(['📆', fds.length + (fds.length > 1 ? ' contas vencem' : ' conta vence') + ' no fim de semana (' + fds.map(o => h(o.b.nome)).join(', ') + '). Boletos costumam aceitar no próximo dia útil, mas cartão e débito automático podem não esperar.']);
    const ult = lista.filter(o => o.b.tipo === 'parcelada' && C.parcelaN(o.b, s) === o.b.parcelas);
    if (ult.length) out.push(['🎉', 'Última parcela de <b>' + ult.map(o => h(o.b.nome)).join(', ') + '</b> neste mês. Libera ' + C.brl(ult.reduce((a, o) => a + o.valor, 0)) + ' a partir do mês que vem.']);
    if (st.cfg.renda > 0) {
      const pct = Math.round(t.total / st.cfg.renda * 100);
      out.push([pct > 80 ? '⚠️' : '💰', 'As contas usam <b>' + pct + '%</b> da sua renda mensal' + (pct > 80 ? ': sobra pouco para imprevistos.' : '.')]);
    }
    return out;
  }

  // ---------------- tela: mês ----------------
  function renderMes() {
    const hoje = hojeD(), atual = hojeYM();
    const lista = C.contasDoMes(st, mesV, hoje), t = totais(lista);
    const pct = t.total ? Math.round(t.pago / t.total * 100) : 0;
    let html = '<div class="hero"><div class="mnav"><button id="mPrev">‹</button><div class="mt">' + nomeMes(mesV) +
      '<small>' + (mesV === atual ? 'Hoje: ' + dataLonga(hoje) : (mesV < atual ? 'Mês passado' : 'Mês futuro') + ' · toque 📅 para voltar') + '</small></div><button id="mNext">›</button></div>' +
      '<div class="big">' + C.brl(t.total) + '</div><div class="lbl">' + t.n + (t.n === 1 ? ' conta' : ' contas') + ' no mês · ' + pct + '% pago</div>' +
      '<div class="pbar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="trio"><div>Pago<b>' + C.brl(t.pago) + '</b></div><div>A pagar<b>' + C.brl(t.aPagar) + '</b></div><div>Atrasado<b>' + C.brl(t.atrasado) + '</b></div></div>' +
      (st.cfg.renda > 0 ? '<div class="sobra"><span>Sobra estimada da renda</span><b>' + C.brl(st.cfg.renda - t.total) + '</b></div>' : '') + '</div>';

    // alertas (só no mês atual)
    if (mesV === atual) {
      const ant = atrasadasAnteriores();
      if (ant.length) html += '<div class="alert bad"><span class="e">⏰</span><div><b>' + ant.length + (ant.length > 1 ? ' contas atrasadas' : ' conta atrasada') + ' de meses anteriores</b> (' + C.brl(ant.reduce((a, o) => a + o.valor, 0)) + '): ' +
        ant.slice(0, 3).map(o => h(o.b.nome) + ' de ' + mesCurto(o.s)).join(', ') + (ant.length > 3 ? '…' : '') + '<br><button id="verAnt">Ver e resolver</button></div></div>';
      const hj = lista.filter(o => o.status === 'hoje'), atr = lista.filter(o => o.status === 'atrasada'), br = lista.filter(o => o.status === 'breve');
      if (hj.length) html += '<div class="alert bad"><span class="e">🔔</span><div><b>Vence hoje:</b> ' + hj.map(o => h(o.b.nome) + ' (' + C.brl(o.valor) + ')').join(', ') + '</div></div>';
      if (atr.length) html += '<div class="alert bad"><span class="e">⚠️</span><div><b>Atrasadas neste mês:</b> ' + atr.map(o => h(o.b.nome) + ' (dia ' + o.dia + ')').join(', ') + '</div></div>';
      if (br.length) html += '<div class="alert warn"><span class="e">⏳</span><div><b>Nos próximos 3 dias:</b> ' + br.map(o => h(o.b.nome) + ' dia ' + o.dia + ' (' + C.brl(o.valor) + ')').join(', ') + '</div></div>';
      if (lista.length && t.nPagas === t.n) html += '<div class="alert ok"><span class="e">✅</span><div><b>Tudo pago neste mês!</b></div></div>';
    }

    if (!st.bills.length) {
      html += '<div class="card empty"><div class="e">🧾</div><b>Nenhuma conta ainda</b><br>Toque no <b>+</b> para cadastrar aluguel, luz, internet, cartão, parcelas…<br><br>Dica: cole o código do boleto ou o PIX copia e cola que o app preenche o valor sozinho.</div>';
      $('#v-mes').innerHTML = html; ligarMes(); return;
    }

    // calendário
    const [y, m] = mesV.split('-').map(Number), dim = C.diasNoMes(mesV), pri = new Date(y, m - 1, 1).getDay();
    const porDia = {}; lista.forEach(o => (porDia[o.dia] = porDia[o.dia] || []).push(o));
    html += '<div class="card"><div class="cal">' + ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map(d => '<div class="wd">' + d + '</div>').join('');
    for (let i = 0; i < pri; i++) html += '<div class="d x"></div>';
    for (let d = 1; d <= dim; d++) {
      const os = porDia[d] || [], dow = (pri + d - 1) % 7;
      let cls = 'd' + (dow === 0 || dow === 6 ? ' we' : '');
      if (os.length) {
        cls += ' has';
        if (os.every(o => o.status === 'paga')) cls += ' paid';
        else if (os.some(o => o.status === 'atrasada')) cls += ' late';
        else if (os.some(o => o.status === 'hoje' || o.status === 'breve')) cls += ' soon';
      }
      if (mesV === atual && d === hoje.getDate()) cls += ' today';
      if (diaSel === d) cls += ' sel';
      const todasPagas = os.length && os.every(o => o.status === 'paga'), algumaPaga = os.some(o => o.status === 'paga');
      html += '<button class="' + cls + '" data-dia="' + d + '">' + (todasPagas ? carimbo(mesV + '-' + C.pad(d), d, '✓') :
        d + (os.length ? '<small>' + compacto(os.reduce((a, o) => a + o.valor, 0)) + '</small>' : '') + (algumaPaga ? '<span class="part" title="Parte paga"></span>' : '')) + '</button>';
    }
    html += '</div><div class="legend"><span><i style="background:var(--pri)"></i>A pagar</span><span><i style="background:var(--warn)"></i>Próximos dias</span><span><i style="background:var(--bad)"></i>Atrasada</span><span><i style="background:var(--ok)"></i>Paga</span></div></div>';

    // inteligência
    const ins = insights(lista, mesV, t);
    if (ins.length) html += '<div class="sec">Resumo inteligente</div><div class="card">' + ins.map(x => '<div class="ins"><span class="e">' + x[0] + '</span><div>' + x[1] + '</div></div>').join('') + '</div>';

    // filtros
    const cont = { todas: lista.length, apagar: lista.filter(o => o.status !== 'paga').length, pagas: t.nPagas, atrasadas: lista.filter(o => o.status === 'atrasada').length };
    html += '<div class="sec">Vencimentos' + (diaSel ? '<button id="limpaDia">Dia ' + diaSel + ' ✕</button>' : '') + '</div><div class="chips">' +
      [['todas', 'Todas'], ['apagar', 'A pagar'], ['pagas', 'Pagas'], ['atrasadas', 'Atrasadas']].map(([k, n]) => '<button class="chip' + (filtro === k ? ' on' : '') + '" data-f="' + k + '">' + n + '<span class="n">' + cont[k] + '</span></button>').join('') + '</div>';

    let vis = lista.filter(o => filtro === 'todas' || (filtro === 'apagar' && o.status !== 'paga') || (filtro === 'pagas' && o.status === 'paga') || (filtro === 'atrasadas' && o.status === 'atrasada'));
    if (diaSel) vis = vis.filter(o => o.dia === diaSel);
    if (!vis.length) html += '<div class="card empty"><div class="e">' + (lista.length ? '🔍' : '🌤️') + '</div>' + (lista.length ? 'Nada neste filtro.' : 'Nenhuma conta vence neste mês.') + '</div>';
    const grupos = []; vis.forEach(o => { const g = grupos[grupos.length - 1]; if (g && g.dia === o.dia) g.os.push(o); else grupos.push({ dia: o.dia, data: o.data, os: [o] }); });
    for (const g of grupos) {
      const soma = g.os.reduce((a, o) => a + o.valor, 0), fds = g.data.getDay() === 0 || g.data.getDay() === 6;
      const diaPago = porDia[g.dia].every(o => o.status === 'paga'); // considera todas as contas do dia, não só as do filtro
      html += '<div class="grp"><div class="gh"><div class="dt">' + (diaPago ? carimbo(mesV + '-' + C.pad(g.dia), C.pad(g.dia), SEM[g.data.getDay()]) : '<b>' + C.pad(g.dia) + '</b><span>' + SEM[g.data.getDay()] + '</span>') + '</div><div class="ln"></div>' + (fds ? '<span class="tag">fim de semana</span>' : '') + '<div class="sum">' + C.brl(soma) + '</div></div>';
      html += g.os.map(o => itemHTML(o)).join('') + '</div>';
    }
    $('#v-mes').innerHTML = html; ligarMes(); animar = null;
  }
  const carimbo = (chave, dia, rodape) => '<span class="stamp' + (animar === chave ? ' pop' : '') + '"><em>PAGO</em><b>' + dia + '</b><i>' + rodape + '</i></span>';
  const ROT = { paga: 'Paga', atrasada: 'Atrasada', hoje: 'Vence hoje', breve: 'Em breve', futura: 'A pagar' };
  function itemHTML(o, mostrarMes) {
    const sub = [o.b.categoria, o.parcela ? 'parcela ' + o.parcela : null, o.est ? 'valor estimado' : null, o.reg.dia ? 'vencimento ajustado' : null, mostrarMes ? 'venceu ' + o.data.toLocaleDateString('pt-BR') : null].filter(Boolean).join(' · ');
    return '<div class="item' + (o.status === 'paga' ? ' paid' : '') + '" data-id="' + o.b.id + '" data-s="' + o.s + '">' +
      '<button class="chk' + (o.status === 'paga' ? ' on' : '') + '" data-chk aria-label="Marcar como paga">✓</button>' +
      '<div class="ico">' + C.emojiCat(o.b.categoria) + '</div><div class="inf"><div class="nm">' + h(o.b.nome) + '</div><div class="sb">' + h(sub) + '</div></div>' +
      '<div class="vl">' + (o.est ? '~' : '') + C.brl(o.valor) + '<small><span class="pill p-' + o.status + '">' + ROT[o.status] + '</span></small></div></div>';
  }
  function ligarItens(root) {
    root.querySelectorAll('.item[data-s]').forEach(el => {
      el.onclick = e => {
        if (e.target.closest('[data-chk]')) { alternarPago(el.dataset.id, el.dataset.s); return; }
        abrirDetalhe(el.dataset.id, el.dataset.s);
      };
    });
  }
  function ligarMes() {
    const r = $('#v-mes');
    r.querySelector('#mPrev').onclick = () => { mesV = C.ymAdd(mesV, -1); diaSel = null; render(); };
    r.querySelector('#mNext').onclick = () => { mesV = C.ymAdd(mesV, 1); diaSel = null; render(); };
    r.querySelectorAll('[data-dia]').forEach(b => b.onclick = () => { const d = +b.dataset.dia; diaSel = diaSel === d ? null : d; render(); });
    r.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filtro = b.dataset.f; render(); });
    const ld = r.querySelector('#limpaDia'); if (ld) ld.onclick = () => { diaSel = null; render(); };
    const va = r.querySelector('#verAnt'); if (va) va.onclick = abrirAtrasadas;
    ligarItens(r);
    // deslizar para trocar de mês
    const hero = r.querySelector('.hero'); let x0 = null;
    hero.addEventListener('touchstart', e => x0 = e.touches[0].clientX, { passive: true });
    hero.addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 60) { mesV = C.ymAdd(mesV, dx < 0 ? 1 : -1); diaSel = null; render(); } }, { passive: true });
  }
  function abrirAtrasadas() {
    const ant = atrasadasAnteriores();
    const s = abrirSheet('<div class="sh-h"><h2>Atrasadas anteriores</h2><button class="x" data-x>✕</button></div>' +
      '<p class="hint">Se você já pagou e só esqueceu de marcar, toque no círculo. Se a conta não existia naquele mês, edite a conta e ajuste o mês de início.</p><div id="antList" style="margin-top:10px">' +
      ant.map(o => itemHTML(o, true)).join('') + '</div>' + (ant.length > 1 ? '<button class="btn" id="pagarTodas">Marcar todas como pagas</button>' : ''));
    ligarItens(s);
    const pt = s.querySelector('#pagarTodas');
    if (pt) pt.onclick = () => { ant.forEach(o => marcarPago(o.b.id, o.s, true)); salvar(); fecharSheet(); render(); toast(ant.length + ' contas marcadas como pagas'); };
  }

  // ---------------- pagar / desmarcar ----------------
  function marcarPago(id, s, pago) {
    const b = st.bills.find(x => x.id === id); if (!b) return;
    const r = reg(id, s, true);
    if (pago) {
      if (r.valor == null) { r.valor = C.valorMes(st, b, s).v; r.snap = true; } // guarda o valor pago (mudar a conta depois não altera o histórico)
      r.pago = true; r.pagoEm = C.ymdDe(hojeD());
    } else {
      delete r.pago; delete r.pagoEm; if (r.snap) { delete r.valor; delete r.snap; }
      limparReg(id, s);
    }
  }
  function alternarPago(id, s) {
    const r = reg(id, s), era = !!(r && r.pago), copia = r ? JSON.parse(JSON.stringify(r)) : null;
    marcarPago(id, s, !era); salvar(); vib();
    if (!era) { const o = C.contasDoMes(st, s, hojeD()).find(x => x.b.id === id); if (o) animar = s + '-' + C.pad(o.dia); }
    render();
    const b = st.bills.find(x => x.id === id);
    toast((era ? 'Desmarcada: ' : 'Paga: ') + (b ? b.nome : ''), () => {
      if (copia) { st.mes[id] = st.mes[id] || {}; st.mes[id][s] = copia; } else if (st.mes[id]) delete st.mes[id][s];
      salvar(); render();
    });
    if ($('#sheet').classList.contains('on') && $('#antList')) { const it = $('#antList').querySelector('[data-id="' + id + '"][data-s="' + s + '"]'); if (it) it.remove(); }
  }

  // ---------------- detalhe de uma conta no mês ----------------
  function abrirDetalhe(id, s) {
    const b = st.bills.find(x => x.id === id); if (!b) return;
    const o = C.contasDoMes(st, s, hojeD()).find(x => x.b.id === id); if (!o) return;
    const r = o.reg, cod = r.codigo || b.codigo;
    const pagoTxt = r.pago ? 'Paga em ' + new Date(r.pagoEm + 'T12:00').toLocaleDateString('pt-BR') : '';
    const desat = st.agenda[b.id] && st.agenda[b.id] !== C.assinaturaAgenda(b);
    const sh = abrirSheet(
      '<div class="sh-h"><div class="det-h"><div class="ico">' + C.emojiCat(b.categoria) + '</div><div><h2>' + h(b.nome) + '</h2><div class="hint" style="margin:2px 0 0">' + h(b.categoria) + ' · ' + TIPOS[b.tipo] + (o.parcela ? ' · parcela ' + o.parcela : '') + '</div></div></div><button class="x" data-x>✕</button></div>' +
      '<div class="card"><span class="pill p-' + o.status + '">' + ROT[o.status] + '</span>' +
      '<div class="det-v">' + (o.est ? '~' : '') + C.brl(o.valor) + '</div><div class="hint" style="margin:0">' + (o.est ? 'Valor estimado pelo último mês. Confirme abaixo quando a fatura chegar.' : 'Valor de ' + nomeMes(s)) + '</div>' +
      '<div class="kv" style="margin-top:12px"><span>Vencimento</span><b>' + dataLonga(o.data) + (r.dia ? ' (ajustado)' : '') + '</b></div>' +
      (pagoTxt ? '<div class="kv"><span>Pagamento</span><b>' + pagoTxt + '</b></div>' : '') +
      (b.obs ? '<div class="kv"><span>Observação</span><b>' + h(b.obs) + '</b></div>' : '') + '</div>' +
      '<button class="btn ' + (r.pago ? '' : 'ok') + '" id="dPagar">' + (r.pago ? '↩︎ Desmarcar pagamento' : '✓ Marcar como paga') + '</button>' +

      '<label class="f">' + (b.tipo === 'variavel' ? 'Valor deste mês' : 'Mudar o valor só deste mês') + '</label><div class="row2"><input class="in money" id="dValor" inputmode="numeric"><button class="btn sm" id="dValorOk" style="margin:0">Salvar valor</button></div>' +
      (r.valor != null && !r.snap && b.tipo !== 'variavel' ? '<button class="hint" id="dValorReset" style="text-decoration:underline;padding:0">Voltar ao valor padrão (' + C.brl(b.valor) + ')</button>' : '') +

      '<label class="f">Código do boleto ou PIX deste mês</label>' +
      (cod ? '<div class="card" style="padding:10px 12px;margin-bottom:6px;font-size:13px;word-break:break-all">' + h(cod) + '<button class="btn sm" id="dCopiar">📋 Copiar código</button></div>' : '') +
      '<textarea class="in" id="dCod" rows="2" placeholder="Cole aqui o código do boleto deste mês"></textarea><div class="hint" id="dCodHint"></div>' +

      '<label class="f">Anexos de ' + nomeMes(s) + ' (boleto, fatura, comprovante)</label><div class="files" id="dFilesMes"></div>' +
      '<label class="f">Anexos fixos da conta (contrato, carnê…)</label><div class="files" id="dFilesConta"></div>' +

      '<label class="f">Agenda' + (desat ? ' <span class="badge">conta mudou depois de ir para a agenda</span>' : '') + '</label>' +
      '<div class="row2"><button class="btn sm" id="dApple" style="margin:0"> Calendário iPhone</button><button class="btn sm" id="dGoogle" style="margin:0">📅 Google Agenda</button></div>' +
      '<div class="hint">Cria o lembrete repetindo todo mês, já com aviso ' + textoAvisos() + '.</div>' +

      '<div class="row2"><button class="btn" id="dEditar">✏️ Editar conta</button><button class="btn danger" id="dRemover">Encerrar…</button></div>'
    );
    const getV = campoValor(sh.querySelector('#dValor'), o.valor);
    sh.querySelector('#dPagar').onclick = () => { fecharSheet(); alternarPago(id, s); };
    sh.querySelector('#dValorOk').onclick = () => {
      const v = getV(); if (!(v > 0)) { toast('Digite um valor'); return; }
      const rr = reg(id, s, true); rr.valor = v; delete rr.snap; salvar(); render(); abrirDetalhe(id, s); toast('Valor de ' + nomeMes(s) + ' salvo');
    };
    const vr = sh.querySelector('#dValorReset'); if (vr) vr.onclick = () => { const rr = reg(id, s); if (rr) { delete rr.valor; limparReg(id, s); } salvar(); render(); abrirDetalhe(id, s); };
    const cp = sh.querySelector('#dCopiar'); if (cp) cp.onclick = () => copiar(cod);
    sh.querySelector('#dCod').addEventListener('input', e => {
      const lido = C.lerCodigo(e.target.value, hojeD()), hint = sh.querySelector('#dCodHint');
      if (!e.target.value.trim()) { hint.textContent = ''; return; }
      if (!lido) { hint.className = 'hint bad'; hint.textContent = 'Não reconheci como boleto ou PIX. Confira se colou o código completo.'; return; }
      const rr = reg(id, s, true); rr.codigo = lido.codigo;
      const msgs = [];
      if (!lido.ok) msgs.push('⚠️ O código parece ter erro de digitação (dígito verificador não bate).');
      if (lido.valor) { rr.valor = lido.valor; delete rr.snap; msgs.push('Valor ' + C.brl(lido.valor) + ' aplicado a ' + nomeMes(s) + '.'); }
      else msgs.push('O código não traz valor; confira o valor manualmente.');
      let pedirDia = null;
      if (lido.venc) {
        const vy = C.ymDe(lido.venc), vd = lido.venc.getDate();
        if (vy === s && vd !== C.diaVenc(b, s)) pedirDia = vd;
        else if (vy !== s) msgs.push('⚠️ Esse boleto vence em ' + lido.venc.toLocaleDateString('pt-BR') + ', não em ' + nomeMes(s) + '. Confira se é o boleto certo.');
      }
      salvar(); render();
      hint.className = 'hint ' + (lido.ok ? 'ok' : 'warn'); hint.textContent = msgs.join(' ');
      if (pedirDia) perguntar('Vencimento diferente', 'O boleto deste mês vence no <b>dia ' + pedirDia + '</b>, mas a conta está cadastrada para o dia ' + b.dia + '.', [
        { t: 'Mudar só neste mês', v: 'mes', cls: 'pri' }, { t: 'Mudar a conta para dia ' + pedirDia, v: 'conta' }, { t: 'Manter dia ' + b.dia, v: null }
      ]).then(op => {
        if (op === 'mes') reg(id, s, true).dia = pedirDia;
        if (op === 'conta') { b.dia = pedirDia; const rr2 = reg(id, s); if (rr2) delete rr2.dia; }
        if (op) { salvar(); render(); abrirDetalhe(id, s); }
      });
    });
    montarAnexos(sh.querySelector('#dFilesMes'), () => (reg(id, s, true).anexos = reg(id, s, true).anexos || []), () => { limparReg(id, s); salvar(); });
    montarAnexos(sh.querySelector('#dFilesConta'), () => (b.anexos = b.anexos || []), salvar);
    sh.querySelector('#dApple').onclick = () => exportarICS([b]);
    sh.querySelector('#dGoogle').onclick = () => { st.agenda[b.id] = C.assinaturaAgenda(b); salvar(); window.open(C.linkGoogle(b), '_blank'); };
    sh.querySelector('#dEditar').onclick = () => abrirForm(b);
    sh.querySelector('#dRemover').onclick = () => encerrar(b, s);
  }
  function copiar(t) {
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('Código copiado'), () => {
      const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast('Código copiado'); } catch (e) { toast('Não consegui copiar'); } ta.remove();
    });
  }

  async function encerrar(b, s) {
    const temHist = Object.keys(st.mes[b.id] || {}).some(k => k < s && st.mes[b.id][k].pago);
    const opts = [];
    if (s > b.inicio && b.tipo !== 'avulsa') opts.push({ t: 'Encerrar a partir de ' + nomeMes(s), v: 'enc', cls: 'pri' });
    opts.push({ t: 'Apagar a conta e todo o histórico', v: 'del', cls: 'danger' }, { t: 'Cancelar', v: null });
    const op = await perguntar('Encerrar "' + b.nome + '"?', (s > b.inicio && b.tipo !== 'avulsa' ? 'Encerrar mantém os meses anteriores' + (temHist ? ' (com os pagamentos registrados)' : '') + ' e some daqui para frente. ' : '') + 'Apagar remove tudo, inclusive anexos.', opts);
    if (!op) return;
    if (op === 'enc') {
      if (b.tipo === 'parcelada') b.parcelas = C.ymDiff(b.inicio, s); else b.fim = C.ymAdd(s, -1);
      Object.keys(st.mes[b.id] || {}).forEach(k => { if (k >= s) delete st.mes[b.id][k]; });
    } else {
      const ids = (b.anexos || []).concat(...Object.values(st.mes[b.id] || {}).map(r => r.anexos || [])).map(a => a.id);
      ids.forEach(i => DB.del(i).catch(() => {}));
      st.bills = st.bills.filter(x => x.id !== b.id); delete st.mes[b.id];
    }
    const estavaNaAgenda = !!st.agenda[b.id]; if (op === 'del') delete st.agenda[b.id];
    salvar(); fecharSheet(); render();
    if (estavaNaAgenda) aviso('Lembre da agenda', 'Essa conta foi enviada para o calendário. O app não consegue apagar de lá: abra o calendário e apague o evento "' + b.nome + '" (escolha "todos os eventos futuros").' + (op === 'enc' ? ' Depois, se quiser, adicione de novo para ficar com a data final certa.' : ''));
    else toast(op === 'enc' ? 'Conta encerrada' : 'Conta apagada');
  }

  // ---------------- anexos ----------------
  let alvoAnexo = null;
  function montarAnexos(el, getLista, aoMudar) {
    const desenhar = () => {
      const lista = getLista();
      el.innerHTML = lista.map((a, i) => '<button class="file" data-i="' + i + '">' + (a.tipo.startsWith('image/') ? '<img data-img="' + a.id + '" alt="">' : '<span class="e">📄</span>' + h(a.nome.slice(0, 18))) + '<span class="del" data-del="' + i + '">✕</span></button>').join('') + '<button class="file add" data-add>＋</button>';
      el.querySelectorAll('[data-img]').forEach(img => DB.get(img.dataset.img).then(r => { if (r) img.src = URL.createObjectURL(new Blob([r.dados], { type: r.tipo })); }).catch(() => {}));
      el.querySelectorAll('.file[data-i]').forEach(f => f.onclick = async e => {
        const a = lista[+f.dataset.i];
        if (e.target.closest('[data-del]')) {
          if (await perguntar('Apagar anexo?', h(a.nome), [{ t: 'Apagar', v: 1, cls: 'danger' }, { t: 'Cancelar', v: 0 }])) { lista.splice(+f.dataset.i, 1); DB.del(a.id).catch(() => {}); aoMudar(); desenhar(); }
          return;
        }
        abrirAnexo(a);
      });
      el.querySelector('[data-add]').onclick = () => { alvoAnexo = { getLista, aoMudar, desenhar }; $('#fileIn').value = ''; $('#fileIn').click(); };
    };
    desenhar();
  }
  $('#fileIn').addEventListener('change', async e => {
    const fs = [...e.target.files]; if (!fs.length || !alvoAnexo) return;
    const alvo = alvoAnexo; toast('Salvando anexo…');
    for (const f of fs) {
      try {
        let blob = f, tipo = f.type || 'application/octet-stream';
        if (tipo.startsWith('image/')) { const c = await comprimir(f); if (c) { blob = c; tipo = 'image/jpeg'; } }
        if (blob.size > 15e6) { aviso('Arquivo muito grande', f.name + ' tem mais de 15 MB.'); continue; }
        const id = uid(); await DB.put({ id, tipo, dados: await blob.arrayBuffer() });
        alvo.getLista().push({ id, nome: f.name || 'anexo', tipo, tam: blob.size, em: C.ymdDe(hojeD()) });
      } catch (err) { aviso('Erro no anexo', 'Não consegui salvar ' + f.name + '.'); }
    }
    alvo.aoMudar(); alvo.desenhar(); toast('Anexo salvo');
  });
  function comprimir(f) { // reduz fotos para no máx. 1600 px (boleto continua legível e ocupa pouco)
    return new Promise(res => {
      const url = URL.createObjectURL(f), img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        c.toBlob(b => res(b && b.size < f.size ? b : null), 'image/jpeg', 0.82);
      };
      img.onerror = () => { URL.revokeObjectURL(url); res(null); };
      img.src = url;
    });
  }
  async function abrirAnexo(a) {
    const r = await DB.get(a.id).catch(() => null);
    if (!r) { aviso('Anexo não encontrado', 'Esse arquivo não está mais neste aparelho (talvez tenha vindo de um backup sem anexos).'); return; }
    const url = URL.createObjectURL(new Blob([r.dados], { type: r.tipo }));
    if (r.tipo.startsWith('image/')) { $('#viewerImg').src = url; $('#viewer').classList.add('on'); }
    else { const w = window.open(url, '_blank'); if (!w) location.href = url; }
  }
  $('#viewerX').onclick = () => $('#viewer').classList.remove('on');

  // ---------------- agenda ----------------
  const ehIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  function textoAvisos() {
    const av = st.cfg.avisos || [];
    if (!av.length) return 'sem aviso';
    return av.slice().sort((a, b) => b - a).map(d => d === 0 ? 'no dia' : d === 1 ? '1 dia antes' : d + ' dias antes').join(' e ') + ' às ' + st.cfg.hora + 'h';
  }
  function exportarICS(bills) {
    if (!bills.length) { toast('Nenhuma conta para enviar'); return; }
    const ics = C.gerarICS(bills, st.cfg);
    bills.forEach(b => st.agenda[b.id] = C.assinaturaAgenda(b)); salvar();
    const nome = bills.length === 1 ? 'conta-' + bills[0].nome.normalize('NFD').replace(/[^\w]+/g, '-').toLowerCase() + '.ics' : 'contas-alisson.ics';
    if (ehIOS()) {
      // No iPhone o Safari abre o .ics direto na tela "Adicionar ao Calendário"
      const url = 'data:text/calendar;charset=utf-8,' + encodeURIComponent(ics);
      const w = window.open(url, '_blank'); if (!w) location.href = url;
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' })); a.download = nome;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      toast('Arquivo baixado: abra com Google Agenda ou o calendário do celular');
    }
  }

  // ---------------- formulário (nova / editar) ----------------
  function abrirForm(b0, preset) {
    const novo = !b0;
    const b = b0 ? JSON.parse(JSON.stringify(b0)) : Object.assign({ id: uid(), nome: '', valor: 0, dia: Math.min(hojeD().getDate(), 28), tipo: 'fixa', categoria: 'Outros', inicio: mesV, parcelas: 10, fim: null, codigo: '', obs: '', anexos: [] }, preset || {});
    let catManual = !novo, tipoManual = !novo;
    const sh = abrirSheet(
      '<div class="sh-h"><h2>' + (novo ? 'Nova conta' : 'Editar conta') + '</h2><button class="x" data-x>✕</button></div>' +
      (novo ? '<label class="f">Atalho: cole o código do boleto ou PIX copia e cola</label><textarea class="in" id="fCod" rows="2" placeholder="Preenche valor e vencimento sozinho"></textarea><div class="hint" id="fCodHint"></div>' : '') +
      '<label class="f">Nome da conta</label><input class="in" id="fNome" placeholder="Ex.: Aluguel, Luz, Internet, Cartão Nubank" value="' + h(b.nome) + '" autocomplete="off">' +
      '<label class="f">Valor</label><input class="in money" id="fValor" inputmode="numeric" placeholder="R$ 0,00">' +
      '<label class="f">Tipo</label><div class="seg" id="fTipo">' +
      [['fixa', 'Fixa', 'Mesmo valor todo mês'], ['variavel', 'Varia todo mês', 'Luz, água, cartão…'], ['parcelada', 'Parcelada', 'Compra em X vezes'], ['avulsa', 'Só uma vez', 'IPVA, uma taxa…']]
        .map(([k, t, d]) => '<button data-t="' + k + '">' + t + '<small>' + d + '</small></button>').join('') + '</div>' +
      '<label class="f">Dia do vencimento</label><div class="days" id="fDias">' + Array.from({ length: 31 }, (_, i) => '<button data-d="' + (i + 1) + '">' + (i + 1) + '</button>').join('') + '</div><div class="hint" id="fDiaHint"></div>' +
      '<div class="row2"><div><label class="f" id="fIniLbl">Primeiro mês</label><input class="in" type="month" id="fIni" value="' + b.inicio + '"></div>' +
      '<div id="fParcBox"><label class="f">Nº de parcelas</label><input class="in" type="number" inputmode="numeric" min="1" max="120" id="fParc" value="' + (b.parcelas || 10) + '"></div>' +
      '<div id="fFimBox"><label class="f">Termina em (opcional)</label><input class="in" type="month" id="fFim" value="' + (b.fim || '') + '"></div></div><div class="hint" id="fResumo"></div>' +
      '<label class="f">Categoria</label><div class="cats" id="fCats">' + C.CATS.map(([c, e]) => '<button data-c="' + h(c) + '">' + e + ' ' + h(c) + '</button>').join('') + '</div>' +
      '<label class="f">Observação (opcional)</label><textarea class="in" id="fObs" rows="2" placeholder="Ex.: débito automático, pagar no app do banco">' + h(b.obs) + '</textarea>' +
      '<label class="f">Anexos da conta (opcional)</label><div class="files" id="fFiles"></div>' +
      '<button class="btn pri" id="fSalvar">' + (novo ? 'Adicionar conta' : 'Salvar alterações') + '</button>' +
      (novo ? '' : '<button class="btn danger" id="fApagar">Encerrar ou apagar…</button>')
    );
    const getV = campoValor(sh.querySelector('#fValor'), b.valor);
    const desenhar = () => {
      sh.querySelectorAll('#fTipo button').forEach(x => x.classList.toggle('on', x.dataset.t === b.tipo));
      sh.querySelectorAll('#fDias button').forEach(x => x.classList.toggle('on', +x.dataset.d === b.dia));
      sh.querySelectorAll('#fCats button').forEach(x => x.classList.toggle('on', x.dataset.c === b.categoria));
      sh.querySelector('#fParcBox').classList.toggle('hide', b.tipo !== 'parcelada');
      sh.querySelector('#fFimBox').classList.toggle('hide', !(b.tipo === 'fixa' || b.tipo === 'variavel'));
      sh.querySelector('#fIniLbl').textContent = { fixa: 'Primeiro mês', variavel: 'Primeiro mês', parcelada: 'Mês da 1ª parcela', avulsa: 'Mês do vencimento' }[b.tipo];
      const dh = sh.querySelector('#fDiaHint');
      dh.textContent = b.dia > 28 ? 'Nos meses sem dia ' + b.dia + ' (ex.: fevereiro) o vencimento fica no último dia do mês.' : '';
      // resumo inteligente do cadastro
      const rs = sh.querySelector('#fResumo'), v = getV(); let t = '';
      if (b.tipo === 'parcelada' && b.inicio && b.parcelas > 0) {
        const fim = C.ymAdd(b.inicio, b.parcelas - 1), n = C.ymDiff(b.inicio, hojeYM()) + 1;
        t = 'Termina em ' + nomeMes(fim) + '. Total: ' + C.brl(v * b.parcelas) + '.';
        if (n >= 1 && n <= b.parcelas) t += ' Em ' + nomeMes(hojeYM()) + ' será a parcela ' + n + '/' + b.parcelas + ' (faltam ' + C.brl(v * (b.parcelas - n + 1)) + ').';
        if (n > b.parcelas) t += ' ⚠️ Todas as parcelas já passaram.';
      } else if ((b.tipo === 'fixa' || b.tipo === 'variavel') && v > 0) t = 'Por ano: ' + C.brl(v * 12) + (b.tipo === 'variavel' ? ' (estimado)' : '') + '.';
      if (b.fim && b.inicio && b.fim < b.inicio) t = '⚠️ O mês final é antes do primeiro mês.';
      rs.textContent = t;
    };
    sh.querySelectorAll('#fTipo button').forEach(x => x.onclick = () => { b.tipo = x.dataset.t; tipoManual = true; desenhar(); });
    sh.querySelectorAll('#fDias button').forEach(x => x.onclick = () => { b.dia = +x.dataset.d; desenhar(); });
    sh.querySelectorAll('#fCats button').forEach(x => x.onclick = () => { b.categoria = x.dataset.c; catManual = true; desenhar(); });
    sh.querySelector('#fValor').addEventListener('input', desenhar);
    sh.querySelector('#fIni').onchange = e => { b.inicio = e.target.value || mesV; desenhar(); };
    sh.querySelector('#fParc').oninput = e => { b.parcelas = Math.max(1, Math.min(120, parseInt(e.target.value, 10) || 1)); desenhar(); };
    sh.querySelector('#fFim').onchange = e => { b.fim = e.target.value || null; desenhar(); };
    sh.querySelector('#fNome').addEventListener('input', e => { if (!catManual) { const c = C.sugerirCat(e.target.value); if (c) { b.categoria = c; if (!tipoManual && (c === 'Energia' || c === 'Água' || c === 'Cartão')) b.tipo = 'variavel'; desenhar(); } } });
    const fc = sh.querySelector('#fCod');
    if (fc) fc.addEventListener('input', () => {
      const lido = C.lerCodigo(fc.value, hojeD()), hint = sh.querySelector('#fCodHint');
      if (!fc.value.trim()) { hint.textContent = ''; return; }
      if (!lido) { hint.className = 'hint bad'; hint.textContent = 'Não reconheci como boleto ou PIX. Confira se colou o código inteiro.'; return; }
      const msgs = [{ boleto: 'Boleto bancário', convenio: 'Conta de consumo/tributo', pix: 'PIX copia e cola' }[lido.tipo] + ' reconhecido.'];
      if (!lido.ok) msgs.push('⚠️ Dígito verificador não bate: pode ter erro de digitação.');
      if (lido.valor) { campoValor(sh.querySelector('#fValor'), lido.valor); msgs.push('Valor ' + C.brl(lido.valor) + '.'); } else msgs.push('Sem valor no código: digite o valor.');
      if (lido.venc) { b.dia = lido.venc.getDate(); b.inicio = C.ymDe(lido.venc); sh.querySelector('#fIni').value = b.inicio; msgs.push('Vence ' + lido.venc.toLocaleDateString('pt-BR') + '.'); }
      else msgs.push('Escolha o dia do vencimento abaixo.');
      if (lido.categoria && !catManual) { b.categoria = lido.categoria; if (!tipoManual) b.tipo = 'variavel'; }
      if (lido.nome && !sh.querySelector('#fNome').value) sh.querySelector('#fNome').value = lido.nome.replace(/\b\w/g, c => c.toUpperCase()).replace(/\B\w/g, c => c.toLowerCase());
      b.codigo = lido.codigo;
      hint.className = 'hint ' + (lido.ok ? 'ok' : 'warn'); hint.textContent = msgs.join(' ');
      desenhar();
    });
    montarAnexos(sh.querySelector('#fFiles'), () => b.anexos, () => {});
    desenhar();

    sh.querySelector('#fSalvar').onclick = async () => {
      b.nome = sh.querySelector('#fNome').value.trim(); b.valor = getV(); b.obs = sh.querySelector('#fObs').value.trim();
      if (!b.nome) { toast('Dê um nome para a conta'); sh.querySelector('#fNome').focus(); return; }
      if (!(b.valor > 0) && b.tipo !== 'variavel') { toast('Digite o valor'); sh.querySelector('#fValor').focus(); return; }
      if (!b.inicio) { toast('Escolha o mês'); return; }
      if (b.fim && b.fim < b.inicio) { toast('O mês final é antes do primeiro mês'); return; }
      if (b.tipo !== 'parcelada') delete b.parcelas;
      if (b.tipo !== 'fixa' && b.tipo !== 'variavel') b.fim = null;
      // conta parecida já cadastrada?
      if (novo) {
        const dup = st.bills.find(x => x.nome.toLowerCase() === b.nome.toLowerCase() && x.dia === b.dia && Math.abs(x.valor - b.valor) < 0.01);
        if (dup && !(await perguntar('Conta repetida?', 'Já existe "' + h(dup.nome) + '" no dia ' + dup.dia + ' com o mesmo valor.', [{ t: 'Adicionar mesmo assim', v: 1, cls: 'pri' }, { t: 'Cancelar', v: 0 }]))) return;
      }
      // meses que ficaram antes do início/depois do fim perdem os registros
      if (!novo) Object.keys(st.mes[b.id] || {}).forEach(k => { if (!C.ocorre(b, k)) delete st.mes[b.id][k]; });
      const i = st.bills.findIndex(x => x.id === b.id);
      if (i >= 0) st.bills[i] = b; else st.bills.push(b);
      // começou em meses passados? pergunta se já estão pagos para não aparecer tudo como atrasado
      const passados = []; const atual = hojeYM();
      for (let s = b.inicio; s < atual && passados.length < 120; s = C.ymAdd(s, 1)) if (C.ocorre(b, s) && !(reg(b.id, s) || {}).pago) passados.push(s);
      if (passados.length && (novo || b0.inicio > b.inicio)) {
        const op = await perguntar('Meses anteriores', 'Essa conta começa em ' + nomeMes(b.inicio) + '. Os ' + passados.length + (passados.length > 1 ? ' meses' : ' mês') + ' antes de ' + nomeMes(atual) + ' já foram pagos?', [
          { t: 'Sim, marcar como pagos', v: 1, cls: 'pri' }, { t: 'Não, deixar em aberto', v: 0 }]);
        if (op) passados.forEach(s => marcarPago(b.id, s, true));
      }
      salvar(); fecharSheet(); render();
      const naAgenda = st.agenda[b.id] && st.agenda[b.id] !== C.assinaturaAgenda(b);
      if (naAgenda) toast('Salvo. A agenda ficou desatualizada: reenvie pela conta');
      else if (novo && !C.ocorre(b, mesV)) toast('Conta adicionada (começa em ' + nomeMes(b.inicio) + ')');
      else toast(novo ? 'Conta adicionada' : 'Alterações salvas');
    };
    const ap = sh.querySelector('#fApagar'); if (ap) ap.onclick = () => encerrar(b0, mesV);
  }

  // ---------------- tela: contas ----------------
  function renderContas() {
    const atual = hojeYM();
    const ativa = b => { const u = C.ultimoMes(b); return !u || u >= atual; };
    const q = busca.toLowerCase();
    const lst = st.bills.filter(b => !q || b.nome.toLowerCase().includes(q) || (b.categoria || '').toLowerCase().includes(q));
    const fixoMensal = st.bills.filter(b => (b.tipo === 'fixa' || b.tipo === 'variavel' || b.tipo === 'parcelada') && C.ocorre(b, atual)).reduce((a, b) => a + C.valorMes(st, b, atual).v, 0);
    let html = '<div class="stat"><div>Compromisso mensal<b>' + C.brl(fixoMensal) + '</b></div><div>Contas ativas<b>' + st.bills.filter(ativa).length + '</b></div></div>';
    html += '<div class="search" style="margin-top:12px"><span>🔍</span><input class="in" id="busca" placeholder="Buscar conta ou categoria" value="' + h(busca) + '"></div>';
    const secoes = [['Fixas', b => b.tipo === 'fixa' && ativa(b)], ['Variam todo mês', b => b.tipo === 'variavel' && ativa(b)], ['Parceladas', b => b.tipo === 'parcelada' && ativa(b)], ['Só uma vez', b => b.tipo === 'avulsa' && ativa(b)], ['Encerradas', b => !ativa(b)]];
    let algum = false;
    for (const [tit, f] of secoes) {
      const xs = lst.filter(f).sort((a, b) => a.dia - b.dia); if (!xs.length) continue; algum = true;
      html += '<div class="sec">' + tit + '<span>' + C.brl(xs.reduce((a, b) => a + C.valorMes(st, b, atual).v, 0)) + '</span></div>';
      html += xs.map(b => {
        let sub = 'Todo dia ' + b.dia;
        if (b.tipo === 'parcelada') { const n = C.ymDiff(b.inicio, atual) + 1; sub = 'Dia ' + b.dia + ' · ' + (n < 1 ? 'começa em ' + nomeMes(b.inicio) : n > b.parcelas ? 'quitada' : 'parcela ' + n + '/' + b.parcelas + ' · até ' + mesCurto(C.ultimoMes(b)) + '/' + C.ultimoMes(b).slice(2, 4)); }
        if (b.tipo === 'avulsa') sub = 'Dia ' + b.dia + ' de ' + nomeMes(b.inicio);
        if (b.fim && b.tipo !== 'parcelada') sub += ' · até ' + nomeMes(b.fim);
        const desat = st.agenda[b.id] && st.agenda[b.id] !== C.assinaturaAgenda(b);
        const vm = C.valorMes(st, b, atual);
        return '<button class="item" data-edit="' + b.id + '"><div class="ico">' + C.emojiCat(b.categoria) + '</div><div class="inf"><div class="nm">' + h(b.nome) + (desat ? '<span class="badge">agenda</span>' : '') + (st.agenda[b.id] && !desat ? ' <span style="font-size:12px">📅</span>' : '') + '</div><div class="sb">' + h(sub) + '</div></div><div class="vl">' + (b.tipo === 'variavel' ? '~' : '') + C.brl(vm.v) + '<small style="color:var(--mut);font-size:11px;font-weight:600">' + TIPOS[b.tipo] + '</small></div></button>';
      }).join('');
    }
    if (!algum) html += '<div class="card empty"><div class="e">📋</div>' + (st.bills.length ? 'Nada encontrado.' : 'Nenhuma conta cadastrada.<br>Toque no <b>+</b> para começar.') + '</div>';
    if (st.bills.some(b => st.agenda[b.id] && st.agenda[b.id] !== C.assinaturaAgenda(b))) html += '<p class="hint">"agenda" = a conta mudou depois de ir para o calendário. Abra a conta, apague o evento antigo no calendário e envie de novo.</p>';
    const el = $('#v-contas'); el.innerHTML = html;
    const bi = el.querySelector('#busca'); bi.oninput = () => { busca = bi.value; const pos = bi.selectionStart; renderContas(); const n = $('#busca'); n.focus(); n.setSelectionRange(pos, pos); };
    el.querySelectorAll('[data-edit]').forEach(x => x.onclick = () => {
      const b = st.bills.find(y => y.id === x.dataset.edit);
      // abre o detalhe no mês atual se a conta ocorre nele; senão, o formulário
      if (C.ocorre(b, atual)) abrirDetalhe(b.id, atual); else abrirForm(b);
    });
  }

  // ---------------- tela: resumo ----------------
  function renderResumo() {
    const hoje = hojeD(), lista = C.contasDoMes(st, mesV, hoje), t = totais(lista);
    let html = '<div class="card" style="display:flex;justify-content:space-between;align-items:center"><button class="iconbtn" id="rPrev">‹</button><b style="text-transform:capitalize">' + nomeMes(mesV) + '</b><button class="iconbtn" id="rNext">›</button></div>';
    if (!st.bills.length) { $('#v-resumo').innerHTML = html + '<div class="card empty"><div class="e">📊</div>Cadastre contas para ver o resumo.</div>'; ligarResumo(); return; }
    const maior = lista.slice().sort((a, b) => b.valor - a.valor)[0];
    const fixas = lista.filter(o => o.b.tipo === 'fixa').reduce((a, o) => a + o.valor, 0);
    html += '<div class="stat"><div>Total do mês<b>' + C.brl(t.total) + '</b></div><div>Já pago<b style="color:var(--ok)">' + C.brl(t.pago) + '</b></div>' +
      '<div>Maior conta<b>' + (maior ? h(maior.b.nome) : '—') + '</b>' + (maior ? C.brl(maior.valor) : '') + '</div><div>Fixas / outras<b>' + (t.total ? Math.round(fixas / t.total * 100) : 0) + '% / ' + (t.total ? 100 - Math.round(fixas / t.total * 100) : 0) + '%</b></div></div>';
    // categorias
    const cat = {}; lista.forEach(o => cat[o.b.categoria] = (cat[o.b.categoria] || 0) + o.valor);
    const cs = Object.entries(cat).sort((a, b) => b[1] - a[1]), mx = cs.length ? cs[0][1] : 1;
    html += '<div class="sec">Por categoria</div><div class="card bars">' + (cs.length ? cs.map(([c, v]) => '<div class="r"><div class="t"><span>' + C.emojiCat(c) + ' ' + h(c) + '</span><b>' + C.brl(v) + ' <span style="color:var(--mut);font-weight:600">' + Math.round(v / t.total * 100) + '%</span></b></div><div class="tr"><i style="width:' + (v / mx * 100) + '%"></i></div></div>').join('') : '<div class="hint">Sem contas neste mês.</div>') + '</div>';
    // últimos 6 meses
    const meses = Array.from({ length: 6 }, (_, i) => C.ymAdd(mesV, i - 5)).map(s => ({ s, t: totais(C.contasDoMes(st, s, hoje)) }));
    const mm = Math.max(1, ...meses.map(x => x.t.total));
    html += '<div class="sec">Últimos 6 meses</div><div class="card"><div class="hist">' + meses.map(x => '<div class="c"><span class="v">' + compacto(x.t.total) + '</span><div class="col' + (x.s === mesV ? ' cur' : '') + '" style="height:' + Math.max(2, x.t.total / mm * 100) + '%"><i style="height:' + (x.t.total ? x.t.pago / x.t.total * 100 : 0) + '%"></i></div><span class="m">' + mesCurto(x.s) + '</span></div>').join('') + '</div><div class="legend"><span><i style="background:var(--ok)"></i>Pago</span><span><i style="background:var(--prisoft)"></i>Total</span></div></div>';
    // próximos meses
    const prox = Array.from({ length: 3 }, (_, i) => C.ymAdd(mesV, i + 1)).map(s => ({ s, l: C.contasDoMes(st, s, hoje) }));
    html += '<div class="sec">Previsão</div><div class="card">' + prox.map(p => {
      const tt = totais(p.l), d = tt.total - t.total, est = p.l.some(o => o.est);
      return '<div class="kv"><span style="text-transform:capitalize">' + nomeMes(p.s) + '</span><b>' + (est ? '~' : '') + C.brl(tt.total) + ' <span style="color:' + (d > 0 ? 'var(--bad)' : 'var(--ok)') + ';font-size:12px">' + (Math.abs(d) >= 1 ? (d > 0 ? '▲ ' : '▼ ') + C.brl(Math.abs(d)) : '=') + '</span></b></div>';
    }).join('') + '<div class="hint">Inclui fixas, parcelas e a estimativa das contas que variam.</div></div>';
    $('#v-resumo').innerHTML = html; ligarResumo();
  }
  function ligarResumo() {
    $('#rPrev').onclick = () => { mesV = C.ymAdd(mesV, -1); render(); };
    $('#rNext').onclick = () => { mesV = C.ymAdd(mesV, 1); render(); };
  }

  // ---------------- tela: ajustes ----------------
  function renderAjustes() {
    const atual = hojeYM();
    const ativas = st.bills.filter(b => { const u = C.ultimoMes(b); return !u || u >= atual; });
    let html = '<div class="sec">Calendário</div><div class="card">' +
      '<button class="set" id="aAll"><div>Adicionar todas ao calendário<small>iPhone: abre "Adicionar ao Calendário". Android: baixa um .ics (o Samsung Calendário importa; o app Google Agenda não, use a opção abaixo). ' + ativas.length + ' contas ativas.</small></div><span class="go">›</span></button>' +
      (ehIOS() ? '<button class="set" id="aShare"><div>O calendário não abriu?<small>Compartilha o arquivo .ics: salve em Arquivos e toque nele para adicionar</small></div><span class="go">›</span></button>' : '') +
      '<button class="set" id="aGoogle"><div>Google Agenda (uma por uma)<small>Abre o Google Agenda já preenchido, repetindo todo mês</small></div><span class="go">›</span></button>' +
      '<div class="set" style="display:block"><div>Avisos no calendário<small>Valem para o que você enviar daqui para frente</small></div><div class="chips" style="margin-top:8px">' +
      [[3, '3 dias antes'], [2, '2 dias antes'], [1, '1 dia antes'], [0, 'No dia']].map(([d, t]) => '<button class="chip' + (st.cfg.avisos.includes(d) ? ' on' : '') + '" data-av="' + d + '">' + t + '</button>').join('') +
      '</div><label class="f" style="margin-top:6px">Horário do aviso</label><select class="in" id="aHora">' + Array.from({ length: 16 }, (_, i) => i + 6).map(x => '<option value="' + x + '"' + (x === st.cfg.hora ? ' selected' : '') + '>' + x + ':00</option>').join('') + '</select></div></div>' +

      '<div class="sec">Renda</div><div class="card"><label class="f" style="margin-top:0">Renda mensal (opcional)</label><input class="in money" id="aRenda" inputmode="numeric" placeholder="R$ 0,00"><div class="hint">Usada só para mostrar quanto sobra e quanto % as contas ocupam.</div></div>' +

      '<div class="sec">Backup</div><div class="card">' +
      '<button class="set" id="aExp"><div>Fazer backup<small>Salva contas, pagamentos e anexos num arquivo. Guarde no iCloud Drive / Google Drive.</small></div><span class="go">›</span></button>' +
      '<button class="set" id="aImp"><div>Restaurar backup<small>Substitui os dados deste aparelho pelo arquivo</small></div><span class="go">›</span></button></div>' +

      '<div class="sec">Sobre</div><div class="card">' +
      '<div class="set"><div>Seus dados ficam só neste aparelho<small>Nada vai para servidor. Se apagar o app da tela de início ou limpar os dados do navegador, perde tudo: faça backup de vez em quando.</small></div></div>' +
      '<button class="set" id="aInst"><div>Como instalar<small>iPhone (Safari) e Android (Chrome)</small></div><span class="go">›</span></button>' +
      '<button class="set" id="aZerar" style="color:var(--bad)"><div>Apagar todos os dados</div></button>' +
      '<button class="set" id="aAtu"><div>Atualizar o app<small>Versão instalada: ' + VERSAO + '. Busca a versão mais nova agora (suas contas não são apagadas)</small></div><span class="go">⟳</span></button></div>';
    const el = $('#v-ajustes'); el.innerHTML = html;
    el.querySelector('#aAll').onclick = () => exportarICS(ativas);
    const ash = el.querySelector('#aShare'); if (ash) ash.onclick = async () => {
      if (!ativas.length) { toast('Nenhuma conta ativa'); return; }
      const f = new File([C.gerarICS(ativas, st.cfg)], 'contas-alisson.ics', { type: 'text/calendar' });
      ativas.forEach(b => st.agenda[b.id] = C.assinaturaAgenda(b)); salvar();
      if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch (e) {} }
      else aviso('Não disponível', 'Este aparelho não permite compartilhar arquivos daqui.');
    };
    el.querySelector('#aGoogle').onclick = () => {
      const s = abrirSheet('<div class="sh-h"><h2>Google Agenda</h2><button class="x" data-x>✕</button></div><p class="hint">Toque em cada conta, confira e toque em <b>Salvar</b> no Google Agenda. Volte aqui para a próxima.</p>' +
        ativas.map(b => '<button class="item" data-g="' + b.id + '"><div class="ico">' + C.emojiCat(b.categoria) + '</div><div class="inf"><div class="nm">' + h(b.nome) + '</div><div class="sb">Dia ' + b.dia + ' · ' + TIPOS[b.tipo] + '</div></div><div class="vl" data-st>' + (st.agenda[b.id] === C.assinaturaAgenda(b) ? '✅' : '＋') + '</div></button>').join('') +
        (ativas.length ? '' : '<div class="empty">Nenhuma conta ativa.</div>'));
      s.querySelectorAll('[data-g]').forEach(x => x.onclick = () => { const b = st.bills.find(y => y.id === x.dataset.g); st.agenda[b.id] = C.assinaturaAgenda(b); salvar(); x.querySelector('[data-st]').textContent = '✅'; window.open(C.linkGoogle(b), '_blank'); });
    };
    el.querySelectorAll('[data-av]').forEach(x => x.onclick = () => { const d = +x.dataset.av, a = st.cfg.avisos; const i = a.indexOf(d); if (i >= 0) a.splice(i, 1); else a.push(d); salvar(); renderAjustes(); });
    el.querySelector('#aHora').onchange = e => { st.cfg.hora = +e.target.value; salvar(); };
    const gr = campoValor(el.querySelector('#aRenda'), st.cfg.renda);
    el.querySelector('#aRenda').addEventListener('change', () => { st.cfg.renda = gr(); salvar(); toast('Renda salva'); });
    el.querySelector('#aRenda').addEventListener('blur', () => { st.cfg.renda = gr(); salvar(); });
    el.querySelector('#aAtu').onclick = () => atualizarApp(true);
    el.querySelector('#aExp').onclick = exportarBackup;
    el.querySelector('#aImp').onclick = () => { $('#backupIn').value = ''; $('#backupIn').click(); };
    el.querySelector('#aInst').onclick = () => aviso('Como instalar', 'iPhone: abra o link no Safari → toque em Compartilhar (quadrado com seta) → "Adicionar à Tela de Início". Android: abra no Chrome → menu ⋮ → "Instalar app" ou "Adicionar à tela inicial".');
    el.querySelector('#aZerar').onclick = async () => {
      if (!(await perguntar('Apagar tudo?', 'Todas as contas, pagamentos e anexos deste aparelho serão apagados. Faça um backup antes se quiser guardar.', [{ t: 'Apagar tudo', v: 1, cls: 'danger' }, { t: 'Cancelar', v: 0 }]))) return;
      st = PADRAO(); salvar(); DB.clear().catch(() => {}); render(); toast('Dados apagados');
    };
  }

  // ---------------- backup ----------------
  const b64 = buf => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  const deB64 = s => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };
  async function exportarBackup() {
    toast('Preparando backup…');
    const anexos = (await DB.all().catch(() => [])).map(a => ({ id: a.id, tipo: a.tipo, dados: b64(a.dados) }));
    const json = JSON.stringify({ app: 'contas-alisson', em: new Date().toISOString(), dados: st, anexos });
    const nome = 'backup-contas-alisson-' + C.ymdDe(hojeD()) + '.json';
    const file = new File([json], nome, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Backup Contas Alisson' }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = nome; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); toast('Backup baixado');
  }
  $('#backupIn').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (j.app !== 'contas-alisson' || !j.dados || !Array.isArray(j.dados.bills)) throw new Error('formato');
      if (!(await perguntar('Restaurar backup?', 'Backup de ' + new Date(j.em).toLocaleString('pt-BR') + ' com ' + j.dados.bills.length + ' contas. Os dados atuais deste aparelho serão substituídos.', [{ t: 'Restaurar', v: 1, cls: 'pri' }, { t: 'Cancelar', v: 0 }]))) return;
      await DB.clear().catch(() => {});
      for (const a of j.anexos || []) await DB.put({ id: a.id, tipo: a.tipo, dados: deB64(a.dados) });
      st = Object.assign(PADRAO(), j.dados, { cfg: Object.assign(PADRAO().cfg, j.dados.cfg || {}) }); salvar(); render(); toast('Backup restaurado');
    } catch (err) { aviso('Arquivo inválido', 'Esse arquivo não é um backup do Contas Alisson.'); }
  });

  // ---------------- navegação ----------------
  function render() {
    ['mes', 'contas', 'resumo', 'ajustes'].forEach(a => $('#v-' + a).classList.toggle('hide', a !== aba));
    document.querySelectorAll('nav.tab [data-aba]').forEach(b => b.classList.toggle('on', b.dataset.aba === aba));
    ({ mes: renderMes, contas: renderContas, resumo: renderResumo, ajustes: renderAjustes })[aba]();
    atualizarBadge();
  }
  document.querySelectorAll('nav.tab [data-aba]').forEach(b => b.onclick = () => { aba = b.dataset.aba; window.scrollTo(0, 0); render(); });
  $('#fab').onclick = () => { vib(); abrirForm(null); };
  $('#btnHoje').onclick = () => { mesV = hojeYM(); diaSel = null; aba = 'mes'; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  function atualizarBadge() {
    try {
      if (!navigator.setAppBadge) return;
      const n = C.contasDoMes(st, hojeYM(), hojeD()).filter(o => o.status === 'hoje' || o.status === 'atrasada').length + atrasadasAnteriores().length;
      n ? navigator.setAppBadge(n).catch(() => {}) : navigator.clearAppBadge().catch(() => {});
    } catch (e) {}
  }
  // virou o dia com o app aberto? atualiza status
  let diaRender = C.ymdDe(hojeD());
  document.addEventListener('visibilitychange', () => { if (!document.hidden && C.ymdDe(hojeD()) !== diaRender) { if (mesV === diaRender.slice(0, 7)) mesV = hojeYM(); diaRender = C.ymdDe(hojeD()); render(); } });

  // ---------------- instalação ----------------
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  let promptInst = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); promptInst = e; mostrarInstalar(); });
  function mostrarInstalar() {
    if (standalone || localStorage.getItem('ca-inst-x')) return;
    const box = $('#installBox');
    if (promptInst) box.innerHTML = '<div class="install"><span>📲</span><div>Instale o Contas Alisson na tela inicial. <button id="iGo">Instalar</button> · <button id="iX">Agora não</button></div></div>';
    else if (ehIOS()) box.innerHTML = '<div class="install"><span>📲</span><div>Para instalar: toque em <b>Compartilhar</b> (quadrado com seta) e depois <b>"Adicionar à Tela de Início"</b>. Instalado, o iPhone não apaga seus dados. <button id="iX">Ok</button></div></div>';
    else return;
    const g = box.querySelector('#iGo'); if (g) g.onclick = () => { promptInst.prompt(); promptInst = null; box.innerHTML = ''; };
    box.querySelector('#iX').onclick = () => { localStorage.setItem('ca-inst-x', '1'); box.innerHTML = ''; };
  }
  mostrarInstalar();
  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));

  // ---------------- atualização ----------------
  // compara "1.10" > "1.9" corretamente
  const maisNova = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
  async function versaoRemota() {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('http ' + r.status);
    return (await r.json()).versao;
  }
  let atualizando = false;
  async function atualizarApp(manual) {
    if (atualizando) return; atualizando = true;
    const ico = $('#atuIco'); ico.classList.add('girando');
    try {
      let remota;
      try { remota = await versaoRemota(); }
      catch (e) { if (manual) aviso('Sem conexão', 'Não consegui verificar a atualização. Confira a internet e tente de novo. Suas contas continuam salvas.'); return; }
      if (!maisNova(remota, VERSAO)) { if (manual) toast('Você já está na versão mais nova (' + VERSAO + ')'); return; }
      toast('Atualizando para a versão ' + remota + '…');
      // apaga só os arquivos do app guardados para uso offline; contas e anexos ficam no aparelho
      try { const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration(); if (reg) await reg.update(); } catch (e) {}
      try { const ks = await caches.keys(); await Promise.all(ks.filter(k => k.startsWith('contas-alisson')).map(k => caches.delete(k))); } catch (e) {}
      salvar();
      setTimeout(() => location.replace(location.pathname + '?v=' + encodeURIComponent(remota) + '-' + Date.now()), 700);
    } finally { atualizando = false; ico.classList.remove('girando'); }
  }
  $('#btnAtualizar').onclick = () => atualizarApp(true);
  // ao abrir (e ao voltar para o app), verifica em silêncio e marca o botão com uma bolinha se houver versão nova
  async function checarSilencioso() {
    try { const rv = await versaoRemota(); $('#btnAtualizar').classList.toggle('novo', maisNova(rv, VERSAO)); if (maisNova(rv, VERSAO)) toast('Nova versão ' + rv + ' disponível: toque em ⟳'); } catch (e) {}
  }
  setTimeout(checarSilencioso, 2500);
  let ultimaChecagem = Date.now();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - ultimaChecagem > 30 * 60e3) { ultimaChecagem = Date.now(); checarSilencioso(); } });
  // limpa o "?v=" da barra depois de atualizar
  if (location.search.includes('v=')) history.replaceState(null, '', location.pathname);

  render();
})();
