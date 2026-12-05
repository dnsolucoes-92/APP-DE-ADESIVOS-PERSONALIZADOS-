// Testes de interface no Chromium contra dist/ (rode `npm run build` antes).
// Reconstruídos em 2026-12; a suíte de UI original não foi preservada.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer, launch, platformStub } from './harness.mjs';

const require = createRequire(import.meta.url);
const Seed = require('../../src/core/seed.js');

let server, browser;
before(async () => { server = await startServer('dist'); browser = await launch(); });
after(async () => { await browser?.close(); await server?.close(); });

async function abrir({ stub = null, hash = '', viewport = { width: 1280, height: 900 } } = {}) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const erros = [];
  page.on('pageerror', (e) => erros.push(String(e)));
  if (stub) await page.addInitScript(stub);
  await page.goto(server.url + hash);
  return { page, ctx, erros };
}

const semRolagemHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

/* --------------------------- orçamentador público --------------------------- */

async function avancarAte(page, regex, max = 6) {
  for (let i = 0; i < max; i++) {
    if (regex.test(await page.locator('.cli-h1').innerText())) return;
    await page.click('[data-cli="proximo"]');
  }
  assert.match(await page.locator('.cli-h1').innerText(), regex);
}

test('público: sem a plataforma, abre o orçamentador com os serviços do arquivo de preços', async () => {
  const { page, ctx, erros } = await abrir();
  await page.waitForSelector('.cli-h1');
  assert.equal(await page.locator('.cli-h1').innerText(), 'O que você precisa?');
  const nomes = await page.locator('[data-cli="servico"]').allInnerTexts();
  assert.equal(nomes.length, 3);
  assert.ok(nomes.some((t) => t.includes('Adesivo perfurado')));
  assert.deepEqual(erros, []);
  await ctx.close();
});

let codigoGerado = null;

test('público: fluxo completo do perfurado 100x50 cm em Diadema — deslocamento somado, visita abatível não somada', async () => {
  const { page, ctx, erros } = await abrir({ viewport: { width: 390, height: 844 } });
  await page.waitForSelector('[data-cli="servico"]');
  await page.locator('[data-cli="servico"]', { hasText: 'Adesivo perfurado' }).first().click();
  await avancarAte(page, /tamanho/);
  await page.fill('[data-cli-campo="larguraCm"]', '100');
  await page.fill('[data-cli-campo="alturaCm"]', '50');
  await avancarAte(page, /Onde e quando/);
  await page.selectOption('#cli-zona', 'diadema');
  const min = await page.getAttribute('#cli-data', 'min');
  await page.fill('#cli-data', min);
  await page.dispatchEvent('#cli-data', 'change');
  await avancarAte(page, /orçamento/);

  const conta = await page.locator('.cli-conta').innerText();
  assert.match(conta, /R\$ 80,00/);              // 0,5 m² x 120 + 15 instalação = 75 → 80
  assert.match(conta, /Deslocamento[\s\S]*R\$ 10,00/);
  assert.match(conta, /Total estimado[\s\S]*R\$ 90,00/);
  assert.doesNotMatch(conta, /Visita técnica/);
  assert.match(await page.locator('body').innerText(), /abatida do serviço/);
  assert.ok(await semRolagemHorizontal(page), 'rolagem horizontal no celular');

  await avancarAte(page, /Quase lá/);
  await page.fill('#cli-nome', '<img src=x onerror="window.__xss=1">Ana');
  await page.dispatchEvent('#cli-nome', 'input');
  const href = await page.getAttribute('[data-cli-enviar]', 'href');
  assert.ok(href && href.startsWith('https://wa.me/5511939386682?text='));
  const texto = decodeURIComponent(href.split('?text=')[1]);
  codigoGerado = texto.split('\n').find((l) => l.trim().startsWith('DN1|'));
  assert.ok(codigoGerado, 'mensagem sem código DN1');
  assert.equal(await page.evaluate(() => window.__xss), undefined);
  assert.deepEqual(erros, []);
  await ctx.close();
});

test('público: arquivo de preços indisponível mostra erro em vez de tela quebrada', async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.route('**/precos-publicos.json', (r) => r.fulfill({ status: 404, body: '' }));
  await page.goto(server.url);
  await page.waitForTimeout(800);
  const body = await page.locator('body').innerText();
  assert.match(body, /404|não|indispon|preços/i);
  assert.equal(await page.locator('[data-cli="servico"]').count(), 0);
  await ctx.close();
});

/* ------------------------------- gestor ------------------------------- */

function seedGestor() {
  const rule = JSON.parse(JSON.stringify(Seed.priceRuleV1));
  rule.models.perfurado.priceM2Cents = 12000;
  rule.travel.zones.diadema.valueCents = 1000;
  rule.travel.zones.abc.valueCents = 1500;
  const seed = { 'org/profile': Seed.organization, 'rules/rule_v1': rule };
  for (const p of Seed.products) seed['products/' + p.id] = p;
  seed['customers/c_xss'] = { id: 'c_xss', organizationId: 'org_dn', name: '<img src=x onerror="window.__xss=1">Cliente XSS', kind: 'pf', phone: '' };
  seed['quotes/q1'] = {
    id: 'q1', organizationId: 'org_dn', number: 'ORC-2026-0001', status: 'draft', customerId: 'c_xss',
    items: [], subtotalCents: 0, grandTotalCents: 0, createdBy: 'u_owner'
  };
  return seed;
}

test('gestor: com banco disponível abre a gestão como proprietário, sem aviso de "sem persistência"', async () => {
  const { page, ctx, erros } = await abrir({ stub: platformStub({ seed: seedGestor() }), hash: '#/dash' });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => Store.state.role), 'owner');
  assert.equal(await page.evaluate(() => Store.state.persistent), true);
  const body = await page.locator('body').innerText();
  assert.doesNotMatch(body, /Sem persistência/);
  for (const item of ['Orçamentos', 'Pedidos', 'Produção', 'Configuração']) assert.match(body, new RegExp(item));
  assert.deepEqual(erros, []);
  await ctx.close();
});

test('gestor: código DN1 do orçamentador é lido de volta (ida e volta sem perda)', async () => {
  assert.ok(codigoGerado, 'depende do teste do fluxo público');
  const { page, ctx } = await abrir({ stub: platformStub({ seed: seedGestor() }), hash: '#/dash' });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  const d = await page.evaluate((c) => Ops._decodificar(c), codigoGerado);
  assert.equal(d.svc, 's_mx9bav1pdler5');
  assert.equal(d.mod, 'perfurado');
  assert.equal(d.larg, 1000); assert.equal(d.alt, 500); assert.equal(d.qtd, 1);
  assert.equal(d.zona, 'diadema');
  assert.equal(d.total, 9000);
  assert.match(d.nome, /Ana$/);
  // código adulterado é recusado
  const adulterado = codigoGerado.replace('|9000|', '|1000|');
  await assert.rejects(page.evaluate((c) => Ops._decodificar(c), adulterado), /alterado/);
  await ctx.close();
});

test('gestor: nome de cliente com HTML é exibido como texto, nunca executado', async () => {
  const { page, ctx } = await abrir({ stub: platformStub({ seed: seedGestor() }), hash: '#/customers' });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  await page.waitForTimeout(300);
  assert.match(await page.locator('body').innerText(), /<img src=x onerror="window.__xss=1">Cliente XSS/);
  assert.equal(await page.evaluate(() => window.__xss), undefined);
  assert.equal(await page.locator('#app img[src="x"]').count(), 0);
  await ctx.close();
});

test('gestor: função "comercial" não enxerga Configuração', async () => {
  const seed = seedGestor();
  seed['memberships/u_sales'] = { id: 'u_sales', organizationId: 'org_dn', role: 'sales' };
  const { page, ctx } = await abrir({ stub: platformStub({ seed, userId: 'u_sales', isOwner: false, canEdit: true }), hash: '#/dash' });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => Store.state.role), 'sales');
  const nav = await page.locator('nav, .nav, header').allInnerTexts();
  assert.doesNotMatch(nav.join(' '), /Configuração/);
  await assert.rejects(page.evaluate(() => Store.saveOrg({ name: 'x' })), /Permissão negada/);
  await ctx.close();
});

test('gestor: painel sem rolagem horizontal no celular', async () => {
  const { page, ctx } = await abrir({ stub: platformStub({ seed: seedGestor() }), hash: '#/dash', viewport: { width: 375, height: 812 } });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  await page.waitForTimeout(300);
  assert.ok(await semRolagemHorizontal(page));
  await ctx.close();
});

test('gestor: seletor de deslocamento mostra o valor da região (correção I-01)', async () => {
  const { page, ctx } = await abrir({ stub: platformStub({ seed: seedGestor() }), hash: '#/quotes/q1' });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  await page.click('[data-act="q-travel"]');
  const opcoes = await page.locator('#tz option').allInnerTexts();
  await ctx.close();
  assert.ok(opcoes.includes('Diadema — R$ 10,00'), opcoes.join(' | '));
  assert.ok(opcoes.includes('ABC (S. André, S. Bernardo, S. Caetano) — R$ 15,00'), opcoes.join(' | '));
  assert.equal(opcoes.some((t) => t.includes('NaN')), false);
});

/* ---------------- I-02: o dono não se tranca para fora ---------------- */

test('gestor: o dono não consegue rebaixar a própria função (correção I-02)', async () => {
  const { page, ctx } = await abrir({ stub: platformStub({ seed: seedGestor() }), hash: '#/dash' });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  await assert.rejects(page.evaluate(() => Store.setMembership('u_owner', 'sales')), /continua como Proprietário/);
  assert.equal(await page.evaluate(() => Store.state.role), 'owner');
  assert.equal(await page.evaluate(() => Store.can('member.manage')), true);
  // continua podendo definir a função das outras pessoas
  await page.evaluate(() => Store.setMembership('u_outra', 'production'));
  assert.equal(await page.evaluate(() => Store.state.memberships.u_outra.role), 'production');
  await ctx.close();
});

test('gestor: dono que já tinha se rebaixado volta a ser Proprietário (correção I-02)', async () => {
  const seed = seedGestor();
  seed['memberships/u_owner'] = { id: 'u_owner', organizationId: 'org_dn', role: 'sales' };
  const { page, ctx } = await abrir({ stub: platformStub({ seed }), hash: '#/dash' });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  assert.equal(await page.evaluate(() => Store.state.role), 'owner');
  assert.equal(await page.evaluate(() => Store.can('price_rule.manage')), true);
  await ctx.close();
});

test('gestor: restaurar backup com a função antiga do dono não rebaixa nem acusa falha (correção I-02)', async () => {
  const { page, ctx } = await abrir({ stub: platformStub({ seed: seedGestor() }), hash: '#/dash' });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  const r = await page.evaluate(() => Store.importBackup(Store.parseBackup(JSON.stringify({
    format: 'dn-gestao-adesivos', backupVersion: 1, organizationId: 'org_dn',
    memberships: [{ id: 'u_owner', role: 'sales' }, { id: 'u_func', role: 'production' }]
  }))));
  assert.deepEqual(r.failed, []);
  assert.equal(await page.evaluate(() => Store.state.role), 'owner');
  assert.equal(await page.evaluate(() => Store.state.memberships.u_func.role), 'production');
  await ctx.close();
});

/* ---------------- I-03: homônimos na importação ---------------- */

function soma(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; }
  return ('0000000' + h.toString(16)).slice(-8);
}
function codigoDN1({ nome, fone }) {
  const corpo = ['s_mx9b40mnmvmdt', '', '', '', 1, 'diadema', '', 18000, 'b6abef39', nome, fone, ''].join('|');
  return 'DN1|' + corpo + '|' + soma(corpo);
}
function seedImportacao() {
  const seed = seedGestor();
  seed['products/s_mx9b40mnmvmdt'] = { id: 's_mx9b40mnmvmdt', organizationId: 'org_dn', name: 'Instalação do perfurado no vidro traseiro',
    basis: 'fixed', status: 'active', priceCents: 18000, requiresArtwork: true, requiresVisit: true };
  seed['customers/c_maria'] = { id: 'c_maria', organizationId: 'org_dn', name: 'Maria Souza', kind: 'pf', phone: '11911112222' };
  return seed;
}
async function importar(page, codigo, respostaHomonimo) {
  await page.fill('[data-pb-cod]', codigo);
  await page.click('[data-act="pb-importar"]');
  await page.locator('[data-yes]').last().click();                 // "Montar"
  if (respostaHomonimo) {
    const sheet = page.locator('.sheet, [role="dialog"]', { hasText: 'Já existe um cliente' }).last();
    await sheet.waitFor();
    await sheet.locator(respostaHomonimo === 'mesma' ? '[data-yes]' : '[data-no]').click();
  }
  await page.waitForFunction(() => location.hash.startsWith('#/quotes/'));
  return page.evaluate(() => {
    const q = Store.quoteById(location.hash.split('/')[2]);
    return { customerId: q.customerId, clientes: Store.state.customers.length };
  });
}

test('importação: mesmo nome com telefone diferente → pergunta; "criar novo" não mistura (correção I-03)', async () => {
  const { page, ctx } = await abrir({ stub: platformStub({ seed: seedImportacao() }), hash: '#/settings/publico' });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  const antes = await page.evaluate(() => Store.state.customers.length);
  const r = await importar(page, codigoDN1({ nome: 'Maria Souza', fone: '11933334444' }), 'novo');
  assert.notEqual(r.customerId, 'c_maria');
  assert.equal(r.clientes, antes + 1);
  await ctx.close();
});

test('importação: mesmo nome, proprietário confirma que é a mesma pessoa (correção I-03)', async () => {
  const { page, ctx } = await abrir({ stub: platformStub({ seed: seedImportacao() }), hash: '#/settings/publico' });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  const r = await importar(page, codigoDN1({ nome: 'maria souza', fone: '' }), 'mesma');
  assert.equal(r.customerId, 'c_maria');
  await ctx.close();
});

test('importação: telefone igual identifica o cliente sem perguntar (correção I-03)', async () => {
  const { page, ctx } = await abrir({ stub: platformStub({ seed: seedImportacao() }), hash: '#/settings/publico' });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  const antes = await page.evaluate(() => Store.state.customers.length);
  const r = await importar(page, codigoDN1({ nome: 'Maria S.', fone: '11911112222' }), null);
  assert.equal(r.customerId, 'c_maria');
  assert.equal(r.clientes, antes);
  await ctx.close();
});
