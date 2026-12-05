/* =====================================================================
 * ESTRUTURA INICIAL — INSTALADOR DE ADESIVOS
 *
 * Os PREÇOS são do Denys. Aqui vai só a estrutura, com um único valor
 * preenchido: o que ele informou (adesivo no vidro traseiro, R$ 180).
 * Todo o resto nasce ZERADO de propósito, e o sistema marca cada item
 * sem preço para ele preencher. Nenhum valor é inventado.
 * ===================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Seed = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ORG_ID = 'org_dn';

  var priceRuleV1 = {
    id: 'rule_v1', organizationId: ORG_ID, version: 1,
    label: 'Versão 1 — preços a definir',
    validated: false, status: 'active', currency: 'BRL',
    notes: 'Estrutura criada. Os preços por m² de cada modelo e os valores de deslocamento são definidos por você.',
    rounding: { stepCents: 1000, mode: 'up' },

    /* Modelos de adesivo. Preço de venda por m² e custo por m², ambos
     * definidos por ele. O custo é opcional e só serve para a margem. */
    models: {
      perfurado: { id: 'perfurado', name: 'Adesivo perfurado', priceM2Cents: 0, costM2Cents: 0, note: 'one way vision, vitrine e vidro de veículo' },
      vinil: { id: 'vinil', name: 'Adesivo em vinil', priceM2Cents: 0, costM2Cents: 0, note: 'impresso, para superfície lisa' },
      recorte: { id: 'recorte', name: 'Adesivo em recorte', priceM2Cents: 0, costM2Cents: 0, note: 'vinil de cor sólida, recortado eletronicamente' },
      papel_parede: { id: 'papel_parede', name: 'Papel de parede', priceM2Cents: 0, costM2Cents: 0, note: 'incluído porque você instala; apague se não quiser' }
    },

    /* Deslocamento: valor por região, definido por ele. Sem margem. */
    travel: {
      defaultMode: 'separate',
      zones: {
        diadema: { id: 'diadema', name: 'Diadema', valueCents: 0 },
        abc: { id: 'abc', name: 'ABC (S. André, S. Bernardo, S. Caetano)', valueCents: 0 },
        jabaquara: { id: 'jabaquara', name: 'Jabaquara / Conceição', valueCents: 0 },
        sp_capital: { id: 'sp_capital', name: 'São Paulo capital (demais)', valueCents: 0 },
        fora: { id: 'fora', name: 'Fora da região', valueCents: 0 }
      }
    },
    visit: { valueCents: 0, deductible: true },

    taxes: { bps: 0, label: 'Tributos sobre a venda — informe o seu' },
    fees: { bps: 0, label: 'Taxa de cartão ou gateway — informe a sua' },
    policy: { minMarginBps: 0, minOrderCents: 0 },
    quantityBreaks: []
  };

  /* Serviços. basis 'fixed' = preço fechado com material incluso.
   * basis 'area' = metragem x preço por m² do modelo escolhido. */
  var products = [
    {
      id: 's_vidro_traseiro', organizationId: ORG_ID,
      name: 'Instalação de adesivo no vidro traseiro do carro',
      category: 'Veículo', basis: 'fixed', status: 'active',
      description: 'Preço fechado, material incluso.',
      priceCents: 18000, costCents: 0,
      requiresArtwork: true, requiresVisit: false, leadTimeDays: 2
    },
    {
      id: 's_env_geladeira', organizationId: ORG_ID,
      name: 'Envelopamento de geladeira',
      category: 'Envelopamento', basis: 'fixed', status: 'active',
      description: 'Preço fechado, material incluso.',
      priceCents: 0, costCents: 0,
      requiresArtwork: false, requiresVisit: false, leadTimeDays: 3
    },
    {
      id: 's_env_veiculo', organizationId: ORG_ID,
      name: 'Envelopamento de veículo',
      category: 'Envelopamento', basis: 'fixed', status: 'active',
      description: 'Preço fechado por tipo de veículo. Duplique este serviço para cada porte que você atende.',
      priceCents: 0, costCents: 0,
      requiresArtwork: false, requiresVisit: true, leadTimeDays: 7
    },
    {
      id: 's_papel_parede', organizationId: ORG_ID,
      name: 'Instalação de papel de parede',
      category: 'Papel de parede', basis: 'area', status: 'active',
      description: 'Medido por parede. Valor vem do preço por m² do modelo.',
      allowedModels: ['papel_parede'], priceCents: 0, costCents: 0,
      minPriceCents: 0, minBillableMm2: 0,
      requiresArtwork: false, requiresVisit: true, leadTimeDays: 5
    },
    {
      id: 's_vidro_empresa', organizationId: ORG_ID,
      name: 'Adesivo em porta e vidro de empresa',
      category: 'Vidro', basis: 'area', status: 'active',
      description: 'Porta de vidro, divisória e vitrine. Medido por peça.',
      allowedModels: ['vinil', 'recorte', 'perfurado'], priceCents: 0, costCents: 0,
      minPriceCents: 0, minBillableMm2: 0,
      requiresArtwork: true, requiresVisit: false, leadTimeDays: 3
    },
    {
      id: 's_vitrine_perfurado', organizationId: ORG_ID,
      name: 'Vidro perfurado em vitrine',
      category: 'Vidro', basis: 'area', status: 'active',
      description: 'One way vision aplicado em vitrine.',
      allowedModels: ['perfurado'], priceCents: 0, costCents: 0,
      minPriceCents: 0, minBillableMm2: 0,
      requiresArtwork: true, requiresVisit: false, leadTimeDays: 4
    },
    {
      id: 's_fachada', organizationId: ORG_ID,
      name: 'Fachada e comunicação visual de empresa',
      category: 'Comunicação visual', basis: 'area', status: 'active',
      description: 'Adesivagem de fachada, testeira e painel.',
      allowedModels: ['vinil', 'recorte', 'perfurado'], priceCents: 0, costCents: 0,
      minPriceCents: 0, minBillableMm2: 0,
      requiresArtwork: true, requiresVisit: true, leadTimeDays: 7
    },
    {
      id: 's_projeto_especial', organizationId: ORG_ID,
      name: 'Projeto especial (orçar no local)',
      category: 'Serviços', basis: 'manual', status: 'active',
      description: 'Vai medir e definir o valor na hora.',
      priceCents: 0, costCents: 0,
      requiresArtwork: false, requiresVisit: true, leadTimeDays: 10
    }
  ];

  var organization = {
    id: ORG_ID, name: 'DN Soluções Personalizadas', slug: 'dn-solucoes',
    document: '', status: 'active',
    settings: {
      quotePrefix: 'ORC', orderPrefix: 'OS', quoteValidityDays: 15,
      brand: { primary: '#1d4ed8', accent: '#dc2626', ink: '#0b0f19' },
      paymentTerms: { depositBps: 5000, note: 'Sinal de 50% para agendar a aplicação. Saldo na conclusão do serviço.' },
      delivery: { note: 'Atendimento em Diadema, ABC e Jabaquara. Demais regiões mediante deslocamento.' },
      contact: { whatsapp: '(11) 93938-6682' }
    }
  };

  return { ORG_ID: ORG_ID, priceRuleV1: priceRuleV1, products: products, organization: organization };
});
