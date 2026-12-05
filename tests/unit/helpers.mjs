// Carrega os módulos de núcleo exatamente como estão em src/core (UMD).
// Os testes desta pasta foram RECONSTRUÍDOS em 2026-12: a suíte original
// (291 testes) não foi preservada. Eles verificam as regras de negócio
// documentadas em docs/REGRAS-DE-NEGOCIO.md contra o código real.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
export const D = require('../../src/core/domain.js');
export const Pricing = require('../../src/core/pricing.js');
export const Rbac = require('../../src/core/rbac.js');
export const Workflow = require('../../src/core/workflow.js');
export const Publico = require('../../src/core/publico.js');
export const Seed = require('../../src/core/seed.js');

export const tabelaPublica = JSON.parse(
  readFileSync(new URL('../../public/precos-publicos.json', import.meta.url), 'utf8'));

// Regra de preço mínima para os testes do motor. Valores escolhidos para
// conta fácil; não são os preços do proprietário.
export function regra(over = {}) {
  return {
    id: 'rule_t', version: 3, status: 'active',
    rounding: { stepCents: 1000, mode: 'up' },
    models: {
      vinil: { id: 'vinil', name: 'Vinil', priceM2Cents: 10000, costM2Cents: 4000 },
      semPreco: { id: 'semPreco', name: 'Sem preço', priceM2Cents: 0, costM2Cents: 0 }
    },
    travel: { defaultMode: 'separate', zones: { a: { id: 'a', name: 'Zona A', valueCents: 1500 } } },
    visit: { valueCents: 3000, deductible: true },
    taxes: { bps: 0 }, fees: { bps: 0 }, policy: { minMarginBps: 0 }, quantityBreaks: [],
    ...over
  };
}

export function servicoArea(over = {}) {
  return { id: 's_area', name: 'Área', basis: 'area', status: 'active', allowedModels: ['vinil'],
    priceCents: 0, costCents: 0, minPriceCents: 0, ...over };
}

export function servicoFixo(over = {}) {
  return { id: 's_fix', name: 'Fixo', basis: 'fixed', status: 'active', priceCents: 18000, costCents: 0, ...over };
}
