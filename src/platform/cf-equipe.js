/* =====================================================================
 * Acessos da equipe — versão Cloudflare.
 *
 * Na tela Configuração → Equipe, o proprietário:
 *   - cria o acesso de uma pessoa (nome + função) e recebe o link dela;
 *   - gera um link novo (celular perdido, link vazado): o antigo para na hora;
 *   - desativa o acesso de alguém, valendo em qualquer aparelho.
 *
 * Quem decide é o servidor (/api/people, só o proprietário). Esta tela só
 * mostra e chama. O link aparece UMA vez: o banco guarda só o hash.
 *
 * Mesma abordagem do módulo de pedidos do site: o artifact não muda; este
 * arquivo entra só em dist-cf/ e usa os componentes do app (UI, Rbac).
 * ===================================================================== */
(function () {
  'use strict';

  var ROLES_NOVAS = ['sales', 'production', 'admin'];
  var lista = null, erro = null, carregando = false;

  function P() { return window.dnPlataforma; }
  function h() { return window.UI.html.apply(null, arguments); }

  function naTelaEquipe() {
    var S = window.Store;
    return !!(P() && window.UI && window.Rbac && S && S.state && S.state.ready && S.state.persistent &&
      typeof S.can === 'function' && S.can('member.manage') && location.hash === '#/settings/team');
  }

  function rotulo(role) { return (window.Rbac.ROLES[role] && window.Rbac.ROLES[role].label) || role; }

  function linkDe(code) { return location.origin + '/#acesso=' + code; }

  /* ---------------- desenho ---------------- */
  function cartao(p) {
    var UI = window.UI;
    var status = p.isOwner ? UI.badge('ok', 'Proprietário') : p.active ? UI.badge('ok', 'Ativo') : UI.badge('neutral', 'Desativado');
    var uso = p.lastUsedAt ? 'último acesso ' + UI.relative(p.lastUsedAt) : 'ainda não entrou';
    return h`<div class="card card-p" data-cfe-pessoa="${p.userId}">
      <div class="item-h"><div style="min-width:0">
        <div class="item-t">${p.name}</div>
        <div class="item-m">${rotulo(p.role)} · ${uso}</div>
      </div><div>${status}</div></div>
      ${p.isOwner
        ? h`<p class="muted t-xs" style="margin-top:8px">O link do proprietário é trocado pelo script de instalação, nunca por esta tela.</p>`
        : h`<div class="row" style="margin-top:10px;gap:8px">
            <button class="btn btn-s" type="button" data-cfe-novolink="${p.userId}">${p.active ? 'Gerar link novo' : 'Reativar com link novo'}</button>
            ${p.active ? h`<button class="btn btn-s btn-d" type="button" data-cfe-desativar="${p.userId}">Desativar acesso</button>` : ''}
          </div>`}
    </div>`;
  }

  function conteudoLista() {
    var UI = window.UI;
    if (erro) {
      return h`${UI.note('bad', 'Não consegui carregar os acessos: ' + erro)}
        <button class="btn btn-s" type="button" style="margin-top:10px" data-cfe-recarregar>Tentar de novo</button>`;
    }
    if (!lista) return UI.skeleton(2);
    var equipe = lista.filter(function (p) { return !p.isOwner; });
    var dono = lista.filter(function (p) { return p.isOwner; });
    var ativos = equipe.filter(function (p) { return p.active; }), inativos = equipe.filter(function (p) { return !p.active; });
    return h`<div class="list">${dono.concat(ativos).map(cartao)}</div>
      ${!equipe.length ? h`<div class="card" style="margin-top:10px">${UI.empty('users', 'Só você tem acesso',
        'Crie um acesso para cada pessoa da equipe. Ela recebe um link e entra sem senha.')}</div>` : ''}
      ${inativos.length ? h`<details style="margin-top:12px"><summary class="muted t-s">Desativados (${inativos.length})</summary>
        <div class="list" style="margin-top:8px">${inativos.map(cartao)}</div></details>` : ''}`;
  }

  function desenharLista() {
    var box = document.querySelector('[data-cfe-lista]');
    if (box) box.innerHTML = window.UI.render(conteudoLista());
  }

  function injetar() {
    if (!naTelaEquipe()) return;
    var main = document.getElementById('main');
    if (!main || main.querySelector('[data-cfe]')) return;
    var cab = main.querySelector('.sec-h');
    if (!cab) return;

    // O aviso do artifact ("isolamento exige backend próprio") não vale aqui.
    main.querySelectorAll('.note').forEach(function (n) {
      if (/O que esta tela pode e não pode/.test(n.textContent)) {
        n.outerHTML = window.UI.render(window.UI.note('ok',
          'O servidor confere a função em toda gravação. Cada pessoa entra pelo próprio link; desativar o acesso vale na hora, em qualquer aparelho.',
          'Nesta versão'));
      }
    });

    // "Atribuir" do artifact busca pessoas da organização no Claude. Aqui toda
    // pessoa nasce com função no "Novo acesso", e a troca de função continua
    // na lista de funções abaixo: o botão só confundiria.
    var atribuir = main.querySelector('[data-act="team-add"]');
    if (atribuir) atribuir.style.display = 'none';

    var sec = document.createElement('section');
    sec.className = 'sec';
    sec.setAttribute('data-cfe', '');
    sec.style.marginTop = '16px';
    sec.innerHTML = window.UI.render(h`<div class="sec-h"><div><h2>Acessos da equipe</h2><p>cada pessoa entra pelo próprio link, sem senha</p></div>
        <button class="btn btn-p btn-s" type="button" data-cfe-novo>${window.UI.icon('plus', 14)}Novo acesso</button></div>
      <div data-cfe-lista></div>`);
    cab.parentNode.insertBefore(sec, cab.nextSibling);
    desenharLista();
    carregar();
  }

  function carregar() {
    if (carregando) return;
    carregando = true; erro = null;
    P().pessoas().then(function (l) {
      if (!Array.isArray(l)) throw new Error('resposta inesperada');
      lista = l;
    }).catch(function (e) { erro = (e && e.message) || 'falha de conexão'; })
      .then(function () { carregando = false; desenharLista(); });
  }

  /* ---------------- ações ---------------- */
  function pessoa(id) { return (lista || []).filter(function (p) { return p.userId === id; })[0]; }

  function novoAcesso() {
    var UI = window.UI, R = window.Rbac.ROLES;
    var s = UI.sheet({
      title: 'Novo acesso', subtitle: 'a pessoa recebe um link e entra sem senha',
      body: h`<div class="fld"><label for="cfe-nome">Nome da pessoa</label>
          <input id="cfe-nome" type="text" maxlength="80" autocomplete="off" placeholder="ex.: Ana (vendas)"></div>
        <div class="fld"><label for="cfe-funcao">Função</label>
          <select id="cfe-funcao">${ROLES_NOVAS.map(function (k) { return h`<option value="${k}">${R[k].label}</option>`; })}</select>
          <p class="muted t-xs" style="margin-top:6px" data-cfe-desc>${R[ROLES_NOVAS[0]].description}</p></div>
        <div data-cfe-erro></div>`,
      footerHtml: h`<button class="btn" type="button" data-sheet-close>Cancelar</button>
        <button class="btn btn-p" type="button" data-cfe-criar>Criar acesso</button>`
    });
    var nome = s.body.querySelector('#cfe-nome'), funcao = s.body.querySelector('#cfe-funcao');
    var msg = s.body.querySelector('[data-cfe-erro]'), btn = s.foot.querySelector('[data-cfe-criar]');
    funcao.onchange = function () { s.body.querySelector('[data-cfe-desc]').textContent = R[funcao.value].description; };
    function mostrarErro(t) { msg.innerHTML = t ? UI.render(UI.note('bad', t)) : ''; }
    nome.oninput = function () { mostrarErro(''); };
    async function criar() {
      var n = nome.value.trim();
      if (n.length < 2) { mostrarErro('Informe o nome da pessoa (pelo menos 2 letras).'); nome.focus(); return; }
      btn.disabled = true; btn.innerHTML = UI.render(h`<span class="spin w"></span>Criando`);
      try {
        var r = await P().criarAcesso(n, funcao.value);
        if (r.membership && window.Store.state.memberships) window.Store.state.memberships[r.userId] = r.membership;
        s.close();
        mostrarLink(r.name, r.role, r.code, 'Acesso criado.');
        lista = null; atualizarTela();
      } catch (e) {
        mostrarErro((e && e.message) || 'Não consegui criar o acesso.');
        btn.disabled = false; btn.textContent = 'Criar acesso';
      }
    }
    btn.onclick = criar;
    nome.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); criar(); } };
  }

  function mostrarLink(nome, role, code, aviso) {
    var UI = window.UI, link = linkDe(code);
    var texto = 'Olá, ' + nome + '! Este é o seu acesso ao sistema da DN Adesivos. Abra no seu celular e salve na tela inicial. ' +
      'Não repasse: ele funciona como uma chave.\n' + link;
    var s = UI.sheet({
      title: 'Link de acesso de ' + nome, subtitle: aviso, dismissible: false,
      body: h`${UI.note('warn', 'Este link aparece só agora. Quem tiver o link entra como ' + rotulo(role) + '. Envie apenas para a pessoa.', 'Guarde agora')}
        <div class="fld" style="margin-top:14px"><label for="cfe-link">Link</label>
          <input id="cfe-link" type="text" readonly value="${link}" data-cfe-link></div>
        <div class="row" style="gap:8px;margin-top:4px">
          <button class="btn btn-s" type="button" data-cfe-copiar>Copiar link</button>
          <a class="btn btn-s btn-p" target="_blank" rel="noopener" href="${'https://wa.me/?text=' + encodeURIComponent(texto)}" data-cfe-whats>Enviar pelo WhatsApp</a>
        </div>`,
      footerHtml: h`<button class="btn btn-p" type="button" data-sheet-close>Concluir</button>`
    });
    var campo = s.body.querySelector('[data-cfe-link]');
    campo.onfocus = function () { campo.select(); };
    s.body.querySelector('[data-cfe-copiar]').onclick = function () {
      var ok = function () { UI.toast('Link copiado.', 'ok'); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(link).then(ok, function () { campo.select(); UI.toast('Selecionei o link: copie com Ctrl+C ou segurando o dedo.', 'info'); });
      } else { campo.select(); UI.toast('Selecionei o link: copie com Ctrl+C ou segurando o dedo.', 'info'); }
    };
    return s;
  }

  async function desativar(id) {
    var p = pessoa(id); if (!p) return;
    var ok = await window.UI.confirm({
      title: 'Desativar o acesso de ' + p.name + '?',
      message: 'O link dele para de funcionar na hora, em qualquer aparelho. O histórico continua na auditoria. Dá para reativar depois com um link novo.',
      confirmLabel: 'Desativar', danger: true
    });
    if (!ok) return;
    try {
      await P().revogarAcesso(id);
      window.UI.toast('Acesso de ' + p.name + ' desativado.', 'ok');
    } catch (e) { window.UI.toast('Não consegui desativar: ' + e.message, 'bad'); }
    lista = null; atualizarTela();
  }

  async function novoLink(id) {
    var p = pessoa(id); if (!p) return;
    var ok = await window.UI.confirm({
      title: 'Gerar um link novo para ' + p.name + '?',
      message: p.active ? 'O link atual para de funcionar na hora. Use quando a pessoa perder o celular ou o link tiver sido repassado.'
        : 'O acesso volta a funcionar com um link novo, na mesma função de antes.',
      confirmLabel: 'Gerar link'
    });
    if (!ok) return;
    try {
      var r = await P().novoLink(id);
      mostrarLink(r.name, p.role, r.code, p.active ? 'O link anterior foi desativado.' : 'Acesso reativado.');
    } catch (e) { window.UI.toast('Não consegui gerar o link: ' + e.message, 'bad'); }
    lista = null; atualizarTela();
  }

  /* Re-desenha a tela inteira (a lista de funções do app também muda). */
  function atualizarTela() {
    if (window.App && typeof window.App.render === 'function' && location.hash === '#/settings/team') window.App.render();
    else carregar();
  }

  document.addEventListener('click', function (ev) {
    var t = ev.target.closest && ev.target.closest('[data-cfe-novo],[data-cfe-desativar],[data-cfe-novolink],[data-cfe-recarregar]');
    if (!t || !naTelaEquipe()) return;
    if (t.hasAttribute('data-cfe-novo')) novoAcesso();
    else if (t.hasAttribute('data-cfe-desativar')) desativar(t.getAttribute('data-cfe-desativar'));
    else if (t.hasAttribute('data-cfe-novolink')) novoLink(t.getAttribute('data-cfe-novolink'));
    else carregar();
  });

  // O app redesenha #main a cada navegação: quando a tela de Equipe aparece,
  // a seção é colocada de novo.
  new MutationObserver(function () { injetar(); }).observe(document.documentElement, { childList: true, subtree: true });

  window.dnEquipe = { recarregar: carregar };
})();
