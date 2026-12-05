import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Pricing, regra, servicoArea, servicoFixo } from './helpers.mjs';

const price = (o) => Pricing.price({ quantity: 1, config: {}, rule: regra(), ...o });
const codes = (list) => list.map((e) => e.code);

test('preço fechado: valor digitado pelo proprietário x quantidade, sem fórmula de custo', () => {
  const p = price({ service: servicoFixo(), quantity: 2 });
  assert.equal(p.ok, true);
  assert.equal(p.priceSource, 'servico');
  assert.equal(p.priceTotalCents, 36000);
  assert.equal(p.priceUnitCents, 18000);
});

test('por m²: área por peça x quantidade x preço do modelo', () => {
  const p = price({ service: servicoArea(), config: { modelId: 'vinil', widthMm: 1000, heightMm: 500 }, quantity: 3 });
  assert.equal(p.areaMm2PerUnit, 500000);
  assert.equal(p.areaMm2Total, 1500000);
  assert.equal(p.priceTotalCents, 15000);   // 1,5 m² x R$ 100
});

test('por m² com taxa de instalação por peça somada ao material', () => {
  const p = price({ service: servicoArea({ priceCents: 1500 }), config: { modelId: 'vinil', widthMm: 1000, heightMm: 500 }, quantity: 2 });
  const fee = p.lines.find((l) => l.key === 'service_fee');
  assert.equal(fee.cents, 3000);
  assert.equal(p.priceTotalCents, 13000);   // 10000 material + 3000 instalação
});

test('arredondamento comercial para cima em múltiplo de R$ 10, com linha explícita', () => {
  const p = price({ service: servicoArea(), config: { modelId: 'vinil', widthMm: 1000, heightMm: 333 } });
  assert.equal(p.priceTotalCents, 4000);    // 33,30 → 40,00
  const r = p.lines.find((l) => l.key === 'rounding');
  assert.equal(r.cents, 670);
});

test('arredondamento desligado (mode none) mantém o valor exato', () => {
  const p = price({ service: servicoArea(), rule: regra({ rounding: { stepCents: 1000, mode: 'none' } }),
    config: { modelId: 'vinil', widthMm: 1000, heightMm: 333 } });
  assert.equal(p.priceTotalCents, 3330);
});

test('preço mínimo do serviço eleva o valor e aparece como linha', () => {
  const p = price({ service: servicoArea({ minPriceCents: 6500 }), config: { modelId: 'vinil', widthMm: 100, heightMm: 100 } });
  const m = p.lines.find((l) => l.key === 'min_price');
  assert.equal(m.cents, 6400);              // 1,00 de material → mínimo 65,00
  assert.equal(p.priceTotalCents, 7000);    // e então arredonda
});

test('desconto comercial em bps aplicado antes do arredondamento', () => {
  const p = price({ service: servicoArea(), config: { modelId: 'vinil', widthMm: 1000, heightMm: 1000 }, manualDiscountBps: 1000 });
  assert.equal(p.manualDiscountCents, 1000);
  assert.equal(p.priceTotalCents, 9000);
});

test('desconto fora de 0–100% é rejeitado', () => {
  const p = price({ service: servicoFixo(), manualDiscountBps: 10001 });
  assert.equal(p.ok, false);
  assert.ok(codes(p.errors).includes('DISCOUNT_INVALID'));
});

test('desconto por quantidade', () => {
  const p = price({ service: servicoFixo({ priceCents: 1000 }), quantity: 5,
    rule: regra({ quantityBreaks: [{ minQty: 5, discountBps: 1000 }, { minQty: 10, discountBps: 2000 }] }) });
  assert.deepEqual(p.appliedQuantityBreak, { minQty: 5, discountBps: 1000 });
  assert.equal(p.quantityBreakDiscountCents, 500);
  assert.equal(p.priceTotalCents, 5000);    // 4500 → arredonda para 5000
});

test('valor definido à mão substitui o cálculo', () => {
  const p = price({ service: servicoFixo({ basis: 'manual' }), overridePriceCents: 12345 });
  assert.equal(p.needsManualQuote, false);
  assert.equal(p.priceSource, 'manual');
  assert.equal(p.priceTotalCents, 13000);
});

test('serviço de orçar no local fica pendente, sem preço inventado', () => {
  const p = price({ service: servicoFixo({ basis: 'manual' }) });
  assert.equal(p.ok, true);
  assert.equal(p.needsManualQuote, true);
  assert.equal(p.priceTotalCents, null);
});

test('serviço ou modelo sem preço cadastrado não vira R$ 0: pede valor manual', () => {
  const a = price({ service: servicoFixo({ priceCents: 0 }) });
  assert.equal(a.needsManualQuote, true);
  assert.ok(codes(a.warnings).includes('PRICE_NOT_SET'));
  const b = price({ service: servicoArea({ allowedModels: [] }), config: { modelId: 'semPreco', widthMm: 100, heightMm: 100 } });
  assert.equal(b.needsManualQuote, true);
  assert.ok(codes(b.warnings).includes('MODEL_PRICE_NOT_SET'));
});

test('validações de entrada', () => {
  assert.ok(codes(price({ service: servicoFixo(), quantity: 0 }).errors).includes('QTY_INVALID'));
  assert.ok(codes(price({ service: servicoFixo(), quantity: 1.5 }).errors).includes('QTY_INVALID'));
  assert.ok(codes(price({ service: servicoFixo({ status: 'inactive' }) }).errors).includes('SERVICE_INACTIVE'));
  assert.ok(codes(price({ service: servicoArea(), config: { widthMm: 10, heightMm: 10 } }).errors).includes('MODEL_REQUIRED'));
  assert.ok(codes(price({ service: servicoArea(), config: { modelId: 'x', widthMm: 10, heightMm: 10 } }).errors).includes('MODEL_UNKNOWN'));
  assert.ok(codes(price({ service: servicoArea({ allowedModels: ['outro'] }), config: { modelId: 'vinil', widthMm: 10, heightMm: 10 } }).errors).includes('MODEL_NOT_ALLOWED'));
  assert.ok(codes(price({ service: servicoArea(), config: { modelId: 'vinil', widthMm: 0, heightMm: 10 } }).errors).includes('WIDTH_INVALID'));
  assert.ok(codes(price({ service: null }).errors).includes('SERVICE_MISSING'));
  assert.ok(codes(price({ service: servicoFixo(), rule: null }).errors).includes('RULE_MISSING'));
});

test('impostos e taxa de cartão reduzem a margem; o preço não é inflado', () => {
  const svc = servicoArea();
  const cfg = { modelId: 'vinil', widthMm: 1000, heightMm: 1000 };   // 1 m²: preço 100,00, custo 40,00
  const sem = price({ service: svc, config: cfg });
  const com = price({ service: svc, config: cfg, rule: regra({ taxes: { bps: 1000 }, fees: { bps: 500 } }) });
  assert.equal(sem.priceTotalCents, com.priceTotalCents);   // preço igual
  assert.equal(sem.marginRealizedBps, 6000);
  assert.equal(com.taxesCents, 1000);
  assert.equal(com.feesCents, 500);
  assert.equal(com.grossProfitCents, 4500);
  assert.equal(com.marginRealizedBps, 4500);
  assert.equal(com.markupRealizedBps, 25000);
});

test('sem custo cadastrado o sistema não inventa margem', () => {
  const p = price({ service: servicoFixo() });
  assert.equal(p.costKnown, false);
  assert.equal(p.marginRealizedBps, null);
  assert.ok(codes(p.warnings).includes('COST_UNKNOWN'));
});

test('avisa margem negativa e abaixo do piso', () => {
  const p = price({ service: servicoFixo({ priceCents: 10000, costCents: 12000 }), rule: regra({ policy: { minMarginBps: 2000 } }) });
  assert.ok(p.grossProfitCents < 0);
  assert.ok(codes(p.warnings).includes('NEGATIVE_MARGIN'));
  assert.ok(codes(p.warnings).includes('BELOW_MIN_MARGIN'));
});

test('pendências de visita e arte viram aviso, não erro', () => {
  const p = price({ service: servicoFixo({ requiresVisit: true, requiresArtwork: true }) });
  assert.equal(p.ok, true);
  assert.ok(codes(p.warnings).includes('VISIT_PENDING'));
  assert.ok(codes(p.warnings).includes('ARTWORK_PENDING'));
});

test('price() não cobra deslocamento: ele é do orçamento, não do item', () => {
  const p = price({ service: servicoFixo() });
  assert.equal(p.lines.some((l) => /desloc|travel/i.test(l.key + l.label)), false);
  assert.equal(p.priceTotalCents, 18000);
});

test('price() não altera os objetos recebidos', () => {
  const svc = servicoArea(), r = regra(), cfg = { modelId: 'vinil', widthMm: 1000, heightMm: 333 };
  const antes = JSON.stringify([svc, r, cfg]);
  price({ service: svc, rule: r, config: cfg, manualDiscountBps: 500 });
  assert.equal(JSON.stringify([svc, r, cfg]), antes);
});

test('priceTravel: separado, embutido, não cobrado e região ausente', () => {
  const r = regra();
  const sep = Pricing.priceTravel(r, 'a', 'separate');
  assert.equal(sep.chargedCents, 1500); assert.equal(sep.visibleToCustomer, true);
  const emb = Pricing.priceTravel(r, 'a', 'embedded');
  assert.equal(emb.chargedCents, 1500); assert.equal(emb.visibleToCustomer, false);
  const none = Pricing.priceTravel(r, 'a', 'none');
  assert.equal(none.chargedCents, 0); assert.equal(none.warning.code, 'TRAVEL_NOT_CHARGED');
  assert.equal(Pricing.priceTravel(r, null, 'separate').warning.code, 'ZONE_MISSING');
  assert.equal(Pricing.priceTravel(r, 'zz', 'separate').warning.code, 'ZONE_UNKNOWN');
});

test('priceTravel sem modo usa "separate" (o defaultMode da regra não é consultado — ver AUDITORIA, item I-04)', () => {
  const t = Pricing.priceTravel(regra({ travel: { defaultMode: 'embedded', zones: { a: { name: 'A', valueCents: 1500 } } } }), 'a');
  assert.equal(t.mode, 'separate');
});

test('conversão margem ↔ markup', () => {
  assert.equal(Pricing.marginToMarkup(5000), 20000);
  assert.equal(Pricing.markupToMargin(20000), 5000);
  assert.equal(Pricing.marginToMarkup(10000), null);
  assert.equal(Pricing.markupToMargin(0), null);
});
