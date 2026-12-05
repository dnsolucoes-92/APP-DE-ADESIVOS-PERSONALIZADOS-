/* =====================================================================
 * DN Adesivos — API (Cloudflare Worker + D1)
 *
 * Responsabilidade: guardar os documentos do app e decidir, NO SERVIDOR,
 * quem pode gravar o quê. A matriz de permissões é a mesma do app
 * (src/core/rbac.js), importada daqui para não existir uma segunda cópia.
 *
 * Rotas:
 *   POST   /api/login                 { code }  → cookie de sessão
 *   POST   /api/logout
 *   GET    /api/me
 *   GET    /api/col/:col              lista a coleção
 *   GET    /api/doc/:col/:id
 *   PUT    /api/doc/:col/:id          grava (valida a função)
 *   DELETE /api/doc/:col/:id          apaga (valida a função)
 *   GET    /api/people                (proprietário) pessoas com acesso
 *   POST   /api/people                (proprietário) { name, role } → link de acesso, mostrado uma vez
 *   POST   /api/people/:userId/revoke (proprietário)
 * Todo o resto é servido dos arquivos estáticos (o app).
 * ===================================================================== */
import Rbac from '../../src/core/rbac.js';
import Seed from '../../src/core/seed.js';

export const COLLECTIONS = ['org', 'products', 'rules', 'customers', 'quotes', 'orders', 'payments', 'memberships', 'counters', 'audit'];

/* Quem pode gravar em cada coleção: basta ter UMA das permissões.
 * Espelha o que cada tela exige antes de chamar o Store. */
export const WRITE_PERMS = {
  org: ['org.manage'],
  rules: ['price_rule.manage'],
  memberships: ['member.manage'],
  products: ['product.manage'],
  customers: ['customer.manage'],
  quotes: ['quote.create'],
  orders: ['quote.convert', 'order.manage', 'order.status', 'production.update', 'payment.record'],
  payments: ['payment.record'],
  counters: ['quote.create', 'quote.convert'],
  audit: null // qualquer pessoa autenticada acrescenta; ninguém altera nem apaga
};

const ID_RE = /^[A-Za-z0-9_.:-]{1,120}$/;
const MAX_DOC_BYTES = 512 * 1024;
const COOKIE = 'dn_s';
const ROLES_ASSIGNABLE = ['admin', 'sales', 'production', 'customer'];

/* ---------------- utilidades ---------------- */
function json(status, body, extra) {
  const h = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer'
  };
  return new Response(JSON.stringify(body), { status, headers: Object.assign(h, extra || {}) });
}
function fail(status, code, message) { return json(status, { error: { code, message } }); }

export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export function newAccessCode() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function newUserId() {
  const b = crypto.getRandomValues(new Uint8Array(9));
  return 'u_' + [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}
function readCookie(req, name) {
  const raw = req.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}
function sessionCookie(value, maxAge) {
  return `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

/* ---------------- identidade ---------------- */
async function resolveSession(env, req) {
  const code = readCookie(req, COOKIE);
  if (!code || code.length < 30 || code.length > 100) return null;
  const hash = await sha256Hex(code);
  const row = await env.DB.prepare(
    'SELECT user_id, name, is_owner, last_used_at FROM access_keys WHERE key_hash = ?1 AND revoked_at IS NULL'
  ).bind(hash).first();
  if (!row) return null;
  const role = await roleOf(env, row.user_id, !!row.is_owner);
  // "último uso" grava no máximo uma vez por hora, para não gastar escrita à toa
  const now = new Date();
  if (!row.last_used_at || now - new Date(row.last_used_at) > 3600e3) {
    await env.DB.prepare('UPDATE access_keys SET last_used_at = ?1 WHERE key_hash = ?2').bind(now.toISOString(), hash).run();
  }
  return { userId: row.user_id, name: row.name, isOwner: !!row.is_owner, role };
}

/* Mesma regra do app (Store.resolveRole + capRole): o proprietário é
 * definido pela chave, nunca por um documento; "owner" gravado para
 * outra pessoa vira "admin"; sem atribuição, a pessoa só consulta. */
export async function roleOf(env, userId, isOwner) {
  if (isOwner) return 'owner';
  const m = await env.DB.prepare("SELECT data FROM docs WHERE col = 'memberships' AND id = ?1").bind(userId).first();
  let role = null;
  if (m) { try { role = JSON.parse(m.data).role || null; } catch (e) { role = null; } }
  if (role === 'owner') return 'admin';
  if (!role || !Rbac.ROLES[role]) return 'customer';
  return role;
}

function canWrite(role, col) {
  const perms = WRITE_PERMS[col];
  if (perms === null) return !!Rbac.ROLES[role];
  return perms.some((p) => Rbac.can(role, p));
}

/* ---------------- documentos ---------------- */
async function listCol(env, col) {
  if (col === 'audit') {
    const r = await env.DB.prepare('SELECT id, data FROM audit_log ORDER BY at DESC LIMIT 2000').all();
    return r.results.map((x) => ({ id: x.id, data: JSON.parse(x.data) }));
  }
  const r = await env.DB.prepare('SELECT id, data FROM docs WHERE col = ?1').bind(col).all();
  return r.results.map((x) => ({ id: x.id, data: JSON.parse(x.data) }));
}

async function getDoc(env, col, id) {
  if (col === 'audit') {
    const r = await env.DB.prepare('SELECT data FROM audit_log WHERE id = ?1').bind(id).first();
    return r ? JSON.parse(r.data) : null;
  }
  const r = await env.DB.prepare('SELECT data FROM docs WHERE col = ?1 AND id = ?2').bind(col, id).first();
  return r ? JSON.parse(r.data) : null;
}

async function putDoc(env, me, col, id, req) {
  if (!canWrite(me.role, col)) {
    return fail(403, 'PERMISSION_DENIED', `A função "${me.role}" não pode gravar em "${col}".`);
  }
  const text = await req.text();
  if (text.length > MAX_DOC_BYTES) return fail(413, 'TOO_LARGE', 'Documento grande demais.');
  let data;
  try { data = JSON.parse(text); } catch (e) { return fail(400, 'BAD_JSON', 'Corpo não é JSON válido.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return fail(400, 'BAD_DOC', 'O documento precisa ser um objeto.');
  const now = new Date().toISOString();

  if (col === 'audit') {
    // o autor é quem está autenticado, não o que o navegador mandou
    data.actorId = me.userId;
    data.serverAt = now;
    try {
      await env.DB.prepare('INSERT INTO audit_log (id, data, actor, at) VALUES (?1, ?2, ?3, ?4)')
        .bind(id, JSON.stringify(data), me.userId, now).run();
    } catch (e) {
      if (/UNIQUE|PRIMARY|constraint/i.test(String(e && e.message))) return fail(409, 'AUDIT_APPEND_ONLY', 'Registro de auditoria já existe e não pode ser alterado.');
      throw e;
    }
    return json(200, { ok: true });
  }

  if (col === 'memberships') {
    if (!ROLES_ASSIGNABLE.includes(data.role) && data.role !== 'owner') return fail(400, 'BAD_ROLE', 'Função desconhecida.');
    const target = await env.DB.prepare('SELECT 1 FROM access_keys WHERE user_id = ?1 AND is_owner = 1 LIMIT 1').bind(id).first();
    if (target && data.role !== 'owner') return fail(409, 'OWNER_SELF_DEMOTION', 'O proprietário continua como Proprietário.');
  }

  await env.DB.prepare(
    'INSERT INTO docs (col, id, data, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4, ?5) ' +
    'ON CONFLICT (col, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by'
  ).bind(col, id, JSON.stringify(data), now, me.userId).run();
  return json(200, { ok: true });
}

async function deleteDoc(env, me, col, id) {
  if (col === 'audit') return fail(403, 'AUDIT_APPEND_ONLY', 'Auditoria não pode ser apagada.');
  if (!canWrite(me.role, col)) return fail(403, 'PERMISSION_DENIED', `A função "${me.role}" não pode apagar em "${col}".`);
  await env.DB.prepare('DELETE FROM docs WHERE col = ?1 AND id = ?2').bind(col, id).run();
  return json(200, { ok: true });
}

/* ---------------- pessoas (proprietário) ---------------- */
async function listPeople(env) {
  const r = await env.DB.prepare(
    'SELECT user_id, name, is_owner, created_at, revoked_at, last_used_at FROM access_keys ORDER BY created_at'
  ).all();
  const byUser = new Map();
  for (const k of r.results) {
    const p = byUser.get(k.user_id) || { userId: k.user_id, name: k.name, isOwner: !!k.is_owner, createdAt: k.created_at, active: false, lastUsedAt: null };
    if (!k.revoked_at) p.active = true;
    if (k.last_used_at && (!p.lastUsedAt || k.last_used_at > p.lastUsedAt)) p.lastUsedAt = k.last_used_at;
    p.name = k.name;
    byUser.set(k.user_id, p);
  }
  return [...byUser.values()];
}

async function createPerson(env, me, req) {
  let body;
  try { body = await req.json(); } catch (e) { return fail(400, 'BAD_JSON', 'Corpo não é JSON válido.'); }
  const name = String((body && body.name) || '').trim().slice(0, 80);
  const role = body && body.role;
  if (name.length < 2) return fail(400, 'BAD_NAME', 'Informe o nome da pessoa.');
  if (!ROLES_ASSIGNABLE.includes(role)) return fail(400, 'BAD_ROLE', 'Função inválida.');
  const userId = newUserId();
  const code = newAccessCode();
  const now = new Date().toISOString();
  const membership = { id: userId, organizationId: Seed.ORG_ID, role, updatedAt: now, updatedBy: me.userId };
  await env.DB.batch([
    env.DB.prepare('INSERT INTO access_keys (key_hash, user_id, name, is_owner, created_at, created_by) VALUES (?1, ?2, ?3, 0, ?4, ?5)')
      .bind(await sha256Hex(code), userId, name, now, me.userId),
    env.DB.prepare('INSERT INTO docs (col, id, data, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4, ?5)')
      .bind('memberships', userId, JSON.stringify(membership), now, me.userId)
  ]);
  return json(201, { userId, name, role, code });
}

async function revokePerson(env, me, userId) {
  if (userId === me.userId) return fail(409, 'SELF_REVOKE', 'Você não pode tirar o seu próprio acesso.');
  const r = await env.DB.prepare('UPDATE access_keys SET revoked_at = ?1 WHERE user_id = ?2 AND revoked_at IS NULL AND is_owner = 0')
    .bind(new Date().toISOString(), userId).run();
  return json(200, { ok: true, revoked: r.meta.changes || 0 });
}

/* ---------------- roteamento ---------------- */
async function handleApi(req, env, url) {
  const parts = url.pathname.split('/').filter(Boolean).slice(1); // sem "api"
  const method = req.method;

  // Gravações exigem o cabeçalho próprio: um site de terceiros não consegue
  // enviá-lo sem o navegador pedir permissão antes (proteção contra CSRF,
  // somada ao cookie SameSite=Strict).
  if (method !== 'GET' && req.headers.get('x-dn') !== '1') return fail(403, 'CSRF', 'Requisição recusada.');

  if (parts[0] === 'login' && method === 'POST') {
    let body;
    try { body = await req.json(); } catch (e) { return fail(400, 'BAD_JSON', 'Corpo não é JSON válido.'); }
    const code = String((body && body.code) || '');
    if (code.length < 30 || code.length > 100) return fail(401, 'BAD_CODE', 'Link de acesso inválido.');
    const row = await env.DB.prepare('SELECT user_id FROM access_keys WHERE key_hash = ?1 AND revoked_at IS NULL')
      .bind(await sha256Hex(code)).first();
    if (!row) return fail(401, 'BAD_CODE', 'Link de acesso inválido ou desativado.');
    return json(200, { ok: true }, { 'set-cookie': sessionCookie(code, 400 * 86400) });
  }
  if (parts[0] === 'logout' && method === 'POST') {
    return json(200, { ok: true }, { 'set-cookie': sessionCookie('', 0) });
  }

  const me = await resolveSession(env, req);
  if (!me) return fail(401, 'NO_SESSION', 'Entre pelo seu link de acesso.');

  if (parts[0] === 'me' && method === 'GET') return json(200, me);

  if (parts[0] === 'col' && parts.length === 2 && method === 'GET') {
    if (!COLLECTIONS.includes(parts[1])) return fail(404, 'NO_COLLECTION', 'Coleção desconhecida.');
    return json(200, await listCol(env, parts[1]));
  }

  if (parts[0] === 'doc' && parts.length === 3) {
    const col = parts[1];
    let id;
    try { id = decodeURIComponent(parts[2]); } catch (e) { return fail(400, 'BAD_ID', 'Identificador inválido.'); }
    if (!COLLECTIONS.includes(col)) return fail(404, 'NO_COLLECTION', 'Coleção desconhecida.');
    if (!ID_RE.test(id)) return fail(400, 'BAD_ID', 'Identificador inválido.');
    if (method === 'GET') { const d = await getDoc(env, col, id); return json(200, { exists: d !== null, data: d }); }
    if (method === 'PUT') return putDoc(env, me, col, id, req);
    if (method === 'DELETE') return deleteDoc(env, me, col, id);
  }

  if (parts[0] === 'people') {
    if (!Rbac.can(me.role, 'member.manage')) return fail(403, 'PERMISSION_DENIED', 'Só o proprietário gerencia acessos.');
    if (parts.length === 1 && method === 'GET') return json(200, await listPeople(env));
    if (parts.length === 1 && method === 'POST') return createPerson(env, me, req);
    if (parts.length === 3 && parts[2] === 'revoke' && method === 'POST') return revokePerson(env, me, parts[1]);
  }

  return fail(404, 'NOT_FOUND', 'Rota inexistente.');
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(req, env, url);
      } catch (e) {
        console.error('api_error', req.method, url.pathname, e && e.stack || e);
        return fail(500, 'INTERNAL', 'Erro interno. Tente de novo.');
      }
    }
    return env.ASSETS.fetch(req);
  }
};
