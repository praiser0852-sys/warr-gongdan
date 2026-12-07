// 로컬 시험용: Cloudflare 없이 node:sqlite로 D1을 흉내 내고 워커를 띄운다. (배포에는 쓰지 않음)
// node test/local.mjs <정적파일 폴더> <포트>
import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import worker from '../src/worker.js';
const [root = 'public', port = '8787'] = process.argv.slice(2);
let offset = 0; const realNow = Date.now; Date.now = () => realNow() + offset;
class Stmt { constructor(db, sql, args = []) { this.db = db; this.sql = sql; this.args = args; }
  bind(...a) { return new Stmt(this.db, this.sql, a); }
  p() { return this.db.prepare(this.sql); }
  async first(col) { const r = this.p().get(...this.args); if (!r) return null; return col ? r[col] : { ...r }; }
  async all() { return { results: this.p().all(...this.args).map(r => ({ ...r })) }; }
  async run() { const r = this.p().run(...this.args); return { meta: { changes: Number(r.changes) } }; } }
class D1 { constructor() { this.db = new DatabaseSync(':memory:'); this.db.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8')); }
  prepare(s) { return new Stmt(this.db, s); } }
const TYPES = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' };
const RULES = {}; { const hf = path.join(root, '_headers'); if (fs.existsSync(hf)) { let cur = null; for (const line of fs.readFileSync(hf, 'utf8').split('\n')) { if (!line.trim()) continue; if (!/^\s/.test(line)) { cur = line.trim(); RULES[cur] = []; } else { const i = line.indexOf(':'); RULES[cur].push([line.slice(0, i).trim(), line.slice(i + 1).trim()]); } } } }
const ASSETS = { async fetch(req) { const u = new URL(req.url); let f = path.join(root, decodeURIComponent(u.pathname)); if (u.pathname.endsWith('/')) f = path.join(f, 'index.html');
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return new Response('not found', { status: 404 });
  const h = { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }; for (const [k, v] of [...(RULES['/*'] || []), ...(RULES[u.pathname] || [])]) h[k] = v;
  return new Response(fs.readFileSync(f), { headers: h }); } };
const env = { DB: new D1(), ASSETS, ROUND_SECRET: 'local-test-secret', ADMIN_TOKEN: 'admin-test', ALLOW_ORIGINS: process.env.ALLOW_ORIGINS || '' };
http.createServer(async (q, s) => {
  if (q.url.startsWith('/__test/advance')) { offset += +new URL(q.url, 'http://x').searchParams.get('ms'); s.end(String(offset)); return; }
  const chunks = []; for await (const c of q) chunks.push(c);
  const req = new Request('http://' + q.headers.host + q.url, { method: q.method, headers: { ...q.headers, 'cf-connecting-ip': '203.0.113.' + (q.headers['x-test-ip'] || '1') }, body: ['GET', 'HEAD'].includes(q.method) ? undefined : Buffer.concat(chunks) });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  const h = {}; res.headers.forEach((v, k) => h[k] = v); s.writeHead(res.status, h); s.end(Buffer.from(await res.arrayBuffer()));
}).listen(+port, () => console.log('local worker on', port));
