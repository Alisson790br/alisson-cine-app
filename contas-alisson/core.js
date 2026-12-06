/* Contas Alisson — lógica pura (datas, ocorrências, boleto, PIX, calendário). Sem DOM: testável no Node. */
(function (g) {
  'use strict';
  const pad = n => String(n).padStart(2, '0');

  // ---------- meses no formato "AAAA-MM" ----------
  const ymDe = d => d.getFullYear() + '-' + pad(d.getMonth() + 1);
  const ymdDe = d => ymDe(d) + '-' + pad(d.getDate());
  function ymAdd(s, n) {
    let [y, m] = s.split('-').map(Number);
    const t = y * 12 + (m - 1) + n;
    return Math.floor(t / 12) + '-' + pad((t % 12 + 12) % 12 + 1);
  }
  function ymDiff(a, b) { // quantos meses de a até b
    const [ya, ma] = a.split('-').map(Number), [yb, mb] = b.split('-').map(Number);
    return (yb - ya) * 12 + (mb - ma);
  }
  const diasNoMes = s => { const [y, m] = s.split('-').map(Number); return new Date(y, m, 0).getDate(); };
  // conta com dia 31 vence no último dia em meses mais curtos (fev = 28/29)
  const diaVenc = (b, s, reg) => Math.min((reg && reg.dia) || b.dia, diasNoMes(s));
  const dataVenc = (b, s, reg) => { const [y, m] = s.split('-').map(Number); return new Date(y, m - 1, diaVenc(b, s, reg)); };

  function ocorre(b, s) {
    if (!b || !b.inicio) return false;
    if (b.tipo === 'avulsa') return s === b.inicio;
    const d = ymDiff(b.inicio, s);
    if (d < 0) return false;
    if (b.tipo === 'parcelada') return d < (b.parcelas || 1);
    if (b.fim && ymDiff(s, b.fim) < 0) return false;
    return true;
  }
  const parcelaN = (b, s) => ymDiff(b.inicio, s) + 1;
  function ultimoMes(b) {
    if (b.tipo === 'avulsa') return b.inicio;
    if (b.tipo === 'parcelada') return ymAdd(b.inicio, (b.parcelas || 1) - 1);
    return b.fim || null;
  }

  // valor do mês: registro do mês > (variável: último valor conhecido, marcado como estimado) > valor da conta
  function valorMes(st, b, s) {
    const reg = (st.mes[b.id] || {})[s];
    if (reg && reg.valor != null) return { v: reg.valor, est: false };
    if (b.tipo === 'variavel') {
      const regs = st.mes[b.id] || {};
      const ks = Object.keys(regs).filter(k => k < s && regs[k].valor != null).sort();
      return { v: ks.length ? regs[ks[ks.length - 1]].valor : b.valor, est: true };
    }
    return { v: b.valor, est: false };
  }

  // status em relação a "hoje"
  function status(st, b, s, hoje) {
    const reg = (st.mes[b.id] || {})[s];
    if (reg && reg.pago) return 'paga';
    const h = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
    const dias = Math.round((dataVenc(b, s, reg) - h) / 864e5);
    if (dias < 0) return 'atrasada';
    if (dias === 0) return 'hoje';
    if (dias <= 3) return 'breve';
    return 'futura';
  }

  // lista as contas de um mês, ordenadas por dia
  function contasDoMes(st, s, hoje) {
    return st.bills.filter(b => ocorre(b, s)).map(b => {
      const vm = valorMes(st, b, s), reg = (st.mes[b.id] || {})[s];
      return {
        b, s, dia: diaVenc(b, s, reg), data: dataVenc(b, s, reg), valor: vm.v, est: vm.est,
        status: status(st, b, s, hoje), reg: (st.mes[b.id] || {})[s] || {},
        parcela: b.tipo === 'parcelada' ? parcelaN(b, s) + '/' + b.parcelas : null
      };
    }).sort((a, c) => a.dia - c.dia || a.b.nome.localeCompare(c.b.nome, 'pt-BR'));
  }

  // ---------- dinheiro ----------
  const fmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const brl = v => fmt.format(Math.round((v || 0) * 100) / 100);
  const centavosDe = txt => { const d = String(txt || '').replace(/\D/g, ''); return d ? parseInt(d.slice(-12), 10) : 0; };

  // ---------- boleto ----------
  const soDig = s => String(s || '').replace(/\D/g, '');
  function mod10(num) {
    let soma = 0, peso = 2;
    for (let i = num.length - 1; i >= 0; i--) {
      let p = +num[i] * peso; if (p > 9) p = Math.floor(p / 10) + (p % 10);
      soma += p; peso = peso === 2 ? 1 : 2;
    }
    return (10 - (soma % 10)) % 10;
  }
  function mod11conv(num) {
    let soma = 0, peso = 2;
    for (let i = num.length - 1; i >= 0; i--) { soma += +num[i] * peso; peso = peso === 9 ? 2 : peso + 1; }
    const r = soma % 11;
    return (r === 0 || r === 1) ? 0 : (r === 10 ? 1 : 11 - r);
  }
  // fator de vencimento: base 07/10/1997; em 22/02/2025 o fator voltou a 1000. Escolhe a data mais próxima de hoje.
  function fatorData(fator, hoje) {
    if (!fator) return null;
    const a = new Date(1997, 9, 7 + fator);
    const b = fator >= 1000 ? new Date(2025, 1, 22 + (fator - 1000)) : null;
    if (!b) return a;
    return Math.abs(b - hoje) < Math.abs(a - hoje) ? b : a;
  }
  const SEG = { 1: 'Impostos', 2: 'Água', 3: 'Energia', 4: 'Internet e telefone', 5: 'Impostos', 7: 'Transporte' };

  function lerCodigo(txt, hoje) {
    hoje = hoje || new Date();
    const raw = String(txt || '').trim();
    if (/^0002\d{2}/.test(raw) && /BR\.GOV\.BCB\.PIX/i.test(raw)) return lerPix(raw.replace(/[\r\n]+/g, ''));
    const d = soDig(raw);
    if (d.length === 47) { // linha digitável de boleto bancário
      const ok = mod10(d.slice(0, 9)) === +d[9] && mod10(d.slice(10, 20)) === +d[20] && mod10(d.slice(21, 31)) === +d[31];
      const valor = +d.slice(37, 47) / 100;
      return { tipo: 'boleto', valor: valor || null, venc: fatorData(+d.slice(33, 37), hoje), ok, codigo: d };
    }
    if (d.length === 44 && d[0] !== '8') { // código de barras bancário
      const valor = +d.slice(9, 19) / 100;
      return { tipo: 'boleto', valor: valor || null, venc: fatorData(+d.slice(5, 9), hoje), ok: true, codigo: d };
    }
    if ((d.length === 48 || d.length === 44) && d[0] === '8') { // contas de consumo / tributos (convênio)
      let bar = d, ok = true;
      if (d.length === 48) {
        const f = d[2] === '8' || d[2] === '9' ? mod11conv : mod10;
        for (let i = 0; i < 4; i++) { const blk = d.slice(i * 12, i * 12 + 11); if (f(blk) !== +d[i * 12 + 11]) ok = false; }
        bar = d.slice(0, 11) + d.slice(12, 23) + d.slice(24, 35) + d.slice(36, 47);
      }
      const real = bar[2] === '6' || bar[2] === '8';
      const valor = real ? +bar.slice(4, 15) / 100 : null;
      return { tipo: 'convenio', valor: valor || null, venc: null, ok, categoria: SEG[bar[1]] || null, codigo: d };
    }
    return null;
  }
  function lerPix(s) {
    const tags = {}; let i = 0;
    while (i + 4 <= s.length) {
      const id = s.substr(i, 2), len = parseInt(s.substr(i + 2, 2), 10);
      if (isNaN(len)) break;
      tags[id] = s.substr(i + 4, len); i += 4 + len;
    }
    const valor = tags['54'] ? parseFloat(tags['54']) : null;
    return { tipo: 'pix', valor: valor || null, venc: null, ok: true, nome: tags['59'] || null, codigo: s };
  }

  // ---------- categorias ----------
  const CATS = [
    ['Moradia', '🏠'], ['Energia', '💡'], ['Água', '💧'], ['Internet e telefone', '📶'], ['Cartão', '💳'],
    ['Transporte', '🚗'], ['Saúde', '💊'], ['Educação', '🎓'], ['Assinaturas', '📺'], ['Seguros', '🛡️'],
    ['Empréstimo', '🏦'], ['Impostos', '🧾'], ['Compras', '🛍️'], ['Outros', '📌']
  ];
  const emojiCat = c => (CATS.find(x => x[0] === c) || CATS[CATS.length - 1])[1];
  const PALAVRAS = [
    [/\b(luz|energia|enel|equatorial|neoenergia|cemig|coelba|celpe|cosern|light|copel|celesc|cpfl|eletro)/i, 'Energia'],
    [/\b(agua|água|casal|saneamento|sabesp|compesa|embasa|cagece|caern|copasa|cedae|brk)/i, 'Água'],
    [/\b(internet|wi-?fi|fibra|vivo|claro|tim|oi\b|celular|telefone|net\b|plano m[oó]vel)/i, 'Internet e telefone'],
    [/\b(aluguel|condom[ií]nio|financiamento da casa|g[aá]s|moradia)/i, 'Moradia'],
    [/\b(netflix|spotify|prime|amazon|disney|youtube|max\b|hbo|globoplay|deezer|apple|icloud|google one|paramount|crunchyroll|chatgpt|claude|assinatura)/i, 'Assinaturas'],
    [/\b(cart[aã]o|fatura|nubank|inter\b|c6|itaucard|santander|bradescard|picpay|mercado pago)/i, 'Cartão'],
    [/\b(empr[eé]stimo|consignado|financiamento|cr[eé]dito pessoal)/i, 'Empréstimo'],
    [/\b(iptu|ipva|das\b|mei\b|imposto|darf|licenciamento|taxa)/i, 'Impostos'],
    [/\b(faculdade|escola|curso|mensalidade|ingl[eê]s|col[eé]gio)/i, 'Educação'],
    [/\b(plano de sa[uú]de|unimed|hapvida|amil|bradesco sa[uú]de|sulam[eé]rica|farm[aá]cia|academia|dentista|odonto)/i, 'Saúde'],
    [/\b(seguro|porto seguro)/i, 'Seguros'],
    [/\b(combust[ií]vel|gasolina|uber|carro|moto|estacionamento|ped[aá]gio|sem parar|onibus|ônibus)/i, 'Transporte']
  ];
  const sugerirCat = nome => { for (const [re, c] of PALAVRAS) if (re.test(nome || '')) return c; return null; };

  // ---------- calendário (.ics e Google Agenda) ----------
  const ymd = d => d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate());
  function regraDia(dia) { // 29/30/31: usa o último dia possível nos meses curtos (sem pular fevereiro)
    if (dia <= 28) return 'BYMONTHDAY=' + dia;
    const l = []; for (let i = 28; i <= dia; i++) l.push(i);
    return 'BYMONTHDAY=' + l.join(',') + ';BYSETPOS=-1';
  }
  function rrule(b) {
    if (b.tipo === 'avulsa') return null;
    let r = 'FREQ=MONTHLY;' + regraDia(b.dia);
    if (b.tipo === 'parcelada') r += ';COUNT=' + (b.parcelas || 1);
    else if (b.fim) r += ';UNTIL=' + ymd(dataVenc(b, b.fim));
    return r;
  }
  function tituloEvento(b) {
    const v = (b.tipo === 'variavel' ? '~' : '') + brl(b.valor);
    return emojiCat(b.categoria) + ' ' + b.nome + ' — ' + v + (b.tipo === 'parcelada' ? ' (' + b.parcelas + 'x)' : '');
  }
  function descEvento(b) {
    const t = { fixa: 'Conta fixa mensal', variavel: 'Conta mensal (valor muda; o valor é estimado)', parcelada: 'Parcelado em ' + b.parcelas + 'x', avulsa: 'Conta avulsa' }[b.tipo];
    return ['Contas Alisson', t, b.obs || ''].filter(Boolean).join('\n');
  }
  const esc = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  function dobrar(linha) { // linhas de no máximo 75 bytes (RFC 5545), sem quebrar caracteres acentuados
    const enc = new TextEncoder(); const out = []; let cur = '', bytes = 0;
    for (const ch of linha) {
      const n = enc.encode(ch).length;
      if (bytes + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
      cur += ch; bytes += n;
    }
    out.push(cur);
    return out.join('\r\n ');
  }
  function gatilhos(cfg) { // dias antes + hora → TRIGGER relativo ao início (00:00) do evento de dia inteiro
    const h = cfg.hora == null ? 9 : cfg.hora;
    return (cfg.avisos || [1, 0]).map(dias => dias === 0 ? 'PT' + h + 'H' : '-PT' + (dias * 24 - h) + 'H');
  }
  function veventos(b, cfg, agora) {
    const ini = dataVenc(b, b.inicio), fimDia = new Date(ini.getFullYear(), ini.getMonth(), ini.getDate() + 1);
    const L = ['BEGIN:VEVENT', 'UID:' + b.id + '@contas-alisson', 'DTSTAMP:' + agora,
      'DTSTART;VALUE=DATE:' + ymd(ini), 'DTEND;VALUE=DATE:' + ymd(fimDia),
      'SUMMARY:' + esc(tituloEvento(b)), 'DESCRIPTION:' + esc(descEvento(b)), 'TRANSP:TRANSPARENT'];
    const r = rrule(b); if (r) L.push('RRULE:' + r);
    for (const t of gatilhos(cfg)) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc('Vence: ' + b.nome), 'TRIGGER:' + t, 'END:VALARM');
    L.push('END:VEVENT');
    return L;
  }
  function gerarICS(bills, cfg) {
    const d = new Date();
    const agora = d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + 'T' + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) + 'Z';
    let L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Contas Alisson//PT-BR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Contas Alisson'];
    for (const b of bills) L = L.concat(veventos(b, cfg || {}, agora));
    L.push('END:VCALENDAR');
    return L.map(dobrar).join('\r\n') + '\r\n';
  }
  function linkGoogle(b) {
    const ini = dataVenc(b, b.inicio), fimDia = new Date(ini.getFullYear(), ini.getMonth(), ini.getDate() + 1);
    const p = new URLSearchParams({ action: 'TEMPLATE', text: tituloEvento(b), dates: ymd(ini) + '/' + ymd(fimDia), details: descEvento(b) });
    const r = rrule(b); if (r) p.set('recur', 'RRULE:' + r);
    return 'https://calendar.google.com/calendar/render?' + p.toString();
  }
  // assinatura dos campos que vão para a agenda (para avisar quando a conta mudou depois de exportada)
  const assinaturaAgenda = b => [b.nome, b.valor, b.dia, b.tipo, b.inicio, b.fim || '', b.parcelas || '', b.categoria].join('|');

  const API = { pad, ymDe, ymdDe, ymAdd, ymDiff, diasNoMes, diaVenc, dataVenc, ocorre, parcelaN, ultimoMes, valorMes, status, contasDoMes,
    brl, centavosDe, lerCodigo, mod10, mod11conv, fatorData, CATS, emojiCat, sugerirCat, regraDia, rrule, gerarICS, linkGoogle, assinaturaAgenda, tituloEvento };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else g.Core = API;
})(typeof self !== 'undefined' ? self : this);
