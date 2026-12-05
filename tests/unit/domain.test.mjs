import { test } from 'node:test';
import assert from 'node:assert/strict';
import { D } from './helpers.mjs';

test('roundDiv arredonda meio para cima e é simétrico nos negativos', () => {
  assert.equal(D.roundDiv(5, 10), 1);
  assert.equal(D.roundDiv(4, 10), 0);
  assert.equal(D.roundDiv(-5, 10), -1);
  assert.ok(D.roundDiv(-4, 10) === 0);           // -0 é zero; formatBRL(-0) = 'R$ 0,00'
  assert.equal(D.formatBRL(D.roundDiv(-4, 10)), 'R$ 0,00');
  assert.throws(() => D.roundDiv(1, 0), RangeError);
});

test('pct calcula percentual em bps sobre centavos inteiros', () => {
  assert.equal(D.pct(10000, 5000), 5000);   // 50% de R$ 100
  assert.equal(D.pct(333, 5000), 167);      // 166,5 → 167 (meio para cima)
  assert.equal(D.pct(12345, 1), 1);         // 0,01% de R$ 123,45 = 1,2345 → 1
  assert.ok(Number.isInteger(D.pct(9999, 3333)));
});

test('ceilToStep arredonda para cima em múltiplos de R$ 10', () => {
  assert.equal(D.ceilToStep(7500, 1000), 8000);
  assert.equal(D.ceilToStep(8000, 1000), 8000);   // já múltiplo: não sobe
  assert.equal(D.ceilToStep(8001, 1000), 9000);
  assert.equal(D.ceilToStep(1, 1000), 1000);
  assert.equal(D.ceilToStep(0, 1000), 0);
  assert.equal(D.ceilToStep(1234, 1), 1234);      // passo 1 = sem arredondamento
});

test('soma de 0,10 dez vezes é exata em centavos (sem erro de ponto flutuante)', () => {
  assert.equal(D.sumCents(Array(10).fill(10)), 100);
  assert.notEqual(Array(10).fill(0.1).reduce((a, b) => a + b, 0), 1); // prova do problema evitado
});

test('formatBRL formata em reais com milhar e centavos', () => {
  assert.equal(D.formatBRL(0), 'R$ 0,00');
  assert.equal(D.formatBRL(5), 'R$ 0,05');
  assert.equal(D.formatBRL(18000), 'R$ 180,00');
  assert.equal(D.formatBRL(123456789), 'R$ 1.234.567,89');
  assert.equal(D.formatBRL(-1550), '-R$ 15,50');
});

test('formatBps e formatMultiplier', () => {
  assert.equal(D.formatBps(5000), '50%');
  assert.equal(D.formatBps(1250), '12,50%');
  assert.equal(D.formatBps(5), '0,05%');
  assert.equal(D.formatMultiplier(20000), '2,00x');
  assert.equal(D.formatMultiplier(23950), '2,40x');   // 2,395 → 2,40
  assert.equal(D.formatMultiplier(null), '—');
});

test('parseMoneyToCents aceita os formatos que a pessoa digita', () => {
  assert.equal(D.parseMoneyToCents('1.234,56'), 123456);
  assert.equal(D.parseMoneyToCents('1234.56'), 123456);
  assert.equal(D.parseMoneyToCents('1,234.56'), 123456);
  assert.equal(D.parseMoneyToCents('R$ 90'), 9000);
  assert.equal(D.parseMoneyToCents('0,5'), 50);
  assert.equal(D.parseMoneyToCents('10,005'), 1001);  // terceira casa arredonda
  assert.equal(D.parseMoneyToCents('-15,5'), -1550);
  assert.equal(D.parseMoneyToCents(1500), 1500);      // inteiro já é centavo
  assert.equal(D.parseMoneyToCents('abc'), null);
  assert.equal(D.parseMoneyToCents(''), null);
  assert.equal(D.parseMoneyToCents(null), null);
});

test('parsePercentToBps', () => {
  assert.equal(D.parsePercentToBps('80'), 8000);
  assert.equal(D.parsePercentToBps('80,5'), 8050);
  assert.equal(D.parsePercentToBps('12.34%'), 1234);
  assert.equal(D.parsePercentToBps(15), 1500);
  assert.equal(D.parsePercentToBps('x'), null);
});

test('área em mm² inteiro e custo com um único arredondamento', () => {
  assert.equal(D.areaMm2(1000, 500), 500000);                 // 0,5 m²
  assert.throws(() => D.areaMm2(10.5, 10), TypeError);       // medida fracionária rejeitada
  assert.equal(D.costFromAreaMm2(500000, 12000), 6000);      // 0,5 m² x R$ 120
  assert.equal(D.costFromAreaMm2(10000, 9500), 95);          // 0,01 m² x R$ 95
  assert.equal(D.costFromAreaMm2(1, 9500), 0);               // 1 mm² arredonda para 0
});

test('mm2ToM2Text escreve m² no padrão brasileiro sem zeros à direita', () => {
  assert.equal(D.mm2ToM2Text(6000000), '6 m²');
  assert.equal(D.mm2ToM2Text(500000), '0,5 m²');
  assert.equal(D.mm2ToM2Text(960000), '0,96 m²');
  assert.equal(D.mm2ToM2Text(1234567), '1,235 m²');
});

test('CPF e CNPJ com dígitos verificadores reais', () => {
  assert.equal(D.isValidCPF('529.982.247-25'), true);
  assert.equal(D.isValidCPF('529.982.247-24'), false);
  assert.equal(D.isValidCPF('111.111.111-11'), false);
  assert.equal(D.isValidCNPJ('11.222.333/0001-81'), true);
  assert.equal(D.isValidCNPJ('11.222.333/0001-80'), false);
  assert.equal(D.isValidCNPJ('00000000000000'), false);
  assert.equal(D.isValidDocument('52998224725'), true);
  assert.equal(D.isValidDocument('123'), false);
  assert.equal(D.formatDocument('52998224725'), '529.982.247-25');
  assert.equal(D.formatDocument('11222333000181'), '11.222.333/0001-81');
});

test('e-mail e telefone', () => {
  assert.equal(D.isValidEmail('a@b.com'), true);
  assert.equal(D.isValidEmail('a@b'), false);
  assert.equal(D.isValidEmail(' a b@c.com'), false);
  assert.equal(D.formatPhone('11939386682'), '(11) 93938-6682');
  assert.equal(D.formatPhone('1133334444'), '(11) 3333-4444');
});
