/* =====================================================================
 * ORÇAMENTADOR DO CLIENTE
 *
 * Roda para quem abre o link SEM conta na Claude. Nesse modo o banco da
 * plataforma devolve nulo, então aqui não existe banco: a tabela de
 * preços vem do arquivo precos-publicos.json, que carrega só preço de
 * venda — custo, margem e imposto nunca saem do gestor.
 *
 * O cálculo usa o MESMO motor do gestor (Pricing.price). Não existe uma
 * segunda conta escrita à mão: o número que o cliente vê é o número que
 * o gestor calcula, ou os dois estão errados juntos.
 * ===================================================================== */
(function () {
  'use strict';
  var h = UI.html, icon = UI.icon;

  var TAB = null;          // tabela pública carregada
  var ERRO = null;         // falha de carga
  var REGRA = null;        // tabela no formato que o motor entende

  var est = {
    passo: 1, servicoId: null, modeloId: null,
    larguraCm: '', alturaCm: '', qtd: 1,
    zonaId: null, data: '', nome: '', fone: '', obs: '',
    visita: false,   // visita técnica opcional, pedida pelo cliente
    enviado: false
  };

  var PASSOS = ['Serviço', 'Medidas', 'Material', 'Local e data', 'Resumo', 'Enviar'];

  /* ---------------------------------------------------------------- */
  /* carga                                                            */
  /* ---------------------------------------------------------------- */
  async function carregar() {
    try {
      var r = await fetch('precos-publicos.json', { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var t = await r.json();
      if (!t || t.format !== 'dn-precos-publicos') throw new Error('arquivo de preços em formato desconhecido');
      if (!t.services || !t.services.length) throw new Error('nenhum serviço disponível');
      TAB = t;
      REGRA = regraPublica(t);
    } catch (e) {
      ERRO = (e && e.message) || 'falha ao carregar os preços';
    }
  }

  /* A tabela pública no formato do motor. Custo zero em tudo: o motor
   * então não calcula margem, que é exatamente o que se quer aqui. */
  function regraPublica(t) {
    var models = {}, zones = {};
    Object.keys(t.models).forEach(function (k) {
      models[k] = {
        id: k, name: t.models[k].name, note: t.models[k].note || '',
        priceM2Cents: t.models[k].priceM2Cents, costM2Cents: 0
      };
    });
    (t.travel.zones || []).forEach(function (z) {
      zones[z.id] = { id: z.id, name: z.name, valueCents: z.valueCents };
    });
    return {
      id: t.ruleId, version: t.ruleVersion, label: t.ruleLabel, status: 'active', validated: true,
      models: models, quantityBreaks: [],
      rounding: t.policy.rounding, policy: { minMarginBps: 0, minOrderCents: 0 },
      taxes: { bps: 0 }, fees: { bps: 0 },
      travel: { defaultMode: t.travel.defaultMode, zones: zones },
      visit: { valueCents: t.visit.valueCents, deductible: !!t.visit.deductible }
    };
  }

  /* ---------------------------------------------------------------- */
  /* estado derivado                                                   */
  /* ---------------------------------------------------------------- */
  function servico() {
    if (!TAB || !est.servicoId) return null;
    for (var i = 0; i < TAB.services.length; i++) if (TAB.services[i].id === est.servicoId) return TAB.services[i];
    return null;
  }

  function materiais() {
    var s = servico();
    if (!s || s.basis !== 'area') return [];
    return s.allowedModels.map(function (id) { return TAB.models[id]; }).filter(Boolean);
  }

  function zona() {
    if (!TAB || !est.zonaId) return null;
    for (var i = 0; i < TAB.travel.zones.length; i++) if (TAB.travel.zones[i].id === est.zonaId) return TAB.travel.zones[i];
    return null;
  }

  function cmParaMm(v) {
    var n = parseFloat(String(v).replace(',', '.'));
    if (!isFinite(n) || n <= 0) return 0;
    return Math.round(n * 10);
  }

  function precoMinimoDias() {
    var s = servico();
    var dias = s && Number.isInteger(s.leadTimeDays) ? s.leadTimeDays : (TAB ? TAB.policy.minLeadDays : 3);
    return dias < 1 ? 1 : dias;
  }

  /* toISOString devolve a data em UTC: depois das 21h em São Paulo isso
   * já é o dia seguinte, e o prazo mínimo saltava um dia. Componentes
   * locais, que é o calendário que o cliente está olhando. */
  function dataMinima() {
    var d = new Date();
    d.setDate(d.getDate() + precoMinimoDias());
    return UI.isoLocal(d);
  }

  /* ---------------------------------------------------------------- */
  /* cálculo — motor do gestor, sem segunda conta                      */
  /* ---------------------------------------------------------------- */
  function calcular() {
    var s = servico();
    if (!s || !REGRA) return null;
    var cfg = {};
    if (s.basis === 'area') {
      cfg.modelId = est.modeloId;
      cfg.widthMm = cmParaMm(est.larguraCm);
      cfg.heightMm = cmParaMm(est.alturaCm);
    }
    var qtd = parseInt(est.qtd, 10);
    if (!Number.isInteger(qtd) || qtd < 1) qtd = 1;

    var p = Pricing.price({ service: s, rule: REGRA, config: cfg, quantity: qtd });
    if (!p || p.errors.length || p.priceTotalCents === null) return p;

    /* Mesmo modo de cobrança do gestor (Auditoria I-04): "não cobrar" não
     * soma nem mostra; "embutir" soma no total sem linha própria (o valor
     * aparece dentro do serviço); "à parte" soma e mostra a linha. */
    var z = zona();
    var modo = (TAB.travel && TAB.travel.defaultMode) || 'separate';
    var desloc = 0, deslocCombinar = false;
    if (z && modo !== 'none') {
      if (z.definido) desloc = z.valueCents; else deslocCombinar = true;
    }
    /* A visita abatida volta no fechamento: somá-la ao total faria o
     * cliente ver R$ 30 a mais do que o serviço custa de verdade. Ela
     * vira recado, não linha de conta. Visita NÃO abatida é cobrança
     * de verdade e entra no total. */
    var comVisita = comVisitaPara(s);
    var visita = comVisita ? TAB.visit.valueCents : 0;
    var visitaAbatida = comVisita && TAB.visit.deductible;

    p.deslocamentoCents = desloc;
    p.deslocamentoCombinar = deslocCombinar;
    p.deslocamentoVisivel = modo === 'separate';
    /* valor do serviço como o cliente lê: com o deslocamento embutido */
    p.servicoExibidoCents = p.priceTotalCents + (modo === 'embedded' ? desloc : 0);
    p.visitaCents = visita;
    p.visitaAbatida = visitaAbatida;
    p.totalGeralCents = p.priceTotalCents + desloc + (visitaAbatida ? 0 : visita);
    p.comVisita = comVisita;
    p.estimativa = comVisita || deslocCombinar;
    p.fechado = !comVisita && !deslocCombinar && s.basis === 'fixed';
    return p;
  }

  /* Visita técnica (decisão do proprietário, 2026-12-06): opcional,
   * combinada com o cliente e cobrada. Só é obrigatória se o serviço
   * estiver marcado assim no gestor. */
  function visitaOferecida() { return !!(TAB && TAB.visit && TAB.visit.valueCents > 0); }
  function comVisitaPara(s) { return !!s && (!!s.requiresVisit || (est.visita && visitaOferecida())); }
  function modoDesloc() { return (TAB && TAB.travel && TAB.travel.defaultMode) || 'separate'; }

  /* ---------------------------------------------------------------- */
  /* código do pedido — o gestor reconstrói o orçamento a partir dele   */
  /* ---------------------------------------------------------------- */
  /* O código viaja dentro de uma mensagem de WhatsApp que o cliente manda
   * para uma pessoa. Base64 de JSON dava 280 caracteres de letra
   * embaralhada e parecia spam. Campos separados por barra, na ordem,
   * dão cerca de um terço disso e ainda dá para ler a olho. */
  var SEP = '|';
  var ORDEM = ['svc', 'mod', 'larg', 'alt', 'qtd', 'zona', 'data', 'total', 'tab', 'nome', 'fone', 'obs'];

  function escapar(t) {
    return String(t == null ? '' : t)
      .replace(/%/g, '%25').replace(/\|/g, '%7C')
      .replace(/[\r\n]+/g, ' ').trim();
  }

  function somaVerificacao(s) {
    var hh = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) {
      hh ^= s.charCodeAt(i);
      hh = (hh + ((hh << 1) + (hh << 4) + (hh << 7) + (hh << 8) + (hh << 24))) >>> 0;
    }
    return ('0000000' + hh.toString(16)).slice(-8);
  }

  function codigo() {
    var p = calcular();
    var campos = {
      svc: est.servicoId || '',
      mod: est.modeloId || '',
      larg: cmParaMm(est.larguraCm) || '',
      alt: cmParaMm(est.alturaCm) || '',
      qtd: parseInt(est.qtd, 10) || 1,
      zona: est.zonaId || '',
      data: est.data || '',
      total: p && p.totalGeralCents != null ? p.totalGeralCents : '',
      tab: TAB ? TAB.fingerprint : '',
      nome: escapar(est.nome).slice(0, 60),
      fone: D.onlyDigits(est.fone).slice(0, 13),
      obs: escapar(est.obs).slice(0, 120)
    };
    var valores = ORDEM.map(function (k) { return campos[k]; });
    /* campo extra só quando o cliente pede a visita: o código sem visita
     * continua no formato de 12 campos que todo gestor já lê */
    if (est.visita && visitaOferecida()) valores.push('1');
    var corpo = valores.join(SEP);
    return 'DN1' + SEP + corpo + SEP + somaVerificacao(corpo);
  }

  function textoWhats() {
    var s = servico(), p = calcular(), z = zona();
    var mat = est.modeloId && TAB.models[est.modeloId] ? TAB.models[est.modeloId].name : null;
    var L = [];
    L.push('Olá! Montei meu pedido no orçamentador da ' + TAB.org.name + '.');
    L.push('');
    L.push('Serviço: ' + (s ? s.name : '—'));
    if (mat) L.push('Material: ' + mat);
    if (s && s.basis === 'area') L.push('Medida: ' + est.larguraCm + ' x ' + est.alturaCm + ' cm');
    if (parseInt(est.qtd, 10) > 1) L.push('Quantidade: ' + est.qtd);
    if (z) L.push('Região: ' + z.name);
    if (est.data) L.push('Data pretendida: ' + UI.dateBR(est.data));
    if (est.obs) L.push('Observação: ' + est.obs);
    if (p && p.comVisita) L.push('Visita técnica: sim' + (p.visitaCents ? ' (' + D.formatBRL(p.visitaCents) + (p.visitaAbatida ? ', abatida do serviço' : '') + ')' : ''));
    L.push('');
    if (p && p.totalGeralCents != null) {
      L.push((p.estimativa ? 'Valor estimado: ' : 'Valor: ') + D.formatBRL(p.totalGeralCents));
      if (p.estimativa) L.push('(sujeito à conferência da medida no local)');
    }
    L.push('');
    L.push('Meu nome: ' + (est.nome || '—'));
    if (est.fone) L.push('Meu WhatsApp: ' + est.fone);
    L.push('');
    L.push('Código do pedido (cole no sistema):');
    L.push(codigo());
    return L.join('\n');
  }

  function linkWhats() {
    return 'https://wa.me/' + TAB.org.whatsapp + '?text=' + encodeURIComponent(textoWhats());
  }

  /* ---------------------------------------------------------------- */
  /* navegação entre passos                                            */
  /* ---------------------------------------------------------------- */
  function temMedidas() { var s = servico(); return !!s && s.basis === 'area'; }
  function temMaterial() { return materiais().length > 1; }

  function passosValidos() {
    var p = [1];
    if (temMedidas()) p.push(2);
    if (temMaterial()) p.push(3);
    p.push(4, 5, 6);
    return p;
  }

  function irPara(n) {
    var vs = passosValidos();
    if (vs.indexOf(n) === -1) {
      // pula o passo que não se aplica a este serviço
      for (var i = 0; i < vs.length; i++) if (vs[i] > n) { n = vs[i]; break; }
    }
    est.passo = n;
    window.scrollTo(0, 0);
    render();
    atualizarAoVivo();
  }

  function proximo() {
    var vs = passosValidos(), i = vs.indexOf(est.passo);
    irPara(i >= 0 && i < vs.length - 1 ? vs[i + 1] : est.passo);
  }

  function anterior() {
    var vs = passosValidos(), i = vs.indexOf(est.passo);
    irPara(i > 0 ? vs[i - 1] : 1);
  }

  function podeAvancar() {
    var s = servico();
    if (est.passo === 1) return !!s;
    if (est.passo === 2) return cmParaMm(est.larguraCm) > 0 && cmParaMm(est.alturaCm) > 0;
    if (est.passo === 3) return !!est.modeloId;
    if (est.passo === 4) return !!est.zonaId && !!est.data;
    if (est.passo === 5) return true;
    return false;
  }

  window.Cliente = {
    carregar: carregar, render: render,
    _est: est, _calcular: calcular, _codigo: codigo, _textoWhats: textoWhats,
    _carregada: function () { return !!TAB; }, _erro: function () { return ERRO; },
    _tab: function () { return TAB; }
  };

  /* ---------------------------------------------------------------- */
  /* telas                                                             */
  /* ---------------------------------------------------------------- */
  function render() {
    var raiz = document.getElementById('app') || document.body;
    raiz.innerHTML = UI.render(tela());
    var foco = raiz.querySelector('[data-foco]');
    if (foco) try { foco.focus({ preventScroll: true }); } catch (e) { /* sem foco, sem problema */ }
  }

  function cabecalho() {
    var vs = passosValidos(), i = vs.indexOf(est.passo);
    var pct = Math.round(((i + 1) / vs.length) * 100);
    /* Quantos passos existem só se sabe depois de escolher o serviço: um
     * de preço fechado não pede medida. Anunciar "4 passos" e virar
     * "5 passos" na tela seguinte parece defeito, então antes da escolha
     * o total não é anunciado. */
    var sabeTotal = !!est.servicoId;
    return h`<header class="cli-top">
      <div class="cli-top-in">
        <img src="assets/simbolo.webp" alt="" class="cli-logo">
        <div class="cli-top-t">
          <b>${TAB ? TAB.org.name : 'Orçamento'}</b>
          <small>Orçamento na hora, sem compromisso</small>
        </div>
      </div>
      <div class="cli-barra"><i style="width:${pct}%"></i></div>
      <div class="cli-passo">Passo ${i + 1}${sabeTotal ? ' de ' + vs.length : ''} · ${PASSOS[est.passo - 1]}</div>
    </header>`;
  }

  /* O valor corrente vive DENTRO da barra de baixo. Como balão flutuante
   * ele cobria os botões em tela de celular. */
  function rodape(rotuloAvancar, semAvancar) {
    var vs = passosValidos(), i = vs.indexOf(est.passo);
    var p = calcular();
    var mostraValor = p && p.priceTotalCents !== null && est.passo >= 2 && est.passo < 5;
    return h`<div class="cli-rodape">
      <div class="cli-rod-v" ${mostraValor ? '' : 'hidden'}>
        <span>${p && p.estimativa ? 'Estimativa' : 'Valor'}</span>
        <b>${mostraValor ? D.formatBRL(p.totalGeralCents != null ? p.totalGeralCents : p.priceTotalCents) : ''}</b>
      </div>
      <div class="cli-rod-b">
        ${i > 0 ? h`<button class="cli-btn cli-btn-s" data-cli="voltar">Voltar</button>` : ''}
        ${semAvancar ? '' : h`<button class="cli-btn cli-btn-p" data-cli="proximo" ${podeAvancar() ? '' : 'disabled'}>
          ${rotuloAvancar || 'Continuar'}</button>`}
      </div>
    </div>`;
  }

  function tela() {
    if (ERRO) {
      return h`<div class="cli-wrap"><div class="cli-corpo">
        <div class="cli-erro">
          <h2>Não consegui carregar os preços</h2>
          <p>Isso é problema nosso, não seu. Chame no WhatsApp que a gente monta seu orçamento na hora.</p>
          <p class="cli-tec">Detalhe técnico: ${ERRO}</p>
        </div>
      </div></div>`;
    }
    if (!TAB) {
      return h`<div class="cli-wrap"><div class="cli-corpo" style="text-align:center;padding-top:60px">
        <span class="spin"></span><p class="cli-sub">Carregando…</p></div></div>`;
    }
    return h`<div class="cli-wrap">
      ${cabecalho()}
      <div class="cli-corpo">
        ${est.passo === 1 ? p1() : ''}
        ${est.passo === 2 ? p2() : ''}
        ${est.passo === 3 ? p3() : ''}
        ${est.passo === 4 ? p4() : ''}
        ${est.passo === 5 ? p5() : ''}
        ${est.passo === 6 ? p6() : ''}
      </div>
      <div class="cli-saida">
        <a href="#gestor" onclick="setTimeout(function(){location.reload()},0)">Sou da equipe ${TAB.org.name}</a>
      </div>
    </div>`;
  }

  /* passo 1 — serviço */
  function p1() {
    return h`<h1 class="cli-h1">O que você precisa?</h1>
      <p class="cli-sub">Escolha o serviço. Dá para mudar depois.</p>
      <div class="cli-opts">
        ${TAB.services.map(function (s) {
          var sel = est.servicoId === s.id;
          var preco = s.basis === 'fixed'
            ? D.formatBRL(s.priceCents) + ' · preço fechado'
            : 'material a partir de ' + D.formatBRL(menorM2(s)) + '/m²'
              + (s.priceCents > 0 ? ' + ' + D.formatBRL(s.priceCents) + ' de instalação' : '');
          return h`<button class="cli-opt ${sel ? 'sel' : ''}" data-cli="servico" data-id="${s.id}">
            <div class="cli-opt-t">${s.name}</div>
            ${s.description ? h`<div class="cli-opt-d">${s.description}</div>` : ''}
            <div class="cli-opt-p">${preco}</div>
          </button>`;
        })}
      </div>
      ${rodape()}`;
  }

  function menorM2(s) {
    var menor = null;
    s.allowedModels.forEach(function (id) {
      var m = TAB.models[id];
      if (m && (menor === null || m.priceM2Cents < menor)) menor = m.priceM2Cents;
    });
    return menor || 0;
  }

  /* passo 2 — medidas */
  function p2() {
    var mm = cmParaMm(est.larguraCm) * cmParaMm(est.alturaCm);
    return h`<h1 class="cli-h1">Qual o tamanho?</h1>
      <p class="cli-sub">Meça o espaço onde o adesivo vai. Em centímetros. Se não tiver certeza,
        coloque o mais próximo que conseguir — a medida final a gente confere no local.</p>
      <div class="cli-med">
        <label>Largura
          <div class="cli-inp"><input type="number" inputmode="decimal" min="1" step="1"
            value="${est.larguraCm}" data-cli-campo="larguraCm" data-foco placeholder="0"><span>cm</span></div>
        </label>
        <label>Altura
          <div class="cli-inp"><input type="number" inputmode="decimal" min="1" step="1"
            value="${est.alturaCm}" data-cli-campo="alturaCm" placeholder="0"><span>cm</span></div>
        </label>
      </div>
      <div class="cli-area" ${mm > 0 ? '' : 'hidden'}>Área: <b>${mm > 0 ? D.mm2ToM2Text(mm) : ''}</b></div>
      <label class="cli-qtd">Quantas peças iguais?
        <div class="cli-inp"><input type="number" inputmode="numeric" min="1" step="1"
          value="${est.qtd}" data-cli-campo="qtd"></div>
      </label>
      ${rodape()}`;
  }

  /* passo 3 — material */
  function p3() {
    return h`<h1 class="cli-h1">Qual material?</h1>
      <p class="cli-sub">Cada um tem um acabamento e um preço.</p>
      <div class="cli-opts">
        ${materiais().map(function (m) {
          return h`<button class="cli-opt ${est.modeloId === m.id ? 'sel' : ''}" data-cli="material" data-id="${m.id}">
            <div class="cli-opt-t">${m.name}</div>
            ${m.note ? h`<div class="cli-opt-d">${m.note}</div>` : ''}
            <div class="cli-opt-p">${D.formatBRL(m.priceM2Cents)} por m²</div>
          </button>`;
        })}
      </div>
      ${rodape()}`;
  }

  /* passo 4 — local e data */
  function p4() {
    var dias = precoMinimoDias();
    var embutido = modoDesloc() !== 'separate';
    var s = servico();
    var obrig = !!(s && s.requiresVisit);
    var vOn = obrig || est.visita;
    return h`<h1 class="cli-h1">Onde e quando?</h1>
      <p class="cli-sub">${embutido ? 'A região serve para planejar a ida até você.' : 'A região define o deslocamento.'}
        A data mais próxima é daqui a ${dias} dias, que é o tempo de produzir o seu adesivo.</p>
      <div class="cli-campo">
        <label for="cli-zona">Região da instalação</label>
        <select id="cli-zona" data-cli-campo="zonaId">
          <option value="">Escolha a região</option>
          ${TAB.travel.zones.map(function (z) {
            return h`<option value="${z.id}" ${est.zonaId === z.id ? 'selected' : ''}>
              ${z.name}${!z.definido ? ' — a combinar' : embutido ? '' : ' — ' + D.formatBRL(z.valueCents)}</option>`;
          })}
        </select>
      </div>
      <div class="cli-campo">
        <label for="cli-data">Data pretendida para a instalação</label>
        <input type="date" id="cli-data" min="${dataMinima()}" value="${est.data}" data-cli-campo="data">
      </div>
      ${visitaOferecida() || obrig ? h`<div class="cli-campo">
        <button type="button" class="cli-opt ${vOn ? 'sel' : ''}" data-cli="visita" aria-pressed="${vOn ? 'true' : 'false'}"
          ${obrig ? UI.raw('aria-disabled="true"') : ''}>
          <div class="cli-opt-t">${vOn ? '✓ ' : ''}Quero uma visita técnica antes</div>
          <div class="cli-opt-d">${obrig ? 'Este serviço precisa da visita para conferir a medida e a superfície.'
            : 'Opcional. A gente vai até o local conferir a medida e a superfície e combina o dia com você.'}</div>
          ${TAB.visit.valueCents > 0 ? h`<div class="cli-opt-p">${D.formatBRL(TAB.visit.valueCents) + (TAB.visit.deductible ? ', abatida do serviço quando você fechar' : ', cobrada à parte')}</div>` : ''}
        </button>
      </div>` : ''}
      <div class="cli-campo">
        <label for="cli-obs">Quer contar algo sobre o serviço? (opcional)</label>
        <textarea id="cli-obs" rows="3" data-cli-campo="obs"
          placeholder="Ex.: é vitrine de loja, fica no 2º andar, tem adesivo velho para tirar">${est.obs}</textarea>
      </div>
      ${rodape('Ver o valor')}`;
  }

  /* Detalhe curto da linha única: o que o cliente precisa conferir é a
   * medida e o que está incluso, não a aritmética do arredondamento. */
  function detalheItem(s, p) {
    var partes = [];
    if (s.basis === 'area' && p.areaMm2Total) partes.push(D.mm2ToM2Text(p.areaMm2Total));
    var qtd = parseInt(est.qtd, 10) || 1;
    if (qtd > 1) partes.push(qtd + ' peças');
    partes.push(s.basis === 'area' && s.priceCents > 0 ? 'material e instalação'
      : s.basis === 'area' ? 'material aplicado' : 'tudo incluso');
    return partes.join(' · ');
  }

  /* passo 5 — resumo */
  function p5() {
    var s = servico(), p = calcular(), z = zona();
    if (!p || p.priceTotalCents === null) {
      return h`<h1 class="cli-h1">Faltou alguma coisa</h1>
        <p class="cli-sub">Não consegui calcular com o que foi preenchido.</p>
        ${rodape()}`;
    }
    return h`<h1 class="cli-h1">${p.estimativa ? 'Seu orçamento estimado' : 'Seu orçamento'}</h1>
      ${p.estimativa ? h`<div class="cli-nota">
        <b>Isto é uma estimativa.</b> ${p.comVisita
          ? (s.requiresVisit ? 'Este serviço precisa de visita técnica para conferir a medida e a superfície.' : 'Você pediu a visita técnica para conferir a medida e a superfície.') + ' O valor final sai depois dessa visita.'
          : 'O deslocamento da sua região ainda é a combinar.'}
      </div>` : ''}

      <div class="cli-conta">
        <div class="cli-linha">
          <div><span>${s.name}</span><small>${detalheItem(s, p)}</small></div>
          <b>${D.formatBRL(p.servicoExibidoCents)}</b></div>
        ${z && p.deslocamentoCents > 0 && p.deslocamentoVisivel ? h`<div class="cli-linha">
          <div><span>Deslocamento</span><small>${z.name}</small></div>
          <b>${D.formatBRL(p.deslocamentoCents)}</b></div>` : ''}
        ${p.deslocamentoCombinar ? h`<div class="cli-linha">
          <div><span>Deslocamento</span><small>${z ? z.name : ''}</small></div>
          <b>a combinar</b></div>` : ''}
        ${p.visitaCents > 0 && !p.visitaAbatida ? h`<div class="cli-linha">
          <div><span>Visita técnica</span></div>
          <b>${D.formatBRL(p.visitaCents)}</b></div>` : ''}
        <div class="cli-linha cli-total">
          <div><span>${p.estimativa ? 'Total estimado' : 'Total'}</span></div>
          <b>${D.formatBRL(p.totalGeralCents)}</b></div>
      </div>

      ${p.visitaCents > 0 && p.visitaAbatida ? h`<p class="cli-val">
        A visita técnica custa ${D.formatBRL(p.visitaCents)} e é <b>abatida do serviço</b> quando você fechar.
        Por isso ela não está somada acima.</p>` : ''}

      <div class="cli-resumo">
        <div><span>Serviço</span><b>${s.name}</b></div>
        ${est.modeloId && TAB.models[est.modeloId] && TAB.models[est.modeloId].name !== s.name
          ? h`<div><span>Material</span><b>${TAB.models[est.modeloId].name}</b></div>` : ''}
        ${s.basis === 'area' ? h`<div><span>Medida</span><b>${est.larguraCm} x ${est.alturaCm} cm</b></div>` : ''}
        ${parseInt(est.qtd, 10) > 1 ? h`<div><span>Quantidade</span><b>${est.qtd} peças</b></div>` : ''}
        ${est.data ? h`<div><span>Data pretendida</span><b>${UI.dateBR(est.data)}</b></div>` : ''}
      </div>

      ${s.requiresArtwork ? h`<div class="cli-nota cli-nota-i">
        <b>A arte.</b> Você manda a arte pelo WhatsApp junto com o pedido, no passo seguinte.
        Aceita PDF, PNG, JPG ou o arquivo aberto do seu designer.
      </div>` : ''}

      <p class="cli-val">Validade deste orçamento: ${TAB.policy.validityDays} dias.</p>
      ${rodape('Enviar meu pedido')}`;
  }

  /* passo 6 — dados e envio */
  function p6() {
    var p = calcular();
    var total = p && p.totalGeralCents != null ? p.totalGeralCents : 0;
    /* Arredonda para CIMA, como a trava de produção (workflow.js): pagando
     * exatamente o sinal mostrado, a produção libera (Auditoria M-01). */
    var sinal = total ? D.ceilDiv(total * TAB.policy.depositBps, 10000) : 0;
    /* o valor vai dentro do endereço: o cliente não digita nada */
    var linkSinal = Publico.linkPagamento(TAB.infiniteTag, sinal);
    var linkTotal = Publico.linkPagamento(TAB.infiniteTag, total);
    var temPag = !!(linkSinal || linkTotal);
    var pronto = (est.nome || '').trim().length >= 2;

    return h`<h1 class="cli-h1">Quase lá</h1>
      <p class="cli-sub">Só preciso saber quem é você. O pedido vai pelo WhatsApp já montado,
        com tudo que você escolheu.</p>

      <div class="cli-campo">
        <label for="cli-nome">Seu nome</label>
        <input type="text" id="cli-nome" value="${est.nome}" data-cli-campo="nome" data-foco
          autocomplete="name" placeholder="Como posso te chamar">
      </div>
      <div class="cli-campo">
        <label for="cli-fone">Seu WhatsApp (opcional)</label>
        <input type="tel" id="cli-fone" value="${est.fone}" data-cli-campo="fone"
          autocomplete="tel" inputmode="tel" placeholder="(11) 90000-0000">
      </div>

      <a class="cli-btn cli-btn-p cli-blk ${pronto ? '' : 'off'}" data-cli-enviar
        ${pronto ? UI.raw('href="' + UI.esc(linkWhats()) + '"') : ''}
        target="_blank" rel="noopener">Enviar pedido pelo WhatsApp</a>

      <button class="cli-btn cli-btn-s cli-blk" data-cli="copiar" style="margin-top:10px">Copiar o pedido em texto</button>

      ${p && p.fechado && temPag ? h`
        <div class="cli-pag">
          <h2>Quer já deixar pago?</h2>
          <p>O valor está fechado neste serviço. Pagando o sinal, sua data fica reservada.
            Pix ou cartão em até 12x.</p>
          ${linkSinal ? h`<a class="cli-btn cli-btn-p cli-blk" href="${linkSinal}" target="_blank" rel="noopener">
            Pagar sinal de ${D.formatBRL(sinal)}</a>` : ''}
          ${linkTotal ? h`<a class="cli-btn cli-btn-s cli-blk" href="${linkTotal}" target="_blank" rel="noopener"
            style="margin-top:8px">Pagar o total de ${D.formatBRL(total)}</a>` : ''}
          <p class="cli-tec">O valor já vai preenchido. Depois de pagar, mande o pedido pelo WhatsApp
            também — é assim que a gente reserva a sua data.</p>
        </div>` : ''}

      ${p && !p.fechado ? h`<div class="cli-nota">
        <b>Pagamento depois da confirmação.</b> Como o valor ainda depende
        ${p.comVisita ? 'da visita técnica' : p.deslocamentoCombinar ? 'do deslocamento a combinar' : 'da conferência da medida'},
        a cobrança vem quando o valor estiver fechado. ${TAB.policy.paymentNote}
      </div>` : ''}

      ${rodape(null, true)}`;
  }

  /* ---------------------------------------------------------------- */
  /* eventos                                                           */
  /* ---------------------------------------------------------------- */
  document.addEventListener('click', function (ev) {
    var envio = ev.target.closest && ev.target.closest('[data-cli-enviar]');
    if (envio && envio.classList.contains('off')) {
      ev.preventDefault();
      UI.toast('Escreva seu nome para eu saber com quem falo.', 'bad');
      var campo = document.getElementById('cli-nome');
      if (campo) campo.focus();
      return;
    }
    var el = ev.target.closest && ev.target.closest('[data-cli]');
    if (!el || !TAB) return;
    var acao = el.getAttribute('data-cli');
    if (el.hasAttribute('data-cli-enviar')) return;
    if (acao === 'servico') {
      est.servicoId = el.getAttribute('data-id');
      var ms = materiais();
      est.modeloId = ms.length === 1 ? ms[0].id : (ms.some(function (m) { return m.id === est.modeloId; }) ? est.modeloId : null);
      render();
    } else if (acao === 'material') {
      est.modeloId = el.getAttribute('data-id');
      render();
    } else if (acao === 'visita') {
      var sv = servico();
      if (sv && sv.requiresVisit) return;
      est.visita = !est.visita;
      render();
    } else if (acao === 'proximo') {
      proximo();
    } else if (acao === 'voltar') {
      anterior();
    } else if (acao === 'copiar') {
      var t = textoWhats();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(t).then(function () {
          el.textContent = 'Copiado';
          setTimeout(function () { el.textContent = 'Copiar o pedido em texto'; }, 2200);
        }, function () { el.textContent = 'Não consegui copiar'; });
      } else {
        el.textContent = 'Não consegui copiar';
      }
    }
  });

  document.addEventListener('input', function (ev) {
    var el = ev.target.closest && ev.target.closest('[data-cli-campo]');
    if (!el) return;
    est[el.getAttribute('data-cli-campo')] = el.value;
    atualizarAoVivo();
  });

  /* Repinta só o que depende do que foi digitado. Repintar a tela inteira
   * roubaria o cursor do campo no meio da digitação. */
  function atualizarAoVivo() {
    var p = calcular();

    var valor = document.querySelector('.cli-rod-v');
    if (valor) {
      var mostra = p && p.priceTotalCents !== null && est.passo >= 2 && est.passo < 5;
      valor.hidden = !mostra;
      if (mostra) {
        valor.innerHTML = UI.render(h`<span>${p.estimativa ? 'Estimativa' : 'Valor'}</span>
          <b>${D.formatBRL(p.totalGeralCents != null ? p.totalGeralCents : p.priceTotalCents)}</b>`);
      }
    }

    var area = document.querySelector('.cli-area');
    if (area) {
      var mm = cmParaMm(est.larguraCm) * cmParaMm(est.alturaCm);
      area.hidden = mm <= 0;
      if (mm > 0) area.innerHTML = UI.render(h`Área: <b>${D.mm2ToM2Text(mm)}</b>`);
    }

    var btn = document.querySelector('[data-cli="proximo"]');
    if (btn) btn.disabled = !podeAvancar();

    /* O botão de enviar precisa acordar na hora em que o nome é digitado.
     * Antes ele só despertava quando o campo perdia o foco, e o cliente
     * via um botão morto depois de preencher tudo. */
    var env = document.querySelector('[data-cli-enviar]');
    if (env) {
      var ok = (est.nome || '').trim().length >= 2;
      if (ok) { env.classList.remove('off'); env.setAttribute('href', linkWhats()); }
      else { env.classList.add('off'); env.removeAttribute('href'); }
    }
  }

  document.addEventListener('change', function (ev) {
    var el = ev.target.closest && ev.target.closest('[data-cli-campo]');
    if (!el) return;
    est[el.getAttribute('data-cli-campo')] = el.value;
    if (el.tagName === 'SELECT' || el.type === 'date') render();
  });
})();
