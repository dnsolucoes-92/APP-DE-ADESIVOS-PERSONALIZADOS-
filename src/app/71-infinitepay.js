
/* =====================================================================
 * COBRANÇA PELA INFINITEPAY
 * Link com o valor dentro do endereço. Sem chave, sem servidor, sem
 * intermediário: o cliente abre e paga, o dinheiro cai na conta dele.
 * A confirmação continua sendo os olhos dele no app da InfinitePay —
 * webhook exigiria servidor, e chave de API no navegador seria entregar
 * a conta para quem abrisse o link.
 * ===================================================================== */
(function () {
  'use strict';
  var h = UI.html, icon = UI.icon, S = Store, C = Commerce;

  function linhaCobranca(rotulo, centavos, tag, detalhe) {
    var url = Publico.linkPagamento(tag, centavos);
    if (!url) {
      return h`<div class="cob-l"><div><b>${rotulo}</b><small>${centavos < Publico.MINIMO_CENTAVOS
        ? 'abaixo do mínimo de ' + D.formatBRL(Publico.MINIMO_CENTAVOS) + ' da InfinitePay' : 'sem valor'}</small></div></div>`;
    }
    return h`<div class="cob-l">
      <div><b>${rotulo}</b><small>${detalhe || ''}</small></div>
      <div class="cob-v">${D.formatBRL(centavos)}</div>
      <div class="cob-b">
        <button class="btn btn-s" data-act="cob-copiar" data-url="${url}">${icon('copy', 14)}Copiar</button>
        <a class="btn btn-s" href="${url}" target="_blank" rel="noopener">Abrir</a>
      </div>
    </div>`;
  }

  App.on('q-cobrar', function (el) {
    var q = S.quoteById(el.getAttribute('data-id'));
    if (!q) return;
    var st = (S.state.org && S.state.org.settings) || {};
    var tag = Publico.limparTag(st.infiniteTag);
    if (!tag) return UI.toast('Cadastre sua InfiniteTag em Configuração → Orçamentador do cliente.', 'bad', 7000);

    var total = q.grandTotalCents || 0;
    var bps = (st.paymentTerms && st.paymentTerms.depositBps) || 5000;
    var sinal = D.pct(total, bps);
    var cust = S.customerById(q.customerId);
    var fone = cust && cust.phone ? D.onlyDigits(cust.phone) : '';

    function msg(valor, oque) {
      var url = Publico.linkPagamento(tag, valor);
      return 'Olá' + (cust ? ' ' + cust.name.split(' ')[0] : '') + '! Segue o link para '
        + oque + ' do orçamento ' + q.number + ': ' + D.formatBRL(valor) + '\n\n' + url
        + '\n\nPix ou cartão em até 12x. O valor já vai preenchido.';
    }

    UI.sheet({
      title: 'Cobrar pela InfinitePay',
      subtitle: q.number + ' · total ' + D.formatBRL(total),
      body: h`
        <div class="cob">
          ${linhaCobranca('Sinal de ' + D.formatBps(bps), sinal, tag, 'entra em produção com isso')}
          ${linhaCobranca('Valor total', total, tag, 'quitado de uma vez')}
        </div>
        ${fone.length >= 10 ? h`<div style="margin-top:14px;display:grid;gap:8px">
          <a class="btn btn-p btn-blk" target="_blank" rel="noopener"
            href="https://wa.me/55${fone}?text=${encodeURIComponent(msg(sinal, 'o sinal'))}">
            ${icon('whats', 15)}Mandar o sinal no WhatsApp</a>
          <a class="btn btn-blk" target="_blank" rel="noopener"
            href="https://wa.me/55${fone}?text=${encodeURIComponent(msg(total, 'o pagamento'))}">
            ${icon('whats', 15)}Mandar o total no WhatsApp</a>
        </div>` : UI.note('warn', 'Sem telefone cadastrado neste cliente: copie o link e mande você mesmo.')}
        ${UI.note('info', h`A InfinitePay <b>não avisa o sistema</b> quando o cliente paga. Confira no
          aplicativo da InfinitePay e lance o pagamento aqui no pedido, para o saldo ficar certo.`)}`
    });
  });

  App.on('cob-copiar', function (el) {
    var u = el.getAttribute('data-url');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(u).then(function () {
        var t = el.innerHTML;
        el.textContent = 'Copiado';
        setTimeout(function () { el.innerHTML = t; }, 2000);
      }, function () { UI.toast('Não consegui copiar.', 'bad'); });
    } else UI.toast('Este navegador não deixa copiar daqui.', 'bad');
  });
})();
