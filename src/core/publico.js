/* =====================================================================
 * TABELA PÚBLICA
 *
 * O que o cliente pode ver. Uma função só, usada em dois lugares:
 * pelo gerador que escreve precos-publicos.json e pelo gestor, que
 * recalcula a partir dos dados vivos para avisar quando o que está
 * publicado ficou velho. Duas implementações separadas divergiriam, e
 * a divergência apareceria como preço errado na frente do cliente.
 *
 * Nada de custo, margem, imposto ou taxa entra aqui. A lista de campos
 * é explícita por isso: copiar o objeto inteiro deixaria vazar.
 * ===================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Publico = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FORMATO = 'dn-precos-publicos';
  var VERSAO = 1;

  function inteiro(v) { return typeof v === 'number' && isFinite(v) && Math.floor(v) === v; }

  /* A InfiniteTag é o apelido da conta, escrito com $ no app da InfinitePay.
   * Na URL ela vai sem o $. Aceita o que ele digitar dos dois jeitos. */
  function limparTag(t) {
    return String(t || '').trim().replace(/^\$+/, '').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 40);
  }

  /* Valor mínimo que a InfinitePay aceita em qualquer cobrança. */
  var MINIMO_CENTAVOS = 100;

  /* pay.infinitepay.io/<tag>/<valor com vírgula>
   * Formato tirado do exemplo da própria InfinitePay, não de documentação
   * formal: precisa de um teste de R$ 1,00 antes de ir para cliente. */
  function linkPagamento(tag, centavos) {
    var t = limparTag(tag);
    if (!t) return null;
    if (!inteiro(centavos) || centavos < MINIMO_CENTAVOS) return null;
    var valor = (centavos / 100).toFixed(2).replace('.', ',');
    return 'https://pay.infinitepay.io/' + encodeURIComponent(t) + '/' + valor;
  }
  function digitos(s) { return String(s || '').replace(/\D/g, ''); }

  function construir(regra, servicos, org) {
    if (!regra) return null;
    var modelos = {}, escondidos = [];
    Object.keys(regra.models || {}).sort().forEach(function (k) {
      var m = regra.models[k];
      /* material sem preço de venda não vai para o cliente: ele veria
       * R$ 0,00 e pediria de graça */
      if (!inteiro(m.priceM2Cents) || m.priceM2Cents <= 0) { escondidos.push(m.name || k); return; }
      modelos[k] = { id: k, name: m.name, note: m.note || '', priceM2Cents: m.priceM2Cents };
    });

    var fora = [];
    var lista = (servicos || []).filter(function (p) { return p.status === 'active'; }).map(function (p) {
      return {
        id: p.id, name: p.name, description: p.description || '', category: p.category || '',
        basis: p.basis,
        /* vale para as duas bases: em serviço por m² o motor soma este
         * valor como mão de obra, por cima do material */
        priceCents: inteiro(p.priceCents) ? p.priceCents : 0,
        minPriceCents: inteiro(p.minPriceCents) ? p.minPriceCents : 0,
        allowedModels: (p.allowedModels || []).filter(function (id) { return !!modelos[id]; }),
        leadTimeDays: inteiro(p.leadTimeDays) ? p.leadTimeDays : 3,
        requiresArtwork: !!p.requiresArtwork, requiresVisit: !!p.requiresVisit
      };
    }).filter(function (s) {
      if (s.basis === 'area' && s.allowedModels.length === 0) { fora.push(s.name + ' (nenhum material com preço)'); return false; }
      if (s.basis === 'fixed' && s.priceCents <= 0) { fora.push(s.name + ' (sem preço fechado)'); return false; }
      if (s.basis === 'manual') { fora.push(s.name + ' (orçado no local)'); return false; }
      return true;
    });

    var zonas = Object.keys((regra.travel && regra.travel.zones) || {}).sort().map(function (k) {
      var z = regra.travel.zones[k];
      return { id: k, name: z.name, valueCents: inteiro(z.valueCents) ? z.valueCents : 0, definido: z.valueCents > 0 };
    });

    var o = org || {}, st = o.settings || {};
    var pt = st.paymentTerms || {}, ct = st.contact || {};

    var tab = {
      format: FORMATO, version: VERSAO,
      ruleId: regra.id, ruleVersion: regra.version, ruleLabel: regra.label || '',
      org: {
        name: o.name || '', 
        whatsapp: digitos(ct.whatsapp) ? '55' + digitos(ct.whatsapp) : '',
        whatsappShow: ct.whatsapp || ''
      },
      policy: {
        depositBps: inteiro(pt.depositBps) ? pt.depositBps : 5000,
        paymentNote: pt.note || '',
        validityDays: inteiro(st.quoteValidityDays) ? st.quoteValidityDays : 5,
        minLeadDays: 3,
        rounding: {
          stepCents: (regra.rounding && regra.rounding.stepCents) || 1,
          mode: (regra.rounding && regra.rounding.mode) || 'up'
        }
      },
      infiniteTag: limparTag(st.infiniteTag),
      models: modelos,
      services: lista,
      travel: { defaultMode: (regra.travel && regra.travel.defaultMode) || 'separate', zones: zonas },
      visit: {
        valueCents: (regra.visit && regra.visit.valueCents) || 0,
        deductible: !!(regra.visit && regra.visit.deductible)
      }
    };
    tab.fingerprint = impressaoDigital(tab);
    return { tabela: tab, escondidos: escondidos, foraDoAr: fora };
  }

  /* Só o que muda o que o cliente vê entra na impressão digital.
   * publishedAt não entra: republicar sem mudar nada não pode acusar
   * diferença. */
  function impressaoDigital(tab) {
    var base = JSON.stringify({
      m: tab.models, s: tab.services, t: tab.travel,
      v: tab.visit, p: tab.policy, u: tab.infiniteTag, o: tab.org
    });
    var h = 0x811c9dc5;
    for (var i = 0; i < base.length; i++) {
      h ^= base.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return ('0000000' + h.toString(16)).slice(-8);
  }

  return {
    FORMATO: FORMATO, VERSAO: VERSAO, MINIMO_CENTAVOS: MINIMO_CENTAVOS,
    construir: construir, impressaoDigital: impressaoDigital,
    limparTag: limparTag, linkPagamento: linkPagamento
  };
});
