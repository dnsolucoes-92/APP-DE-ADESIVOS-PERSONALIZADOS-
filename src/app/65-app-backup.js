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
      <div class="sec-h"><div><h1>Backup</h1><p>uma cópia dos seus dados para guardar fora daqui</p></div></div>

      <section class="sec" style="margin-top:14px">
        ${!podeBackup ? h`<div class="card card-p">${UI.note('warn',
          'Só o proprietário baixa e restaura backup: o arquivo leva os dados de todos os clientes.')}</div>` : h`
        <div class="card card-p">
          <p class="t-s" style="color:var(--ink-2)">Baixe de vez em quando e guarde no celular, no e-mail
            ou num pendrive. Leva preços, serviços, clientes, orçamentos, pedidos e pagamentos.</p>

          <table class="brk" style="margin-top:14px">
            <tr><td>Clientes</td><td>${fmtInt(c.customers)}</td></tr>
            <tr><td>Orçamentos</td><td>${fmtInt(c.quotes)}</td></tr>
            <tr><td>Pedidos</td><td>${fmtInt(c.orders)}</td></tr>
            <tr><td>Pagamentos</td><td>${fmtInt(c.payments)}</td></tr>
          </table>

          <div class="row" style="margin-top:14px;flex-wrap:wrap;gap:8px">
            <button class="btn btn-p" data-act="backup-save" ${S.hasDownloads() ? '' : 'disabled'}>${icon('file', 15)}Baixar backup</button>
            <button class="btn" data-act="backup-pick">${icon('up', 15)}Restaurar de arquivo</button>
            <input type="file" accept="application/json,.json" data-backup-file hidden>
          </div>
          ${!S.hasDownloads() ? UI.note('warn', 'O download não está disponível neste acesso. Abra pelo navegador do computador.') : ''}
          <div class="hint" style="margin-top:10px">Restaurar <b>não apaga nada</b>: cria o que falta e
            atualiza o que já existe.</div>
        </div>`}
      </section>

      <details class="sec dash-mais">
        <summary>Atalho na tela do celular</summary>
        <div class="card card-p" style="margin-top:12px">
          <p class="t-s" style="color:var(--ink-2)">Cria um ícone na tela inicial que abre direto aqui.
            Faça pelo navegador do celular.</p>
          <div style="margin-top:12px;display:grid;gap:10px">
            <div style="padding:10px 12px;background:var(--surface-2);border:1px solid var(--line);border-radius:var(--r)">
              <b style="font-size:13px">Android (Chrome)</b>
              <div class="muted t-xs" style="margin-top:3px;line-height:1.45">menu de três pontos → <b>Adicionar à tela inicial</b></div>
            </div>
            <div style="padding:10px 12px;background:var(--surface-2);border:1px solid var(--line);border-radius:var(--r)">
              <b style="font-size:13px">iPhone (Safari)</b>
              <div class="muted t-xs" style="margin-top:3px;line-height:1.45">botão Compartilhar → <b>Adicionar à Tela de Início</b></div>
            </div>
          </div>
        </div>
      </details>

      ${inst === 'available' || inst === 'installed' ? h`<section class="sec" style="margin-top:18px">
        <h2 style="margin-bottom:10px">No computador</h2>
        <div class="card card-p">
          ${inst === 'available' ? h`<button class="btn btn-p btn-blk" data-act="app-install">${icon('up', 15)}Instalar aplicativo</button>` : ''}
          ${inst === 'installed' ? h`<button class="btn btn-p btn-blk" data-act="app-open">Abrir o aplicativo</button>` : ''}
        </div>
      </section>` : ''}`;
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
