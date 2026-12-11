/* ===== OPERAÇÃO (parte 2) — produtos, equipe, empresa, auditoria ===== */
(function () {
  'use strict';
  var h = UI.html, icon = UI.icon, S = Store, O = Ops;

  /* ---------------- produtos (4.1) ---------------- */
  O.viewProducts = function () {
    var all = S.state.products.slice().sort(function (a, b) {
      return String(a.category + a.name).localeCompare(String(b.category + b.name));
    });
    return h`${O.backTo('Configuração')}
      <div class="sec-h"><div><h1>Serviços</h1><p>${all.length} cadastrado${all.length === 1 ? '' : 's'}</p></div>
        ${S.can('product.manage') ? h`<button class="btn btn-p btn-s" data-act="prod-new">${icon('plus', 14)}Novo</button>` : ''}</div>
      ${UI.note('info', 'Você cadastra o serviço e o preço. O sistema nunca calcula um valor de venda — ele registra o seu.')}
      <div class="list" style="margin-top:16px">${all.length ? all.map(function (p) {
        return h`<button class="item" data-act="prod-edit" data-id="${p.id}">
          <div class="item-h"><div style="min-width:0">
            <div class="item-t">${p.name}</div>
            <div class="item-m">${p.category}${p.description ? ' · ' + p.description : ''}</div>
            <div class="row" style="margin-top:8px;gap:6px">
              ${p.status === 'active' ? UI.badge('ok', 'ativo') : UI.badge('neutral', p.status === 'archived' ? 'arquivado' : 'inativo')}
              ${p.basis === 'manual' ? UI.badge('warn', 'orçar no local')
                : p.basis === 'fixed' ? (p.priceCents > 0 ? UI.badge('ok', D.formatBRL(p.priceCents)) : UI.badge('bad', 'sem preço'))
                : UI.badge('info', 'por m²')}
              ${p.costCents ? UI.badge('neutral', 'custo ' + D.formatBRL(p.costCents)) : ''}
            </div></div><span style="color:var(--ink-4)">${icon('chev')}</span></div></button>`;
      }) : h`<div class="card">${UI.empty('catalog', 'Nenhum serviço', 'Cadastre o primeiro tipo de aplicação para começar a orçar.',
        S.can('product.manage') ? h`<button class="btn btn-p" data-act="prod-new">${icon('plus')}Cadastrar</button>` : null)}</div>`}</div>`;
  };

  App.on('prod-new', function () { productForm(null); });
  App.on('prod-edit', function (el) { productForm(S.productById(el.getAttribute('data-id'))); });

  function productForm(existing) {
    try { S.assertCan('product.manage'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var rule = S.activeRule();
    if (!rule) return UI.toast('Crie a tabela de preços antes: os modelos de adesivo vêm dela.', 'bad');
    var p = existing ? JSON.parse(JSON.stringify(existing)) : {
      name: '', category: '', description: '', basis: 'fixed', status: 'active',
      priceCents: 0, costCents: 0, allowedModels: [], minPriceCents: 0,
      requiresArtwork: false, requiresVisit: false, leadTimeDays: 3
    };
    var cats = {};
    S.state.products.forEach(function (x) { if (x.category) cats[x.category] = true; });
    Seed.products.forEach(function (x) { if (x.category) cats[x.category] = true; });
    function money(c) { return Number.isInteger(c) && c !== 0 ? (c / 100).toFixed(2).replace('.', ',') : ''; }

    var s = UI.sheet({
      title: existing ? 'Editar serviço' : 'Novo serviço',
      subtitle: existing ? p.name : 'você define o preço; o sistema só registra',
      footerHtml: h`<button class="btn" data-sheet-close>Cancelar</button><button class="btn btn-p" data-ok>${existing ? 'Salvar' : 'Cadastrar'}</button>`
    });

    function paint() {
      s.body.innerHTML = UI.render(h`
        <div class="fld"><label for="p-name">Nome do serviço *</label>
          <input id="p-name" type="text" value="${p.name}" placeholder="Instalação de adesivo no vidro traseiro do carro"></div>
        <div class="grid g2">
          <div class="fld"><label for="p-cat">Categoria *</label>
            <input id="p-cat" type="text" value="${p.category}" list="cat-list" placeholder="Veículo">
            <datalist id="cat-list">${Object.keys(cats).map(function (c) { return h`<option value="${c}"></option>`; })}</datalist></div>
          <div class="fld"><label for="p-lead">Prazo (dias úteis)</label>
            <input id="p-lead" type="number" min="0" value="${p.leadTimeDays || 0}"></div>
        </div>
        <div class="fld"><label for="p-desc">Descrição</label>
          <input id="p-desc" type="text" value="${p.description || ''}"></div>

        <div class="fld"><label for="p-basis">Como você cobra *</label>
          <select id="p-basis">
            <option value="fixed" ${p.basis === 'fixed' ? UI.raw('selected') : ''}>Preço fechado, material incluso</option>
            <option value="area" ${p.basis === 'area' ? UI.raw('selected') : ''}>Por m², usando o preço do modelo</option>
            <option value="manual" ${p.basis === 'manual' ? UI.raw('selected') : ''}>Orçar no local</option>
          </select></div>

        ${p.basis === 'fixed' ? h`
          <div class="grid g2">
            <div class="fld"><label for="p-price">Meu preço (R$) *</label>
              <input id="p-price" type="text" inputmode="decimal" value="${money(p.priceCents)}" placeholder="180,00">
              <div class="hint">valor cheio, com material</div></div>
            <div class="fld"><label for="p-cost">Meu custo (R$)</label>
              <input id="p-cost" type="text" inputmode="decimal" value="${money(p.costCents)}" placeholder="opcional">
              <div class="hint">só para ver margem</div></div>
          </div>` : ''}

        ${p.basis === 'area' ? h`
          <h3 style="margin:14px 0 8px">Modelos que posso usar neste serviço *</h3>
          <div class="stack-s">${Object.keys(rule.models || {}).map(function (k) {
            var on = (p.allowedModels || []).indexOf(k) >= 0;
            var m = rule.models[k];
            return h`<label class="chk ${on ? 'on' : ''}" style="padding:7px 10px"><input type="checkbox" data-mod="${k}" ${on ? UI.raw('checked') : ''}>
              <span><span class="cl t-s">${m.name}</span>
                <span class="cs">${m.priceM2Cents ? D.formatBRL(m.priceM2Cents) + '/m²' : 'sem preço definido'}</span></span></label>`;
          })}</div>
          <div class="grid g2" style="margin-top:12px">
            <div class="fld"><label for="p-min">Valor mínimo do serviço (R$)</label>
              <input id="p-min" type="text" inputmode="decimal" value="${money(p.minPriceCents)}" placeholder="opcional">
              <div class="hint">protege peça pequena</div></div>
            <div class="fld"><label for="p-price">Taxa fixa de instalação (R$)</label>
              <input id="p-price" type="text" inputmode="decimal" value="${money(p.priceCents)}" placeholder="opcional">
              <div class="hint">somada ao valor do m²</div></div>
          </div>` : ''}

        <div class="hr"></div>
        <label class="chk ${p.requiresArtwork ? 'on' : ''}"><input type="checkbox" id="p-art" ${p.requiresArtwork ? UI.raw('checked') : ''}>
          <span><span class="cl">Exige arte do cliente</span><span class="cs">a aplicação fica travada até a arte ser aprovada</span></span></label>
        <label class="chk ${p.requiresVisit ? 'on' : ''}" style="margin-top:8px"><input type="checkbox" id="p-visit" ${p.requiresVisit ? UI.raw('checked') : ''}>
          <span><span class="cl">Preciso ver antes</span><span class="cs">o sistema avisa antes de virar ordem de serviço</span></span></label>
        <label class="chk ${p.status !== 'active' ? 'on' : ''}" style="margin-top:8px"><input type="checkbox" id="p-inact" ${p.status !== 'active' ? UI.raw('checked') : ''}>
          <span><span class="cl">Serviço inativo</span><span class="cs">sai do catálogo</span></span></label>`);
      s.body.querySelector('#p-basis').onchange = function (e) { collectAll(); p.basis = e.target.value; paint(); };
    }

    function collectAll() {
      var b = s.body;
      var gv = function (id) { var n = b.querySelector(id); return n ? n.value.trim() : ''; };
      var ck = function (id) { var n = b.querySelector(id); return !!(n && n.checked); };
      if (!b.querySelector('#p-name')) return;
      p.name = gv('#p-name'); p.category = gv('#p-cat'); p.description = gv('#p-desc');
      p.leadTimeDays = parseInt(gv('#p-lead'), 10) || 0;
      p.basis = gv('#p-basis') || 'fixed';
      p.requiresArtwork = ck('#p-art'); p.requiresVisit = ck('#p-visit');
      p.status = ck('#p-inact') ? 'inactive' : 'active';
      if (b.querySelector('#p-price')) p.priceCents = D.parseMoneyToCents(gv('#p-price')) || 0;
      if (b.querySelector('#p-cost')) p.costCents = D.parseMoneyToCents(gv('#p-cost')) || 0;
      if (b.querySelector('#p-min')) p.minPriceCents = D.parseMoneyToCents(gv('#p-min')) || 0;
      if (b.querySelector('[data-mod]')) {
        p.allowedModels = [];
        b.querySelectorAll('[data-mod]').forEach(function (c) { if (c.checked) p.allowedModels.push(c.getAttribute('data-mod')); });
      }
    }

    paint();

    s.foot.querySelector('[data-ok]').onclick = async function (ev) {
      var btn = ev.currentTarget;
      collectAll();
      if (!p.name) return UI.toast('Informe o nome do serviço.', 'bad');
      if (!p.category) return UI.toast('Informe a categoria.', 'bad');
      if (p.basis === 'area' && !p.allowedModels.length) return UI.toast('Selecione pelo menos um modelo de adesivo.', 'bad');
      if (p.basis === 'fixed' && !p.priceCents) {
        var segue = await UI.confirm({
          title: 'Salvar sem preço?',
          message: 'Este serviço vai ficar marcado como "sem preço" e todo orçamento com ele vai pedir o valor à mão.',
          confirmLabel: 'Salvar assim', cancelLabel: 'Voltar e preencher'
        });
        if (!segue) return;
      }
      btn.disabled = true; btn.innerHTML = UI.render(h`<span class="spin w"></span>Salvando`);
      try {
        var rec = existing ? Object.assign({}, existing, p) : Object.assign({ id: S.newId('s') }, p);
        await S.saveEntity('product', rec, !existing);
        await S.audit(existing ? 'product.update' : 'product.create', 'product', rec.id,
          rec.name + (rec.priceCents ? ' — ' + D.formatBRL(rec.priceCents) : ''));
        s.close(); UI.toast(existing ? 'Serviço atualizado.' : 'Serviço cadastrado.', 'ok'); App.render();
      } catch (e2) {
        UI.toast(e2.message || 'Falha ao salvar.', 'bad');
        btn.disabled = false; btn.textContent = existing ? 'Salvar' : 'Cadastrar';
      }
    };
  }

  /* ---------------- equipe (3.2) ---------------- */
  O.viewTeam = function () {
    var ids = Object.keys(S.state.memberships);
    setTimeout(resolveNames, 0);
    return h`${O.backTo('Configuração')}
      <div class="sec-h"><div><h1>Equipe e permissões</h1><p>quem faz o quê dentro da operação</p></div>
        ${S.hasUser() ? h`<button class="btn btn-p btn-s" data-act="team-add">${icon('plus', 14)}Atribuir</button>` : ''}</div>

      ${UI.note('warn', 'A função aqui só RESTRINGE. Quem a plataforma não autoriza a gravar continua sem gravar, mesmo marcado como Comercial. E quem a plataforma deixa editar o artefato pode, no limite, publicar outro código: isolamento de verdade exige o backend próprio.', 'O que esta tela pode e não pode')}

      <section class="sec" style="margin-top:16px">
        ${ids.length ? h`<div class="list">${ids.map(function (id) {
          var m = S.state.memberships[id];
          var r = Rbac.ROLES[m.role] || {};
          return h`<div class="card card-p">
            <div class="item-h"><div style="min-width:0">
              <div class="item-t" data-name="${id}">${id === S.state.me.id ? 'Você' : 'Carregando…'}</div>
              <div class="item-m">${r.label || m.role}</div>
              <div class="muted t-xs" style="margin-top:4px">${r.description || ''}</div>
            </div></div>
            <div class="row" style="margin-top:10px">
              <select data-role-for="${id}" style="flex:1">
                ${['owner', 'admin', 'sales', 'production', 'customer'].map(function (k) {
                  return h`<option value="${k}" ${m.role === k ? UI.raw('selected') : ''}>${Rbac.ROLES[k].label}</option>`;
                })}
              </select>
              <button class="btn btn-s btn-p" data-act="team-save" data-id="${id}">Salvar</button>
            </div></div>`;
        })}</div>` : h`<div class="card">${UI.empty('users', 'Nenhuma função atribuída',
          'Sem atribuição, a função de cada pessoa é derivada da plataforma: proprietário vira Proprietário, quem edita vira Administrador, o resto vira Comercial.')}</div>`}
      </section>

      <section class="sec"><div class="sec-h"><h2>O que cada função pode</h2></div>
        <div class="list">${['owner', 'admin', 'sales', 'production', 'customer'].map(function (k) {
          var r = Rbac.ROLES[k];
          return h`<div class="card card-p">
            <div class="b t-s">${r.label}</div>
            <p class="muted t-xs" style="margin-top:3px">${r.description}</p>
            <div class="row" style="margin-top:8px;gap:5px">${r.permissions.slice(0, 40).map(function (pm) {
              return h`<span class="bdg neutral t-xs">${Rbac.PERMISSIONS[pm] || pm}</span>`;
            })}</div></div>`;
        })}</div></section>`;
  };

  async function resolveNames() {
    var nodes = document.querySelectorAll('[data-name]');
    if (!nodes.length) return;
    var ids = [];
    nodes.forEach(function (n) { ids.push(n.getAttribute('data-name')); });
    var ps = await S.profiles(ids);
    nodes.forEach(function (n) {
      var id = n.getAttribute('data-name');
      var nm = (ps[id] && ps[id].name) || '';
      n.textContent = nm || (id === S.state.me.id ? 'Você' : 'Pessoa do time');
    });
  }

  App.on('team-save', async function (el) {
    var id = el.getAttribute('data-id');
    var sel = document.querySelector('[data-role-for="' + id + '"]');
    if (!sel) return;
    try {
      await S.setMembership(id, sel.value);
      UI.toast('Função atualizada.', 'ok');
      App.render();
    } catch (e) { UI.toast(e.message, 'bad'); }
  });

  App.on('team-add', function () {
    var s = UI.sheet({
      title: 'Atribuir função', subtitle: 'busque a pessoa na sua organização',
      body: h`<div class="fld"><label for="t-q">Buscar pessoa</label>
          <input id="t-q" type="text" placeholder="nome ou e-mail" autocomplete="off"></div>
        <div class="fld"><label for="t-role">Função</label>
          <select id="t-role">${['admin', 'sales', 'production', 'customer', 'owner'].map(function (k) {
            return h`<option value="${k}">${Rbac.ROLES[k].label}</option>`;
          })}</select></div>
        <div data-results><p class="muted t-s">Digite para buscar.</p></div>`,
      footerHtml: h`<button class="btn" data-sheet-close>Fechar</button>`
    });
    var input = s.body.querySelector('#t-q');
    var box = s.body.querySelector('[data-results]');
    var timer = null;
    async function search() {
      var q = input.value.trim();
      box.innerHTML = UI.render(h`<div class="row"><span class="spin"></span><span class="muted t-s">Buscando…</span></div>`);
      var hits = await S.searchUsers(q);
      if (!hits.length) {
        box.innerHTML = UI.render(h`${UI.note('info', 'Nenhuma pessoa encontrada. A busca só alcança quem está na sua organização no Claude.')}`);
        return;
      }
      box.innerHTML = UI.render(h`<div class="list">${hits.slice(0, 12).map(function (hit) {
        return h`<button class="item" data-pick="${hit.id}">
          <div class="item-t">${hit.name || 'Pessoa'}</div>
          ${hit.email ? h`<div class="item-m">${hit.email}</div>` : ''}</button>`;
      })}</div>`);
      box.querySelectorAll('[data-pick]').forEach(function (b) {
        b.onclick = async function () {
          try {
            await S.setMembership(b.getAttribute('data-pick'), s.body.querySelector('#t-role').value);
            s.close(); UI.toast('Função atribuída.', 'ok'); App.render();
          } catch (e) { UI.toast(e.message, 'bad'); }
        };
      });
    }
    input.oninput = function () { clearTimeout(timer); timer = setTimeout(search, 320); };
    input.onfocus = function () { if (!input.value) search(); };
  });

  /* ---------------- empresa ---------------- */
  O.viewOrg = function () {
    var org = S.state.org || {};
    var st = org.settings || {};
    var terms = st.paymentTerms || {};
    return h`${O.backTo('Configuração')}
      <div class="sec-h"><div><h1>Empresa e condições</h1><p>o que sai na proposta e o que o sistema exige</p></div></div>
      <form data-submit="org-save">
        <section class="sec"><div class="card card-p">
          <div class="fld"><label for="g-name">Nome</label><input id="g-name" type="text" value="${org.name || ''}"></div>
          <div class="fld"><label for="g-doc">CNPJ</label><input id="g-doc" type="text" inputmode="numeric" value="${org.document || ''}">
            <div class="err-txt" data-err-doc style="display:none"></div></div>
          <div class="fld"><label for="g-wa">WhatsApp</label><input id="g-wa" type="tel" value="${(st.contact && st.contact.whatsapp) || ''}"></div>
        </div></section>

        <section class="sec"><div class="card card-p">
          <h3 style="margin-bottom:10px">Numeração e validade</h3>
          <div class="grid g3">
            <div class="fld"><label for="g-qp">Prefixo do orçamento</label><input id="g-qp" type="text" value="${st.quotePrefix || 'ORC'}" maxlength="6"></div>
            <div class="fld"><label for="g-op">Prefixo do pedido</label><input id="g-op" type="text" value="${st.orderPrefix || 'PED'}" maxlength="6"></div>
            <div class="fld"><label for="g-val">Validade (dias)</label><input id="g-val" type="number" min="1" max="365" value="${st.quoteValidityDays || 7}"></div>
          </div>
          <p class="muted t-xs">A numeração é sequencial por ano. Trocar o prefixo não renumera o que já existe.</p>
        </div></section>

        <section class="sec"><div class="card card-p">
          <h3 style="margin-bottom:10px">Pagamento e entrega</h3>
          <div class="fld"><label for="g-dep">Sinal padrão para liberar produção (%)</label>
            <input id="g-dep" type="number" min="0" max="100" step="5" value="${(terms.depositBps || 0) / 100}">
            <div class="hint">O sistema trava a liberação de produção enquanto o sinal não estiver registrado.</div></div>
          <div class="fld"><label for="g-pnote">Condição de pagamento na proposta</label>
            <textarea id="g-pnote">${terms.note || ''}</textarea></div>
          <div class="fld"><label for="g-dnote">Condição de entrega na proposta</label>
            <textarea id="g-dnote">${(st.delivery && st.delivery.note) || ''}</textarea></div>
        </div></section>

        <button class="btn btn-p btn-blk" type="submit">Salvar configuração</button>
      </form>`;
  };

  App.on('org-save', async function (form) {
    try { S.assertCan('org.manage'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var g = function (id) { var n = document.getElementById(id); return n ? n.value.trim() : ''; };
    var doc = D.onlyDigits(g('g-doc'));
    var errDoc = document.querySelector('[data-err-doc]');
    errDoc.style.display = 'none';
    if (doc && !D.isValidCNPJ(doc)) {
      errDoc.textContent = 'CNPJ inválido: o dígito verificador não fecha.';
      errDoc.style.display = 'block';
      return;
    }
    var dep = D.parsePercentToBps(g('g-dep') || '0') || 0;
    if (dep < 0 || dep > 10000) return UI.toast('Sinal deve ficar entre 0% e 100%.', 'bad');
    var val = parseInt(g('g-val'), 10);
    if (!Number.isInteger(val) || val < 1 || val > 365) return UI.toast('Validade deve ficar entre 1 e 365 dias.', 'bad');
    var org = JSON.parse(JSON.stringify(S.state.org || {}));
    org.name = g('g-name') || 'Minha empresa';
    org.document = doc;
    org.settings = Object.assign({}, org.settings || {}, {
      quotePrefix: (g('g-qp') || 'ORC').toUpperCase(),
      orderPrefix: (g('g-op') || 'PED').toUpperCase(),
      quoteValidityDays: val,
      contact: Object.assign({}, (org.settings || {}).contact || {}, { whatsapp: g('g-wa') }),
      paymentTerms: { depositBps: dep, note: g('g-pnote') },
      delivery: { note: g('g-dnote') }
    });
    try {
      await S.saveOrg(org);
      UI.toast('Configuração salva.', 'ok');
      App.render();
    } catch (e) { UI.toast(e.message || 'Falha ao salvar.', 'bad'); }
  });

  /* ---------------- auditoria (Parte 6/7) ---------------- */
  var auditFilter = 'all';
  O.viewAudit = function () {
    var all = S.state.audit.slice();
    var kinds = {};
    all.forEach(function (a) { kinds[a.entity || 'outro'] = (kinds[a.entity || 'outro'] || 0) + 1; });
    var shown = auditFilter === 'all' ? all : all.filter(function (a) { return (a.entity || 'outro') === auditFilter; });
    setTimeout(resolveNames, 0);
    return h`
      <div class="sec-h"><div><h1>Auditoria</h1><p>${all.length} registro${all.length === 1 ? '' : 's'}</p></div></div>
      ${UI.note('warn', 'O registro é gravado no mesmo banco da operação. Quem tem permissão de escrita pode, em teoria, apagar linha. Trilha realmente inviolável exige armazenamento à parte, no backend próprio — está na lista de pendências.', 'Limite conhecido')}
      <div class="sec" style="margin-top:16px"><div class="segs">
        <button class="seg" aria-pressed="${auditFilter === 'all' ? 'true' : 'false'}" data-act="aud-f" data-v="all">Tudo <span class="n">${all.length}</span></button>
        ${Object.keys(kinds).map(function (k) {
          return h`<button class="seg" aria-pressed="${auditFilter === k ? 'true' : 'false'}" data-act="aud-f" data-v="${k}">${k} <span class="n">${kinds[k]}</span></button>`;
        })}
      </div></div>
      ${shown.length ? h`<div class="card card-p"><ul class="tl">${shown.slice(0, 150).map(function (a) {
        return h`<li><b>${a.summary || a.action}</b>
          <div class="w">${UI.dateTimeBR(a.at)} · <span data-name="${a.actorId || ''}">—</span>
            · ${(Rbac.ROLES[a.actorRole] && Rbac.ROLES[a.actorRole].label) || a.actorRole || ''}
            · <span class="mono t-xs">${a.action}</span></div></li>`;
      })}</ul></div>` : h`<div class="card">${UI.empty('shield', 'Nada registrado ainda',
        'Criação de orçamento, mudança de status, pagamento, aprovação de arte e troca de tabela de preço são registrados aqui.')}</div>`}`;
  };
  App.on('aud-f', function (el) { auditFilter = el.getAttribute('data-v'); App.render(); });
})();
