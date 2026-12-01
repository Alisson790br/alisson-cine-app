/* Minha Escala — app */
(function () {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const E = window.EscalaEngine;
  const KEY = 'minhaescala.v1';

  // ---------------- estado ----------------
  let db;
  let tab = 'me';
  let ui = { todayDate: null, todayTeam: 'all', teamSel: null, calMonth: null };
  let imp = null; // importação em andamento

  const nativeStore = () => window.AndroidOCR && window.AndroidOCR.loadData;
  const EMPTY = () => ({ teams: [], me: null, theme: 'system', savedAt: 0 });
  // IndexedDB: grava de forma confirmada no disco (o localStorage do iPhone pode se perder ao fechar o app)
  const idb = (() => {
    let p = null;
    const open = () => p || (p = new Promise((res, rej) => {
      try {
        const r = indexedDB.open('minhaescala', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      } catch (e) { rej(e); }
    }));
    return {
      get: () => open().then(d => new Promise((res, rej) => { const q = d.transaction('kv').objectStore('kv').get('db'); q.onsuccess = () => res(q.result || null); q.onerror = () => rej(q.error); })),
      set: v => open().then(d => new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, 'db'); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }))
    };
  })();
  function parseDb(raw) { try { const d = typeof raw === 'string' ? JSON.parse(raw) : raw; if (d && d.teams) return d; } catch (e) {} return null; }
  function load() {
    try { if (nativeStore()) return parseDb(window.AndroidOCR.loadData()) || EMPTY(); } catch (e) {}
    try { return parseDb(localStorage.getItem(KEY)) || EMPTY(); } catch (e) { return EMPTY(); }
  }
  // na abertura: usa a cópia mais recente entre IndexedDB e localStorage
  async function restore() {
    if (nativeStore()) return;
    try {
      const fromIdb = parseDb(await idb.get());
      if (fromIdb && (fromIdb.savedAt || 0) > (db.savedAt || 0)) { db = fromIdb; applyTheme(); render(); }
      else if (db.teams.length && (!fromIdb || (db.savedAt || 0) > (fromIdb.savedAt || 0))) idb.set(JSON.stringify(db)).catch(() => {});
    } catch (e) {}
    try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}
  }
  function save() {
    db.savedAt = Date.now();
    const raw = JSON.stringify(db);
    let ok = false;
    try { if (nativeStore()) { window.AndroidOCR.saveData(raw); return; } } catch (e) {}
    try { localStorage.setItem(KEY, raw); ok = true; } catch (e) {}
    idb.set(raw).then(() => {}, () => { if (!ok) toast('Não foi possível salvar'); });
  }
  // salva também quando o app vai para segundo plano/fecha
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && db.teams.length) save(); });
  window.addEventListener('pagehide', () => { if (db.teams.length) save(); });

  // backup em arquivo
  function exportBackup() {
    const raw = JSON.stringify(db, null, 1);
    const name = `minha-escala-backup-${todayISO()}.json`;
    const file = new File([raw], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title: 'Backup Minha Escala' }).catch(() => {}); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function importBackup() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'application/json,.json';
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      const d = parseDb(await f.text());
      if (!d) { toast('Arquivo de backup inválido'); return; }
      db = d; save(); applyTheme(); go('me'); toast('Backup restaurado');
    };
    inp.click();
  }

  db = load();

  // ---------------- utilidades ----------------
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Math.random().toString(36).slice(2, 10);
  const nkey = s => E.norm(s).replace(/[^A-Z ]/g, '').replace(/\s+/g, ' ').trim();
  function todayISO() {
    const q = new URLSearchParams(location.search).get('today');
    return q || E.iso(new Date());
  }
  const parseISO = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addISO = (s, n) => E.iso(E.addDays(parseISO(s), n));
  const WD = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
  const fmtLong = s => { const d = parseISO(s); return `${['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'][d.getDay()]}, ${d.getDate()} de ${MES[d.getMonth()]}`; };
  const fmtShort = s => { const d = parseISO(s); return `${WD[d.getDay()]}, ${d.getDate()} ${MES[d.getMonth()].slice(0, 3)}`; };
  const diffDays = (a, b) => Math.round((parseISO(b) - parseISO(a)) / 864e5);
  const initials = n => (n || '?').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  const PALETTE = [['#ede9fe', '#6d28d9'], ['#dbeafe', '#1d4ed8'], ['#dcfce7', '#15803d'], ['#fef3c7', '#b45309'], ['#fce7f3', '#be185d'], ['#cffafe', '#0e7490'], ['#ffe4e6', '#be123c'], ['#e0e7ff', '#4338ca']];
  const avColor = n => { let h = 0; for (const c of (n || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; };
  const avatar = (n, cls = 'av', extra = '') => { const [bg, fg] = avColor(n); return `<div class="${cls}" style="background:${bg};color:${fg};${extra}">${esc(initials(n))}</div>`; };

  const CODES = {
    'T': { label: 'Trabalho', short: 'T', cls: 'T' },
    'FO': { label: 'Folga', short: 'FO', cls: 'FO' },
    'FÉRIAS': { label: 'Férias', short: 'FÉR', cls: 'FERIAS' },
    'DAYOFF': { label: 'Day off', short: 'DAY', cls: 'DAYOFF' },
    'ATESTADO': { label: 'Atestado', short: 'AT', cls: 'X' },
    '': { label: 'Sem escala', short: '–', cls: 'NONE' }
  };
  const info = c => CODES[c] || { label: c || 'Sem escala', short: (c || '–').slice(0, 3), cls: c ? 'X' : 'NONE' };
  const chip = c => { const i = info(c); return `<span class="chip c-${i.cls}">${esc(i.short)}</span>`; };
  const isOff = c => c === 'FO' || c === 'DAYOFF';

  function lev(a, b) {
    const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, i) => i);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }
  function closeName(a, b) {
    const x = nkey(a), y = nkey(b);
    if (!x || !y) return false;
    if (x === y) return true;
    const d = lev(x, y);
    return d <= Math.max(1, Math.floor(Math.max(x.length, y.length) * 0.25));
  }

  // ---------------- tema ----------------
  function applyTheme() {
    const dark = db.theme === 'dark' || (db.theme !== 'light' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    try { window.AndroidOCR && window.AndroidOCR.setDark && window.AndroidOCR.setDark(dark); } catch (e) {}
  }
  if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener && matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

  // ---------------- dados ----------------
  function findMe() {
    if (!db.me) return null;
    for (const t of db.teams) for (const m of t.members) if (m.id === db.me.memberId) return { team: t, m };
    // fallback por nome (após reimportações)
    for (const t of db.teams) for (const m of t.members) if (closeName(m.name, db.me.name)) { db.me.memberId = m.id; save(); return { team: t, m }; }
    return null;
  }
  function allMembers() { const out = []; for (const t of db.teams) for (const m of t.members) out.push({ team: t, m }); return out; }
  function teamDates(t) { const s = new Set(); for (const m of t.members) Object.keys(m.days).forEach(d => s.add(d)); return [...s].sort(); }

  // ---------------- toast / sheet ----------------
  let toastT;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2400); }
  function openSheet(html, onMount) {
    $('#sheet-body').innerHTML = html;
    $('#sheet').classList.add('show'); $('#sheet-backdrop').classList.add('show');
    onMount && onMount($('#sheet-body'));
  }
  function closeSheet() { $('#sheet').classList.remove('show'); $('#sheet-backdrop').classList.remove('show'); }
  $('#sheet-backdrop').addEventListener('click', closeSheet);

  // ---------------- navegação ----------------
  function go(t) {
    tab = t;
    $$('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
    render(true);
  }
  $$('.tab').forEach(b => b.addEventListener('click', () => go(b.dataset.tab)));
  $('#fab').addEventListener('click', () => pickFiles());

  function render(anim) {
    const v = $('#view');
    const html = ({ me: viewMe, today: viewToday, teams: viewTeams, settings: viewSettings })[tab]();
    v.innerHTML = html;
    if (anim) { v.classList.remove('fade'); void v.offsetWidth; v.classList.add('fade'); v.scrollTop = 0; }
    bind(v);
  }

  // ---------------- telas ----------------
  const ICONS = {
    clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    left: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>',
    right: '<svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg>',
    cam: '<svg viewBox="0 0 24 24"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.8l1.4-2h4.6l1.4 2h1.8A2.5 2.5 0 0 1 20 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5Z"/><circle cx="12" cy="12.5" r="3.5"/></svg>',
    pin: '<svg viewBox="0 0 24 24"><path d="M12 17v5M8 3h8l-1 6 3 3v2H6v-2l3-3z"/></svg>',
    user: '<svg viewBox="0 0 24 24"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0"/></svg>',
    moon: '<svg viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>',
    edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="M5 12l5 5L20 7"/></svg>',
    alert: '<svg viewBox="0 0 24 24"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>',
    info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
    coffee: '<svg viewBox="0 0 24 24"><path d="M4 8h13v5a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6zM17 9h1.5a2.5 2.5 0 0 1 0 5H17M8 2v3M12 2v3"/></svg>',
    users: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M3 19a6 6 0 0 1 12 0"/><circle cx="17" cy="9" r="2.5"/><path d="M15.5 14.2A5 5 0 0 1 21 19"/></svg>'
  };

  function emptyState() {
    return `<div class="empty">
      <div class="art">${illustration()}</div>
      <h2>Sua escala em segundos</h2>
      <p>Envie a foto ou o print da escala. O app lê a tabela, separa as equipes e mostra seus dias de trabalho e folga.</p>
      <button class="btn block" data-act="pick">${ICONS.cam} Enviar foto da escala</button>
      <div class="steps">
        <div><i>1</i>Envie uma ou várias fotos — cada foto é uma equipe</div>
        <div><i>2</i>Confira a leitura e corrija se precisar</div>
        <div><i>3</i>Escolha o seu nome para fixar a sua escala</div>
      </div></div>`;
  }
  function illustration() {
    return `<svg viewBox="0 0 170 150" style="width:170px;height:150px;stroke:none">
      <defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5b4cf0"/><stop offset="1" stop-color="#c026d3"/></linearGradient></defs>
      <rect x="18" y="20" width="134" height="112" rx="22" fill="url(#g1)"/>
      <rect x="30" y="44" width="110" height="78" rx="12" fill="#fff" opacity=".95"/>
      ${[0, 1, 2, 3, 4].map(c => [0, 1, 2].map(r => `<rect x="${38 + c * 20}" y="${52 + r * 22}" width="14" height="14" rx="4" fill="${(c + r) % 4 === 1 ? '#f59e0b' : (c === 4 && r === 2) ? '#8b5cf6' : '#10b981'}" opacity=".9"/>`).join('')).join('')}
      <rect x="48" y="10" width="8" height="20" rx="4" fill="#312e81"/><rect x="114" y="10" width="8" height="20" rx="4" fill="#312e81"/>
      <circle cx="140" cy="118" r="20" fill="#fff"/><path d="M131 118l6 6 12-13" stroke="#10b981" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  }

  function chooseMeBlock(title) {
    const groups = db.teams.map(t => `<div class="section-title">${esc(t.name)}<span class="count">${t.members.length}</span></div>
      <div class="list">${t.members.map(m => `<button class="person" data-act="setme" data-id="${m.id}">${avatar(m.name)}<div class="nm"><b>${esc(m.name)}</b><span>${esc(m.hours || '')}</span></div>${ICONS.pin}</button>`).join('')}</div>`).join('');
    return `<div class="top"><div><h1>${title || 'Quem é você?'}</h1><div class="sub">Toque no seu nome para fixar a sua escala</div></div></div>${groups}`;
  }

  function viewMe() {
    if (!db.teams.length) return emptyState();
    const me = findMe();
    if (!me) return chooseMeBlock();
    const { team, m } = me;
    const today = todayISO();
    const st = m.days[today];
    const i = info(st);
    const first = m.name.split(' ')[0];
    const dates = Object.keys(m.days).sort();
    const futureOff = dates.filter(d => d > today && isOff(m.days[d]));
    const nextOff = futureOff[0];
    const nextWork = dates.find(d => d > today && m.days[d] === 'T');
    const cnt = c => dates.filter(d => (c === 'FO' ? isOff(m.days[d]) : m.days[d] === c)).length;
    let nextCard = '';
    if (isOff(st) || st === 'FÉRIAS') {
      nextCard = nextWork ? `<div class="card next"><div class="ic" style="background:var(--t-bg);color:var(--t)">${ICONS.clock}</div><div class="tx"><b>Volta ao trabalho ${diffDays(today, nextWork) === 1 ? 'amanhã' : 'em ' + diffDays(today, nextWork) + ' dias'}</b><span>${fmtLong(nextWork)}</span></div></div>` : '';
    } else if (nextOff) {
      const n = diffDays(today, nextOff);
      const mates = team.members.filter(x => x.id !== m.id && isOff(x.days[nextOff])).map(x => x.name.split(' ')[0]);
      nextCard = `<div class="card next"><div class="ic">${ICONS.coffee}</div><div class="tx"><b>Próxima folga ${n === 1 ? 'amanhã' : 'em ' + n + ' dias'}</b><span>${fmtLong(nextOff)}${mates.length ? ' · junto com ' + esc(mates.slice(0, 3).join(', ')) + (mates.length > 3 ? ' +' + (mates.length - 3) : '') : ''}</span></div></div>`;
    }
    // semana
    const week = [];
    for (let k = -1; k < 13; k++) {
      const d = addISO(today, k); const dd = parseISO(d);
      week.push(`<div class="day ${d === today ? 'today' : ''}"><div class="wd">${WD[dd.getDay()]}</div><div class="dn">${dd.getDate()}</div>${chip(m.days[d] || '')}</div>`);
    }
    if (!ui.calMonth) ui.calMonth = today.slice(0, 7);
    return `
      <div class="hero st-${i.cls === 'X' ? 'NONE' : i.cls}">
        <div class="who">${avatar(m.name, 'avatar')}<div><div style="font-size:15px">Olá, ${esc(first)}</div><div style="font-size:12px;opacity:.8">${esc(team.name)}</div></div></div>
        <div class="date">Hoje · ${fmtLong(today)}</div>
        <div class="status">${st === 'T' ? 'Dia de trabalho' : esc(i.label)}</div>
        ${m.hours && st === 'T' ? `<div class="hours">${ICONS.clock}${esc(m.hours)}</div>` : ''}
      </div>
      ${nextCard}
      <div class="mini-stats">
        <div class="stat t"><b>${cnt('T')}</b><span>Trabalho</span></div>
        <div class="stat fo"><b>${cnt('FO')}</b><span>Folgas</span></div>
        <div class="stat fe"><b>${cnt('FÉRIAS')}</b><span>Férias</span></div>
      </div>
      <div class="section-title">Próximos dias</div>
      <div class="week" id="week">${week.join('')}</div>
      <div class="section-title">Calendário</div>
      <div class="card">${calendar(m, ui.calMonth, today, true)}</div>`;
  }

  function calendar(m, ym, today, nav) {
    const [y, mo] = ym.split('-').map(Number);
    const first = new Date(y, mo - 1, 1), days = new Date(y, mo, 0).getDate();
    const lead = (first.getDay() + 6) % 7; // semana começa na segunda
    let cells = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map(h => `<div class="h">${h}</div>`).join('');
    for (let i = 0; i < lead; i++) cells += '<div></div>';
    for (let d = 1; d <= days; d++) {
      const iso = `${ym}-${String(d).padStart(2, '0')}`;
      const c = m.days[iso];
      const ii = info(c);
      cells += `<div class="d ${c == null ? 'empty' : 'c-' + ii.cls} ${iso === today ? 'today' : ''}">${d}${c != null && c !== '' ? `<small>${esc(ii.short)}</small>` : ''}</div>`;
    }
    return `<div class="cal-head"><b>${MES[mo - 1]} ${y}</b>${nav ? `<div class="cal-nav"><button data-act="cal" data-d="-1">${ICONS.left}</button><button data-act="cal" data-d="1">${ICONS.right}</button></div>` : ''}</div>
      <div class="cal">${cells}</div>
      <div class="legend"><span><i style="background:var(--t)"></i>Trabalho</span><span><i style="background:var(--fo)"></i>Folga</span><span><i style="background:var(--fe)"></i>Férias</span><span><i style="background:var(--do)"></i>Day off</span></div>`;
  }

  function viewToday() {
    if (!db.teams.length) return emptyState();
    const d = ui.todayDate || todayISO();
    const meId = db.me && db.me.memberId;
    const teams = ui.todayTeam === 'all' ? db.teams : db.teams.filter(t => t.id === ui.todayTeam);
    const ppl = []; teams.forEach(t => t.members.forEach(m => ppl.push({ t, m, c: m.days[d] == null ? '' : m.days[d] })));
    const start = h => (h || '99').slice(0, 5);
    const work = ppl.filter(p => p.c === 'T').sort((a, b) => start(a.m.hours).localeCompare(start(b.m.hours)) || a.m.name.localeCompare(b.m.name));
    const off = ppl.filter(p => isOff(p.c));
    const vac = ppl.filter(p => p.c === 'FÉRIAS');
    const other = ppl.filter(p => p.c !== 'T' && !isOff(p.c) && p.c !== 'FÉRIAS');
    const rel = diffDays(todayISO(), d);
    const relTxt = rel === 0 ? 'Hoje' : rel === 1 ? 'Amanhã' : rel === -1 ? 'Ontem' : (rel > 0 ? `Daqui a ${rel} dias` : `Há ${-rel} dias`);
    const item = p => `<button class="person ${p.m.id === meId ? 'me' : ''}" data-act="person" data-id="${p.m.id}">${avatar(p.m.name)}<div class="nm"><b>${esc(p.m.name)}${p.m.id === meId ? '<span class="badge-me">VOCÊ</span>' : ''}</b><span>${ui.todayTeam === 'all' ? esc(p.t.name) + ' · ' : ''}${esc(p.m.hours || '')}</span></div>${chip(p.c)}</button>`;
    const sec = (title, arr) => arr.length ? `<div class="section-title">${title}<span class="count">${arr.length}</span></div><div class="list">${arr.map(item).join('')}</div>` : '';
    return `
      <div class="top"><div><h1>Quem trabalha</h1><div class="sub">Veja a equipe em qualquer dia</div></div></div>
      <div class="date-nav"><button data-act="tday" data-d="-1">${ICONS.left}</button><div class="mid"><b>${fmtLong(d)}</b><span>${relTxt}</span></div><button data-act="tday" data-d="1">${ICONS.right}</button></div>
      <div class="chips"><button class="pill ${ui.todayTeam === 'all' ? 'on' : ''}" data-act="tteam" data-id="all">Todas</button>${db.teams.map(t => `<button class="pill ${ui.todayTeam === t.id ? 'on' : ''}" data-act="tteam" data-id="${t.id}">${esc(t.name)}</button>`).join('')}</div>
      <div class="summary">
        <div style="background:var(--t-bg);color:var(--t)"><b>${work.length}</b><span>Trabalhando</span></div>
        <div style="background:var(--fo-bg);color:var(--fo)"><b>${off.length}</b><span>De folga</span></div>
        <div style="background:var(--fe-bg);color:var(--fe)"><b>${vac.length}</b><span>Férias</span></div>
      </div>
      ${sec('Trabalhando', work)}${sec('De folga', off)}${sec('Férias', vac)}${sec('Sem escala neste dia', other)}`;
  }

  function viewTeams() {
    if (!db.teams.length) return emptyState();
    if (!ui.teamSel || !db.teams.find(t => t.id === ui.teamSel)) ui.teamSel = (findMe() || {}).team ? findMe().team.id : db.teams[0].id;
    const t = db.teams.find(x => x.id === ui.teamSel);
    const today = todayISO();
    const meId = db.me && db.me.memberId;
    return `
      <div class="top"><div><h1>Equipes</h1><div class="sub">${db.teams.length} equipe${db.teams.length > 1 ? 's' : ''} · toque no nome ou no dia para ver/editar</div></div></div>
      <div class="chips">${db.teams.map(x => `<button class="pill ${x.id === t.id ? 'on' : ''}" data-act="tsel" data-id="${x.id}">${esc(x.name)} · ${x.members.length}</button>`).join('')}</div>
      <div class="team-actions"><button class="btn ghost small" data-act="trename">${ICONS.edit} Renomear</button><button class="btn ghost small" data-act="tdelete">${ICONS.trash} Excluir</button></div>
      ${gridTable(t, { today, meId, editable: true })}`;
  }

  function gridTable(t, o) {
    const dates = o.dates || teamDates(t);
    const head = dates.map(d => { const dd = parseISO(d); return `<th class="${d === o.today ? 'today' : ''}" ${d === o.today && !o.review ? 'id="col-today"' : ''}>${WD[dd.getDay()]}<b>${dd.getDate()}</b></th>`; }).join('');
    const rows = t.members.map((m, ri) => {
      const flagName = o.review && m._flagName;
      const nm = o.review
        ? `<input class="nm-input" data-act="rname" data-r="${ri}" value="${esc(m.name)}"><input class="hr-input" data-act="rhours" data-r="${ri}" value="${esc(m.hours || '')}" placeholder="horário">`
        : `<b>${esc(m.name)}</b><span>${esc(m.hours || '')}</span>`;
      const cells = dates.map((d, ci) => `<td class="v ${d === o.today ? 'today-col' : ''} ${o.review && m._flags && m._flags[d] ? 'flag' : ''}" data-act="${o.review ? 'rcell' : 'cell'}" data-m="${m.id}" data-r="${ri}" data-d="${d}">${chip(m.days[d] == null ? '' : m.days[d])}</td>`).join('');
      return `<tr class="${m.id === o.meId ? 'me' : ''} ${flagName ? 'flag-name' : ''}"><td class="nmcol" ${o.review ? '' : `data-act="person" data-id="${m.id}"`}>${o.review ? `<div class="nmwrap"><div>${nm}</div><button class="del-row" data-act="rdel" data-r="${ri}">${ICONS.close}</button></div>` : nm}</td>${cells}</tr>`;
    }).join('');
    return `<div class="grid-wrap ${o.review ? 'review' : ''}" id="grid-wrap"><table class="grid"><thead><tr><th class="nmcol">Colaborador</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  function viewSettings() {
    const me = findMe();
    const th = db.theme || 'system';
    return `
      <div class="top"><div><h1>Ajustes</h1><div class="sub">Preferências do app</div></div></div>
      <div class="card settings">
        <button class="item" data-act="changeme"><div class="ic">${ICONS.user}</div><div class="tx"><b>Minha escala fixada</b><span>${me ? esc(me.m.name) + ' · ' + esc(me.team.name) : 'Nenhum nome fixado'}</span></div>${ICONS.right}</button>
        <div class="item"><div class="ic">${ICONS.moon}</div><div class="tx"><b>Tema</b><span>Aparência do app</span></div>
          <div class="seg">${[['system', 'Auto'], ['light', 'Claro'], ['dark', 'Escuro']].map(([k, l]) => `<button class="${th === k ? 'on' : ''}" data-act="theme" data-v="${k}">${l}</button>`).join('')}</div></div>
        <button class="item" data-act="pick"><div class="ic">${ICONS.cam}</div><div class="tx"><b>Importar nova escala</b><span>Atualiza as equipes com os novos dias</span></div>${ICONS.right}</button>
        <button class="item" data-act="backup"><div class="ic">${ICONS.check}</div><div class="tx"><b>Fazer backup</b><span>Salva suas equipes num arquivo (Arquivos/WhatsApp/e-mail)</span></div>${ICONS.right}</button>
        <button class="item" data-act="restore"><div class="ic">${ICONS.users}</div><div class="tx"><b>Restaurar backup</b><span>Recupera as equipes de um arquivo de backup</span></div>${ICONS.right}</button>
        <button class="item" data-act="wipe"><div class="ic" style="background:#fee2e2;color:#ef4444">${ICONS.trash}</div><div class="tx"><b>Apagar todos os dados</b><span>Remove equipes e nome fixado</span></div></button>
      </div>
      <div class="card settings" style="margin-top:12px">
        <div class="item"><div class="ic">${ICONS.info}</div><div class="tx"><b>Como funciona a leitura</b><span>Tudo é lido no próprio celular, sem internet. Cada foto vira uma equipe. Em novas escalas, equipes e pessoas com o mesmo nome são atualizadas automaticamente.</span></div></div>
      </div>
      <div class="footer-note">Minha Escala · v1.2 · leitor ${window.EscalaOCR && EscalaOCR.hasNative() ? 'ML Kit + Tesseract' : 'Tesseract'}</div>`;
  }

  // ---------------- eventos ----------------
  function bind(root) {
    $$('[data-act]', root).forEach(el => {
      const a = el.dataset.act;
      if (el.tagName === 'INPUT') { el.addEventListener('input', e => onInput(a, el, e)); return; }
      el.addEventListener('click', e => { e.stopPropagation(); onAct(a, el); });
    });
    const wk = $('#week', root); if (wk) wk.scrollLeft = 0;
    const gw = $('#grid-wrap', root), ct = $('#col-today', root);
    if (gw && ct) gw.scrollLeft = Math.max(0, ct.offsetLeft - 150 - 44);
  }

  function onAct(a, el) {
    const id = el.dataset.id;
    switch (a) {
      case 'pick': pickFiles(); break;
      case 'setme': {
        const f = allMembers().find(x => x.m.id === id);
        if (f) { db.me = { memberId: f.m.id, name: f.m.name, teamId: f.team.id }; save(); closeSheet(); toast(`Escala de ${f.m.name.split(' ')[0]} fixada`); go('me'); }
        break;
      }
      case 'changeme': openSheet(`<h3>Fixar minha escala</h3><div class="muted">Escolha o seu nome</div>${chooseMeBlock('').replace(/<div class="top">[\s\S]*?<\/div><\/div><\/div>/, '')}`, r => bind(r)); break;
      case 'cal': { const [y, m] = ui.calMonth.split('-').map(Number); const d = new Date(y, m - 1 + Number(el.dataset.d), 1); ui.calMonth = E.iso(d).slice(0, 7); render(); break; }
      case 'tday': ui.todayDate = addISO(ui.todayDate || todayISO(), Number(el.dataset.d)); render(); break;
      case 'tteam': ui.todayTeam = id; render(); break;
      case 'tsel': ui.teamSel = id; render(); break;
      case 'person': personSheet(id); break;
      case 'cell': cellSheet(el.dataset.m, el.dataset.d); break;
      case 'trename': renameTeam(); break;
      case 'tdelete': deleteTeam(); break;
      case 'theme': db.theme = el.dataset.v; save(); applyTheme(); render(); break;
      case 'backup': exportBackup(); break;
      case 'restore': importBackup(); break;
      case 'wipe': confirmSheet('Apagar tudo?', 'Todas as equipes e o nome fixado serão removidos deste celular.', 'Apagar', () => { db = Object.assign(EMPTY(), { theme: db.theme }); save(); go('me'); }); break;
      // revisão da importação
      case 'rcell': reviewCell(Number(el.dataset.r), el.dataset.d); break;
      case 'rdel': { const t = imp.results[imp.sel]; t.members.splice(Number(el.dataset.r), 1); renderImport(); break; }
      case 'rtab': imp.sel = Number(el.dataset.i); renderImport(); break;
      case 'rshift': shiftMonth(Number(el.dataset.d)); break;
      case 'rsave': saveImport(); break;
      case 'rclose': closeImport(); break;
      case 'rmore': pickFiles(true); break;
      case 'rdrop': { imp.results.splice(imp.sel, 1); imp.sel = 0; if (!imp.results.length) closeImport(); else renderImport(); break; }
    }
  }
  function onInput(a, el) {
    if (!imp) return;
    const t = imp.results[imp.sel];
    if (a === 'rname') { const m = t.members[Number(el.dataset.r)]; m.name = el.value; m._flagName = false; el.closest('tr').classList.remove('flag-name'); }
    if (a === 'rhours') { t.members[Number(el.dataset.r)].hours = el.value; }
    if (a === 'rteam') { t.teamName = el.value; const tb = $(`[data-act="rtab"][data-i="${imp.sel}"]`); if (tb) tb.textContent = el.value || `Equipe ${imp.sel + 1}`; }
  }

  function confirmSheet(title, msg, okTxt, fn) {
    openSheet(`<h3>${esc(title)}</h3><div class="muted">${esc(msg)}</div><div class="row-actions"><button class="btn ghost" id="cs-no">Cancelar</button><button class="btn danger" id="cs-ok">${esc(okTxt)}</button></div>`, r => {
      $('#cs-no', r).onclick = closeSheet; $('#cs-ok', r).onclick = () => { closeSheet(); fn(); };
    });
  }

  function personSheet(id) {
    const f = allMembers().find(x => x.m.id === id); if (!f) return;
    const { team, m } = f; const today = todayISO();
    const isMe = db.me && db.me.memberId === m.id;
    const st = m.days[today];
    openSheet(`
      <div style="display:flex;gap:12px;align-items:center;margin-bottom:14px">${avatar(m.name, 'avatar', 'width:52px;height:52px;border-radius:17px;font-size:18px')}
        <div style="flex:1"><h3>${esc(m.name)}</h3><div class="muted" style="margin:0">${esc(team.name)}${m.hours ? ' · ' + esc(m.hours) : ''}</div></div></div>
      <div class="notice ${st === 'T' ? 'ok' : ''}" style="align-items:center">${st === 'T' ? ICONS.check : ICONS.coffee}<div><b>Hoje:</b> ${esc(info(st).label)}</div></div>
      <div class="card" style="box-shadow:none">${calendar(m, today.slice(0, 7), today, false)}</div>
      <div class="row-actions" style="margin-top:14px">
        <button class="btn ghost" id="ps-edit">${ICONS.edit} Editar</button>
        ${isMe ? `<button class="btn" disabled>${ICONS.check} Sua escala</button>` : `<button class="btn" id="ps-pin">${ICONS.pin} Fixar como eu</button>`}
      </div>`, r => {
      const pin = $('#ps-pin', r); if (pin) pin.onclick = () => onAct('setme', { dataset: { id: m.id } });
      $('#ps-edit', r).onclick = () => editPerson(team, m);
    });
  }

  function editPerson(team, m) {
    openSheet(`<h3>Editar colaborador</h3><div class="muted">${esc(team.name)}</div>
      <label class="field"><span>Nome</span><input id="ep-n" value="${esc(m.name)}"></label>
      <label class="field"><span>Horário</span><input id="ep-h" value="${esc(m.hours || '')}" placeholder="07:00 – 15:20"></label>
      <div class="row-actions"><button class="btn ghost" id="ep-del">${ICONS.trash} Remover</button><button class="btn" id="ep-ok">Salvar</button></div>`, r => {
      $('#ep-ok', r).onclick = () => { m.name = $('#ep-n', r).value.trim() || m.name; m.hours = $('#ep-h', r).value.trim(); if (db.me && db.me.memberId === m.id) db.me.name = m.name; save(); closeSheet(); render(); toast('Salvo'); };
      $('#ep-del', r).onclick = () => confirmSheet('Remover ' + m.name + '?', 'A pessoa sai desta equipe.', 'Remover', () => { team.members = team.members.filter(x => x !== m); save(); render(); });
    });
  }

  function pickCodeSheet(title, current, cb) {
    const opts = ['T', 'FO', 'FÉRIAS', 'DAYOFF', 'ATESTADO', ''];
    openSheet(`<h3>${esc(title)}</h3><div class="muted">Escolha o status do dia</div>
      <div class="opt-grid">${opts.map(c => `<button class="opt chip c-${info(c).cls} ${c === current ? 'sel' : ''}" data-c="${c}">${esc(info(c).label)}</button>`).join('')}</div>`, r => {
      $$('.opt', r).forEach(b => b.onclick = () => { closeSheet(); cb(b.dataset.c); });
    });
  }
  function cellSheet(mid, d) {
    const f = allMembers().find(x => x.m.id === mid); if (!f) return;
    pickCodeSheet(`${f.m.name.split(' ')[0]} · ${fmtShort(d)}`, f.m.days[d] || '', c => { f.m.days[d] = c; save(); render(); toast('Dia atualizado'); });
  }
  function renameTeam() {
    const t = db.teams.find(x => x.id === ui.teamSel);
    openSheet(`<h3>Renomear equipe</h3><label class="field" style="margin-top:12px"><span>Nome</span><input id="rt-n" value="${esc(t.name)}"></label><div class="row-actions"><button class="btn" id="rt-ok">Salvar</button></div>`, r => {
      $('#rt-ok', r).onclick = () => { t.name = $('#rt-n', r).value.trim() || t.name; save(); closeSheet(); render(); };
    });
  }
  function deleteTeam() {
    const t = db.teams.find(x => x.id === ui.teamSel);
    confirmSheet(`Excluir ${t.name}?`, 'A equipe e todos os dias dela serão removidos.', 'Excluir', () => {
      db.teams = db.teams.filter(x => x !== t);
      if (db.me && db.me.teamId === t.id) db.me = null;
      save(); ui.teamSel = null; render();
    });
  }

  // ---------------- importação ----------------
  function pickFiles(more) {
    if (more) imp && (imp.adding = true);
    const inp = $('#file'); inp.value = ''; inp.click();
  }
  $('#file').addEventListener('change', e => { const files = [...e.target.files]; if (files.length) startImport(files); });

  // chamado pelo Android quando o usuário compartilha imagens com o app (ex.: WhatsApp)
  async function receiveShared(list) {
    const files = [];
    for (const [i, url] of list.entries()) { const b = await (await fetch(url)).blob(); files.push(new File([b], `escala-${i + 1}.jpg`, { type: b.type || 'image/jpeg' })); }
    if (files.length) startImport(files);
  }

  function startImport(files) {
    if (!imp || !imp.adding) imp = { jobs: [], results: [], sel: 0, step: 'process' };
    imp.adding = false; imp.step = 'process';
    files.forEach(f => imp.jobs.push({ file: f, url: URL.createObjectURL(f), p: 0, status: 'Na fila', state: 'wait' }));
    $('#overlay').classList.add('show');
    renderImport();
    runJobs();
  }

  async function runJobs() {
    if (imp.running) return; imp.running = true;
    for (const job of imp.jobs) {
      if (job.state !== 'wait') continue;
      job.state = 'run'; job.status = 'Lendo…'; renderImport();
      try {
        const res = await EscalaOCR.readImage(job.file, p => { job.p = p; updateJob(job); }, s => { job.status = s; updateJob(job); });
        job.state = 'ok'; job.p = 1; job.status = `${res.members.length} pessoas · ${fmtShort(res.dates[0])} a ${fmtShort(res.dates[res.dates.length - 1])}`;
        imp.results.push(prepareResult(res, imp.results.length));
      } catch (e) {
        job.state = 'err'; job.status = (e && e.message) || 'Falha ao ler'; console.error(e);
      }
      renderImport();
    }
    imp.running = false;
    if (imp.results.length) { imp.step = 'review'; imp.sel = Math.max(0, Math.min(imp.sel, imp.results.length - 1)); }
    renderImport();
  }
  function updateJob(job) {
    const i = imp.jobs.indexOf(job); const el = $(`#job-${i}`); if (!el) return;
    $('.bar i', el).style.width = Math.round(job.p * 100) + '%'; $('.info span', el).textContent = job.status;
  }

  // casa a leitura com equipes/pessoas já conhecidas e marca o que precisa de conferência
  function prepareResult(res, idx) {
    const flagged = new Set(res.uncertain);
    const members = res.members.map(m => {
      const fl = {}; let fName = flagged.has(`${m.rowIndex}:name`);
      res.dates.forEach((d, k) => { if (flagged.has(`${m.rowIndex}:${k}`) || m.days[d] === '?') fl[d] = true; if (m.days[d] === '?') m.days[d] = ''; });
      if (flagged.has(`${m.rowIndex}:hours`) && !/^\d\d:\d\d – \d\d:\d\d$/.test(m.hours || '')) fName = true;
      return { id: uid(), name: m.name, hours: m.hours || '', days: m.days, _flags: fl, _flagName: fName };
    });
    // equipe correspondente
    let target = null;
    if (res.teamName) target = db.teams.find(t => nkey(t.name) === nkey(res.teamName)) || null;
    if (!target) {
      let best = 0;
      for (const t of db.teams) {
        const hit = members.filter(m => t.members.some(x => closeName(x.name, m.name))).length;
        if (hit > best && hit >= Math.max(2, members.length * 0.4)) { best = hit; target = t; }
      }
    }
    // corrige nomes pelo cadastro existente
    const pool = target ? target.members.concat(allMembers().map(x => x.m)) : allMembers().map(x => x.m);
    let fixed = 0;
    for (const m of members) {
      const known = pool.find(x => nkey(x.name) === nkey(m.name)) || pool.find(x => closeName(x.name, m.name));
      if (known) { if (known.name !== m.name) fixed++; m.name = known.name; m._flagName = false; if (!m.hours && known.hours) m.hours = known.hours; }
    }
    const name = res.teamName || (target ? target.name : `Equipe ${db.teams.length + idx + 1}`);
    return { teamName: name, targetId: target ? target.id : null, dates: res.dates, members, fixed, thumb: res.thumb, engine: res.engine };
  }

  function shiftMonth(delta) {
    const t = imp.results[imp.sel];
    const s = parseISO(t.dates[0]);
    const ns = new Date(s.getFullYear(), s.getMonth() + delta, s.getDate());
    const newDates = t.dates.map((_, k) => E.iso(E.addDays(ns, k)));
    const map = {}; t.dates.forEach((d, k) => map[d] = newDates[k]);
    t.members.forEach(m => { const nd = {}, nf = {}; for (const d in m.days) nd[map[d] || d] = m.days[d]; for (const d in m._flags) nf[map[d] || d] = true; m.days = nd; m._flags = nf; });
    t.dates = newDates; renderImport();
  }
  function reviewCell(r, d) {
    const t = imp.results[imp.sel], m = t.members[r];
    pickCodeSheet(`${m.name.split(' ')[0] || 'Dia'} · ${fmtShort(d)}`, m.days[d] || '', c => { m.days[d] = c; delete m._flags[d]; renderImport(); });
  }

  function renderImport() {
    const ov = $('#overlay');
    if (!imp) { ov.innerHTML = ''; return; }
    if (imp.step === 'process') {
      ov.innerHTML = `<div class="ov-head"><button class="icon-btn" data-act="rclose">${ICONS.close}</button><h2>Lendo escalas</h2></div>
        <div class="ov-body">
          <div class="notice ok">${ICONS.info}<div>Cada foto é tratada como <b>uma equipe</b>. A leitura acontece no próprio celular, sem internet.</div></div>
          ${imp.jobs.map((j, i) => `<div class="job ${j.state}" id="job-${i}"><img src="${j.url}"><div class="info"><b>Foto ${i + 1}</b><span>${esc(j.status)}</span><div class="bar"><i style="width:${Math.round(j.p * 100)}%"></i></div></div></div>`).join('')}
          ${imp.running ? '' : (imp.jobs.every(j => j.state === 'err') ? `<div class="notice">${ICONS.alert}<div>Não consegui ler as imagens. Envie um print ou uma foto reta, nítida e com a tabela inteira aparecendo.</div></div>` : '')}
        </div>
        <div class="ov-foot"><button class="btn ghost" data-act="rmore">${ICONS.cam} Mais fotos</button></div>`;
      bind(ov); return;
    }
    const t = imp.results[imp.sel];
    const nFlag = t.members.reduce((a, m) => a + Object.keys(m._flags).length + (m._flagName ? 1 : 0), 0);
    const d0 = t.dates[0], d1 = t.dates[t.dates.length - 1];
    const target = t.targetId && db.teams.find(x => x.id === t.targetId);
    ov.innerHTML = `<div class="ov-head"><button class="icon-btn" data-act="rclose">${ICONS.close}</button><h2>Conferir leitura</h2><button class="btn ghost small" data-act="rmore">+ Foto</button></div>
      <div class="ov-body">
        <div class="tabs-mini chips">${imp.results.map((r, i) => `<button class="pill ${i === imp.sel ? 'on' : ''}" data-act="rtab" data-i="${i}">${esc(r.teamName || 'Equipe ' + (i + 1))}</button>`).join('')}</div>
        <div class="review-head">
          <label class="field" style="margin:0"><span>Nome da equipe</span><input data-act="rteam" value="${esc(t.teamName)}" list="teamnames"></label>
          <datalist id="teamnames">${db.teams.map(x => `<option value="${esc(x.name)}">`).join('')}</datalist>
          <div class="period"><button data-act="rshift" data-d="-1">${ICONS.left}</button><div style="text-align:center"><b>${fmtShort(d0)} → ${fmtShort(d1)} ${parseISO(d1).getFullYear()}</b><div style="font-size:11.5px;color:var(--muted)">${t.dates.length} dias · ajuste o mês se precisar</div></div><button data-act="rshift" data-d="1">${ICONS.right}</button></div>
        </div>
        ${nFlag ? `<div class="notice">${ICONS.alert}<div><b>${nFlag} ponto${nFlag > 1 ? 's' : ''} para conferir</b> (marcados em laranja). Toque no dia para trocar o status ou edite o nome direto na tabela.</div></div>`
               : `<div class="notice ok">${ICONS.check}<div><b>Leitura concluída.</b> Confira rapidamente com a foto antes de salvar.${t.fixed ? ` ${t.fixed} nome(s) ajustado(s) pelo cadastro.` : ''}${target ? ` Vai atualizar a equipe <b>${esc(target.name)}</b>.` : ''}</div></div>`}
        ${gridTable({ members: t.members }, { dates: t.dates, review: true, today: todayISO() })}
        <details style="margin-top:12px"><summary style="color:var(--muted);font-size:13px;font-weight:700">Ver foto original</summary><img src="${t.thumb}" style="width:100%;border-radius:14px;margin-top:8px;border:1px solid var(--line)"></details>
        <button class="btn ghost small" style="margin-top:12px" data-act="rdrop">${ICONS.trash} Descartar esta equipe</button>
      </div>
      <div class="ov-foot"><button class="btn block" data-act="rsave">${ICONS.check} Salvar ${imp.results.length > 1 ? imp.results.length + ' equipes' : 'equipe'}</button></div>`;
    bind(ov);
  }

  function saveImport() {
    for (const r of imp.results) {
      const name = (r.teamName || '').trim() || 'Equipe';
      let team = db.teams.find(t => nkey(t.name) === nkey(name)) || (r.targetId && db.teams.find(t => t.id === r.targetId));
      if (!team) { team = { id: uid(), name, members: [] }; db.teams.push(team); }
      team.name = name;
      for (const m of r.members) {
        if (!m.name.trim()) continue;
        let ex = team.members.find(x => nkey(x.name) === nkey(m.name)) || team.members.find(x => closeName(x.name, m.name));
        if (!ex) { ex = { id: m.id, name: m.name.trim(), hours: m.hours, days: {} }; team.members.push(ex); }
        ex.name = m.name.trim(); if (m.hours) ex.hours = m.hours;
        Object.assign(ex.days, m.days);
      }
      team.updatedAt = Date.now();
    }
    save();
    const n = imp.results.length;
    closeImport();
    toast(n > 1 ? `${n} equipes salvas` : 'Equipe salva');
    go('me');
  }
  function closeImport() {
    $('#overlay').classList.remove('show');
    if (imp) imp.jobs.forEach(j => URL.revokeObjectURL(j.url));
    imp = null; setTimeout(() => { if (!imp) $('#overlay').innerHTML = ''; }, 400);
  }

  // botão voltar do Android
  function onBack() {
    if ($('#sheet').classList.contains('show')) { closeSheet(); return true; }
    if (imp) { closeImport(); return true; }
    if (tab !== 'me') { go('me'); return true; }
    return false;
  }

  // iPhone: registra o modo offline e mostra dica de instalação
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.AndroidOCR) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (isIOS && !standalone && !window.AndroidOCR) setTimeout(() => {
    try { if (sessionStorage.getItem('iosTip')) return; sessionStorage.setItem('iosTip', '1'); } catch (e) {}
    openSheet(`<h3>Instale no iPhone</h3><div class="muted">Para usar como app, em tela cheia e offline:</div>
      <div class="steps" style="margin-top:6px"><div><i>1</i>Toque em Compartilhar (quadrado com seta ↑) na barra do Safari</div><div><i>2</i>Escolha “Adicionar à Tela de Início”</div><div><i>3</i>Abra o app “Minha Escala” pelo ícone</div></div>
      <div class="row-actions" style="margin-top:14px"><button class="btn block" id="ios-ok">Entendi</button></div>`, r => { $('#ios-ok', r).onclick = closeSheet; });
  }, 1200);

  window.App = { onBack, receiveShared, _db: () => db, _set: d => { db = d; save(); render(); } };
  applyTheme();
  render(true);
  restore();
})();
