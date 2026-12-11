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
  for (let i = 0; i < 8 && !/orçamento/.test(await p.locator('.cli-h1').innerText()); i++) await p.click('[data-cli="proximo"]');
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
  for (let i = 0; i < 8 && !/orçamento/.test(await pub.page.locator('.cli-h1').innerText()); i++) await pub.page.click('[data-cli="proximo"]');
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
  // excluir orçamento/pedido é só do proprietário e do administrador, mesmo para quem grava orçamento
  assert.equal((await api(novo.code, 'PUT', 'doc/quotes/q_venda', { id: 'q_venda', status: 'draft', items: [] })).status, 200);
  assert.equal((await api(novo.code, 'DELETE', 'doc/quotes/q_venda')).status, 403);
  assert.equal((await api(novo.code, 'DELETE', 'doc/orders/o_qualquer')).status, 403);
  assert.equal((await api(w.ownerCode, 'DELETE', 'doc/quotes/q_venda')).status, 200);
  assert.equal((await api(w.ownerCode, 'GET', 'doc/quotes/q_venda')).body.exists, false);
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
  // cliente que pediu visita técnica: campo extra '1' (13 campos); outro valor no campo extra é recusado
  const comVisita = (marca) => {
    const corpo = ['s_mx9b40mnmvmdt', '', '', '', 1, 'diadema', '', 22000, 'b6abef39', 'Com Visita ' + marca, '', '', marca].join('|');
    return 'DN1|' + corpo + '|' + somaDN1(corpo);
  };
  assert.equal((await pub({ codigo: comVisita('1') })).status, 201);
  assert.equal((await pub({ codigo: comVisita('x') })).status, 400);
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

/* ------------------------- acessos da equipe (tela) ------------------------- */

test('equipe (tela): o proprietário cria um acesso, a pessoa entra pelo link; link novo derruba o antigo; desativar tira o acesso', async () => {
  const { ctx, page, erros } = await abrir('#acesso=' + w.ownerCode, { width: 390, height: 844 });
  await pronto(page);
  await page.evaluate(() => { location.hash = '#/settings/team'; });
  const sec = page.locator('[data-cfe]');
  await sec.waitFor();
  assert.match(await page.locator('#main').innerText(), /O servidor confere a função em toda gravação/);
  assert.doesNotMatch(await page.locator('#main').innerText(), /isolamento de verdade exige o backend/);
  await page.locator('[data-cfe-pessoa]').first().waitFor();

  // validação: nome vazio não cria
  await page.click('[data-cfe-novo]');
  await page.click('[data-cfe-criar]');
  assert.match(await page.locator('.sheet').innerText(), /Informe o nome/);
  await page.fill('#cfe-nome', 'Paula Produção');
  await page.selectOption('#cfe-funcao', 'production');
  await page.click('[data-cfe-criar]');
  const campo = page.locator('[data-cfe-link]');
  await campo.waitFor();
  const link1 = await campo.inputValue();
  assert.match(link1, /\/#acesso=[A-Za-z0-9_-]{40,}$/);
  assert.match(await page.getAttribute('[data-cfe-whats]', 'href'), /^https:\/\/wa\.me\/\?text=/);
  await page.click('.sheet [data-sheet-close]:not(.x)');
  const card = page.locator('[data-cfe-pessoa]', { hasText: 'Paula Produção' });
  await card.waitFor();
  assert.match(await card.innerText(), /Produção/);
  assert.match(await card.innerText(), /Ativo/);
  // a lista de funções do app já mostra a pessoa, sem recarregar
  assert.equal(await page.evaluate(() => Object.values(Store.state.memberships).some((m) => m.role === 'production')), true);
  const sem = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  assert.ok(sem, 'sem rolagem horizontal no celular');

  const code1 = link1.split('acesso=')[1];
  assert.equal((await api(code1, 'GET', 'me')).body.role, 'production');

  // link novo: o antigo para na hora
  await card.locator('[data-cfe-novolink]').click();
  await page.locator('.sheet [data-yes]').last().click();
  await page.locator('[data-cfe-link]').waitFor();
  const code2 = (await page.locator('[data-cfe-link]').inputValue()).split('acesso=')[1];
  assert.notEqual(code2, code1);
  await page.click('.sheet [data-sheet-close]:not(.x)');
  assert.equal((await api(code1, 'GET', 'me')).status, 401);
  assert.equal((await api(code2, 'GET', 'me')).body.role, 'production', 'mesma pessoa, mesma função');

  // desativar
  await page.locator('[data-cfe-pessoa]', { hasText: 'Paula Produção' }).locator('[data-cfe-desativar]').click();
  await page.locator('.sheet [data-yes]').last().click();
  await page.locator('[data-cfe-pessoa]', { hasText: 'Paula Produção' }).locator('text=Desativado').waitFor({ state: 'attached' });
  assert.equal((await api(code2, 'GET', 'me')).status, 401);

  // auditoria feita pelo servidor, com o autor autenticado
  const me = (await api(w.ownerCode, 'GET', 'me')).body;
  const aud = (await api(w.ownerCode, 'GET', 'col/audit')).body.map((a) => a.data).filter((a) => /^member\.access\./.test(a.action) && /Paula/.test(a.summary));
  assert.deepEqual(aud.map((a) => a.action).sort(), ['member.access.create', 'member.access.revoke', 'member.access.rotate']);
  assert.ok(aud.every((a) => a.actorId === me.userId));
  assert.deepEqual(erros, []);
  await ctx.close();
});

test('equipe (API): link novo e desativação recusam proprietário, pessoa inexistente e quem não é proprietário', async () => {
  const me = (await api(w.ownerCode, 'GET', 'me')).body;
  assert.equal((await api(w.ownerCode, 'POST', 'people/' + me.userId + '/novo-link')).status, 409);
  assert.equal((await api(w.ownerCode, 'POST', 'people/u_naoexiste/novo-link')).status, 404);
  assert.equal((await api(w.ownerCode, 'POST', 'people/u_naoexiste/revoke')).status, 404);
  const adm = (await api(w.ownerCode, 'POST', 'people', { name: 'Admin Teste', role: 'admin' })).body;
  const outro = (await api(w.ownerCode, 'POST', 'people', { name: 'Outro Teste', role: 'sales' })).body;
  assert.equal((await api(adm.code, 'POST', 'people/' + outro.userId + '/novo-link')).status, 403);
  assert.equal((await api(adm.code, 'POST', 'people/' + outro.userId + '/revoke')).status, 403);
  const lista = (await api(w.ownerCode, 'GET', 'people')).body;
  assert.equal(lista.find((p) => p.userId === adm.userId).role, 'admin');
  assert.equal(lista.find((p) => p.isOwner).role, 'owner');
  assert.equal((await api(w.ownerCode, 'POST', 'people', { name: '\u0000', role: 'sales' })).status, 400);
});

/* ------------------------- numeração (I-08) ------------------------- */

test('numeração: o servidor recusa número de orçamento/pedido repetido e o contador nunca volta', async () => {
  const q = (id, number) => api(w.ownerCode, 'PUT', 'doc/quotes/' + id, { id, number, status: 'draft' });
  assert.equal((await q('q_num_a', 'ORC-2026-0901')).status, 200);
  const dup = await q('q_num_b', 'ORC-2026-0901');
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error.code, 'NUMBER_TAKEN');
  assert.equal((await q('q_num_a', 'ORC-2026-0901')).status, 200, 'regravar o mesmo orçamento continua permitido');
  assert.equal((await api(w.ownerCode, 'PUT', 'doc/orders/o_num_a', { id: 'o_num_a', number: 'ORC-2026-0901' })).status, 200, 'pedido e orçamento são séries separadas');

  await api(w.ownerCode, 'PUT', 'doc/counters/seq_t', { id: 'seq_t', quote: { 2026: 7 }, order: { 2026: 2 } });
  await api(w.ownerCode, 'PUT', 'doc/counters/seq_t', { id: 'seq_t', quote: { 2026: 5, 2027: 1 }, order: { 2026: 3 } });
  const c = (await api(w.ownerCode, 'GET', 'doc/counters/seq_t')).body.data;
  assert.deepEqual(c.quote, { 2026: 7, 2027: 1 });
  assert.deepEqual(c.order, { 2026: 3 });
});

test('numeração: dois orçamentos novos no app (abas com estado antigo) não saem com o mesmo número', async () => {
  const a = await abrir('#acesso=' + w.ownerCode);
  await pronto(a.page);
  const b = await abrir('#acesso=' + w.ownerCode);
  await pronto(b.page);
  // cada aba escolhe o número com o estado que carregou (o caminho real do app)
  const criar = (page) => page.evaluate(async () => {
    const number = await Store.nextNumber('quote');
    const id = 'q_aba_' + Math.random().toString(36).slice(2, 8);
    try { await Store.saveEntity('quote', { id, number, status: 'draft', items: [] }, true); return { number, r: 'ok' }; }
    catch (e) { return { number, r: e.code || e.message }; }
  });
  const ra = await criar(a.page);
  const rb = await criar(b.page);
  assert.equal(ra.r, 'ok');
  assert.equal(rb.number, ra.number, 'sem o servidor, as duas abas pegariam o mesmo número');
  assert.match(rb.r, /NUMBER_TAKEN|acabou de ser usado/);
  // nova tentativa na mesma aba já sai com o número seguinte
  const rb2 = await criar(b.page);
  assert.equal(rb2.r, 'ok');
  assert.notEqual(rb2.number, ra.number);
  await a.ctx.close(); await b.ctx.close();
});

/* ------------------------- rotina diária ------------------------- */

test('rotina diária: apaga pedidos do site tratados há mais de 90 dias e mantém os novos', async () => {
  // outra origem: os testes anteriores já gastaram o limite de envios por hora da origem padrão
  const pub = (b) => fetch(w.url + '/api/pedidos-site', { method: 'POST', headers: { 'x-dn': '1', 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.90' }, body: JSON.stringify(b) });
  assert.equal((await pub({ codigo: codigoDN1('Limpeza Tratado') })).status, 201);
  assert.equal((await pub({ codigo: codigoDN1('Limpeza Novo') })).status, 201);
  const l = (await api(w.ownerCode, 'GET', 'pedidos-site')).body;
  const tratado = l.find((p) => p.nome === 'Limpeza Tratado');
  assert.equal((await api(w.ownerCode, 'POST', 'pedidos-site/' + tratado.id + '/status', { status: 'descartado' })).status, 200);

  // a limpeza roda em segundo plano (waitUntil): espera o registro dela no log
  const roda = async (dias) => {
    const antes = (w.log().match(/limpeza_diaria \{[^}]*\}/g) || []).length;
    // disparo local do cron (rota do wrangler dev; não existe em produção)
    const r = await fetch(w.url + '/cdn-cgi/local/explorer/api/local/scheduled?worker=dn-adesivos-hml', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ cron: '17 6 * * *', scheduled_time: Date.now() + dias * 86400e3 })
    });
    assert.equal((await r.json()).result.outcome, 'ok');
    for (let i = 0; i < 40; i++) {
      const todos = w.log().match(/limpeza_diaria \{[^}]*\}/g) || [];
      if (todos.length > antes) return JSON.parse(todos[todos.length - 1].slice('limpeza_diaria '.length));
      await new Promise((ok) => setTimeout(ok, 250));
    }
    throw new Error('a rotina diária não registrou execução');
  };
  assert.equal((await roda(30)).pedidosApagados, 0, 'tratado há 30 dias continua');
  assert.ok((await roda(91)).pedidosApagados >= 1, 'tratado há mais de 90 dias é apagado');
  // o pedido novo (não tratado) continua, mesmo antigo
  assert.ok((await api(w.ownerCode, 'GET', 'pedidos-site')).body.some((p) => p.nome === 'Limpeza Novo'));
});

/* ------------------------- ensaio de migração (backup) ------------------------- */

test('migração: backup no formato do artifact é restaurado pela tela; número repetido vira falha listada, o resto entra; baixar o backup funciona', async () => {
  const agora = new Date().toISOString();
  const org = 'org_dn';
  const backup = {
    format: 'dn-gestao-adesivos', backupVersion: 1, generatedAt: agora, organizationId: org,
    org: Object.assign({}, Seed.organization, { name: 'DN Migrada' }),
    counters: { id: 'seq', organizationId: org, quote: { 2026: 950 }, order: { 2026: 40 } },
    rules: [], products: [],
    customers: [
      { id: 'c_mig_1', organizationId: org, name: 'Cliente Migrado Um', phone: '11911110000' },
      { id: 'c_mig_2', organizationId: org, name: 'Cliente Migrado Dois', phone: '11922220000' }
    ],
    quotes: [
      { id: 'q_mig_1', organizationId: org, number: 'ORC-2026-0940', status: 'approved', customerId: 'c_mig_1', items: [], grandTotalCents: 15000 },
      // mesmo número de um orçamento que já existe neste banco (criado no teste de numeração)
      { id: 'q_mig_dup', organizationId: org, number: 'ORC-2026-0901', status: 'draft', customerId: 'c_mig_2', items: [] }
    ],
    orders: [{ id: 'o_mig_1', organizationId: org, number: 'PED-2026-0039', status: 'in_production', quoteId: 'q_mig_1', customerId: 'c_mig_1', items: [], grandTotalCents: 15000, paidCents: 7500 }],
    payments: [{ id: 'pay_mig_1', organizationId: org, orderId: 'o_mig_1', amountCents: 7500, method: 'pix' }],
    // funções da equipe do artifact (ids de contas Claude, que não existem aqui)
    memberships: [{ id: 'user_artifact_vendas', organizationId: org, role: 'sales' }],
    auditSnapshot: []
  };

  const { ctx, page, erros } = await abrir('#acesso=' + w.ownerCode);
  await pronto(page);
  await page.evaluate(() => { location.hash = '#/settings/app'; });
  await page.locator('[data-act="backup-pick"]').waitFor();
  const chooser = page.waitForEvent('filechooser');
  await page.click('[data-act="backup-pick"]');
  await (await chooser).setFiles({ name: 'backup-artifact.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await page.locator('.sheet [data-yes]').last().click();
  const falhas = page.locator('.sheet', { hasText: 'Restaurado com falhas' });
  await falhas.waitFor({ timeout: 30000 });
  const txt = await falhas.innerText();
  assert.match(txt, /quotes\/q_mig_dup/);
  assert.match(txt, /ORC-2026-0901/);
  assert.match(txt, /1 com falha/);

  // o resto entrou e persiste no servidor
  const doc = async (p) => (await api(w.ownerCode, 'GET', 'doc/' + p)).body;
  assert.equal((await doc('customers/c_mig_2')).data.name, 'Cliente Migrado Dois');
  assert.equal((await doc('quotes/q_mig_1')).data.number, 'ORC-2026-0940');
  assert.equal((await doc('orders/o_mig_1')).data.paidCents, 7500);
  assert.equal((await doc('payments/pay_mig_1')).exists, true);
  assert.equal((await doc('quotes/q_mig_dup')).exists, false);
  assert.equal((await doc('org/profile')).data.name, 'DN Migrada');
  const seq = (await doc('counters/seq')).data;
  assert.ok(seq.quote['2026'] >= 950 && seq.order['2026'] >= 40, 'contador do backup não pode regredir nem ser ignorado');
  // a função de quem não tem acesso aqui não dá acesso a ninguém
  assert.equal((await api(w.ownerCode, 'GET', 'people')).body.some((p) => p.userId === 'user_artifact_vendas'), false);

  // depois da migração, o próximo orçamento sai depois do maior número migrado
  await page.reload();
  await pronto(page);
  const prox = await page.evaluate(() => Store.nextNumber('quote'));
  assert.ok(Number(prox.split('-').pop()) > 950, 'próximo número ' + prox);

  // baixar o backup (adaptador de downloads da versão Cloudflare)
  await page.evaluate(() => { location.hash = '#/settings/app'; });
  await page.locator('[data-act="backup-save"]').waitFor();
  const dl = page.waitForEvent('download');
  await page.click('[data-act="backup-save"]');
  const arq = await dl;
  assert.match(arq.suggestedFilename(), /^backup-gestao-adesivos-\d{4}-\d{2}-\d{2}\.json$/);
  const conteudo = JSON.parse(readFileSync(await arq.path(), 'utf8'));
  assert.equal(conteudo.format, 'dn-gestao-adesivos');
  assert.ok(conteudo.customers.some((c) => c.id === 'c_mig_1'));
  assert.ok(conteudo.orders.some((o) => o.id === 'o_mig_1'));
  assert.deepEqual(erros, []);
  await ctx.close();
});

/* ------------------------- publicar preços e link do cliente ------------------------- */

test('preços: o proprietário publica pela tela; o servidor monta a tabela sem custo e o orçamentador do cliente passa a usar', async () => {
  // antes de publicar: vale o arquivo que veio com o app
  const antes = await (await fetch(w.url + '/precos-publicos.json')).json();
  assert.equal(antes.format, 'dn-precos-publicos');

  // muda o preço do serviço de preço fechado e publica pela tela
  const sv = (await api(w.ownerCode, 'GET', 'doc/products/s_mx9b40mnmvmdt')).body.data;
  sv.priceCents = 23000;
  sv.costCents = 9999;     // custo NUNCA pode ir para o cliente
  assert.equal((await api(w.ownerCode, 'PUT', 'doc/products/s_mx9b40mnmvmdt', sv)).status, 200);

  const { ctx, page, erros } = await abrir('#acesso=' + w.ownerCode);
  await pronto(page);
  await page.evaluate(() => { location.hash = '#/settings/publico'; });
  const bt = page.locator('[data-act="pb-publicar"]');
  await bt.waitFor();
  assert.match(await page.locator('#main').innerText(), /Publicar preços agora/);
  await bt.click();
  await page.locator('#main', { hasText: 'os mesmos preços' }).waitFor({ timeout: 15000 });

  const depois = await (await fetch(w.url + '/precos-publicos.json')).json();
  assert.ok(depois.publishedAt);
  assert.equal(depois.services.find((s) => s.id === 's_mx9b40mnmvmdt').priceCents, 23000);
  assert.doesNotMatch(JSON.stringify(depois), /costCents|9999|margin|tax/i, 'nada de custo, margem ou imposto');
  const aud = (await api(w.ownerCode, 'GET', 'col/audit')).body.map((a) => a.data).filter((a) => a.action === 'public_prices.publish');
  assert.ok(aud.length >= 1);

  // o cliente vê o preço novo
  const pub = await abrir('', { width: 390, height: 844 });
  await pub.page.waitForSelector('[data-cli="servico"]');
  assert.match(await pub.page.locator('[data-cli="servico"]', { hasText: 'perfurado no vidro' }).innerText(), /230/);
  await pub.ctx.close();
  assert.deepEqual(erros, []);
  await ctx.close();

  // quem não cria versão de tabela não publica; sem sessão, também não
  const venda = (await api(w.ownerCode, 'POST', 'people', { name: 'Venda Precos', role: 'sales' })).body;
  assert.equal((await api(venda.code, 'POST', 'publicar-precos')).status, 403);
  assert.equal((await fetch(w.url + '/api/publicar-precos', { method: 'POST', headers: { 'x-dn': '1' } })).status, 401);
});

test('link do cliente: no Painel aponta para este endereço (não para o artifact) e abre o orçamentador mesmo com sessão', async () => {
  // um link antigo do artifact salvo na empresa (veio no backup) não vale aqui
  const org = (await api(w.ownerCode, 'GET', 'doc/org/profile')).body.data;
  org.settings = Object.assign({}, org.settings, { publicLink: 'https://claude.ai/artifact/JFUTxxrm8cbuxAyCddQoPR#orcamento' });
  await api(w.ownerCode, 'PUT', 'doc/org/profile', org);

  const { ctx, page, erros } = await abrir('#acesso=' + w.ownerCode, { width: 390, height: 844 });
  await pronto(page);
  await page.evaluate(() => { location.hash = '#/dash'; });
  const url = page.locator('[data-link-cliente-url]');
  await url.waitFor();
  assert.equal(await url.innerText(), w.url + '/#orcamento');
  assert.equal(await page.locator('[data-mudou-endereco]').count(), 0, 'o aviso de mudança é só do artifact');
  assert.doesNotMatch(decodeURIComponent(await page.getAttribute('[data-link-cliente-whats]', 'href')), /claude\.ai/);

  // o proprietário confere como o cliente vê, na mesma sessão
  const aba = await ctx.newPage();
  await aba.goto(w.url + '/#orcamento');
  await aba.waitForSelector('[data-cli="servico"]');
  assert.equal(await aba.locator('.cli-h1').innerText(), 'O que você precisa?');
  assert.deepEqual(erros, []);
  await ctx.close();
});
