/* =====================================================================
 * INICIALIZAÇÃO
 * ===================================================================== */
var D = Domain;

/* Carga inicial do catálogo de referência. Só acontece por ação
 * explícita do proprietário — nada é semeado no carregamento, para
 * que dados reais nunca sejam sobrescritos por exemplo. */
App.on('seed-demo', async function (el) {
  var S = Store;
  try { S.assertCan('price_rule.manage'); } catch (e) { return UI.toast(e.message, 'bad'); }
  if (S.state.products.length || S.state.rules.length) {
    var yes = await UI.confirm({
      title: 'Já existem dados',
      message: 'Há produtos ou tabela cadastrados. A carga de referência não apaga nada, mas vai adicionar itens ao lado dos seus.',
      confirmLabel: 'Adicionar mesmo assim'
    });
    if (!yes) return;
  }
  el.disabled = true;
  el.innerHTML = UI.render(UI.html`<span class="spin w"></span>Carregando`);
  try {
    if (!S.state.rules.length) await S.saveEntity('rule', JSON.parse(JSON.stringify(Seed.priceRuleV1)), true);
    for (var i = 0; i < Seed.products.length; i++) {
      if (!S.productById(Seed.products[i].id)) await S.saveEntity('product', JSON.parse(JSON.stringify(Seed.products[i])), true);
    }
    if (!S.state.org || !S.state.org.id) await S.saveOrg(JSON.parse(JSON.stringify(Seed.organization)));
    await S.audit('seed.load', 'organization', S.ORG_ID, 'Catálogo e tabela de referência carregados (valores NÃO validados)');
    UI.toast('Carregado. Revise os custos antes de orçar para cliente.', 'ok');
    App.render();
  } catch (err) {
    UI.toast(err.message || 'Falha na carga.', 'bad');
    el.disabled = false;
    el.textContent = 'Carregar catálogo de referência';
  }
});

(function boot() {
  'use strict';
  var started = Date.now();
  var killed = false;

  var guard = setTimeout(function () {
    if (killed) return;
    var b = document.getElementById('boot');
    if (b) {
      b.innerHTML = UI.render(UI.html`
        <div style="max-width:420px;margin:0 auto;text-align:left">
          ${UI.note('bad', 'A carga passou de 15 segundos. Pode ser conexão ou o banco não respondeu.', 'Demorou demais')}
          <button class="btn btn-p btn-blk" style="margin-top:14px" onclick="location.reload()">Tentar de novo</button>
        </div>`);
    }
  }, 15000);

  Store.load().then(async function () {
    killed = true;
    clearTimeout(guard);

    /* Quem abre o link sem conta na Claude não tem banco: para essa
     * pessoa a ferramenta é o orçamentador, não o gestor. #gestor força
     * o gestor (saída de emergência se o banco falhar para o dono);
     * #orcamento força o orçamentador (para o dono conferir). */
    var marca = (location.hash || '').replace(/^#/, '');
    var visitante = marca !== 'gestor' && (!Store.state.persistent || marca === 'orcamento');
    if (visitante && window.Cliente) {
      await Cliente.carregar();
      Cliente.render();
      document.getElementById('app').setAttribute('aria-busy', 'false');
      window.addEventListener('hashchange', function () { location.reload(); });
      if (window.console && window.console.info) {
        window.console.info('[orçamentador] pronto em ' + (Date.now() - started) + 'ms');
      }
      return;
    }

    App.renderShell();
    App.render();
    window.addEventListener('hashchange', App.render);
    if (!Store.state.persistent) {
      UI.toast('Sem persistência: nada está sendo salvo nesta sessão.', 'bad', 9000);
    }
    if (window.console && window.console.info) {
      window.console.info('[gestão] pronto em ' + (Date.now() - started) + 'ms · função: ' + Store.state.role + ' · persistência: ' + Store.state.persistent);
    }
  }).catch(function (err) {
    killed = true;
    clearTimeout(guard);
    var b = document.getElementById('boot');
    if (b) {
      b.innerHTML = UI.render(UI.html`
        <div style="max-width:440px;margin:0 auto;text-align:left">
          ${UI.note('bad', (err && err.message) ? err.message : 'Erro desconhecido na carga.', 'Não foi possível abrir')}
          <button class="btn btn-p btn-blk" style="margin-top:14px" onclick="location.reload()">Tentar de novo</button>
        </div>`);
    }
    if (window.console) console.error(err);
  });
})();
