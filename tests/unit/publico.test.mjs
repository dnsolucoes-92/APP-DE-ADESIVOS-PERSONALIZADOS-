import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Publico, Seed, Pricing, tabelaPublica } from './helpers.mjs';

const PROIBIDAS = /cost|custo|margin|margem|markup|tax|imposto|fee|taxa_cart|password|senha|token|secret|apikey|api_key|cpf|cnpj|email/i;

function chaves(obj, out = []) {
  if (obj && typeof obj === 'object') for (const k of Object.keys(obj)) { out.push(k); chaves(obj[k], out); }
  return out;
}

function regraComCusto() {
  const r = JSON.parse(JSON.stringify(Seed.priceRuleV1));
  r.models.vinil.priceM2Cents = 9500; r.models.vinil.costM2Cents = 4000;
  r.models.perfurado.priceM2Cents = 12000; r.models.perfurado.costM2Cents = 6000;
  r.taxes.bps = 600; r.fees.bps = 400; r.policy.minMarginBps = 3000;
  r.travel.zones.diadema.valueCents = 1000;
  r.visit.valueCents = 3000;
  return r;
}

test('arquivo público publicado não expõe custo, margem, imposto nem credenciais', () => {
  const ks = chaves(tabelaPublica);
  const vazou = ks.filter((k) => PROIBIDAS.test(k));
  assert.deepEqual(vazou, []);
  const texto = JSON.stringify(tabelaPublica);
  assert.equal(/costM2Cents|costCents|marginBps|taxes|fees/.test(texto), false);
});

test('impressão digital do arquivo publicado confere com o conteúdo', () => {
  assert.equal(Publico.impressaoDigital(tabelaPublica), tabelaPublica.fingerprint);
});

test('construir() com regra que TEM custo e imposto não deixa nada disso sair', () => {
  const servicos = Seed.products.map((p) => ({ ...p, costCents: 777 }));
  const { tabela } = Publico.construir(regraComCusto(), servicos, Seed.organization);
  assert.deepEqual(chaves(tabela).filter((k) => PROIBIDAS.test(k)), []);
  assert.equal(JSON.stringify(tabela).includes('777'), false);
  assert.equal(JSON.stringify(tabela).includes('4000'), false);   // costM2Cents do vinil
});

test('construir() esconde material sem preço e tira do ar serviço que não dá para orçar', () => {
  const { tabela, escondidos, foraDoAr } = Publico.construir(regraComCusto(), Seed.products, Seed.organization);
  assert.deepEqual(Object.keys(tabela.models).sort(), ['perfurado', 'vinil']);
  assert.ok(escondidos.includes('Adesivo em recorte'));
  assert.ok(foraDoAr.some((s) => /orçado no local/.test(s)));         // manual
  assert.ok(foraDoAr.some((s) => /sem preço fechado/.test(s)));       // geladeira R$ 0
  assert.ok(tabela.services.every((s) => s.basis !== 'manual'));
  for (const s of tabela.services) for (const m of s.allowedModels) assert.ok(tabela.models[m], m);
});

test('construir() monta WhatsApp com DDI e zonas marcadas como definidas ou a combinar', () => {
  const { tabela } = Publico.construir(regraComCusto(), Seed.products, Seed.organization);
  assert.equal(tabela.org.whatsapp, '5511939386682');
  const z = Object.fromEntries(tabela.travel.zones.map((x) => [x.id, x]));
  assert.equal(z.diadema.definido, true);
  assert.equal(z.fora.definido, false);
  assert.equal(tabela.visit.deductible, true);
});

test('impressão digital ignora publishedAt e muda quando o preço muda', () => {
  const { tabela } = Publico.construir(regraComCusto(), Seed.products, Seed.organization);
  const a = Publico.impressaoDigital({ ...tabela, publishedAt: 'x' });
  assert.equal(a, Publico.impressaoDigital({ ...tabela, publishedAt: 'y' }));
  const outra = JSON.parse(JSON.stringify(tabela)); outra.models.vinil.priceM2Cents += 1;
  assert.notEqual(Publico.impressaoDigital(outra), a);
});

test('link InfinitePay: valor com vírgula, tag sem $ e mínimo de R$ 1,00', () => {
  assert.equal(Publico.linkPagamento('$graficadn', 9000), 'https://pay.infinitepay.io/graficadn/90,00');
  assert.equal(Publico.linkPagamento('graficadn', 100), 'https://pay.infinitepay.io/graficadn/1,00');
  assert.equal(Publico.linkPagamento('graficadn', 99), null);
  assert.equal(Publico.linkPagamento('graficadn', 10.5), null);
  assert.equal(Publico.linkPagamento('', 9000), null);
  assert.equal(Publico.limparTag('  $$gra fica<script>dn '), 'graficascriptdn');
});

test('cálculo no motor com a tabela pública real (Preço 2027)', () => {
  const t = tabelaPublica;
  const regra = {
    id: t.ruleId, version: t.ruleVersion, models: Object.fromEntries(Object.entries(t.models).map(([k, m]) => [k, { ...m, costM2Cents: 0 }])),
    rounding: t.policy.rounding, quantityBreaks: [], taxes: { bps: 0 }, fees: { bps: 0 }, policy: {}
  };
  const svc = (id) => ({ status: 'active', ...t.services.find((s) => s.id === id) });

  // Perfurado 100 x 50 cm: 0,5 m² x R$ 120 = 60 + instalação 15 = 75 → arredonda 80
  const perf = Pricing.price({ service: svc('s_mx9bav1pdler5'), rule: regra, quantity: 1, config: { modelId: 'perfurado', widthMm: 1000, heightMm: 500 } });
  assert.equal(perf.priceTotalCents, 8000);

  // Vinil 10 x 10 cm: 0,95 + 15 = 15,95 → mínimo 35 → arredonda 40
  const vin = Pricing.price({ service: svc('s_mx9b96w0u1it2'), rule: regra, quantity: 1, config: { modelId: 'vinil', widthMm: 100, heightMm: 100 } });
  assert.equal(vin.priceTotalCents, 4000);

  // Preço fechado do vidro traseiro: R$ 180
  const fix = Pricing.price({ service: svc('s_mx9b40mnmvmdt'), rule: regra, quantity: 1, config: {} });
  assert.equal(fix.priceTotalCents, 18000);
});
