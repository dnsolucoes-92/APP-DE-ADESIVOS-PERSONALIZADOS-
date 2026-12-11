/* =====================================================================
 * COMERCIAL — orçamentos, pedidos, clientes
 * O item de orçamento guarda o preço calculado E a versão da regra.
 * Mudar a tabela de custo amanhã não altera orçamento emitido ontem.
 * ===================================================================== */
var Commerce = (function () {
  'use strict';
  var h = UI.html, icon = UI.icon, S = Store;

  /* ---------------- item: snapshot de preço ---------------- */
  /* Um rascunho já vinculado a um cliente não recebe item novo sem
   * perguntar: senão um item do Cliente B entra calado no orçamento do
   * Cliente A, e o erro só aparece na hora de cobrar. */
  async function routeItem(item) {
    var draft = openDraft();
    if (!draft || !draft.customerId) return addItemToQuote(item);
    var cust = S.customerById(draft.customerId);
    return new Promise(function (resolve, reject) {
      var s = UI.sheet({
        title: 'Onde colocar este item?',
        subtitle: item.productName,
        body: UI.html`<p class="t-s">Você tem o rascunho <b>${draft.number}</b> aberto para
            <b>${cust ? cust.name : 'um cliente'}</b>, com ${(draft.items || []).length} item(ns).</p>
          ${UI.note('info', 'Se este item é para outro cliente, crie um orçamento novo. Item no orçamento errado só aparece na hora de cobrar.')}`,
        footerHtml: UI.html`<button class="btn" data-novo>Criar novo orçamento</button>
          <button class="btn btn-p" data-mesmo>Adicionar a ${draft.number}</button>`,
        onClose: function () { reject(new Error('cancelado')); }
      });
      var done = false;
      function finish(forceNew) {
        done = true;
        s.el.parentNode && s.el.parentNode.removeChild(s.el);
        document.body.style.overflow = '';
        addItemToQuote(item, forceNew).then(resolve, reject);
      }
      s.foot.querySelector('[data-novo]').onclick = function () { finish(true); };
      s.foot.querySelector('[data-mesmo]').onclick = function () { finish(false); };
    });
  }

  function buildItem(service, rule, cfg, qty, priced, artwork, discountBps, override) {
    return {
      itemId: S.newId('it'),
      productId: service.id, productName: service.name, productCategory: service.category,
      basis: service.basis || 'fixed',
      config: JSON.parse(JSON.stringify(cfg)), quantity: qty,
      ruleId: rule.id, ruleVersion: rule.version,
      needsManualQuote: !!priced.needsManualQuote,
      manualPriceCents: null,
      overridePriceCents: D.isInt(override) ? override : null,
      priceSource: priced.priceSource || null,
      priceTotalCents: priced.priceTotalCents, priceUnitCents: priced.priceUnitCents,
      costKnown: !!priced.costKnown, costTotalCents: priced.costTotalCents,
      taxesCents: priced.taxesCents, feesCents: priced.feesCents,
      grossProfitCents: priced.grossProfitCents,
      marginRealizedBps: priced.marginRealizedBps,
      manualDiscountBps: discountBps || 0,
      discountCents: priced.discountCents || 0,
      appliedQuantityBreak: priced.appliedQuantityBreak || null,
      lines: priced.lines || [],
      areaMm2Total: priced.areaMm2Total || null,
      requiresArtwork: !!service.requiresArtwork, requiresVisit: !!service.requiresVisit,
      artwork: artwork || null, artworkApproved: false, artworkReviewNote: '',
      leadTimeDays: service.leadTimeDays || null,
      pricedAt: new Date().toISOString()
    };
  }

  function itemValue(it) {
    if (it.needsManualQuote) return Number.isInteger(it.manualPriceCents) ? it.manualPriceCents : 0;
    return Number.isInteger(it.priceTotalCents) ? it.priceTotalCents : 0;
  }
  function itemCost(it) { return Number.isInteger(it.costTotalCents) ? it.costTotalCents : 0; }

  /* Deslocamento e visita são do ORÇAMENTO. E o custo do deslocamento
   * entra na margem mesmo quando você escolhe não cobrar: gasolina e
   * hora de estrada saem do seu bolso de qualquer jeito, e a margem
   * precisa dizer a verdade. */
  function ruleOf(entity) {
    var items = entity.items || [];
    for (var i = 0; i < items.length; i++) {
      var r = S.ruleByIdOrVersion(items[i].ruleId, items[i].ruleVersion);
      if (r) return r;
    }
    return S.activeRule();
  }

  function recalcTotals(entity) {
    var items = entity.items || [];
    var sub = items.reduce(function (s, it) { return s + itemValue(it); }, 0);
    var rule = ruleOf(entity);
    var travel = rule ? Pricing.priceTravel(rule, entity.travelZoneId, entity.travelMode)
      : { valueCents: 0, chargedCents: 0, visibleToCustomer: false, zoneName: '', warning: null, mode: entity.travelMode || 'separate' };

    entity.subtotalCents = sub;
    entity.travelMode = travel.mode;
    entity.travelZoneName = travel.zoneName || '';
    entity.travelValueCents = travel.valueCents;
    entity.travelChargedCents = travel.chargedCents;
    entity.travelVisible = travel.visibleToCustomer;
    entity.travelWarning = travel.warning ? travel.warning.message : null;
    entity.visitCreditCents = Number.isInteger(entity.visitCreditCents) ? entity.visitCreditCents : 0;
    /* visita técnica combinada e cobrada (não abatida): entra no total */
    entity.visitChargeCents = Number.isInteger(entity.visitChargeCents) && entity.visitChargeCents > 0 ? entity.visitChargeCents : 0;

    var billed = sub + travel.chargedCents + entity.visitChargeCents;
    entity.grandTotalCents = Math.max(0, billed - entity.visitCreditCents);
    /* Margem só existe se TODO item tiver custo cadastrado. Com um item
     * sem custo, a margem do orçamento seria uma mentira otimista. */
    var todosComCusto = items.length > 0 && items.every(function (it) { return it.costKnown; });
    entity.costKnown = todosComCusto;
    /* Auditoria I-05 (decisão do proprietário, 2026-12-06): deslocamento e
     * visita entram na conta. Impostos e taxa incidem também sobre o que é
     * cobrado deles, e o valor da tabela conta como custo (gasolina, hora
     * de estrada), cobrado ou não: eles cobrem o próprio custo, não geram
     * lucro, e a margem não sai otimista. */
    var extra = travel.chargedCents + entity.visitChargeCents;
    var taxes = items.reduce(function (s, it) { return s + (it.taxesCents || 0) + (it.feesCents || 0); }, 0);
    if (rule && extra > 0) {
      taxes += D.pct(extra, D.intOr((rule.taxes || {}).bps, 0)) + D.pct(extra, D.intOr((rule.fees || {}).bps, 0));
    }
    entity.taxesCents = taxes;
    entity.travelCostCents = travel.valueCents;
    if (todosComCusto) {
      entity.costTotalCents = items.reduce(function (s, it) { return s + itemCost(it); }, 0) + travel.valueCents + entity.visitChargeCents;
      /* a visita abatida já foi paga antes: a receita do serviço é o faturado */
      entity.grossProfitCents = billed - entity.costTotalCents - taxes;
      entity.marginRealizedBps = billed > 0 ? D.roundDiv(entity.grossProfitCents * 10000, billed) : 0;
    } else {
      entity.costTotalCents = null; entity.grossProfitCents = null; entity.marginRealizedBps = null;
    }
    entity.needsManualReview = items.some(function (it) { return it.needsManualQuote && !Number.isInteger(it.manualPriceCents); });
    return entity;
  }

  /* ---------------- orçamento: rascunho corrente ---------------- */
  function openDraft() {
    var mine = S.state.quotes.filter(function (q) {
      return q.status === 'draft' && q.createdBy === S.state.me.id;
    }).sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); });
    return mine[0] || null;
  }

  async function addItemToQuote(item, forceNew) {
    S.assertCan('quote.create');
    var q = forceNew ? null : openDraft();
    var isNew = false;
    if (!q) {
      isNew = true;
      var days = (S.state.org && S.state.org.settings && S.state.org.settings.quoteValidityDays) || 7;
      q = {
        id: S.newId('q'), number: await S.nextNumber('quote'), status: 'draft',
        customerId: null, items: [], notes: '',
        travelZoneId: null, travelMode: (S.activeRule() && S.activeRule().travel && S.activeRule().travel.defaultMode) || 'separate',
        visitCreditCents: 0,
        validUntil: UI.addDaysIso(UI.todayIso(), days), events: []
      };
    }
    q.items = (q.items || []).concat([item]);
    recalcTotals(q);
    await S.saveEntity('quote', q, isNew);
    await S.audit(isNew ? 'quote.create' : 'quote.item.add', 'quote', q.id,
      (isNew ? 'Orçamento ' + q.number + ' criado com ' : 'Item adicionado a ' + q.number + ': ') + item.productName);
    UI.toast(isNew ? 'Orçamento ' + q.number + ' criado.' : 'Item adicionado a ' + q.number + '.', 'ok');
    App.go('quotes', q.id);
    App.render();
    return q;
  }

  async function replaceItem(quoteId, itemId, item) {
    S.assertCan('quote.create');
    var q = S.quoteById(quoteId);
    if (!q) throw new Error('Orçamento não encontrado.');
    if (q.status !== 'draft' && q.status !== 'pending_review') throw new Error('Só é possível editar item de orçamento em rascunho ou em análise.');
    q.items = (q.items || []).map(function (it) { return it.itemId === itemId ? Object.assign(item, { itemId: itemId }) : it; });
    recalcTotals(q);
    await S.saveEntity('quote', q, false);
    await S.audit('quote.item.update', 'quote', q.id, 'Item recalculado: ' + item.productName);
    UI.toast('Item atualizado.', 'ok');
    App.render();
  }

  /* ---------------- linhas de lista ---------------- */
  function quoteRow(q) {
    var st = Workflow.QUOTE_STATUS[q.status] || { label: q.status, tone: 'neutral' };
    var cust = S.customerById(q.customerId);
    var expired = Workflow.isExpired(q, UI.todayIso());
    return h`<button class="item" data-act="open-quote" data-id="${q.id}">
      <div class="item-h"><div style="min-width:0">
        <div class="item-t">${q.number} ${cust ? '· ' + cust.name : UI.raw('<span class="muted">· sem cliente</span>')}</div>
        <div class="item-m">${(q.items || []).length} ite${(q.items || []).length === 1 ? 'm' : 'ns'} · ${UI.relative(q.updatedAt)}</div>
        <div class="row" style="margin-top:8px;gap:6px">
          ${UI.badge(st.tone, st.label)}
          ${expired ? UI.badge('bad', 'vencido') : ''}
          ${q.needsManualReview ? UI.badge('warn', 'valor a definir') : ''}
          ${precisaLembrete(q, new Date().toISOString(), UI.todayIso()) ? UI.badge('warn', 'sem resposta há ' + Workflow.diasSemResposta(q, new Date().toISOString()) + ' dias') : ''}
        </div></div>
        <div class="tr" style="flex:none"><div class="item-v">${D.formatBRL(q.grandTotalCents || 0)}</div>
          ${S.can('cost.view') && q.marginRealizedBps !== undefined ? h`<div class="muted t-xs" style="margin-top:3px">${D.formatBps(q.marginRealizedBps)}</div>` : ''}</div>
      </div></button>`;
  }

  function orderRow(o) {
    var st = Workflow.ORDER_STATUS[o.status] || { label: o.status, tone: 'neutral' };
    var cust = S.customerById(o.customerId);
    var paid = S.paidCentsOfOrder(o.id);
    var late = o.promisedDate && o.status !== 'delivered' && o.status !== 'cancelled' && String(o.promisedDate) < String(UI.todayIso());
    return h`<button class="item" data-act="open-order" data-id="${o.id}">
      <div class="item-h"><div style="min-width:0">
        <div class="item-t">${o.number} ${cust ? '· ' + cust.name : ''}</div>
        <div class="item-m">${o.promisedDate ? 'prazo ' + UI.dateBR(o.promisedDate) : 'sem prazo'} · ${(o.items || []).length} ite${(o.items || []).length === 1 ? 'm' : 'ns'}</div>
        <div class="row" style="margin-top:8px;gap:6px">
          ${UI.badge(st.tone, st.label)}
          ${late ? UI.badge('bad', 'atrasado') : ''}
          ${paid >= (o.grandTotalCents || 0) ? UI.badge('ok', 'quitado') : paid > 0 ? UI.badge('warn', 'sinal pago') : UI.badge('neutral', 'sem pagamento')}
        </div></div>
        <div class="tr" style="flex:none"><div class="item-v">${D.formatBRL(o.grandTotalCents || 0)}</div>
          ${paid > 0 && paid < (o.grandTotalCents || 0) ? h`<div class="muted t-xs" style="margin-top:3px">falta ${D.formatBRL(o.grandTotalCents - paid)}</div>` : ''}</div>
      </div></button>`;
  }

  App.on('open-quote', function (el) { App.go('quotes', el.getAttribute('data-id')); });
  App.on('open-order', function (el) { App.go('orders', el.getAttribute('data-id')); });

  /* ---------------- lista de orçamentos ---------------- */
  var qFilter = 'all';
  function viewQuotes() {
    var all = S.state.quotes.slice().sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); });
    var groups = { all: all.length };
    Object.keys(Workflow.QUOTE_STATUS).forEach(function (k) { groups[k] = all.filter(function (q) { return q.status === k; }).length; });
    var agora = new Date().toISOString(), hoje = UI.todayIso();
    var paraLembrar = all.filter(function (q) { return precisaLembrete(q, agora, hoje); });
    groups.lembrar = paraLembrar.length;
    if (qFilter === 'lembrar' && !paraLembrar.length) qFilter = 'all';
    var shown = qFilter === 'all' ? all : qFilter === 'lembrar' ? paraLembrar : all.filter(function (q) { return q.status === qFilter; });
    return h`
      <div class="sec-h"><div><h1>Orçamentos</h1><p>${all.length} no total</p></div>
        ${S.can('quote.create') ? h`<button class="btn btn-p btn-s" data-nav="catalog">${icon('plus', 14)}Novo</button>` : ''}</div>
      <div class="sec"><div class="segs">
        <button class="seg" aria-pressed="${qFilter === 'all' ? 'true' : 'false'}" data-act="qf" data-v="all">Todos <span class="n">${groups.all}</span></button>
        ${groups.lembrar ? h`<button class="seg" aria-pressed="${qFilter === 'lembrar' ? 'true' : 'false'}" data-act="qf" data-v="lembrar">Lembrar o cliente <span class="n">${groups.lembrar}</span></button>` : ''}
        ${Object.keys(Workflow.QUOTE_STATUS).filter(function (k) { return groups[k] > 0; }).map(function (k) {
          return h`<button class="seg" aria-pressed="${qFilter === k ? 'true' : 'false'}" data-act="qf" data-v="${k}">${Workflow.QUOTE_STATUS[k].label} <span class="n">${groups[k]}</span></button>`;
        })}
      </div></div>
      ${shown.length ? h`<div class="list">${shown.map(quoteRow)}</div>`
        : h`<div class="card">${UI.empty('quote', 'Nenhum orçamento aqui',
          qFilter === 'all' ? 'Abra o catálogo, configure um produto e o orçamento nasce automaticamente.' : 'Nenhum orçamento com esse status.',
          qFilter === 'all' && S.can('quote.create') ? h`<button class="btn btn-p" data-nav="catalog">Abrir catálogo</button>` : null)}</div>`}`;
  }
  App.on('qf', function (el) { qFilter = el.getAttribute('data-v'); App.render(); });
  /* vindo do Painel: abre a lista já filtrada nos que pedem lembrete */
  App.on('q-lista-lembrar', function () { qFilter = 'lembrar'; App.go('quotes'); });

  function precisaLembrete(q, agoraIso, hojeIso) {
    var d = Workflow.diasSemResposta(q, agoraIso);
    return d !== null && d >= Workflow.LEMBRETE_DIAS && !Workflow.isExpired(q, hojeIso);
  }

  /* ---------------- detalhe do orçamento ---------------- */
  function viewQuote(id) {
    var q = S.quoteById(id);
    if (!q) return h`<div class="card">${UI.empty('quote', 'Orçamento não encontrado', 'Ele pode ter sido removido.',
      h`<button class="btn" data-nav="quotes">Voltar</button>`)}</div>`;
    var st = Workflow.QUOTE_STATUS[q.status] || { label: q.status, tone: 'neutral' };
    var cust = S.customerById(q.customerId);
    var expired = Workflow.isExpired(q, UI.todayIso());
    var editable = q.status === 'draft' || q.status === 'pending_review';
    var showCost = S.can('cost.view');
    var trans = Workflow.listTransitions('quote', q.status).map(function (t) {
      return { t: t, res: Workflow.evaluate('quote', q, t.to, S.state.role) };
    }).filter(function (x) { return Rbac.can(S.state.role, x.t.permission); })
      /* Menos botão na frente de quem tem pressa: quem pode enviar direto
       * ao cliente não precisa de "Enviar para análise", e "Cliente
       * analisando" é só um passo intermediário que ninguém marcava. As
       * transições continuam existindo no fluxo (workflow.js). */
      .filter(function (x) {
        if (x.t.to === 'pending_review' && S.can('quote.send')) return false;
        if (q.status === 'sent' && x.t.to === 'pending_approval') return false;
        if (x.t.to === 'draft') return false; /* vira o botão "Editar orçamento" */
        return true;
      });

    return h`
      <button class="btn btn-s btn-ghost" style="margin-bottom:14px" data-nav="quotes">${icon('back', 14)}Orçamentos</button>
      <div class="sec-h"><div><h1>${q.number}</h1>
        <p>criado ${UI.dateTimeBR(q.createdAt)} · atualizado ${UI.relative(q.updatedAt)}</p></div>
        ${UI.badge(st.tone, st.label)}</div>

      ${expired ? h`<div class="sec">${UI.note('bad', h`A validade venceu em ${UI.dateBR(q.validUntil)}. Recalcule antes de reenviar: a tabela de custo pode ter mudado.`, 'Orçamento vencido')}</div>` : ''}
      ${q.needsManualReview ? h`<div class="sec">${UI.note('warn', 'Há item que depende de valor definido pela equipe. O orçamento não pode ser enviado assim.', 'Falta valor')}</div>` : ''}
      ${(q.items || []).some(function (it) { return it.ruleValidated === false; }) ? h`<div class="sec">${UI.note('warn', 'Itens precificados com tabela marcada como não validada.', 'Custo de referência')}</div>` : ''}

      ${!editable && q.status !== 'converted' && S.can('quote.create') ? h`<section class="sec"><div class="card card-p q-editar">
        <div style="min-width:0"><b>Precisa mudar algo?</b>
          <div class="muted t-s">Cliente, itens, datas e valores se alteram com o orçamento em edição. Depois é só enviar de novo.</div></div>
        <button class="btn btn-p" data-act="q-editar" data-id="${q.id}">${icon('edit', 14)}Editar orçamento</button>
      </div></section>` : ''}

      <section class="sec">
        <div class="card card-p">
          <div class="spread">
            <div style="min-width:0">
              <div class="muted t-xs b" style="text-transform:uppercase;letter-spacing:.04em">Cliente</div>
              <div class="b" style="margin-top:3px">${cust ? cust.name : 'Não definido'}</div>
              ${cust ? h`<div class="muted t-xs">${cust.document ? D.formatDocument(cust.document) + ' · ' : ''}${cust.phone ? D.formatPhone(cust.phone) : cust.email || ''}</div>` : ''}
            </div>
            ${S.can('quote.create') && editable ? h`<div class="row" style="gap:6px;flex:none">
              ${cust && S.can('customer.manage') ? h`<button class="btn btn-s" data-act="q-cust-edit" data-id="${q.id}">${icon('edit', 13)}Editar</button>` : ''}
              <button class="btn btn-s ${cust ? '' : 'btn-p'}" data-act="q-cust" data-id="${q.id}">${cust ? 'Trocar' : 'Definir cliente'}</button></div>` : ''}
          </div>
          <div class="hr"></div>
          <div class="grid g3" style="gap:10px">
            <div><div class="muted t-xs">Validade</div><div class="b t-s">${UI.dateBR(q.validUntil)}</div></div>
            <div><div class="muted t-xs">Instalação</div><div class="b t-s">${q.installDate ? UI.dateBR(q.installDate) : 'a combinar'}</div></div>
            <div><div class="muted t-xs">Prazo</div><div class="b t-s">${maxLead(q)
              ? maxLead(q) + ' dia' + (maxLead(q) === 1 ? '' : 's') + ' úteis' : '—'}</div></div>
          </div>
          ${editable && S.can('quote.create') ? h`<button class="btn btn-s" style="margin-top:12px" data-act="q-datas" data-id="${q.id}">${icon('clock', 14)}Alterar datas</button>` : ''}
        </div>
      </section>

      <section class="sec">
        <div class="sec-h"><h2>Itens</h2>
          ${editable && S.can('quote.create') ? h`<button class="btn btn-s" data-nav="catalog">${icon('plus', 14)}Adicionar</button>` : ''}</div>
        ${(q.items || []).length ? h`<div class="list">${(q.items || []).map(function (it) { return itemCard(q, it, editable, showCost); })}</div>`
          : h`<div class="card">${UI.empty('box', 'Nenhum item', 'Adicione produtos pelo catálogo.',
            h`<button class="btn btn-p" data-nav="catalog">Abrir catálogo</button>`)}</div>`}
      </section>

      <section class="sec">
        <div class="card card-p">
          <table class="brk">
            <tr><td>Subtotal dos serviços</td><td>${D.formatBRL(q.subtotalCents || 0)}</td></tr>
            ${q.travelChargedCents ? h`<tr><td>Deslocamento — ${q.travelZoneName || 'região'}
              <span class="d">${q.travelVisible ? 'cobrado à parte, sem margem' : 'embutido no preço: o cliente não vê esta linha'}</span></td>
              <td>${D.formatBRL(q.travelChargedCents)}</td></tr>`
              : h`<tr><td>Deslocamento<span class="d">${q.travelZoneId ? 'não está sendo cobrado' : 'região não definida'}</span></td><td>—</td></tr>`}
            ${q.visitChargeCents ? h`<tr><td>Visita técnica<span class="d">combinada e cobrada</span></td><td>${D.formatBRL(q.visitChargeCents)}</td></tr>` : ''}
            ${q.visitCreditCents ? h`<tr><td>Visita técnica abatida</td><td>−${D.formatBRL(q.visitCreditCents)}</td></tr>` : ''}
            <tr class="tot"><td>Total</td><td>${D.formatBRL(q.grandTotalCents || 0)}</td></tr>
          </table>
          ${q.travelWarning ? h`<div style="margin-top:10px">${UI.note('warn', q.travelWarning)}</div>` : ''}
          ${showCost ? h`<div class="row" style="margin-top:12px;gap:6px">
            ${q.costKnown
              ? h`${UI.badge('neutral', 'custo ' + D.formatBRL(q.costTotalCents))}
                  ${UI.badge(q.grossProfitCents >= 0 ? 'ok' : 'bad', 'margem ' + D.formatBps(q.marginRealizedBps))}
                  ${UI.badge('neutral', 'lucro ' + D.formatBRL(q.grossProfitCents))}`
              : UI.badge('warn', 'margem desconhecida — há item sem custo cadastrado')}
          </div>` : ''}
          ${editable && S.can('quote.create') ? h`<div class="row" style="margin-top:14px">
            <button class="btn btn-s" data-act="q-travel" data-id="${q.id}">${icon('box', 14)}Deslocamento</button>
            <button class="btn btn-s" data-act="q-visit" data-id="${q.id}">${icon('clock', 14)}Visita técnica</button>
            <button class="btn btn-s" data-act="q-note" data-id="${q.id}">${icon('edit', 14)}Observações</button>
          </div>` : ''}
        </div>
      </section>

      ${q.notes ? h`<section class="sec"><div class="card card-p">
        <div class="muted t-xs b" style="text-transform:uppercase;letter-spacing:.04em;margin-bottom:6px">Observações</div>
        <p class="t-s" style="white-space:pre-wrap">${q.notes}</p></div></section>` : ''}

      ${lembreteCard(q, expired)}

      <section class="sec">
        <div class="sec-h"><h2>Ações</h2></div>
        <div class="stack-s">
          ${trans.length ? trans.map(function (x) {
            return h`<button class="btn ${x.t.to === 'approved' || x.t.to === 'converted' ? 'btn-g' : x.t.to === 'rejected' ? 'btn-d' : 'btn-p'} btn-blk"
              data-act="q-trans" data-id="${q.id}" data-to="${x.t.to}" ${x.res.allowed ? '' : UI.raw('disabled')}>
              ${x.t.label}</button>
              ${!x.res.allowed ? h`<p class="t-xs" style="color:var(--bad);margin:-4px 0 6px;padding:0 2px">${x.res.reason}</p>` : ''}`;
          }) : h`<p class="muted t-s">Nenhuma ação disponível para o seu acesso neste status.</p>`}
          <div class="hr"></div>
          <div class="row">
            <button class="btn btn-s" data-act="q-print" data-id="${q.id}">${icon('print', 14)}Imprimir / PDF</button>
            ${S.hasDownloads() ? h`<button class="btn btn-s" data-act="q-download" data-id="${q.id}">${icon('file', 14)}Baixar</button>` : ''}
            <button class="btn btn-s" data-act="q-whats" data-id="${q.id}">${icon('whats', 14)}Texto p/ WhatsApp</button>
            ${Publico.limparTag(((S.state.org || {}).settings || {}).infiniteTag) ?
              h`<button class="btn btn-s" data-act="q-cobrar" data-id="${q.id}">${icon('money', 14)}Cobrar</button>` : ''}
          </div>
        </div>
      </section>

      ${(q.events || []).length ? h`<section class="sec">
        <div class="sec-h"><h2>Histórico</h2></div>
        <div class="card card-p"><ul class="tl">${(q.events || []).slice().reverse().map(function (ev) {
          return h`<li><b>${ev.label || (ev.from + ' → ' + ev.to)}</b>
            <div class="w">${UI.dateTimeBR(ev.at)} · ${(Rbac.ROLES[ev.actorRole] && Rbac.ROLES[ev.actorRole].label) || ev.actorRole || 'sistema'}</div>
            ${ev.note ? h`<div class="t-xs" style="margin-top:3px">${ev.note}</div>` : ''}</li>`;
        })}</ul></div></section>` : ''}

      ${S.can('quote.delete') ? h`<section class="sec"><div class="zona-perigo">
        ${pedidoDoOrcamento(q)
          ? h`<p class="muted t-s">Este orçamento virou o pedido ${pedidoDoOrcamento(q).number}. Para excluir, exclua o pedido primeiro.</p>`
          : h`<button class="btn btn-d btn-blk" data-act="q-excluir" data-id="${q.id}">${icon('trash', 14)}Excluir orçamento</button>
            <p class="muted t-xs" style="margin-top:6px">Some da lista para sempre. Use para orçamento de teste ou que não vale mais.</p>`}
      </div></section>` : ''}`;
  }

  /* pedido que nasceu deste orçamento e ainda existe */
  function pedidoDoOrcamento(q) {
    if (q.status !== 'converted') return null;
    return S.state.orders.filter(function (o) { return o.quoteId === q.id || (q.orderId && o.id === q.orderId); })[0] || null;
  }

  /* Orçamento parado esperando o cliente: um toque abre o WhatsApp com um
   * lembrete educado e registra no histórico, o que zera a contagem. */
  function lembreteCard(q, expired) {
    var dias = Workflow.diasSemResposta(q, new Date().toISOString());
    if (dias === null || expired || !S.can('quote.send')) return '';
    var parado = dias >= Workflow.LEMBRETE_DIAS;
    var cust = S.customerById(q.customerId);
    var temFone = !!(cust && D.onlyDigits(cust.phone || '').length >= 10);
    var quando = dias === 0 ? 'hoje' : dias === 1 ? 'há 1 dia' : 'há ' + dias + ' dias';
    return h`<section class="sec"><div class="card card-p lembrete ${parado ? 'lembrete-on' : ''}">
      <div class="lembrete-t"><b>${parado ? 'Cliente sem resposta' : 'Esperando o cliente'}</b>
        <span class="muted t-s">Último contato ${quando}.</span></div>
      ${parado ? h`<p class="t-s" style="margin:6px 0 10px">Um lembrete curto costuma trazer a resposta. A mensagem já vai pronta.</p>` : ''}
      <button class="btn ${parado ? 'btn-p' : 'btn-s'} ${parado ? 'btn-blk' : ''}" data-act="q-lembrar" data-id="${q.id}">
        ${icon('whats', 15)}${temFone ? 'Lembrar o cliente no WhatsApp' : 'Copiar lembrete'}</button>
      ${!temFone ? h`<p class="t-xs muted" style="margin-top:6px">Sem telefone no cliente: o texto é copiado para você mandar.</p>` : ''}
    </div></section>`;
  }

  function textoLembrete(q) {
    var org = S.state.org || {};
    var cust = S.customerById(q.customerId);
    var nome = cust && cust.name ? ' ' + String(cust.name).trim().split(/\s+/)[0] : '';
    return 'Olá' + nome + '! Tudo bem? Aqui é da ' + (org.name || 'DN') + '.\n\n'
      + 'Passando para saber se você conseguiu ver o orçamento ' + q.number
      + ' (' + D.formatBRL(q.grandTotalCents || 0) + ')'
      + (q.validUntil ? ', que vale até ' + UI.dateBR(q.validUntil) : '') + '.\n\n'
      + 'Se tiver alguma dúvida ou quiser ajustar medida, material ou data, é só me falar por aqui.';
  }

  App.on('q-lembrar', async function (el) {
    var q = S.quoteById(el.getAttribute('data-id'));
    if (!q) return;
    try { S.assertCan('quote.send'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var texto = textoLembrete(q);
    var cust = S.customerById(q.customerId);
    var fone = cust ? D.onlyDigits(cust.phone || '') : '';
    if (fone.length >= 10) {
      /* abre já, dentro do toque, para o navegador não bloquear a janela */
      window.open('https://wa.me/' + (fone.length <= 11 ? '55' : '') + fone + '?text=' + encodeURIComponent(texto), '_blank', 'noopener');
    } else {
      var copiou = false;
      try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(texto); copiou = true; } } catch (e) { /* segue */ }
      if (!copiou) {
        UI.sheet({ title: 'Lembrete para o cliente', subtitle: q.number,
          body: h`<div class="fld"><textarea readonly style="min-height:180px;font-size:13px">${texto}</textarea>
            <div class="hint">Copie o texto e mande para o cliente.</div></div>`,
          footerHtml: h`<button class="btn" data-sheet-close>Fechar</button>` });
      }
    }
    try {
      var next = Workflow.registrarLembrete(q, { role: S.state.role, actorId: S.state.me.id, now: new Date().toISOString() });
      await S.saveEntity('quote', next, false);
      await S.audit('quote.reminder', 'quote', q.id, q.number + ': lembrete enviado ao cliente');
      UI.toast(fone.length >= 10 ? 'Lembrete registrado no histórico.' : 'Lembrete copiado e registrado no histórico.', 'ok');
      App.render();
    } catch (err) { UI.toast('O lembrete saiu, mas não consegui registrar no histórico: ' + err.message, 'bad', 7000); }
  });

  function maxLead(entity) {
    return (entity.items || []).reduce(function (m, it) { return Math.max(m, it.leadTimeDays || 0); }, 0) || 0;
  }

  function cmText(mm) { return String(Math.round(mm) / 10).replace('.', ',') + ' cm'; }

  // Descrição do item, como ele apareceria na proposta.
  function specOf(it) {
    var cfg = it.config || {};
    var rule = S.ruleByIdOrVersion(it.ruleId, it.ruleVersion);
    var parts = [];
    if (cfg.widthMm && cfg.heightMm) parts.push(cmText(cfg.widthMm) + ' x ' + cmText(cfg.heightMm));
    if (cfg.modelId && rule && rule.models && rule.models[cfg.modelId]) parts.push(rule.models[cfg.modelId].name);
    if (it.priceSource === 'manual') parts.push('valor fechado na negociação');
    return parts.join(' · ');
  }

  function itemCard(q, it, editable, showCost) {
    var cfg = it.config || {};
    var dims = (cfg.widthMm && cfg.heightMm) ? cmText(cfg.widthMm) + ' x ' + cmText(cfg.heightMm) : '—';
    return h`<div class="card card-p">
      <div class="item-h">
        <div style="min-width:0">
          <div class="item-t">${it.productName}</div>
          <div class="item-m">${it.quantity} un${dims !== '—' ? ' · ' + dims : ''}</div>
          <div class="muted t-xs" style="margin-top:4px;line-height:1.5">${specOf(it)}</div>
          ${cfg.notes ? h`<div class="t-xs" style="margin-top:6px;padding:6px 8px;background:var(--surface-2);border-radius:6px;white-space:pre-wrap">${cfg.notes}</div>` : ''}
          <div class="row" style="margin-top:8px;gap:6px">
            ${UI.badge('brand', 'tabela v' + it.ruleVersion)}
            ${it.needsManualQuote ? UI.badge(Number.isInteger(it.manualPriceCents) ? 'ok' : 'warn', Number.isInteger(it.manualPriceCents) ? 'valor manual definido' : 'valor a definir') : ''}
            ${it.manualDiscountBps ? UI.badge('warn', 'desc. ' + D.formatBps(it.manualDiscountBps)) : ''}
            ${it.priceSource === 'manual' ? UI.badge('brand', 'valor definido por você') : ''}
            ${!it.costKnown && !it.needsManualQuote ? UI.badge('warn', 'sem custo') : ''}
            ${it.requiresVisit ? UI.badge('info', 'pede visita') : ''}
            ${it.requiresArtwork ? (it.artwork ? (it.artworkApproved ? UI.badge('ok', 'arte aprovada') : UI.badge('warn', 'arte sem aprovação')) : UI.badge('bad', 'sem arte')) : ''}
          </div>
        </div>
        <div class="tr" style="flex:none">
          <div class="item-v">${it.needsManualQuote && !Number.isInteger(it.manualPriceCents) ? '—' : D.formatBRL(itemValue(it))}</div>
          ${showCost && it.costKnown ? h`<div class="muted t-xs" style="margin-top:3px">${D.formatBps(it.marginRealizedBps)}</div>` : ''}
        </div>
      </div>
      ${it.artwork && S.can('artwork.download') && UI.safeUrl(it.artwork.url) ? h`<div style="margin-top:10px">
        <div class="art"><div class="art-th">${it.artwork.contentType && it.artwork.contentType.indexOf('image/') === 0
            ? h`<img src="${UI.safeUrl(it.artwork.url)}" alt="">` : icon('file')}</div>
          <div class="art-i"><b>${it.artwork.filename}</b><span class="muted t-xs">${(it.artwork.sizeBytes / 1024).toFixed(0)} KB</span></div>
          <a class="btn btn-s" href="${UI.safeUrl(it.artwork.url)}" target="_blank" rel="noopener">Abrir</a></div></div>` : ''}
      <div class="row" style="margin-top:12px;gap:6px">
        ${showCost ? h`<button class="btn btn-s" data-act="it-break" data-q="${q.id}" data-it="${it.itemId}">Composição</button>` : ''}
        ${editable && S.can('quote.create') ? h`<button class="btn btn-s" data-act="it-edit" data-q="${q.id}" data-it="${it.itemId}">${icon('edit', 13)}Editar</button>` : ''}
        ${it.needsManualQuote && S.can('quote.send') ? h`<button class="btn btn-s btn-p" data-act="it-manual" data-q="${q.id}" data-it="${it.itemId}">Definir valor</button>` : ''}
        ${editable && S.can('quote.create') ? h`<button class="btn btn-s" data-act="it-del" data-q="${q.id}" data-it="${it.itemId}">${icon('trash', 13)}</button>` : ''}
      </div>
    </div>`;
  }

  /* ---------------- ações do orçamento ---------------- */
  function findItem(qid, itid) {
    var q = S.quoteById(qid);
    if (!q) return {};
    var it = null;
    (q.items || []).forEach(function (x) { if (x.itemId === itid) it = x; });
    return { q: q, it: it };
  }

  App.on('it-break', function (el) {
    var f = findItem(el.getAttribute('data-q'), el.getAttribute('data-it'));
    if (!f.it) return;
    var it = f.it;
    UI.sheet({
      title: 'Como este valor foi formado', subtitle: it.productName + ' · tabela v' + it.ruleVersion,
      body: h`<table class="brk">
          ${(it.lines || []).map(function (l) {
            return h`<tr><td>${l.label}${l.detail ? h`<span class="d">${l.detail}</span>` : ''}</td>
              <td>${l.cents < 0 ? '−' + D.formatBRL(-l.cents) : D.formatBRL(l.cents)}</td></tr>`;
          })}
          <tr class="tot"><td>Valor cobrado</td><td>${D.formatBRL(itemValue(it))}</td></tr>
        </table>
        <div class="row" style="margin-top:14px;gap:6px">
          ${it.costKnown
            ? h`${UI.badge(it.grossProfitCents >= 0 ? 'ok' : 'bad', 'margem ' + D.formatBps(it.marginRealizedBps))}
                ${UI.badge('neutral', 'custo ' + D.formatBRL(it.costTotalCents))}`
            : UI.badge('warn', 'sem custo cadastrado: margem não calculada')}
          ${it.priceSource === 'manual' ? UI.badge('brand', 'valor definido por você') : ''}
        </div>
        ${(it.taxesCents || it.feesCents) ? h`<p class="muted t-xs" style="margin-top:10px">
          Tributos e taxas de ${D.formatBRL((it.taxesCents || 0) + (it.feesCents || 0))} saem da sua margem: o preço é o que você definiu, não foi inflado para cobri-los.</p>` : ''}
        <div class="hr"></div>
        <p class="muted t-xs">Registrado em ${UI.dateTimeBR(it.pricedAt)}. Este valor está congelado: mudar a tabela não altera este item.</p>`,
      footerHtml: h`<button class="btn btn-p" data-sheet-close>Fechar</button>`
    });
  });

  App.on('it-edit', function (el) {
    var f = findItem(el.getAttribute('data-q'), el.getAttribute('data-it'));
    if (!f.it) return;
    App.openConfigurator(f.it.productId, {
      quoteId: f.q.id, itemId: f.it.itemId, config: f.it.config,
      quantity: f.it.quantity, artwork: f.it.artwork, manualDiscountBps: f.it.manualDiscountBps
    });
  });

  App.on('it-del', async function (el) {
    try { S.assertCan('quote.create'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var f = findItem(el.getAttribute('data-q'), el.getAttribute('data-it'));
    if (!f.it) return;
    var yes = await UI.confirm({
      title: 'Remover item', message: 'Remover "' + f.it.productName + '" do orçamento ' + f.q.number + '?',
      danger: true, confirmLabel: 'Remover'
    });
    if (!yes) return;
    f.q.items = f.q.items.filter(function (x) { return x.itemId !== f.it.itemId; });
    recalcTotals(f.q);
    await S.saveEntity('quote', f.q, false);
    await S.audit('quote.item.remove', 'quote', f.q.id, 'Item removido: ' + f.it.productName);
    UI.toast('Item removido.', 'ok');
    App.render();
  });

  App.on('it-manual', function (el) {
    try { S.assertCan('quote.send'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var f = findItem(el.getAttribute('data-q'), el.getAttribute('data-it'));
    if (!f.it) return;
    var s = UI.sheet({
      title: 'Definir valor manual', subtitle: f.it.productName,
      body: h`${UI.note('info', 'Produto de orçamento manual: informe o preço final ao cliente e, se souber, o custo. O sistema não inventa valor aqui.')}
        <div class="fld" style="margin-top:16px"><label for="mp">Preço ao cliente (R$)</label>
          <input id="mp" type="text" inputmode="decimal" placeholder="0,00" value="${Number.isInteger(f.it.manualPriceCents) ? (f.it.manualPriceCents / 100).toFixed(2).replace('.', ',') : ''}"></div>
        <div class="fld"><label for="mc">Custo estimado (R$) — opcional</label>
          <input id="mc" type="text" inputmode="decimal" placeholder="0,00" value="${f.it.costTotalCents ? (f.it.costTotalCents / 100).toFixed(2).replace('.', ',') : ''}">
          <div class="hint">Sem custo informado a margem deste item não é calculada.</div></div>`,
      footerHtml: h`<button class="btn" data-sheet-close>Cancelar</button><button class="btn btn-p" data-save>Salvar valor</button>`
    });
    s.foot.querySelector('[data-save]').onclick = async function () {
      var price = D.parseMoneyToCents(s.body.querySelector('#mp').value);
      var cost = D.parseMoneyToCents(s.body.querySelector('#mc').value);
      if (price === null || price <= 0) return UI.toast('Informe um preço válido.', 'bad');
      f.it.manualPriceCents = price;
      if (cost !== null && cost >= 0) {
        f.it.costTotalCents = cost;
        f.it.grossProfitCents = price - cost;
        f.it.marginRealizedBps = price > 0 ? D.roundDiv(f.it.grossProfitCents * 10000, price) : 0;
        f.it.markupRealizedBps = cost > 0 ? D.roundDiv(price * 10000, cost) : null;
      }
      recalcTotals(f.q);
      await S.saveEntity('quote', f.q, false);
      await S.audit('quote.item.manual_price', 'quote', f.q.id, f.it.productName + ': valor manual ' + D.formatBRL(price));
      s.close(); UI.toast('Valor definido.', 'ok'); App.render();
    };
  });

  App.on('q-cust', function (el) {
    try { S.assertCan('quote.create'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var q = S.quoteById(el.getAttribute('data-id'));
    if (!q) return;
    var list = S.state.customers.slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
    var s = UI.sheet({
      title: 'Cliente do orçamento', subtitle: q.number,
      body: h`${list.length ? h`<div class="list">${list.map(function (c) {
          return h`<button class="item" data-pick="${c.id}">
            <div class="item-t">${c.name}</div>
            <div class="item-m">${c.document ? D.formatDocument(c.document) : ''}${c.phone ? ' · ' + D.formatPhone(c.phone) : ''}</div></button>`;
        })}</div>` : UI.empty('users', 'Nenhum cliente', 'Cadastre o cliente para vincular ao orçamento.')}`,
      footerHtml: S.can('customer.manage') ? h`<button class="btn btn-p btn-blk" data-new>${icon('plus', 14)}Cadastrar cliente</button>` : h`<button class="btn" data-sheet-close>Fechar</button>`
    });
    s.body.querySelectorAll('[data-pick]').forEach(function (b) {
      b.onclick = async function () {
        q.customerId = b.getAttribute('data-pick');
        await S.saveEntity('quote', q, false);
        await S.audit('quote.customer.set', 'quote', q.id, 'Cliente vinculado');
        s.close(); UI.toast('Cliente vinculado.', 'ok'); App.render();
      };
    });
    var nb = s.foot.querySelector('[data-new]');
    if (nb) nb.onclick = function () {
      s.close();
      // customerForm é definida no módulo comercial (parte 2): sempre pelo objeto.
      Commerce.customerForm(null, function (c) {
        q.customerId = c.id;
        S.saveEntity('quote', q, false).then(function () { App.render(); });
      });
    };
  });

  App.on('q-travel', function (el) {
    try { S.assertCan('quote.create'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var q = S.quoteById(el.getAttribute('data-id'));
    if (!q) return;
    var rule = ruleOf(q) || S.activeRule();
    var zones = (rule && rule.travel && rule.travel.zones) || {};
    var s2 = UI.sheet({
      title: 'Deslocamento', subtitle: q.number + ' · uma ida, não uma por item',
      body: h`<div class="fld"><label for="tz">Região do atendimento</label>
          <select id="tz">
            <option value="">— não definida —</option>
            ${Object.keys(zones).map(function (k) {
              return h`<option value="${k}" ${q.travelZoneId === k ? UI.raw('selected') : ''}>${zones[k].name} — ${D.formatBRL(D.intOr(zones[k].valueCents, 0))}</option>`;
            })}
          </select></div>
        <div class="fld"><span class="lbl">Como cobrar</span>
          <div class="stack-s">
            ${[['separate', 'Cobrar à parte', 'Aparece como linha na proposta. Repasse puro, sem margem.'],
               ['embedded', 'Embutir no preço', 'O cliente não vê a linha. O valor recebe a mesma margem do serviço, então entra maior.'],
               ['none', 'Não cobrar', 'Some da conta do cliente, mas continua saindo do seu bolso — e a margem mostra isso.']].map(function (o) {
              return h`<label class="chk ${q.travelMode === o[0] ? 'on' : ''}">
                <input type="radio" name="tm" value="${o[0]}" ${q.travelMode === o[0] ? UI.raw('checked') : ''}>
                <span><span class="cl">${o[1]}</span><span class="cs">${o[2]}</span></span></label>`;
            })}
          </div></div>`,
      footerHtml: h`<button class="btn" data-sheet-close>Cancelar</button><button class="btn btn-p" data-save>Salvar</button>`
    });
    s2.foot.querySelector('[data-save]').onclick = async function () {
      q.travelZoneId = s2.body.querySelector('#tz').value || null;
      var picked = s2.body.querySelector('input[name="tm"]:checked');
      q.travelMode = picked ? picked.value : 'separate';
      recalcTotals(q);
      await S.saveEntity('quote', q, false);
      await S.audit('quote.travel.set', 'quote', q.id, 'Deslocamento: ' + (q.travelZoneName || 'sem região') + ' / ' + q.travelMode);
      s2.close(); UI.toast('Deslocamento atualizado.', 'ok'); App.render();
    };
  });

  App.on('q-visit', function (el) {
    try { S.assertCan('quote.create'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var q = S.quoteById(el.getAttribute('data-id'));
    if (!q) return;
    var rule = ruleOf(q) || S.activeRule();
    var visit = (rule && rule.visit) || { valueCents: 0, deductible: true };
    var visitValue = D.intOr(visit.valueCents, D.intOr(visit.costCents, 0));
    /* tabela com visita abatida: o valor sai do total; sem abatimento, a
     * visita é cobrança à parte e entra no total */
    var abate = visit.deductible !== false;
    var atual = abate ? q.visitCreditCents : q.visitChargeCents;
    var s2 = UI.sheet({
      title: 'Visita técnica', subtitle: q.number,
      body: h`${UI.note('info', abate
          ? 'Se você cobrou a visita para medir e combinou abater no fechamento, registre aqui. O valor sai do total.'
          : 'A visita é opcional: quando combinada com o cliente, é cobrada e entra no total. Deixe em branco se não houver visita.')}
        <div class="fld" style="margin-top:14px"><label for="vc">${abate ? 'Valor a abater (R$)' : 'Valor da visita (R$)'}</label>
          <input id="vc" type="text" inputmode="decimal" placeholder="0,00"
            value="${atual ? (atual / 100).toFixed(2).replace('.', ',') : ''}">
          <div class="hint">Sua visita padrão na tabela: ${D.formatBRL(visitValue)}.</div></div>
        ${visitValue ? h`<button class="btn btn-s" data-fill-visit>Usar ${D.formatBRL(visitValue)}</button>` : ''}`,
      footerHtml: h`<button class="btn" data-sheet-close>Cancelar</button><button class="btn btn-p" data-save>Salvar</button>`
    });
    var fv = s2.body.querySelector('[data-fill-visit]');
    if (fv) fv.onclick = function () { s2.body.querySelector('#vc').value = (visitValue / 100).toFixed(2).replace('.', ','); };
    s2.foot.querySelector('[data-save]').onclick = async function () {
      var v = s2.body.querySelector('#vc').value.trim();
      var cents = v === '' ? 0 : D.parseMoneyToCents(v);
      if (cents === null || cents < 0) return UI.toast('Valor inválido.', 'bad');
      if (abate) q.visitCreditCents = cents; else q.visitChargeCents = cents;
      recalcTotals(q);
      await S.saveEntity('quote', q, false);
      await S.audit(abate ? 'quote.visit.credit' : 'quote.visit.charge', 'quote', q.id,
        (abate ? 'Visita abatida: ' : 'Visita cobrada: ') + D.formatBRL(cents));
      s2.close(); UI.toast('Visita registrada.', 'ok'); App.render();
    };
  });

  App.on('q-editar', async function (el) {
    try { S.assertCan('quote.create'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var q = S.quoteById(el.getAttribute('data-id'));
    if (!q) return;
    var avisos = {
      approved: ' A aprovação do cliente fica no histórico; depois de editar, registre a aprovação de novo.',
      sent: ' Depois de editar, envie de novo ao cliente.',
      pending_approval: ' Depois de editar, envie de novo ao cliente.'
    };
    var ok = await UI.confirm({ title: 'Editar ' + q.number + '?',
      message: 'O orçamento volta para rascunho para você mudar cliente, itens, datas e valores.' + (avisos[q.status] || ''),
      confirmLabel: 'Editar', cancelLabel: 'Voltar' });
    if (!ok) return;
    try {
      var next = Workflow.reabrirParaEditar(q, { role: S.state.role, actorId: S.state.me.id, now: new Date().toISOString() });
      await S.saveEntity('quote', next, false);
      await S.audit('quote.reopen', 'quote', q.id, q.number + ': reaberto para edição (' + q.status + ' → draft)');
      UI.toast('Orçamento em edição.', 'ok'); App.render();
    } catch (err) { UI.toast(err.message, 'bad'); }
  });

  App.on('q-cust-edit', function (el) {
    var q = S.quoteById(el.getAttribute('data-id'));
    var c = q && S.customerById(q.customerId);
    if (!c) return;
    Commerce.customerForm(c, function () { App.render(); });
  });

  App.on('q-datas', function (el) {
    try { S.assertCan('quote.create'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var q = S.quoteById(el.getAttribute('data-id'));
    if (!q) return;
    var s = UI.sheet({
      title: 'Datas do orçamento', subtitle: q.number,
      body: h`<div class="fld"><label for="qv">Válido até</label>
          <input id="qv" type="date" value="${String(q.validUntil || '').slice(0, 10)}"></div>
        <div class="fld"><label for="qi">Data da instalação (opcional)</label>
          <input id="qi" type="date" value="${String(q.installDate || '').slice(0, 10)}">
          <div class="hint">Fica no orçamento e já vem preenchida quando ele virar pedido. Em branco: "a combinar".</div></div>`,
      footerHtml: h`<button class="btn" data-sheet-close>Cancelar</button><button class="btn btn-p" data-save>Salvar datas</button>`
    });
    s.foot.querySelector('[data-save]').onclick = async function () {
      var v = s.body.querySelector('#qv').value, inst = s.body.querySelector('#qi').value;
      var dataOk = function (x) { return /^\d{4}-\d{2}-\d{2}$/.test(x); };
      if (!dataOk(v)) return UI.toast('Informe até quando o orçamento vale.', 'bad');
      if (inst && !dataOk(inst)) return UI.toast('Data da instalação inválida.', 'bad');
      var antes = (q.validUntil ? String(q.validUntil).slice(0, 10) : '—') + ' / ' + (q.installDate || 'a combinar');
      q.validUntil = v;
      q.installDate = inst || null;
      await S.saveEntity('quote', q, false);
      await S.audit('quote.dates', 'quote', q.id, q.number + ': datas ' + antes + ' → ' + v + ' / ' + (inst || 'a combinar'));
      s.close(); UI.toast('Datas salvas.', 'ok'); App.render();
    };
  });

  App.on('q-excluir', async function (el) {
    try { S.assertCan('quote.delete'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var q = S.quoteById(el.getAttribute('data-id'));
    if (!q) return;
    if (pedidoDoOrcamento(q)) return UI.toast('Este orçamento virou pedido. Exclua o pedido primeiro.', 'bad');
    var cust = S.customerById(q.customerId);
    var ok = await UI.confirm({ title: 'Excluir ' + q.number + '?',
      message: 'O orçamento' + (cust ? ' de ' + cust.name : '') + ' (' + D.formatBRL(q.grandTotalCents || 0) + ') sai da lista para sempre. O cadastro do cliente continua. Não tem como desfazer.',
      danger: true, confirmLabel: 'Excluir orçamento', cancelLabel: 'Voltar' });
    if (!ok) return;
    try {
      await S.deleteEntity('quote', q.id);
      await S.audit('quote.delete', 'quote', q.id, q.number + ' excluído (' + q.status + ', ' + D.formatBRL(q.grandTotalCents || 0) + (cust ? ', ' + cust.name : '') + ')');
      UI.toast(q.number + ' excluído.', 'ok');
      App.go('quotes');
    } catch (err) { UI.toast('Não consegui excluir: ' + err.message, 'bad', 7000); }
  });

  App.on('q-note', function (el) {
    try { S.assertCan('quote.create'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var q = S.quoteById(el.getAttribute('data-id'));
    if (!q) return;
    var s = UI.sheet({
      title: 'Observações', subtitle: q.number,
      body: h`<div class="fld"><label for="qn">Texto que aparece na proposta</label>
        <textarea id="qn" style="min-height:140px" placeholder="Condições, prazo, detalhes acordados...">${q.notes || ''}</textarea></div>`,
      footerHtml: h`<button class="btn" data-sheet-close>Cancelar</button><button class="btn btn-p" data-save>Salvar</button>`
    });
    s.foot.querySelector('[data-save]').onclick = async function () {
      q.notes = s.body.querySelector('#qn').value;
      await S.saveEntity('quote', q, false);
      s.close(); UI.toast('Observações salvas.', 'ok'); App.render();
    };
  });

  App.on('q-trans', async function (el) {
    var q = S.quoteById(el.getAttribute('data-id'));
    var to = el.getAttribute('data-to');
    if (!q) return;
    if (to === 'converted') return convertToOrder(q);
    var res = Workflow.evaluate('quote', q, to, S.state.role);
    if (!res.allowed) return UI.toast(res.reason, 'bad');
    var needsNote = to === 'rejected';
    var note = '';
    if (needsNote) {
      var s = UI.sheet({
        title: 'Registrar recusa', subtitle: q.number,
        body: h`<div class="fld"><label for="rn">Motivo (fica no histórico)</label>
          <textarea id="rn" placeholder="Preço, prazo, desistência..."></textarea></div>`,
        footerHtml: h`<button class="btn" data-sheet-close>Cancelar</button><button class="btn btn-d" data-ok>Registrar recusa</button>`
      });
      s.foot.querySelector('[data-ok]').onclick = async function () {
        note = s.body.querySelector('#rn').value.trim();
        s.close();
        await applyQuoteTransition(q, to, note);
      };
      return;
    }
    await applyQuoteTransition(q, to, note);
  });

  async function applyQuoteTransition(q, to, note) {
    try {
      var next = Workflow.apply('quote', q, to, {
        role: S.state.role, actorId: S.state.me.id, now: new Date().toISOString(), note: note || ''
      });
      await S.saveEntity('quote', next, false);
      await S.audit('quote.status', 'quote', q.id, q.number + ': ' + q.status + ' → ' + to + (note ? ' (' + note + ')' : ''));
      UI.toast('Status atualizado para ' + (Workflow.QUOTE_STATUS[to] ? Workflow.QUOTE_STATUS[to].label : to) + '.', 'ok');
      App.render();
    } catch (err) { UI.toast(err.message, 'bad'); }
  }

  /* ---------------- conversão em pedido (4.6) ---------------- */
  async function convertToOrder(q) {
    try { S.assertCan('quote.convert'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var res = Workflow.evaluate('quote', q, 'converted', S.state.role);
    if (!res.allowed) return UI.toast(res.reason, 'bad');
    if (!q.customerId) return UI.toast('Vincule um cliente antes de converter.', 'bad');

    var terms = (S.state.org && S.state.org.settings && S.state.org.settings.paymentTerms) || { depositBps: 5000 };
    var lead = maxLead(q);
    var s = UI.sheet({
      title: 'Converter em pedido', subtitle: q.number + ' · ' + D.formatBRL(q.grandTotalCents || 0),
      body: h`${UI.note('info', 'O pedido guarda uma cópia congelada das condições aprovadas. Alterar o orçamento depois não altera o pedido.')}
        <div class="fld" style="margin-top:16px"><label for="pd">Prazo prometido</label>
          <input id="pd" type="date" value="${q.installDate ? String(q.installDate).slice(0, 10) : new Date(UI.addDaysIso(UI.todayIso(), lead || 3)).toISOString().slice(0, 10)}">
          <div class="hint">Maior prazo entre os itens: ${lead || 3} dias.</div></div>
        <div class="fld"><label for="dp">Sinal exigido para entrar em produção (%)</label>
          <input id="dp" type="number" min="0" max="100" step="5" value="${(terms.depositBps || 0) / 100}">
          <div class="hint">${terms.note || 'Sem sinal pago, a produção não é liberada pelo sistema.'}</div></div>`,
      footerHtml: h`<button class="btn" data-sheet-close>Cancelar</button><button class="btn btn-g" data-ok>Criar pedido</button>`
    });
    s.foot.querySelector('[data-ok]').onclick = async function (ev) {
      var btn = ev.currentTarget;
      btn.disabled = true; btn.innerHTML = UI.render(h`<span class="spin w"></span>Criando`);
      try {
        var depositBps = D.parsePercentToBps(s.body.querySelector('#dp').value || '0') || 0;
        if (depositBps < 0 || depositBps > 10000) throw new Error('Sinal deve ficar entre 0% e 100%.');
        var dateStr = s.body.querySelector('#pd').value;
        var order = {
          id: S.newId('o'), number: await S.nextNumber('order'), status: 'pending_confirmation',
          quoteId: q.id, quoteNumber: q.number, customerId: q.customerId,
          items: JSON.parse(JSON.stringify(q.items || [])),
          subtotalCents: q.subtotalCents || 0,
          travelZoneId: q.travelZoneId || null, travelMode: q.travelMode || 'separate',
          travelZoneName: q.travelZoneName || '', travelCostCents: q.travelCostCents || 0,
          travelChargedCents: q.travelChargedCents || 0, travelVisible: !!q.travelVisible,
          visitCreditCents: q.visitCreditCents || 0, visitChargeCents: q.visitChargeCents || 0, grandTotalCents: q.grandTotalCents || 0,
          costTotalCents: q.costTotalCents || 0, taxesCents: q.taxesCents || 0,
          grossProfitCents: q.grossProfitCents || 0, marginRealizedBps: q.marginRealizedBps || 0,
          notes: q.notes || '', promisedDate: dateStr ? new Date(dateStr + 'T12:00:00').toISOString() : null,
          paymentTerms: { depositBps: depositBps, note: terms.note || '' },
          paidCents: 0, approvedAt: new Date().toISOString(), events: [], occurrences: []
        };
        await S.saveEntity('order', order, true);
        var next = Workflow.apply('quote', q, 'converted', {
          role: S.state.role, actorId: S.state.me.id, now: new Date().toISOString(), note: 'Pedido ' + order.number
        });
        next.orderId = order.id; next.orderNumber = order.number;
        await S.saveEntity('quote', next, false);
        await S.audit('order.create', 'order', order.id, 'Pedido ' + order.number + ' criado do orçamento ' + q.number + ' (' + D.formatBRL(order.grandTotalCents) + ')');
        s.close();
        UI.toast('Pedido ' + order.number + ' criado.', 'ok');
        App.go('orders', order.id); App.render();
      } catch (err) {
        UI.toast(err.message || 'Falha ao converter.', 'bad');
        btn.disabled = false; btn.textContent = 'Criar pedido';
      }
    };
  }

  return {
    buildItem: buildItem, recalcTotals: recalcTotals, addItemToQuote: addItemToQuote, routeItem: routeItem, replaceItem: replaceItem,
    quoteRow: quoteRow, orderRow: orderRow, viewQuotes: viewQuotes, viewQuote: viewQuote,
    itemValue: itemValue, maxLead: maxLead, findItem: findItem, specOf: specOf, cmText: cmText, ruleOf: ruleOf,
    pedidoDoOrcamento: pedidoDoOrcamento,
    viewOrders: null, viewOrder: null, viewCustomers: null, viewCustomer: null, customerForm: null
  };
})();
