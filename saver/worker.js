// Cloudflare Worker do Alisson Saver (v2)
// - /api?url=LINK      -> TikTok: consulta o vídeo (tikwm) e devolve JSON com CORS liberado
// - /x?url=LINK        -> X (Twitter): consulta o post (FxTwitter, com vxTwitter de reserva)
// - /file?u=URL&name=  -> repassa o arquivo (vídeo/foto/áudio) com CORS, para o iPhone conseguir salvar
// - /ping              -> teste usado na tela de configurações
//
// Só repassa arquivos de domínios do TikTok/tikwm/X, para não virar um proxy aberto.

const VERSION = 'v2';

const ALLOWED_HOSTS = [
  // TikTok
  /(^|\.)tikwm\.com$/i,
  /(^|\.)tiktokcdn(-[a-z]+)?\.com$/i,
  /(^|\.)tiktokv\.com$/i,
  /(^|\.)tiktok\.com$/i,
  /(^|\.)byteoversea\.com$/i,
  /(^|\.)ibyteimg\.com$/i,
  /(^|\.)muscdn\.com$/i,
  // X (Twitter)
  /(^|\.)twimg\.com$/i,          // video.twimg.com, pbs.twimg.com
  /(^|\.)fxtwitter\.com$/i,
  /(^|\.)vxtwitter\.com$/i,
  /(^|\.)fixupx\.com$/i,
];

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

function cors(extra = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Disposition, Content-Type',
    ...extra,
  };
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: cors({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }) });
}

function safeName(s) {
  return (s || 'arquivo').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80) || 'arquivo';
}

function statusId(link) {
  const m = String(link).match(/\/status(?:es)?\/(\d{1,25})/);
  return m ? m[1] : '';
}

// Resolve links curtos t.co até chegar no endereço do post
async function resolveShort(link) {
  let current = link;
  for (let i = 0; i < 4; i++) {
    if (statusId(current)) return current;
    const r = await fetch(current, { redirect: 'manual', headers: { 'User-Agent': UA } });
    const loc = r.headers.get('Location');
    if (loc) { current = new URL(loc, current).toString(); continue; }
    // t.co às vezes responde com página HTML que tem o destino numa meta tag
    const html = await r.text();
    const m = html.match(/https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/[^"'<>\s]+\/status\/\d+/i);
    if (m) return m[0];
    break;
  }
  return current;
}

async function getJson(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': 'application/json' } });
  let j = null;
  try { j = await r.json(); } catch {}
  return { status: r.status, j };
}

async function handleX(link) {
  if (!link) return json({ ok: false, msg: 'NO_ID' }, 400);
  if (/\/\/t\.co\//i.test(link)) {
    try { link = await resolveShort(link); } catch { /* segue com o original */ }
  }
  const id = statusId(link);
  if (!id) return json({ ok: false, msg: 'NO_ID' }, 400);

  // 1) FxTwitter
  let fxMsg = '';
  try {
    const { j } = await getJson(`https://api.fxtwitter.com/status/${id}`);
    if (j && j.code === 200 && j.tweet) return json({ ok: true, source: 'fx', data: j });
    if (j && (j.code === 401 || j.code === 404)) return json({ ok: false, msg: j.message || String(j.code) }, 200);
    fxMsg = (j && j.message) || 'API_FAIL';
  } catch (e) { fxMsg = e.message; }

  // 2) vxTwitter (reserva)
  try {
    const { j } = await getJson(`https://api.vxtwitter.com/Twitter/status/${id}`);
    if (j && Array.isArray(j.media_extended)) return json({ ok: true, source: 'vx', data: j });
  } catch {}

  return json({ ok: false, msg: fxMsg || 'API_FAIL' }, 502);
}

export default {
  async fetch(req) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors() });
    if (req.method !== 'GET') return json({ code: -1, msg: 'method not allowed' }, 405);

    if (url.pathname === '/ping') return new Response('ok ' + VERSION, { headers: cors() });

    if (url.pathname === '/api') {
      const link = url.searchParams.get('url');
      if (!link || !/tiktok\.com\//i.test(link)) return json({ code: -1, msg: 'url parsing is failed' }, 400);
      try {
        const r = await fetch('https://www.tikwm.com/api/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'User-Agent': UA },
          body: new URLSearchParams({ url: link, hd: '1' }),
        });
        const text = await r.text();
        try { JSON.parse(text); } catch { return json({ code: -1, msg: 'serviço indisponível (HTTP ' + r.status + ')' }, 502); }
        return new Response(text, { status: 200, headers: cors({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }) });
      } catch (e) {
        return json({ code: -1, msg: 'falha ao consultar: ' + e.message }, 502);
      }
    }

    if (url.pathname === '/x') {
      try { return await handleX(url.searchParams.get('url')); }
      catch (e) { return json({ ok: false, msg: 'falha ao consultar: ' + e.message }, 502); }
    }

    if (url.pathname === '/file') {
      let target;
      try { target = new URL(url.searchParams.get('u') || ''); } catch { return json({ code: -1, msg: 'url inválida' }, 400); }
      if (target.protocol !== 'https:' || !ALLOWED_HOSTS.some(re => re.test(target.hostname))) {
        return json({ code: -1, msg: 'domínio não permitido' }, 403);
      }
      const name = safeName(url.searchParams.get('name'));
      const isX = /twimg\.com$/i.test(target.hostname);
      const r = await fetch(target.toString(), {
        headers: { 'User-Agent': UA, 'Referer': isX ? 'https://x.com/' : 'https://www.tikwm.com/' },
        redirect: 'follow',
      });
      if (!r.ok) return json({ code: -1, msg: 'arquivo indisponível (HTTP ' + r.status + ')' }, r.status);
      const h = new Headers(cors());
      h.set('Content-Type', r.headers.get('Content-Type') || 'application/octet-stream');
      const len = r.headers.get('Content-Length');
      if (len) h.set('Content-Length', len);
      h.set('Content-Disposition', `attachment; filename="${name}"`);
      h.set('Cache-Control', 'no-store');
      return new Response(r.body, { status: 200, headers: h });
    }

    return new Response('Alisson Saver Worker ' + VERSION, { status: 404, headers: cors() });
  },
};
