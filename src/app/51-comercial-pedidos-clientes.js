/* ===== COMERCIAL (parte 2) — pedidos, clientes, documento da proposta ===== */
(function () {
  'use strict';
  var h = UI.html, icon = UI.icon, S = Store, C = Commerce;

  /* ---------------- lista de pedidos ---------------- */
  var oFilter = 'open';
  C.viewOrders = function () {
    var all = S.state.orders.slice().sort(function (a, b) {
      return String(a.promisedDate || '9999').localeCompare(String(b.promisedDate || '9999'));
    });
    var open = all.filter(function (o) { return o.status !== 'delivered' && o.status !== 'cancelled'; });
    var shown = oFilter === 'all' ? all : oFilter === 'open' ? open : all.filter(function (o) { return o.status === oFilter; });
    var groups = {};
    Object.keys(Workflow.ORDER_STATUS).forEach(function (k) { groups[k] = all.filter(function (o) { return o.status === k; }).length; });
    return h`
      <div class="sec-h"><div><h1>Pedidos</h1><p>${open.length} ativo${open.length === 1 ? '' : 's'} de ${all.length}</p></div></div>
      <div class="sec"><div class="segs">
        <button class="seg" aria-pressed="${oFilter === 'open' ? 'true' : 'false'}" data-act="of" data-v="open">Ativos <span class="n">${open.length}</span></button>
        <button class="seg" aria-pressed="${oFilter === 'all' ? 'true' : 'false'}" data-act="of" data-v="all">Todos <span class="n">${all.length}</span></button>
        ${Object.keys(Workflow.ORDER_STATUS).filter(function (k) { return groups[k] > 0; }).map(function (k) {
          return h`<button class="seg" aria-pressed="${oFilter === k ? 'true' : 'false'}" data-act="of" data-v="${k}">${Workflow.ORDER_STATUS[k].label} <span class="n">${groups[k]}</span></button>`;
        })}
      </div></div>
      ${shown.length ? h`<div class="list">${shown.map(C.orderRow)}</div>`
        : h`<div class="card">${UI.empty('order', 'Nenhum pedido', 'Pedido nasce de orçamento aprovado e convertido.',
          h`<button class="btn" data-nav="quotes">Ver orçamentos</button>`)}</div>`}`;
  };
  App.on('of', function (el) { oFilter = el.getAttribute('data-v'); App.render(); });

  /* ---------------- detalhe do pedido ---------------- */
  C.viewOrder = function (id) {
    var o0 = S.orderById(id);
    if (!o0) return h`<div class="card">${UI.empty('order', 'Pedido não encontrado', '',
      h`<button class="btn" data-nav="orders">Voltar</button>`)}</div>`;
    var o = S.liveOrder(o0);
    var st = Workflow.ORDER_STATUS[o.status] || { label: o.status, tone: 'neutral' };
    var cust = S.customerById(o.customerId);
    var pays = S.paymentsOfOrder(o.id).sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    var open = Math.max(0, (o.grandTotalCents || 0) - o.paidCents);
    var late = o.promisedDate && o.status !== 'delivered' && o.status !== 'cancelled' && String(o.promisedDate) < String(UI.todayIso());
    var showCost = S.can('cost.view');
    var trans = Workflow.listTransitions('order', o.status).map(function (t) {
      return { t: t, res: Workflow.evaluate('order', o, t.to, S.state.role) };
    }).filter(function (x) { return Rbac.can(S.state.role, x.t.permission); });

    function botaoTrans(x) {
      var cls = x.t.to === 'cancelled' ? 'btn-d' : x.t.to === 'delivered' ? 'btn-g' : x.t.rara ? '' : 'btn-p';
      return h`<button class="btn ${cls} btn-blk"
        data-act="o-trans" data-id="${o.id}" data-to="${x.t.to}" ${x.res.allowed ? '' : UI.raw('disabled')}>${x.t.label}</button>
        ${!x.res.allowed ? h`<p class="t-xs" style="color:var(--bad);margin:-4px 0 6px;padding:0 2px">${x.res.reason}</p>` : ''}`;
    }

    return h`
      <button class="btn btn-s btn-ghost" style="margin-bottom:14px" data-nav="orders">${icon('back', 14)}Pedidos</button>
      <div class="sec-h"><div><h1>${o.number}</h1>
        <p>do orçamento ${o.quoteNumber || '—'} · aprovado ${UI.dateBR(o.approvedAt)}</p></div>
        ${UI.badge(st.tone, st.label)}</div>

      ${late ? h`<div class="sec">${UI.note('bad', h`Prazo prometido era ${UI.dateBR(o.promisedDate)}.`, 'Atrasado')}</div>` : ''}

      <section class="sec"><div class="grid g2">
        <div class="kpi"><div class="l">Total</div><div class="v">${D.formatBRL(o.grandTotalCents || 0)}</div>
          <div class="d">${o.travelChargedCents ? (o.travelVisible ? 'inclui deslocamento ' + D.formatBRL(o.travelChargedCents) : 'deslocamento embutido') : 'sem deslocamento cobrado'}</div></div>
        <div class="kpi ${open === 0 ? 'ac' : ''}"><div class="l">${open === 0 ? 'Quitado' : 'Em aberto'}</div>
          <div class="v">${D.formatBRL(open)}</div>
          <div class="d">recebido ${D.formatBRL(o.paidCents)}${o.paymentTerms && o.paymentTerms.depositBps ? ' · sinal exigido ' + (o.paymentTerms.depositBps / 100) + '%' : ''}</div></div>
      </div></section>

      <section class="sec"><div class="card card-p">
        <div class="spread"><div style="min-width:0">
          <div class="muted t-xs b" style="text-transform:uppercase;letter-spacing:.04em">Cliente</div>
          <div class="b" style="margin-top:3px">${cust ? cust.name : '—'}</div>
          ${cust ? h`<div class="muted t-xs">${cust.document ? D.formatDocument(cust.document) + ' · ' : ''}${cust.phone ? D.formatPhone(cust.phone) : cust.email || ''}</div>` : ''}
        </div>
        <div class="row" style="gap:6px;flex:none">
          ${cust && S.can('customer.manage') ? h`<button class="btn btn-s" data-act="cust-edit" data-id="${cust.id}">${icon('edit', 13)}Editar</button>` : ''}
          ${cust ? h`<button class="btn btn-s" data-act="open-cust" data-id="${cust.id}">Ficha</button>` : ''}</div></div>
        <div class="hr"></div>
        <div class="grid g2" style="gap:10px">
          <div><div class="muted t-xs">Prazo prometido</div><div class="b t-s">${o.promisedDate ? UI.dateBR(o.promisedDate) : '—'}</div></div>
          <div><div class="muted t-xs">Local</div><div class="b t-s">${o.travelZoneName || 'a combinar'}</div></div>
        </div>
        ${S.can('order.manage') && ['delivered', 'cancelled'].indexOf(o.status) < 0 ? h`<button class="btn btn-s" style="margin-top:12px" data-act="o-data" data-id="${o.id}">${icon('clock', 14)}Mudar data da instalação</button>` : ''}
      </div></section>

      <section class="sec">
        <div class="sec-h"><h2>Itens e especificação</h2></div>
        <div class="list">${(o.items || []).map(function (it) { return orderItemCard(o, it, showCost); })}</div>
      </section>

      <section class="sec">
        <div class="sec-h"><h2>Pagamentos</h2>
          ${S.can('payment.record') ? h`<button class="btn btn-s" data-act="o-pay" data-id="${o.id}">${icon('money', 14)}Registrar</button>` : ''}</div>
        ${pays.length ? h`<div class="card card-p"><table class="brk">
            ${pays.map(function (p) {
              return h`<tr><td>${p.method || 'pagamento'}<span class="d">${UI.dateTimeBR(p.at)}${p.note ? ' · ' + p.note : ''}</span></td>
                <td>${D.formatBRL(p.amountCents)}</td></tr>`;
            })}
            <tr class="sub"><td>Recebido</td><td>${D.formatBRL(o.paidCents)}</td></tr>
            <tr><td>Em aberto</td><td>${D.formatBRL(open)}</td></tr>
          </table></div>`
          : h`<div class="card">${UI.empty('money', 'Nenhum pagamento registrado',
            'A liberação de produção e a entrega dependem do que está registrado aqui.')}</div>`}
      </section>

      <section class="sec">
        <div class="sec-h"><h2>Ações</h2></div>
        <div class="stack-s">
          ${trans.length ? trans.filter(function (x) { return !x.t.rara; }).map(botaoTrans) : h`<p class="muted t-s">Nenhuma ação disponível para o seu acesso neste status.</p>`}
          ${trans.some(function (x) { return x.t.rara; }) ? h`<details class="o-outras">
            <summary>Outras etapas</summary>
            <div class="stack-s" style="margin-top:8px">${trans.filter(function (x) { return x.t.rara; }).map(botaoTrans)}</div>
          </details>` : ''}
          ${S.can('production.update') ? h`<div class="hr"></div>
            <button class="btn btn-s" data-act="o-occ" data-id="${o.id}">${icon('warn', 14)}Registrar ocorrência</button>` : ''}
        </div>
      </section>

      ${(o.occurrences || []).length ? h`<section class="sec">
        <div class="sec-h"><h2>Ocorrências</h2></div>
        <div class="card card-p"><ul class="tl">${(o.occurrences || []).slice().reverse().map(function (oc) {
          return h`<li><b>${oc.text}</b><div class="w">${UI.dateTimeBR(oc.at)} · ${(Rbac.ROLES[oc.actorRole] && Rbac.ROLES[oc.actorRole].label) || oc.actorRole || ''}</div></li>`;
        })}</ul></div></section>` : ''}

      ${(o.events || []).length ? h`<section class="sec">
        <div class="sec-h"><h2>Histórico</h2></div>
        <div class="card card-p"><ul class="tl">${(o.events || []).slice().reverse().map(function (ev) {
          return h`<li><b>${ev.label || (ev.from + ' → ' + ev.to)}</b>
            <div class="w">${UI.dateTimeBR(ev.at)} · ${(Rbac.ROLES[ev.actorRole] && Rbac.ROLES[ev.actorRole].label) || ev.actorRole || 'sistema'}</div>
            ${ev.note ? h`<div class="t-xs" style="margin-top:3px">${ev.note}</div>` : ''}</li>`;
        })}</ul></div></section>` : ''}

      ${S.can('order.delete') ? h`<section class="sec"><div class="zona-perigo">
        ${pays.length
          ? h`<p class="muted t-s">Este pedido tem pagamento registrado, então não pode ser excluído (o dinheiro precisa continuar no histórico). Use "Cancelar".</p>`
          : h`<button class="btn btn-d btn-blk" data-act="o-excluir" data-id="${o.id}">${icon('trash', 14)}Excluir pedido</button>
            <p class="muted t-xs" style="margin-top:6px">Para pedido de teste ou feito por engano. O orçamento ${o.quoteNumber || ''} volta a "aprovado" e pode ser editado.</p>`}
      </div></section>` : ''}`;
  };

  function orderItemCard(o, it, showCost) {
    var cfg = it.config || {};
    var rule = S.ruleByIdOrVersion(it.ruleId, it.ruleVersion);
    var dims = (cfg.widthMm && cfg.heightMm) ? C.cmText(cfg.widthMm) + ' x ' + C.cmText(cfg.heightMm) : '';
    return h`<div class="card card-p">
      <div class="item-h"><div style="min-width:0">
        <div class="item-t">${it.productName}</div>
        <div class="item-m">${it.quantity} un${dims ? ' · ' + dims : ''}${it.areaMm2Total ? ' · ' + D.mm2ToM2Text(it.areaMm2Total) : ''}</div>
        <table class="brk" style="margin-top:8px">
          ${cfg.modelId && rule && rule.models && rule.models[cfg.modelId]
            ? h`<tr><td>Modelo</td><td style="font-weight:600">${rule.models[cfg.modelId].name}</td></tr>` : ''}
          ${it.priceSource === 'manual' ? h`<tr><td>Valor</td><td style="font-weight:600">definido na negociação</td></tr>` : ''}
          ${it.leadTimeDays ? h`<tr><td>Prazo</td><td style="font-weight:600">${it.leadTimeDays} dia(s) úteis</td></tr>` : ''}
        </table>
        ${cfg.notes ? h`<div class="t-xs" style="margin-top:8px;padding:7px 9px;background:var(--warn-soft);border:1px solid var(--warn-line);border-radius:6px;white-space:pre-wrap"><b>Obs:</b> ${cfg.notes}</div>` : ''}
      </div>
      <div class="tr" style="flex:none"><div class="item-v">${D.formatBRL(C.itemValue(it))}</div></div></div>

      <div style="margin-top:12px">
        ${it.requiresArtwork ? (it.artwork ? h`<div class="art">
            <div class="art-th">${it.artwork.contentType && it.artwork.contentType.indexOf('image/') === 0 && UI.safeUrl(it.artwork.url)
              ? h`<img src="${UI.safeUrl(it.artwork.url)}" alt="">` : icon('file')}</div>
            <div class="art-i"><b>${it.artwork.filename}</b>
              <span class="muted t-xs">${it.artworkApproved ? 'aprovada tecnicamente' : 'aguardando aprovação técnica'}</span></div>
            ${S.can('artwork.download') && UI.safeUrl(it.artwork.url) ? h`<a class="btn btn-s" href="${UI.safeUrl(it.artwork.url)}" target="_blank" rel="noopener">Abrir</a>` : ''}
          </div>
          ${!it.artworkApproved && S.can('artwork.approve') ? h`<button class="btn btn-s btn-g" style="margin-top:8px"
            data-act="art-approve" data-id="${o.id}" data-it="${it.itemId}">${icon('ok', 13)}Aprovar arte</button>` : ''}
          ${it.artworkReviewNote ? h`<p class="t-xs muted" style="margin-top:6px">${it.artworkReviewNote}</p>` : ''}`
        : UI.note('bad', 'Sem arte anexada. A produção deste item está travada até a arte entrar e ser aprovada.')) : ''}
      </div>
    </div>`;
  }

  App.on('art-approve', async function (el) {
    try { S.assertCan('artwork.approve'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var o = S.orderById(el.getAttribute('data-id'));
    var itId = el.getAttribute('data-it');
    if (!o) return;
    var s = UI.sheet({
      title: 'Aprovar arte', subtitle: 'Conferência técnica',
      body: h`${UI.note('warn', 'Aprovar arte significa que o arquivo está em condições de produção: resolução, sangria, cores e recorte conferidos. É o que libera a produção.')}
        <div class="fld" style="margin-top:14px"><label for="an">Observação técnica (opcional)</label>
          <input id="an" type="text" placeholder="Conferido: 300dpi, sangria 3mm, CMYK"></div>`,
      footerHtml: h`<button class="btn" data-sheet-close>Cancelar</button><button class="btn btn-g" data-ok>Aprovar</button>`
    });
    s.foot.querySelector('[data-ok]').onclick = async function () {
      var note = s.body.querySelector('#an').value.trim();
      o.items = (o.items || []).map(function (x) {
        if (x.itemId === itId) { x.artworkApproved = true; x.artworkReviewNote = note; x.artworkApprovedAt = new Date().toISOString(); x.artworkApprovedBy = S.state.me.id; }
        return x;
      });
      await S.saveEntity('order', o, false);
      await S.audit('artwork.approve', 'order', o.id, 'Arte aprovada' + (note ? ': ' + note : ''));
      s.close(); UI.toast('Arte aprovada. Produção liberada para este item.', 'ok'); App.render();
    };
  });

  App.on('o-trans', async function (el) {
    var o0 = S.orderById(el.getAttribute('data-id'));
    var to = el.getAttribute('data-to');
    if (!o0) return;
    var o = S.liveOrder(o0);
    var res = Workflow.evaluate('order', o, to, S.state.role);
    if (!res.allowed) return UI.toast(res.reason, 'bad');
    if (to === 'cancelled') {
      var yes = await UI.confirm({
        title: 'Cancelar pedido', message: 'Cancelar o pedido ' + o.number + '?',
        detail: 'Cancelamento é definitivo: o pedido não volta de "Cancelado". O histórico financeiro é preservado.',
        danger: true, confirmLabel: 'Cancelar pedido', cancelLabel: 'Voltar'
      });
      if (!yes) return;
    }
    try {
      var next = Workflow.apply('order', o0, to, { role: S.state.role, actorId: S.state.me.id, now: new Date().toISOString() });
      await S.saveEntity('order', next, false);
      await S.audit('order.status', 'order', o0.id, o0.number + ': ' + o0.status + ' → ' + to);
      UI.toast((Workflow.ORDER_STATUS[to] || {}).label || to, 'ok');
      App.render();
    } catch (err) { UI.toast(err.message, 'bad'); }
  });

  App.on('o-pay', function (el) {
    var o = S.orderById(el.getAttribute('data-id'));
    if (!o) return;
    try { S.assertCan('payment.record'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var paid = S.paidCentsOfOrder(o.id);
    var open = Math.max(0, (o.grandTotalCents || 0) - paid);
    var deposit = o.paymentTerms && o.paymentTerms.depositBps ? Math.ceil((o.grandTotalCents || 0) * o.paymentTerms.depositBps / 10000) : 0;
    var s = UI.sheet({
      title: 'Registrar pagamento', subtitle: o.number + ' · em aberto ' + D.formatBRL(open),
      body: h`<div class="fld"><label for="pa">Valor recebido (R$)</label>
          <input id="pa" type="text" inputmode="decimal" placeholder="0,00">
          <div class="hint">Sinal exigido: ${deposit ? D.formatBRL(deposit) : 'nenhum'}. Em aberto: ${D.formatBRL(open)}.</div></div>
        <div class="row" style="margin-bottom:14px;gap:6px">
          ${deposit && paid < deposit ? h`<button class="btn btn-s" data-fill="${deposit}">Sinal ${D.formatBRL(deposit)}</button>` : ''}
          ${open > 0 ? h`<button class="btn btn-s" data-fill="${open}">Total em aberto</button>` : ''}
        </div>
        <div class="fld"><label for="pm">Forma</label>
          <select id="pm"><option>PIX</option><option>Dinheiro</option><option>Cartão de débito</option>
            <option>Cartão de crédito</option><option>Transferência</option><option>Boleto</option></select></div>
        <div class="fld"><label for="pn">Observação</label><input id="pn" type="text" placeholder="Comprovante, parcela..."></div>`,
      footerHtml: h`<button class="btn" data-sheet-close>Cancelar</button><button class="btn btn-g" data-ok>Registrar</button>`
    });
    s.body.querySelectorAll('[data-fill]').forEach(function (b) {
      b.onclick = function () { s.body.querySelector('#pa').value = (parseInt(b.getAttribute('data-fill'), 10) / 100).toFixed(2).replace('.', ','); };
    });
    s.foot.querySelector('[data-ok]').onclick = async function () {
      var cents = D.parseMoneyToCents(s.body.querySelector('#pa').value);
      if (cents === null || cents <= 0) return UI.toast('Informe um valor válido.', 'bad');
      if (cents > open + 100) {
        var yes = await UI.confirm({
          title: 'Valor acima do saldo',
          message: 'O saldo em aberto é ' + D.formatBRL(open) + ' e você está registrando ' + D.formatBRL(cents) + '.',
          detail: 'Isso vai deixar o pedido com crédito a favor do cliente. Confirme só se foi isso que aconteceu.',
          confirmLabel: 'Registrar assim'
        });
        if (!yes) return;
      }
      var pay = {
        id: S.newId('pay'), orderId: o.id, orderNumber: o.number, customerId: o.customerId,
        amountCents: cents, method: s.body.querySelector('#pm').value,
        note: s.body.querySelector('#pn').value.trim(), at: new Date().toISOString()
      };
      await S.saveEntity('payment', pay, true);
      o.paidCents = S.paidCentsOfOrder(o.id);
      await S.saveEntity('order', o, false);
      await S.audit('payment.record', 'order', o.id, 'Pagamento ' + D.formatBRL(cents) + ' (' + pay.method + ') em ' + o.number);
      s.close(); UI.toast('Pagamento registrado.', 'ok'); App.render();
    };
  });

  App.on('o-data', function (el) {
    try { S.assertCan('order.manage'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var o = S.orderById(el.getAttribute('data-id'));
    if (!o) return;
    var s = UI.sheet({
      title: 'Data da instalação', subtitle: o.number,
      body: h`<div class="fld"><label for="od">Nova data</label>
        <input id="od" type="date" value="${o.promisedDate ? String(o.promisedDate).slice(0, 10) : ''}">
        <div class="hint">Fica no histórico do pedido. Em branco: "a combinar".</div></div>`,
      footerHtml: h`<button class="btn" data-sheet-close>Cancelar</button><button class="btn btn-p" data-save>Salvar data</button>`
    });
    s.foot.querySelector('[data-save]').onclick = async function () {
      var v = s.body.querySelector('#od').value;
      if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return UI.toast('Data inválida.', 'bad');
      var antes = o.promisedDate ? UI.dateBR(o.promisedDate) : 'a combinar';
      var next = JSON.parse(JSON.stringify(o));
      next.promisedDate = v ? new Date(v + 'T12:00:00').toISOString() : null;
      var depois = next.promisedDate ? UI.dateBR(next.promisedDate) : 'a combinar';
      next.events = (next.events || []).concat([{ at: new Date().toISOString(), from: o.status, to: o.status, kind: 'data',
        actorId: S.state.me.id, actorRole: S.state.role, note: antes + ' → ' + depois, label: 'Data da instalação alterada' }]);
      try {
        await S.saveEntity('order', next, false);
        await S.audit('order.date', 'order', o.id, o.number + ': data ' + antes + ' → ' + depois);
        s.close(); UI.toast('Data salva.', 'ok'); App.render();
      } catch (err) { UI.toast(err.message, 'bad'); }
    };
  });

  App.on('o-excluir', async function (el) {
    try { S.assertCan('order.delete'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var o = S.orderById(el.getAttribute('data-id'));
    if (!o) return;
    if (S.paymentsOfOrder(o.id).length) return UI.toast('Pedido com pagamento registrado não pode ser excluído. Use "Cancelar".', 'bad', 7000);
    var cust = S.customerById(o.customerId);
    var ok = await UI.confirm({ title: 'Excluir ' + o.number + '?',
      message: 'O pedido' + (cust ? ' de ' + cust.name : '') + ' (' + D.formatBRL(o.grandTotalCents || 0) + ') sai da lista para sempre.'
        + (o.quoteNumber ? ' O orçamento ' + o.quoteNumber + ' volta a "aprovado" e pode ser editado.' : '') + ' Não tem como desfazer.',
      danger: true, confirmLabel: 'Excluir pedido', cancelLabel: 'Voltar' });
    if (!ok) return;
    try {
      await S.deleteEntity('order', o.id);
      var q = o.quoteId ? S.quoteById(o.quoteId) : null;
      if (q && q.status === 'converted') {
        await S.saveEntity('quote', Workflow.desfazerConversao(q, o.number, { role: S.state.role, actorId: S.state.me.id, now: new Date().toISOString() }), false);
      }
      await S.audit('order.delete', 'order', o.id, o.number + ' excluído (' + o.status + ', ' + D.formatBRL(o.grandTotalCents || 0) + (cust ? ', ' + cust.name : '') + ')');
      UI.toast(o.number + ' excluído.', 'ok');
      if (q) App.go('quotes', q.id); else App.go('orders');
    } catch (err) { UI.toast('Não consegui excluir: ' + err.message, 'bad', 7000); }
  });

  App.on('o-occ', function (el) {
    try { S.assertCan('production.update'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var o = S.orderById(el.getAttribute('data-id'));
    if (!o) return;
    var s = UI.sheet({
      title: 'Registrar ocorrência', subtitle: o.number,
      body: h`<div class="fld"><label for="oc">O que aconteceu</label>
        <textarea id="oc" placeholder="Material chegou com defeito, cliente pediu alteração, equipamento parado..."></textarea>
        <div class="hint">Fica no histórico do pedido com seu nome e horário.</div></div>`,
      footerHtml: h`<button class="btn" data-sheet-close>Cancelar</button><button class="btn btn-p" data-ok>Registrar</button>`
    });
    s.foot.querySelector('[data-ok]').onclick = async function () {
      var text = s.body.querySelector('#oc').value.trim();
      if (!text) return UI.toast('Descreva a ocorrência.', 'bad');
      o.occurrences = (o.occurrences || []).concat([{ at: new Date().toISOString(), text: text, actorId: S.state.me.id, actorRole: S.state.role }]);
      await S.saveEntity('order', o, false);
      await S.audit('order.occurrence', 'order', o.id, text.slice(0, 120));
      s.close(); UI.toast('Ocorrência registrada.', 'ok'); App.render();
    };
  });

  /* ---------------- clientes (4.8) ---------------- */
  var custSearch = '';
  C.viewCustomers = function () {
    var all = S.state.customers.slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
    var term = custSearch.toLowerCase().trim();
    var shown = term ? all.filter(function (c) {
      return (String(c.name) + ' ' + (c.document || '') + ' ' + (c.phone || '') + ' ' + (c.email || '')).toLowerCase().indexOf(term) >= 0;
    }) : all;
    return h`
      <div class="sec-h"><div><h1>Clientes</h1><p>${all.length} cadastrado${all.length === 1 ? '' : 's'}</p></div>
        ${S.can('customer.manage') ? h`<button class="btn btn-p btn-s" data-act="cust-new">${icon('plus', 14)}Novo</button>` : ''}</div>
      ${all.length ? h`<div class="fld"><input type="text" placeholder="Buscar por nome, documento ou telefone"
        value="${custSearch}" data-oninput="cust-search" aria-label="Buscar cliente"></div>` : ''}
      ${shown.length ? h`<div class="list">${shown.map(function (c) {
        var qs = S.state.quotes.filter(function (q) { return q.customerId === c.id; }).length;
        var os = S.state.orders.filter(function (o) { return o.customerId === c.id; }).length;
        return h`<button class="item" data-act="open-cust" data-id="${c.id}">
          <div class="item-h"><div style="min-width:0">
            <div class="item-t">${c.name}</div>
            <div class="item-m">${c.document ? D.formatDocument(c.document) : 'sem documento'}${c.phone ? ' · ' + D.formatPhone(c.phone) : ''}</div>
            <div class="row" style="margin-top:8px;gap:6px">
              ${UI.badge('neutral', qs + ' orçamento' + (qs === 1 ? '' : 's'))}
              ${UI.badge(os ? 'ok' : 'neutral', os + ' pedido' + (os === 1 ? '' : 's'))}
              ${c.status === 'inactive' ? UI.badge('bad', 'inativo') : ''}
            </div></div>
            <span style="color:var(--ink-4);flex:none;margin-top:4px">${icon('chev')}</span></div></button>`;
      })}</div>` : h`<div class="card">${UI.empty('users', all.length ? 'Nada encontrado' : 'Nenhum cliente',
        all.length ? 'Nenhum cliente corresponde à busca.' : 'Cadastre clientes para vincular orçamentos e pedidos.',
        !all.length && S.can('customer.manage') ? h`<button class="btn btn-p" data-act="cust-new">${icon('plus')}Cadastrar cliente</button>` : null)}</div>`}`;
  };
  App.on('cust-search', function (el) {
    custSearch = el.value;
    var pos = el.selectionStart; App.render();
    var again = document.querySelector('[data-oninput="cust-search"]');
    if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (e) {} }
  });
  App.on('open-cust', function (el) { App.go('customers', el.getAttribute('data-id')); });

  C.viewCustomer = function (id) {
    var c = S.customerById(id);
    if (!c) return h`<div class="card">${UI.empty('users', 'Cliente não encontrado', '', h`<button class="btn" data-nav="customers">Voltar</button>`)}</div>`;
    var qs = S.state.quotes.filter(function (q) { return q.customerId === c.id; })
      .sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); });
    var os = S.state.orders.filter(function (o) { return o.customerId === c.id; })
      .sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
    var billed = os.filter(function (o) { return o.status !== 'cancelled'; })
      .reduce(function (s, o) { return s + (o.grandTotalCents || 0); }, 0);
    var paid = os.reduce(function (s, o) { return s + S.paidCentsOfOrder(o.id); }, 0);
    var masked = !S.can('customer.pii.view');

    return h`
      <button class="btn btn-s btn-ghost" style="margin-bottom:14px" data-nav="customers">${icon('back', 14)}Clientes</button>
      <div class="sec-h"><div><h1>${c.name}</h1><p>cliente desde ${UI.dateBR(c.createdAt)}</p></div>
        ${S.can('customer.manage') ? h`<button class="btn btn-s" data-act="cust-edit" data-id="${c.id}">${icon('edit', 14)}Editar</button>` : ''}</div>

      ${masked ? h`<div class="sec">${UI.note('info', 'Seu acesso não inclui dados pessoais completos. Campos sensíveis estão ocultos.')}</div>` : ''}

      <section class="sec"><div class="card card-p"><table class="brk">
        <tr><td>Documento</td><td>${masked ? '•••' : (c.document ? D.formatDocument(c.document) : '—')}</td></tr>
        <tr><td>Telefone</td><td>${masked ? '•••' : (c.phone ? D.formatPhone(c.phone) : '—')}</td></tr>
        <tr><td>E-mail</td><td>${masked ? '•••' : (c.email || '—')}</td></tr>
        <tr><td>Endereço</td><td>${masked ? '•••' : (c.address || '—')}</td></tr>
        ${c.notes ? h`<tr><td>Observações</td><td>${c.notes}</td></tr>` : ''}
      </table></div></section>

      ${S.can('report.view') ? h`<section class="sec"><div class="grid g2">
        <div class="kpi"><div class="l">Em pedidos</div><div class="v">${D.formatBRL(billed)}</div>
          <div class="d">${os.length} pedido${os.length === 1 ? '' : 's'} não cancelado${os.length === 1 ? '' : 's'}</div></div>
        <div class="kpi"><div class="l">Recebido</div><div class="v">${D.formatBRL(paid)}</div>
          <div class="d">pagamentos registrados</div></div>
      </div></section>` : ''}

      <section class="sec"><div class="sec-h"><h2>Pedidos</h2></div>
        ${os.length ? h`<div class="list">${os.map(C.orderRow)}</div>` : h`<div class="card">${UI.empty('order', 'Nenhum pedido', 'Este cliente ainda não fechou pedido.')}</div>`}</section>

      <section class="sec"><div class="sec-h"><h2>Orçamentos</h2></div>
        ${qs.length ? h`<div class="list">${qs.map(C.quoteRow)}</div>` : h`<div class="card">${UI.empty('quote', 'Nenhum orçamento', '')}</div>`}</section>`;
  };

  App.on('cust-new', function () { C.customerForm(null); });
  App.on('cust-edit', function (el) { C.customerForm(S.customerById(el.getAttribute('data-id'))); });

  C.customerForm = function (existing, onSaved) {
    try { S.assertCan('customer.manage'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var c = existing ? JSON.parse(JSON.stringify(existing)) : { name: '', document: '', phone: '', email: '', address: '', notes: '', status: 'active' };
    var s = UI.sheet({
      title: existing ? 'Editar cliente' : 'Novo cliente',
      subtitle: existing ? c.name : 'Dados mínimos para orçar e entregar',
      body: h`
        <div class="fld"><label for="cn">Nome ou razão social *</label>
          <input id="cn" type="text" value="${c.name}" required></div>
        <div class="fld"><label for="cd">CPF ou CNPJ</label>
          <input id="cd" type="text" inputmode="numeric" value="${c.document || ''}" placeholder="somente números">
          <div class="hint">Validado por dígito verificador. Deixe vazio se não tiver.</div>
          <div class="err-txt" data-err-cd style="display:none"></div></div>
        <div class="grid g2">
          <div class="fld"><label for="cp">Telefone / WhatsApp</label>
            <input id="cp" type="tel" inputmode="numeric" value="${c.phone || ''}" placeholder="11999998888"></div>
          <div class="fld"><label for="ce">E-mail</label>
            <input id="ce" type="email" value="${c.email || ''}" placeholder="cliente@email.com">
            <div class="err-txt" data-err-ce style="display:none"></div></div>
        </div>
        <div class="fld"><label for="ca">Endereço de entrega</label>
          <input id="ca" type="text" value="${c.address || ''}" placeholder="Rua, número, bairro, cidade"></div>
        <div class="fld"><label for="co">Observações</label>
          <textarea id="co" placeholder="Preferências, histórico, condição comercial...">${c.notes || ''}</textarea></div>
        ${existing ? h`<label class="chk ${c.status === 'inactive' ? 'on' : ''}"><input type="checkbox" id="ci" ${c.status === 'inactive' ? UI.raw('checked') : ''}>
          <span><span class="cl">Cliente inativo</span><span class="cs">Deixa de aparecer como opção em novos orçamentos</span></span></label>` : ''}
        <div class="hr"></div>
        ${UI.note('info', 'Dado pessoal coletado só para orçar, produzir e entregar (LGPD, art. 7º, V — execução de contrato). Não colete o que você não vai usar.')}`,
      footerHtml: h`<button class="btn" data-sheet-close>Cancelar</button><button class="btn btn-p" data-ok>${existing ? 'Salvar' : 'Cadastrar'}</button>`
    });
    s.foot.querySelector('[data-ok]').onclick = async function (ev) {
      var btn = ev.currentTarget;
      var name = s.body.querySelector('#cn').value.trim();
      var doc = D.onlyDigits(s.body.querySelector('#cd').value);
      var email = s.body.querySelector('#ce').value.trim();
      var errCd = s.body.querySelector('[data-err-cd]'), errCe = s.body.querySelector('[data-err-ce]');
      errCd.style.display = 'none'; errCe.style.display = 'none';
      s.body.querySelector('#cd').setAttribute('aria-invalid', 'false');
      s.body.querySelector('#ce').setAttribute('aria-invalid', 'false');
      if (!name) { s.body.querySelector('#cn').focus(); return UI.toast('Informe o nome.', 'bad'); }
      if (doc && !D.isValidDocument(doc)) {
        errCd.textContent = 'CPF/CNPJ inválido: o dígito verificador não fecha.';
        errCd.style.display = 'block';
        s.body.querySelector('#cd').setAttribute('aria-invalid', 'true');
        return;
      }
      if (email && !D.isValidEmail(email)) {
        errCe.textContent = 'E-mail inválido.'; errCe.style.display = 'block';
        s.body.querySelector('#ce').setAttribute('aria-invalid', 'true');
        return;
      }
      var dup = S.state.customers.filter(function (x) {
        return doc && x.document === doc && x.id !== (existing && existing.id);
      })[0];
      if (dup) return UI.toast('Já existe cliente com este documento: ' + dup.name, 'bad');

      btn.disabled = true; btn.innerHTML = UI.render(h`<span class="spin w"></span>Salvando`);
      try {
        var rec = existing ? Object.assign({}, existing) : { id: S.newId('c') };
        rec.name = name; rec.document = doc; rec.phone = D.onlyDigits(s.body.querySelector('#cp').value);
        rec.email = email; rec.address = s.body.querySelector('#ca').value.trim();
        rec.notes = s.body.querySelector('#co').value.trim();
        var ci = s.body.querySelector('#ci');
        rec.status = ci && ci.checked ? 'inactive' : 'active';
        await S.saveEntity('customer', rec, !existing);
        await S.audit(existing ? 'customer.update' : 'customer.create', 'customer', rec.id, rec.name);
        s.close(); UI.toast(existing ? 'Cliente atualizado.' : 'Cliente cadastrado.', 'ok');
        if (onSaved) onSaved(rec);
        App.render();
      } catch (err) {
        UI.toast(err.message || 'Falha ao salvar.', 'bad');
        btn.disabled = false; btn.textContent = existing ? 'Salvar' : 'Cadastrar';
      }
    };
  };
})();
