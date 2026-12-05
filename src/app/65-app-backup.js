/* =====================================================================
 * APLICATIVO E BACKUP
 * Duas coisas que a ferramenta precisa ter antes de entrar em uso real:
 * um caminho honesto para abrir ela como app, e um arquivo de backup.
 *
 * Sobre "PWA": a página roda num frame protegido da plataforma, que
 * recusa service worker. Sem service worker o navegador não oferece
 * "Instalar aplicativo". Então não existe PWA aqui, e esta tela não
 * finge que existe: mostra o atalho no celular, que funciona, e a
 * instalação de verdade no computador, que a plataforma fornece.
 * ===================================================================== */
(function () {
  'use strict';
  var h = UI.html, icon = UI.icon, S = Store, O = Ops;

  var checking = false;

  function fmtInt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }

  O.viewApp = function () {
    /* o estado da instalação vem da plataforma e é assíncrono: pede uma
     * vez e repinta quando responde, sem travar a tela */
    if (S.state.install === 'unknown' && !checking) {
      checking = true;
      S.refreshInstallState().then(function () { checking = false; App.render(); },
        function () { checking = false; App.render(); });
    }

    var inst = S.state.install;
    var podeBackup = S.can('org.manage');
    var c = podeBackup ? S.backupCounts({
      rules: S.state.rules, products: S.state.products, customers: S.state.customers,
      quotes: S.state.quotes, orders: S.state.orders, payments: S.state.payments,
      memberships: Object.keys(S.state.memberships)
    }) : null;

    return h`${O.backTo('Configuração')}
      <div class="sec-h"><div><h1>Aplicativo e backup</h1><p>como abrir a ferramenta e como não perder seus dados</p></div></div>

      ${UI.note('info', h`Esta ferramenta não vira PWA. A página roda dentro de um frame protegido da plataforma,
        que recusa <i>service worker</i> — justamente o que o Android exige para oferecer "Instalar aplicativo".
        O que funciona de verdade está abaixo.`, 'Por que não tem "instalar" no celular')}

      <section class="sec" style="margin-top:18px">
        <h2 style="margin-bottom:10px">No celular: atalho na tela inicial</h2>
        <div class="card card-p">
          <p class="t-s" style="color:var(--ink-2)">Cria um ícone na tela inicial que abre direto nesta ferramenta.
            Não é app instalado, é atalho — precisa de internet, e seus dados ficam no banco da plataforma,
            os mesmos que você vê no computador.</p>
          <div style="margin-top:14px;display:grid;gap:10px">
            <div style="padding:10px 12px;background:var(--surface-2);border:1px solid var(--line);border-radius:var(--r)">
              <b style="font-size:13px">Android (Chrome)</b>
              <div class="muted t-xs" style="margin-top:3px;line-height:1.45">menu de três pontos no canto → <b>Adicionar à tela inicial</b> → Adicionar</div>
            </div>
            <div style="padding:10px 12px;background:var(--surface-2);border:1px solid var(--line);border-radius:var(--r)">
              <b style="font-size:13px">iPhone (Safari)</b>
              <div class="muted t-xs" style="margin-top:3px;line-height:1.45">botão Compartilhar → <b>Adicionar à Tela de Início</b> → Adicionar</div>
            </div>
          </div>
          ${UI.note('warn', h`Faça isso com <b>o navegador do celular</b>, não dentro do aplicativo da Claude:
            de dentro do aplicativo não aparece a opção de adicionar à tela.`)}
        </div>
      </section>

      <section class="sec" style="margin-top:18px">
        <h2 style="margin-bottom:10px">No computador: aplicativo instalado</h2>
        <div class="card card-p">
          ${inst === 'unknown' ? h`<div class="row"><span class="spin"></span>
            <span class="muted t-s">Perguntando à plataforma se este acesso instala…</span></div>` : ''}

          ${inst === 'available' ? h`
            <p class="t-s" style="color:var(--ink-2)">Este acesso instala a ferramenta como aplicativo de verdade:
              janela própria, ícone próprio, fora do navegador. Os dados são os mesmos — é a mesma ferramenta,
              só em outra janela.</p>
            <button class="btn btn-p btn-blk" style="margin-top:14px" data-act="app-install">${icon('up', 15)}Instalar aplicativo</button>` : ''}

          ${inst === 'installed' ? h`
            <div class="row" style="margin-bottom:12px">${UI.badge('ok', 'instalado')}</div>
            <button class="btn btn-p btn-blk" data-act="app-open">Abrir o aplicativo</button>` : ''}

          ${inst === 'unsupported' ? h`
            <p class="t-s" style="color:var(--ink-2)">Este acesso não instala. A instalação é oferecida pelo
              <b>aplicativo de computador da Claude</b> (Mac, Windows ou Linux): abra esta ferramenta por lá
              e este botão aparece. Pelo navegador ou pelo celular, não.</p>` : ''}
        </div>
      </section>

      <section class="sec" style="margin-top:18px">
        <h2 style="margin-bottom:10px">Backup</h2>
        ${!podeBackup ? h`<div class="card card-p">${UI.note('warn',
          'Só o proprietário baixa e restaura backup: o arquivo leva os dados de todos os clientes.')}</div>` : h`
        <div class="card card-p">
          <p class="t-s" style="color:var(--ink-2)">Um arquivo com tudo que é seu: tabela de preços, serviços,
            clientes, orçamentos, ordens de serviço e pagamentos. Guarde em outro lugar — no seu celular,
            no seu e-mail, num pendrive. Dado de negócio não pode morar num lugar só.</p>

          <table class="brk" style="margin-top:14px">
            <tr><td>Tabela de preços<span class="d">versões</span></td><td>${fmtInt(c.rules)}</td></tr>
            <tr><td>Serviços</td><td>${fmtInt(c.products)}</td></tr>
            <tr><td>Clientes</td><td>${fmtInt(c.customers)}</td></tr>
            <tr><td>Orçamentos</td><td>${fmtInt(c.quotes)}</td></tr>
            <tr><td>Ordens de serviço</td><td>${fmtInt(c.orders)}</td></tr>
            <tr><td>Pagamentos lançados</td><td>${fmtInt(c.payments)}</td></tr>
          </table>

          <div class="row" style="margin-top:14px;flex-wrap:wrap;gap:8px">
            <button class="btn btn-p" data-act="backup-save" ${S.hasDownloads() ? '' : 'disabled'}>${icon('file', 15)}Baixar backup</button>
            <button class="btn" data-act="backup-pick">${icon('up', 15)}Restaurar de arquivo</button>
            <input type="file" accept="application/json,.json" data-backup-file hidden>
          </div>
          ${!S.hasDownloads() ? UI.note('warn', 'O download não está disponível neste acesso. Abra pelo aplicativo de computador ou pelo navegador.') : ''}

          ${UI.note('info', h`A restauração <b>não apaga nada</b>. Cada registro do arquivo é gravado pelo
            identificador dele: o que não existe é criado, o que existe é atualizado, e o que está aqui e não
            está no arquivo fica como está. A numeração de orçamento e OS só sobe, nunca volta — voltar
            geraria número repetido. A trilha de auditoria vai no arquivo como histórico, mas não é
            restaurada: reescrever auditoria falsifica o registro de quem fez o quê.`, 'O que a restauração faz')}
        </div>`}
      </section>`;
  };

  /* ---------------- instalação ---------------- */
  App.on('app-install', async function (el) {
    var antes = el.innerHTML;
    el.disabled = true;
    el.innerHTML = UI.render(h`<span class="spin w"></span>Instalando`);
    try {
      await S.requestInstall();
      UI.toast('Instalação solicitada. Confira a janela do aplicativo.', 'ok');
      App.render();
    } catch (err) {
      UI.toast((err && err.message) || 'Não foi possível instalar.', 'bad');
      el.disabled = false; el.innerHTML = antes;
    }
  });

  App.on('app-open', async function (el) {
    try { await S.openInstalled(); }
    catch (err) { UI.toast((err && err.message) || 'Não foi possível abrir.', 'bad'); }
  });

  /* ---------------- backup: baixar ---------------- */
  App.on('backup-save', async function (el) {
    try { S.assertCan('org.manage'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var antes = el.innerHTML;
    el.disabled = true;
    el.innerHTML = UI.render(h`<span class="spin w"></span>Gerando`);
    try {
      var b = S.buildBackup();
      var d = new Date();
      var stamp = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      await S.saveFile('backup-gestao-adesivos-' + stamp + '.json', JSON.stringify(b, null, 2));
      await S.audit('backup.export', 'organization', S.ORG_ID, 'Backup gerado com ' + S.backupTotal(b) + ' registro(s)');
      UI.toast('Backup gerado. Guarde o arquivo fora daqui.', 'ok', 6000);
    } catch (err) {
      UI.toast((err && err.message) || 'Falha ao gerar o backup.', 'bad');
    }
    el.disabled = false; el.innerHTML = antes;
  });

  /* ---------------- backup: restaurar ---------------- */
  App.on('backup-pick', function (el) {
    try { S.assertCan('org.manage'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var inp = document.querySelector('[data-backup-file]');
    if (!inp) return UI.toast('Campo de arquivo não encontrado.', 'bad');
    inp.onchange = function () {
      var f = inp.files && inp.files[0];
      inp.value = '';
      if (f) readAndRestore(f);
    };
    inp.click();
  });

  function readAndRestore(file) {
    if (file.size > 12 * 1024 * 1024) return UI.toast('Arquivo acima de 12 MB. Não parece um backup desta ferramenta.', 'bad');
    var fr = new FileReader();
    fr.onerror = function () { UI.toast('Não foi possível ler o arquivo.', 'bad'); };
    fr.onload = async function () {
      var data;
      try { data = S.parseBackup(String(fr.result)); }
      catch (err) { return UI.toast((err && err.message) || 'Arquivo recusado.', 'bad', 8000); }

      var c = S.backupCounts(data);
      var yes = await UI.confirm({
        title: 'Restaurar este backup?',
        subtitle: data.generatedAt ? 'gerado em ' + UI.dateTimeBR(data.generatedAt) : '',
        message: 'O arquivo tem ' + c.customers + ' cliente(s), ' + c.quotes + ' orçamento(s), ' +
          c.orders + ' ordem(ns) de serviço, ' + c.payments + ' pagamento(s), ' + c.products +
          ' serviço(s) e ' + c.rules + ' versão(ões) de tabela de preço.',
        detail: 'Nada é apagado. Registro com o mesmo identificador que já existe aqui vai ser sobrescrito pelo do arquivo.',
        confirmLabel: 'Restaurar'
      });
      if (!yes) return;

      var s = UI.sheet({
        title: 'Restaurando', dismissible: false, footer: false,
        body: h`<div class="row" style="justify-content:center;padding:18px 0"><span class="spin"></span>
          <span class="muted t-s">Gravando registro por registro…</span></div>`
      });
      try {
        var r = await S.importBackup(data);
        s.close();
        App.render();
        if (r.failed.length) {
          UI.sheet({
            title: 'Restaurado com falhas',
            subtitle: r.added + ' novo(s), ' + r.updated + ' atualizado(s), ' + r.failed.length + ' com falha',
            body: h`${UI.note('warn', 'Os registros abaixo não gravaram. O resto entrou. Pode restaurar o mesmo arquivo de novo: o que já entrou só é atualizado.')}
              <ul class="tl" style="margin-top:14px">${r.failed.slice(0, 40).map(function (f) {
                return h`<li><span class="mono t-xs">${f}</span></li>`;
              })}</ul>`
          });
        } else {
          UI.toast('Restaurado: ' + r.added + ' novo(s), ' + r.updated + ' atualizado(s).', 'ok', 7000);
        }
      } catch (err) {
        s.close();
        UI.toast((err && err.message) || 'Falha na restauração.', 'bad', 8000);
        App.render();
      }
    };
    fr.readAsText(file);
  }
})();
