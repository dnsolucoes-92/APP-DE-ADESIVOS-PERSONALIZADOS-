/* =====================================================================
 * OPERAÇÃO — produção, configuração (preço, produtos, equipe) e auditoria
 * ===================================================================== */
var Ops = (function () {
  'use strict';
  var h = UI.html, icon = UI.icon, S = Store, C = Commerce;

  /* ---------------- produção (4.7) ---------------- */
  var KAN = ['pending_production', 'in_production', 'in_finishing', 'in_review', 'ready'];
  /* etapas raras: a coluna só aparece quando tem pedido nela */
  var KAN_RARA = ['in_finishing', 'in_review'];

  function viewProduction() {
    var orders = S.state.orders.filter(function (o) { return KAN.indexOf(o.status) >= 0; });
    var waiting = S.state.orders.filter(function (o) {
      return ['pending_confirmation', 'pending_payment'].indexOf(o.status) >= 0;
    });
    var today = UI.todayIso();
    var late = orders.filter(function (o) { return o.promisedDate && String(o.promisedDate) < String(today); });
    var blocked = orders.filter(function (o) {
      return o.status === 'pending_production' && (o.items || []).some(function (it) { return it.requiresArtwork && !it.artworkApproved; });
    });

    if (!orders.length && !waiting.length) {
      return h`<div class="sec-h"><div><h1>Instalações</h1><p>o que está agendado e em andamento</p></div></div>
        <div class="card">${UI.empty('factory', 'Fila vazia',
          'Pedido aparece aqui quando o orçamento é convertido e o pagamento acordado é registrado.')}</div>`;
    }

    return h`
      <div class="sec-h"><div><h1>Instalações</h1>
        <p>${orders.length} na fila${late.length ? ' · ' + late.length + ' atrasado' + (late.length === 1 ? '' : 's') : ''}</p></div></div>

      ${late.length ? h`<div class="sec">${UI.note('bad',
        h`Atrasado${late.length === 1 ? '' : 's'}: ${late.map(function (o) { return o.number; }).join(', ')}.`, 'Prazo vencido')}</div>` : ''}
      ${blocked.length ? h`<div class="sec">${UI.note('warn',
        h`Travado${blocked.length === 1 ? '' : 's'} por arte não aprovada: ${blocked.map(function (o) { return o.number; }).join(', ')}.`,
        'Aguardando arte')}</div>` : ''}

      <div class="kan">
        ${KAN.map(function (st) {
          var col = orders.filter(function (o) { return o.status === st; })
            .sort(function (a, b) { return String(a.promisedDate || '9999').localeCompare(String(b.promisedDate || '9999')); });
          if (!col.length && KAN_RARA.indexOf(st) >= 0) return '';
          var meta = Workflow.ORDER_STATUS[st];
          return h`<div class="kan-col">
            <div class="kan-h"><span>${meta.label}</span><span class="kan-n">${col.length}</span></div>
            <div class="stack-s">${col.length ? col.map(function (o) { return prodCard(o); })
              : h`<p class="muted t-xs" style="padding:4px 2px">vazio</p>`}</div></div>`;
        })}
      </div>

      ${waiting.length ? h`<section class="sec" style="margin-top:24px">
        <div class="sec-h"><div><h2>Antes da produção</h2>
          <p>Pedidos que ainda dependem de confirmação ou pagamento.</p></div></div>
        <div class="list">${waiting.map(C.orderRow)}</div></section>` : ''}`;
  }

  function prodCard(o) {
    var late = o.promisedDate && String(o.promisedDate) < String(UI.todayIso());
    var cust = S.customerById(o.customerId);
    var pend = (o.items || []).filter(function (it) { return it.requiresArtwork && !it.artworkApproved; }).length;
    var next = Workflow.listTransitions('order', o.status).filter(function (t) {
      /* no quadro só o próximo passo do dia a dia; o resto fica no pedido */
      return Rbac.can(S.state.role, t.permission) && t.to !== 'cancelled' && !t.rara;
    });
    var lo = S.liveOrder(o);
    return h`<div class="card card-p" style="padding:11px 12px">
      <button class="row-t" style="background:none;border:0;padding:0;width:100%;text-align:left;cursor:pointer"
        data-act="open-order" data-id="${o.id}">
        <div style="flex:1;min-width:0">
          <div class="b t-s">${o.number}</div>
          <div class="muted t-xs" style="margin-top:1px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${cust ? cust.name : '—'}</div>
        </div>
      </button>
      <div class="row" style="margin-top:7px;gap:5px">
        ${late ? UI.badge('bad', UI.dateBR(o.promisedDate)) : o.promisedDate ? UI.badge('neutral', UI.dateBR(o.promisedDate)) : ''}
        ${pend ? UI.badge('warn', pend + ' sem arte') : ''}
      </div>
      <div class="muted t-xs" style="margin-top:7px;line-height:1.45">
        ${(o.items || []).slice(0, 3).map(function (it) { return it.quantity + 'x ' + it.productName; }).join('<br>')}
        ${(o.items || []).length > 3 ? UI.raw('<br>+' + ((o.items || []).length - 3) + ' item(ns)') : ''}
      </div>
      ${next.length ? h`<div class="stack-s" style="margin-top:9px">${next.map(function (t) {
        var res = Workflow.evaluate('order', lo, t.to, S.state.role);
        return h`<button class="btn btn-s ${res.allowed ? 'btn-p' : ''}" data-act="o-trans" data-id="${o.id}" data-to="${t.to}"
          ${res.allowed ? '' : UI.raw('disabled title="' + UI.esc(res.reason) + '"')}>${t.label}</button>`;
      })}</div>` : ''}
    </div>`;
  }

  /* ---------------- configuração ---------------- */
  function viewSettings(sub) {
    // As telas abaixo são definidas no módulo de operação (parte 2):
    // sempre pelo objeto, nunca por identificador solto.
    if (sub === 'pricing') return viewPricing();
    if (sub === 'products') return Ops.viewProducts();
    if (sub === 'team') return Ops.viewTeam();
    if (sub === 'org') return Ops.viewOrg();
    if (sub === 'app') return Ops.viewApp();
    if (sub === 'publico') return Ops.viewPublico();
    var rule = S.activeRule();
    return h`
      <div class="sec-h"><div><h1>Configuração</h1><p>o que define o comportamento da operação</p></div></div>
      <div class="list">
        ${S.can('price_rule.read') ? h`<button class="item" data-act="set-go" data-v="pricing">
          <div class="item-h"><div><div class="item-t">Meus preços</div>
            <div class="item-m">${rule ? 'versão ' + rule.version + ' · ' + Object.keys(rule.models || {}).length + ' modelos' : 'nenhuma versão'}</div>
            <div class="row" style="margin-top:8px">${rule ? UI.badge('ok', 'em uso') : UI.badge('bad', 'faltando')}</div>
          </div><span style="color:var(--ink-4)">${icon('chev')}</span></div></button>` : ''}
        ${S.can('product.read') ? h`<button class="item" data-act="set-go" data-v="products">
          <div class="item-h"><div><div class="item-t">Serviços que eu faço</div>
            <div class="item-m">${S.state.products.length} serviço${S.state.products.length === 1 ? '' : 's'} cadastrado${S.state.products.length === 1 ? '' : 's'}</div>
          </div><span style="color:var(--ink-4)">${icon('chev')}</span></div></button>` : ''}
        ${S.can('member.manage') ? h`<button class="item" data-act="set-go" data-v="team">
          <div class="item-h"><div><div class="item-t">Equipe e permissões</div>
            <div class="item-m">${Object.keys(S.state.memberships).length} função atribuída</div>
          </div><span style="color:var(--ink-4)">${icon('chev')}</span></div></button>` : ''}
        ${S.can('org.manage') ? h`<button class="item" data-act="set-go" data-v="org">
          <div class="item-h"><div><div class="item-t">Dados da empresa e condições</div>
            <div class="item-m">numeração, validade, pagamento, entrega</div>
          </div><span style="color:var(--ink-4)">${icon('chev')}</span></div></button>` : ''}
        ${S.can('org.manage') ? h`<button class="item" data-act="set-go" data-v="publico">
          <div class="item-h"><div><div class="item-t">Orçamentador do cliente</div>
            <div class="item-m">link para mandar, InfiniteTag, receber pedido</div>
          </div><span style="color:var(--ink-4)">${icon('chev')}</span></div></button>` : ''}
        <button class="item" data-act="set-go" data-v="app">
          <div class="item-h"><div><div class="item-t">Aplicativo e backup</div>
            <div class="item-m">atalho no celular, app no computador, arquivo de backup</div>
          </div><span style="color:var(--ink-4)">${icon('chev')}</span></div></button>
      </div>`;
  }
  App.on('set-go', function (el) { App.go('settings', el.getAttribute('data-v')); });

  /* ---------------- tabela de preços (tudo definido por ele) ---------------- */
  function viewPricing() {
    var rule = S.activeRule();
    var history = S.state.rules.slice().sort(function (a, b) { return (b.version || 0) - (a.version || 0); });
    if (!rule) {
      return h`${backTo('Configuração')}
        <div class="card">${UI.empty('money', 'Nenhuma tabela de preços',
          'Aqui ficam os seus preços por m² de cada modelo de adesivo e o valor do deslocamento por região.',
          S.can('price_rule.manage') ? h`<div class="row" style="justify-content:center">
            <button class="btn btn-p" data-act="rule-new">${icon('plus')}Criar tabela</button>
            <button class="btn" data-act="seed-demo">Partir da estrutura pronta</button></div>` : null)}</div>`;
    }
    var semPreco = Object.keys(rule.models || {}).filter(function (k) { return !rule.models[k].priceM2Cents; });
    var zonasSemValor = Object.keys((rule.travel || {}).zones || {}).filter(function (k) { return !rule.travel.zones[k].valueCents; });
    return h`${backTo('Configuração')}
      <div class="sec-h"><div><h1>Tabela v${rule.version}</h1><p>${rule.label || ''}</p></div>
        ${semPreco.length || zonasSemValor.length ? UI.badge('warn', 'faltam preços') : UI.badge('ok', 'completa')}</div>

      ${UI.note('info', 'Todo valor desta tela é seu. O sistema não calcula preço a partir de custo: ele registra o que você define, soma, aplica o desconto que você mandou e mostra a margem.')}

      ${semPreco.length ? h`<div class="sec" style="margin-top:16px">${UI.note('warn',
        h`${semPreco.length} modelo${semPreco.length === 1 ? '' : 's'} sem preço por m²: ${semPreco.map(function (k) { return rule.models[k].name; }).join(', ')}.
          Serviço por metragem com modelo sem preço cai como "valor a definir".`, 'Preencher')}</div>` : ''}

      <section class="sec" style="margin-top:16px"><div class="card card-p">
        <h3 style="margin-bottom:10px">Modelos de adesivo</h3>
        <table class="brk">${Object.keys(rule.models || {}).map(function (k) {
          var m = rule.models[k];
          return h`<tr><td>${m.name}${m.note ? h`<span class="d">${m.note}</span>` : ''}</td>
            <td>${m.priceM2Cents ? D.formatBRL(m.priceM2Cents) + ' /m²' : '—'}
              ${m.costM2Cents ? h`<span class="d" style="font-weight:400">custo ${D.formatBRL(m.costM2Cents)}/m²</span>` : h`<span class="d" style="font-weight:400">sem custo</span>`}</td></tr>`;
        })}</table>
      </div></section>

      <section class="sec"><div class="card card-p">
        <h3 style="margin-bottom:10px">Deslocamento por região</h3>
        <table class="brk">${Object.keys((rule.travel || {}).zones || {}).map(function (k) {
          var z = rule.travel.zones[k];
          return h`<tr><td>${z.name}</td><td>${z.valueCents ? D.formatBRL(z.valueCents) : '—'}</td></tr>`;
        })}</table>
        <div class="hr"></div>
        <table class="brk">
          <tr><td>Modo padrão</td><td>${(rule.travel || {}).defaultMode === 'embedded' ? 'embutido' : (rule.travel || {}).defaultMode === 'none' ? 'não cobrar' : 'à parte'}</td></tr>
          <tr><td>Visita técnica<span class="d">abatida ao fechar</span></td><td>${(rule.visit || {}).valueCents ? D.formatBRL(rule.visit.valueCents) : '—'}</td></tr>
        </table>
      </div></section>

      <section class="sec"><div class="card card-p">
        <h3 style="margin-bottom:10px">Regras comerciais</h3>
        <table class="brk">
          <tr><td>Arredondamento</td><td>${(rule.rounding || {}).mode === 'none' ? 'sem' : 'para cima, múltiplo de ' + D.formatBRL((rule.rounding || {}).stepCents || 1)}</td></tr>
          <tr><td>Piso de margem<span class="d">só avisa, nunca muda o preço</span></td>
            <td>${(rule.policy || {}).minMarginBps ? D.formatBps(rule.policy.minMarginBps) : '—'}</td></tr>
          <tr><td>Tributos sobre a venda<span class="d">sai da sua margem</span></td><td>${D.formatBps((rule.taxes || {}).bps || 0)}</td></tr>
          <tr><td>Taxa de cartão<span class="d">sai da sua margem</span></td><td>${D.formatBps((rule.fees || {}).bps || 0)}</td></tr>
        </table>
        ${(rule.quantityBreaks || []).length ? h`<div class="hr"></div>
          <table class="brk">${(rule.quantityBreaks || []).map(function (b) {
            return h`<tr><td>Desconto a partir de ${b.minQty}</td><td>−${D.formatBps(b.discountBps)}</td></tr>`;
          })}</table>` : ''}
      </div></section>

      ${S.can('price_rule.manage') ? h`<section class="sec">
        <button class="btn btn-p btn-blk" data-act="rule-edit">${icon('edit', 15)}Editar meus preços</button>
        <p class="muted t-xs" style="margin-top:8px;line-height:1.5">
          Editar cria a v${(rule.version || 0) + 1} e arquiva a atual. Orçamento já emitido mantém o valor com que saiu.</p>
      </section>` : ''}

      ${history.length > 1 ? h`<section class="sec"><div class="sec-h"><h2>Versões anteriores</h2></div>
        <div class="card card-p"><table class="brk">${history.map(function (r) {
          return h`<tr><td>Versão ${r.version}${r.status === 'active' ? ' (em uso)' : ''}<span class="d">${r.label || ''} · ${UI.dateBR(r.createdAt)}</span></td>
            <td>${r.status === 'active' ? 'ativa' : 'arquivada'}</td></tr>`;
        })}</table></div></section>` : ''}`;
  }

  function backTo(label) {
    return h`<button class="btn btn-s btn-ghost" style="margin-bottom:14px" data-act="set-back">${icon('back', 14)}${label}</button>`;
  }
  App.on('set-back', function () { App.go('settings'); });

  App.on('rule-new', function () { ruleEditor(null); });
  App.on('rule-edit', function () { ruleEditor(S.activeRule()); });

  function ruleEditor(base) {
    try { S.assertCan('price_rule.manage'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var draft = base ? JSON.parse(JSON.stringify(base)) : JSON.parse(JSON.stringify(Seed.priceRuleV1));
    if (!draft.models) draft.models = {};
    if (!draft.travel) draft.travel = { defaultMode: 'separate', zones: {} };
    if (!draft.travel.zones) draft.travel.zones = {};
    if (!draft.visit) draft.visit = { valueCents: 0, deductible: true };
    if (!draft.policy) draft.policy = {};
    var nextVersion = S.state.rules.reduce(function (m, r) { return Math.max(m, r.version || 0); }, 0) + 1;
    function money(v) { return Number.isInteger(v) && v !== 0 ? (v / 100).toFixed(2).replace('.', ',') : ''; }
    function percent(v) { return Number.isInteger(v) && v !== 0 ? String(v / 100).replace('.', ',') : ''; }

    var s = UI.sheet({
      title: 'Meus preços', subtitle: 'será publicado como v' + nextVersion,
      footerHtml: h`<button class="btn" data-sheet-close>Cancelar</button><button class="btn btn-p" data-ok>Publicar v${nextVersion}</button>`
    });

    function paint() {
      s.body.innerHTML = UI.render(h`
        <div class="spread" style="margin-bottom:4px"><h3>Modelos de adesivo</h3>
          <button class="btn btn-s" data-add-model>${icon('plus', 13)}Adicionar</button></div>
        <p class="muted t-xs" style="margin-bottom:10px">Preço é quanto você cobra por m². Custo é opcional e só serve para o sistema te mostrar a margem.</p>
        <div class="stack-s" data-models>${Object.keys(draft.models).map(function (k) {
          var m = draft.models[k];
          return h`<div class="card card-p" style="padding:11px" data-model="${k}">
            <div class="fld" style="margin:0"><label>Modelo</label><input type="text" data-f="name" value="${m.name || ''}" placeholder="Adesivo perfurado"></div>
            <div class="grid g2" style="gap:8px;margin-top:8px">
              <div class="fld" style="margin:0"><label>Meu preço R$/m²</label><input type="text" inputmode="decimal" data-f="price" value="${money(m.priceM2Cents)}"></div>
              <div class="fld" style="margin:0"><label>Meu custo R$/m²</label><input type="text" inputmode="decimal" data-f="cost" value="${money(m.costM2Cents)}" placeholder="opcional"></div>
            </div>
            <div class="fld" style="margin:8px 0 0"><label>Observação</label><input type="text" data-f="note" value="${m.note || ''}"></div>
            <div class="tr" style="margin-top:8px"><button class="btn btn-s" data-del-model="${k}">${icon('trash', 13)}</button></div></div>`;
        })}</div>

        <div class="hr"></div>
        <div class="spread" style="margin-bottom:10px"><h3>Deslocamento por região</h3>
          <button class="btn btn-s" data-add-zone>${icon('plus', 13)}Adicionar</button></div>
        <div class="stack-s" data-zones>${Object.keys(draft.travel.zones).map(function (k) {
          var z = draft.travel.zones[k];
          return h`<div class="card card-p" style="padding:11px" data-zone="${k}">
            <div class="grid g2" style="gap:8px">
              <div class="fld" style="margin:0"><label>Região</label><input type="text" data-f="name" value="${z.name || ''}"></div>
              <div class="fld" style="margin:0"><label>Quanto cobro R$</label><input type="text" inputmode="decimal" data-f="value" value="${money(z.valueCents)}"></div>
            </div>
            <div class="tr" style="margin-top:8px"><button class="btn btn-s" data-del-zone="${k}">${icon('trash', 13)}</button></div></div>`;
        })}</div>
        <div class="grid g2" style="margin-top:10px">
          <div class="fld"><label for="t-mode">Modo padrão</label>
            <select id="t-mode">
              <option value="separate" ${draft.travel.defaultMode !== 'embedded' && draft.travel.defaultMode !== 'none' ? UI.raw('selected') : ''}>Cobrar à parte</option>
              <option value="embedded" ${draft.travel.defaultMode === 'embedded' ? UI.raw('selected') : ''}>Embutir no total</option>
              <option value="none" ${draft.travel.defaultMode === 'none' ? UI.raw('selected') : ''}>Não cobrar</option>
            </select></div>
          <div class="fld"><label for="vi">Visita técnica (R$)</label>
            <input id="vi" type="text" inputmode="decimal" value="${money(draft.visit.valueCents)}" placeholder="0,00"></div>
        </div>

        <div class="hr"></div>
        <h3 style="margin-bottom:10px">Regras comerciais</h3>
        <div class="grid g2">
          <div class="fld"><label for="r-step">Arredondar para (R$)</label>
            <input id="r-step" type="text" inputmode="decimal" value="${money((draft.rounding || {}).stepCents)}" placeholder="sem arredondar">
            <div class="hint">sempre para cima</div></div>
          <div class="fld"><label for="r-minm">Piso de margem (%)</label>
            <input id="r-minm" type="text" inputmode="decimal" value="${percent(draft.policy.minMarginBps)}" placeholder="opcional">
            <div class="hint">só avisa, nunca muda o preço</div></div>
          <div class="fld"><label for="r-tax">Tributos (%)</label>
            <input id="r-tax" type="text" inputmode="decimal" value="${percent((draft.taxes || {}).bps)}" placeholder="0"></div>
          <div class="fld"><label for="r-fee">Taxa de cartão (%)</label>
            <input id="r-fee" type="text" inputmode="decimal" value="${percent((draft.fees || {}).bps)}" placeholder="0"></div>
        </div>
        ${UI.note('info', 'Tributo e taxa não sobem o seu preço: eles saem da sua margem. O sistema mostra o quanto, para você decidir se quer reajustar.')}

        <div class="hr"></div>
        <div class="fld"><label for="r-label">Identificação desta versão</label>
          <input id="r-label" type="text" placeholder="Ex.: preços de dezembro/2026" value=""></div>`);
      wire();
    }

    function wire() {
      s.body.querySelectorAll('[data-del-model]').forEach(function (b) {
        b.onclick = function () { collect(); delete draft.models[b.getAttribute('data-del-model')]; paint(); };
      });
      s.body.querySelectorAll('[data-del-zone]').forEach(function (b) {
        b.onclick = function () { collect(); delete draft.travel.zones[b.getAttribute('data-del-zone')]; paint(); };
      });
      var am = s.body.querySelector('[data-add-model]');
      if (am) am.onclick = function () {
        collect();
        var k = 'mod_' + Date.now().toString(36);
        draft.models[k] = { id: k, name: '', priceM2Cents: 0, costM2Cents: 0, note: '' };
        paint();
        var rows = s.body.querySelectorAll('[data-model]');
        var last = rows[rows.length - 1];
        if (last) { last.scrollIntoView({ block: 'center' }); var i = last.querySelector('input'); if (i) i.focus(); }
      };
      var az = s.body.querySelector('[data-add-zone]');
      if (az) az.onclick = function () {
        collect();
        var k = 'zone_' + Date.now().toString(36);
        draft.travel.zones[k] = { id: k, name: '', valueCents: 0 };
        paint();
      };
    }

    function collect() {
      var b = s.body;
      var gv = function (id) { var n = b.querySelector(id); return n ? n.value.trim() : ''; };
      b.querySelectorAll('[data-model]').forEach(function (el) {
        var k = el.getAttribute('data-model'), t = draft.models[k]; if (!t) return;
        var f = function (n) { var x = el.querySelector('[data-f="' + n + '"]'); return x ? x.value : ''; };
        t.name = f('name').trim();
        t.priceM2Cents = D.parseMoneyToCents(f('price')) || 0;
        t.costM2Cents = D.parseMoneyToCents(f('cost')) || 0;
        t.note = f('note').trim();
      });
      b.querySelectorAll('[data-zone]').forEach(function (el) {
        var k = el.getAttribute('data-zone'), t = draft.travel.zones[k]; if (!t) return;
        var f = function (n) { var x = el.querySelector('[data-f="' + n + '"]'); return x ? x.value : ''; };
        t.name = f('name').trim();
        t.valueCents = D.parseMoneyToCents(f('value')) || 0;
      });
      draft.travel.defaultMode = gv('#t-mode') || 'separate';
      draft.visit = { valueCents: D.parseMoneyToCents(gv('#vi') || '0') || 0, deductible: true };
      var step = D.parseMoneyToCents(gv('#r-step') || '0') || 0;
      draft.rounding = step > 1 ? { stepCents: step, mode: 'up' } : { stepCents: 1, mode: 'none' };
      draft.policy.minMarginBps = D.parsePercentToBps(gv('#r-minm') || '0') || 0;
      draft.taxes = { bps: D.parsePercentToBps(gv('#r-tax') || '0') || 0 };
      draft.fees = { bps: D.parsePercentToBps(gv('#r-fee') || '0') || 0 };
      draft.labelInput = gv('#r-label');
    }

    paint();

    s.foot.querySelector('[data-ok]').onclick = async function (ev) {
      var btn = ev.currentTarget;
      collect();
      var problems = [];
      Object.keys(draft.models).forEach(function (k) {
        if (!draft.models[k].name) problems.push('Há modelo de adesivo sem nome.');
      });
      Object.keys(draft.travel.zones).forEach(function (k) {
        if (!draft.travel.zones[k].name) problems.push('Há região de deslocamento sem nome.');
      });
      if (!Object.keys(draft.models).length) problems.push('Cadastre pelo menos um modelo de adesivo.');
      if (problems.length) {
        return UI.sheet({ title: 'Corrija antes de publicar',
          body: h`<div class="note bad">${icon('warn')}<div><ul class="note-list">${problems.map(function (x) { return h`<li>${x}</li>`; })}</ul></div></div>`,
          footerHtml: h`<button class="btn btn-p" data-sheet-close>Entendi</button>` });
      }
      btn.disabled = true; btn.innerHTML = UI.render(h`<span class="spin w"></span>Publicando`);
      try {
        var old = S.activeRule();
        var rec = JSON.parse(JSON.stringify(draft));
        delete rec.labelInput;
        rec.id = 'rule_v' + nextVersion + '_' + Date.now().toString(36);
        rec.version = nextVersion; rec.status = 'active';
        rec.label = (draft.labelInput || '').trim() || ('Versão ' + nextVersion);
        rec.validated = true;
        rec.organizationId = S.ORG_ID;
        Object.keys(rec.models).forEach(function (k) { rec.models[k].id = k; });
        Object.keys(rec.travel.zones).forEach(function (k) { rec.travel.zones[k].id = k; });
        await S.saveEntity('rule', rec, true);
        if (old && old.id !== rec.id) { old.status = 'archived'; await S.saveEntity('rule', old, false); }
        await S.audit('price_rule.publish', 'rule', rec.id, 'Preços v' + nextVersion + ' publicados');
        s.close(); UI.toast('Preços v' + nextVersion + ' publicados.', 'ok'); App.render();
      } catch (e2) {
        UI.toast(e2.message || 'Falha ao publicar.', 'bad');
        btn.disabled = false; btn.textContent = 'Publicar v' + nextVersion;
      }
    };
  }

  return {
    viewProduction: viewProduction, viewSettings: viewSettings,
    viewProducts: null, viewTeam: null, viewOrg: null, viewAudit: null, viewApp: null, viewPublico: null,
    backTo: backTo
  };
})();
