// Testes da versão Cloudflare: o app REAL (dist-cf) no Chromium falando
// com o Worker REAL (workerd local) e um banco D1 local novo.
// Diferente dos testes com dublê, aqui a gravação é de verdade: recarregar
// a página e ver o dado de volta prova a persistência.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { startWorker } from './harness.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const Seed = require('../../src/core/seed.js');

let w, browser;
before(async () => { w = await startWorker(); browser = await chromium.launch(); await semear(); });
after(async () => { await browser?.close(); await w?.close(); });

/* chamada direta à API, como faria um navegador adulterado (sem a interface) */
async function api(code, method, path, body) {
  const r = await fetch(w.url + '/api/' + path, {
    method, headers: { cookie: 'dn_s=' + code, 'x-dn': '1', 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: r.status, body: await r.json() };
}

async function semear() {
  const rule = JSON.parse(JSON.stringify(Seed.priceRuleV1));
  rule.models.perfurado.priceM2Cents = 12000;
  rule.travel.zones.diadema.valueCents = 1000;
  const docs = { 'org/profile': Seed.organization, 'rules/rule_v1': rule };
  for (const p of Seed.products) docs['products/' + p.id] = p;
  // catálogo real: os serviços do arquivo de preços publicado
  const pub = JSON.parse(readFileSync(new URL('../../public/precos-publicos.json', import.meta.url), 'utf8'));
  for (const sv of pub.services) docs['products/' + sv.id] = Object.assign({ organizationId: 'org_dn', status: 'active', costCents: 0, minBillableMm2: 0 }, sv);
  for (const [p, d] of Object.entries(docs)) {
    const r = await api(w.ownerCode, 'PUT', 'doc/' + p, d);
    assert.equal(r.status, 200, p + ': ' + JSON.stringify(r.body));
  }
}

async function abrir(hash = '', viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const erros = [];
  page.on('pageerror', (e) => erros.push(String(e)));
  await page.goto(w.url + '/' + hash);
  return { ctx, page, erros };
}
const pronto = (page) => page.waitForFunction(() => window.Store && window.Store.state.ready);


/* Cliente monta o pedido no orçamentador público; devolve a página aberta no último passo. */
async function montarNoPublico(nome, fone) {
  const pub = await abrir('', { width: 390, height: 844 });
  const p = pub.page;
  await p.waitForSelector('[data-cli="servico"]');
  await p.locator('[data-cli="servico"]', { hasText: 'Adesivo perfurado' }).first().click();
  for (let i = 0; i < 6 && !/tamanho/.test(await p.locator('.cli-h1').innerText()); i++) await p.click('[data-cli="proximo"]');
  await p.fill('[data-cli-campo="larguraCm"]', '100');
  await p.fill('[data-cli-campo="alturaCm"]', '50');
  for (let i = 0; i < 6 && !/Onde e quando/.test(await p.locator('.cli-h1').innerText()); i++) await p.click('[data-cli="proximo"]');
  await p.selectOption('#cli-zona', 'diadema');
  await p.fill('#cli-data', await p.getAttribute('#cli-data', 'min'));
  await p.dispatchEvent('#cli-data', 'change');
  for (let i = 0; i < 8 && !/Quase lá/.test(await p.locator('.cli-h1').innerText()); i++) await p.click('[data-cli="proximo"]');
  await p.fill('#cli-nome', nome);
  await p.dispatchEvent('#cli-nome', 'input');
  const f = p.locator('#cli-fone');
  if (await f.count()) { await f.fill(fone); await p.dispatchEvent('#cli-fone', 'input'); }
  const href = await p.getAttribute('[data-cli-enviar]', 'href');
  const codigo = decodeURIComponent(href.split('?text=')[1]).split('\n').find((l) => l.trim().startsWith('DN1|')).trim();
  return Object.assign(pub, { codigo, href });
}

/* Cliente toca em "Enviar pelo WhatsApp" (o WhatsApp é interceptado no teste). */
async function enviarPeloWhats(pub) {
  await pub.ctx.route('https://wa.me/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'whatsapp' }));
  const resp = pub.page.waitForResponse((r) => r.url().endsWith('/api/pedidos-site') && r.request().method() === 'POST');
  const popup = pub.ctx.waitForEvent('page', { timeout: 3000 }).catch(() => null);
  await pub.page.click('[data-cli-enviar]');
  const r = await resp;
  const pg = await popup;
  const abriuWhats = (pg && pg.url().startsWith('https://wa.me/')) || pub.page.url().startsWith('https://wa.me/');
  return { status: r.status(), abriuWhats };
}

function somaDN1(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; }
  return ('0000000' + h.toString(16)).slice(-8);
}
function codigoDN1(nome) {
  const corpo = ['s_mx9b40mnmvmdt', '', '', '', 1, 'diadema', '', 18000, 'b6abef39', nome, '11900000000', ''].join('|');
  return 'DN1|' + corpo + '|' + somaDN1(corpo);
}

test('sem sessão: a raiz abre o orçamentador do cliente (público)', async () => {
  const { ctx, page, erros } = await abrir('', { width: 390, height: 844 });
  await page.waitForSelector('.cli-h1');
  assert.equal(await page.locator('.cli-h1').innerText(), 'O que você precisa?');
  assert.equal(await page.locator('[data-cli="servico"]').count(), 3);
  assert.deepEqual(erros, []);
  await ctx.close();
});

test('link inválido: avisa e continua no público, sem sessão', async () => {
  const { ctx, page } = await abrir('#acesso=' + 'x'.repeat(43));
  await page.locator('[role="alert"]', { hasText: 'não funcionou' }).waitFor();
  assert.equal((await api('x'.repeat(43), 'GET', 'me')).status, 401);
  await ctx.close();
});

test('proprietário: entra pelo link, o código sai da barra de endereço e a sessão fica em cookie HttpOnly', async () => {
  const { ctx, page, erros } = await abrir('#acesso=' + w.ownerCode);
  await pronto(page);
  assert.equal(await page.evaluate(() => Store.state.role), 'owner');
  assert.equal(await page.evaluate(() => Store.state.persistent), true);
  assert.doesNotMatch(await page.evaluate(() => location.href), /acesso=/);
  assert.equal(await page.evaluate(() => document.cookie.includes('dn_s')), false, 'cookie não pode ser legível por script');
  const c = (await ctx.cookies()).find((x) => x.name === 'dn_s');
  assert.ok(c && c.httpOnly && c.sameSite === 'Strict');
  assert.ok(await page.evaluate(() => Store.state.products.length) >= Seed.products.length);
  assert.deepEqual(erros, []);
  await ctx.close();
});

test('persistência real: o que o proprietário grava continua lá depois de recarregar', async () => {
  const { ctx, page } = await abrir('#acesso=' + w.ownerCode);
  await pronto(page);
  await page.evaluate(() => Store.saveEntity('customer', { id: 'c_persist', name: 'Cliente Persistente', kind: 'pf', phone: '11900001111' }, true));
  await page.reload();
  await pronto(page);
  const c = await page.evaluate(() => Store.customerById('c_persist'));
  assert.equal(c && c.name, 'Cliente Persistente');
  assert.ok(c.updatedBy && c.updatedBy.startsWith('u_owner_'));
  await ctx.close();
});

test('fluxo completo: pedido do site importado pelo gestor vira cliente e orçamento gravados no banco', async () => {
  // 1) cliente monta o pedido no orçamentador público
  const pub = await abrir('', { width: 390, height: 844 });
  await pub.page.waitForSelector('[data-cli="servico"]');
  await pub.page.locator('[data-cli="servico"]', { hasText: 'Adesivo perfurado' }).first().click();
  for (let i = 0; i < 6 && !/tamanho/.test(await pub.page.locator('.cli-h1').innerText()); i++) await pub.page.click('[data-cli="proximo"]');
  await pub.page.fill('[data-cli-campo="larguraCm"]', '100');
  await pub.page.fill('[data-cli-campo="alturaCm"]', '50');
  for (let i = 0; i < 6 && !/Onde e quando/.test(await pub.page.locator('.cli-h1').innerText()); i++) await pub.page.click('[data-cli="proximo"]');
  await pub.page.selectOption('#cli-zona', 'diadema');
  await pub.page.fill('#cli-data', await pub.page.getAttribute('#cli-data', 'min'));
  await pub.page.dispatchEvent('#cli-data', 'change');
  for (let i = 0; i < 8 && !/Quase lá/.test(await pub.page.locator('.cli-h1').innerText()); i++) await pub.page.click('[data-cli="proximo"]');
  await pub.page.fill('#cli-nome', 'Joana Teste');
  await pub.page.dispatchEvent('#cli-nome', 'input');
  const fone = pub.page.locator('#cli-fone');
  if (await fone.count()) { await fone.fill('11987654321'); await pub.page.dispatchEvent('#cli-fone', 'input'); }
  const href = await pub.page.getAttribute('[data-cli-enviar]', 'href');
  const codigo = decodeURIComponent(href.split('?text=')[1]).split('\n').find((l) => l.trim().startsWith('DN1|')).trim();
  await pub.ctx.close();

  // 2) proprietário importa no gestor
  const { ctx, page, erros } = await abrir('#acesso=' + w.ownerCode);
  await pronto(page);
  await page.evaluate(() => { location.hash = '#/settings/publico'; });
  await page.fill('[data-pb-cod]', codigo);
  await page.click('[data-act="pb-importar"]');
  await page.locator('[data-yes]').last().click();
  await page.waitForFunction(() => location.hash.startsWith('#/quotes/'));
  const quoteId = await page.evaluate(() => location.hash.split('/')[2]);

  // 3) recarrega: tudo veio do banco
  await page.reload();
  await pronto(page);
  const r = await page.evaluate((id) => {
    const q = Store.quoteById(id);
    const c = q && Store.customerById(q.customerId);
    return { temQuote: !!q, numero: q && q.number, cliente: c && c.name };
  }, quoteId);
  assert.equal(r.temQuote, true);
  assert.match(r.numero, /^ORC-\d{4}-\d{4}$/);
  assert.equal(r.cliente, 'Joana Teste');
  const aud = await api(w.ownerCode, 'GET', 'col/audit');
  assert.ok(aud.body.length > 0, 'auditoria vazia');
  assert.ok(aud.body.every((a) => a.data.actorId && a.data.serverAt), 'auditoria sem autor/carimbo do servidor');
  assert.deepEqual(erros, []);
  await ctx.close();
});

test('equipe: o proprietário cria um acesso de Comercial; o servidor barra o que a função não pode, mesmo sem a interface', async () => {
  const dono = await abrir('#acesso=' + w.ownerCode);
  await pronto(dono.page);
  const novo = await dono.page.evaluate(() => window.dnPlataforma.criarAcesso('Vendedora Teste', 'sales'));
  assert.equal(novo.role, 'sales');
  assert.ok(novo.code && novo.code.length >= 40);
  await dono.ctx.close();

  const { ctx, page, erros } = await abrir('#acesso=' + novo.code);
  await pronto(page);
  assert.equal(await page.evaluate(() => Store.state.role), 'sales');
  // pela interface: o próprio app recusa
  await assert.rejects(page.evaluate(() => Store.saveOrg({ name: 'x' })), /Permissão negada/);
  // contornando a interface: o SERVIDOR recusa
  assert.equal((await api(novo.code, 'PUT', 'doc/rules/rule_hack', { id: 'rule_hack', status: 'active' })).status, 403);
  assert.equal((await api(novo.code, 'PUT', 'doc/products/p_hack', { id: 'p_hack' })).status, 403);
  assert.equal((await api(novo.code, 'PUT', 'doc/memberships/' + novo.userId, { id: novo.userId, role: 'admin' })).status, 403);
  assert.equal((await api(novo.code, 'GET', 'people')).status, 403);
  // o que a função pode: cliente
  assert.equal((await api(novo.code, 'PUT', 'doc/customers/c_venda', { id: 'c_venda', name: 'Da venda' })).status, 200);
  // auditoria: autor forjado é trocado pelo autenticado; alterar e apagar são recusados
  await api(novo.code, 'PUT', 'doc/audit/a_teste', { id: 'a_teste', actorId: 'u_forjado' });
  assert.equal((await api(w.ownerCode, 'GET', 'doc/audit/a_teste')).body.data.actorId, novo.userId);
  assert.equal((await api(novo.code, 'PUT', 'doc/audit/a_teste', { id: 'a_teste' })).status, 409);
  assert.equal((await api(w.ownerCode, 'DELETE', 'doc/audit/a_teste')).status, 403);
  assert.deepEqual(erros, []);
  await ctx.close();

  // revogado: perde o acesso na hora
  assert.equal((await api(w.ownerCode, 'POST', 'people/' + novo.userId + '/revoke')).status, 200);
  assert.equal((await api(novo.code, 'GET', 'me')).status, 401);
});

test('proteções da API: sem cabeçalho próprio a gravação é recusada; caminhos inválidos também', async () => {
  const semHeader = await fetch(w.url + '/api/doc/customers/c_x', { method: 'PUT', headers: { cookie: 'dn_s=' + w.ownerCode }, body: '{}' });
  assert.equal(semHeader.status, 403);
  assert.equal((await api(w.ownerCode, 'GET', 'col/segredos')).status, 404);
  assert.equal((await api(w.ownerCode, 'PUT', 'doc/customers/' + encodeURIComponent('../x'), {})).status, 400);
  assert.equal((await api(w.ownerCode, 'PUT', 'doc/customers/c_arr', [1, 2])).status, 400);
  assert.equal((await api(w.ownerCode, 'GET', 'doc/customers/%E0%A4%A')).status, 400);
  assert.equal((await api(w.ownerCode, 'PUT', 'doc/memberships/u_owner_x', { role: 'superuser' })).status, 400);
});

test('proprietário não pode ser rebaixado nem revogado pela API', async () => {
  const me = (await api(w.ownerCode, 'GET', 'me')).body;
  assert.equal((await api(w.ownerCode, 'PUT', 'doc/memberships/' + me.userId, { id: me.userId, role: 'sales' })).status, 409);
  assert.equal((await api(w.ownerCode, 'POST', 'people/' + me.userId + '/revoke')).status, 409);
  assert.equal((await api(w.ownerCode, 'GET', 'me')).body.role, 'owner');
});

/* ------------------------- pedidos do site ------------------------- */

test('pedido do site: o cliente envia pelo WhatsApp e o pedido também chega ao gestor, que monta o orçamento', async () => {
  const pub = await montarNoPublico('Carlos Site', '11955554444');
  const env = await enviarPeloWhats(pub);
  assert.equal(env.status, 201);
  assert.ok(env.abriuWhats, 'o WhatsApp tem que continuar abrindo');
  assert.deepEqual(pub.erros, []);
  await pub.ctx.close();

  const { ctx, page, erros } = await abrir('#acesso=' + w.ownerCode);
  await pronto(page);
  const abrirBtn = page.locator('[data-ps-abrir]');
  await abrirBtn.waitFor();
  assert.match(await abrirBtn.innerText(), /Pedidos do site \(\d+\)/);
  await abrirBtn.click();
  const item = page.locator('[data-ps-item]', { hasText: 'Carlos Site' });
  await item.waitFor();
  assert.match(await item.innerText(), /Adesivo perfurado|perfurado/i);
  assert.match(await item.innerText(), /100 x 50 cm/);
  await item.locator('[data-ps-montar]').click();
  await page.locator('.sheet [data-yes], [role="dialog"] [data-yes]').last().click();   // "Montar" (confirmação que já existia)
  await page.waitForFunction(() => location.hash.startsWith('#/quotes/'));
  const quoteId = await page.evaluate(() => location.hash.split('/')[2]);
  await page.waitForFunction(() => !window.dnPedidosSite.lista().some((p) => p.nome === 'Carlos Site'));

  await page.reload();
  await pronto(page);
  const r = await page.evaluate((id) => { const q = Store.quoteById(id); const c = q && Store.customerById(q.customerId); return c && c.name; }, quoteId);
  assert.equal(r, 'Carlos Site');
  const pend = (await api(w.ownerCode, 'GET', 'pedidos-site')).body;
  assert.equal(pend.some((p) => p.nome === 'Carlos Site'), false, 'pedido montado não pode voltar para a lista');
  assert.deepEqual(erros, []);
  await ctx.close();
});

test('pedido do site: descartar tira da lista sem criar orçamento', async () => {
  assert.equal((await fetch(w.url + '/api/pedidos-site', { method: 'POST', headers: { 'x-dn': '1', 'content-type': 'application/json' },
    body: JSON.stringify({ codigo: codigoDN1('Pedido Teste Descarte') }) })).status, 201);
  const { ctx, page } = await abrir('#acesso=' + w.ownerCode);
  await pronto(page);
  const antes = await page.evaluate(() => Store.state.quotes.length);
  await page.locator('[data-ps-abrir]').click();
  const item = page.locator('[data-ps-item]', { hasText: 'Pedido Teste Descarte' });
  await item.locator('[data-ps-descartar]').click();
  await page.locator('.sheet [data-yes], [role="dialog"] [data-yes]').last().click();
  await item.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => Store.state.quotes.length), antes);
  assert.equal((await api(w.ownerCode, 'GET', 'pedidos-site')).body.some((p) => p.nome === 'Pedido Teste Descarte'), false);
  await ctx.close();
});

test('pedido do site: a API confere o código, ignora repetido, exige função para listar e limita abuso', async () => {
  const pub = (b) => fetch(w.url + '/api/pedidos-site', { method: 'POST', headers: { 'x-dn': '1', 'content-type': 'application/json' }, body: JSON.stringify(b) });
  assert.equal((await pub({ codigo: 'qualquer coisa' })).status, 400);
  const bom = codigoDN1('Repetido');
  assert.equal((await pub({ codigo: bom.replace('Repetido', 'Alterado') })).status, 400, 'código adulterado tem que ser recusado');
  const r1 = await (await pub({ codigo: bom })).json();
  const r2 = await (await pub({ codigo: bom })).json();
  assert.equal(r1.novo, true);
  assert.equal(r2.novo, false);
  // sem sessão não lista
  assert.equal((await fetch(w.url + '/api/pedidos-site')).status, 401);
  // Produção não monta orçamento: não vê a lista
  const prod = (await api(w.ownerCode, 'POST', 'people', { name: 'Produção Teste', role: 'production' })).body;
  assert.equal((await api(prod.code, 'GET', 'pedidos-site')).status, 403);
  // marcar duas vezes: a segunda é recusada
  const lista = (await api(w.ownerCode, 'GET', 'pedidos-site')).body;
  const rep = lista.find((p) => p.nome === 'Repetido');
  assert.equal((await api(w.ownerCode, 'POST', 'pedidos-site/' + rep.id + '/status', { status: 'descartado' })).status, 200);
  assert.equal((await api(w.ownerCode, 'POST', 'pedidos-site/' + rep.id + '/status', { status: 'importado' })).status, 409);
  // limite por origem e hora
  let viu429 = false;
  for (let i = 0; i < 15 && !viu429; i++) viu429 = (await pub({ codigo: codigoDN1('Abuso ' + i) })).status === 429;
  assert.ok(viu429, 'sem limite de envios');
});
