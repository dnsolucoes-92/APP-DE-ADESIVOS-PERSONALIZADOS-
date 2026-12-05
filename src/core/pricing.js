/* =====================================================================
 * MOTOR DE PREÇO — INSTALADOR DE ADESIVOS
 *
 * REGRA FUNDAMENTAL: o sistema NÃO calcula preço. O preço é do Denys.
 * Ele digita, o sistema registra, soma, aplica desconto que ele mandou,
 * arredonda como ele mandou e mostra a margem. Em nenhum ponto um
 * número de venda nasce de uma fórmula de custo.
 *
 * Duas formas de cobrar:
 *   fixed — preço fechado do serviço, já com material (ex.: adesivo no
 *           vidro traseiro, R$ 180). Um valor, digitado por ele.
 *   area  — metragem x preço por m² DO MODELO DE ADESIVO, também
 *           digitado por ele.
 *   manual— sem preço: vai medir e definir depois.
 *
 * Custo é OPCIONAL e serve só para mostrar margem. Sem custo informado,
 * o sistema diz que não sabe a margem em vez de inventar uma.
 *
 * Dinheiro em centavos inteiros; percentual em basis points.
 * ===================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./domain.js'));
  else root.Pricing = factory(root.Domain);
})(typeof self !== 'undefined' ? self : this, function (D) {
  'use strict';

  var BPS = D.BPS;
  function err(code, message, field) { return { code: code, message: message, field: field || null }; }

  /* ---------------- validação ---------------- */
  function validateConfig(service, rule, config, quantity) {
    var errors = [], warnings = [], needsManual = false;

    if (!service) { errors.push(err('SERVICE_MISSING', 'Serviço não informado')); return { errors: errors, warnings: warnings, needsManualQuote: true }; }
    if (!rule) { errors.push(err('RULE_MISSING', 'Nenhuma tabela de preços ativa')); return { errors: errors, warnings: warnings, needsManualQuote: true }; }
    if (service.status && service.status !== 'active') errors.push(err('SERVICE_INACTIVE', 'Serviço desativado'));

    var basis = service.basis || 'fixed';
    if (!D.isInt(quantity) || quantity <= 0) errors.push(err('QTY_INVALID', 'Informe a quantidade', 'quantity'));

    if (basis === 'manual') {
      needsManual = true;
      warnings.push(err('MANUAL_PRICING', 'Serviço de orçar no local: você define o valor depois de ver.'));
    }

    if (basis === 'fixed') {
      if (!D.isInt(service.priceCents) || service.priceCents <= 0) {
        needsManual = true;
        warnings.push(err('PRICE_NOT_SET', 'Este serviço ainda está sem preço cadastrado. Defina em Configuração ou informe o valor à mão.', 'priceCents'));
      }
    }

    if (basis === 'area') {
      var w = config.widthMm, h = config.heightMm;
      if (!D.isInt(w) || w <= 0) errors.push(err('WIDTH_INVALID', 'Informe a largura', 'widthMm'));
      if (!D.isInt(h) || h <= 0) errors.push(err('HEIGHT_INVALID', 'Informe a altura', 'heightMm'));
      if (!config.modelId) errors.push(err('MODEL_REQUIRED', 'Selecione o modelo de adesivo', 'modelId'));
      else {
        var m = (rule.models || {})[config.modelId];
        if (!m) errors.push(err('MODEL_UNKNOWN', 'Modelo não existe na tabela v' + rule.version, 'modelId'));
        else {
          if (service.allowedModels && service.allowedModels.length && service.allowedModels.indexOf(config.modelId) < 0)
            errors.push(err('MODEL_NOT_ALLOWED', 'Modelo não previsto para este serviço', 'modelId'));
          if (!D.isInt(m.priceM2Cents) || m.priceM2Cents <= 0) {
            needsManual = true;
            warnings.push(err('MODEL_PRICE_NOT_SET', 'O modelo "' + (m.name || config.modelId) + '" está sem preço por m². Defina em Configuração.', 'modelId'));
          }
        }
      }
    }

    var mdb = config.__manualDiscountBps;
    if (D.isInt(mdb) && (mdb < 0 || mdb > 10000))
      errors.push(err('DISCOUNT_INVALID', 'Desconto deve estar entre 0% e 100%. Recebido: ' + D.formatBps(mdb) + '.', 'manualDiscountBps'));

    if (service.requiresVisit && !config.visitDone)
      warnings.push(err('VISIT_PENDING', 'Este serviço pede medição no local antes de virar ordem de serviço.'));
    if (service.requiresArtwork && !config.artworkAssetId && !config.artworkWaived)
      warnings.push(err('ARTWORK_PENDING', 'Falta a arte. O orçamento sai, mas a aplicação não começa sem ela.', 'artworkAssetId'));

    return { errors: errors, warnings: warnings, needsManualQuote: needsManual };
  }

  function resolveQuantityBreak(rule, quantity) {
    var breaks = (rule.quantityBreaks || []).slice().sort(function (a, b) { return a.minQty - b.minQty; });
    var applied = null;
    for (var i = 0; i < breaks.length; i++) if (quantity >= breaks[i].minQty) applied = breaks[i];
    return applied;
  }

  /* ---------------- composição do valor ---------------- */
  function price(input) {
    var service = input.service, rule = input.rule, config = input.config || {};
    var quantity = input.quantity;
    var manualDiscountBps = D.intOr(input.manualDiscountBps, 0);
    var surchargeCents = D.intOr(input.surchargeCents, 0);
    var overrideCents = D.isInt(input.overridePriceCents) ? input.overridePriceCents : null;

    var cfgV = config;
    if (manualDiscountBps !== 0) {
      cfgV = {}; for (var ck in config) cfgV[ck] = config[ck];
      cfgV.__manualDiscountBps = manualDiscountBps;
    }
    var v = validateConfig(service, rule, cfgV, quantity);

    var out = {
      ok: false, ruleVersion: rule ? rule.version : null, ruleId: rule ? rule.id : null,
      errors: v.errors, warnings: v.warnings,
      needsManualQuote: v.needsManualQuote && overrideCents === null,
      basis: service ? (service.basis || 'fixed') : null,
      lines: [], priceTotalCents: null, priceUnitCents: null,
      costTotalCents: null, costKnown: false,
      taxesCents: null, feesCents: null, grossProfitCents: null,
      marginRealizedBps: null, markupRealizedBps: null,
      discountCents: 0, appliedQuantityBreak: null, surchargeCents: surchargeCents,
      areaMm2PerUnit: null, areaMm2Total: null, priceSource: null, overrideUsed: overrideCents !== null
    };

    if (v.errors.length) return out;
    if (out.needsManualQuote) { out.ok = true; return out; }

    var basis = service.basis || 'fixed';
    var lines = [];
    function line(key, label, cents, detail) { lines.push({ key: key, label: label, cents: cents, detail: detail || '' }); }

    var base = 0, costBase = 0, costKnown = false;

    if (overrideCents !== null) {
      base = overrideCents;
      costKnown = D.isInt(service.costCents) && service.costCents > 0;
      if (costKnown) costBase = service.costCents * quantity;
      out.priceSource = 'manual';
      line('manual', 'Valor definido por você', base, quantity > 1 ? quantity + ' x ' + D.formatBRL(D.ceilDiv(base, quantity)) : '');
    } else if (basis === 'fixed') {
      base = service.priceCents * quantity;
      costKnown = D.isInt(service.costCents) && service.costCents > 0;
      if (costKnown) costBase = service.costCents * quantity;
      out.priceSource = 'servico';
      line('service', service.name, base,
        quantity + ' x ' + D.formatBRL(service.priceCents) + ' (preço fechado, material incluso)');
    } else {
      var model = rule.models[config.modelId];
      var areaUnit = D.areaMm2(config.widthMm, config.heightMm);
      var areaTotal = areaUnit * quantity;
      var minArea = D.intOr(service.minBillableMm2, 0);
      var billable = areaTotal < minArea ? minArea : areaTotal;
      out.areaMm2PerUnit = areaUnit; out.areaMm2Total = areaTotal;
      base = D.costFromAreaMm2(billable, model.priceM2Cents);
      costKnown = D.isInt(model.costM2Cents) && model.costM2Cents > 0;
      if (costKnown) costBase = D.costFromAreaMm2(billable, model.costM2Cents);
      out.priceSource = 'modelo';
      line('model', model.name, base,
        D.mm2ToM2Text(billable) + ' x ' + D.formatBRL(model.priceM2Cents) + '/m²'
        + (billable > areaTotal ? ' (mínimo de ' + D.mm2ToM2Text(minArea) + ')' : ''));
      if (D.isInt(service.priceCents) && service.priceCents > 0) {
        var extra = service.priceCents * quantity;
        base += extra;
        if (D.isInt(service.costCents) && service.costCents > 0) { costBase += service.costCents * quantity; costKnown = true; }
        line('service_fee', 'Instalação', extra,
          service.name + ' · ' + quantity + ' x ' + D.formatBRL(service.priceCents));
      }
    }

    var minPrice = D.intOr(service.minPriceCents, 0);
    if (minPrice && base < minPrice) {
      line('min_price', 'Ajuste para o mínimo do serviço', minPrice - base, 'mínimo de ' + D.formatBRL(minPrice));
      base = minPrice;
    }

    var qb = resolveQuantityBreak(rule, quantity);
    var qbCents = 0;
    if (qb && qb.discountBps) {
      qbCents = D.pct(base, qb.discountBps);
      out.appliedQuantityBreak = { minQty: qb.minQty, discountBps: qb.discountBps };
      line('qty_break', 'Desconto por quantidade (a partir de ' + qb.minQty + ')', -qbCents, D.formatBps(qb.discountBps));
    }
    var mdCents = manualDiscountBps ? D.pct(base - qbCents, manualDiscountBps) : 0;
    if (mdCents) line('discount', 'Desconto comercial', -mdCents, D.formatBps(manualDiscountBps));
    if (surchargeCents) line('surcharge', 'Acréscimo', surchargeCents, '');

    var afterDiscount = base - qbCents - mdCents + surchargeCents;
    if (afterDiscount < 0) afterDiscount = 0;

    var step = D.intOr((rule.rounding || {}).stepCents, 1);
    var total = ((rule.rounding || {}).mode === 'none') ? afterDiscount : D.ceilToStep(afterDiscount, step);
    if (total !== afterDiscount) line('rounding', 'Arredondamento', total - afterDiscount, 'para cima, múltiplo de ' + D.formatBRL(step));

    /* Margem: tributo e taxa saem do SEU bolso, porque o preço é seu e
     * não é inflado para cobri-los. Sem custo informado, não há margem
     * para mostrar — e o sistema diz isso em vez de chutar. */
    var taxBps = D.intOr((rule.taxes || {}).bps, 0);
    var feeBps = D.intOr((rule.fees || {}).bps, 0);
    var taxes = D.pct(total, taxBps);
    var fees = D.pct(total, feeBps);

    out.ok = true;
    out.lines = lines;
    out.priceTotalCents = total;
    out.priceUnitCents = D.ceilDiv(total, quantity);
    out.discountCents = qbCents + mdCents;
    out.quantityBreakDiscountCents = qbCents;
    out.manualDiscountCents = mdCents;
    out.taxesCents = taxes;
    out.feesCents = fees;
    out.costKnown = costKnown;
    out.costTotalCents = costKnown ? costBase : null;
    if (costKnown) {
      out.grossProfitCents = total - costBase - taxes - fees;
      out.marginRealizedBps = total > 0 ? D.roundDiv(out.grossProfitCents * BPS, total) : 0;
      out.markupRealizedBps = costBase > 0 ? D.roundDiv(total * BPS, costBase) : null;
      var minMargin = D.intOr((rule.policy || {}).minMarginBps, null);
      if (minMargin !== null && out.marginRealizedBps < minMargin)
        out.warnings.push(err('BELOW_MIN_MARGIN', 'Margem de ' + D.formatBps(out.marginRealizedBps) + ' abaixo do seu piso de ' + D.formatBps(minMargin) + '.'));
      if (out.grossProfitCents < 0)
        out.warnings.push(err('NEGATIVE_MARGIN', 'Este preço está abaixo do custo mais os impostos. Você perde ' + D.formatBRL(-out.grossProfitCents) + '.'));
    } else {
      out.warnings.push(err('COST_UNKNOWN', 'Sem custo cadastrado, a margem deste item não é calculada.'));
    }
    return out;
  }

  /* ---------------- deslocamento do orçamento ----------------
   * Valor que ele define por região. Nenhuma margem é aplicada:
   * o número que ele digitou é o número que aparece.
   *   separate — linha visível na proposta
   *   embedded — soma no total sem aparecer como linha
   *   none     — não cobra, e o sistema avisa
   */
  function priceTravel(rule, zoneId, mode) {
    var out = { zoneId: zoneId || null, zoneName: '', mode: mode || 'separate', valueCents: 0, chargedCents: 0, visibleToCustomer: false, warning: null };
    if (!rule || !rule.travel) return out;
    var zones = rule.travel.zones || {};
    if (!zoneId) { out.warning = err('ZONE_MISSING', 'Região de atendimento não definida: o deslocamento não entrou na conta.'); return out; }
    var zone = zones[zoneId];
    if (!zone) { out.warning = err('ZONE_UNKNOWN', 'Região "' + zoneId + '" não existe na tabela v' + rule.version + '.'); return out; }
    out.zoneName = zone.name;
    out.valueCents = D.intOr(zone.valueCents, 0);
    if (!out.mode) out.mode = rule.travel.defaultMode || 'separate';
    if (out.mode === 'none') {
      if (out.valueCents) out.warning = err('TRAVEL_NOT_CHARGED', 'Deslocamento de ' + D.formatBRL(out.valueCents) + ' não está sendo cobrado.');
      return out;
    }
    out.chargedCents = out.valueCents;
    out.visibleToCustomer = out.mode === 'separate';
    return out;
  }

  function marginToMarkup(marginBps) { if (marginBps >= BPS) return null; return D.roundDiv(BPS * BPS, BPS - marginBps); }
  function markupToMargin(markupBps) { if (!markupBps) return null; return D.roundDiv((markupBps - BPS) * BPS, markupBps); }

  return {
    price: price, validateConfig: validateConfig, resolveQuantityBreak: resolveQuantityBreak,
    priceTravel: priceTravel, marginToMarkup: marginToMarkup, markupToMargin: markupToMargin
  };
});
