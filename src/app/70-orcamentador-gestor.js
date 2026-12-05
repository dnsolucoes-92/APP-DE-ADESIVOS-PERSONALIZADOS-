/* =====================================================================
 * ORÇAMENTADOR DO CLIENTE — lado do gestor
 *
 * Duas funções: dizer o que está publicado para o cliente (e avisar
 * quando envelhecer) e receber de volta o pedido que o cliente montou.
 *
 * A importação NUNCA confia no valor que veio no código. Recalcula com
 * a tabela viva e, se der diferente do que o cliente viu, mostra a
 * diferença em vez de escondê-la: quem decide se honra o preço antigo
 * é você, não o sistema.
 * ===================================================================== */
(function () {
  'use strict';
  var h = UI.html, icon = UI.icon, S = Store, O = Ops, C = Commerce;

  /* endereço desta ferramenta; se um dia ela for recriada, ele muda e o
   * campo abaixo é editável justamente por isso */
  var LINK_PADRAO = 'https://claude.ai/artifact/JFUTxxrm8cbuxAyCddQoPR#orcamento';

  var publicado = null;   // precos-publicos.json como está no ar
  var buscando = false;

  function vivo() {
    var regra = S.activeRule();
    if (!regra) return null;
    return Publico.construir(regra, S.state.products, S.state.org);
  }

  async function buscarPublicado() {
    buscando = true;
    try {
      var r = await fetch('precos-publicos.json', { cache: 'no-store' });
      publicado = r.ok ? await r.json() : { erro: 'HTTP ' + r.status };
    } catch (e) {
      publicado = { erro: (e && e.message) || 'não encontrei o arquivo' };
    }
    buscando = false;
    App.render();
  }

  O.viewPublico = function () {
    if (publicado === null && !buscando) buscarPublicado();
    var v = vivo();
    var vt = v && v.tabela;
    var st = (S.state.org && S.state.org.settings) || {};
    var noAr = publicado && !publicado.erro ? publicado : null;
    var igual = !!(noAr && vt && noAr.fingerprint === vt.fingerprint);
    var link = st.publicLink || LINK_PADRAO;

    return h`${O.backTo('Configuração')}
      <div class="sec-h"><div><h1>Orçamentador do cliente</h1>
        <p>o que o seu cliente vê quando abre o link</p></div></div>

      ${!vt ? UI.note('bad', 'Sem tabela de preços ativa. Sem ela não há o que publicar.') : ''}

      <section class="sec" style="margin-top:18px">
        <h2 style="margin-bottom:10px">Situação do que está no ar</h2>
        <div class="card card-p">
          ${buscando ? h`<div class="row"><span class="spin"></span><span class="muted t-s">Conferindo…</span></div>` : ''}
          ${publicado && publicado.erro ? UI.note('bad',
            'Não consegui ler o arquivo publicado (' + publicado.erro + '). O orçamentador do cliente pode estar fora do ar.') : ''}
          ${noAr && igual ? UI.note('ok', h`O orçamentador está com <b>os mesmos preços</b> da sua tabela viva.
            Publicado em ${UI.dateTimeBR(noAr.publishedAt)}.`, 'Em dia') : ''}
          ${noAr && !igual && vt ? UI.note('bad', h`A sua tabela mudou depois da última publicação
            (${UI.dateTimeBR(noAr.publishedAt)}). <b>O cliente está vendo preço velho.</b>
            Me peça para republicar o arquivo de preços.`, 'Desatualizado') : ''}
          ${noAr ? h`<table class="brk" style="margin-top:12px">
            <tr><td>Publicado<span class="d">impressão digital ${noAr.fingerprint}</span></td><td>${noAr.services ? noAr.services.length : 0} serviço(s)</td></tr>
            <tr><td>Sua tabela agora<span class="d">impressão digital ${vt ? vt.fingerprint : '—'}</span></td><td>${vt ? vt.services.length : 0} serviço(s)</td></tr>
          </table>` : ''}
        </div>
      </section>

      ${vt ? h`<section class="sec" style="margin-top:18px">
        <h2 style="margin-bottom:10px">O que o cliente consegue pedir</h2>
        <div class="card card-p">
          <table class="brk">
            ${vt.services.map(function (s) {
              return h`<tr><td>${s.name}<span class="d">${s.basis === 'fixed'
                ? 'preço fechado' : 'por m²'}${s.requiresVisit ? ' · exige visita, então sai como estimativa' : ' · preço fecha online'}</span></td>
                <td>${s.basis === 'fixed' ? D.formatBRL(s.priceCents) : 'm²'}</td></tr>`;
            })}
          </table>
          ${v.foraDoAr.length ? UI.note('warn', h`Fora do orçamentador: ${v.foraDoAr.join('; ')}.
            O cliente não consegue pedir esses.`) : ''}
          ${v.escondidos.length ? UI.note('warn', h`Material escondido do cliente por estar sem preço:
            <b>${v.escondidos.join(', ')}</b>. Defina o preço por m² para liberar.`) : ''}
          ${vt.services.every(function (s) { return s.requiresVisit; }) ? UI.note('warn',
            h`Todos os serviços estão marcados com <b>visita técnica obrigatória</b>, então nenhum fecha
              preço online e o botão de pagamento nunca aparece. Desmarque "exige visita" nos de preço
              fechado se quiser que o cliente pague na hora.`) : ''}
        </div>
      </section>` : ''}

      <section class="sec" style="margin-top:18px">
        <h2 style="margin-bottom:10px">Link e pagamento</h2>
        <div class="card card-p">
          <div class="fld">
            <label for="pb-link">Link que você manda para o cliente</label>
            <input id="pb-link" type="url" value="${link}" data-pb="link"
              placeholder="https://claude.ai/artifact/...">
            <div class="hint">Cole aqui o endereço desta ferramenta. Para o cliente abrir direto no
              orçamentador, acrescente <b>#orcamento</b> no fim.</div>
          </div>
          ${link ? h`<button class="btn" data-act="pb-copiar" data-link="${link}">${icon('copy', 15)}Copiar link do cliente</button>` : ''}

          <div class="fld" style="margin-top:16px">
            <label for="pb-tag">Sua InfiniteTag (InfinitePay)</label>
            <input id="pb-tag" type="text" value="${st.infiniteTag || ''}" data-pb="infiniteTag"
              placeholder="dnsolucoes" autocapitalize="off" autocorrect="off" spellcheck="false">
            <div class="hint">Só o apelido, com ou sem o <b>$</b>. O sistema monta
              <span class="mono">pay.infinitepay.io/sua-tag/valor</span> com o valor já preenchido.
              Aparece para o cliente só quando o preço fecha online.</div>
          </div>
          <button class="btn btn-p" data-act="pb-salvar">Salvar</button>
          ${st.infiniteTag ? h`<div style="margin-top:12px">
            ${UI.note('info', h`Teste antes de mandar para cliente: abra
              <a href="${Publico.linkPagamento(st.infiniteTag, 100)}" target="_blank" rel="noopener">este link de R$ 1,00</a>
              e veja se o valor aparece certo.`, 'Confira uma vez')}</div>` : ''}
          ${st.infiniteTag && noAr && Publico.limparTag(noAr.infiniteTag) !== Publico.limparTag(st.infiniteTag) ? UI.note('warn',
            'A InfiniteTag salva ainda não está publicada. Me peça para republicar.') : ''}
        </div>
      </section>

      <section class="sec" style="margin-top:18px">
        <h2 style="margin-bottom:10px">Receber o pedido do cliente</h2>
        <div class="card card-p">
          <p class="t-s" style="color:var(--ink-2)">O cliente manda pelo WhatsApp uma mensagem com um
            código no fim. Cole o código aqui e o orçamento se monta sozinho, com o nome dele,
            a medida, o material e a data que ele escolheu.</p>
          <div class="fld" style="margin-top:14px">
            <label for="pb-cod">Código do pedido</label>
            <textarea id="pb-cod" rows="3" data-pb-cod placeholder="DN1.…"></textarea>
          </div>
          <button class="btn btn-p btn-blk" data-act="pb-importar">${icon('down', 15)}Montar o orçamento</button>
        </div>
      </section>`;
  };

  /* ---------------- decodificação do código ---------------- */
  var SEP = '|';
  var ORDEM = ['svc', 'mod', 'larg', 'alt', 'qtd', 'zona', 'data', 'total', 'tab', 'nome', 'fone', 'obs'];

  function soma(s) {
    var hh = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) {
      hh ^= s.charCodeAt(i);
      hh = (hh + ((hh << 1) + (hh << 4) + (hh << 7) + (hh << 8) + (hh << 24))) >>> 0;
    }
    return ('0000000' + hh.toString(16)).slice(-8);
  }

  function desescapar(t) {
    return String(t == null ? '' : t).replace(/%7C/gi, '|').replace(/%25/g, '%');
  }

  function inteiroOuNulo(t) {
    if (t === '' || t == null) return null;
    return /^-?\d+$/.test(t) ? parseInt(t, 10) : null;
  }

  /* Formato antigo: DN1.<base64 de JSON>.<soma>. Ainda é aceito porque
   * pode haver mensagem desse formato parada no WhatsApp dele. */
  function lerAntigo(texto) {
    var m = texto.match(/DN1\.[A-Za-z0-9_-]+\.[0-9a-f]{8}/);
    if (!m) return null;
    var partes = m[0].split('.');
    if (soma(partes[1]) !== partes[2]) throw new Error('O código veio truncado ou alterado no caminho. Peça para o cliente mandar de novo.');
    var t = partes[1].replace(/-/g, '+').replace(/_/g, '/');
    while (t.length % 4) t += '=';
    var d;
    try { d = JSON.parse(decodeURIComponent(escape(atob(t)))); }
    catch (e) { throw new Error('Não consegui ler o conteúdo do código.'); }
    return {
      svc: d.s, mod: d.m || null, larg: d.l || null, alt: d.a || null,
      qtd: d.q || 1, zona: d.z || null, data: d.d || null,
      total: Number.isInteger(d.t) ? d.t : null, tab: d.r || null,
      nome: d.n || '', fone: d.f || '', obs: d.o || ''
    };
  }

  function lerNovo(texto) {
    /* O código ocupa uma linha inteira. Buscar até o primeiro "|8 hex"
     * parava no campo da impressão digital, que também tem 8 hex: a
     * âncora é a linha toda. */
    var m = texto.match(/^[ \t]*DN1\|.*\|[0-9a-f]{8}[ \t]*$/m);
    if (!m) return null;
    var partes = m[0].trim().split(SEP);
    if (partes.length !== ORDEM.length + 2) {
      throw new Error('O código veio com ' + partes.length + ' campos em vez de ' + (ORDEM.length + 2) + '. Peça para o cliente mandar de novo.');
    }
    var crc = partes.pop();
    partes.shift(); // DN1
    if (soma(partes.join(SEP)) !== crc) {
      throw new Error('O código veio truncado ou alterado no caminho. Peça para o cliente mandar de novo.');
    }
    var v = {};
    ORDEM.forEach(function (k, i) { v[k] = partes[i]; });
    return {
      svc: v.svc, mod: v.mod || null,
      larg: inteiroOuNulo(v.larg), alt: inteiroOuNulo(v.alt),
      qtd: inteiroOuNulo(v.qtd) || 1,
      zona: v.zona || null, data: v.data || null,
      total: inteiroOuNulo(v.total), tab: v.tab || null,
      nome: desescapar(v.nome), fone: desescapar(v.fone), obs: desescapar(v.obs)
    };
  }

  function decodificar(texto) {
    var bruto = String(texto || '').trim();
    var d = lerNovo(bruto) || lerAntigo(bruto);
    if (!d) throw new Error('Não achei um código DN1 nesse texto.');
    if (!d.svc) throw new Error('O código não diz qual serviço.');
    return d;
  }

  O._decodificar = decodificar;

  /* ---------------- ações ---------------- */
  App.on('pb-salvar', async function (el) {
    try { S.assertCan('org.manage'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var link = (document.querySelector('[data-pb="link"]') || {}).value || '';
    var tag = (document.querySelector('[data-pb="infiniteTag"]') || {}).value || '';
    link = link.trim(); tag = Publico.limparTag(tag);
    if (link && !/^https:\/\//.test(link)) return UI.toast('O link do cliente precisa começar com https://', 'bad');
    el.disabled = true;
    try {
      var org = JSON.parse(JSON.stringify(S.state.org || {}));
      org.settings = org.settings || {};
      org.settings.publicLink = link;
      org.settings.infiniteTag = tag;
      await S.saveOrg(org);
      UI.toast('Salvo. Para o cliente ver, o arquivo de preços precisa ser republicado.', 'ok', 6000);
      App.render();
    } catch (err) {
      UI.toast((err && err.message) || 'Falha ao salvar.', 'bad');
      el.disabled = false;
    }
  });

  App.on('pb-copiar', function (el) {
    var t = el.getAttribute('data-link');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t).then(function () { UI.toast('Link copiado.', 'ok'); },
        function () { UI.toast('Não consegui copiar. Selecione o campo e copie à mão.', 'bad'); });
    } else UI.toast('Este navegador não deixa copiar daqui.', 'bad');
  });

  App.on('pb-importar', async function (el) {
    try { S.assertCan('quote.create'); } catch (e) { return UI.toast(e.message, 'bad'); }
    var campo = document.querySelector('[data-pb-cod]');
    var dados;
    try { dados = decodificar(campo ? campo.value : ''); }
    catch (err) { return UI.toast(err.message, 'bad', 8000); }

    var regra = S.activeRule();
    if (!regra) return UI.toast('Sem tabela de preços ativa.', 'bad');
    var servico = S.productById(dados.svc);
    if (!servico) return UI.toast('O serviço desse pedido não existe mais no seu catálogo.', 'bad', 8000);

    var cfg = {};
    if ((servico.basis || 'fixed') === 'area') {
      cfg.modelId = dados.mod;
      cfg.widthMm = dados.larg; cfg.heightMm = dados.alt;
      if (!regra.models[cfg.modelId]) return UI.toast('O material desse pedido não existe mais na tabela.', 'bad', 8000);
    }
    var qtd = Number.isInteger(dados.qtd) && dados.qtd > 0 ? dados.qtd : 1;

    /* recalcula com a tabela VIVA: o número do cliente é referência, não verdade */
    var preco = Pricing.price({ service: servico, rule: regra, config: cfg, quantity: qtd });
    if (preco.errors.length) {
      return UI.toast('Não consegui precificar: ' + preco.errors[0].message, 'bad', 8000);
    }

    var nome = (dados.nome || '').trim() || 'Cliente do orçamentador';
    var fone = (dados.fone || '').trim();
    var diferente = Number.isInteger(dados.total) && Number.isInteger(preco.priceTotalCents);

    var ok = await UI.confirm({
      title: 'Montar orçamento para ' + nome + '?',
      message: servico.name + (cfg.modelId && regra.models[cfg.modelId] ? ' · ' + regra.models[cfg.modelId].name : '')
        + (cfg.widthMm ? ' · ' + C.cmText(cfg.widthMm) + ' x ' + C.cmText(cfg.heightMm) : '')
        + (qtd > 1 ? ' · ' + qtd + ' peças' : ''),
      detail: diferente
        ? 'O cliente viu ' + D.formatBRL(dados.total) + ' no orçamentador. Com a sua tabela de hoje o item sai por '
          + D.formatBRL(preco.priceTotalCents) + ' (sem deslocamento e visita, que entram no orçamento). '
          + 'Confira antes de mandar para ele.'
        : 'O valor será calculado pela sua tabela de hoje.',
      confirmLabel: 'Montar'
    });
    if (!ok) return;

    /* Telefone igual identifica a pessoa. Nome igual, não: dois "João Silva"
     * diferentes virariam um cadastro só e o histórico se misturaria. Com
     * só o nome batendo, quem decide é o proprietário. (Auditoria I-03) */
    var foneDig = D.onlyDigits(fone);
    var cliente = null;
    if (foneDig.length >= 10) {
      cliente = S.state.customers.filter(function (c) { return D.onlyDigits(c.phone || '') === foneDig; })[0] || null;
    }
    if (!cliente) {
      var homonimo = S.state.customers.filter(function (c) {
        return (c.name || '').trim().toLowerCase() === nome.toLowerCase();
      })[0];
      if (homonimo) {
        var usar = await UI.confirm({
          title: 'Já existe um cliente "' + homonimo.name + '"',
          message: 'É a mesma pessoa?',
          detail: 'Cadastrado' + (homonimo.phone ? ' com o telefone ' + D.formatPhone(homonimo.phone) : ' sem telefone')
            + '. O pedido chegou ' + (fone ? 'com o telefone ' + D.formatPhone(fone) : 'sem telefone') + '. '
            + 'Se não tiver certeza, crie um cadastro novo: juntar pessoas diferentes mistura o histórico.',
          confirmLabel: 'É a mesma pessoa', cancelLabel: 'Criar cadastro novo'
        });
        if (usar) cliente = homonimo;
      }
    }

    el.disabled = true;
    try {
      if (!cliente) {
        cliente = { id: S.newId('c'), name: nome, kind: 'pf', phone: fone, notes: 'Veio pelo orçamentador do site.' };
        await S.saveEntity('customer', cliente, true);
      }

      var item = C.buildItem(servico, regra, cfg, qtd, preco, null, 0, null);
      var q = await C.addItemToQuote(item, true);
      q.customerId = cliente.id;
      if (dados.zona) q.travelZoneId = dados.zona;
      var obs = [];
      obs.push('Pedido montado pelo cliente no orçamentador.');
      if (dados.data) obs.push('Data pretendida pelo cliente: ' + UI.dateBR(dados.data) + '.');
      if (dados.obs) obs.push('Observação do cliente: ' + dados.obs);
      if (diferente && dados.total !== null) obs.push('Valor que o cliente viu na hora: ' + D.formatBRL(dados.total) + '.');
      q.notes = obs.join(' ');
      C.recalcTotals(q);
      await S.saveEntity('quote', q, false);
      await S.audit('quote.import', 'quote', q.id, 'Pedido importado do orçamentador para ' + nome);
      UI.toast('Orçamento ' + q.number + ' montado para ' + nome + '.', 'ok', 6000);
      App.go('quotes', q.id);
      App.render();
    } catch (err) {
      UI.toast((err && err.message) || 'Falha ao montar o orçamento.', 'bad', 8000);
      el.disabled = false;
    }
  });
})();
