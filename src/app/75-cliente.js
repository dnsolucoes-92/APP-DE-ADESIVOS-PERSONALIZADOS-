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
    pagou: null,     // 'sinal' | 'total': o cliente abriu o link de pagamento
    pagouCents: 0,   // o valor do link que ele abriu (não o recalculado depois)
    enviado: false
  };

  var PASSOS = ['Serviço', 'Medidas', 'Material', 'Local e data', 'Seu preço'];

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
      /* o valor é o do link que o cliente abriu: se ele voltou e mudou a
       * medida depois, a mensagem não pode fingir que pagou o valor novo */
      if (est.pagou && est.pagouCents > 0) {
        L.push('Pagamento: abri o link para pagar o ' + est.pagou + ' (' + D.formatBRL(est.pagouCents) + '). Confira o recebimento.');
        if (p.totalGeralCents != null && est.pagou === 'total' && est.pagouCents !== p.totalGeralCents) L.push('(depois disso mudei o pedido: o total agora é ' + D.formatBRL(p.totalGeralCents) + ')');
      }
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

  /* Resumo, dados e pagamento ficam numa tela só (passo 5): eram duas, e
   * o cliente que já viu o preço não precisa de mais um "Continuar". */
  function passosValidos() {
    var p = [1];
    if (temMedidas()) p.push(2);
    if (temMaterial()) p.push(3);
    p.push(4, 5);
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
    return false;
  }

  window.Cliente = {
    carregar: carregar, render: render,
    _est: est, _calcular: calcular, _codigo: codigo, _textoWhats: textoWhats,
    _carregada: function () { return !!TAB; }, _erro: function () { return ERRO; },
    _tab: function () { return TAB; }
  };

  /* ---------------------------------------------------------------- */
  /* ilustrações                                                       */
  /* ---------------------------------------------------------------- */
  /* Desenhos próprios, em SVG dentro do código: nenhuma imagem de banco,
   * nenhum arquivo a mais para baixar, e funcionam sem internet boa. A
   * escolha é pela palavra no nome do serviço; o que não casa com nada
   * ganha o adesivo genérico. Fotos reais dos trabalhos são a evolução
   * natural (precisam de armazenamento de arquivos no servidor). */
  var ARTE = {
    carro: '<svg viewBox="0 0 96 64" aria-hidden="true"><rect x="0" y="0" width="96" height="64" rx="14" fill="#e0e7ff"/>'
      + '<path d="M14 42h68v-6c0-3-2-5-5-6l-9-2-8-9c-2-2-4-3-7-3H38c-3 0-5 1-7 3l-8 9-5 1c-3 1-4 3-4 6z" fill="#1d4ed8"/>'
      + '<path d="M33 27l6-7h9v7zM52 27v-7h4c2 0 3 1 4 2l5 5z" fill="#bfdbfe"/>'
      + '<path d="M52 21h4l7 6H52z" fill="#dc2626" opacity=".85"/>'
      + '<circle cx="28" cy="43" r="7" fill="#0b0f19"/><circle cx="28" cy="43" r="3" fill="#c7d2fe"/>'
      + '<circle cx="68" cy="43" r="7" fill="#0b0f19"/><circle cx="68" cy="43" r="3" fill="#c7d2fe"/></svg>',
    vitrine: '<svg viewBox="0 0 96 64" aria-hidden="true"><rect x="0" y="0" width="96" height="64" rx="14" fill="#fee2e2"/>'
      + '<rect x="14" y="12" width="68" height="8" rx="2" fill="#dc2626"/>'
      + '<rect x="16" y="20" width="64" height="34" fill="#fff"/>'
      + '<rect x="19" y="23" width="28" height="28" fill="#1d4ed8"/><rect x="49" y="23" width="28" height="28" fill="#93c5fd"/>'
      + '<g fill="#fff" opacity=".55"><circle cx="24" cy="28" r="1.4"/><circle cx="30" cy="28" r="1.4"/><circle cx="36" cy="28" r="1.4"/><circle cx="42" cy="28" r="1.4"/>'
      + '<circle cx="24" cy="34" r="1.4"/><circle cx="30" cy="34" r="1.4"/><circle cx="36" cy="34" r="1.4"/><circle cx="42" cy="34" r="1.4"/>'
      + '<circle cx="24" cy="40" r="1.4"/><circle cx="30" cy="40" r="1.4"/><circle cx="36" cy="40" r="1.4"/><circle cx="42" cy="40" r="1.4"/>'
      + '<circle cx="24" cy="46" r="1.4"/><circle cx="30" cy="46" r="1.4"/><circle cx="36" cy="46" r="1.4"/><circle cx="42" cy="46" r="1.4"/></g>'
      + '<rect x="14" y="54" width="68" height="3" rx="1.5" fill="#0b0f19"/></svg>',
    parede: '<svg viewBox="0 0 96 64" aria-hidden="true"><rect x="0" y="0" width="96" height="64" rx="14" fill="#fef3c7"/>'
      + '<rect x="12" y="10" width="44" height="44" rx="3" fill="#fff"/>'
      + '<path d="M12 22l11-8 11 8 11-8 11 8M12 36l11-8 11 8 11-8 11 8M12 50l11-8 11 8 11-8 11 8" stroke="#1d4ed8" stroke-width="2.4" fill="none"/>'
      + '<rect x="60" y="14" width="24" height="10" rx="4" fill="#dc2626"/><path d="M72 24v8h-6v18" stroke="#0b0f19" stroke-width="3" fill="none" stroke-linecap="round"/></svg>',
    fachada: '<svg viewBox="0 0 96 64" aria-hidden="true"><rect x="0" y="0" width="96" height="64" rx="14" fill="#dcfce7"/>'
      + '<rect x="18" y="16" width="60" height="40" fill="#fff"/><rect x="14" y="10" width="68" height="12" rx="2" fill="#1d4ed8"/>'
      + '<rect x="22" y="13" width="30" height="6" rx="1" fill="#fff"/><rect x="56" y="13" width="18" height="6" rx="1" fill="#dc2626"/>'
      + '<rect x="24" y="28" width="20" height="28" fill="#93c5fd"/><rect x="50" y="28" width="22" height="14" fill="#93c5fd"/></svg>',
    geladeira: '<svg viewBox="0 0 96 64" aria-hidden="true"><rect x="0" y="0" width="96" height="64" rx="14" fill="#e0f2fe"/>'
      + '<rect x="34" y="6" width="28" height="52" rx="4" fill="#1d4ed8"/><path d="M34 24h28" stroke="#e0f2fe" stroke-width="2"/>'
      + '<rect x="38" y="12" width="2.5" height="8" rx="1" fill="#fff"/><rect x="38" y="28" width="2.5" height="10" rx="1" fill="#fff"/>'
      + '<circle cx="54" cy="42" r="6" fill="#dc2626"/></svg>',
    adesivo: '<svg viewBox="0 0 96 64" aria-hidden="true"><rect x="0" y="0" width="96" height="64" rx="14" fill="#ede9fe"/>'
      + '<path d="M28 10h40v28L54 52H28z" fill="#1d4ed8"/><path d="M68 38H58c-2 0-4 2-4 4v10z" fill="#c7d2fe"/>'
      + '<path d="M40 24l4 4 9-9" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'
      + '<circle cx="76" cy="16" r="4" fill="#dc2626"/><circle cx="20" cy="48" r="3" fill="#dc2626" opacity=".6"/></svg>'
  };

  function arteDo(nome) {
    var n = String(nome || '').toLowerCase();
    if (/carro|ve[ií]culo|automot|moto|caminh|frota|traseir|para-?brisa/.test(n)) return ARTE.carro;
    if (/perfurad|vitrine|vidro|janela|one ?way/.test(n)) return ARTE.vitrine;
    if (/parede|papel|muro/.test(n)) return ARTE.parede;
    if (/fachada|letreiro|placa|lona|banner/.test(n)) return ARTE.fachada;
    if (/geladeira|eletro|m[oó]vel|envelopa/.test(n)) return ARTE.geladeira;
    return ARTE.adesivo;
  }

  /* Fotos reais de trabalhos da DN (public/assets/trabalhos). Cada serviço
     do catálogo é ligado a um grupo pelo nome; sem grupo, fica o desenho. */
  var FOTOS = {
    traseiro: { t: 'Vidro traseiro', f: ['traseiro-1', 'traseiro-2'] },
    perfurado: { t: 'Adesivo perfurado', f: ['perfurado-1', 'perfurado-2'] },
    vinil: { t: 'Adesivo vinil', f: ['vinil-1', 'vinil-3', 'vinil-2', 'vinil-5', 'vinil-4', 'vinil-6'] },
    recortado: { t: 'Adesivo recortado', f: ['recortado-2', 'recortado-1', 'recortado-3'] },
    papel: { t: 'Papel de parede', f: ['papel-1'] }
  };
  /* ordem da faixa "trabalhos que já fizemos": alterna os serviços */
  var GALERIA = [['traseiro', 0], ['perfurado', 0], ['vinil', 0], ['recortado', 0], ['papel', 0],
    ['vinil', 1], ['perfurado', 1], ['traseiro', 1], ['vinil', 2], ['recortado', 1],
    ['vinil', 3], ['recortado', 2], ['vinil', 4], ['vinil', 5]];
  function grupoFoto(nome) {
    var n = String(nome || '').toLowerCase();
    if (/traseir|carro|ve[ií]culo|automot|para-?brisa/.test(n)) return 'traseiro';
    if (/perfurad|one ?way|micro ?perfur/.test(n)) return 'perfurado';
    if (/recort|letra/.test(n)) return 'recortado';
    if (/papel|parede/.test(n)) return 'papel';
    if (/vinil|envelop|geladeira|impress/.test(n)) return 'vinil';
    return null;
  }
  function fotoSrc(arquivo) { return 'assets/trabalhos/' + arquivo + '.webp'; }
  function capaDo(nome) {
    var g = grupoFoto(nome);
    if (!g) return UI.raw(arteDo(nome));
    return h`<img src="${fotoSrc(FOTOS[g].f[0])}" alt="" width="96" height="64" loading="lazy" decoding="async">`;
  }
  function galeria() {
    return h`<section class="cli-gal" aria-label="Trabalhos que já fizemos">
      <h2 class="cli-gal-t">Trabalhos que já fizemos</h2>
      <div class="cli-gal-faixa">
        ${GALERIA.map(function (par) {
          var g = FOTOS[par[0]];
          return h`<figure class="cli-gal-i">
            <img src="${fotoSrc(g.f[par[1]])}" alt="${g.t} instalado pela DN" width="200" height="150" loading="lazy" decoding="async">
            <figcaption>${g.t}</figcaption>
          </figure>`;
        })}
      </div>
    </section>`;
  }

  /* amostra de cor do material: só uma pista visual do acabamento */
  function amostra(nome) {
    var n = String(nome || '').toLowerCase();
    if (/perfurad/.test(n)) return 'perf';
    if (/transpar|cristal/.test(n)) return 'transp';
    if (/fosc|jateado/.test(n)) return 'fosco';
    if (/brilh|gloss/.test(n)) return 'brilho';
    return 'padrao';
  }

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
    /* Quantos passos existem só se sabe depois de escolher o serviço: um
     * de preço fechado não pede medida. Antes da escolha o total não é
     * anunciado, para não "mudar" de 4 para 5 na tela seguinte. */
    var sabeTotal = !!est.servicoId;
    var s = servico();
    return h`<header class="cli-top">
      <div class="cli-top-in">
        <span class="cli-logo-b"><img src="assets/simbolo.webp" alt="" class="cli-logo"></span>
        <div class="cli-top-t">
          <b>${TAB ? TAB.org.name : 'Orçamento'}</b>
          <small>${s && est.passo > 1 ? s.name : 'Orçamento na hora, sem compromisso'}</small>
        </div>
      </div>
      <div class="cli-trilha" aria-hidden="true">
        ${vs.map(function (n, k) { return h`<i class="${k < i ? 'ok' : k === i ? 'at' : ''}"></i>`; })}
      </div>
      <div class="cli-passo">Passo ${i + 1}${sabeTotal ? ' de ' + vs.length : ''} · ${PASSOS[est.passo - 1]}</div>
    </header>`;
  }

  /* O valor corrente vive DENTRO da barra de baixo. Como balão flutuante
   * ele cobria os botões em tela de celular. */
  function rodape(rotuloAvancar, semAvancar) {
    var vs = passosValidos(), i = vs.indexOf(est.passo);
    var p = calcular();
    var mostraValor = p && p.priceTotalCents !== null && est.passo >= 2 && est.passo < 5;
    return h`<div class="cli-rodape ${semAvancar ? 'cli-rodape-solto' : ''}">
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

  var passoPintado = null;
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
    /* a animação de entrada só roda quando o passo muda; repintar o mesmo
     * passo (escolher a região, marcar a visita) não pisca a tela */
    var anima = est.passo !== passoPintado;
    passoPintado = est.passo;
    return h`<div class="cli-wrap">
      ${cabecalho()}
      <div class="cli-corpo ${anima ? 'cli-anim' : ''}" data-passo="${est.passo}">
        ${est.passo === 1 ? p1() : ''}
        ${est.passo === 2 ? p2() : ''}
        ${est.passo === 3 ? p3() : ''}
        ${est.passo === 4 ? p4() : ''}
        ${est.passo === 5 ? p5() : ''}
      </div>
      <div class="cli-saida">
        <a href="#gestor" onclick="setTimeout(function(){location.reload()},0)">Sou da equipe ${TAB.org.name}</a>
      </div>
    </div>`;
  }

  /* passo 1 — serviço. Um toque escolhe e já leva ao passo seguinte. */
  function p1() {
    return h`<section class="cli-hero">
        <div class="cli-hero-t">
          <span class="cli-hero-k">Adesivo com instalação</span>
          <p>Monte seu orçamento em 1 minuto. Você vê o preço na hora.</p>
        </div>
        <ul class="cli-selos">
          <li>Preço na hora</li><li>Sem cadastro</li>${TAB.infiniteTag ? h`<li>Pix ou cartão</li>` : ''}
        </ul>
      </section>
      <h1 class="cli-h1">O que você precisa?</h1>
      <p class="cli-sub">Toque no serviço.</p>
      <div class="cli-opts cli-servicos">
        ${TAB.services.map(function (s) {
          var sel = est.servicoId === s.id;
          var preco = s.basis === 'fixed'
            ? D.formatBRL(s.priceCents) + ' · preço fechado'
            : 'a partir de ' + D.formatBRL(menorM2(s)) + '/m²'
              + (s.priceCents > 0 ? ' + ' + D.formatBRL(s.priceCents) + ' de instalação' : '');
          return h`<button class="cli-opt cli-svc ${sel ? 'sel' : ''}" data-cli="servico" data-id="${s.id}">
            <span class="cli-svc-a">${capaDo(s.name)}</span>
            <span class="cli-svc-c">
              <span class="cli-opt-t">${s.name}</span>
              ${s.description ? h`<span class="cli-opt-d">${s.description}</span>` : ''}
              <span class="cli-opt-p">${preco}</span>
            </span>
            <span class="cli-svc-ir" aria-hidden="true">›</span>
          </button>`;
        })}
      </div>
      ${galeria()}
      ${est.servicoId ? rodape() : ''}`;
  }

  function menorM2(s) {
    var menor = null;
    s.allowedModels.forEach(function (id) {
      var m = TAB.models[id];
      if (m && (menor === null || m.priceM2Cents < menor)) menor = m.priceM2Cents;
    });
    return menor || 0;
  }

  /* Prévia da peça: retângulo na proporção digitada. Ajuda a pegar a
   * troca de largura por altura e o zero a mais, os dois erros mais
   * comuns de quem mede com pressa. */
  function previa() {
    var l = cmParaMm(est.larguraCm), a = cmParaMm(est.alturaCm);
    if (!(l > 0 && a > 0)) return { w: 0, hh: 0, area: '' };
    var max = 150, r = l / a;
    var w = r >= 1 ? max : Math.max(28, Math.round(max * r));
    var hh = r >= 1 ? Math.max(28, Math.round(max / r)) : max;
    return { w: w, hh: hh, area: D.mm2ToM2Text(l * a) };
  }

  /* passo 2 — medidas */
  function p2() {
    var pv = previa();
    var mm = cmParaMm(est.larguraCm) * cmParaMm(est.alturaCm);
    return h`<h1 class="cli-h1">Qual o tamanho?</h1>
      <p class="cli-sub">Em centímetros, no ponto mais largo e mais alto. A medida final a gente confere na instalação.</p>
      <div class="cli-med">
        <label>Largura ↔
          <div class="cli-inp"><input type="number" inputmode="decimal" min="1" step="1"
            value="${est.larguraCm}" data-cli-campo="larguraCm" data-foco placeholder="0"><span>cm</span></div>
        </label>
        <label>Altura ↕
          <div class="cli-inp"><input type="number" inputmode="decimal" min="1" step="1"
            value="${est.alturaCm}" data-cli-campo="alturaCm" placeholder="0"><span>cm</span></div>
        </label>
      </div>
      <div class="cli-prev" ${pv.w ? '' : 'hidden'}>
        <div class="cli-prev-box" style="width:${pv.w}px;height:${pv.hh}px"></div>
        <div class="cli-area" ${mm > 0 ? '' : 'hidden'}>Área: <b>${mm > 0 ? D.mm2ToM2Text(mm) : ''}</b></div>
      </div>
      <div class="cli-qtd">
        <span class="cli-qtd-l">Quantas peças iguais?</span>
        <div class="cli-step">
          <button type="button" class="cli-step-b" data-cli="qtd-menos" aria-label="Uma peça a menos">−</button>
          <input type="number" inputmode="numeric" min="1" step="1" value="${est.qtd}" data-cli-campo="qtd" aria-label="Quantidade de peças">
          <button type="button" class="cli-step-b" data-cli="qtd-mais" aria-label="Uma peça a mais">+</button>
        </div>
      </div>
      ${rodape()}`;
  }

  /* passo 3 — material */
  function p3() {
    return h`<h1 class="cli-h1">Qual material?</h1>
      <p class="cli-sub">Cada um tem um acabamento e um preço.</p>
      <div class="cli-opts">
        ${materiais().map(function (m) {
          return h`<button class="cli-opt cli-mat ${est.modeloId === m.id ? 'sel' : ''}" data-cli="material" data-id="${m.id}">
            <span class="cli-amostra cli-am-${amostra(m.name)}" aria-hidden="true"></span>
            <span class="cli-svc-c">
              <span class="cli-opt-t">${m.name}</span>
              ${m.note ? h`<span class="cli-opt-d">${m.note}</span>` : ''}
              <span class="cli-opt-p">${D.formatBRL(m.priceM2Cents)} por m²</span>
            </span>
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
      <p class="cli-sub">A data mais próxima é daqui a ${dias} dias: é o tempo de produzir o seu adesivo.</p>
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
        <label for="cli-data">Data que você quer a instalação</label>
        <input type="date" id="cli-data" min="${dataMinima()}" value="${est.data}" data-cli-campo="data">
      </div>
      ${visitaOferecida() || obrig ? h`<div class="cli-campo">
        <button type="button" class="cli-opt cli-visita ${vOn ? 'sel' : ''}" data-cli="visita" aria-pressed="${vOn ? 'true' : 'false'}"
          ${obrig ? UI.raw('aria-disabled="true"') : ''}>
          <span class="cli-chk" aria-hidden="true">${vOn ? '✓' : ''}</span>
          <span class="cli-svc-c">
            <span class="cli-opt-t">Quero uma visita técnica antes</span>
            <span class="cli-opt-d">${obrig ? 'Este serviço precisa da visita para conferir a medida e a superfície.'
              : 'Opcional. A gente confere a medida e a superfície no local e combina o dia com você.'}</span>
            ${TAB.visit.valueCents > 0 ? h`<span class="cli-opt-p">${D.formatBRL(TAB.visit.valueCents) + (TAB.visit.deductible ? ', abatida do serviço quando você fechar' : ', cobrada à parte')}</span>` : ''}
          </span>
        </button>
      </div>` : ''}
      <details class="cli-mais" ${est.obs ? 'open' : ''}>
        <summary>Quer contar algo sobre o local? (opcional)</summary>
        <textarea id="cli-obs" rows="3" data-cli-campo="obs" aria-label="Observação sobre o serviço"
          placeholder="Ex.: vitrine de loja, 2º andar, tem adesivo velho para tirar">${est.obs}</textarea>
      </details>
      ${rodape('Ver o meu preço')}`;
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

  /* valores de pagamento — o sinal arredonda para CIMA, como a trava de
   * produção (workflow.js): pagando exatamente o sinal mostrado, a
   * produção libera (Auditoria M-01) */
  function valoresPagamento(p) {
    var total = p && p.totalGeralCents != null ? p.totalGeralCents : 0;
    var sinal = total ? D.ceilDiv(total * TAB.policy.depositBps, 10000) : 0;
    return {
      total: total, sinal: sinal,
      linkSinal: Publico.linkPagamento(TAB.infiniteTag, sinal),
      linkTotal: Publico.linkPagamento(TAB.infiniteTag, total)
    };
  }

  /* passo 5 — o preço, quem é o cliente, pagar e enviar */
  function p5() {
    var s = servico(), p = calcular(), z = zona();
    if (!p || p.priceTotalCents === null) {
      return h`<h1 class="cli-h1">Faltou alguma coisa</h1>
        <p class="cli-sub">Não consegui calcular com o que foi preenchido. Volte e confira as medidas.</p>
        ${rodape(null, true)}`;
    }
    var pg = valoresPagamento(p);
    var podePagar = !p.estimativa && !!(pg.linkSinal || pg.linkTotal);
    var pronto = (est.nome || '').trim().length >= 2;
    var mat = est.modeloId && TAB.models[est.modeloId] && TAB.models[est.modeloId].name !== s.name ? TAB.models[est.modeloId].name : null;
    var resumo = [mat, s.basis === 'area' ? est.larguraCm + ' x ' + est.alturaCm + ' cm' : null,
      z ? z.name : null, est.data ? UI.dateBR(est.data) : null].filter(Boolean).join(' · ');

    return h`<h1 class="cli-h1">${p.estimativa ? 'Seu orçamento estimado' : 'Seu orçamento está pronto'}</h1>
      <p class="cli-sub">${resumo}</p>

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
          <div><span>${p.estimativa ? 'Total estimado' : 'Total'}</span>
            <small>Válido por ${TAB.policy.validityDays} dias</small></div>
          <b>${D.formatBRL(p.totalGeralCents)}</b></div>
      </div>

      ${p.estimativa ? h`<div class="cli-nota">
        <b>Isto é uma estimativa.</b> ${p.comVisita
          ? (s.requiresVisit ? 'Este serviço precisa de visita técnica para conferir a medida e a superfície.' : 'Você pediu a visita técnica para conferir a medida e a superfície.') + ' O valor final sai depois dessa visita.'
          : 'O deslocamento da sua região ainda é a combinar.'}
      </div>` : ''}

      ${p.visitaCents > 0 && p.visitaAbatida ? h`<p class="cli-val">
        A visita técnica custa ${D.formatBRL(p.visitaCents)} e é <b>abatida do serviço</b> quando você fechar.
        Por isso ela não está somada acima.</p>` : ''}

      ${s.requiresArtwork ? h`<div class="cli-nota cli-nota-i">
        <b>A arte.</b> Mande pelo WhatsApp junto com o pedido: PDF, PNG, JPG ou o arquivo do seu designer.
      </div>` : ''}

      <section class="cli-bloco">
        <h2 class="cli-h2">Para quem é o orçamento?</h2>
        <div class="cli-campo">
          <label for="cli-nome">Seu nome</label>
          <input type="text" id="cli-nome" value="${est.nome}" data-cli-campo="nome"
            autocomplete="name" placeholder="Como posso te chamar">
        </div>
        <div class="cli-campo">
          <label for="cli-fone">Seu WhatsApp (opcional)</label>
          <input type="tel" id="cli-fone" value="${est.fone}" data-cli-campo="fone"
            autocomplete="tel" inputmode="tel" placeholder="(11) 90000-0000">
        </div>
      </section>

      ${podePagar ? h`<section class="cli-pag">
        <h2 class="cli-h2">Quer garantir a data agora?</h2>
        <p>Pague o sinal e sua data fica reservada. Pix ou cartão em até 12x, o valor já vai preenchido.
          ${s.basis === 'area' ? 'Se a medida conferida na instalação for diferente, a gente acerta a diferença.' : ''}</p>
        ${pg.linkSinal ? h`<a class="cli-btn cli-btn-pay cli-blk" href="${pg.linkSinal}" target="_blank" rel="noopener" data-cli="pagou" data-tipo="sinal">
          Pagar sinal de ${D.formatBRL(pg.sinal)}</a>` : ''}
        ${pg.linkTotal ? h`<a class="cli-btn cli-btn-s cli-blk" href="${pg.linkTotal}" target="_blank" rel="noopener" data-cli="pagou" data-tipo="total"
          style="margin-top:8px">Pagar o total de ${D.formatBRL(pg.total)}</a>` : ''}
        <div class="cli-pagou" ${est.pagou ? '' : 'hidden'}>${est.pagou ? msgPagou() : ''}</div>
      </section>` : h`<div class="cli-nota cli-nota-i">
        <b>Pagamento depois da confirmação.</b> Como o valor ainda depende
        ${p.comVisita ? 'da visita técnica' : p.deslocamentoCombinar ? 'do deslocamento a combinar' : 'da confirmação da equipe'},
        a cobrança vem quando ele estiver fechado. ${TAB.policy.paymentNote}
      </div>`}

      <a class="cli-btn cli-btn-w cli-blk ${pronto ? '' : 'off'}" data-cli-enviar
        ${pronto ? UI.raw('href="' + UI.esc(linkWhats()) + '"') : ''}
        target="_blank" rel="noopener">${UI.raw(ICONE_WHATS)}Enviar pedido pelo WhatsApp</a>
      <p class="cli-envio-d">A mensagem já vai montada com tudo que você escolheu.</p>

      <button class="cli-link" data-cli="copiar">Copiar o pedido em texto</button>

      ${rodape(null, true)}`;
  }

  function msgPagou() {
    return '✓ Pagamento do ' + (est.pagou === 'total' ? 'total' : 'sinal') + ' aberto. Depois de pagar, envie o pedido pelo WhatsApp: a mensagem avisa que você pagou.';
  }

  var ICONE_WHATS = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.7.3-.2.3-.9.9-.9 2.2s.9 2.5 1 2.7c.1.2 1.8 2.8 4.4 3.9 1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.6-.3z"/></svg>';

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
      /* escolher já é a resposta: avança sem pedir "Continuar" */
      proximo();
    } else if (acao === 'material') {
      est.modeloId = el.getAttribute('data-id');
      proximo();
    } else if (acao === 'visita') {
      var sv = servico();
      if (sv && sv.requiresVisit) return;
      est.visita = !est.visita;
      render();
    } else if (acao === 'qtd-menos' || acao === 'qtd-mais') {
      var q = parseInt(est.qtd, 10);
      if (!Number.isInteger(q) || q < 1) q = 1;
      q = acao === 'qtd-mais' ? Math.min(q + 1, 999) : Math.max(q - 1, 1);
      est.qtd = String(q);
      var campoQtd = document.querySelector('[data-cli-campo="qtd"]');
      if (campoQtd) campoQtd.value = est.qtd;
      atualizarAoVivo();
    } else if (acao === 'pagou') {
      /* Só registra que o cliente ABRIU o pagamento (o link segue o
       * caminho normal, em outra aba). A mensagem de WhatsApp diz isso
       * com essas palavras: quem confirma o recebimento é a equipe. */
      est.pagou = el.getAttribute('data-tipo') === 'total' ? 'total' : 'sinal';
      var pgv = valoresPagamento(calcular());
      est.pagouCents = est.pagou === 'total' ? pgv.total : pgv.sinal;
      var aviso = document.querySelector('.cli-pagou');
      if (aviso) { aviso.hidden = false; aviso.textContent = msgPagou(); }
      atualizarAoVivo();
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
  var ultimoValor = null;
  function atualizarAoVivo() {
    var p = calcular();

    var valor = document.querySelector('.cli-rod-v');
    if (valor) {
      var mostra = p && p.priceTotalCents !== null && est.passo >= 2 && est.passo < 5;
      valor.hidden = !mostra;
      if (mostra) {
        var v = p.totalGeralCents != null ? p.totalGeralCents : p.priceTotalCents;
        valor.innerHTML = UI.render(h`<span>${p.estimativa ? 'Estimativa' : 'Valor'}</span>
          <b>${D.formatBRL(v)}</b>`);
        /* o número "pula" quando muda: o cliente vê a conta reagindo */
        if (ultimoValor !== null && ultimoValor !== v) {
          var b = valor.querySelector('b');
          if (b) b.classList.add('cli-pula');
        }
        ultimoValor = v;
      }
    }

    var area = document.querySelector('.cli-area');
    var prev = document.querySelector('.cli-prev');
    if (area && prev) {
      var mm = cmParaMm(est.larguraCm) * cmParaMm(est.alturaCm);
      var pv = previa();
      prev.hidden = !pv.w;
      area.hidden = mm <= 0;
      if (mm > 0) area.innerHTML = UI.render(h`Área: <b>${D.mm2ToM2Text(mm)}</b>`);
      var box = prev.querySelector('.cli-prev-box');
      if (box && pv.w) { box.style.width = pv.w + 'px'; box.style.height = pv.hh + 'px'; }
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
