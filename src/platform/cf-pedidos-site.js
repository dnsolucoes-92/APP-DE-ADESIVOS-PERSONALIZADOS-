/* =====================================================================
 * Pedidos do site — versão Cloudflare.
 *
 * 1) No orçamentador do cliente: quando ele toca em "Enviar pelo WhatsApp",
 *    o mesmo código DN1 da mensagem também é enviado à API. O WhatsApp
 *    continua abrindo normalmente; se a API falhar, nada muda para ele.
 * 2) No gestor: o botão "Pedidos do site" lista os pedidos novos. "Montar
 *    orçamento" usa a importação que JÁ EXISTE (Configuração → Orçamentador
 *    do cliente), com as mesmas conferências: tabela viva, serviço do
 *    catálogo, cliente com mesmo nome. Nenhuma regra de negócio nova aqui.
 *
 * Só texto entra na tela (textContent): os dados vêm do público.
 * ===================================================================== */
(function () {
  'use strict';

  function api(method, path, body) {
    return fetch('/api/' + path, {
      method: method, credentials: 'same-origin', cache: 'no-store', keepalive: method === 'POST',
      headers: { 'content-type': 'application/json', 'x-dn': '1' },
      body: body === undefined ? undefined : JSON.stringify(body)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error((j.error && j.error.message) || ('HTTP ' + r.status)); e.status = r.status; throw e; }
        return j;
      });
    });
  }

  /* ---------------- 1) cliente: envia junto com o WhatsApp ---------------- */
  var enviados = {};
  document.addEventListener('click', function (ev) {
    var a = ev.target.closest && ev.target.closest('[data-cli-enviar]');
    if (!a || a.classList.contains('off')) return;
    var href = a.getAttribute('href') || '';
    var i = href.indexOf('?text=');
    if (i < 0) return;
    var texto;
    try { texto = decodeURIComponent(href.slice(i + 6)); } catch (e) { return; }
    var linha = texto.split('\n').map(function (l) { return l.trim(); }).filter(function (l) { return l.indexOf('DN1|') === 0; })[0];
    if (!linha || enviados[linha]) return;
    enviados[linha] = true;
    api('POST', 'pedidos-site', { codigo: linha }).catch(function () { enviados[linha] = false; });
  }, true);

  /* ---------------- 2) gestor: lista e monta ---------------- */
  var lista = [], aberto = false, montando = false, btn = null, painel = null;

  function noGestor() {
    var S = window.Store;
    return !!(S && S.state && S.state.ready && S.state.persistent && typeof S.can === 'function' &&
      S.can('quote.create') && !document.querySelector('.cli-h1'));
  }

  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }

  function brl(c) { return (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }

  function resumo(p) {
    var d = null;
    try { d = window.Ops && window.Ops._decodificar ? window.Ops._decodificar(p.codigo) : null; } catch (e) { d = null; }
    if (!d) return { titulo: p.nome, linha: '' };
    var S = window.Store, sv = S.productById(d.svc), partes = [];
    partes.push(sv ? sv.name : 'serviço fora do catálogo');
    if (d.larg && d.alt) partes.push((d.larg / 10).toLocaleString('pt-BR') + ' x ' + (d.alt / 10).toLocaleString('pt-BR') + ' cm');
    if (d.qtd > 1) partes.push(d.qtd + ' peças');
    if (Number.isInteger(d.total)) partes.push('viu ' + brl(d.total));
    if (d.data) partes.push('para ' + d.data.split('-').reverse().join('/'));
    return { titulo: d.nome || p.nome, linha: partes.join(' · '), fone: d.fone };
  }

  function desenharBotao() {
    if (!btn) {
      btn = el('button', 'btn btn-p');
      btn.type = 'button';
      btn.setAttribute('data-ps-abrir', '');
      btn.style.cssText = 'position:fixed;right:16px;bottom:calc(var(--nav-h, 62px) + 16px + env(safe-area-inset-bottom, 0px));' +
        'z-index:900;box-shadow:var(--sh-3);border-radius:999px';
      btn.addEventListener('click', function () { aberto = !aberto; desenharPainel(); });
      document.body.appendChild(btn);
    }
    var mostrar = noGestor() && (lista.length > 0 || aberto);
    btn.style.display = mostrar ? '' : 'none';
    btn.textContent = 'Pedidos do site' + (lista.length ? ' (' + lista.length + ')' : '');
    btn.setAttribute('aria-expanded', aberto ? 'true' : 'false');
  }

  function desenharPainel() {
    if (!painel) {
      painel = el('div', 'card card-p');
      painel.setAttribute('role', 'dialog');
      painel.setAttribute('aria-label', 'Pedidos do site');
      painel.setAttribute('data-ps-painel', '');
      painel.style.cssText = 'position:fixed;right:16px;left:auto;width:min(420px,calc(100vw - 32px));max-height:60vh;overflow:auto;' +
        'bottom:calc(var(--nav-h, 62px) + 72px + env(safe-area-inset-bottom, 0px));z-index:901;box-shadow:var(--sh-3)';
      document.body.appendChild(painel);
    }
    painel.style.display = aberto && noGestor() ? '' : 'none';
    if (!aberto) { desenharBotao(); return; }
    painel.textContent = '';
    var h = el('div', 'row');
    h.style.cssText = 'justify-content:space-between;align-items:center;margin-bottom:10px';
    h.appendChild(el('h2', null, 'Pedidos do site'));
    var fechar = el('button', 'btn btn-ghost btn-s', 'Fechar');
    fechar.type = 'button';
    fechar.addEventListener('click', function () { aberto = false; desenharPainel(); });
    h.appendChild(fechar);
    painel.appendChild(h);

    if (!lista.length) {
      painel.appendChild(el('p', 'muted t-s', 'Nenhum pedido novo. Os pedidos que o cliente envia pelo orçamentador aparecem aqui.'));
    }
    lista.forEach(function (p) {
      var r = resumo(p);
      var item = el('div');
      item.setAttribute('data-ps-item', p.id);
      item.style.cssText = 'padding:10px 0;border-top:1px solid var(--line)';
      item.appendChild(el('div', 'b', r.titulo));
      if (r.linha) item.appendChild(el('div', 'muted t-s', r.linha));
      item.appendChild(el('div', 'muted t-xs', 'recebido ' + new Date(p.criadoEm).toLocaleString('pt-BR')));
      var acoes = el('div', 'row');
      acoes.style.cssText = 'gap:8px;margin-top:8px';
      var montar = el('button', 'btn btn-p btn-s', 'Montar orçamento');
      montar.type = 'button';
      montar.setAttribute('data-ps-montar', p.id);
      montar.disabled = montando;
      montar.addEventListener('click', function () { montarOrcamento(p); });
      var descartar = el('button', 'btn btn-ghost btn-s', 'Descartar');
      descartar.type = 'button';
      descartar.setAttribute('data-ps-descartar', p.id);
      descartar.disabled = montando;
      descartar.addEventListener('click', function () { descartarPedido(p); });
      acoes.appendChild(montar); acoes.appendChild(descartar);
      item.appendChild(acoes);
      painel.appendChild(item);
    });
    desenharBotao();
  }

  function toast(msg, tipo) {
    if (window.UI && window.UI.toast) window.UI.toast(msg, tipo || 'ok', 6000);
  }

  function esperar(cond, ms) {
    return new Promise(function (resolve) {
      var t0 = Date.now();
      (function loop() {
        var v = cond();
        if (v) return resolve(v);
        if (Date.now() - t0 > ms) return resolve(null);
        setTimeout(loop, 150);
      })();
    });
  }

  async function montarOrcamento(p) {
    montando = true; desenharPainel();
    try {
      location.hash = '#/settings/publico';
      var campo = await esperar(function () { return document.querySelector('[data-pb-cod]'); }, 8000);
      var botao = document.querySelector('[data-act="pb-importar"]');
      if (!campo || !botao) { toast('Não consegui abrir a tela de importação. Tente de novo.', 'bad'); return; }
      campo.value = p.codigo;
      aberto = false; desenharPainel();
      botao.click();
      // A importação pede confirmação ao usuário; esperamos ele concluir.
      var hash = await esperar(function () { var x = location.hash; return x.indexOf('#/quotes/') === 0 ? x : null; }, 5 * 60e3);
      if (!hash) return; // cancelou ou demorou: o pedido continua na lista
      var quoteId = hash.split('/')[2] || null;
      await api('POST', 'pedidos-site/' + encodeURIComponent(p.id) + '/status', { status: 'importado', quoteId: quoteId });
      lista = lista.filter(function (x) { return x.id !== p.id; });
    } catch (e) {
      toast('O orçamento foi montado, mas não consegui tirar o pedido da lista: ' + e.message, 'bad');
    } finally {
      montando = false; desenharPainel();
    }
  }

  async function descartarPedido(p) {
    var ok = window.UI && window.UI.confirm
      ? await window.UI.confirm({ title: 'Descartar o pedido de ' + p.nome + '?', message: 'Ele sai da lista. Use para teste, pedido repetido ou engano.', confirmLabel: 'Descartar' })
      : window.confirm('Descartar o pedido de ' + p.nome + '?');
    if (!ok) return;
    try {
      await api('POST', 'pedidos-site/' + encodeURIComponent(p.id) + '/status', { status: 'descartado' });
      lista = lista.filter(function (x) { return x.id !== p.id; });
      toast('Pedido descartado.');
    } catch (e) { toast('Não consegui descartar: ' + e.message, 'bad'); }
    desenharPainel(); repintarPainel();
  }

  /* O Painel lista "pedidos do site para montar": repinta quando o
   * número muda. Só no Painel, que não tem campo de digitação para
   * perder no meio. */
  function repintarPainel() {
    var hs = location.hash;
    if ((hs === '' || hs === '#' || hs === '#/' || hs.indexOf('#/dash') === 0) && window.App && window.App.render) window.App.render();
  }

  function atualizar() {
    if (!noGestor() || document.hidden || montando) return Promise.resolve();
    return api('GET', 'pedidos-site').then(function (l) {
      var antes = lista.length;
      lista = Array.isArray(l) ? l : [];
      if (lista.length > antes && antes > 0) toast('Chegou pedido novo pelo site.');
      desenharPainel();
      if (lista.length !== antes) repintarPainel();
    }).catch(function () { /* sem acesso ou fora do ar: tenta na próxima */ });
  }

  // espera o app carregar; depois confere a cada 60 s (só com a aba visível)
  var tentativas = 0;
  var boot = setInterval(function () {
    tentativas++;
    if (noGestor()) { clearInterval(boot); atualizar(); setInterval(atualizar, 60e3); }
    else if (tentativas > 120) clearInterval(boot);
    if (btn || painel) desenharPainel();
  }, 500);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) atualizar(); });
  // a tela do cliente pode trocar com o app aberto (#orcamento): esconde/mostra
  window.addEventListener('hashchange', function () { if (btn) desenharPainel(); });

  window.dnPedidosSite = { atualizar: atualizar, lista: function () { return lista.slice(); } };
})();
