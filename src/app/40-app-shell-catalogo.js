/* =====================================================================
 * APLICAÇÃO — navegação, painel, catálogo e configurador
 * ===================================================================== */
var App = (function () {
  'use strict';
  var h = UI.html, icon = UI.icon, S = Store;
  var route = { name: 'dash', id: null, sub: null };

  /* Ordem por frequência de uso real na operação. No celular só as
   * quatro primeiras cabem na barra; o resto vai para "Mais". Oito
   * botões numa barra de 390px transbordam e a última seção fica
   * inalcançável — medido, não suposto. */
  var NAV = [
    { id: 'dash', label: 'Painel', icon: 'dash', perm: null },
    { id: 'quotes', label: 'Orçamentos', icon: 'quote', perm: 'quote.read' },
    { id: 'orders', label: 'Pedidos', icon: 'order', perm: 'order.read' },
    { id: 'production', label: 'Instalações', icon: 'factory', perm: 'production.read' },
    { id: 'catalog', label: 'Serviços', icon: 'catalog', perm: 'product.read' },
    { id: 'customers', label: 'Clientes', icon: 'users', perm: 'customer.read' },
    { id: 'settings', label: 'Configuração', icon: 'cog', perm: 'product.manage' },
    { id: 'audit', label: 'Auditoria', icon: 'shield', perm: 'audit.read' }
  ];
  var BAR_MAX = 5; // itens que cabem na barra do celular, contando "Mais"

  function visibleNav() {
    return NAV.filter(function (n) { return !n.perm || S.can(n.perm); });
  }

  // Divide entre o que fica na barra e o que vai para "Mais".
  function splitNav() {
    var all = visibleNav();
    if (all.length <= BAR_MAX) return { bar: all, more: [] };
    return { bar: all.slice(0, BAR_MAX - 1), more: all.slice(BAR_MAX - 1) };
  }

  function parseHash() {
    var p = (location.hash || '#/dash').replace(/^#\/?/, '').split('/');
    var name = p[0] || 'dash';
    var allowed = visibleNav().map(function (n) { return n.id; });
    if (allowed.indexOf(name) < 0) name = allowed[0] || 'dash';
    return { name: name, id: p[1] || null, sub: p[2] || null };
  }

  function go(name, id, sub) {
    location.hash = '#/' + name + (id ? '/' + id : '') + (sub ? '/' + sub : '');
  }

  /* ---------------- shell ---------------- */
  function renderShell() {
    var app = document.getElementById('app');
    var split = splitNav();
    var org = S.state.org || {};
    var roleLabel = (Rbac.ROLES[S.state.role] && Rbac.ROLES[S.state.role].label) || S.state.role;
    app.setAttribute('aria-busy', 'false');
    app.innerHTML = UI.render(h`
      <nav class="nav" aria-label="Seções">
        <div class="nav-brand"><div class="logo"><img src="assets/simbolo.webp" alt="" width="38" height="32"></div>
          <div style="min-width:0"><b style="font-size:13.5px;display:block">DN Adesivos</b>
            <small class="muted t-xs">${org.name || 'DN Soluções'}</small></div></div>
        ${visibleNav().map(function (n) {
          var inBar = split.bar.some(function (b) { return b.id === n.id; });
          return h`<button data-nav="${n.id}" class="${inBar ? '' : 'nav-extra'}"
            ${route.name === n.id ? UI.raw('aria-current="page"') : ''}>
            ${icon(n.icon)}<span>${n.label}</span></button>`;
        })}
        ${split.more.length ? h`<button class="nav-more" data-act="nav-more"
          ${split.more.some(function (m) { return m.id === route.name; }) ? UI.raw('aria-current="page"') : ''}>
          ${icon('catalog')}<span>Mais</span></button>` : ''}
      </nav>
      <div class="col">
        <header class="topbar">
          <div class="logo" style="display:none" data-m-logo><img src="assets/simbolo.webp" alt="" width="38" height="32"></div>
          <div class="topbar-t">
            <b data-title>—</b>
            <small>${roleLabel} · ${S.state.roleSource}</small>
          </div>
          <button class="btn btn-s" data-act="whoami" aria-label="Seu acesso">${icon('users', 15)}</button>
        </header>
        <main id="main" tabindex="-1"></main>
      </div>`);
    app.querySelector('[data-m-logo]').style.display = window.matchMedia('(min-width:900px)').matches ? 'none' : 'grid';
    app.addEventListener('click', onClick);
    app.addEventListener('change', onChange);
    app.addEventListener('input', onInput);
    app.addEventListener('submit', onSubmit);
  }

  var handlers = {};
  function on(act, fn) { handlers[act] = fn; }

  function onClick(e) {
    var nav = e.target.closest('[data-nav]');
    if (nav) { go(nav.getAttribute('data-nav')); return; }
    var el = e.target.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act');
    if (handlers[act]) { e.preventDefault(); handlers[act](el, e); }
  }
  function onChange(e) {
    var el = e.target.closest('[data-change]');
    if (el && handlers[el.getAttribute('data-change')]) handlers[el.getAttribute('data-change')](el, e);
  }
  function onInput(e) {
    var el = e.target.closest('[data-oninput]');
    if (el && handlers[el.getAttribute('data-oninput')]) handlers[el.getAttribute('data-oninput')](el, e);
  }
  function onSubmit(e) {
    var el = e.target.closest('[data-submit]');
    if (el && handlers[el.getAttribute('data-submit')]) { e.preventDefault(); handlers[el.getAttribute('data-submit')](el, e); }
  }

  var TITLES = { dash: 'Painel', catalog: 'Serviços', quotes: 'Orçamentos', orders: 'Pedidos', production: 'Instalações', customers: 'Clientes', settings: 'Configuração', audit: 'Auditoria' };

  function render() {
    route = parseHash();
    var main = document.getElementById('main');
    if (!main) { renderShell(); main = document.getElementById('main'); }
    document.querySelectorAll('[data-nav]').forEach(function (b) {
      if (b.getAttribute('data-nav') === route.name) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    var moreBtn = document.querySelector('.nav-more');
    if (moreBtn) {
      var hidden = splitNav().more.some(function (m) { return m.id === route.name; });
      if (hidden) moreBtn.setAttribute('aria-current', 'page');
      else moreBtn.removeAttribute('aria-current');
    }
    var t = document.querySelector('[data-title]');
    if (t) t.textContent = TITLES[route.name] || 'Gestão';
    var content;
    try {
      if (route.name === 'dash') content = viewDash();
      else if (route.name === 'catalog') content = viewCatalog();
      else if (route.name === 'quotes') content = route.id ? Commerce.viewQuote(route.id) : Commerce.viewQuotes();
      else if (route.name === 'orders') content = route.id ? Commerce.viewOrder(route.id) : Commerce.viewOrders();
      else if (route.name === 'production') content = Ops.viewProduction();
      else if (route.name === 'customers') content = route.id ? Commerce.viewCustomer(route.id) : Commerce.viewCustomers();
      else if (route.name === 'settings') content = Ops.viewSettings(route.id);
      else if (route.name === 'audit') content = Ops.viewAudit();
      else content = viewDash();
    } catch (err) {
      content = h`${UI.note('bad', 'Erro ao montar a tela: ' + (err && err.message ? err.message : String(err)), 'Falha')}
        <button class="btn" style="margin-top:14px" data-act="reload">Recarregar</button>`;
      if (window.console) console.error(err);
    }
    main.innerHTML = UI.render(h`${banner()}${content}`);
    main.scrollTop = 0;
    window.scrollTo(0, 0);
  }
  on('reload', function () { location.reload(); });

  on('nav-more', function () {
    var more = splitNav().more;
    var s = UI.sheet({
      title: 'Mais seções',
      body: h`<div class="list">${more.map(function (n) {
        return h`<button class="item" data-go="${n.id}">
          <div class="row-t"><span style="color:var(--brand);flex:none">${icon(n.icon)}</span>
            <span class="item-t" style="flex:1">${n.label}</span>
            <span style="color:var(--ink-4)">${icon('chev')}</span></div></button>`;
      })}</div>`,
      footerHtml: h`<button class="btn" data-sheet-close>Fechar</button>`
    });
    s.body.querySelectorAll('[data-go]').forEach(function (b) {
      b.onclick = function () { s.close(); go(b.getAttribute('data-go')); };
    });
  });

  function banner() {
    var out = [];
    if (S.state.degraded) out.push(h`<div style="margin-bottom:16px">${UI.note('bad', S.state.degraded, 'Atenção')}</div>`);
    var rule = S.activeRule();
    if (rule && rule.validated === false && S.can('price_rule.read')) {
      out.push(h`<div style="margin-bottom:16px">${UI.note('warn',
        h`A versão ${rule.version} da tabela de preço está marcada como <b>não validada</b>: os custos são de referência, não os seus.
          Orçamento emitido com ela pode sair errado. <a href="#/settings/pricing">Revisar custos agora</a>.`,
        'Preço não validado')}</div>`);
    }
    return out;
  }

  /* ---------------- painel (4.9) ---------------- */
  function kpis() {
    var q = S.state.quotes, o = S.state.orders;
    var emitted = q.filter(function (x) { return ['sent', 'pending_approval', 'approved', 'converted', 'rejected', 'expired'].indexOf(x.status) >= 0; });
    var approved = q.filter(function (x) { return ['approved', 'converted'].indexOf(x.status) >= 0; });
    var sum = function (list) { return list.reduce(function (s, x) { return s + (Number.isInteger(x.grandTotalCents) ? x.grandTotalCents : 0); }, 0); };
    var live = o.filter(function (x) { return x.status !== 'cancelled'; });
    var producing = o.filter(function (x) { return ['pending_production', 'in_production', 'in_finishing', 'in_review'].indexOf(x.status) >= 0; });
    var today = UI.todayIso();
    var late = live.filter(function (x) {
      return x.promisedDate && x.status !== 'delivered' && String(x.promisedDate) < String(today);
    });
    var received = S.state.payments.reduce(function (s, p) { return s + (Number.isInteger(p.amountCents) ? p.amountCents : 0); }, 0);
    var committed = sum(live);
    return {
      quotedCents: sum(emitted), quotedCount: emitted.length,
      approvedCents: sum(approved), approvedCount: approved.length,
      conversion: emitted.length ? Math.round(approved.length * 100 / emitted.length) : null,
      orderCount: live.length, committedCents: committed,
      producing: producing.length, late: late.length, lateList: late,
      receivedCents: received, openCents: Math.max(0, committed - received)
    };
  }

  /* O que precisa de uma ação do dono hoje. Cada linha leva para onde a
   * ação acontece. Vazio quer dizer "nada pendente", e isso também é
   * informação: o Painel diz com uma frase em vez de oito zeros. */
  function pendencias() {
    var q = S.state.quotes, o = S.state.orders, today = UI.todayIso();
    var conta = function (lista, sts) { return lista.filter(function (x) { return sts.indexOf(x.status) >= 0; }); };
    var site = window.dnPedidosSite && S.can('quote.create') ? window.dnPedidosSite.lista().length : 0;
    var paraEnviar = conta(q, ['draft', 'pending_review']).filter(function (x) { return (x.items || []).length > 0; });
    var semResposta = conta(q, ['sent', 'pending_approval']);
    var agora = new Date().toISOString();
    var lembrar = semResposta.filter(function (x) {
      return !Workflow.isExpired(x, today) && Workflow.diasSemResposta(x, agora) >= Workflow.LEMBRETE_DIAS;
    });
    var confirmar = conta(o, ['pending_confirmation']);
    var pagar = conta(o, ['pending_payment']);
    var agendar = conta(o, ['pending_production']);
    var atrasados = o.filter(function (x) {
      return x.promisedDate && ['delivered', 'cancelled'].indexOf(x.status) < 0 && String(x.promisedDate) < String(today);
    });
    var L = [];
    /* só aponta para tela que a função da pessoa pode abrir */
    var PERM = { quotes: 'quote.read', orders: 'order.read', production: 'production.read' };
    var add = function (n, tom, texto, acao, alvo) {
      if (!n || (acao === 'nav' && PERM[alvo] && !S.can(PERM[alvo]))) return;
      L.push({ n: n, tom: tom, texto: texto, acao: acao, alvo: alvo });
    };
    add(atrasados.length, 'bad', atrasados.length === 1 ? 'instalação atrasada' : 'instalações atrasadas', 'nav', 'production');
    add(site, 'brand', site === 1 ? 'pedido do site para montar' : 'pedidos do site para montar', 'act', 'dash-pedidos-site');
    add(confirmar.length, 'warn', confirmar.length === 1 ? 'pedido para confirmar' : 'pedidos para confirmar', 'nav', 'orders');
    add(paraEnviar.length, 'warn', paraEnviar.length === 1 ? 'orçamento pronto para enviar' : 'orçamentos prontos para enviar', 'nav', 'quotes');
    add(pagar.length, 'info', pagar.length === 1 ? 'pedido esperando pagamento' : 'pedidos esperando pagamento', 'nav', 'orders');
    add(agendar.length, 'info', agendar.length === 1 ? 'instalação para agendar' : 'instalações para agendar', 'nav', 'production');
    if (S.can('quote.read')) add(lembrar.length, 'warn', lembrar.length === 1 ? 'cliente sem resposta há ' + Workflow.LEMBRETE_DIAS + '+ dias: lembrar' : 'clientes sem resposta há ' + Workflow.LEMBRETE_DIAS + '+ dias: lembrar', 'act', 'q-lista-lembrar');
    var esperando = semResposta.length - lembrar.length;
    add(esperando, 'neutral', esperando === 1 ? 'orçamento esperando o cliente' : 'orçamentos esperando o cliente', 'nav', 'quotes');
    return L;
  }

  function recebidoNoMes() {
    var mes = UI.todayIso().slice(0, 7);
    return S.state.payments.reduce(function (s, p) {
      return s + (String(p.at || '').slice(0, 7) === mes && Number.isInteger(p.amountCents) ? p.amountCents : 0);
    }, 0);
  }

  function saudacao() {
    var hr = new Date().getHours();
    return hr < 12 ? 'Bom dia' : hr < 18 ? 'Boa tarde' : 'Boa noite';
  }

  function viewDash() {
    var k = kpis();
    var seeMoney = S.can('report.view');
    var f = D.formatBRL;
    var q = S.state.quotes.slice().sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); }).slice(0, 4);
    var o = S.state.orders.filter(function (x) { return x.status !== 'delivered' && x.status !== 'cancelled'; })
      .sort(function (a, b) { return String(a.promisedDate || '9').localeCompare(String(b.promisedDate || '9')); }).slice(0, 4);

    var counts = {};
    S.state.orders.forEach(function (ord) {
      (ord.items || []).forEach(function (it) { counts[it.productName || it.productId] = (counts[it.productName || it.productId] || 0) + 1; });
    });
    var top = Object.keys(counts).map(function (name) { return { name: name, n: counts[name] }; })
      .sort(function (a, b) { return b.n - a.n; }).slice(0, 5);

    if (!S.state.products.length && !S.state.quotes.length) {
      return h`<div class="card">${UI.empty('box', 'Operação vazia',
        'Nenhum serviço cadastrado. Comece pelo catálogo de serviços e pela sua tabela de custo — sem isso, nenhum orçamento sai correto.',
        h`<div class="row" style="justify-content:center">
          ${S.can('product.manage') ? h`<button class="btn btn-p" data-act="goto-products">${icon('plus')}Cadastrar serviço</button>` : ''}
          ${S.can('price_rule.manage') ? h`<button class="btn" data-act="seed-demo">Carregar catálogo de referência</button>` : ''}
        </div>`)}</div>`;
    }

    var pend = pendencias();
    return h`
      ${Ops.cardMudouEndereco ? Ops.cardMudouEndereco() : ''}
      <section class="sec dash-oi">
        <h1>${saudacao()}</h1>
        <p>${pend.length ? 'Isto precisa de você:' : 'Nada pendente agora.'}</p>
      </section>

      ${pend.length ? h`<section class="sec"><div class="todo" data-pendencias>
        ${pend.map(function (t) {
          return h`<button type="button" class="todo-i todo-${t.tom}" ${t.acao === 'nav' ? UI.raw('data-nav="' + t.alvo + '"') : UI.raw('data-act="' + t.alvo + '"')}>
            <span class="todo-n">${t.n}</span><span class="todo-t">${t.texto}</span>${icon('chev', 15)}
          </button>`;
        })}
      </div></section>` : ''}

      ${seeMoney ? h`<section class="sec"><div class="grid g2">
        <div class="kpi"><div class="l">A receber</div><div class="v">${f(k.openCents)}</div>
          <div class="d">saldo dos pedidos ativos</div></div>
        <div class="kpi ac"><div class="l">Recebido no mês</div><div class="v">${f(recebidoNoMes())}</div>
          <div class="d">pagamentos registrados</div></div>
      </div></section>` : ''}

      <section class="sec">
        <div class="sec-h"><h2>Próximas instalações</h2>
          <button class="btn btn-s btn-ghost" data-nav="orders">Ver pedidos ${icon('chev', 13)}</button></div>
        ${o.length ? h`<div class="list">${o.map(function (ord) { return Commerce.orderRow(ord); })}</div>`
          : h`<div class="card">${UI.empty('order', 'Nenhuma instalação marcada', 'Orçamento aprovado vira pedido e aparece aqui.')}</div>`}
      </section>

      ${Ops.cardLinkCliente ? Ops.cardLinkCliente() : ''}

      <details class="sec dash-mais">
        <summary>Mais números e orçamentos recentes</summary>
        ${seeMoney ? h`<div class="grid g4" style="margin-top:12px">
          <div class="kpi"><div class="l">Orçado</div><div class="v">${f(k.quotedCents)}</div>
            <div class="d">${k.quotedCount} orçamento${k.quotedCount === 1 ? '' : 's'} emitido${k.quotedCount === 1 ? '' : 's'}. Proposta, não venda.</div></div>
          <div class="kpi"><div class="l">Aprovado</div><div class="v">${f(k.approvedCents)}</div>
            <div class="d">${k.approvedCount} aprovado${k.approvedCount === 1 ? '' : 's'} pelo cliente.</div></div>
          <div class="kpi"><div class="l">Recebido (total)</div><div class="v">${f(k.receivedCents)}</div>
            <div class="d">Todos os pagamentos registrados.</div></div>
          <div class="kpi"><div class="l">Conversão</div><div class="v">${k.conversion === null ? '—' : k.conversion + '%'}</div>
            <div class="d">Aprovados sobre emitidos.</div></div>
        </div>` : ''}
        <div class="grid g4" style="margin-top:12px">
          <div class="kpi"><div class="l">Em andamento</div><div class="v">${k.producing}</div>
            <div class="d">Instalações liberadas.</div></div>
          <div class="kpi"><div class="l">Atrasados</div><div class="v">${k.late}</div>
            <div class="d">Prazo prometido já venceu.</div></div>
          <div class="kpi"><div class="l">Pedidos ativos</div><div class="v">${k.orderCount}</div>
            <div class="d">Tudo que não foi cancelado.</div></div>
        </div>
        <div class="sec-h" style="margin-top:18px"><h2>Orçamentos recentes</h2>
          <button class="btn btn-s btn-ghost" data-nav="quotes">Ver todos ${icon('chev', 13)}</button></div>
        ${q.length ? h`<div class="list">${q.map(function (qt) { return Commerce.quoteRow(qt); })}</div>`
          : h`<div class="card">${UI.empty('quote', 'Nenhum orçamento', 'Abra os serviços, configure um e gere o primeiro.',
            h`<button class="btn btn-p" data-nav="catalog">Abrir serviços</button>`)}</div>`}
        ${top.length ? h`<div class="sec-h" style="margin-top:18px"><h2>Mais pedidos</h2></div>
          <div class="card card-p"><table class="brk">
            ${top.map(function (t) { return h`<tr><td>${t.name}</td><td>${t.n}x</td></tr>`; })}
          </table></div>` : ''}
      </details>`;
  }
  on('dash-pedidos-site', function () {
    var b = document.querySelector('[data-ps-abrir]');
    if (b) b.click();
  });
  on('goto-products', function () { go('settings', 'products'); });
  on('goto-pricing', function () { go('settings', 'pricing'); });

  /* ---------------- catálogo (4.1) ---------------- */
  var catalogFilter = { cat: 'all', q: '' };

  function viewCatalog() {
    var prods = S.state.products.filter(function (p) { return p.status !== 'archived'; });
    var cats = {};
    prods.forEach(function (p) { cats[p.category || 'Sem categoria'] = (cats[p.category || 'Sem categoria'] || 0) + 1; });
    var catList = Object.keys(cats).sort();
    var term = catalogFilter.q.toLowerCase().trim();
    var shown = prods.filter(function (p) {
      if (catalogFilter.cat !== 'all' && (p.category || 'Sem categoria') !== catalogFilter.cat) return false;
      if (term && (String(p.name) + ' ' + String(p.description || '')).toLowerCase().indexOf(term) < 0) return false;
      return true;
    });
    var rule = S.activeRule();

    if (!prods.length) {
      return h`<div class="card">${UI.empty('catalog', 'Catálogo vazio',
        'O catálogo é configurável: produtos, materiais e acabamentos são cadastrados, não escritos no código.',
        S.can('product.manage') ? h`<button class="btn btn-p" data-act="goto-products">${icon('plus')}Cadastrar serviço</button>` : null)}</div>`;
    }

    return h`
      <div class="sec-h"><div><h1>Serviços</h1><p>${prods.length} serviço${prods.length === 1 ? '' : 's'} ativo${prods.length === 1 ? '' : 's'}${rule ? ' · tabela v' + rule.version : ''}</p></div>
        ${S.can('product.manage') ? h`<button class="btn btn-s" data-act="goto-products">${icon('edit', 14)}Gerenciar</button>` : ''}</div>

      <div class="sec">
        <div class="fld" style="margin-bottom:10px">
          <input type="text" placeholder="Buscar serviço" value="${catalogFilter.q}" data-oninput="cat-search" aria-label="Buscar serviço">
        </div>
        <div class="segs">
          <button class="seg" aria-pressed="${catalogFilter.cat === 'all' ? 'true' : 'false'}" data-act="cat-filter" data-v="all">Todos <span class="n">${prods.length}</span></button>
          ${catList.map(function (c) { return h`<button class="seg" aria-pressed="${catalogFilter.cat === c ? 'true' : 'false'}" data-act="cat-filter" data-v="${c}">${c} <span class="n">${cats[c]}</span></button>`; })}
        </div>
      </div>

      ${shown.length ? h`<div class="list">${shown.map(function (p) {
        return h`<button class="item" data-act="configure" data-id="${p.id}">
          <div class="item-h"><div style="min-width:0">
            <div class="item-t">${p.name}</div>
            <div class="item-m">${p.description || p.category}</div>
            <div class="row" style="margin-top:8px;gap:6px">
              <span class="bdg neutral">${p.category}</span>
              ${p.basis === 'manual' ? UI.badge('warn', 'Orçar no local')
                : p.basis === 'fixed' ? (p.priceCents > 0 ? UI.badge('ok', D.formatBRL(p.priceCents)) : UI.badge('bad', 'sem preço'))
                : UI.badge('info', 'por m² do modelo')}
              ${p.requiresVisit ? h`<span class="bdg">Pede visita</span>` : ''}
              ${p.requiresArtwork ? h`<span class="bdg">Exige arte</span>` : ''}
              ${Number.isInteger(p.leadTimeDays) && p.leadTimeDays ? h`<span class="bdg">${p.leadTimeDays} dia${p.leadTimeDays === 1 ? '' : 's'}</span>` : ''}
            </div></div>
            <span style="color:var(--ink-4);flex:none;margin-top:4px">${icon('chev')}</span>
          </div></button>`;
      })}</div>` : h`<div class="card">${UI.empty('search', 'Nada encontrado', 'Nenhum produto corresponde ao filtro.')}</div>`}`;
  }
  on('cat-filter', function (el) { catalogFilter.cat = el.getAttribute('data-v'); render(); });
  on('cat-search', function (el) {
    catalogFilter.q = el.value;
    var main = document.getElementById('main');
    var pos = el.selectionStart;
    render();
    var again = main.querySelector('[data-oninput="cat-search"]');
    if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (e) {} }
  });

  /* ---------------- configurador (4.2) ---------------- */
  on('configure', function (el) { openConfigurator(el.getAttribute('data-id')); });

  function openConfigurator(serviceId, existing) {
    var service = S.productById(serviceId);
    if (!service) return UI.toast('Serviço não encontrado.', 'bad');
    var rule = S.activeRule();
    if (!rule) return UI.toast('Nenhuma tabela de preços cadastrada.', 'bad');

    var basis = service.basis || 'fixed';
    var cfg = existing ? JSON.parse(JSON.stringify(existing.config)) : {
      modelId: (service.allowedModels || [])[0] || null,
      widthMm: null, heightMm: null, notes: ''
    };
    var qty = existing ? existing.quantity : 1;
    var artwork = existing && existing.artwork ? existing.artwork : null;
    var discountBps = existing && existing.manualDiscountBps ? existing.manualDiscountBps : 0;
    var override = existing && D.isInt(existing.overridePriceCents) ? existing.overridePriceCents : null;

    function cmOf(mm) { return D.isInt(mm) ? String(mm / 10).replace('.', ',') : ''; }
    function mmOf(cm) { var f = parseFloat(String(cm).replace(',', '.')); return isFinite(f) && f > 0 ? Math.round(f * 10) : null; }

    var s = UI.sheet({
      title: service.name,
      subtitle: basis === 'manual' ? 'Você define o valor'
        : basis === 'fixed' ? 'Preço fechado, material incluso' : 'Medida x preço por m² do modelo',
      footerHtml: h`<button class="btn" data-sheet-close>Cancelar</button>
        <button class="btn btn-p" data-cfg-add>${existing ? 'Salvar item' : 'Adicionar ao orçamento'}</button>`
    });

    function compute() {
      var inp = { service: service, rule: rule, config: cfg, quantity: qty, manualDiscountBps: discountBps };
      if (override !== null) inp.overridePriceCents = override;
      return Pricing.price(inp);
    }

    function pricePanel() {
      var r = compute();
      var showCost = S.can('cost.view');
      var out = [];
      if (r.errors.length) {
        out.push(h`<div class="note bad">${icon('warn')}<div><b>Falta definir</b>
          <ul class="note-list">${r.errors.map(function (e) { return h`<li>${e.message}</li>`; })}</ul></div></div>`);
      }
      if (r.warnings.length) {
        out.push(h`<div class="note warn" style="margin-top:10px">${icon('warn')}<div>
          <ul class="note-list" style="padding-left:16px;margin:0">${r.warnings.map(function (e) { return h`<li>${e.message}</li>`; })}</ul></div></div>`);
      }
      if (!r.ok) return h`${out}`;
      if (r.needsManualQuote) {
        out.push(h`<div class="card card-p" style="margin-top:12px">
          <div class="muted t-s">Sem preço definido para este item. Informe o valor que você vai cobrar.</div>
          <div class="fld" style="margin:12px 0 0"><label for="cfg-ov">Valor total deste item (R$)</label>
            <input id="cfg-ov" type="text" inputmode="decimal" placeholder="0,00" data-cfg-ov value=""></div>
        </div>`);
        return h`${out}`;
      }

      out.push(h`<div class="card card-p" style="margin-top:12px">
        <table class="brk">
          ${r.lines.map(function (l) {
            return h`<tr><td>${l.label}${l.detail ? h`<span class="d">${l.detail}</span>` : ''}</td>
              <td>${l.cents < 0 ? '−' + D.formatBRL(-l.cents) : D.formatBRL(l.cents)}</td></tr>`;
          })}
          <tr class="tot"><td>Valor do item</td><td>${D.formatBRL(r.priceTotalCents)}</td></tr>
        </table>
        ${showCost ? h`<div class="row" style="margin-top:12px;gap:8px">
          ${r.costKnown
            ? h`${UI.badge(r.grossProfitCents >= 0 ? 'ok' : 'bad', 'margem ' + D.formatBps(r.marginRealizedBps))}
                ${UI.badge('neutral', 'custo ' + D.formatBRL(r.costTotalCents))}
                ${UI.badge('neutral', 'lucro ' + D.formatBRL(r.grossProfitCents))}`
            : UI.badge('warn', 'margem desconhecida — sem custo cadastrado')}
          ${UI.badge('brand', 'tabela v' + r.ruleVersion)}
        </div>` : ''}
        ${qty > 1 ? h`<div class="spread" style="margin-top:10px;padding-top:10px;border-top:1px solid var(--line-2)">
          <span class="muted t-s">Por unidade</span><span class="b">${D.formatBRL(r.priceUnitCents)}</span></div>` : ''}
        <div class="fld" style="margin:12px 0 0"><label for="cfg-ov">Trocar por um valor fechado (R$)</label>
          <input id="cfg-ov" type="text" inputmode="decimal" placeholder="deixe vazio para usar o preço da tabela"
            data-cfg-ov value="${override !== null ? (override / 100).toFixed(2).replace('.', ',') : ''}">
          <div class="hint">O que você digitar aqui manda. A tabela é só o ponto de partida.</div></div>
      </div>`);
      return h`${out}`;
    }

    function artPanel() {
      if (!service.requiresArtwork) return '';
      if (artwork) {
        var isImg = artwork.contentType && artwork.contentType.indexOf('image/') === 0;
        return h`<div class="art">
          <div class="art-th">${isImg && UI.safeUrl(artwork.url) ? h`<img src="${UI.safeUrl(artwork.url)}" alt="">` : icon('file')}</div>
          <div class="art-i"><b>${artwork.filename}</b><span class="muted t-xs">${(artwork.sizeBytes / 1024).toFixed(0)} KB</span></div>
          <button class="btn btn-s" data-cfg-art-rm aria-label="Remover arte">${icon('trash', 14)}</button></div>`;
      }
      if (!S.hasAssets()) return UI.note('info', 'Seu acesso não permite enviar arquivo. A arte pode entrar depois.');
      return h`<div class="drop" data-cfg-art tabindex="0" role="button" aria-label="Enviar arte">
        ${icon('up')}<div class="t-s b" style="margin-top:6px">Enviar arte</div>
        <div class="muted t-xs" style="margin-top:2px">PDF, PNG, JPG, SVG ou WEBP · até 20 MB</div></div>
        <input type="file" class="vis-h" data-cfg-file accept=".pdf,.png,.jpg,.jpeg,.svg,.webp,application/pdf,image/png,image/jpeg,image/svg+xml,image/webp">`;
    }

    function paint() {
      var models = (service.allowedModels || []).filter(function (id) { return rule.models[id]; });
      s.body.innerHTML = UI.render(h`
        ${service.description ? h`<p class="muted t-s" style="margin-bottom:16px">${service.description}</p>` : ''}
        <fieldset>
          ${basis === 'fixed' && D.isInt(service.priceCents) && service.priceCents > 0 ? h`
            <div class="card card-p" style="margin-bottom:14px;background:var(--surface-2)">
              <div class="spread"><span class="muted t-s">Preço cadastrado</span>
                <span class="b t-l">${D.formatBRL(service.priceCents)}</span></div></div>` : ''}

          ${basis === 'area' ? h`
            <div class="fld"><label for="cfg-mod">Modelo de adesivo</label>
              <select id="cfg-mod" data-cfg-mod>${models.map(function (id) {
                var m = rule.models[id];
                return h`<option value="${id}" ${cfg.modelId === id ? UI.raw('selected') : ''}>${m.name}${m.priceM2Cents ? ' — ' + D.formatBRL(m.priceM2Cents) + '/m²' : ' — sem preço'}</option>`;
              })}</select></div>
            <div class="grid g3">
              <div class="fld"><label for="cfg-w">Largura (cm)</label>
                <input id="cfg-w" type="text" inputmode="decimal" value="${cmOf(cfg.widthMm)}" data-cfg-w placeholder="0"></div>
              <div class="fld"><label for="cfg-h">Altura (cm)</label>
                <input id="cfg-h" type="text" inputmode="decimal" value="${cmOf(cfg.heightMm)}" data-cfg-h placeholder="0"></div>
              <div class="fld"><label for="cfg-q">Quantas</label>
                <input id="cfg-q" type="number" inputmode="numeric" min="1" step="1" value="${qty}" data-cfg-q></div>
            </div>` : h`
            <div class="fld"><label for="cfg-q">Quantidade</label>
              <input id="cfg-q" type="number" inputmode="numeric" min="1" step="1" value="${qty}" data-cfg-q></div>`}

          ${service.requiresArtwork ? h`<div class="fld"><span class="lbl">Arte do cliente</span>${artPanel()}</div>` : ''}

          ${S.can('quote.discount') ? h`<div class="fld"><label for="cfg-disc">Desconto (%)</label>
            <input id="cfg-disc" type="text" inputmode="decimal" value="${discountBps ? String(discountBps / 100).replace('.', ',') : ''}" data-cfg-disc placeholder="0">
            <div class="hint">Seu limite sem aprovação: ${Rbac.discountLimitBps(S.state.role) / 100}%.</div></div>` : ''}

          <div class="fld"><label for="cfg-notes">Observação</label>
            <textarea id="cfg-notes" data-cfg-notes placeholder="Local da aplicação, condição da superfície, horário combinado...">${cfg.notes || ''}</textarea></div>
        </fieldset>
        <div data-cfg-price>${pricePanel()}</div>`);
      wire();
    }

    function repaintPrice() {
      var holder = s.body.querySelector('[data-cfg-price]');
      if (holder) holder.innerHTML = UI.render(pricePanel());
      wireOverride();
    }

    function wireOverride() {
      var ov = s.body.querySelector('[data-cfg-ov]');
      if (!ov) return;
      ov.oninput = function (e) {
        var v = e.target.value.trim();
        if (v === '') { override = null; return; }
        var c = D.parseMoneyToCents(v);
        override = (c !== null && c >= 0) ? c : null;
      };
      ov.onblur = function () { repaintPrice(); };
    }

    function wire() {
      var b = s.body;
      function on(sel, ev, fn) { var n = b.querySelector(sel); if (n) n[ev] = fn; }
      on('[data-cfg-mod]', 'onchange', function (e) { cfg.modelId = e.target.value; repaintPrice(); });
      on('[data-cfg-w]', 'oninput', function (e) { cfg.widthMm = mmOf(e.target.value); repaintPrice(); });
      on('[data-cfg-h]', 'oninput', function (e) { cfg.heightMm = mmOf(e.target.value); repaintPrice(); });
      on('[data-cfg-q]', 'oninput', function (e) { qty = parseInt(e.target.value, 10); if (!Number.isInteger(qty)) qty = 0; repaintPrice(); });
      on('[data-cfg-notes]', 'oninput', function (e) { cfg.notes = e.target.value; });
      on('[data-cfg-disc]', 'oninput', function (e) {
        var bps = D.parsePercentToBps(e.target.value || '0');
        discountBps = bps === null ? 0 : bps;
        var chk = Rbac.canApplyDiscount(S.state.role, discountBps);
        e.target.setAttribute('aria-invalid', chk.allowed ? 'false' : 'true');
        repaintPrice();
      });
      wireOverride();
      var drop = b.querySelector('[data-cfg-art]'), file = b.querySelector('[data-cfg-file]');
      if (drop && file) {
        drop.onclick = function () { file.click(); };
        drop.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } };
        file.onchange = async function () {
          var f = file.files && file.files[0];
          if (!f) return;
          drop.innerHTML = UI.render(h`<div class="spin" style="margin:0 auto"></div><div class="muted t-xs" style="margin-top:8px">Enviando ${f.name}…</div>`);
          try { artwork = await S.uploadArtwork(f); UI.toast('Arte enviada.', 'ok'); paint(); }
          catch (err) { UI.toast(err.message || 'Falha no envio.', 'bad'); paint(); }
        };
      }
      var rm = b.querySelector('[data-cfg-art-rm]');
      if (rm) rm.onclick = function () { artwork = null; paint(); };
    }

    paint();

    s.foot.querySelector('[data-cfg-add]').onclick = async function (ev) {
      var btn = ev.currentTarget;
      var r = compute();
      if (r.errors.length) return UI.toast(r.errors[0].message, 'bad');
      if (r.needsManualQuote && override === null)
        return UI.toast('Informe o valor deste item antes de adicionar.', 'bad');
      if (discountBps) {
        var chk = Rbac.canApplyDiscount(S.state.role, discountBps);
        if (!chk.allowed) return UI.toast(chk.reason, 'bad');
      }
      btn.disabled = true;
      btn.innerHTML = UI.render(h`<span class="spin w"></span>Salvando`);
      try {
        var item = Commerce.buildItem(service, rule, cfg, qty, compute(), artwork, discountBps, override);
        if (existing) await Commerce.replaceItem(existing.quoteId, existing.itemId, item);
        else await Commerce.routeItem(item);
        s.close();
      } catch (err) {
        UI.toast(err.message || 'Não foi possível salvar.', 'bad');
        btn.disabled = false;
        btn.textContent = existing ? 'Salvar item' : 'Adicionar ao orçamento';
      }
    };
  }

  on('whoami', function () {
    var me = S.state.me;
    var r = Rbac.ROLES[S.state.role] || {};
    UI.sheet({
      title: 'Seu acesso', subtitle: r.label || S.state.role,
      body: h`
        <p class="t-s">${r.description || ''}</p>
        <div class="hr"></div>
        <table class="brk">
          <tr><td>Função no app</td><td>${r.label || S.state.role}</td></tr>
          <tr><td>Origem da função</td><td>${S.state.roleSource}</td></tr>
          <tr><td>${window.dnPlataforma ? 'Proprietário da ferramenta' : 'Proprietário do artefato'}</td><td>${me.isOwner ? 'sim' : 'não'}</td></tr>
          <tr><td>Pode editar (plataforma)</td><td>${me.canEdit ? 'sim' : 'não'}</td></tr>
          <tr><td>Pode gravar dados</td><td>${me.canWrite === null ? 'não informado' : me.canWrite ? 'sim' : 'não'}</td></tr>
          <tr><td>Persistência</td><td>${S.state.persistent ? 'ativa' : 'INATIVA'}</td></tr>
        </table>
        <div class="hr"></div>
        <h4 style="margin-bottom:8px">Permissões ativas</h4>
        <div class="row" style="gap:6px">${Rbac.permissionsOf(S.state.role).map(function (p) { return h`<span class="bdg neutral">${Rbac.PERMISSIONS[p] || p}</span>`; })}</div>
        <div class="hr"></div>
        ${UI.note('info', 'A função do app só restringe: ela nunca concede escrita a quem a plataforma não autoriza. Quem não pode gravar tem a gravação recusada pelo banco, não só pela tela.')}`,
      footerHtml: h`<button class="btn btn-p" data-sheet-close>Fechar</button>`
    });
  });

  return {
    route: function () { return route; }, go: go, render: render, renderShell: renderShell,
    on: on, openConfigurator: openConfigurator, kpis: kpis, visibleNav: visibleNav
  };
})();
