/* =====================================================================
 * MÁQUINAS DE ESTADO (4.5, 4.6) — transições inválidas são rejeitadas,
 * nunca silenciosamente ignoradas. Toda mudança gera evento com autor.
 * ===================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rbac.js'));
  else root.Workflow = factory(root.Rbac);
})(typeof self !== 'undefined' ? self : this, function (Rbac) {
  'use strict';

  var QUOTE_STATUS = {
    draft: { label: 'Rascunho', tone: 'neutral', order: 1 },
    pending_review: { label: 'Aguardando análise', tone: 'warn', order: 2 },
    sent: { label: 'Enviado', tone: 'info', order: 3 },
    pending_approval: { label: 'Aguardando aprovação', tone: 'info', order: 4 },
    approved: { label: 'Aprovado', tone: 'ok', order: 5 },
    rejected: { label: 'Recusado', tone: 'bad', order: 6 },
    expired: { label: 'Expirado', tone: 'bad', order: 7 },
    converted: { label: 'Convertido em pedido', tone: 'ok', order: 8 }
  };

  var QUOTE_TRANSITIONS = {
    draft: [
      { to: 'pending_review', label: 'Enviar para análise', permission: 'quote.create', guard: 'hasItems' },
      { to: 'sent', label: 'Enviar ao cliente', permission: 'quote.send', guard: 'hasPricedItems' }
    ],
    pending_review: [
      { to: 'sent', label: 'Analisado — enviar ao cliente', permission: 'quote.send', guard: 'hasPricedItems' },
      { to: 'draft', label: 'Devolver para ajuste', permission: 'quote.create' },
      { to: 'rejected', label: 'Recusar internamente', permission: 'quote.send' }
    ],
    sent: [
      { to: 'pending_approval', label: 'Cliente analisando', permission: 'quote.send' },
      { to: 'approved', label: 'Cliente aprovou', permission: 'quote.approve' },
      { to: 'rejected', label: 'Cliente recusou', permission: 'quote.approve' },
      { to: 'expired', label: 'Marcar como expirado', permission: 'quote.send' },
      { to: 'draft', label: 'Reabrir para ajuste', permission: 'quote.create' }
    ],
    pending_approval: [
      { to: 'approved', label: 'Cliente aprovou', permission: 'quote.approve' },
      { to: 'rejected', label: 'Cliente recusou', permission: 'quote.approve' },
      { to: 'expired', label: 'Marcar como expirado', permission: 'quote.send' }
    ],
    approved: [
      { to: 'converted', label: 'Converter em pedido', permission: 'quote.convert', guard: 'hasPricedItems' }
    ],
    rejected: [{ to: 'draft', label: 'Reabrir', permission: 'quote.create' }],
    expired: [{ to: 'draft', label: 'Reabrir e recalcular', permission: 'quote.create' }],
    converted: []
  };

  var ORDER_STATUS = {
    pending_confirmation: { label: 'Aguardando confirmação', tone: 'warn', stage: 'comercial', order: 1 },
    pending_payment: { label: 'Aguardando pagamento', tone: 'warn', stage: 'comercial', order: 2 },
    pending_production: { label: 'Aguardando agendamento', tone: 'info', stage: 'producao', order: 3 },
    in_production: { label: 'Em aplicação', tone: 'info', stage: 'producao', order: 4 },
    in_finishing: { label: 'Acabamento no local', tone: 'info', stage: 'producao', order: 5 },
    in_review: { label: 'Conferência com o cliente', tone: 'info', stage: 'producao', order: 6 },
    ready: { label: 'Serviço concluído', tone: 'ok', stage: 'entrega', order: 7 },
    pending_pickup: { label: 'Aguardando o cliente', tone: 'ok', stage: 'entrega', order: 8 },
    in_transit: { label: 'Equipe a caminho', tone: 'ok', stage: 'entrega', order: 9 },
    delivered: { label: 'Finalizado', tone: 'ok', stage: 'fim', order: 10 },
    cancelled: { label: 'Cancelado', tone: 'bad', stage: 'fim', order: 11 }
  };

  var ORDER_TRANSITIONS = {
    pending_confirmation: [
      { to: 'pending_payment', label: 'Confirmar — cobrar sinal', permission: 'order.status' },
      { to: 'pending_production', label: 'Confirmar — liberar agendamento', permission: 'order.status', guard: 'paymentSatisfied' },
      { to: 'cancelled', label: 'Cancelar', permission: 'order.cancel' }
    ],
    pending_payment: [
      { to: 'pending_production', label: 'Pagamento confirmado — pode agendar', permission: 'order.status', guard: 'paymentSatisfied' },
      { to: 'cancelled', label: 'Cancelar', permission: 'order.cancel' }
    ],
    pending_production: [
      { to: 'in_production', label: 'Iniciar aplicação', permission: 'production.update', guard: 'artworkReady' },
      { to: 'cancelled', label: 'Cancelar', permission: 'order.cancel' }
    ],
    /* Caminho curto do dia a dia: agendar → instalar → concluir → finalizar.
     * As etapas marcadas "rara" continuam valendo (e os pedidos que já estão
     * nelas seguem normais), mas a tela só as mostra em "Outras etapas". */
    in_production: [
      { to: 'ready', label: 'Instalação concluída', permission: 'production.update' },
      { to: 'in_finishing', label: 'Passar para acabamento', permission: 'production.update', rara: true },
      { to: 'in_review', label: 'Conferir com o cliente', permission: 'production.update', rara: true },
      { to: 'cancelled', label: 'Cancelar', permission: 'order.cancel' }
    ],
    in_finishing: [
      { to: 'in_review', label: 'Conferir com o cliente', permission: 'production.update' },
      { to: 'in_production', label: 'Voltar para aplicação (retrabalho)', permission: 'production.update' }
    ],
    in_review: [
      { to: 'ready', label: 'Cliente aprovou — concluído', permission: 'production.update' },
      { to: 'in_production', label: 'Reprovado — refazer', permission: 'production.update' }
    ],
    ready: [
      { to: 'delivered', label: 'Finalizar serviço', permission: 'order.status', guard: 'fullyPaid' },
      { to: 'pending_pickup', label: 'Aguardando o cliente', permission: 'order.status', rara: true },
      { to: 'in_transit', label: 'Equipe saiu para o local', permission: 'order.status', rara: true }
    ],
    pending_pickup: [
      { to: 'delivered', label: 'Serviço entregue ao cliente', permission: 'order.status', guard: 'fullyPaid' },
      { to: 'in_transit', label: 'Equipe saiu para o local', permission: 'order.status' }
    ],
    in_transit: [{ to: 'delivered', label: 'Finalizar serviço', permission: 'order.status', guard: 'fullyPaid' }],
    delivered: [],
    cancelled: []
  };

  /* --------- guardas: regras de negócio que travam a transição --------- */
  var GUARDS = {
    /* Mandar para análise um orçamento sem nenhum item não analisa nada. */
    hasItems: function (entity) {
      return (entity.items || []).length ? null : 'O orçamento não tem itens.';
    },
    hasPricedItems: function (entity) {
      var items = entity.items || [];
      if (!items.length) return 'O orçamento não tem itens.';
      for (var i = 0; i < items.length; i++) {
        if (items[i].needsManualQuote && !entity.manualPriceOverride) return 'Item ' + (i + 1) + ' depende de orçamento manual. Informe o valor antes de enviar.';
        if (!Number.isInteger(items[i].priceTotalCents)) return 'Item ' + (i + 1) + ' está sem preço calculado.';
      }
      return null;
    },
    artworkReady: function (entity) {
      var items = entity.items || [];
      for (var i = 0; i < items.length; i++) {
        if (items[i].requiresArtwork && !items[i].artworkApproved) return 'Item ' + (i + 1) + ' aguarda aprovação da arte. A aplicação não começa sem isso.';
      }
      return null;
    },
    paymentSatisfied: function (entity) {
      var terms = entity.paymentTerms || {};
      var required = Number.isInteger(terms.depositBps) ? terms.depositBps : 5000;
      if (required <= 0) return null;
      var total = entity.grandTotalCents || 0;
      var paid = entity.paidCents || 0;
      if (total <= 0) return null;
      var needed = Math.ceil(total * required / 10000);
      if (paid < needed) return 'Falta receber o sinal para agendar: ' + (required / 100) + '% de ' + total / 100 + ' exige ' + (needed / 100).toFixed(2) + ' e consta ' + (paid / 100).toFixed(2) + '.';
      return null;
    },
    fullyPaid: function (entity) {
      var total = entity.grandTotalCents || 0, paid = entity.paidCents || 0;
      if (paid < total) return 'Saldo em aberto de ' + ((total - paid) / 100).toFixed(2) + '. Finaliza só após quitação.';
      return null;
    }
  };

  function listTransitions(kind, status) {
    var map = kind === 'quote' ? QUOTE_TRANSITIONS : ORDER_TRANSITIONS;
    return (map[status] || []).slice();
  }

  /* Retorna {allowed, reason, transition}. Nunca lança por transição
   * inválida — o chamador decide como mostrar. Lança só por erro de uso. */
  function evaluate(kind, entity, toStatus, role) {
    if (!entity || typeof entity.status !== 'string') throw new TypeError('entidade sem status');
    var map = kind === 'quote' ? QUOTE_TRANSITIONS : ORDER_TRANSITIONS;
    var statuses = kind === 'quote' ? QUOTE_STATUS : ORDER_STATUS;
    if (!statuses[toStatus]) return { allowed: false, reason: 'Status "' + toStatus + '" não existe.' };
    var available = map[entity.status] || [];
    var t = null;
    for (var i = 0; i < available.length; i++) if (available[i].to === toStatus) { t = available[i]; break; }
    if (!t) return {
      allowed: false,
      reason: 'Transição inválida: ' + (statuses[entity.status] ? statuses[entity.status].label : entity.status) +
        ' não vai para ' + statuses[toStatus].label + '.'
    };
    if (role && !Rbac.can(role, t.permission)) return { allowed: false, reason: 'Sua função não pode executar "' + t.label + '".', transition: t };
    if (t.guard) {
      var problem = GUARDS[t.guard](entity);
      if (problem) return { allowed: false, reason: problem, transition: t };
    }
    return { allowed: true, reason: null, transition: t };
  }

  // Aplica a transição produzindo uma NOVA entidade. Não muta a original.
  function apply(kind, entity, toStatus, ctx) {
    ctx = ctx || {};
    var res = evaluate(kind, entity, toStatus, ctx.role);
    if (!res.allowed) { var e = new Error(res.reason); e.code = 'TRANSITION_REJECTED'; throw e; }
    var next = JSON.parse(JSON.stringify(entity));
    next.status = toStatus;
    next.updatedAt = ctx.now || entity.updatedAt;
    next.events = (next.events || []).concat([{
      at: ctx.now || null,
      from: entity.status,
      to: toStatus,
      actorId: ctx.actorId || null,
      actorRole: ctx.role || null,
      note: ctx.note || '',
      label: res.transition.label
    }]);
    return next;
  }

  function isExpired(quote, nowIso) {
    if (!quote || !quote.validUntil) return false;
    if (['approved', 'converted', 'rejected'].indexOf(quote.status) >= 0) return false;
    return String(nowIso) > String(quote.validUntil);
  }

  // Orçamento esperando o cliente: quantos dias inteiros (24 h) desde o último
  // contato, que é o envio ao cliente ou o último lembrete registrado.
  // null quando o orçamento não está esperando resposta.
  var LEMBRETE_DIAS = 3;
  function diasSemResposta(quote, nowIso) {
    if (!quote || ['sent', 'pending_approval'].indexOf(quote.status) < 0) return null;
    var ultimo = null;
    (quote.events || []).forEach(function (ev) {
      if (ev && ev.at && (ev.to === 'sent' || ev.kind === 'lembrete') && (!ultimo || String(ev.at) > ultimo)) ultimo = String(ev.at);
    });
    ultimo = ultimo || quote.updatedAt || quote.createdAt;
    var a = Date.parse(ultimo), b = Date.parse(nowIso);
    if (!isFinite(a) || !isFinite(b)) return null;
    return Math.max(0, Math.floor((b - a) / 86400000));
  }

  // Registra no histórico que o cliente foi lembrado. Não muda o status.
  function registrarLembrete(quote, ctx) {
    ctx = ctx || {};
    var next = JSON.parse(JSON.stringify(quote));
    next.events = (next.events || []).concat([{
      at: ctx.now || null, from: quote.status, to: quote.status, kind: 'lembrete',
      actorId: ctx.actorId || null, actorRole: ctx.role || null, note: '',
      label: 'Lembrete enviado ao cliente'
    }]);
    return next;
  }

  // Editar um orçamento que já saiu do rascunho: volta para rascunho (onde
  // cliente, itens, datas e valores se alteram) e fica no histórico.
  // Orçamento que já virou pedido não reabre: o pedido é a cópia que vale.
  function reabrirParaEditar(quote, ctx) {
    ctx = ctx || {};
    if (!quote || quote.status === 'converted') {
      var e = new Error('Este orçamento já virou pedido. Altere o pedido, ou exclua o pedido para editar o orçamento.');
      e.code = 'TRANSITION_REJECTED'; throw e;
    }
    var next = JSON.parse(JSON.stringify(quote));
    if (quote.status === 'draft') return next;
    next.status = 'draft';
    next.events = (next.events || []).concat([{
      at: ctx.now || null, from: quote.status, to: 'draft', kind: 'reabertura',
      actorId: ctx.actorId || null, actorRole: ctx.role || null, note: '',
      label: 'Reaberto para edição'
    }]);
    return next;
  }

  // Pedido excluído (só sem pagamento): o orçamento de origem deixa de ser
  // "virou pedido" e volta a aprovado, para poder ser editado ou convertido.
  function desfazerConversao(quote, orderNumber, ctx) {
    ctx = ctx || {};
    var next = JSON.parse(JSON.stringify(quote));
    if (quote.status !== 'converted') return next;
    next.status = 'approved';
    delete next.orderId; delete next.orderNumber;
    next.events = (next.events || []).concat([{
      at: ctx.now || null, from: 'converted', to: 'approved', kind: 'pedido-excluido',
      actorId: ctx.actorId || null, actorRole: ctx.role || null, note: '',
      label: 'Pedido ' + (orderNumber || '') + ' excluído: orçamento volta a aprovado'
    }]);
    return next;
  }

  // Numeração sequencial legível por ano, por organização.
  function nextNumber(prefix, year, lastSeq) {
    var seq = (Number.isInteger(lastSeq) ? lastSeq : 0) + 1;
    return prefix + '-' + year + '-' + String(10000 + seq).slice(1);
  }

  return {
    QUOTE_STATUS: QUOTE_STATUS, ORDER_STATUS: ORDER_STATUS,
    QUOTE_TRANSITIONS: QUOTE_TRANSITIONS, ORDER_TRANSITIONS: ORDER_TRANSITIONS,
    GUARDS: GUARDS,
    listTransitions: listTransitions, evaluate: evaluate, apply: apply,
    isExpired: isExpired, nextNumber: nextNumber,
    LEMBRETE_DIAS: LEMBRETE_DIAS, diasSemResposta: diasSemResposta, registrarLembrete: registrarLembrete,
    reabrirParaEditar: reabrirParaEditar, desfazerConversao: desfazerConversao
  };
});
