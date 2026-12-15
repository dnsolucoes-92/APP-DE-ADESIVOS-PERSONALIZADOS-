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
  // no computador o link ocupa a largura toda (antes encolhia e ficava encostado à esquerda)
  await page.setViewportSize({ width: 1280, height: 800 });
  assert.ok(await page.evaluate(() => document.querySelector('.cli-wrap').getBoundingClientRect().width >= window.innerWidth - 20));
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

  await avancarAte(page, /orçamento/);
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
  for (const item of ['Orçamentos', 'Pedidos', 'Instalações', 'Configuração']) assert.match(body, new RegExp(item));
  assert.deepEqual(erros, []);
  await ctx.close();
});

test('gestor: menu enxuto, Configuração em linguagem simples e aviso no endereço de teste', async () => {
  const { page, ctx, erros } = await abrir({ stub: platformStub({ seed: seedGestor() }), hash: '#/dash', viewport: { width: 390, height: 844 } });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  const menu = await page.evaluate(() => App.menuNav().map((n) => n.label));
  assert.deepEqual(menu, ['Painel', 'Orçamentos', 'Pedidos', 'Clientes', 'Instalações', 'Configuração']);
  // rotas tiradas do menu continuam abrindo
  await page.evaluate(() => { location.hash = '#/catalog'; });
  await page.waitForFunction(() => /Novo orçamento/.test(document.querySelector('#main').innerText));
  await page.evaluate(() => { location.hash = '#/settings'; });
  await page.waitForFunction(() => /Link do cliente/.test(document.querySelector('#main').innerText));
  const cfg = await page.locator('#main').innerText();
  for (const t of ['Meus preços', 'Serviços que eu faço', 'Empresa', 'Equipe', 'Backup']) assert.match(cfg, new RegExp(t));
  assert.doesNotMatch(await page.locator('header').innerText(), /dono da ferramenta/);
  // aviso só no endereço de homologação, apontando para o oficial
  assert.equal(await page.evaluate(() => App.ambienteTeste('dn-adesivos-hml.dn-grafica.workers.dev')), 'https://dn-adesivos.dn-grafica.workers.dev/');
  assert.equal(await page.evaluate(() => App.ambienteTeste('dn-adesivos.dn-grafica.workers.dev')), '');
  assert.equal(await page.locator('.amb-teste').count(), 0);
  assert.ok(await semRolagemHorizontal(page));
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
function codigoDN1({ nome, fone, total = 18000 }) {
  const corpo = ['s_mx9b40mnmvmdt', '', '', '', 1, 'diadema', '', total, 'b6abef39', nome, fone, ''].join('|');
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

/* --------------------- correções I-04, M-01, M-02 e link do cliente --------------------- */

import { readFileSync } from 'node:fs';
const TABELA = JSON.parse(readFileSync(new URL('../../public/precos-publicos.json', import.meta.url), 'utf8'));

/* abre o orçamentador com uma tabela publicada alterada */
async function abrirComTabela(muda) {
  const t = JSON.parse(JSON.stringify(TABELA));
  muda(t);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const erros = [];
  page.on('pageerror', (e) => erros.push(String(e)));
  await page.route('**/precos-publicos.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(t) }));
  await page.goto(server.url);
  await page.waitForSelector('[data-cli="servico"]');
  return { page, ctx, erros };
}
async function resumoPerfurado(page) {
  await page.locator('[data-cli="servico"]', { hasText: 'Adesivo perfurado' }).first().click();
  await avancarAte(page, /tamanho/);
  await page.fill('[data-cli-campo="larguraCm"]', '100');
  await page.fill('[data-cli-campo="alturaCm"]', '50');
  await avancarAte(page, /Onde e quando/);
  await page.selectOption('#cli-zona', 'diadema');
  await page.fill('#cli-data', await page.getAttribute('#cli-data', 'min'));
  await page.dispatchEvent('#cli-data', 'change');
  await avancarAte(page, /orçamento/);
  return page.locator('.cli-conta').innerText();
}

test('público: deslocamento "não cobrar" não soma nem aparece (correção I-04)', async () => {
  const { page, ctx, erros } = await abrirComTabela((t) => { t.travel.defaultMode = 'none'; });
  const conta = await resumoPerfurado(page);
  assert.doesNotMatch(conta, /Deslocamento/);
  assert.match(conta, /Total estimado[\s\S]*R\$ 80,00/);
  assert.deepEqual(erros, []);
  await ctx.close();
});

test('público: deslocamento "embutir" soma no total sem linha própria (correção I-04)', async () => {
  const { page, ctx, erros } = await abrirComTabela((t) => { t.travel.defaultMode = 'embedded'; });
  const conta = await resumoPerfurado(page);
  assert.doesNotMatch(conta, /Deslocamento/);
  assert.match(conta, /Adesivo perfurado[\s\S]*R\$ 90,00/, 'o valor do serviço já inclui o deslocamento');
  assert.match(conta, /Total estimado[\s\S]*R\$ 90,00/);
  assert.deepEqual(erros, []);
  await ctx.close();
});

test('público: sinal arredonda para cima, igual à trava de produção (correção M-01)', async () => {
  const { page, ctx, erros } = await abrirComTabela((t) => {
    t.infiniteTag = 'teste';
    t.policy.depositBps = 3006;                       // 19000 x 30,06% = 5711,4 centavos
    const sv = t.services.find((x) => x.id === 's_mx9b40mnmvmdt');
    sv.requiresVisit = false;                         // preço fechado: botões de pagamento aparecem
  });
  await page.locator('[data-cli="servico"]', { hasText: 'perfurado no vidro' }).first().click();
  await avancarAte(page, /Onde e quando/, 8);
  await page.selectOption('#cli-zona', 'diadema');
  await page.fill('#cli-data', await page.getAttribute('#cli-data', 'min'));
  await page.dispatchEvent('#cli-data', 'change');
  await avancarAte(page, /orçamento/, 8);
  const sinal = page.locator('a[href*="infinitepay"]', { hasText: 'Pagar sinal' });
  assert.match(await sinal.innerText(), /R\$ 57,12/);
  assert.match(await sinal.getAttribute('href'), /\/teste\/57,12$/);
  assert.match(await page.locator('a[href*="infinitepay"]', { hasText: 'Pagar o total' }).innerText(), /R\$ 190,00/);
  assert.deepEqual(erros, []);
  await ctx.close();
});

async function textoConfirmacao(codigo) {
  const { page, ctx } = await abrir({ stub: platformStub({ seed: seedImportacao() }), hash: '#/settings/publico' });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  await page.fill('[data-pb-cod]', codigo);
  await page.click('[data-act="pb-importar"]');
  const t = await page.locator('.sheet').last().innerText();
  await ctx.close();
  return t;
}

test('importação: só acusa diferença de valor quando ela existe (correção M-02)', async () => {
  // hoje: serviço 180 + deslocamento Diadema 10 (à parte) + visita 0 = 190
  const igual = await textoConfirmacao(codigoDN1({ nome: 'Valor Igual', fone: '', total: 19000 }));
  assert.match(igual, /O valor que o cliente viu \(R\$ 190,00\) confere/);
  assert.doesNotMatch(igual, /Confira antes/);
  const dif = await textoConfirmacao(codigoDN1({ nome: 'Valor Diferente', fone: '', total: 18000 }));
  assert.match(dif, /O cliente viu R\$ 180,00[\s\S]*a mesma conta dá R\$ 190,00/);
});

test('gestor: o Painel mostra o link para clientes, com copiar e WhatsApp', async () => {
  const { page, ctx, erros } = await abrir({ stub: platformStub({ seed: seedGestor() }), viewport: { width: 390, height: 844 } });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  const card = page.locator('[data-link-cliente]');
  await card.waitFor();
  assert.match(await card.innerText(), /Link para seus clientes/);
  // no artifact, o link do cliente aponta para o endereço novo, e o Painel avisa da mudança
  assert.equal(await page.locator('[data-link-cliente-url]').innerText(), 'https://dn-adesivos.dn-grafica.workers.dev/#orcamento');
  assert.match(await page.locator('[data-mudou-endereco]').innerText(), /mudou de endereço/);
  assert.equal(await page.getAttribute('[data-mudou-endereco-abrir]', 'href'), 'https://dn-adesivos.dn-grafica.workers.dev');
  const whats = await page.getAttribute('[data-link-cliente-whats]', 'href');
  assert.match(decodeURIComponent(whats), /^https:\/\/wa\.me\/\?text=.*#orcamento/);
  assert.ok(await semRolagemHorizontal(page));
  assert.deepEqual(erros, []);
  await ctx.close();
});

test('gestor: o Painel diz o que fazer agora, com dois números e o resto recolhido', async () => {
  const { page, ctx, erros } = await abrir({ stub: platformStub({ seed: seedGestor() }), viewport: { width: 390, height: 844 } });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  assert.match(await page.locator('.dash-oi').innerText(), /Nada pendente agora/);
  // um orçamento com item, ainda em rascunho, vira "pronto para enviar"
  await page.evaluate(async () => {
    const p = Store.state.products.find((x) => x.basis === 'fixed' && x.status !== 'archived') || Store.state.products[0];
    const r = Store.activeRule();
    const pr = Pricing.price({ service: p, rule: r, config: {}, quantity: 1 });
    const it = Commerce.buildItem(p, r, {}, 1, pr, null, 0, null);
    await Commerce.addItemToQuote(it, true);
    location.hash = '#/dash'; App.render();
  });
  const pend = page.locator('[data-pendencias]');
  await pend.waitFor();
  assert.match(await pend.innerText(), /1\s*orçamento pronto para enviar/);
  await pend.locator('button', { hasText: 'pronto para enviar' }).click();
  await page.waitForFunction(() => location.hash.startsWith('#/quotes'));
  await page.evaluate(() => { location.hash = '#/dash'; });
  await page.locator('.kpi', { hasText: 'A receber' }).waitFor();
  assert.equal(await page.locator('.dash-mais').getAttribute('open'), null, 'os indicadores detalhados começam recolhidos');
  assert.ok(await semRolagemHorizontal(page));
  assert.deepEqual(erros, []);
  await ctx.close();
});

/* ---------------- 2026-12-11: fotos reais, lembrete, caminho curto do pedido ---------------- */
test('público: cada serviço mostra uma foto real e a faixa de trabalhos carrega as fotos', async () => {
  const { page, ctx, erros } = await abrir({ viewport: { width: 390, height: 844 } });
  await page.waitForSelector('.cli-h1');
  const capas = page.locator('[data-cli="servico"] .cli-svc-a img');
  assert.equal(await capas.count(), 3, 'os três serviços do arquivo de preços têm foto');
  const srcs = await capas.evaluateAll((els) => els.map((e) => e.getAttribute('src')));
  assert.ok(srcs.some((x) => /traseiro-/.test(x)), 'vidro traseiro usa foto de carro');
  assert.ok(srcs.some((x) => /perfurado-/.test(x)));
  assert.ok(srcs.some((x) => /vinil-/.test(x)));
  const fotos = page.locator('.cli-gal-i img');
  assert.ok(await fotos.count() >= 10);
  // todas as fotos existem no servidor e abrem como imagem
  const quebradas = await page.evaluate(async () => {
    const urls = [...new Set([...document.querySelectorAll('.cli-gal-i img, .cli-svc-a img')].map((i) => i.src))];
    const res = await Promise.all(urls.map((u) => fetch(u).then((r) => (r.ok && /image\/webp/.test(r.headers.get('content-type') || '') ? null : u))));
    return res.filter(Boolean);
  });
  assert.deepEqual(quebradas, []);
  assert.ok(await semRolagemHorizontal(page), 'a faixa rola por dentro, não a página');
  assert.deepEqual(erros, []);
  await ctx.close();
});

function seedLembrete() {
  const seed = seedGestor();
  const dias = (n) => new Date(Date.now() - n * 86400000).toISOString();
  seed['customers/c_ana'] = { id: 'c_ana', organizationId: 'org_dn', name: 'Ana Souza', kind: 'pf', phone: '11987654321' };
  const enviado = (id, num, n) => ({
    id, organizationId: 'org_dn', number: num, status: 'sent', customerId: 'c_ana', items: [],
    subtotalCents: 9500, grandTotalCents: 9500, validUntil: '2099-12-31', createdBy: 'u_owner', updatedAt: dias(n),
    events: [{ at: dias(n), from: 'draft', to: 'sent', label: 'Enviar ao cliente', actorRole: 'owner' }]
  });
  seed['quotes/q2'] = enviado('q2', 'ORC-2026-0002', 5);
  seed['quotes/q3'] = enviado('q3', 'ORC-2026-0003', 1);
  seed['orders/o1'] = {
    id: 'o1', organizationId: 'org_dn', number: 'OS-2026-0001', quoteNumber: 'ORC-2026-0002', status: 'in_production',
    customerId: 'c_ana', items: [], grandTotalCents: 9500, paidCents: 0, approvedAt: dias(2), promisedDate: '2099-12-31',
    events: [], occurrences: []
  };
  return seed;
}

test('gestor: orçamento parado há 3+ dias aparece no Painel e o lembrete vai pelo WhatsApp e fica no histórico', async () => {
  const { page, ctx, erros } = await abrir({ stub: platformStub({ seed: seedLembrete() }), viewport: { width: 390, height: 844 } });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  const pend = page.locator('[data-pendencias]');
  await pend.waitFor();
  const txt = await pend.innerText();
  assert.match(txt, /1\s*cliente sem resposta há 3\+ dias/);
  assert.match(txt, /1\s*orçamento esperando o cliente/, 'o enviado ontem ainda não pede lembrete');
  await pend.locator('button', { hasText: 'sem resposta' }).click();
  await page.locator('.seg[aria-pressed="true"]', { hasText: 'Lembrar o cliente' }).waitFor();
  const itens = page.locator('.list .item');
  assert.equal(await itens.count(), 1, 'lista já filtrada nos que pedem lembrete');
  assert.match(await itens.first().innerText(), /ORC-2026-0002[\s\S]*sem resposta há 5 dias/);
  await itens.first().click();
  const card = page.locator('.lembrete');
  await card.waitFor();
  assert.match(await card.innerText(), /Cliente sem resposta[\s\S]*há 5 dias/);
  await page.evaluate(() => { window.__abriu = []; window.open = (u) => { window.__abriu.push(u); return null; }; });
  await card.locator('[data-act="q-lembrar"]').click();
  await page.waitForFunction(() => (Store.quoteById('q2').events || []).some((e) => e.kind === 'lembrete'));
  const url = await page.evaluate(() => window.__abriu[0]);
  assert.match(url, /^https:\/\/wa\.me\/5511987654321\?text=/);
  const msg = decodeURIComponent(url.split('text=')[1]);
  assert.match(msg, /Olá Ana!/);
  assert.match(msg, /ORC-2026-0002 \(R\$\s?95,00\)/);
  const q2 = await page.evaluate(() => Store.quoteById('q2'));
  assert.equal(q2.status, 'sent', 'lembrar não muda o status');
  assert.match(await page.locator('.tl').innerText(), /Lembrete enviado ao cliente/);
  assert.match(await page.locator('.lembrete').innerText(), /Esperando o cliente[\s\S]*hoje/, 'a contagem recomeça');
  await page.evaluate(() => { location.hash = '#/dash'; });
  await pend.waitFor();
  assert.doesNotMatch(await pend.innerText(), /sem resposta/);
  assert.deepEqual(erros, []);
  await ctx.close();
});

test('gestor: pedido em instalação tem um botão principal; etapas raras ficam em "Outras etapas"', async () => {
  const { page, ctx, erros } = await abrir({ stub: platformStub({ seed: seedLembrete() }), viewport: { width: 390, height: 844 } });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  await page.evaluate(() => App.go('production'));
  const quadro = page.locator('.kan');
  await quadro.waitFor();
  const colunas = await page.locator('.kan-h span:first-child').allInnerTexts();
  assert.ok(!colunas.some((c) => /Acabamento|Conferência/.test(c)), 'colunas raras vazias não aparecem: ' + colunas.join(', '));
  const card = quadro.locator('.card', { hasText: 'OS-2026-0001' });
  assert.deepEqual(await card.locator('[data-act="o-trans"]').allInnerTexts(), ['Instalação concluída']);
  await page.evaluate(() => App.go('orders', 'o1'));
  const outras = page.locator('.o-outras');
  await outras.waitFor();
  assert.match(await outras.innerText(), /Outras etapas/);
  assert.equal(await outras.locator('button', { hasText: 'Passar para acabamento' }).isVisible(), false, 'começa recolhido');
  await page.locator('[data-act="o-trans"][data-to="ready"]').click();
  await page.waitForFunction(() => Store.state.orders.find((o) => o.id === 'o1').status === 'ready');
  const fim = page.locator('[data-act="o-trans"][data-to="delivered"]');
  await fim.waitFor();
  assert.equal(await fim.isDisabled(), true, 'sem pagamento quitado não finaliza');
  assert.deepEqual(erros, []);
  await ctx.close();
});

/* ---------------- 2026-12-11: editar e excluir orçamento e pedido ---------------- */
const confirmar = async (page, rotulo) => { await page.locator('.sheet-f button', { hasText: rotulo }).click(); };

test('gestor: orçamento de teste sem cliente e sem item pode ser excluído (só pelo dono)', async () => {
  const seed = seedGestor();
  delete seed['quotes/q1'].customerId;
  const { page, ctx, erros } = await abrir({ stub: platformStub({ seed }), viewport: { width: 390, height: 844 } });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  await page.evaluate(() => App.go('quotes', 'q1'));
  await page.locator('[data-act="q-cust"]', { hasText: 'Definir cliente' }).waitFor();
  await page.locator('[data-act="q-excluir"]').click();
  assert.match(await page.locator('.sheet').innerText(), /Excluir ORC-2026-0001\?[\s\S]*Não tem como desfazer/);
  await confirmar(page, 'Excluir orçamento');
  await page.waitForFunction(() => !Store.quoteById('q1'));
  await page.waitForFunction(() => location.hash === '#/quotes');
  assert.equal(await page.locator('.list .item').count(), 0);
  assert.deepEqual(erros, []);
  await ctx.close();

  const sv = seedGestor();
  sv['memberships/u_venda'] = { id: 'u_venda', organizationId: 'org_dn', role: 'sales' };
  const v = await abrir({ stub: platformStub({ seed: sv, isOwner: false, userId: 'u_venda' }), viewport: { width: 390, height: 844 } });
  await v.page.waitForFunction(() => window.Store && window.Store.state.ready);
  assert.equal(await v.page.evaluate(() => Store.state.role), 'sales');
  await v.page.evaluate(() => App.go('quotes', 'q1'));
  await v.page.locator('h1', { hasText: 'ORC-2026-0001' }).waitFor();
  assert.equal(await v.page.locator('[data-act="q-excluir"]').count(), 0, 'Comercial não vê excluir');
  await v.ctx.close();
});

test('gestor: orçamento enviado vira edição; troca nome do cliente e datas; tudo no histórico', async () => {
  const { page, ctx, erros } = await abrir({ stub: platformStub({ seed: seedLembrete() }), viewport: { width: 390, height: 844 } });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  await page.evaluate(() => App.go('quotes', 'q3'));
  await page.locator('[data-act="q-editar"]').click();
  await confirmar(page, 'Editar');
  await page.waitForFunction(() => Store.quoteById('q3').status === 'draft');
  // nome do cliente
  await page.locator('[data-act="q-cust-edit"]').click();
  const nome = page.locator('.sheet input').first();
  await nome.fill('Ana Souza Lima');
  await page.locator('.sheet-f .btn-p').click();
  await page.waitForFunction(() => Store.customerById('c_ana').name === 'Ana Souza Lima');
  // datas
  await page.locator('[data-act="q-datas"]').click();
  await page.fill('#qv', '2099-01-31');
  await page.fill('#qi', '2099-01-20');
  await confirmar(page, 'Salvar datas');
  await page.waitForFunction(() => Store.quoteById('q3').installDate === '2099-01-20');
  const txt = await page.locator('main, #app').first().innerText();
  assert.match(txt, /Ana Souza Lima/);
  assert.match(txt, /Instalação\s*20\/01\/2099/);
  assert.match(txt, /Validade\s*31\/01\/2099/);
  assert.match(await page.locator('.tl').innerText(), /Reaberto para edição/);
  // em rascunho, os itens se editam pelo catálogo (Adicionar) e pelos botões de cada item
  assert.equal(await page.locator('[data-nav="catalog"]', { hasText: 'Adicionar' }).count(), 1);
  assert.deepEqual(erros, []);
  await ctx.close();
});

test('gestor: pedido sem pagamento muda de data e pode ser excluído; o orçamento volta a aprovado', async () => {
  const seed = seedLembrete();
  seed['quotes/q2'].status = 'converted';
  seed['quotes/q2'].orderId = 'o1';
  seed['orders/o1'].quoteId = 'q2';
  seed['orders/o2'] = Object.assign({}, seed['orders/o1'], { id: 'o2', number: 'OS-2026-0002', quoteId: null, quoteNumber: null });
  seed['payments/pay1'] = { id: 'pay1', organizationId: 'org_dn', orderId: 'o2', amountCents: 1000, at: new Date().toISOString(), method: 'pix' };
  const { page, ctx, erros } = await abrir({ stub: platformStub({ seed }), viewport: { width: 390, height: 844 } });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  // com pagamento: não exclui
  await page.evaluate(() => App.go('orders', 'o2'));
  await page.locator('.zona-perigo').waitFor();
  assert.equal(await page.locator('[data-act="o-excluir"]').count(), 0);
  assert.match(await page.locator('.zona-perigo').innerText(), /tem pagamento registrado/);
  // sem pagamento: muda a data e exclui
  await page.evaluate(() => App.go('orders', 'o1'));
  await page.locator('[data-act="o-data"]').click();
  await page.fill('#od', '2099-02-10');
  await confirmar(page, 'Salvar data');
  await page.waitForFunction(() => String(Store.orderById('o1').promisedDate).startsWith('2099-02-10'));
  assert.match(await page.locator('.tl').innerText(), /Data da instalação alterada/);
  await page.locator('[data-act="o-excluir"]').click();
  await confirmar(page, 'Excluir pedido');
  await page.waitForFunction(() => !Store.orderById('o1'));
  await page.waitForFunction(() => Store.quoteById('q2').status === 'approved');
  await page.locator('[data-act="q-editar"]').waitFor();
  assert.match(await page.locator('.tl').innerText(), /OS-2026-0001 excluído/);
  assert.deepEqual(erros, []);
  await ctx.close();
});

/* ---------------- decisões do proprietário de 2026-12-06 (I-05 e M-03) ---------------- */
function tabelaDecidida(t) {
  t.travel.defaultMode = 'embedded';
  t.visit.deductible = false;
  for (const sv of t.services) sv.requiresVisit = false;
}
async function ateLocalPerfurado(page) {
  await page.locator('[data-cli="servico"]', { hasText: 'Adesivo perfurado' }).first().click();
  await avancarAte(page, /tamanho/);
  await page.fill('[data-cli-campo="larguraCm"]', '100');
  await page.fill('[data-cli-campo="alturaCm"]', '50');
  await avancarAte(page, /Onde e quando/);
  await page.selectOption('#cli-zona', 'diadema');
  await page.fill('#cli-data', await page.getAttribute('#cli-data', 'min'));
  await page.dispatchEvent('#cli-data', 'change');
}
async function codigoDoEnvio(page) {
  await avancarAte(page, /orçamento/);
  await page.fill('#cli-nome', 'Ana');
  await page.dispatchEvent('#cli-nome', 'input');
  const texto = decodeURIComponent((await page.getAttribute('[data-cli-enviar]', 'href')).split('?text=')[1]);
  return { texto, codigo: texto.split('\n').find((l) => l.trim().startsWith('DN1|')) };
}

test('público: visita técnica opcional — sem pedir, não soma; deslocamento embutido sem valor na lista (M-03, I-05)', async () => {
  const { page, ctx, erros } = await abrirComTabela(tabelaDecidida);
  await ateLocalPerfurado(page);
  const opcoes = await page.locator('#cli-zona option').allInnerTexts();
  assert.ok(opcoes.every((o) => !/R\$/.test(o)), 'com deslocamento embutido a lista de regiões não mostra valor: ' + opcoes.join(' / '));
  const botao = page.locator('[data-cli="visita"]');
  assert.match(await botao.innerText(), /Opcional[\s\S]*R\$ 30,00, cobrada à parte/);
  assert.equal(await botao.getAttribute('aria-pressed'), 'false');
  await avancarAte(page, /orçamento/);
  const conta = await page.locator('.cli-conta').innerText();
  assert.doesNotMatch(conta, /Visita técnica|Deslocamento/);
  assert.match(conta, /Total[\s\S]*R\$ 90,00/);
  const { codigo } = await codigoDoEnvio(page);
  assert.equal(codigo.split('|').length, 14, 'sem visita, o código fica no formato de 12 campos');
  assert.ok(await semRolagemHorizontal(page));
  assert.deepEqual(erros, []);
  await ctx.close();
});

test('público: visita técnica pedida é cobrada à parte, não abatida, e vai no código (M-03)', async () => {
  const { page, ctx, erros } = await abrirComTabela(tabelaDecidida);
  await ateLocalPerfurado(page);
  await page.click('[data-cli="visita"]');
  assert.equal(await page.getAttribute('[data-cli="visita"]', 'aria-pressed'), 'true');
  await avancarAte(page, /orçamento/);
  const conta = await page.locator('.cli-conta').innerText();
  assert.match(conta, /Visita técnica[\s\S]*R\$ 30,00/);
  assert.match(conta, /Total estimado[\s\S]*R\$ 120,00/);
  assert.match(await page.locator('.cli-nota').first().innerText(), /Você pediu a visita técnica/);
  const { texto, codigo } = await codigoDoEnvio(page);
  assert.match(texto, /Visita técnica: sim \(R\$ 30,00\)/);
  const partes = codigo.split('|');
  assert.equal(partes.length, 15);
  assert.equal(partes[13], '1');
  assert.equal(partes[8], '12000', 'o total do código inclui a visita');
  assert.deepEqual(erros, []);
  await ctx.close();
});

test('público: escolher o serviço já avança; quantidade no +/−; preço definido paga na hora e a mensagem avisa', async () => {
  const { page, ctx, erros } = await abrirComTabela((t) => { tabelaDecidida(t); t.infiniteTag = 'teste'; });
  await ctx.route('https://pay.infinitepay.io/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'pagamento' }));
  await page.locator('[data-cli="servico"]', { hasText: 'Adesivo perfurado' }).first().click();
  assert.match(await page.locator('.cli-h1').innerText(), /tamanho/, 'um toque no serviço leva direto às medidas');
  await page.fill('[data-cli-campo="larguraCm"]', '100');
  await page.fill('[data-cli-campo="alturaCm"]', '50');
  assert.equal(await page.locator('.cli-prev').isVisible(), true, 'prévia da peça aparece com as medidas');
  const v1 = await page.locator('.cli-rod-v b').innerText();
  await page.click('[data-cli="qtd-mais"]');
  await page.click('[data-cli="qtd-mais"]');
  assert.equal(await page.inputValue('[data-cli-campo="qtd"]'), '3');
  assert.notEqual(await page.locator('.cli-rod-v b').innerText(), v1, 'o valor reage à quantidade');
  await page.click('[data-cli="qtd-menos"]');
  await page.click('[data-cli="qtd-menos"]');
  await page.click('[data-cli="qtd-menos"]');
  assert.equal(await page.inputValue('[data-cli-campo="qtd"]'), '1', 'não desce de 1');
  await avancarAte(page, /Onde e quando/);
  await page.selectOption('#cli-zona', 'diadema');
  await page.fill('#cli-data', await page.getAttribute('#cli-data', 'min'));
  await page.dispatchEvent('#cli-data', 'change');
  await avancarAte(page, /orçamento/);
  assert.match(await page.locator('.cli-h1').innerText(), /está pronto/);
  const sinal = page.locator('[data-cli="pagou"][data-tipo="sinal"]');
  assert.match(await sinal.innerText(), /Pagar sinal de R\$ 45,00/);   // 50% de 90
  assert.match(await sinal.getAttribute('href'), /\/teste\/45,00$/);
  const [aba] = await Promise.all([page.waitForEvent('popup'), sinal.click()]);
  await aba.close();
  assert.match(await page.locator('.cli-pagou').innerText(), /Pagamento do sinal aberto/);
  await page.fill('#cli-nome', 'Ana');
  await page.dispatchEvent('#cli-nome', 'input');
  const texto = decodeURIComponent((await page.getAttribute('[data-cli-enviar]', 'href')).split('?text=')[1]);
  assert.match(texto, /Pagamento: abri o link para pagar o sinal \(R\$ 45,00\)\. Confira o recebimento\./);
  // voltou e aumentou a medida depois de abrir o pagamento: a mensagem mantém o valor que ele abriu
  await page.click('[data-cli="voltar"]');
  await page.click('[data-cli="voltar"]');
  await page.fill('[data-cli-campo="larguraCm"]', '200');
  await avancarAte(page, /orçamento/);
  const depois = decodeURIComponent((await page.getAttribute('[data-cli-enviar]', 'href')).split('?text=')[1]);
  assert.match(depois, /pagar o sinal \(R\$ 45,00\)/);
  assert.doesNotMatch(depois, /Valor: R\$ 90,00/, 'o total novo é outro');
  assert.ok(await semRolagemHorizontal(page));
  assert.deepEqual(erros, []);
  await ctx.close();
});

function codigoComVisita({ nome, total }) {
  const corpo = ['s_mx9b40mnmvmdt', '', '', '', 1, 'diadema', '', total, 'b6abef39', nome, '', '', '1'].join('|');
  return 'DN1|' + corpo + '|' + soma(corpo);
}
function seedDecidida() {
  const seed = seedImportacao();
  seed['products/s_mx9b40mnmvmdt'].requiresVisit = false;
  const r = seed['rules/rule_v1'];
  r.travel.defaultMode = 'embedded';
  r.visit = { valueCents: 3000, deductible: false };
  r.taxes = { bps: 600 }; r.fees = { bps: 229 };
  return seed;
}

test('importação: pedido com visita monta o orçamento com a visita cobrada; o valor confere (M-03)', async () => {
  const { page, ctx, erros } = await abrir({ stub: platformStub({ seed: seedDecidida() }), hash: '#/settings/publico' });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  // 180 do serviço + 10 do deslocamento embutido + 30 da visita
  await page.fill('[data-pb-cod]', codigoComVisita({ nome: 'Cliente Visita', total: 22000 }));
  await page.click('[data-act="pb-importar"]');
  const conf = await page.locator('.sheet').last().innerText();
  assert.match(conf, /com visita técnica/);
  assert.match(conf, /\(R\$ 220,00\) confere/);
  await page.locator('[data-yes]').last().click();
  await page.waitForFunction(() => location.hash.startsWith('#/quotes/'));
  const q = await page.evaluate(() => Store.quoteById(location.hash.split('/')[2]));
  assert.equal(q.visitChargeCents, 3000);
  assert.equal(q.grandTotalCents, 22000);
  assert.match(q.notes, /pediu visita técnica/);
  assert.match(await page.locator('.brk').innerText(), /Visita técnica[\s\S]*combinada e cobrada[\s\S]*R\$ 30,00/);
  assert.deepEqual(erros, []);
  await ctx.close();
});

test('gestor: margem conta impostos e custo do deslocamento e da visita (correção I-05)', async () => {
  const { page, ctx, erros } = await abrir({ stub: platformStub({ seed: seedDecidida() }) });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  const q = await page.evaluate(() => {
    const e = { items: [{ priceTotalCents: 10000, costKnown: true, costTotalCents: 4000, taxesCents: 600, feesCents: 229 }],
      travelZoneId: 'diadema', visitChargeCents: 3000, visitCreditCents: 0 };
    return Commerce.recalcTotals(e);
  });
  // faturado 100 + 10 (embutido) + 30 (visita) = 140
  assert.equal(q.grandTotalCents, 14000);
  // impostos e taxa também sobre os 40 do deslocamento e da visita: 6% de 40 = 2,40; 2,29% de 40 = 0,92
  assert.equal(q.taxesCents, 600 + 229 + 240 + 92);
  // o valor do deslocamento e o da visita contam como custo: não geram lucro
  assert.equal(q.costTotalCents, 4000 + 1000 + 3000);
  assert.equal(q.grossProfitCents, 14000 - 8000 - 1161);
  assert.equal(q.marginRealizedBps, Math.round(4839 * 10000 / 14000));
  assert.deepEqual(erros, []);
  await ctx.close();
});

test('proposta: deslocamento embutido entra no valor do item, e os itens somam o total (I-05)', async () => {
  const { page, ctx, erros } = await abrir({ stub: platformStub({ seed: seedDecidida() }), hash: '#/settings/publico' });
  await page.waitForFunction(() => window.Store && window.Store.state.ready);
  const corpo = ['s_mx9b40mnmvmdt', '', '', '', 1, 'diadema', '', 19000, 'b6abef39', 'Cliente Embutido', '', ''].join('|');
  await page.fill('[data-pb-cod]', 'DN1|' + corpo + '|' + soma(corpo));
  await page.click('[data-act="pb-importar"]');
  await page.locator('[data-yes]').last().click();
  await page.waitForFunction(() => location.hash.startsWith('#/quotes/'));
  await page.click('[data-act="q-whats"]');
  const t = await page.locator('.sheet textarea').last().inputValue();
  assert.match(t, /Instalação do perfurado[\s\S]*R\$ 190,00/, 'o item já inclui o deslocamento');
  assert.doesNotMatch(t, /Deslocamento/);
  assert.match(t, /Total: R\$ 190,00/);
  assert.deepEqual(erros, []);
  await ctx.close();
});
