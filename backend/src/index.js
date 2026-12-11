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
 *   POST   /api/people/:userId/novo-link (proprietário) desativa o link antigo e gera outro
 *   POST   /api/pedidos-site          (PÚBLICO) { codigo } pedido do orçamentador do cliente
 *   GET    /api/pedidos-site          (quem monta orçamento) pedidos novos
 *   POST   /api/pedidos-site/:id/status { status: importado|descartado, quoteId }
 *   POST   /api/publicar-precos       (quem cria versão de tabela) monta e publica a tabela do cliente
 *   GET    /precos-publicos.json      (PÚBLICO) a tabela publicada; sem publicação, o arquivo estático
 * Todo o resto é servido dos arquivos estáticos (o app).
 * Rotina diária (cron): apaga pedidos do site já tratados há mais de
 * DIAS_RETENCAO_PEDIDOS dias e contadores de limite antigos.
 * ===================================================================== */
import Rbac from '../../src/core/rbac.js';
import Seed from '../../src/core/seed.js';
import Publico from '../../src/core/publico.js';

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

/* Apagar é mais restrito que gravar: orçamento e pedido só com permissão
 * própria (proprietário e administrador). As demais seguem WRITE_PERMS. */
export const DELETE_PERMS = {
  quotes: ['quote.delete'],
  orders: ['order.delete']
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

  // I-08: número de orçamento/pedido não pode repetir. O app escolhe o
  // número no navegador; aqui o servidor recusa o repetido em vez de deixar
  // dois documentos com o mesmo número.
  if ((col === 'quotes' || col === 'orders') && data.number != null) {
    const dup = await env.DB.prepare(
      "SELECT id FROM docs WHERE col = ?1 AND id <> ?2 AND json_extract(data, '$.number') = ?3 LIMIT 1"
    ).bind(col, id, String(data.number)).first();
    if (dup) return fail(409, 'NUMBER_TAKEN', `O número ${data.number} acabou de ser usado em outra tela. Tente de novo: o sistema usa o próximo número livre.`);
  }

  // O contador nunca volta: vale o maior valor entre o que está no banco e o
  // que chegou (duas abas abertas não fazem o contador regredir).
  if (col === 'counters') {
    const atual = await getDoc(env, 'counters', id);
    if (atual) data = mergeCounters(atual, data);
  }

  await env.DB.prepare(
    'INSERT INTO docs (col, id, data, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4, ?5) ' +
    'ON CONFLICT (col, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by'
  ).bind(col, id, JSON.stringify(data), now, me.userId).run();
  return json(200, { ok: true });
}

export function mergeCounters(atual, novo) {
  const out = Object.assign({}, novo);
  for (const kind of ['quote', 'order']) {
    const a = (atual && typeof atual[kind] === 'object' && atual[kind]) || {};
    const n = (novo && typeof novo[kind] === 'object' && novo[kind]) || {};
    const m = Object.assign({}, a, n);
    for (const ano of Object.keys(a)) {
      if (Number.isInteger(a[ano]) && (!Number.isInteger(n[ano]) || a[ano] > n[ano])) m[ano] = a[ano];
    }
    out[kind] = m;
  }
  return out;
}

async function deleteDoc(env, me, col, id) {
  if (col === 'audit') return fail(403, 'AUDIT_APPEND_ONLY', 'Auditoria não pode ser apagada.');
  const podeApagar = DELETE_PERMS[col] ? DELETE_PERMS[col].some((p) => Rbac.can(me.role, p)) : canWrite(me.role, col);
  if (!podeApagar) return fail(403, 'PERMISSION_DENIED', `A função "${me.role}" não pode apagar em "${col}".`);
  await env.DB.prepare('DELETE FROM docs WHERE col = ?1 AND id = ?2').bind(col, id).run();
  return json(200, { ok: true });
}

/* ---------------- pessoas (proprietário) ---------------- */

/* Registro de auditoria feito pelo PRÓPRIO servidor (mesmo formato do app,
 * para aparecer na tela de Auditoria). Usado nas ações que só existem na API. */
function auditStmt(env, me, action, entityId, summary) {
  const now = new Date().toISOString();
  const id = 'a_' + Date.now().toString(36) + [...crypto.getRandomValues(new Uint8Array(4))].map((x) => x.toString(16).padStart(2, '0')).join('');
  const rec = {
    id, organizationId: Seed.ORG_ID, at: now, actorId: me.userId, actorRole: me.role,
    action, entity: 'membership', entityId, summary, extra: null, serverAt: now
  };
  return env.DB.prepare('INSERT INTO audit_log (id, data, actor, at) VALUES (?1, ?2, ?3, ?4)').bind(id, JSON.stringify(rec), me.userId, now);
}

async function listPeople(env) {
  const r = await env.DB.prepare(
    'SELECT user_id, name, is_owner, created_at, revoked_at, last_used_at FROM access_keys ORDER BY created_at'
  ).all();
  const mem = await env.DB.prepare("SELECT id, data FROM docs WHERE col = 'memberships'").all();
  const roles = new Map();
  for (const m of mem.results) { try { roles.set(m.id, JSON.parse(m.data).role || null); } catch (e) { /* documento ruim: sem função */ } }
  const byUser = new Map();
  for (const k of r.results) {
    const p = byUser.get(k.user_id) || { userId: k.user_id, name: k.name, isOwner: !!k.is_owner, createdAt: k.created_at, active: false, lastUsedAt: null, linkCreatedAt: null };
    if (!k.revoked_at) { p.active = true; p.linkCreatedAt = k.created_at; }
    if (k.last_used_at && (!p.lastUsedAt || k.last_used_at > p.lastUsedAt)) p.lastUsedAt = k.last_used_at;
    p.name = k.name;
    byUser.set(k.user_id, p);
  }
  // mesma regra de roleOf, sem uma consulta por pessoa
  for (const p of byUser.values()) {
    let role = roles.get(p.userId) || null;
    if (p.isOwner) role = 'owner';
    else if (role === 'owner') role = 'admin';
    else if (!role || !Rbac.ROLES[role]) role = 'customer';
    p.role = role;
  }
  return [...byUser.values()];
}

async function createPerson(env, me, req) {
  let body;
  try { body = await req.json(); } catch (e) { return fail(400, 'BAD_JSON', 'Corpo não é JSON válido.'); }
  const name = String((body && body.name) || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80);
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
      .bind('memberships', userId, JSON.stringify(membership), now, me.userId),
    auditStmt(env, me, 'member.access.create', userId, `Acesso criado para ${name} (${role})`)
  ]);
  return json(201, { userId, name, role, code, membership });
}

async function personKeys(env, userId) {
  return (await env.DB.prepare('SELECT name, is_owner FROM access_keys WHERE user_id = ?1 ORDER BY created_at DESC').bind(userId).all()).results;
}

async function revokePerson(env, me, userId) {
  if (userId === me.userId) return fail(409, 'SELF_REVOKE', 'Você não pode tirar o seu próprio acesso.');
  const keys = await personKeys(env, userId);
  if (!keys.length) return fail(404, 'NO_PERSON', 'Pessoa não encontrada.');
  if (keys.some((k) => k.is_owner)) return fail(409, 'OWNER_REVOKE', 'O acesso do proprietário não pode ser desativado.');
  const [r] = await env.DB.batch([
    env.DB.prepare('UPDATE access_keys SET revoked_at = ?1 WHERE user_id = ?2 AND revoked_at IS NULL AND is_owner = 0')
      .bind(new Date().toISOString(), userId),
    auditStmt(env, me, 'member.access.revoke', userId, `Acesso desativado: ${keys[0].name}`)
  ]);
  return json(200, { ok: true, revoked: r.meta.changes || 0 });
}

/* Celular perdido ou link vazado: o link antigo para de funcionar na hora e
 * a pessoa recebe outro. Mesma pessoa (mesmo id), então função e histórico
 * da auditoria continuam valendo. Também reativa quem estava desativado. */
async function newLinkForPerson(env, me, userId) {
  if (userId === me.userId) return fail(409, 'SELF_ROTATE', 'O link do proprietário é trocado pelo script de instalação.');
  const keys = await personKeys(env, userId);
  if (!keys.length) return fail(404, 'NO_PERSON', 'Pessoa não encontrada.');
  if (keys.some((k) => k.is_owner)) return fail(409, 'OWNER_ROTATE', 'O link do proprietário é trocado pelo script de instalação.');
  const code = newAccessCode();
  const now = new Date().toISOString();
  const name = keys[0].name;
  await env.DB.batch([
    env.DB.prepare('UPDATE access_keys SET revoked_at = ?1 WHERE user_id = ?2 AND revoked_at IS NULL').bind(now, userId),
    env.DB.prepare('INSERT INTO access_keys (key_hash, user_id, name, is_owner, created_at, created_by) VALUES (?1, ?2, ?3, 0, ?4, ?5)')
      .bind(await sha256Hex(code), userId, name, now, me.userId),
    auditStmt(env, me, 'member.access.rotate', userId, `Novo link de acesso para ${name}; o anterior foi desativado`)
  ]);
  return json(200, { userId, name, code });
}

/* ---------------- pedidos do site (orçamentador do cliente) ---------------- */
const DN1_CAMPOS = 12;
const LIMITE_POR_HORA = 10;     // por origem
const LIMITE_POR_DIA = 300;     // no total

/* Mesma soma de verificação do app (75-cliente.js / 70-orcamentador-gestor.js). */
export function somaDN1(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return ('0000000' + h.toString(16)).slice(-8);
}

/* Confere formato e soma. Devolve os campos ou null. */
export function lerDN1(code) {
  if (typeof code !== 'string' || code.length > 1000 || /[\r\n]/.test(code)) return null;
  const partes = code.trim().split('|');
  // 12 campos; 13 quando o cliente pede a visita técnica (último = '1')
  if ((partes.length !== DN1_CAMPOS + 2 && partes.length !== DN1_CAMPOS + 3) || partes[0] !== 'DN1') return null;
  if (partes.length === DN1_CAMPOS + 3 && partes[DN1_CAMPOS + 1] !== '1') return null;
  const crc = partes.pop();
  partes.shift();
  if (!/^[0-9a-f]{8}$/.test(crc) || somaDN1(partes.join('|')) !== crc) return null;
  if (!partes[0] || !ID_RE.test(partes[0])) return null; // serviço
  const des = (t) => String(t || '').replace(/%7C/gi, '|').replace(/%25/g, '%');
  return { svc: partes[0], nome: des(partes[9]).slice(0, 60) };
}

async function receberPedidoSite(env, req) {
  let body;
  try { body = await req.json(); } catch (e) { return fail(400, 'BAD_JSON', 'Corpo não é JSON válido.'); }
  const code = String((body && body.codigo) || '').trim();
  const d = lerDN1(code);
  if (!d) return fail(400, 'BAD_CODE', 'Código do pedido inválido.');

  const agora = new Date();
  const ip = req.headers.get('cf-connecting-ip') || 'local';
  const bucket = (await sha256Hex('dn-rate|' + ip)).slice(0, 24) + '|' + agora.toISOString().slice(0, 13);
  const r = await env.DB.prepare(
    'INSERT INTO site_rate (bucket, n) VALUES (?1, 1) ON CONFLICT (bucket) DO UPDATE SET n = n + 1 RETURNING n'
  ).bind(bucket).first();
  if (r && r.n > LIMITE_POR_HORA) return fail(429, 'RATE_LIMIT', 'Muitos envios. Tente mais tarde ou chame no WhatsApp.');
  const hoje = agora.toISOString().slice(0, 10);
  const dia = await env.DB.prepare('SELECT COUNT(*) AS n FROM site_orders WHERE created_at >= ?1').bind(hoje).first();
  if (dia && dia.n >= LIMITE_POR_DIA) return fail(429, 'RATE_LIMIT', 'Limite diário atingido. Chame no WhatsApp.');

  const id = 'ps_' + [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, '0')).join('');
  const ins = await env.DB.prepare(
    'INSERT INTO site_orders (id, code, name, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (code) DO NOTHING'
  ).bind(id, code, d.nome || 'Cliente do orçamentador', agora.toISOString()).run();
  // limpeza barata: contadores de mais de 2 dias
  if (Math.random() < 0.05) {
    await env.DB.prepare('DELETE FROM site_rate WHERE substr(bucket, 26, 10) < ?1')
      .bind(new Date(agora - 2 * 86400e3).toISOString().slice(0, 10)).run();
  }
  return json(201, { ok: true, novo: (ins.meta.changes || 0) > 0 });
}

async function listarPedidosSite(env) {
  const r = await env.DB.prepare(
    "SELECT id, code, name, created_at FROM site_orders WHERE status = 'novo' ORDER BY created_at DESC LIMIT 100"
  ).all();
  return r.results.map((x) => ({ id: x.id, codigo: x.code, nome: x.name, criadoEm: x.created_at }));
}

async function marcarPedidoSite(env, me, id, req) {
  let body;
  try { body = await req.json(); } catch (e) { return fail(400, 'BAD_JSON', 'Corpo não é JSON válido.'); }
  const status = body && body.status;
  if (status !== 'importado' && status !== 'descartado') return fail(400, 'BAD_STATUS', 'Situação inválida.');
  const quoteId = body.quoteId == null ? null : String(body.quoteId);
  if (quoteId !== null && !ID_RE.test(quoteId)) return fail(400, 'BAD_ID', 'Orçamento inválido.');
  const r = await env.DB.prepare(
    "UPDATE site_orders SET status = ?1, quote_id = ?2, handled_by = ?3, handled_at = ?4 WHERE id = ?5 AND status = 'novo'"
  ).bind(status, quoteId, me.userId, new Date().toISOString(), id).run();
  if (!(r.meta.changes > 0)) return fail(409, 'ALREADY_HANDLED', 'Esse pedido já foi tratado.');
  return json(200, { ok: true });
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

  // Único ponto público de gravação: o cliente do orçamentador manda o pedido.
  if (parts[0] === 'pedidos-site' && parts.length === 1 && method === 'POST') return receberPedidoSite(env, req);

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

  if (parts[0] === 'pedidos-site') {
    if (!Rbac.can(me.role, 'quote.create')) return fail(403, 'PERMISSION_DENIED', 'Sua função não monta orçamentos.');
    if (parts.length === 1 && method === 'GET') return json(200, await listarPedidosSite(env));
    if (parts.length === 3 && parts[2] === 'status' && method === 'POST') return marcarPedidoSite(env, me, parts[1], req);
  }

  if (parts[0] === 'publicar-precos' && parts.length === 1 && method === 'POST') {
    if (!Rbac.can(me.role, 'price_rule.manage')) return fail(403, 'PERMISSION_DENIED', 'Sua função não publica preços.');
    return publicarPrecos(env, me);
  }

  if (parts[0] === 'people') {
    if (!Rbac.can(me.role, 'member.manage')) return fail(403, 'PERMISSION_DENIED', 'Só o proprietário gerencia acessos.');
    if (parts.length === 1 && method === 'GET') return json(200, await listPeople(env));
    if (parts.length === 1 && method === 'POST') return createPerson(env, me, req);
    if (parts.length === 3 && parts[2] === 'revoke' && method === 'POST') return revokePerson(env, me, parts[1]);
    if (parts.length === 3 && parts[2] === 'novo-link' && method === 'POST') return newLinkForPerson(env, me, parts[1]);
  }

  return fail(404, 'NOT_FOUND', 'Rota inexistente.');
}

/* ---------------- tabela do cliente (precos-publicos.json) ---------------- */

/* Mesma escolha do app (Store.activeRule): a ativa de maior versão; sem
 * nenhuma ativa, a de maior versão. */
export function regraAtiva(rules) {
  let lista = rules.filter((r) => r.status === 'active');
  if (!lista.length) lista = rules.slice();
  lista.sort((a, b) => (b.version || 0) - (a.version || 0));
  return lista[0] || null;
}

/* O navegador não manda a tabela: o servidor monta com os dados do banco,
 * pela mesma função do app. Assim ninguém publica custo nem preço inventado. */
async function publicarPrecos(env, me) {
  const regra = regraAtiva((await listCol(env, 'rules')).map((x) => x.data));
  if (!regra) return fail(409, 'NO_RULE', 'Sem tabela de preços ativa. Sem ela não há o que publicar.');
  const servicos = (await listCol(env, 'products')).map((x) => x.data);
  const org = await getDoc(env, 'org', 'profile');
  const v = Publico.construir(regra, servicos, org);
  if (!v || !v.tabela.services.length) return fail(409, 'NOTHING_TO_PUBLISH', 'Nenhum serviço com preço para o cliente pedir. Confira os preços antes de publicar.');
  const now = new Date().toISOString();
  const tabela = Object.assign({}, v.tabela, { publishedAt: now });
  await env.DB.batch([
    env.DB.prepare('INSERT INTO public_prices (id, data, fingerprint, published_at, published_by) VALUES (?1, ?2, ?3, ?4, ?5) ' +
      'ON CONFLICT (id) DO UPDATE SET data = excluded.data, fingerprint = excluded.fingerprint, published_at = excluded.published_at, published_by = excluded.published_by')
      .bind('atual', JSON.stringify(tabela), tabela.fingerprint, now, me.userId),
    auditStmt(env, me, 'public_prices.publish', 'precos-publicos',
      `Preços publicados para o cliente: ${tabela.services.length} serviço(s), tabela v${regra.version || '?'} (impressão ${tabela.fingerprint})`)
  ]);
  return json(200, { ok: true, servicos: tabela.services.length, fingerprint: tabela.fingerprint, escondidos: v.escondidos, foraDoAr: v.foraDoAr });
}

async function servirPrecos(env, req) {
  const r = await env.DB.prepare("SELECT data FROM public_prices WHERE id = 'atual'").first();
  if (!r) return env.ASSETS.fetch(req); // nunca publicado aqui: vale o arquivo que veio com o app
  return new Response(r.data, {
    headers: {
      'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer'
    }
  });
}

/* ---------------- rotina diária ---------------- */
const DIAS_RETENCAO_PEDIDOS = 90;

/* Dados pessoais do público (nome e telefone no código DN1) não ficam para
 * sempre: o pedido já tratado vira orçamento (que tem o próprio cadastro) ou
 * foi descartado. Pedido ainda "novo" nunca é apagado aqui. */
export async function limparAntigos(env, agora = new Date()) {
  const limite = new Date(agora - DIAS_RETENCAO_PEDIDOS * 86400e3).toISOString();
  const [ped, rate] = await env.DB.batch([
    env.DB.prepare("DELETE FROM site_orders WHERE status <> 'novo' AND handled_at IS NOT NULL AND handled_at < ?1").bind(limite),
    env.DB.prepare('DELETE FROM site_rate WHERE substr(bucket, 26, 10) < ?1').bind(new Date(agora - 2 * 86400e3).toISOString().slice(0, 10))
  ]);
  const r = { pedidosApagados: ped.meta.changes || 0, contadoresApagados: rate.meta.changes || 0 };
  console.log('limpeza_diaria', JSON.stringify(r));
  return r;
}

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(limparAntigos(env, new Date(controller.scheduledTime)));
  },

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
    if (url.pathname === '/precos-publicos.json' && req.method === 'GET') {
      try { return await servirPrecos(env, req); }
      catch (e) { console.error('precos_error', e && e.stack || e); return env.ASSETS.fetch(req); }
    }
    return env.ASSETS.fetch(req);
  }
};
