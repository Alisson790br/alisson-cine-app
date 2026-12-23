/* EscalaFapp — app */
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
    const copy = JSON.parse(JSON.stringify(db)); if (copy.sync) { delete copy.sync.token; delete copy.sync.privateKey; delete copy.sync.dirty; }
    const raw = JSON.stringify(copy, null, 1);
    const name = `escalafapp-backup-${todayISO()}.json`;
    const file = new File([raw], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title: 'Backup EscalaFapp' }).catch(() => {}); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  async function applyBackupData(d) {
    const keep = db.sync;
    db = d;
    db.sync = Object.assign({}, d.sync || {}, { dirty: false }, keep ? { token: keep.token } : {});
    if (keep && keep.privateKey && !db.sync.privateKey) db.sync.privateKey = keep.privateKey;
    save(); applyTheme(); go('me'); toast('Backup restaurado — buscando a escala publicada…');
    await pullRemote(false);   // se houver escala mais nova publicada, ela vale
    findMe(); render();
  }
  function importBackup() {
    // iPhone: o campo precisa estar na página, senão o Safari não avisa que o arquivo foi escolhido
    const inp = document.createElement('input'); inp.type = 'file';
    inp.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(inp);
    const done = () => setTimeout(() => inp.remove(), 1000);
    inp.addEventListener('change', async () => {
      try {
        const f = inp.files && inp.files[0]; if (!f) return;
        const d = parseDb((await f.text()).replace(/^\uFEFF/, ''));
        if (!d) { toast('Esse arquivo não é um backup do EscalaFapp'); return; }
        await applyBackupData(d);
      } catch (e) { toast('Não consegui ler o arquivo — tente “Colar chave”'); }
      finally { done(); }
    });
    inp.addEventListener('cancel', done);
    inp.click();
  }
  // alternativa sem arquivo: colar a chave (texto) enviada pelo Alisson
  async function pasteKey() {
    let txt = '';
    try { txt = await navigator.clipboard.readText(); } catch (e) {}
    if (!txt) { keySheet(); return; }
    applyKeyText(txt);
  }
  function keySheet() {
    openSheet(`<h3>Colar chave</h3><div class="muted">Cole aqui o texto que começa com <b>EFKEY:</b></div>
      <label class="field"><textarea id="ks-t" rows="5" style="width:100%;border-radius:14px;border:1px solid var(--line);background:var(--card);color:var(--text);padding:12px;font:inherit;font-size:12px"></textarea></label>
      <div class="row-actions"><button class="btn" id="ks-ok">Usar esta chave</button></div>`, r => { $('#ks-ok', r).onclick = () => { closeSheet(); applyKeyText($('#ks-t', r).value); }; });
  }
  async function applyKeyText(txt) {
    txt = String(txt || '').trim();
    try {
      let obj = null;
      const m = txt.match(/EFKEY:([A-Za-z0-9+/=\s]+)/);
      if (m) obj = JSON.parse(atob(m[1].replace(/\s/g, '')));
      else obj = JSON.parse(txt);
      if (obj && obj.teams) { await applyBackupData(obj); return; }           // colou um backup inteiro
      if (!obj || !obj.d || !obj.n) throw new Error('x');
      db.sync = db.sync || {};
      db.sync.privateKey = Object.assign({ kty: 'RSA' }, obj);
      db.sync.lastApplied = 0;  // aceita a escala publicada
      save(); toast('Chave salva — buscando a escala publicada…');
      await pullRemote(true); findMe(); render();
    } catch (e) { toast('Isso não parece a chave do EscalaFapp — copie o texto inteiro que começa com EFKEY:'); }
  }

  db = load();

  // ================= SINCRONIZAÇÃO (iPhone publica → Android recebe) =================
  // A escala vai criptografada (AES-GCM, chave derivada do código da equipe) para um arquivo no GitHub.
  const CFG = window.ESCALA_CONFIG || {};
  // Android: a chave vem no APK enviado por você e fica guardada; atualizações públicas não trazem a chave
  try {
    if (window.AndroidOCR && window.AndroidOCR.saveKey) {
      if (CFG.privateKey) window.AndroidOCR.saveKey(JSON.stringify(CFG.privateKey));
      else { const k = window.AndroidOCR.loadKey(); if (k) CFG.privateKey = JSON.parse(k); }
    }
  } catch (e) {}
  const syncCfg = () => (db.sync = db.sync || {});
  const privKey = () => CFG.privateKey || (db.sync && db.sync.privateKey) || null;
  const canRead = () => !!privKey();
  const isAdmin = () => !!(syncCfg().token && CFG.publicKey);
  const apiUrl = () => `https://api.github.com/repos/${CFG.repo || 'Alisson790br/alisson-cine-app'}/contents/${CFG.path || 'escalafapp/data/escala.enc.json'}`;
  const rawUrl = () => `https://raw.githubusercontent.com/${CFG.repo || 'Alisson790br/alisson-cine-app'}/main/${CFG.path || 'escalafapp/data/escala.enc.json'}`;
  const te = new TextEncoder(), td = new TextDecoder();
  const b64e = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const b64d = str => Uint8Array.from(atob(str), c => c.charCodeAt(0));
  const RSA = { name: 'RSA-OAEP', hash: 'SHA-256' };
  async function encryptPayload(obj) {
    const pub = await crypto.subtle.importKey('jwk', Object.assign({ alg: 'RSA-OAEP-256', ext: true }, CFG.publicKey), RSA, false, ['encrypt']);
    const aes = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, te.encode(JSON.stringify(obj))));
    const wrapped = new Uint8Array(await crypto.subtle.encrypt(RSA, pub, new Uint8Array(await crypto.subtle.exportKey('raw', aes))));
    return JSON.stringify({ app: 'EscalaFapp', v: 2, k: b64e(wrapped), iv: b64e(iv), data: b64e(ct) });
  }
  async function decryptPayload(text) {
    const env = JSON.parse(text);
    if (!env || env.v !== 2 || !env.data) throw new Error('formato');
    try {
      const priv = await crypto.subtle.importKey('jwk', Object.assign({ alg: 'RSA-OAEP-256', ext: true }, privKey()), RSA, false, ['decrypt']);
      const raw = await crypto.subtle.decrypt(RSA, priv, b64d(env.k));
      const aes = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
      return JSON.parse(td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(env.iv) }, aes, b64d(env.data))));
    } catch (e) { throw new Error('chave'); }
  }
  const cleanTeams = teams => teams.map(t => ({ id: t.id, name: t.name, members: t.members.map(m => ({ id: m.id, name: m.name, hours: m.hours || '', lunch: m.lunch || '', group: m.group || '', days: m.days })) }));

  async function fetchRemoteText() {
    // API do GitHub (sempre atualizada); se falhar (limite/rede), usa o arquivo bruto
    try {
      const r = await fetch(apiUrl() + '?ref=main&t=' + Date.now(), { headers: { Accept: 'application/vnd.github.raw+json' }, cache: 'no-store' });
      if (r.status === 404) return null;
      if (r.ok) return await r.text();
    } catch (e) {}
    const r2 = await fetch(rawUrl() + '?t=' + Date.now(), { cache: 'no-store' });
    if (r2.status === 404) return null;
    if (!r2.ok) throw new Error('rede');
    return await r2.text();
  }

  // ---- convite (iPhone de quem só recebe): link .../escalafapp/#c=CODIGO ----
  const inviteCode = () => { const m = (location.search + location.hash).match(/[?#&]c=([A-Za-z0-9_-]{16,})/); return m ? m[1] : null; };
  async function handleInvite() {
    const code = inviteCode(); if (!code) return false;
    // sem manifest: ao "Adicionar à Tela de Início", o iPhone guarda ESTE link (com o código)
    document.querySelectorAll('link[rel="manifest"]').forEach(l => l.remove());
    if (privKey()) return true;
    try {
      const env = await (await fetch('data/k.enc.json?t=' + Date.now(), { cache: 'no-store' })).json();
      const b64 = code.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - code.length % 4) % 4);
      const raw = Uint8Array.from(atob(b64), ch => ch.charCodeAt(0));
      const key = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', raw), 'AES-GCM', false, ['decrypt']);
      const jwk = JSON.parse(td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(env.iv) }, key, b64d(env.data))));
      db.sync = db.sync || {}; db.sync.privateKey = jwk; db.sync.lastApplied = 0; db.sync.invited = true;
      save(); toast('Convite aceito — recebendo a escala…');
      return true;
    } catch (e) { toast('Link de convite inválido ou incompleto — peça o link de novo'); return false; }
  }

  let pulling = false;
  async function pullRemote(manual) {
    if (!canRead() || pulling) return;
    pulling = true;
    try {
      const txt = await fetchRemoteText();
      if (!txt) { if (manual) toast('Ainda não há escala publicada'); return; }
      const remote = await decryptPayload(txt);
      const sc = syncCfg();
      sc.lastCheck = Date.now();
      if (!remote.teams || !remote.teams.length) { save(); return; }
      if ((remote.publishedAt || 0) > (sc.lastApplied || 0)) {
        const hadMe = db.me && db.me.name;
        db.teams = remote.teams;
        if (remote.rules) db.rules = remote.rules;
        sc.lastApplied = remote.publishedAt; sc.dirty = false;
        if (db.me) findMeRelink();
        save();
        if (!imp) render();
        toast(hadMe ? 'Escala atualizada' : 'Escala recebida — escolha o seu nome');
      } else {
        save();
        if (manual) toast('Você já está com a escala mais recente');
      }
    } catch (e) {
      if (manual) toast(e.message === 'chave' ? 'Esta versão do app não abre essa escala — atualize o app' : 'Sem conexão para atualizar agora');
    } finally { pulling = false; if (tab === 'settings' && !imp) render(); }
  }
  function findMeRelink() {
    const all = []; for (const t of db.teams) for (const m of t.members) all.push({ t, m });
    const hit = all.find(x => x.m.id === db.me.memberId) || all.find(x => nkey(x.m.name) === nkey(db.me.name)) || all.find(x => closeName(x.m.name, db.me.name));
    if (hit) { db.me.memberId = hit.m.id; db.me.teamId = hit.t.id; db.me.name = hit.m.name; }
  }

  let pubTimer = null, publishing = false;
  function markDirty() { const sc = syncCfg(); sc.dirty = true; sc.rev = (sc.rev || 0) + 1; save(); }
  // mudança que ficou sem enviar (app fechado antes da hora ou sem internet): tenta de novo
  function flushPending() { if (isAdmin() && syncCfg().dirty && !publishing && !imp) publishRemote(false); }
  function schedulePublish(delay, retry) {
    if (!isAdmin()) return;
    if (!retry) markDirty();
    clearTimeout(pubTimer);
    pubTimer = setTimeout(() => publishRemote(false), delay == null ? 2500 : delay);
  }
  async function publishRemote(manual) {
    const sc = syncCfg();
    if (!isAdmin()) { if (manual) toast('Configure a publicação em Ajustes'); return false; }
    if (!db.teams.length) { if (manual) toast('Nenhuma equipe para publicar'); return false; }
    if (publishing) { schedulePublish(3000, true); return false; }
    publishing = true;
    const headers = { Authorization: 'Bearer ' + sc.token, Accept: 'application/vnd.github+json' };
    try {
      // PROTEÇÃO: nunca publicar por cima de uma escala mais nova que este aparelho ainda não recebeu
      const g0 = await fetch(apiUrl() + '?ref=main&t=' + Date.now(), { headers, cache: 'no-store' });
      if (g0.status === 401 || g0.status === 403) throw new Error('token');
      if (g0.ok) {
        const info = await g0.json();
        if (canRead()) {
          const remote = await decryptPayload(atob(String(info.content || '').replace(/\s/g, '')) || await fetchRemoteText());
          if ((remote.publishedAt || 0) > (sc.lastApplied || 0) && remote.teams && remote.teams.length) {
            db.teams = remote.teams; if (remote.rules) db.rules = remote.rules; sc.lastApplied = remote.publishedAt; sc.lastSha = info.sha; sc.dirty = false; if (db.me) findMeRelink(); save(); if (!imp) render();
            toast('Havia uma escala mais nova publicada — ela foi carregada. Refaça sua alteração se precisar.');
            return false;
          }
        } else if (info.sha && sc.lastSha !== info.sha) {
          sc.pubError = 'Há uma escala mais nova publicada. Restaure o backup mais recente antes de publicar.';
          save(); toast(sc.pubError); return false;
        }
      } else if (g0.status !== 404) throw new Error('rede');
      const publishedAt = Date.now(), rev = sc.rev || 0;
      const body = await encryptPayload({ publishedAt, teams: cleanTeams(db.teams), rules: db.rules || {} });
      for (let attempt = 0; attempt < 2; attempt++) {
        let sha;
        const g = await fetch(apiUrl() + '?ref=main&t=' + Date.now(), { headers, cache: 'no-store' });
        if (g.status === 401 || g.status === 403) throw new Error('token');
        if (g.ok) sha = (await g.json()).sha; else if (g.status !== 404) throw new Error('rede');
        const r = await fetch(apiUrl(), { method: 'PUT', headers, body: JSON.stringify({ message: 'EscalaFapp: escala atualizada', content: btoa(body), sha, branch: 'main' }) });
        if (r.ok) {
          try { sc.lastSha = ((await r.json()).content || {}).sha || sc.lastSha; } catch (e) {}
          sc.lastPublished = publishedAt; sc.lastApplied = publishedAt; sc.pubError = ''; if ((sc.rev || 0) === rev) sc.dirty = false;
          save(); if (manual) toast('Escala publicada para a equipe');
          return true;
        }
        if (r.status === 401 || r.status === 403) throw new Error('token');
        if (r.status !== 409 && r.status !== 422) throw new Error('rede');
        // 409/422: arquivo mudou no meio do caminho → tenta de novo com o sha novo
      }
      throw new Error('rede');
    } catch (e) {
      sc.pubError = e.message === 'token' ? 'Token inválido ou vencido' : 'Falha de conexão — tente "Publicar agora"';
      save(); toast('Não publicou: ' + sc.pubError);
      return false;
    } finally { publishing = false; if (tab === 'settings' && !imp) render(); }
  }
  const when = ts => { if (!ts) return 'nunca'; const d = new Date(ts); return `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`; };

  function syncSheet() {
    const sc = syncCfg();
    const tokenUrl = 'https://github.com/settings/personal-access-tokens/new?name=EscalaFapp&description=Publicar+a+escala+do+EscalaFapp&target_name=Alisson790br&expires_in=366&contents=write';
    openSheet(`<h3>${isAdmin() ? 'Publicação conectada' : 'Conectar publicação'}</h3>
      <div class="muted">${isAdmin() ? 'Tudo certo: cada escala que você salvar é enviada sozinha para quem tem o app Android.' : 'Só uma vez, neste iPhone. Depois disso é automático: você lança a escala e os outros recebem.'}</div>
      ${isAdmin() ? '' : `<div class="steps" style="margin:0 0 14px">
        <div><i>1</i><span>Toque em <b>Abrir GitHub</b>. A página já vem preenchida: em <b>Repository access</b> escolha <b>Only select repositories → alisson-cine-app</b> e toque em <b>Generate token</b>.</span></div>
        <div><i>2</i><span>Toque em <b>Copiar</b> no token, volte aqui e toque em <b>Colar e conectar</b>.</span></div></div>
      <div class="row-actions" style="margin-bottom:10px"><a class="btn ghost" href="${tokenUrl}" target="_blank" rel="noopener">Abrir GitHub</a><button class="btn" id="sy-paste">Colar e conectar</button></div>
      <details><summary style="color:var(--muted);font-size:13px;font-weight:700">Colar manualmente</summary>
        <label class="field" style="margin-top:10px"><input id="sy-t" type="password" placeholder="github_pat_..." autocomplete="off"></label>
        <button class="btn ghost block" id="sy-ok">Conectar</button></details>`}
      ${isAdmin() ? `<div class="row-actions"><button class="btn ghost" id="sy-off">Desconectar</button><button class="btn" id="sy-pub">Publicar agora</button></div>` : ''}`, r => {
      const connect = async token => {
        token = (token || '').trim();
        if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(token)) { toast('Isso não parece um token do GitHub — copie o token gerado'); return; }
        try {
          const g = await fetch(apiUrl() + '?ref=main&t=' + Date.now(), { headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' }, cache: 'no-store' });
          if (g.status === 401) { toast('Token inválido — gere outro'); return; }
          if (g.status === 403) { toast('O token não tem acesso ao alisson-cine-app'); return; }
        } catch (e) { toast('Sem conexão — tente de novo'); return; }
        sc.token = token; sc.pubError = ''; save(); closeSheet();
        if (db.teams.length) await publishRemote(true); else { toast('Conectado! Agora é só lançar a escala'); render(); }
      };
      const paste = $('#sy-paste', r);
      if (paste) paste.onclick = async () => {
        try { connect(await navigator.clipboard.readText()); }
        catch (e) { toast('Não consegui ler a área de transferência — use “Colar manualmente”'); r.querySelector('details').open = true; }
      };
      const ok = $('#sy-ok', r); if (ok) ok.onclick = () => connect($('#sy-t', r).value);
      const off = $('#sy-off', r); if (off) off.onclick = () => { sc.token = ''; save(); closeSheet(); render(); toast('Publicação desconectada neste aparelho'); };
      const pub = $('#sy-pub', r); if (pub) pub.onclick = () => { closeSheet(); publishRemote(true); };
    });
  }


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
  const initials = n => (String(n || '?').split(/\s+-\s+/)[0].replace(/[^A-Za-zÀ-ÿ ]/g, ' ').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('') || '?').toUpperCase();
  const PALETTE = [['#ede9fe', '#6d28d9'], ['#dbeafe', '#1d4ed8'], ['#dcfce7', '#15803d'], ['#fef3c7', '#b45309'], ['#fce7f3', '#be185d'], ['#cffafe', '#0e7490'], ['#ffe4e6', '#be123c'], ['#e0e7ff', '#4338ca']];
  const avColor = n => { let h = 0; for (const c of (n || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; };
  const avatar = (n, cls = 'av', extra = '') => { const [bg, fg] = avColor(n); return `<div class="${cls}" style="background:${bg};color:${fg};${extra}">${esc(initials(n))}</div>`; };

  const CODES = {
    'T': { label: 'Trabalho', short: 'T', cls: 'T' },
    'FO': { label: 'Folga', short: 'FO', cls: 'FO' },
    'FÉRIAS': { label: 'Férias', short: 'FÉR', cls: 'FERIAS' },
    'DAYOFF': { label: 'Day off', short: 'DAY', cls: 'DAYOFF' },
    'FONATAL': { label: 'Folga de Natal', short: 'NAT', cls: 'HOL' },
    'FOLNATAL': { label: 'Folga de Natal', short: 'NAT', cls: 'HOL' },
    'FOANO': { label: 'Folga de Ano Novo', short: 'ANO', cls: 'HOL' },
    'ATESTADO': { label: 'Atestado', short: 'AT', cls: 'X' },
    '': { label: 'Sem escala', short: '–', cls: 'NONE' }
  };
  const info = c => CODES[c] || { label: c || 'Sem escala', short: (c || '–').slice(0, 3), cls: c ? 'X' : 'NONE' };
  const chip = c => { const i = info(c); return `<span class="chip c-${i.cls}">${esc(i.short)}</span>`; };
  const isOff = c => c === 'FO' || c === 'DAYOFF' || c === 'FONATAL' || c === 'FOLNATAL' || c === 'FOANO';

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
  // mesma pessoa com pequenas diferenças de leitura (ex.: "Eliszbete" = "Elisabete").
  // Regras rígidas para não confundir pessoas diferentes ("Walisson" ≠ "Alisson", "Leticia R" ≠ "Leticia G").
  function closeName(a, b) {
    const base = t => String(t || '').split(/\s+-\s+/)[0];
    if (base(a) !== a || base(b) !== b) return closeName(base(a), base(b));
    const x = nkey(a), y = nkey(b);
    if (!x || !y) return false;
    if (x === y) return true;
    if (x[0] !== y[0]) return false;
    const ta = x.split(' '), tb = y.split(' ');
    if (ta.length > 1 && tb.length > 1) {
      const la = ta[ta.length - 1], lb = tb[tb.length - 1];
      // inicial do sobrenome: "Leticia R" = "Leticia Ruas", mas ≠ "Leticia G"
      if (la.length === 1 || lb.length === 1) {
        const [ini, full] = la.length === 1 ? [la, lb] : [lb, la];
        return full[0] === ini && closeName(ta.slice(0, -1).join(' '), tb.slice(0, -1).join(' '));
      }
    }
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
    for (const t of db.teams) for (const m of t.members) if (nkey(m.name) === nkey(db.me.name)) { db.me.memberId = m.id; save(); return { team: t, m }; }
    for (const t of db.teams) for (const m of t.members) if (closeName(m.name, db.me.name)) { db.me.memberId = m.id; save(); return { team: t, m }; }
    return null;
  }
  function allMembers() { const out = []; for (const t of db.teams) for (const m of t.members) out.push({ team: t, m }); return out; }
  function teamDates(t) { const s = new Set(); for (const m of t.members) Object.keys(m.days).forEach(d => s.add(d)); return [...s].sort(); }

  // horário do dia: no fim de semana vale a regra da equipe (ex.: 08:00 – 17:36 para todos)
  const isWeekend = d => { const w = parseISO(d).getDay(); return w === 0 || w === 6; };
  const weekendHours = () => (db.rules && db.rules.weekendHours) || '';
  const hoursOn = (m, d) => (isWeekend(d) && weekendHours()) ? weekendHours() : (m.hours || '');
  const extraInfo = m => [m.group ? 'Grupo ' + m.group : '', m.hours || '', m.lunch ? 'almoço ' + m.lunch : ''].filter(Boolean).join(' · ');


  // ================= MINHAS PAUSAS (registro + alarme) =================
  const PTYPES = [['Lanche', '☕'], ['Almoço', '🍽️'], ['Pessoal', '🚻'], ['Treinamento', '📚'], ['Feedback', '💬'], ['Outra', '⏸️']];
  const pIcon = t => (PTYPES.find(x => x[0] === t) || PTYPES[5])[1];
  const P = () => (db.pauses = db.pauses || { templates: [], items: [] });
  const tsOf = (date, hm) => { const [y, mo, d] = date.split('-').map(Number); const [h, mi] = hm.split(':').map(Number); return new Date(y, mo - 1, d, h, mi, 0, 0).getTime(); };
  const nowTs = () => { const q = new URLSearchParams(location.search); const t = q.get('now'); if (t && q.get('today')) return tsOf(q.get('today'), t) + (Date.now() % 60000); return Date.now(); };
  const hmOf = ts => { const d = new Date(ts); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const minsBetween = (a, b) => Math.max(0, Math.round((b - a) / 60000));
  const nativeAlarm = () => !!(window.AndroidOCR && window.AndroidOCR.scheduleAlarm);

  // cria as pausas fixas ("todo dia de trabalho") para os próximos 7 dias e agenda os alarmes do Android
  function syncPauses() {
    const pz = P(), me = findMe(), today = todayISO();
    for (let k = 0; k < 7; k++) {
      const d = addISO(today, k);
      const code = me ? me.m.days[d] : undefined;
      if (code != null && code !== 'T') continue; // folga/férias: sem pausa
      for (const t of pz.templates) if (!pz.items.some(i => i.tpl === t.id && i.date === d)) pz.items.push({ id: uid(), tpl: t.id, date: d, type: t.type, start: t.start, end: t.end, status: 'planned' });
    }
    // mantém só os últimos 60 dias no histórico
    const cut = addISO(today, -60); pz.items = pz.items.filter(i => i.date >= cut);
    if (nativeAlarm()) {
      const now = nowTs();
      for (const i of pz.items) {
        try {
          if (i.status === 'planned' && tsOf(i.date, i.start) > now - 60000) window.AndroidOCR.scheduleAlarm(i.id + ':s', tsOf(i.date, i.start), `Hora da pausa: ${i.type}`, `Saída ${i.start} · volta ${i.end || '—'} — abra e toque em Iniciar pausa`);
          else window.AndroidOCR.cancelAlarm(i.id + ':s');
          if ((i.status === 'planned' || i.status === 'running') && i.end && tsOf(i.date, i.end) > now - 60000) window.AndroidOCR.scheduleAlarm(i.id + ':e', tsOf(i.date, i.end), `Hora de voltar: ${i.type}`, `Volta ${i.end} — abra e toque em Marcar retorno`);
          else window.AndroidOCR.cancelAlarm(i.id + ':e');
        } catch (e) {}
      }
    }
  }

  // som do alarme (dentro do app) até a pessoa tocar no botão
  let actx = null, ringTimer = null, ringing = null;
  function unlockAudio() {
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iPhone: toca mesmo no modo silencioso
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
    } catch (e) {}
  }
  document.addEventListener('touchstart', unlockAudio, { passive: true });
  document.addEventListener('click', unlockAudio);
  function beep() {
    try {
      if (!actx) return; const t0 = actx.currentTime;
      [0, 0.28, 0.56].forEach((d, k) => {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = 'square'; o.frequency.value = k === 2 ? 1320 : 990;
        g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.35, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.22);
        o.connect(g); g.connect(actx.destination); o.start(t0 + d); o.stop(t0 + d + 0.25);
      });
    } catch (e) {}
    try { navigator.vibrate && navigator.vibrate([400, 200, 400]); } catch (e) {}
  }
  function dueAlarm() {
    const pz = P(), now = nowTs();
    for (const i of pz.items) {
      if (i.status === 'planned') {
        const s = tsOf(i.date, i.start), e = i.end ? tsOf(i.date, i.end) : s + 3 * 3600000;
        if (now >= s && now < e) return { i, kind: 'start' };
        if (now >= e) { i.status = 'missed'; save(); }
      } else if (i.status === 'running' && i.end) {
        if (now >= tsOf(i.realDate || i.date, i.end)) return { i, kind: 'end' };
      }
    }
    return null;
  }
  function checkAlarms() {
    const due = dueAlarm();
    if (!due) { stopRing(); return; }
    if (ringing && ringing.i.id === due.i.id && ringing.kind === due.kind) return;
    showRing(due);
  }
  function showRing(due) {
    stopRing(); ringing = due;
    const { i, kind } = due;
    let el = $('#ring'); if (!el) { el = document.createElement('div'); el.id = 'ring'; document.body.appendChild(el); }
    el.className = 'ring ' + (kind === 'start' ? 'go' : 'back');
    el.innerHTML = `<div class="ring-in"><div class="ring-ic">${pIcon(i.type)}</div>
      <div class="ring-t">${kind === 'start' ? 'Hora da pausa' : 'Hora de voltar'}</div>
      <div class="ring-n">${esc(i.type)}</div>
      <div class="ring-h">${kind === 'start' ? `Saída ${i.start}${i.end ? ' · volta ' + i.end : ''}` : `Você saiu às ${hmOf(i.realStart)} · volta prevista ${i.end}`}</div>
      <button class="ring-btn" id="ring-ok">${kind === 'start' ? 'Iniciar pausa' : 'Marcar retorno'}</button>
      <div class="ring-tip">O aviso só para quando você tocar no botão</div></div>`;
    $('#ring-ok').onclick = () => { if (kind === 'start') startPause(i.id); else endPause(i.id); };
    el.classList.add('show');
    unlockAudio(); beep();
    ringTimer = setInterval(beep, 1300);
  }
  function stopRing() {
    clearInterval(ringTimer); ringTimer = null; ringing = null;
    const el = $('#ring'); if (el) el.classList.remove('show');
    try { navigator.vibrate && navigator.vibrate(0); } catch (e) {}
  }
  function startPause(id) {
    const i = P().items.find(x => x.id === id); if (!i) return;
    i.status = 'running'; i.realStart = nowTs(); i.realDate = todayISO();
    try { nativeAlarm() && window.AndroidOCR.cancelAlarm(i.id + ':s'); } catch (e) {}
    save(); stopRing(); syncPauses(); if (!imp) render(); toast(`Pausa iniciada às ${hmOf(i.realStart)}`);
  }
  function endPause(id) {
    const i = P().items.find(x => x.id === id); if (!i) return;
    i.status = 'done'; i.realEnd = nowTs();
    try { nativeAlarm() && window.AndroidOCR.cancelAlarm(i.id + ':e'); } catch (e) {}
    save(); stopRing(); syncPauses(); if (!imp) render(); toast(`Retorno marcado às ${hmOf(i.realEnd)} · ${minsBetween(i.realStart, i.realEnd)} min de pausa`);
  }
  setInterval(checkAlarms, 4000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { syncPauses(); checkAlarms(); } });

  function pauseRow(i, withDate) {
    const planned = `${i.start}${i.end ? ' – ' + i.end : ''}`;
    let st = '', act = '', extra = '';
    if (i.status === 'planned') { st = '<span class="pst plan">Agendada</span>'; act = `<button class="btn small ghost" data-act="pzstart" data-id="${i.id}">Iniciar agora</button>`; }
    if (i.status === 'running') {
      const m = minsBetween(i.realStart, nowTs());
      st = '<span class="pst run">Em pausa</span>'; extra = `<span class="pz-real">Saiu ${hmOf(i.realStart)} · ${m} min</span>`;
      act = `<button class="btn small" data-act="pzend" data-id="${i.id}">Marcar retorno</button>`;
    }
    if (i.status === 'done') {
      const m = minsBetween(i.realStart, i.realEnd), plan = i.end ? minsBetween(tsOf(i.date, i.start), tsOf(i.date, i.end)) : null;
      const over = plan != null && m > plan ? `<b class="over">+${m - plan} min</b>` : '';
      st = '<span class="pst ok">Concluída</span>'; extra = `<span class="pz-real">Saiu ${hmOf(i.realStart)} · voltou ${hmOf(i.realEnd)} · <b>${m} min</b> ${over}</span>`;
    }
    if (i.status === 'missed') st = '<span class="pst miss">Não iniciada</span>';
    return `<div class="pzrow ${i.status}"><div class="pz-ic">${pIcon(i.type)}</div><div class="pz-tx"><b>${esc(i.type)} <small>${withDate ? fmtShort(i.date) + ' · ' : ''}${planned}${i.tpl ? ' · todo dia' : ''}</small></b>${extra}<div class="pz-act">${st}${act}</div></div>
      ${i.status === 'planned' ? `<button class="pz-x" data-act="pzdel" data-id="${i.id}" aria-label="Remover">${ICONS.close}</button>` : ''}</div>`;
  }
  function myPausesCard() {
    const pz = P(), today = todayISO();
    const list = pz.items.filter(i => i.date === today && i.status !== 'skipped').sort((a, b) => a.start.localeCompare(b.start));
    const done = list.filter(i => i.status === 'done');
    const total = done.reduce((a, i) => a + minsBetween(i.realStart, i.realEnd), 0);
    return `<div class="section-title">Minhas pausas de hoje<span class="count">${list.length}</span></div>
      <div class="card pzcard">${list.length ? list.map(i => pauseRow(i)).join('') : `<div class="pz-empty">Nenhuma pausa registrada para hoje. Cadastre a saída e a volta: o app avisa na hora e o aviso só para quando você tocar em <b>Iniciar pausa</b>.</div>`}
        <div class="pz-foot">${done.length ? `<span>Total em pausa hoje: <b>${total} min</b></span>` : '<span></span>'}<span class="pz-links"><button data-act="pzhist">Histórico</button>${pz.templates.length ? `<button data-act="pzfixed">Fixas (${pz.templates.length})</button>` : ''}</span></div>
        <div class="row-actions" style="margin-top:10px"><button class="btn block" data-act="pznew">+ Registrar pausa</button></div>
        ${!nativeAlarm() ? `<div class="pz-warn">${ICONS.info}<span>No iPhone o aviso toca com o app aberto. Para avisar com o app fechado, use “Alerta no Calendário” ao salvar a pausa.</span></div>` : ''}
      </div>`;
  }
  function newPauseSheet() {
    const me = findMe();
    const lunch = me && parseRange(me.m.lunch);
    openSheet(`<h3>Registrar pausa</h3><div class="muted">Na hora da saída o app avisa até você tocar em “Iniciar pausa”; na hora da volta, até “Marcar retorno”.</div>
      <div class="ptypes">${PTYPES.map(([t, ic], k) => `<button class="ptype ${k === 0 ? 'on' : ''}" data-t="${t}">${ic} ${t}</button>`).join('')}</div>
      <label class="field" id="np-other" style="display:none"><span>Nome da pausa</span><input id="np-on" placeholder="Ex.: Ginástica laboral"></label>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <label class="field"><span>Saída</span><input id="np-s" type="time" value=""></label>
        <label class="field"><span>Volta</span><input id="np-e" type="time" value=""></label>
      </div>
      <label class="field"><span>Dia</span><select id="np-d">${[0, 1, 2, 3, 4, 5, 6].map(k => { const d = addISO(todayISO(), k); return `<option value="${d}">${k === 0 ? 'Hoje' : k === 1 ? 'Amanhã' : ''} ${fmtShort(d)}</option>`; }).join('')}</select></label>
      <label class="chk"><input type="checkbox" id="np-r"> Repetir todo dia de trabalho (pula folgas e férias)</label>
      ${lunch ? `<button class="btn ghost small" id="np-l" style="margin:4px 0 6px">🍽️ Usar meu almoço da escala (${hhmm(lunch.s)} – ${hhmm(lunch.e)})</button>` : ''}
      <div class="row-actions"><button class="btn" id="np-ok">Salvar pausa</button></div>
      ${!nativeAlarm() ? `<button class="btn ghost block" id="np-cal" style="margin-top:8px">📅 Salvar e criar alerta no Calendário</button>` : ''}`, r => {
      let type = 'Lanche';
      $$('.ptype', r).forEach(b => b.onclick = () => { $$('.ptype', r).forEach(x => x.classList.remove('on')); b.classList.add('on'); type = b.dataset.t; $('#np-other', r).style.display = type === 'Outra' ? 'block' : 'none'; });
      const lb = $('#np-l', r); if (lb) lb.onclick = () => { $$('.ptype', r).forEach(x => x.classList.toggle('on', x.dataset.t === 'Almoço')); type = 'Almoço'; $('#np-s', r).value = hhmm(lunch.s); $('#np-e', r).value = hhmm(lunch.e); $('#np-r', r).checked = true; };
      const doSave = cal => {
        const st = $('#np-s', r).value, en = $('#np-e', r).value, d = $('#np-d', r).value, rep = $('#np-r', r).checked;
        const tName = type === 'Outra' ? ($('#np-on', r).value.trim() || 'Outra') : type;
        if (!/^\d\d:\d\d$/.test(st)) { toast('Informe o horário de saída'); return; }
        if (en && en <= st) { toast('A volta precisa ser depois da saída'); return; }
        const pz = P();
        const clash = pz.items.find(i => i.date === d && i.status !== 'missed' && i.end && en && st < i.end && en > i.start);
        if (clash) { toast(`Conflita com ${clash.type} (${clash.start} – ${clash.end})`); return; }
        let item;
        if (rep) { const t = { id: uid(), type: tName, start: st, end: en }; pz.templates.push(t); syncPauses(); item = pz.items.find(i => i.tpl === t.id && i.date === d) || pz.items.find(i => i.tpl === t.id); }
        else { item = { id: uid(), date: d, type: tName, start: st, end: en, status: 'planned' }; pz.items.push(item); }
        if (item && d === todayISO() && tsOf(d, st) <= nowTs() && (!en || tsOf(d, en) > nowTs())) toast('Esse horário já começou — o aviso vai tocar agora');
        save(); syncPauses(); closeSheet(); render(); checkAlarms();
        if (cal && item) calendarAlert(item, rep);
        else toast(rep ? 'Pausa fixa salva para os dias de trabalho' : 'Pausa registrada');
      };
      $('#np-ok', r).onclick = () => doSave(false);
      const c = $('#np-cal', r); if (c) c.onclick = () => doSave(true);
    });
  }
  // iPhone: alerta no Calendário (toca mesmo com o app fechado)
  function calendarAlert(i, repeat) {
    const z = (d, hm) => d.replace(/-/g, '') + 'T' + hm.replace(':', '') + '00';
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//EscalaFapp//PT', 'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT', `UID:${i.id}@escalafapp`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
      `DTSTART:${z(i.date, i.start)}`, `DTEND:${z(i.date, i.end || i.start)}`, `SUMMARY:Pausa: ${i.type}`,
      repeat ? 'RRULE:FREQ=DAILY' : '',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:Hora da pausa (${i.type})`, 'TRIGGER:PT0M', 'END:VALARM',
      i.end ? 'BEGIN:VALARM' : '', i.end ? 'ACTION:DISPLAY' : '', i.end ? 'DESCRIPTION:Hora de voltar da pausa' : '', i.end ? `TRIGGER;RELATED=END:PT0M` : '', i.end ? 'END:VALARM' : '',
      'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n');
    const url = 'data:text/calendar;charset=utf-8,' + encodeURIComponent(lines);
    const a = document.createElement('a'); a.href = url; a.download = `pausa-${i.type}.ics`; document.body.appendChild(a); a.click(); setTimeout(() => a.remove(), 500);
    toast('Toque em “Adicionar” para criar o alerta no Calendário');
  }
  function weekendSheet() {
    const reader = canRead() && !isAdmin(); // quem só recebe a escala não altera a regra (seria desfeita na próxima publicação)
    const cur = parseRange(weekendHours());
    openSheet(`<h3>Horário do fim de semana</h3><div class="muted">Vale para todos aos sábados e domingos em que a pessoa trabalha. O almoço continua o de cada um.</div>
      ${reader ? `<div class="notice ok">${ICONS.info}<div>${weekendHours() ? 'Sábado e domingo: <b>' + esc(weekendHours()) + '</b>.' : 'Sem horário especial.'} Definido por quem publica a escala.</div></div>` : `
      <label class="chk"><input type="checkbox" id="wk-on" ${cur ? 'checked' : ''}> Usar horário único no fim de semana</label>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><label class="field"><span>Entrada</span><input id="wk-s" type="time" value="${cur ? hhmm(cur.s) : '08:00'}"></label><label class="field"><span>Saída</span><input id="wk-e" type="time" value="${cur ? hhmm(cur.e) : '17:36'}"></label></div>
      <div class="row-actions"><button class="btn" id="wk-ok">Salvar${isAdmin() ? ' e publicar' : ''}</button></div>`}`, r => {
      const ok = $('#wk-ok', r); if (!ok) return;
      ok.onclick = () => {
        const on = $('#wk-on', r).checked, st = $('#wk-s', r).value, en = $('#wk-e', r).value;
        if (on && (!st || !en || en <= st)) { toast('Confira a entrada e a saída'); return; }
        db.rules = Object.assign({}, db.rules, { weekendHours: on ? `${st} – ${en}` : '' });
        save(); closeSheet(); render(); schedulePublish(300); toast(on ? `Fim de semana: ${st} – ${en} para todos` : 'Horário de fim de semana desligado');
      };
    });
  }
  function historySheet() {
    const pz = P();
    const past = pz.items.filter(i => i.status === 'done' || i.status === 'missed' || i.status === 'running').sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start));
    const byDay = {}; past.forEach(i => (byDay[i.date] = byDay[i.date] || []).push(i));
    const days = Object.keys(byDay);
    openSheet(`<h3>Histórico de pausas</h3><div class="muted">Saída e volta reais de cada pausa (últimos 60 dias)</div>
      ${days.length ? days.map(d => { const tot = byDay[d].filter(i => i.status === 'done').reduce((a, i) => a + minsBetween(i.realStart, i.realEnd), 0); return `<div class="section-title">${fmtShort(d)}<span class="count">${tot} min</span></div><div class="card pzcard" style="box-shadow:none">${byDay[d].map(i => pauseRow(i)).join('')}</div>`; }).join('') : '<div class="pz-empty">Nenhuma pausa registrada ainda.</div>'}`, r => bind(r));
  }
  function fixedSheet() {
    const pz = P();
    openSheet(`<h3>Pausas fixas</h3><div class="muted">Criadas automaticamente em todo dia de trabalho</div>
      <div class="card pzcard" style="box-shadow:none">${pz.templates.map(t => `<div class="pzrow"><div class="pz-ic">${pIcon(t.type)}</div><div class="pz-tx"><b>${esc(t.type)} <small>${t.start}${t.end ? ' – ' + t.end : ''}</small></b></div><button class="pz-x" data-act="pztdel" data-id="${t.id}">${ICONS.trash}</button></div>`).join('')}</div>`, r => bind(r));
  }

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
    userx: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M17 8l4.5 4.5M21.5 8L17 12.5"/></svg>',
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

  // iPhone sem a chave: não recebe a escala publicada — avisa e oferece a correção em um toque
  function keyBanner() {
    if (window.AndroidOCR || canRead() || !CFG.publicKey) return '';
    if (!(db.sync && db.sync.token)) return `<div class="notice" style="margin-bottom:12px">${ICONS.alert}<div><b>Este app ainda não está recebendo a escala.</b> Apague este ícone, abra no Safari o <b>link de convite</b> que você recebeu e toque em Compartilhar → <b>Adicionar à Tela de Início</b> a partir dele.<div style="margin-top:8px"><button class="btn small ghost" data-act="pastekey">Tenho uma chave</button></div></div></div>`;
    return `<div class="notice" style="margin-bottom:12px">${ICONS.alert}<div><b>Este aparelho não está recebendo a escala publicada.</b> Os horários e regras daqui podem estar desatualizados. Use <b>Colar chave</b> (texto enviado pelo Alisson) ou <b>Restaurar backup</b> (arquivo “EscalaFapp-backup…json”).<div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn small" data-act="pastekey">Colar chave</button><button class="btn small ghost" data-act="restore">Restaurar backup</button></div></div></div>`;
  }
  function viewMe() {
    if (!db.teams.length) return keyBanner() + emptyState();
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
    return keyBanner() + `
      <div class="hero st-${i.cls === 'X' ? 'NONE' : i.cls}">
        <div class="who">${avatar(m.name, 'avatar')}<div><div style="font-size:15px">Olá, ${esc(first)}</div><div style="font-size:12px;opacity:.8">${esc(team.name)}${m.group ? ' · Grupo ' + esc(m.group) : ''}</div></div></div>
        <div class="date">Hoje · ${fmtLong(today)}</div>
        <div class="status">${st === 'T' ? 'Dia de trabalho' : esc(i.label)}</div>
        ${hoursOn(m, today) && st === 'T' ? `<div class="hours">${ICONS.clock}${esc(hoursOn(m, today))}${isWeekend(today) && weekendHours() ? ' · fim de semana' : ''}</div>` : ''}${m.lunch && st === 'T' ? ` <div class="hours">${ICONS.coffee}${(() => { const r = parseRange(m.lunch), n = nowMin(); return r && n >= r.s && n < r.e ? 'Em pausa · volta ' + hhmm(r.e) : 'Almoço ' + esc(m.lunch); })()}</div>` : ''}
      </div>
      ${nextCard}
      ${myPausesCard()}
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
    const work = ppl.filter(p => p.c === 'T').sort((a, b) => start(hoursOn(a.m, d)).localeCompare(start(hoursOn(b.m, d))) || a.m.name.localeCompare(b.m.name));
    const off = ppl.filter(p => isOff(p.c));
    const vac = ppl.filter(p => p.c === 'FÉRIAS');
    const other = ppl.filter(p => p.c !== 'T' && !isOff(p.c) && p.c !== 'FÉRIAS');
    const rel = diffDays(todayISO(), d);
    const relTxt = rel === 0 ? 'Hoje' : rel === 1 ? 'Amanhã' : rel === -1 ? 'Ontem' : (rel > 0 ? `Daqui a ${rel} dias` : `Há ${-rel} dias`);
    const item = p => `<button class="person ${p.m.id === meId ? 'me' : ''}" data-act="person" data-id="${p.m.id}">${avatar(p.m.name)}<div class="nm"><b>${esc(p.m.name)}${p.m.id === meId ? '<span class="badge-me">VOCÊ</span>' : ''}</b><span>${ui.todayTeam === 'all' ? esc(p.t.name) + ' · ' : ''}${esc(extraInfo(p.m))}</span></div>${chip(p.c)}</button>`;
    const sec = (title, arr) => arr.length ? `<div class="section-title">${title}<span class="count">${arr.length}</span></div><div class="list">${arr.map(item).join('')}</div>` : '';
    const mode = ui.todayMode || 'escala';
    const head = `
      <div class="top"><div><h1>${mode === 'pausas' ? 'Pausas de almoço' : 'Quem trabalha'}</h1><div class="sub">${mode === 'pausas' ? 'Quem está em pausa e quando cada um sai' : 'Veja a equipe em qualquer dia'}</div></div></div>
      <div class="seg wide"><button class="${mode === 'escala' ? 'on' : ''}" data-act="tmode2" data-v="escala">Escala do dia</button><button class="${mode === 'pausas' ? 'on' : ''}" data-act="tmode2" data-v="pausas">Pausas${rel === 0 ? pauseBadge(work) : ''}</button></div>
      <div class="date-nav"><button data-act="tday" data-d="-1">${ICONS.left}</button><div class="mid"><b>${fmtLong(d)}</b><span>${relTxt}</span></div><button data-act="tday" data-d="1">${ICONS.right}</button></div>
      <div class="chips"><button class="pill ${ui.todayTeam === 'all' ? 'on' : ''}" data-act="tteam" data-id="all">Todas</button>${db.teams.map(t => `<button class="pill ${ui.todayTeam === t.id ? 'on' : ''}" data-act="tteam" data-id="${t.id}">${esc(t.name)}</button>`).join('')}</div>`;
    if (mode === 'pausas') return keyBanner() + head + viewPauses(work, rel === 0, meId);
    // ----- status em tempo real (só hoje): online / em pausa / ainda vai entrar / offline -----
    const isToday = rel === 0, n = nowMin();
    const live = p => {
      if (!isToday) return null;
      const h = parseRange(hoursOn(p.m, d));
      if (!h) return { k: 'unk', label: 'sem horário', ord: 4 };
      if (n < h.s) return { k: 'soon', label: `entra ${hhmm(h.s)}`, ord: 2 };
      if (n >= h.e) return { k: 'offline', label: `saiu ${hhmm(h.e)}`, ord: 3 };
      const l = parseRange(p.m.lunch);
      if (l && n >= l.s && n < l.e) return { k: 'pause', label: `em pausa · volta ${hhmm(l.e)}`, ord: 1 };
      return { k: 'online', label: `até ${hhmm(h.e)}`, ord: 0 };
    };
    work.forEach(p => { p.live = live(p); });
    const online = work.filter(p => p.live && p.live.k === 'online');
    const paused = work.filter(p => p.live && p.live.k === 'pause');
    const f = ui.todayFilter || null;
    const card = (key, n, label, color, bg, sub) => `<button class="sumcard ${f === key ? 'on' : ''} ${f && f !== key ? 'dim' : ''}" style="--c:${color};--b:${bg}" data-act="tfilter" data-v="${key}"><b>${n}</b><span>${label}</span>${sub ? `<em>${sub}</em>` : ''}</button>`;
    const cards = isToday
      ? card('online', online.length, 'Online agora', 'var(--t)', 'var(--t-bg)', paused.length ? `+${paused.length} em pausa` : '') + card('work', work.length, 'Trabalham hoje', '#0ea5e9', 'rgba(14,165,233,.13)') + card('off', off.length, 'De folga', 'var(--fo)', 'var(--fo-bg)') + card('vac', vac.length, 'Férias', 'var(--fe)', 'var(--fe-bg)')
      : card('work', work.length, 'Trabalham', '#0ea5e9', 'rgba(14,165,233,.13)') + card('off', off.length, 'De folga', 'var(--fo)', 'var(--fo-bg)') + card('vac', vac.length, 'Férias', 'var(--fe)', 'var(--fe-bg)');
    const liveItem = p => {
      const L = p.live;
      const right = L ? `<span class="live live-${L.k}"><i></i>${L.k === 'online' ? 'Online' : L.k === 'pause' ? 'Em pausa' : L.k === 'soon' ? 'Ainda não entrou' : L.k === 'offline' ? 'Offline' : '—'}</span>` : chip(p.c);
      return `<button class="person ${p.m.id === meId ? 'me' : ''} ${L && (L.k === 'offline') ? 'faded' : ''}" data-act="person" data-id="${p.m.id}">${avatar(p.m.name)}<div class="nm"><b>${esc(p.m.name)}${p.m.id === meId ? '<span class="badge-me">VOCÊ</span>' : ''}</b><span>${esc([ui.todayTeam === 'all' ? p.t.name : '', p.m.group ? 'Grupo ' + p.m.group : '', L ? L.label : (p.m.lunch ? 'almoço ' + p.m.lunch : '')].filter(Boolean).join(' · '))}</span></div>${right}</button>`;
    };
    // agrupa por horário de trabalho
    const byShift = arr => {
      const g = {};
      arr.forEach(p => { const h = parseRange(hoursOn(p.m, d)); const k = h ? `${hhmm(h.s)} – ${hhmm(h.e)}` : 'Sem horário'; (g[k] = g[k] || { s: h ? h.s : 9999, e: h ? h.e : 0, ppl: [] }).ppl.push(p); });
      return Object.entries(g).sort((x, y) => x[1].s - y[1].s);
    };
    const shiftBlocks = arr => byShift(arr).map(([k, g]) => {
      const ppl = g.ppl.slice().sort((x, y) => ((x.live && x.live.ord) || 0) - ((y.live && y.live.ord) || 0) || x.m.name.localeCompare(y.m.name));
      const on = ppl.filter(p => p.live && p.live.k === 'online').length, pz = ppl.filter(p => p.live && p.live.k === 'pause').length, offc = ppl.filter(p => p.live && p.live.k === 'offline').length, soonc = ppl.filter(p => p.live && p.live.k === 'soon').length;
      const state = !isToday || !g.ppl[0] ? '' : n < g.s ? `<span class="sh-st soon">começa ${hhmm(g.s)}</span>` : n >= g.e ? `<span class="sh-st off">encerrado</span>` : `<span class="sh-st on">em andamento</span>`;
      return `<div class="shift"><div class="sh-h"><div><b>${k}</b>${state}</div><span>${g.ppl.length} ${g.ppl.length === 1 ? 'pessoa' : 'pessoas'}${isToday ? [on ? ` · <i class="dot on"></i>${on} online` : '', pz ? ` · <i class="dot pz"></i>${pz} em pausa` : '', offc ? ` · <i class="dot off"></i>${offc} offline` : '', soonc ? ` · ${soonc} ainda vão entrar` : ''].join('') : ''}</span></div><div class="list">${ppl.map(liveItem).join('')}</div></div>`;
    }).join('');
    let body = '';
    if (!f || f === 'online') {
      const arr = f === 'online' ? online.concat(paused) : work;
      body += arr.length ? `<div class="section-title">${f === 'online' ? 'Online agora (e em pausa)' : 'Trabalhando'} por horário<span class="count">${arr.length}</span></div>${shiftBlocks(arr)}` : (f === 'online' ? `<div class="card" style="box-shadow:none;color:var(--muted);margin-top:12px">Ninguém online neste momento.</div>` : '');
    }
    if (f === 'work') body += `<div class="section-title">Trabalham ${isToday ? 'hoje' : 'neste dia'} por horário<span class="count">${work.length}</span></div>${shiftBlocks(work)}`;
    if (!f || f === 'off') body += sec('De folga', off);
    if (!f || f === 'vac') body += sec('Férias', vac);
    if (!f) body += sec('Sem escala neste dia', other);
    return keyBanner() + head + `<div class="sumgrid ${isToday ? 'four' : ''}">${cards}</div>${f ? `<button class="clear-f" data-act="tfilter" data-v="">${ICONS.close} Mostrar todos</button>` : ''}${body}`;
  }

  // ---------------- pausas de almoço ----------------
  // "11:00 – 12:12" -> {s: 660, e: 732}
  function parseRange(t) {
    const m = String(t || '').match(/(\d{1,2})\s*[:hH]\s*(\d{2})\D+(\d{1,2})\s*[:hH]\s*(\d{2})/);
    if (!m) return null;
    const s = +m[1] * 60 + +m[2], e = +m[3] * 60 + +m[4];
    return e > s ? { s, e } : null;
  }
  const hhmm = v => `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
  function nowMin() {
    const q = new URLSearchParams(location.search).get('now');
    if (q && /^\d{1,2}:\d{2}$/.test(q)) { const [h, m] = q.split(':').map(Number); return h * 60 + m; }
    const d = new Date(); return d.getHours() * 60 + d.getMinutes();
  }
  const inPause = (p, n) => { const r = parseRange(p.m.lunch); return r && n >= r.s && n < r.e; };
  function pauseBadge(work) { const n = nowMin(); const c = work.filter(p => inPause(p, n)).length; return c ? ` <span class="pz-badge">${c}</span>` : ''; }
  const dur = v => v >= 60 ? `${Math.floor(v / 60)}h${v % 60 ? String(v % 60).padStart(2, '0') : ''}` : `${v} min`;

  function viewPauses(work, isToday, meId) {
    const n = nowMin();
    const withL = work.map(p => Object.assign({ r: parseRange(p.m.lunch) }, p)).filter(p => p.r);
    const noL = work.filter(p => !parseRange(p.m.lunch));
    const person = (p, right, extra) => `<button class="person ${p.m.id === meId ? 'me' : ''}" data-act="person" data-id="${p.m.id}">${avatar(p.m.name)}<div class="nm"><b>${esc(p.m.name)}${p.m.id === meId ? '<span class="badge-me">VOCÊ</span>' : ''}</b><span>${esc([p.m.group ? 'Grupo ' + p.m.group : '', hhmm(p.r.s) + ' – ' + hhmm(p.r.e)].filter(Boolean).join(' · '))}</span>${extra || ''}</div>${right}</button>`;
    let html = '';
    if (isToday) {
      const now = withL.filter(p => n >= p.r.s && n < p.r.e).sort((a, b) => a.r.e - b.r.e);
      const next = withL.filter(p => n < p.r.s).sort((a, b) => a.r.s - b.r.s);
      const back = withL.filter(p => n >= p.r.e).sort((a, b) => b.r.e - a.r.e);
      const nextStart = next.length ? next[0].r.s : null;
      const nextGroup = next.filter(p => p.r.s === nextStart);
      html += `<div class="pz-hero ${now.length ? 'on' : ''}">
        <div class="pz-clock">${ICONS.clock}<span>Agora · ${hhmm(n)}</span></div>
        <div class="pz-big"><b>${now.length}</b><span>${now.length === 1 ? 'pessoa em pausa' : 'pessoas em pausa'}</span></div>
        <div class="pz-sub">${now.length ? `Próxima volta: ${hhmm(now[0].r.e)} (${esc(now[0].m.name.split(' ')[0])})` : 'Ninguém em pausa neste momento'}${nextStart != null ? ` · Próxima saída: ${hhmm(nextStart)} (${nextGroup.length} ${nextGroup.length === 1 ? 'pessoa' : 'pessoas'})` : ''}</div>
        <div class="pz-stats"><div><b>${work.length - now.length}</b><span>Atendendo</span></div><div><b>${next.length}</b><span>Ainda vão sair</span></div><div><b>${back.length}</b><span>Já voltaram</span></div></div>
      </div>`;
      if (now.length) html += `<div class="section-title">Em pausa agora<span class="count">${now.length}</span></div><div class="list">${now.map(p => {
        const left = p.r.e - n, pct = Math.round((n - p.r.s) * 100 / (p.r.e - p.r.s));
        return person(p, `<span class="pz-left">volta em<br><b>${dur(left)}</b></span>`, `<div class="pz-bar"><i style="width:${pct}%"></i></div>`);
      }).join('')}</div>`;
      if (next.length) html += `<div class="section-title">Próximas saídas<span class="count">${next.length}</span></div><div class="list">${next.map(p => person(p, `<span class="pz-left">sai em<br><b>${dur(p.r.s - n)}</b></span>`)).join('')}</div>`;
      if (back.length) html += `<details class="pz-more"><summary class="section-title">Já voltaram<span class="count">${back.length}</span></summary><div class="list">${back.map(p => person(p, chip('T'))).join('')}</div></details>`;
    }
    // horários agrupados (início e fim de cada turma de almoço)
    const slots = {};
    withL.forEach(p => { const k = hhmm(p.r.s) + ' – ' + hhmm(p.r.e); (slots[k] = slots[k] || { r: p.r, ppl: [] }).ppl.push(p); });
    const keys = Object.keys(slots).sort((a, b) => slots[a].r.s - slots[b].r.s);
    html += `<div class="section-title">Horários de almoço${isToday ? '' : ' neste dia'}<span class="count">${withL.length}</span></div>`;
    html += keys.length ? `<div class="list">${keys.map(k => {
      const sl = slots[k], active = isToday && n >= sl.r.s && n < sl.r.e, done = isToday && n >= sl.r.e;
      return `<div class="pz-slot ${active ? 'on' : ''} ${done ? 'done' : ''}"><div class="pz-slot-h"><b>${k}</b><span>${sl.ppl.length} ${sl.ppl.length === 1 ? 'pessoa' : 'pessoas'} · ${dur(sl.r.e - sl.r.s)}${active ? ' · <em>em pausa agora</em>' : done ? ' · encerrada' : ''}</span></div>
        <div class="pz-names">${sl.ppl.map(p => `<button class="pz-name ${p.m.id === meId ? 'me' : ''}" data-act="person" data-id="${p.m.id}">${esc(p.m.name)}</button>`).join('')}</div></div>`;
    }).join('')}</div>` : `<div class="card" style="box-shadow:none;color:var(--muted)">Ninguém trabalhando com horário de almoço cadastrado neste dia.</div>`;
    if (noL.length) html += `<div class="footer-note" style="margin-top:12px">${noL.length} ${noL.length === 1 ? 'pessoa trabalhando sem' : 'pessoas trabalhando sem'} horário de almoço cadastrado: ${esc(noL.map(p => p.m.name.split(' ')[0]).join(', '))}. Dá para incluir em Equipes → nome → Editar.</div>`;
    return html;
  }

  function mondayOf(iso) { const d = parseISO(iso); return addISO(iso, -((d.getDay() + 6) % 7)); }
  function viewTeams() {
    if (!db.teams.length) return emptyState();
    if (!ui.teamSel || !db.teams.find(t => t.id === ui.teamSel)) { const me = findMe(); ui.teamSel = me ? me.team.id : db.teams[0].id; }
    const t = db.teams.find(x => x.id === ui.teamSel);
    const today = todayISO();
    const meId = db.me && db.me.memberId;
    const mode = ui.teamMode || 'week';
    const st = c => t.members.filter(m => (c === 'FO' ? isOff(m.days[today]) : m.days[today] === c)).length;
    const dates = teamDates(t);
    const period = dates.length ? `${fmtShort(dates[0])} → ${fmtShort(dates[dates.length - 1])}` : '';
    const head = `
      <div class="top"><div><h1>Equipes</h1><div class="sub">${db.teams.length} equipe${db.teams.length > 1 ? 's' : ''} · ${t.members.length} pessoas nesta</div></div></div>
      <div class="chips">${db.teams.map(x => `<button class="pill ${x.id === t.id ? 'on' : ''}" data-act="tsel" data-id="${x.id}">${esc(x.name)}</button>`).join('')}</div>
      <div class="team-card">
        <div class="tc-top"><div><b>${esc(t.name)}</b><span>${esc(period)}</span></div>
          <div class="tc-act"><button class="icon-btn sm" data-act="trename" aria-label="Renomear">${ICONS.edit}</button><button class="icon-btn sm" data-act="tdelete" aria-label="Excluir equipe">${ICONS.trash}</button></div></div>
        <div class="tc-today">Hoje</div>
        <div class="tc-stats">
          <div class="s-t"><b>${st('T')}</b><span>Trabalhando</span></div>
          <div class="s-fo"><b>${st('FO')}</b><span>De folga</span></div>
          <div class="s-fe"><b>${st('FÉRIAS')}</b><span>Férias</span></div>
        </div>
      </div>
      <div class="seg wide"><button class="${mode === 'week' ? 'on' : ''}" data-act="tmode" data-v="week">Semana</button><button class="${mode === 'table' ? 'on' : ''}" data-act="tmode" data-v="table">Tabela completa</button></div>
      ${canManage() ? `<button class="rm-open" data-act="tremove">${ICONS.userx} Remover pessoas da equipe</button>` : ''}`;
    if (mode === 'table') return head + gridTable(t, { today, meId, editable: true }) + legendHtml();
    // ----- visão por semana -----
    if (!ui.weekStart) ui.weekStart = mondayOf(today);
    const wk = Array.from({ length: 7 }, (_, k) => addISO(ui.weekStart, k));
    const wkLabel = `${parseISO(wk[0]).getDate()} ${MES[parseISO(wk[0]).getMonth()].slice(0, 3)} – ${parseISO(wk[6]).getDate()} ${MES[parseISO(wk[6]).getMonth()].slice(0, 3)}`;
    const isThis = wk.includes(today);
    const dayHead = wk.map(d => { const dd = parseISO(d); return `<div class="wh ${d === today ? 'now' : ''}"><span>${WD[dd.getDay()].slice(0, 3)}</span><b>${dd.getDate()}</b></div>`; }).join('');
    const sorted = t.members.slice().sort((a, b) => (b.id === meId) - (a.id === meId));
    const rows = sorted.map(m => {
      const cells = wk.map(d => { const c = m.days[d]; const i = info(c == null ? '' : c); return `<button class="wc c-${c == null ? 'NONE' : i.cls} ${d === today ? 'now' : ''}" data-act="cell" data-m="${m.id}" data-d="${d}">${c == null ? '·' : esc(i.short === '–' ? '·' : i.short)}</button>`; }).join('');
      const off = wk.filter(d => isOff(m.days[d])).length;
      return `<div class="wrow ${m.id === meId ? 'me' : ''}">
        <button class="wname" data-act="person" data-id="${m.id}">${avatar(m.name)}<div class="nm"><b>${esc(m.name)}${m.id === meId ? '<span class="badge-me">VOCÊ</span>' : ''}</b><span>${esc(extraInfo(m) || 'sem horário')}${off ? ` · ${off} folga${off > 1 ? 's' : ''}` : ''}</span></div>${chip(m.days[today] == null ? '' : m.days[today])}</button>
        <div class="wcells">${cells}</div></div>`;
    }).join('');
    return head + `
      <div class="week-nav"><button data-act="wk" data-d="-1">${ICONS.left}</button><div><b>${wkLabel}</b>${isThis ? '<span>Esta semana</span>' : `<span class="link" data-act="wktoday">Voltar para hoje</span>`}</div><button data-act="wk" data-d="1">${ICONS.right}</button></div>
      <div class="whead"><div></div><div class="wcells">${dayHead}</div></div>
      <div class="wlist">${rows}</div>${legendHtml()}`;
  }
  function legendHtml() {
    return `<div class="legend" style="margin:14px 4px 0"><span><i style="background:var(--t)"></i>T Trabalho</span><span><i style="background:var(--fo)"></i>FO Folga</span><span><i style="background:var(--fe)"></i>FÉR Férias</span><span><i style="background:var(--do)"></i>DAY Day off</span><span><i style="background:#e11d48"></i>NAT/ANO Folga Natal/Ano Novo</span></div>`;
  }

  function gridTable(t, o) {
    const dates = o.dates || teamDates(t);
    const dcls = d => { const w = parseISO(d).getDay(); return (w === 0 || w === 6 ? ' wkend' : '') + (w === 1 ? ' wkstart' : ''); };
    const head = dates.map(d => { const dd = parseISO(d); return `<th class="${d === o.today ? 'today' : ''}${dcls(d)}" ${d === o.today && !o.review ? 'id="col-today"' : ''}>${WD[dd.getDay()]}<b>${dd.getDate()}</b></th>`; }).join('');
    const rows = t.members.map((m, ri) => {
      const flagName = o.review && m._flagName;
      const nm = o.review
        ? `<input class="nm-input" data-act="rname" data-r="${ri}" value="${esc(m.name)}"><input class="hr-input" data-act="rhours" data-r="${ri}" value="${esc(m.hours || '')}" placeholder="horário">${m.lunch || m.group ? `<span style="display:block;font-size:10px;color:var(--muted)">${esc([m.group ? 'Grupo ' + m.group : '', m.lunch ? 'almoço ' + m.lunch : ''].filter(Boolean).join(' · '))}</span>` : ''}`
        : `<b>${esc(m.name)}</b><span>${esc([m.group ? 'G' + m.group : '', m.hours || ''].filter(Boolean).join(' · '))}</span>`;
      const cells = dates.map((d, ci) => `<td class="v ${d === o.today ? 'today-col' : ''}${dcls(d)} ${o.review && m._flags && m._flags[d] ? 'flag' : ''}" data-act="${o.review ? 'rcell' : 'cell'}" data-m="${m.id}" data-r="${ri}" data-d="${d}">${chip(m.days[d] == null ? '' : m.days[d])}</td>`).join('');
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
      ${keyBanner()}
      <div class="section-title">Regras da escala</div>
      <div class="card settings"><button class="item" data-act="wkrule"><div class="ic">${ICONS.clock}</div><div class="tx"><b>Horário do fim de semana</b><span>${weekendHours() ? 'Sábado e domingo: ' + esc(weekendHours()) + ' para todos' : 'Igual ao horário de cada pessoa'}</span></div>${ICONS.right}</button></div>
      <div class="section-title">Sincronização</div>
      <div class="card settings">${syncBlock()}</div>
      <div class="card settings" style="margin-top:12px">
        <div class="item"><div class="ic">${ICONS.info}</div><div class="tx"><b>Como funciona a leitura</b><span>Tudo é lido no próprio celular, sem internet. Cada foto vira uma equipe. Em novas escalas, equipes e pessoas com o mesmo nome são atualizadas automaticamente.</span></div></div>
      </div>
      <div class="footer-note">EscalaFapp · v3.2 · leitor ${window.EscalaOCR && EscalaOCR.hasNative() ? 'ML Kit + Tesseract' : 'Tesseract'}</div>`;
  }

  function syncBlock() {
    const sc = syncCfg();
    const refresh = '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/></svg>';
    const up = '<svg viewBox="0 0 24 24"><path d="M12 16V4M7 9l5-5 5 5M5 20h14"/></svg>';
    let html = '';
    if (isAdmin()) {
      html += `<button class="item" data-act="pub"><div class="ic" style="background:var(--t-bg);color:var(--t)">${up}</div><div class="tx"><b>Publicar agora</b><span>${sc.pubError ? '<span style="color:#ef4444">' + esc(sc.pubError) + '</span>' : 'Publicação automática ligada · última: ' + when(sc.lastPublished)}</span></div>${ICONS.right}</button>`;
    }
    if (canRead()) html += `<button class="item" data-act="pull"><div class="ic">${refresh}</div><div class="tx"><b>Atualizar escala</b><span>Recebe a escala publicada · verificado: ${when(sc.lastCheck)}</span></div>${ICONS.right}</button>`;
    if (CFG.publicKey && !canRead() || isAdmin()) html += `<button class="item" data-act="synccfg"><div class="ic">${ICONS.edit}</div><div class="tx"><b>${isAdmin() ? 'Publicação conectada' : 'Conectar publicação'}</b><span>${isAdmin() ? 'Suas escalas vão sozinhas para a equipe' : 'Uma vez só: depois tudo é automático'}</span></div>${ICONS.right}</button>`;
    if (window.AndroidOCR && window.AndroidOCR.checkUpdate) html += `<button class="item" data-act="appupd"><div class="ic">${up}</div><div class="tx"><b>Atualizar o app</b><span>Versão ${esc(window.AndroidOCR.appVersion())} · atualiza sozinho quando sai versão nova</span></div>${ICONS.right}</button>`;
    if (window.AndroidOCR && !canRead()) html += `<div class="item"><div class="ic" style="background:#fee2e2;color:#ef4444">${ICONS.alert}</div><div class="tx"><b>Sem a chave da escala</b><span>Instale o APK enviado pelo Alisson para receber a escala</span></div></div>`;
    return html;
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
      case 'pznew': newPauseSheet(); break;
      case 'wkrule': weekendSheet(); break;
      case 'pzstart': startPause(id); break;
      case 'pzend': endPause(id); break;
      case 'pzdel': { const pz = P(); const it = pz.items.find(i => i.id === id); if (it) { if (it.tpl) { it.status = 'skipped'; toast('Removida só hoje — para parar de repetir, use “Fixas”'); } else pz.items = pz.items.filter(i => i !== it); try { nativeAlarm() && (window.AndroidOCR.cancelAlarm(id + ':s'), window.AndroidOCR.cancelAlarm(id + ':e')); } catch (e) {} save(); render(); } break; }
      case 'pzhist': historySheet(); break;
      case 'pzfixed': fixedSheet(); break;
      case 'pztdel': { const pz = P(); pz.templates = pz.templates.filter(t => t.id !== id); pz.items.filter(i => i.tpl === id && i.status === 'planned').forEach(i => { try { nativeAlarm() && (window.AndroidOCR.cancelAlarm(i.id + ':s'), window.AndroidOCR.cancelAlarm(i.id + ':e')); } catch (e) {} }); pz.items = pz.items.filter(i => !(i.tpl === id && i.status === 'planned')); save(); closeSheet(); render(); toast('Pausa fixa removida'); break; }
      case 'tmode2': ui.todayMode = el.dataset.v; render(); break;
      case 'tfilter': ui.todayFilter = (ui.todayFilter === el.dataset.v || !el.dataset.v) ? null : el.dataset.v; render(); break;
      case 'tsel': ui.teamSel = id; render(); break;
      case 'person': personSheet(id); break;
      case 'cell': cellSheet(el.dataset.m, el.dataset.d); break;
      case 'trename': renameTeam(); break;
      case 'tremove': removeSheet(); break;
      case 'tdelete': deleteTeam(); break;
      case 'theme': db.theme = el.dataset.v; save(); applyTheme(); render(); break;
      case 'backup': exportBackup(); break;
      case 'restore': importBackup(); break;
      case 'pastekey': pasteKey(); break;
      case 'wipe': confirmSheet('Apagar tudo?', 'Equipes e nome fixado serão removidos só deste celular (a escala publicada não é apagada).', 'Apagar', () => { const sy = db.sync; db = Object.assign(EMPTY(), { theme: db.theme, sync: sy ? { token: sy.token, privateKey: sy.privateKey, lastApplied: Date.now() } : undefined }); save(); go('me'); }); break;
      case 'pub': publishRemote(true); break;
      case 'pull': pullRemote(true); break;
      case 'appupd': try { window.AndroidOCR.checkUpdate(true); toast('Procurando atualização…'); } catch (e) {} break;
      case 'synccfg': syncSheet(); break;
      case 'tmode': ui.teamMode = el.dataset.v; render(); break;
      case 'wk': ui.weekStart = addISO(ui.weekStart, 7 * Number(el.dataset.d)); render(); break;
      case 'wktoday': ui.weekStart = null; render(); break;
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
        <div style="flex:1"><h3>${esc(m.name)}</h3><div class="muted" style="margin:0">${esc(team.name)}${extraInfo(m) ? ' · ' + esc(extraInfo(m)) : ''}${weekendHours() ? ' · fim de semana ' + esc(weekendHours()) : ''}</div></div></div>
      <div class="notice ${st === 'T' ? 'ok' : ''}" style="align-items:center">${st === 'T' ? ICONS.check : ICONS.coffee}<div><b>Hoje:</b> ${esc(info(st).label)}</div></div>
      <div class="card" style="box-shadow:none">${calendar(m, today.slice(0, 7), today, false)}</div>
      <div class="row-actions" style="margin-top:14px">
        <button class="btn ghost" id="ps-edit">${ICONS.edit} Editar</button>
        ${isMe ? `<button class="btn" disabled>${ICONS.check} Sua escala</button>` : `<button class="btn" id="ps-pin">${ICONS.pin} Fixar como eu</button>`}
      </div>
      ${canManage() ? `<button class="rm-open" id="ps-rm" style="margin:12px 0 0">${ICONS.userx} Remover da equipe</button>` : ''}`, r => {
      const rm = $('#ps-rm', r); if (rm) rm.onclick = () => confirmRemove([m.id], () => personSheet(m.id));
      const pin = $('#ps-pin', r); if (pin) pin.onclick = () => onAct('setme', { dataset: { id: m.id } });
      $('#ps-edit', r).onclick = () => editPerson(team, m);
    });
  }

  function editPerson(team, m) {
    openSheet(`<h3>Editar colaborador</h3><div class="muted">${esc(team.name)}</div>
      <label class="field"><span>Nome</span><input id="ep-n" value="${esc(m.name)}"></label>
      <label class="field"><span>Horário</span><input id="ep-h" value="${esc(m.hours || '')}" placeholder="07:00 – 15:20"></label>
      <label class="field"><span>Almoço</span><input id="ep-l" value="${esc(m.lunch || '')}" placeholder="11:00 – 12:12"></label>
      <label class="field"><span>Grupo</span><input id="ep-g" value="${esc(m.group || '')}" placeholder="A"></label>
      <div class="row-actions">${canManage() ? `<button class="btn ghost" id="ep-del">${ICONS.trash} Remover</button>` : ''}<button class="btn" id="ep-ok">Salvar</button></div>`, r => {
      $('#ep-ok', r).onclick = () => { m.name = $('#ep-n', r).value.trim() || m.name; m.hours = $('#ep-h', r).value.trim(); m.lunch = $('#ep-l', r).value.trim(); m.group = $('#ep-g', r).value.trim().toUpperCase(); if (db.me && db.me.memberId === m.id) db.me.name = m.name; save(); closeSheet(); render(); toast('Salvo'); schedulePublish(); };
const del = $('#ep-del', r); if (del) del.onclick = () => confirmRemove([m.id], () => editPerson(team, m));
    });
  }

  // quem só recebe a escala não remove ninguém (a próxima publicação traria de volta)
  const canManage = () => isAdmin() || !canRead();
  const plural = n => `${n} pessoa${n > 1 ? 's' : ''}`;
  function removePeople(ids) {
    const set = new Set(ids), gone = [];
    for (const t of db.teams) {
      t.members.filter(m => set.has(m.id)).forEach(m => gone.push({ m, teamId: t.id, teamName: t.name, at: Date.now() }));
      t.members = t.members.filter(m => !set.has(m.id));
    }
    if (!gone.length) return 0;
    db.removed = gone.concat((db.removed || []).filter(x => !set.has(x.m.id))).slice(0, 60);
    if (db.teams.some(t => t.members.length)) db.teams = db.teams.filter(t => t.members.length);
    if (db.me && set.has(db.me.memberId)) db.me = null;
    save();
    return gone.length;
  }
  function restorePerson(id) {
    const x = (db.removed || []).find(r => r.m.id === id); if (!x) return;
    db.removed = db.removed.filter(r => r !== x);
    let t = db.teams.find(k => k.id === x.teamId) || db.teams.find(k => nkey(k.name) === nkey(x.teamName));
    if (!t) { t = { id: x.teamId, name: x.teamName, members: [] }; db.teams.push(t); }
    if (t.members.some(m => m.id === id || nkey(m.name) === nkey(x.m.name))) { save(); toast(`${x.m.name} já está na equipe`); return; }
    t.members.push(x.m); save(); render(); schedulePublish(); toast(`${x.m.name} voltou para a equipe`);
  }
  function confirmRemove(ids, onCancel) {
    const list = allMembers().filter(x => ids.includes(x.m.id));
    if (!list.length) return;
    if (list.length === allMembers().length) { toast('Não dá para remover todo mundo — deixe ao menos uma pessoa'); return; }
    const me = db.me && ids.includes(db.me.memberId);
    openSheet(`<h3>Remover ${list.length === 1 ? esc(list[0].m.name) : plural(list.length)}?</h3>
      ${list.length > 1 ? `<div class="rm-names">${list.map(x => `<span>${esc(x.m.name)}</span>`).join('')}</div>` : ''}
      <div class="muted">${isAdmin() ? 'Some da escala em todos os aparelhos.' : 'Some da escala neste aparelho.'} Se precisar, dá para trazer de volta em “Removidos”.${me ? ' <b>Atenção: a sua própria escala fixada está nesta lista.</b>' : ''}</div>
      <div class="row-actions"><button class="btn ghost" id="rm-no">Cancelar</button><button class="btn danger" id="rm-ok">Remover</button></div>`, r => {
      $('#rm-no', r).onclick = () => onCancel ? onCancel() : closeSheet();
      $('#rm-ok', r).onclick = () => { const n = removePeople(ids); closeSheet(); render(); schedulePublish(300); toast(n === 1 ? `${list[0].m.name} saiu da equipe` : `${plural(n)} removidas`); };
    });
  }
  function removeSheet(preset) {
    const t = db.teams.find(x => x.id === ui.teamSel); if (!t) return;
    if (!canManage()) { openSheet(`<h3>Remover pessoas</h3><div class="notice ok">${ICONS.info}<div>Só quem publica a escala pode remover pessoas. A mudança chega aqui sozinha.</div></div>`); return; }
    const sel = new Set(preset || []);
    const present = new Set(allMembers().map(x => x.m.id));
    const old = (db.removed || []).filter(x => !present.has(x.m.id));
    openSheet(`<h3>Remover pessoas</h3><div class="muted">${esc(t.name)} · marque quem não está mais na equipe</div>
      <div class="rm-list">${t.members.map(m => `<label class="rm-row"><input type="checkbox" value="${m.id}" ${sel.has(m.id) ? 'checked' : ''}>${avatar(m.name)}<span><b>${esc(m.name)}${db.me && db.me.memberId === m.id ? '<i class="badge-me">VOCÊ</i>' : ''}</b><small>${esc(extraInfo(m) || 'sem horário')}</small></span></label>`).join('')}</div>
      ${old.length ? `<div class="section-title">Removidos<span class="count">${old.length}</span></div><div class="rm-list">${old.map(x => `<div class="rm-row">${avatar(x.m.name)}<span><b>${esc(x.m.name)}</b><small>${esc(x.teamName)} · saiu ${new Date(x.at).toLocaleDateString('pt-BR')}</small></span><button class="btn small ghost" data-back="${x.m.id}">Trazer de volta</button></div>`).join('')}</div>` : ''}
      <div class="rm-foot"><button class="btn danger block" id="rm-go" disabled>Marque quem vai sair</button></div>`, r => {
      const go_ = $('#rm-go', r);
      const upd = () => { go_.disabled = !sel.size; go_.textContent = sel.size ? `Remover ${plural(sel.size)}` : 'Marque quem vai sair'; };
      $$('input[type=checkbox]', r).forEach(c => c.onchange = () => { c.checked ? sel.add(c.value) : sel.delete(c.value); upd(); });
      $$('[data-back]', r).forEach(b => b.onclick = () => { restorePerson(b.dataset.back); removeSheet([...sel]); });
      go_.onclick = () => confirmRemove([...sel], () => removeSheet([...sel]));
      upd();
    });
  }
  // importação: quem está cadastrado na equipe mas não aparece em nenhuma das fotos novas
  function importTeam(r) { const nm = (r.teamName || '').trim() || 'Equipe'; return db.teams.find(t => nkey(t.name) === nkey(nm)) || (r.targetId && db.teams.find(t => t.id === r.targetId)) || null; }
  function missingFrom(r) {
    const t = importTeam(r); if (!t || !canManage()) return [];
    const inPhotos = new Set(imp.results.flatMap(x => x.members.map(m => nkey(m.name))));
    return t.members.filter(m => !inPhotos.has(nkey(m.name)));
  }
  function missingBlock(r) {
    const miss = missingFrom(r); if (!miss.length) return '';
    const out = r.removeIds || (r.removeIds = []);
    return `<div class="notice" style="margin-top:12px">${ICONS.alert}<div style="flex:1;min-width:0"><b>${plural(miss.length)} da equipe não ${miss.length > 1 ? 'aparecem' : 'aparece'} nesta foto.</b> Marque quem saiu da equipe; os outros continuam cadastrados.
      <div class="rm-list">${miss.map(m => `<label class="rm-row slim"><input type="checkbox" data-miss="${m.id}" ${out.includes(m.id) ? 'checked' : ''}><span><b>${esc(m.name)}</b></span></label>`).join('')}</div></div></div>`;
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
    pickCodeSheet(`${f.m.name.split(' ')[0]} · ${fmtShort(d)}`, f.m.days[d] || '', c => { f.m.days[d] = c; save(); render(); toast('Dia atualizado'); schedulePublish(); });
  }
  function renameTeam() {
    const t = db.teams.find(x => x.id === ui.teamSel);
    openSheet(`<h3>Renomear equipe</h3><label class="field" style="margin-top:12px"><span>Nome</span><input id="rt-n" value="${esc(t.name)}"></label><div class="row-actions"><button class="btn" id="rt-ok">Salvar</button></div>`, r => {
      $('#rt-ok', r).onclick = () => { t.name = $('#rt-n', r).value.trim() || t.name; save(); closeSheet(); render(); schedulePublish(); };
    });
  }
  function deleteTeam() {
    const t = db.teams.find(x => x.id === ui.teamSel);
    confirmSheet(`Excluir ${t.name}?`, 'A equipe e todos os dias dela serão removidos.', 'Excluir', () => {
      db.teams = db.teams.filter(x => x !== t);
      if (db.me && db.me.teamId === t.id) db.me = null;
      save(); ui.teamSel = null; render(); schedulePublish();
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
      return { id: uid(), name: m.name, hours: m.hours || '', lunch: m.lunch || '', group: m.group || '', days: m.days, _flags: fl, _flagName: fName };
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
    const pool = [...new Set(target ? target.members.concat(allMembers().map(x => x.m)) : allMembers().map(x => x.m))];
    // nomes repetidos na mesma foto (ex.: duas "vaga"): diferencia pelo grupo, como já está cadastrado
    const seen = {};
    members.forEach(m => { const k = nkey(m.name); seen[k] = (seen[k] || 0) + 1; });
    const count = {};
    members.forEach(m => { const k = nkey(m.name); if (seen[k] > 1) { count[k] = (count[k] || 0) + 1; m.name = `${m.name} (${m.group ? 'grupo ' + m.group : count[k]})`; } });
    let fixed = 0;
    const claimed = new Set();
    for (const m of members) { const ex = pool.find(x => nkey(x.name) === nkey(m.name) || nkey(String(x.name).split(/\s+-\s+/)[0]) === nkey(m.name)); if (ex) claimed.add(ex); }
    for (const m of members) {
      let known = pool.find(x => nkey(x.name) === nkey(m.name) || nkey(String(x.name).split(/\s+-\s+/)[0]) === nkey(m.name));
      if (!known) { const cands = pool.filter(x => !claimed.has(x) && closeName(x.name, m.name)); if (cands.length === 1) { known = cands[0]; claimed.add(known); } }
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
        ${missingBlock(t)}
        <details style="margin-top:12px"><summary style="color:var(--muted);font-size:13px;font-weight:700">Ver foto original</summary><img src="${t.thumb}" style="width:100%;border-radius:14px;margin-top:8px;border:1px solid var(--line)"></details>
        <button class="btn ghost small" style="margin-top:12px" data-act="rdrop">${ICONS.trash} Descartar esta equipe</button>
      </div>
      <div class="ov-foot"><button class="btn block" data-act="rsave">${ICONS.check} Salvar ${imp.results.length > 1 ? imp.results.length + ' equipes' : 'equipe'}</button></div>`;
    bind(ov);
    $$('[data-miss]', ov).forEach(c => c.onchange = () => { t.removeIds = (t.removeIds || []).filter(x => x !== c.dataset.miss); if (c.checked) t.removeIds.push(c.dataset.miss); });
  }

  function saveImport() {
    const batchTeams = new Set(), touched = new Set();
    const leaving = imp.results.flatMap(r => { const miss = missingFrom(r).map(m => m.id); return (r.removeIds || []).filter(id => miss.includes(id)); });
    for (const r of imp.results) {
      const nm = (r.teamName || '').trim() || 'Equipe';
      const t = db.teams.find(t => nkey(t.name) === nkey(nm)) || (r.targetId && db.teams.find(t => t.id === r.targetId));
      if (t) batchTeams.add(t);
    }
    for (const r of imp.results) {
      const name = (r.teamName || '').trim() || 'Equipe';
      let team = db.teams.find(t => nkey(t.name) === nkey(name)) || (r.targetId && db.teams.find(t => t.id === r.targetId));
      if (!team) { team = { id: uid(), name, members: [] }; db.teams.push(team); }
      team.name = name;
      for (const m of r.members) {
        if (!m.name.trim()) continue;
        let ex = team.members.find(x => nkey(x.name) === nkey(m.name));
        if (!ex && nkey(m.name).split(' ').length >= 2) { // nome completo que já existe em outra equipe (ex.: RETENCAO): atualiza lá, sem duplicar
          for (const ot of db.teams) { if (ot === team || batchTeams.has(ot)) continue; const o = ot.members.find(x => nkey(x.name) === nkey(m.name)); if (o) { ex = o; break; } }
        }
        if (!ex) { const c = team.members.filter(x => !r.members.some(o => o !== m && nkey(o.name) === nkey(x.name)) && closeName(x.name, m.name)); if (c.length === 1) ex = c[0]; }
        if (!ex) { ex = { id: m.id, name: m.name.trim(), hours: m.hours, days: {} }; team.members.push(ex); }
        // mantém o nome já cadastrado quando a leitura é só parecida (ex.: "Eliszbete" → fica "Elisabete")
        if (nkey(ex.name) === nkey(m.name) || !closeName(ex.name, m.name)) ex.name = m.name.trim();
        if (m.hours) ex.hours = m.hours; if (m.lunch) ex.lunch = m.lunch; if (m.group) ex.group = m.group;
        Object.assign(ex.days, m.days); touched.add(ex.id);
      }
      team.updatedAt = Date.now();
    }
    removePeople(leaving.filter(id => !touched.has(id)));
    save();
    const n = imp.results.length;
    closeImport();
    if (isAdmin()) markDirty();
    if (isAdmin()) setTimeout(() => publishRemote(false).then(ok => ok && toast('Escala publicada para a equipe')), 400);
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

  // versão web (iPhone): confere se saiu versão nova e recarrega sozinho
  const APP_VER = '3.2';
  async function checkWebVersion() {
    if (window.AndroidOCR || location.protocol !== 'https:') return;
    try {
      const v = (await (await fetch('version.txt?t=' + Date.now(), { cache: 'no-store' })).text()).trim();
      if (v && v !== APP_VER && sessionStorage.getItem('reloadedFor') !== v) {
        sessionStorage.setItem('reloadedFor', v);
        toast('Atualizando o EscalaFapp…');
        try { const reg = await navigator.serviceWorker.getRegistration(); if (reg) await reg.update(); } catch (e) {}
        try { const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k))); } catch (e) {}
        setTimeout(() => location.reload(), 600);
      }
    } catch (e) {}
  }
  setTimeout(checkWebVersion, 800);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkWebVersion(); });

  // iPhone: registra o modo offline e mostra dica de instalação
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.AndroidOCR) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (isIOS && !standalone && !window.AndroidOCR) setTimeout(() => {
    try { if (sessionStorage.getItem('iosTip')) return; sessionStorage.setItem('iosTip', '1'); } catch (e) {}
    openSheet(`<h3>Instale no iPhone</h3><div class="muted">${inviteCode() ? 'Para receber a escala sempre atualizada, instale a partir <b>deste link</b>:' : 'Para usar como app, em tela cheia e offline:'}</div>
      <div class="steps" style="margin-top:6px"><div><i>1</i>Toque em Compartilhar (quadrado com seta ↑) na barra do Safari</div><div><i>2</i>Escolha “Adicionar à Tela de Início”</div><div><i>3</i>Abra o app “EscalaFapp” pelo ícone</div></div>
      <div class="row-actions" style="margin-top:14px"><button class="btn block" id="ios-ok">Entendi</button></div>`, r => { $('#ios-ok', r).onclick = closeSheet; });
  }, 1200);

  // ---------------- atualização do app Android ----------------
  const isAndroidApp = () => !!(window.AndroidOCR && window.AndroidOCR.checkUpdate);
  window.onUpdate = o => {
    if (imp) return;
    openSheet(`<h3>Nova versão ${esc(o.versionName || '')}</h3><div class="muted">${esc(o.notes || 'Melhorias no EscalaFapp.')}</div>
      <div class="bar" style="height:9px;display:none" id="up-bar"><i></i></div><div class="muted" id="up-st" style="margin-top:8px"></div>
      <div class="row-actions"><button class="btn ghost" id="up-later">Depois</button><button class="btn" id="up-go">Atualizar agora</button></div>`, r => {
      $('#up-later', r).onclick = closeSheet;
      $('#up-go', r).onclick = () => { $('#up-go', r).disabled = true; $('#up-bar', r).style.display = 'block'; $('#up-st', r).textContent = 'Baixando…'; window.AndroidOCR.installUpdate(o.url); };
    });
  };
  window.onUpdateProgress = pct => { const b = $('#up-bar i'); if (b) b.style.width = pct + '%'; const t = $('#up-st'); if (t) t.textContent = pct < 100 ? `Baixando… ${pct}%` : 'Abrindo instalador…'; };
  window.onUpdatePermission = () => { const t = $('#up-st'); if (t) t.textContent = 'Ative “Permitir desta fonte” e volte para o app — a instalação continua sozinha.'; };
  window.onUpdateError = msg => { toast(msg); const g = $('#up-go'); if (g) g.disabled = false; };
  window.onNoUpdate = () => toast('Você já está na versão mais recente');
  if (isAndroidApp()) setTimeout(() => { try { window.AndroidOCR.checkUpdate(false); } catch (e) {} }, 2500);

  setInterval(() => {
    const busy = imp || $('#sheet').classList.contains('show') || (document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName));
    if (!busy && document.visibilityState === 'visible' && tab === 'today') { const v = $('#view'), y = v.scrollTop; render(); v.scrollTop = y; }
  }, 30000);

  setTimeout(() => { syncPauses(); checkAlarms(); }, 1200);
  window.App = { onBack, onResume: () => { syncPauses(); checkAlarms(); if (!imp) render(); }, receiveShared, _db: () => db, _set: d => { db = d; save(); render(); } };
  applyTheme();
  render(true);
  Promise.resolve(restore()).then(handleInvite).then(() => pullRemote(false)).then(() => { if (inviteCode() && !db.me && db.teams.length && tab === 'me') render(); flushPending(); });
  window.addEventListener('online', () => setTimeout(flushPending, 1500));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - (syncCfg().lastCheck || 0) > 60000) pullRemote(false).then(flushPending); else if (document.visibilityState === 'visible') flushPending(); });
  setInterval(() => { if (document.visibilityState === 'visible') pullRemote(false).then(flushPending); }, 10 * 60000);
})();
