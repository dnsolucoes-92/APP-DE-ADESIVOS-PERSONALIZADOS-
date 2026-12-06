/* =====================================================================
 * DOCUMENTO DA PROPOSTA — impressão, download e texto para WhatsApp.
 * Não existe PDF gerado por biblioteca aqui: usamos a impressão do
 * próprio sistema, que gera PDF nativo e sai igual no papel.
 * ===================================================================== */
(function () {
  'use strict';

  /* O símbolo vai embutido como data URI, não por caminho relativo: a
   * proposta é baixada como arquivo solto e impressa. Caminho relativo
   * quebraria fora do endereço da ferramenta, e o cliente receberia um
   * documento com imagem quebrada. */
  var MARCA = 'data:image/webp;base64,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';
  var h = UI.html, icon = UI.icon, S = Store, C = Commerce;

  function specLine(it) { return C.specOf(it); }

  /* Deslocamento embutido: o cliente não vê a linha, então o valor entra
   * nos itens (proporcional ao valor de cada um; a sobra de centavos vai no
   * último). Assim a soma dos itens bate com o total do documento. */
  function valoresParaCliente(q) {
    var itens = q.items || [];
    var vals = itens.map(function (it) { return C.itemValue(it); });
    var embutido = (!q.travelVisible && q.travelChargedCents) || 0;
    var soma = vals.reduce(function (a, b) { return a + b; }, 0);
    if (!embutido || soma <= 0) return { vals: vals, subtotal: (q.subtotalCents || 0) + embutido };
    var dist = 0, ult = -1;
    var out = vals.map(function (v, i) {
      if (v <= 0) return v;
      ult = i;
      var a = Math.floor(embutido * v / soma); dist += a; return v + a;
    });
    out[ult] += embutido - dist;
    return { vals: out, subtotal: soma + embutido };
  }

  function docHtml(q) {
    var org = S.state.org || {};
    var st = org.settings || {};
    var cust = S.customerById(q.customerId);
    var lead = C.maxLead(q);
    var terms = st.paymentTerms || {};
    var vc = valoresParaCliente(q);
    return h`<div class="doc">
      <div class="doc-hd">
        <div class="doc-marca">
          <img src="${MARCA}" alt="" class="doc-logo">
          <div>
          <h1>${org.name || 'Orçamento'}</h1>
          <div style="font-size:11.5px;color:#444">
            ${org.document ? h`<div>${D.formatDocument(org.document)}</div>` : ''}
            ${st.contact && st.contact.whatsapp ? h`<div>WhatsApp ${st.contact.whatsapp}</div>` : ''}
          </div>
          </div>
        </div>
        <div class="meta"><b>${q.number}</b>
          Emitido ${UI.dateBR(q.createdAt)}<br>
          Válido até ${UI.dateBR(q.validUntil)}</div>
      </div>

      <div class="cols">
        <div><h2 style="margin-top:0">Cliente</h2>
          <div style="font-weight:650;font-size:13px">${cust ? cust.name : '—'}</div>
          <div style="color:#555;font-size:11.5px;margin-top:2px">
            ${cust && cust.document ? h`<div>${D.formatDocument(cust.document)}</div>` : ''}
            ${cust && cust.phone ? h`<div>${D.formatPhone(cust.phone)}</div>` : ''}
            ${cust && cust.email ? h`<div>${cust.email}</div>` : ''}
            ${cust && cust.address ? h`<div>${cust.address}</div>` : ''}
          </div></div>
        <div><h2 style="margin-top:0">Condições</h2>
          <div style="font-size:11.5px;color:#333;line-height:1.6">
            <div>Prazo de produção: ${lead || '—'} dia${lead === 1 ? '' : 's'} úteis após aprovação da arte</div>
            ${terms.depositBps ? h`<div>Entrada: ${terms.depositBps / 100}% para agendar a aplicação</div>` : ''}
            <div>Local: ${q.travelZoneName || (st.delivery && st.delivery.note) || 'a combinar'}</div>
          </div></div>
      </div>

      <h2>Itens</h2>
      <table class="items">
        <tr><th>Descrição</th><th class="r">Qtd</th><th class="r">Unit. ref.</th><th class="r">Total</th></tr>
        ${(q.items || []).map(function (it, i) {
          var val = vc.vals[i];
          var manual = it.needsManualQuote && !Number.isInteger(it.manualPriceCents);
          var ajustado = val !== C.itemValue(it);
          return h`<tr>
            <td><b>${it.productName}</b><span class="spec">${specLine(it)}</span>
              ${(it.config && it.config.notes) ? h`<span class="spec">Obs: ${it.config.notes}</span>` : ''}</td>
            <td class="r">${it.quantity}</td>
            <td class="r">${manual ? '—' : D.formatBRL(it.needsManualQuote || ajustado ? D.ceilDiv(val, it.quantity) : it.priceUnitCents)}</td>
            <td class="r"><b>${manual ? 'a definir' : D.formatBRL(val)}</b></td></tr>`;
        })}
      </table>

      <div class="tot"><table>
        <tr><td>Subtotal</td><td>${D.formatBRL(vc.subtotal)}</td></tr>
        ${q.travelVisible && q.travelChargedCents ? h`<tr><td>Deslocamento</td><td>${D.formatBRL(q.travelChargedCents)}</td></tr>` : ''}
        ${q.visitChargeCents ? h`<tr><td>Visita técnica</td><td>${D.formatBRL(q.visitChargeCents)}</td></tr>` : ''}
        ${q.visitCreditCents ? h`<tr><td>Visita técnica abatida</td><td>−${D.formatBRL(q.visitCreditCents)}</td></tr>` : ''}
        <tr class="g"><td>Total</td><td>${D.formatBRL(q.grandTotalCents || 0)}</td></tr>
      </table></div>

      ${q.notes ? h`<h2>Observações</h2><div class="box" style="white-space:pre-wrap">${q.notes}</div>` : ''}

      <div class="ft">
        <div>Orçamento válido até ${UI.dateBR(q.validUntil)}. Medidas confirmadas no local podem alterar o valor.
          A aplicação é agendada após a aprovação e o pagamento acordado.</div>
        ${terms.note ? h`<div style="margin-top:4px">${terms.note}</div>` : ''}
      </div>
    </div>`;
  }

  function ensurePrintArea() {
    var el = document.getElementById('print-area');
    if (!el) { el = document.createElement('div'); el.id = 'print-area'; document.body.appendChild(el); }
    return el;
  }

  App.on('q-print', function (el) {
    var q = S.quoteById(el.getAttribute('data-id'));
    if (!q) return;
    var area = ensurePrintArea();
    area.innerHTML = UI.render(docHtml(q));
    document.body.classList.add('printing');
    function done() {
      document.body.classList.remove('printing');
      area.innerHTML = '';
      window.removeEventListener('afterprint', done);
    }
    window.addEventListener('afterprint', done);
    setTimeout(function () {
      try { window.print(); } catch (e) { UI.toast('A impressão foi bloqueada neste contexto. Use "Baixar" e abra o arquivo.', 'bad'); done(); }
      setTimeout(function () { if (document.body.classList.contains('printing')) done(); }, 1500);
    }, 60);
  });

  App.on('q-download', async function (el) {
    var q = S.quoteById(el.getAttribute('data-id'));
    if (!q) return;
    var org = S.state.org || {};
    var full = '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">'
      + '<title>' + UI.esc(q.number + ' — ' + (org.name || 'Orçamento')) + '</title>'
      + '<style>'
      + 'body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;margin:0;padding:26px;color:#111;background:#fff}'
      + '.doc{max-width:760px;margin:0 auto;font-size:12.5px;line-height:1.5}'
      + '.doc-hd{display:flex;justify-content:space-between;align-items:flex-start;gap:20px;border-bottom:2.5px solid #0b0f19;padding-bottom:14px;margin-bottom:18px}'
      + '.doc-marca{display:flex;align-items:flex-start;gap:13px;min-width:0}'
      + '.doc-logo{height:42px;width:auto;display:block;flex:none}'
      + '.doc-hd h1{font-size:19px;margin:0 0 3px}.doc-hd .meta{text-align:right;font-size:11.5px;color:#444}'
      + '.doc-hd .meta b{font-size:15px;display:block;color:#111}'
      + '.doc h2{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#555;margin:18px 0 7px}'
      + 'table{width:100%;border-collapse:collapse;font-size:12px}'
      + 'table.items th{text-align:left;border-bottom:1.5px solid #333;padding:5px 7px 5px 0;font-size:10.5px;text-transform:uppercase;color:#555}'
      + 'table.items td{padding:8px 7px 8px 0;border-bottom:1px solid #e3e3e8;vertical-align:top}'
      + 'table.items td.r,table.items th.r{text-align:right;padding:8px 0 8px 16px;white-space:nowrap}'
      + '.spec{color:#555;font-size:11px;display:block;margin-top:2px}'
      + '.tot{display:flex;justify-content:flex-end;margin-top:12px}.tot table{width:auto;min-width:230px}'
      + '.tot td{padding:4px 0}.tot td:last-child{text-align:right;padding-left:22px;font-weight:600}'
      + '.tot tr.g td{border-top:2px solid #0b0f19;padding-top:8px;font-size:15px;font-weight:700}'
      + '.box{border:1px solid #d6d9e2;border-radius:8px;padding:11px 13px;background:#fafbfd;font-size:11.5px}'
      + '.ft{margin-top:22px;padding-top:12px;border-top:1px solid #d6d9e2;font-size:10.5px;color:#666}'
      + '.cols{display:flex;gap:22px;flex-wrap:wrap}.cols>div{flex:1;min-width:190px}'
      + '@media print{body{padding:0}@page{margin:14mm}}'
      + '</style></head><body>' + UI.render(docHtml(q)) + '</body></html>';
    try {
      await S.saveFile(q.number + '.html', full);
      UI.toast('Arquivo gerado. Abra e use "Imprimir → Salvar como PDF".', 'ok');
    } catch (err) {
      UI.toast(err && err.message ? err.message : 'Download recusado pelo navegador.', 'bad');
    }
  });

  App.on('q-whats', function (el) {
    var q = S.quoteById(el.getAttribute('data-id'));
    if (!q) return;
    var org = S.state.org || {};
    var cust = S.customerById(q.customerId);
    var lead = C.maxLead(q);
    var terms = (org.settings && org.settings.paymentTerms) || {};
    var L = [];
    L.push('*' + (org.name || 'Orçamento') + '*');
    L.push('Orçamento ' + q.number);
    if (cust) L.push('Cliente: ' + cust.name);
    L.push('');
    var vcw = valoresParaCliente(q);
    (q.items || []).forEach(function (it, i) {
      var manual = it.needsManualQuote && !Number.isInteger(it.manualPriceCents);
      L.push('• *' + it.productName + '* — ' + it.quantity + ' un');
      var sp = specLine(it);
      if (sp) L.push('  ' + sp);
      L.push('  ' + (manual ? 'valor a definir' : D.formatBRL(vcw.vals[i])));
    });
    L.push('');
    if (q.travelVisible && q.travelChargedCents) L.push('Deslocamento: ' + D.formatBRL(q.travelChargedCents));
    if (q.visitChargeCents) L.push('Visita técnica: ' + D.formatBRL(q.visitChargeCents));
    if (q.visitCreditCents) L.push('Visita técnica abatida: -' + D.formatBRL(q.visitCreditCents));
    L.push('*Total: ' + D.formatBRL(q.grandTotalCents || 0) + '*');
    L.push('');
    L.push('Prazo: ' + (lead || '—') + ' dia(s) úteis após o agendamento.');
    if (terms.depositBps) L.push('Entrada de ' + (terms.depositBps / 100) + '% para agendar a aplicação.');
    L.push('Validade: ' + UI.dateBR(q.validUntil) + '.');
    if (q.notes) { L.push(''); L.push(q.notes); }
    var text = L.join('\n');

    var s = UI.sheet({
      title: 'Texto para WhatsApp', subtitle: q.number,
      body: h`<div class="fld"><textarea id="wt" style="min-height:260px;font-size:13px"></textarea>
        <div class="hint">Confira antes de enviar. O texto já sai formatado com negrito do WhatsApp.</div></div>`,
      footerHtml: h`<button class="btn" data-sheet-close>Fechar</button><button class="btn btn-p" data-copy>${icon('copy', 14)}Copiar</button>`
    });
    var ta = s.body.querySelector('#wt');
    ta.value = text;
    s.foot.querySelector('[data-copy]').onclick = async function () {
      var okMsg = 'Texto copiado.';
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return UI.toast(okMsg, 'ok'); }
      } catch (e) { /* cai no método manual */ }
      try {
        ta.focus(); ta.select(); ta.setSelectionRange(0, text.length);
        var done = document.execCommand && document.execCommand('copy');
        UI.toast(done ? okMsg : 'Não consegui copiar automaticamente. O texto está selecionado: use copiar do teclado.', done ? 'ok' : 'bad');
      } catch (e2) {
        UI.toast('Não consegui copiar. Selecione o texto e copie manualmente.', 'bad');
      }
    };
  });

  window.Doc = { docHtml: docHtml, specLine: specLine };
})();
