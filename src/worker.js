/* 와르르 공단 · 게임 서버 (Cloudflare Workers + D1)
 * - 게임 파일(public/)은 Cloudflare가 그대로 내보내고, /api/* 요청만 이 코드가 처리한다.
 * - 랭킹전: 판 시작 시 서버가 '판 번호 + 서명'을 발급 → 끝날 때 같은 판으로만 점수 제출 가능.
 *   점수는 시간·맵별 상한·발사 수로 검사하고, 통과한 점수만 '1인 하루 최고 기록'으로 남긴다.
 * - 오늘의 맵: 일정표(schedule)에 있으면 그 맵, 없으면 게임과 같은 14일 순환표.
 * - 공단 팩: 관리자가 올린 warr-osm/1 지도. 일정표에 넣으면 게임 업데이트 없이 오늘의 맵이 된다.
 * 비밀값(대시보드 Settings → Variables and Secrets): ROUND_SECRET(필수), ADMIN_TOKEN(관리 기능), TURNSTILE_SECRET(선택: 봇 차단)
 * 일반 변수: ALLOW_ORIGINS(다른 주소에서 게임을 띄울 때 허용할 출처, 쉼표 구분) */

// 랭킹전: 5개 공단 Lv7(방해 요소 전부). 게임(Factory Smash) 쪽 목록·순서와 같아야 함
const POOL = ['oil7', 'semi7', 'ship7', 'auto7', 'dc7'];
const TEAMS = ['대한민국', '미국', '일본', '중국', '대만', '독일', '베트남', '인도', '영국', '프랑스', '캐나다', '호주', '브라질', '기타'];
// 60초 점수 상한: 쉬지 않고 쏘는 봇의 최고점 × 3 (R14 측정, 맵마다 2회 중 최고: oil 84만, semi 100만, ship 69만, auto 110만, dc 81만)
// caps 표로 맵마다 바꿀 수 있음
const DEFAULT_CAPS = { oil7: 2600000, semi7: 3000000, ship7: 2100000, auto7: 3300000, dc7: 2500000 };
const PACK_CAP = 800000, RANK_SEC = 60, ICONS = ['oil', 'semi', 'ship', 'auto', 'dc', 'tech'];
const enc = new TextEncoder();

const kst = (ms = Date.now()) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
function rotation(date) { const [y, m, d] = date.split('-').map(Number), n = Math.floor(Date.UTC(y, m - 1, d) / 864e5), L = POOL.length; return POOL[((n * 3) % L + L) % L]; }
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function hmac(key, msg) { const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return b64u(await crypto.subtle.sign('HMAC', k, enc.encode(msg))); }
async function digest(s) { return b64u(await crypto.subtle.digest('SHA-256', enc.encode(s))).slice(0, 22); }
function same(a, b) { if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }

function corsHeaders(req, env) {
  const o = req.headers.get('Origin'); if (!o) return {};
  const self = new URL(req.url).origin, allow = (env.ALLOW_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (o !== self && !allow.includes(o)) return {};
  return { 'Access-Control-Allow-Origin': o, 'Vary': 'Origin', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'content-type,authorization', 'Access-Control-Max-Age': '86400' };
}
const json = (o, status = 200, h = {}) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...h } });
const fail = (error, status = 400, extra = {}) => json({ error, ...extra }, status);
async function body(req, max = 4096) { const t = await req.text(); if (t.length > max) throw Object.assign(new Error('too_large'), { status: 413 }); try { return t ? JSON.parse(t) : {}; } catch { throw Object.assign(new Error('bad_json'), { status: 400 }); } }

async function overLimit(env, key, limit, ttlMs) {
  const n = await env.DB.prepare('INSERT INTO rl(k,n,exp) VALUES(?1,1,?2) ON CONFLICT(k) DO UPDATE SET n=n+1 RETURNING n').bind(key, Date.now() + ttlMs).first('n');
  return n > limit;
}
async function today(env, date) {
  const s = await env.DB.prepare('SELECT map FROM schedule WHERE date=?1').bind(date).first('map');
  const id = s || rotation(date);
  if (id.startsWith('k_')) {
    const p = await env.DB.prepare('SELECT name,icon FROM packs WHERE id=?1').bind(id).first();
    if (p) return { date, map: { id, name: p.name, icon: p.icon || 'tech', pack: true } };
    return { date, map: { id: rotation(date) } };
  }
  return { date, map: { id } };
}
async function capFor(env, map) {
  const c = await env.DB.prepare('SELECT cap FROM caps WHERE map=?1').bind(map).first('cap'); if (c) return c;
  if (map.startsWith('k_')) return (await env.DB.prepare('SELECT cap FROM packs WHERE id=?1').bind(map).first('cap')) || PACK_CAP;
  return DEFAULT_CAPS[map] || PACK_CAP;
}
async function turnstileOk(env, token, ip) {
  if (!token) return false;
  const f = new FormData(); f.append('secret', env.TURNSTILE_SECRET); f.append('response', String(token)); if (ip) f.append('remoteip', ip);
  try { const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: f }); const j = await r.json(); return !!j.success; } catch { return false; }
}

// 일반 스테이지 순위표: 맵·레벨(oil1~dc7)마다 플레이어 최고점 1개. 판 시작 시 서명 토큰 발급, 끝날 때 시간·점수 상한 확인
const STAGE_RE = /^(oil|semi|ship|auto|dc)([1-7])$/, STAGE_SEC = 180;
// 주간 도전: 한국 월요일 기준 주마다 맵 1개(Lv5)+특별 규칙 1개. 클라이언트와 같은 FNV 해시로 고름
const WEEK_INDS = ['oil', 'semi', 'ship', 'auto', 'dc'], WEEK_RULES = ['c4', 'cannon', 'meteor', 'wind', 'sprint', 'lv1'];
function weekOf(date) { const t = Date.parse(date + 'T00:00:00Z'), dow = (new Date(t).getUTCDay() + 6) % 7, mon = new Date(t - dow * 864e5).toISOString().slice(0, 10); return mon.replace(/-/g, ''); }
function weekInfo(wk) { const h = fnv('wk' + wk), y = +wk.slice(0, 4), m = +wk.slice(4, 6), d = +wk.slice(6, 8); return { wk, ind: WEEK_INDS[h % 5], tier: 5, rule: WEEK_RULES[(h >>> 3) % 6], ends: Date.UTC(y, m - 1, d + 7) - 9 * 3600e3 }; }
function stageCap(map) { if (/^wk\d{8}$/.test(map)) return Math.round(stageCap(weekInfo(map.slice(2)).ind + '5') * 1.5); const m = STAGE_RE.exec(map); if (!m) return 0; return Math.round((DEFAULT_CAPS[m[1] + '7'] || 2500000) * 3 * (0.25 + 0.75 * (+m[2]) / 7)); }
async function stageStart(req, env, ip, b) {
  const player = String(b.player || ''), map = String(b.map || '');
  if (!/^[A-Za-z0-9-]{8,64}$/.test(player)) return fail('player');
  if (!STAGE_RE.test(map) && map !== 'wk' + weekOf(kst())) return fail('map');
  const team = TEAMS.includes(b.team) ? b.team : '기타', date = kst(), now = Date.now(), iph = await digest(env.ROUND_SECRET + '|' + ip), key = 's:' + map;
  if (await overLimit(env, 'sp:' + player + ':' + date, 400, 2 * 864e5)) return fail('too_many_rounds', 429);
  if (await overLimit(env, 'i:' + iph + ':' + Math.floor(now / 6e5), 120, 12e5)) return fail('slow_down', 429);
  const id = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO rounds(id,player,date,map,team,started,ip) VALUES(?1,?2,?3,?4,?5,?6,?7)').bind(id, player, date, key, team, now, iph).run();
  return json({ round: id, token: await hmac(env.ROUND_SECRET, [id, player, date, key, now].join('.')), map });
}
async function stageTop(req, env) {
  const b = await body(req), map = String(b.map || ''), player = String(b.player || '');
  if (!STAGE_RE.test(map) && !/^wk\d{8}$/.test(map)) return fail('map');
  const { results } = await env.DB.prepare('SELECT player, team, score FROM sbest WHERE map=?1 ORDER BY score DESC, at ASC LIMIT 5').bind(map).all();
  const total = await env.DB.prepare('SELECT COUNT(*) AS n FROM sbest WHERE map=?1').bind(map).first('n');
  let me = null;
  if (/^[A-Za-z0-9-]{8,64}$/.test(player)) {
    const s2 = await env.DB.prepare('SELECT score, at FROM sbest WHERE map=?1 AND player=?2').bind(map, player).first();
    if (s2) me = { score: s2.score, rank: 1 + await env.DB.prepare('SELECT COUNT(*) AS n FROM sbest WHERE map=?1 AND (score>?2 OR (score=?2 AND at<?3))').bind(map, s2.score, s2.at).first('n'), name: nickOf(player) };
  }
  return json({ map, total, top: results.map(r => ({ name: nickOf(r.player), team: r.team, score: r.score, me: r.player === player })), me });
}

async function roundStart(req, env, ip) {
  const b = await body(req), player = String(b.player || '');
  if (b.mode === 'stage') return stageStart(req, env, ip, b);
  if (!/^[A-Za-z0-9-]{8,64}$/.test(player)) return fail('player');
  const team = TEAMS.includes(b.team) ? b.team : '기타', date = kst(), now = Date.now(), iph = await digest(env.ROUND_SECRET + '|' + ip);
  if (await overLimit(env, 'p:' + player + ':' + date, 150, 2 * 864e5)) return fail('too_many_rounds', 429);
  if (await overLimit(env, 'i:' + iph + ':' + Math.floor(now / 6e5), 120, 12e5)) return fail('slow_down', 429);
  if (env.TURNSTILE_SECRET && !(await turnstileOk(env, b.cf, ip))) return fail('bot_check', 403);
  const t = await today(env, date), map = t.map.id;
  if (b.map && b.map !== map) return fail('map_changed', 409, { today: t });
  const id = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO rounds(id,player,date,map,team,started,ip) VALUES(?1,?2,?3,?4,?5,?6,?7)').bind(id, player, date, map, team, now, iph).run();
  return json({ round: id, token: await hmac(env.ROUND_SECRET, [id, player, date, map, now].join('.')), date, map });
}

async function roundFinish(req, env) {
  const b = await body(req);
  const r = await env.DB.prepare('SELECT * FROM rounds WHERE id=?1').bind(String(b.round || '')).first();
  if (!r) return fail('no_round', 404);
  if (r.player !== b.player) return fail('player', 403);
  if (!same(await hmac(env.ROUND_SECRET, [r.id, r.player, r.date, r.map, r.started].join('.')), String(b.token || ''))) return fail('token', 403);
  if (r.finished) return fail('already_finished', 409);
  const now = Date.now(), el = now - r.started, score = Math.floor(+b.score), pct = Math.floor(+b.pct), shots = Math.floor(+b.shots);
  if (![score, pct, shots].every(Number.isFinite) || score < 0 || score > 1e9 || pct < 0 || pct > 100 || shots < 0 || shots > 3000) return fail('bad_values');
  const stage = r.map.startsWith('s:'), cap = stage ? stageCap(r.map.slice(2)) : await capFor(env, r.map), limit = Math.round(cap * Math.min(1, Math.max(.25, el / ((stage ? STAGE_SEC : RANK_SEC) * 1000))));
  let status = 'ok';
  if (el < 10000) status = 'too_fast';
  else if (el > 3 * 3600e3) status = 'expired';
  else if (score > 0 && shots === 0) status = 'no_shots';
  else if (score > limit) status = 'over_cap';
  const flag = status === 'ok' && score > cap * .6 ? 1 : 0;
  const u = await env.DB.prepare('UPDATE rounds SET finished=?2,score=?3,pct=?4,shots=?5,status=?6,flag=?7 WHERE id=?1 AND finished IS NULL').bind(r.id, now, score, pct, shots, status, flag).run();
  if (!u.meta || !u.meta.changes) return fail('already_finished', 409);
  if (status !== 'ok') return json({ ok: false, status });
  if (stage) {
    const m = r.map.slice(2);
    await env.DB.prepare('INSERT INTO sbest(map,player,team,score,round,at) VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(map,player) DO UPDATE SET score=excluded.score,team=excluded.team,round=excluded.round,at=excluded.at WHERE excluded.score>sbest.score').bind(m, r.player, r.team, score, r.id, now).run();
    return json({ ok: true, status, map: m, best: await env.DB.prepare('SELECT score FROM sbest WHERE map=?1 AND player=?2').bind(m, r.player).first('score') });
  }
  await env.DB.prepare('INSERT INTO best(date,player,team,score,round,at) VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(date,player) DO UPDATE SET score=excluded.score,team=excluded.team,round=excluded.round,at=excluded.at WHERE excluded.score>best.score')
    .bind(r.date, r.player, r.team, score, r.id, now).run();
  const best = await env.DB.prepare('SELECT score FROM best WHERE date=?1 AND player=?2').bind(r.date, r.player).first('score');
  return json({ ok: true, status, best, date: r.date });
}

async function rankings(req, env, ctx) {
  const u = new URL(req.url), date = u.searchParams.get('date') || kst();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail('date');
  const cache = typeof caches !== 'undefined' ? caches.default : null, key = new Request(u.origin + '/__cache/rankings/' + date);
  if (cache) { const hit = await cache.match(key); if (hit) return json(await hit.json(), 200, { 'cache-control': 'public, max-age=20' }); }
  const { results } = await env.DB.prepare('SELECT team, SUM(score) AS score, COUNT(*) AS players FROM best WHERE date=?1 GROUP BY team ORDER BY score DESC').bind(date).all();
  const data = { date, teams: results };
  if (cache) ctx.waitUntil(cache.put(key, new Response(JSON.stringify(data), { headers: { 'cache-control': 'max-age=20' } })));
  return json(data, 200, { 'cache-control': 'public, max-age=20' });
}

// 고득점 보드: 플레이어 ID는 숨기고, ID에서 만든 자동 이름만 공개 (클라이언트 Qnm과 같은 규칙)
const NICK = ['Crusher', 'Wrecker', 'Dozer', 'Dynamo', 'Rivet', 'Piston', 'Sledge', 'Crane', 'Boulder', 'Blaster', 'Tremor', 'Rubble', 'Forge', 'Anvil', 'Torque', 'Breaker'];
function fnv(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export function nickOf(player) { const h = fnv(String(player)); return NICK[h % 16] + '#' + String((h >>> 4) % 10000).padStart(4, '0'); }

async function top(req, env, ctx) {
  const u = new URL(req.url), date = u.searchParams.get('date') || kst();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail('date');
  const cache = typeof caches !== 'undefined' ? caches.default : null, key = new Request(u.origin + '/__cache/top/' + date);
  if (cache) { const hit = await cache.match(key); if (hit) return json(await hit.json(), 200, { 'cache-control': 'public, max-age=20' }); }
  const { results } = await env.DB.prepare('SELECT player, team, score FROM best WHERE date=?1 ORDER BY score DESC, at ASC LIMIT 5').bind(date).all();
  const data = { date, top: results.map(r => ({ name: nickOf(r.player), team: r.team, score: r.score })) };
  if (cache) ctx.waitUntil(cache.put(key, new Response(JSON.stringify(data), { headers: { 'cache-control': 'max-age=20' } })));
  return json(data, 200, { 'cache-control': 'public, max-age=20' });
}

async function getPack(env, id) {
  const p = await env.DB.prepare('SELECT id,name,icon,data FROM packs WHERE id=?1').bind(id).first();
  if (!p) return fail('no_pack', 404);
  return json({ id: p.id, name: p.name, icon: p.icon, data: JSON.parse(p.data) }, 200, { 'cache-control': 'public, max-age=3600' });
}

async function adminApi(req, env, parts) {
  if (!env.ADMIN_TOKEN || !same(req.headers.get('Authorization') || '', 'Bearer ' + env.ADMIN_TOKEN)) return fail('unauthorized', 401);
  const [what, a, b2] = parts, m = req.method;
  if (what === 'pack' && m === 'PUT') {
    if (!/^k_[a-z0-9_-]{2,40}$/.test(a || '')) return fail('pack_id: k_로 시작하는 영문 소문자·숫자');
    const b = await body(req, 400000), d = b.data;
    if (!d || d.format !== 'warr-osm/1' || !Array.isArray(d.size) || !Array.isArray(d.features) || d.features.length > 4000) return fail('data: warr-osm/1 지도 파일이 아님');
    const name = String(b.name || d.name || a).slice(0, 40), icon = ICONS.includes(b.icon) ? b.icon : 'tech', cap = Math.max(0, Math.floor(+b.cap || 0)) || null;
    await env.DB.prepare('INSERT INTO packs(id,name,icon,cap,data,created) VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(id) DO UPDATE SET name=excluded.name,icon=excluded.icon,cap=excluded.cap,data=excluded.data').bind(a, name, icon, cap, JSON.stringify(d), Date.now()).run();
    return json({ ok: true, id: a, name, icon, cap });
  }
  if (what === 'schedule' && /^\d{4}-\d{2}-\d{2}$/.test(a || '')) {
    if (m === 'DELETE') { await env.DB.prepare('DELETE FROM schedule WHERE date=?1').bind(a).run(); return json({ ok: true }); }
    if (m === 'PUT') { const b = await body(req), map = String(b.map || ''); if (!POOL.includes(map) && !(await env.DB.prepare('SELECT 1 FROM packs WHERE id=?1').bind(map).first())) return fail('unknown_map'); await env.DB.prepare('INSERT INTO schedule(date,map) VALUES(?1,?2) ON CONFLICT(date) DO UPDATE SET map=excluded.map').bind(a, map).run(); return json({ ok: true, date: a, map }); }
  }
  if (what === 'cap' && m === 'PUT' && a) { const cap = Math.floor(+(await body(req)).cap); if (!(cap > 0)) return fail('cap'); await env.DB.prepare('INSERT INTO caps(map,cap) VALUES(?1,?2) ON CONFLICT(map) DO UPDATE SET cap=excluded.cap').bind(a, cap).run(); return json({ ok: true, map: a, cap }); }
  if (what === 'review' && m === 'GET') {
    const date = a || kst(); const { results } = await env.DB.prepare("SELECT id,player,team,map,score,pct,shots,status,flag,(finished-started) AS ms FROM rounds WHERE date=?1 AND (flag=1 OR (status IS NOT NULL AND status!='ok')) ORDER BY score DESC LIMIT 200").bind(date).all();
    return json({ date, rounds: results });
  }
  if (what === 'packs' && m === 'GET') { const { results } = await env.DB.prepare('SELECT id,name,icon,cap,created FROM packs ORDER BY created DESC').all(); return json({ packs: results }); }
  if (what === 'schedule' && m === 'GET') { const { results } = await env.DB.prepare('SELECT date,map FROM schedule WHERE date>=?1 ORDER BY date LIMIT 60').bind(kst()).all(); return json({ schedule: results }); }
  if (what === 'best' && m === 'DELETE' && a && b2) { await env.DB.prepare('DELETE FROM best WHERE date=?1 AND player=?2').bind(a, b2).run(); return json({ ok: true }); }
  return fail('not_found', 404);
}

async function route(req, env, ctx, url) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (!env.ROUND_SECRET) return fail('server_not_configured: ROUND_SECRET', 500);
  const ip = req.headers.get('CF-Connecting-IP') || '', parts = url.pathname.slice(5).split('/').filter(Boolean).map(decodeURIComponent);
  try {
    if (parts[0] === 'today' && req.method === 'GET') return json(await today(env, kst()), 200, { 'cache-control': 'public, max-age=60' });
    if (parts[0] === 'rankings' && req.method === 'GET') return await rankings(req, env, ctx);
    if (parts[0] === 'top' && req.method === 'GET') return await top(req, env, ctx);
    if (parts[0] === 'stop' && req.method === 'POST') return await stageTop(req, env);
    if (parts[0] === 'week' && req.method === 'GET') return json(weekInfo(weekOf(kst())), 200, { 'cache-control': 'public, max-age=300' });
    if (parts[0] === 'pack' && parts[1] && req.method === 'GET') return await getPack(env, parts[1]);
    if (parts[0] === 'round' && parts[1] === 'start' && req.method === 'POST') return await roundStart(req, env, ip);
    if (parts[0] === 'round' && parts[1] === 'finish' && req.method === 'POST') return await roundFinish(req, env);
    if (parts[0] === 'admin') return await adminApi(req, env, parts.slice(1));
    return fail('not_found', 404);
  } catch (e) {
    if (e && e.status) return fail(e.message, e.status);
    console.error(e); return fail('server', 500);
  }
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(req) : new Response('Not found', { status: 404 });
    const res = await route(req, env, ctx, url);
    for (const [k, v] of Object.entries(corsHeaders(req, env))) res.headers.set(k, v);
    return res;
  },
  // 매일 04:00(KST) 정리: 30일 지난 판 기록, 만료된 요청 횟수 기록 삭제
  async scheduled(evt, env) {
    const now = Date.now();
    await env.DB.prepare('DELETE FROM rounds WHERE started < ?1').bind(now - 30 * 864e5).run();
    await env.DB.prepare('DELETE FROM rl WHERE exp < ?1').bind(now).run();
  }
};
