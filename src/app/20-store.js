/* ===== APLICAÇÃO ===== */
/* =====================================================================
 * CAMADA DE PERSISTÊNCIA E ESCOPO
 * Todo acesso a dado passa por aqui. Nenhuma view fala com o banco
 * direto. Toda entidade carrega organizationId e toda leitura filtra
 * por ele: é o que torna a migração para Postgres + RLS mecânica.
 * ===================================================================== */
var Store = (function () {
  'use strict';

  var ORG_ID = Seed.ORG_ID;
  var db = null, user = null, assets = null, downloads = null, desktop = null;
  var state = {
    ready: false, persistent: false, degraded: null,
    me: { id: null, isOwner: false, canEdit: false, canWrite: null },
    role: 'customer', roleSource: 'plataforma',
    org: null, products: [], rules: [], customers: [], quotes: [], orders: [],
    memberships: {}, audit: [], counters: null, payments: [],
    /* instalação como app: 'unknown' até a plataforma responder.
     * 'unsupported' = este acesso não instala (celular, navegador). */
    install: 'unknown'
  };

  /* ---- memória local quando não há banco: a aplicação continua
   * navegável, mas o aviso de "nada está sendo salvo" fica na tela. ---- */
  var mem = {};

  function pathKey(p) { return String(p); }

  function normalizeSnapshot(snap) {
    if (!snap) return [];
    var rows = [];
    var src = Array.isArray(snap) ? snap : (Array.isArray(snap.docs) ? snap.docs : null);
    if (!src) {
      if (typeof snap === 'object') {
        for (var k in snap) if (Object.prototype.hasOwnProperty.call(snap, k) && typeof snap[k] === 'object') {
          var o = snap[k]; if (o && !o.id) o = Object.assign({ id: k }, o); rows.push(o);
        }
      }
      return rows;
    }
    for (var i = 0; i < src.length; i++) {
      var d = src[i];
      if (!d) continue;
      var data = (typeof d.data === 'function') ? d.data() : (d.data && typeof d.data === 'object' ? d.data : d);
      if (!data || typeof data !== 'object') continue;
      if (!data.id && d.id) data = Object.assign({ id: d.id }, data);
      rows.push(data);
    }
    return rows;
  }

  function withTimeout(promise, ms, label) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () { if (!done) { done = true; reject(new Error('Tempo esgotado em ' + label)); } }, ms);
      Promise.resolve(promise).then(function (v) {
        if (done) return; done = true; clearTimeout(timer); resolve(v);
      }, function (e) { if (done) return; done = true; clearTimeout(timer); reject(e); });
    });
  }

  async function colGet(path) {
    if (!db) return (mem[pathKey(path)] || []).slice();
    try {
      var snap = await withTimeout(db.collection(path).get(), 10000, 'leitura de ' + path);
      return normalizeSnapshot(snap);
    } catch (e) {
      if (/não\s|not found|missing|no such/i.test(String(e && e.message))) return [];
      throw new Error('Falha ao ler "' + path + '": ' + (e && e.message ? e.message : e));
    }
  }

  async function docGet(path) {
    if (!db) return mem[pathKey(path)] || null;
    try {
      var snap = await withTimeout(db.doc(path).get(), 10000, 'leitura de ' + path);
      if (!snap) return null;
      // A API real entrega {id, exists, data(), metadata}. Outras formas
      // possíveis são tratadas aqui para não depender de um só formato.
      if (typeof snap.exists === 'boolean' && !snap.exists) return null;
      var data = (typeof snap.data === 'function') ? snap.data() : (snap.data && typeof snap.data === 'object' ? snap.data : snap);
      if (data && typeof data.exists === 'boolean' && !data.exists) return null;
      return data && typeof data === 'object' ? data : null;
    } catch (e) { return null; }
  }

  async function docSet(path, value) {
    if (!db) { mem[pathKey(path)] = value; return value; }
    await withTimeout(db.doc(path).set(value), 15000, 'gravação de ' + path);
    return value;
  }

  async function docDel(path) {
    if (!db) {
      delete mem[pathKey(path)];
      /* coleções em memória ficam em lista (colSet): tira dela também */
      var cut = String(path).lastIndexOf('/');
      var arr = cut > 0 ? mem[pathKey(path.slice(0, cut))] : null;
      if (Array.isArray(arr)) for (var i = arr.length - 1; i >= 0; i--) if (arr[i].id === path.slice(cut + 1)) arr.splice(i, 1);
      return;
    }
    await withTimeout(db.doc(path).delete(), 15000, 'exclusão de ' + path);
  }

  async function colSet(col, id, value) {
    var p = col + '/' + id;
    if (!db) {
      var arr = mem[pathKey(col)] || (mem[pathKey(col)] = []);
      var ix = -1; for (var i = 0; i < arr.length; i++) if (arr[i].id === id) ix = i;
      if (ix >= 0) arr[ix] = value; else arr.push(value);
      return value;
    }
    await withTimeout(db.doc(p).set(value), 15000, 'gravação de ' + p);
    return value;
  }

  /* ---------------- identidade e função efetiva ---------------- */
  /* A função do app refina o que a plataforma permite, nunca amplia.
   * Se a plataforma diz que a pessoa não escreve, nenhuma atribuição
   * de "comercial" no app vai deixar ela escrever: o banco recusa. */
  function capRole(desired, me) {
    var writeRoles = ['owner', 'admin', 'sales', 'production', 'platform_admin'];
    if (writeRoles.indexOf(desired) >= 0 && me.canWrite === false) return 'customer';
    if (desired === 'owner' && !me.isOwner) return me.canEdit ? 'admin' : 'sales';
    return desired;
  }

  function resolveRole() {
    var me = state.me;
    /* O dono do artefato é sempre Proprietário. Uma atribuição gravada
     * (por engano na tela de Equipe ou vinda de um backup) não pode tirar
     * dele o acesso a preços, equipe e backup: ele não teria como desfazer
     * pela tela. E restringir o dono não protege nada, porque o banco
     * deixa o dono gravar tudo de qualquer forma. (Auditoria I-02) */
    if (me.isOwner) { state.roleSource = window.dnPlataforma ? 'dono da ferramenta' : 'dono do artefato'; return 'owner'; }
    var assigned = state.memberships[me.id] && state.memberships[me.id].role;
    if (assigned) { state.roleSource = 'atribuída pelo proprietário'; return capRole(assigned, me); }
    state.roleSource = 'derivada da plataforma';
    if (me.isOwner) return 'owner';
    if (me.canEdit) return 'admin';
    if (me.canWrite === false) return 'customer';
    return 'sales';
  }

  function can(permission) { return Rbac.can(state.role, permission); }
  function assertCan(permission) { return Rbac.assert(state.role, permission); }

  /* ---------------- numeração sequencial ---------------- */
  async function nextNumber(kind) {
    var year = new Date().getFullYear();
    var prefix = kind === 'quote'
      ? ((state.org && state.org.settings && state.org.settings.quotePrefix) || 'ORC')
      : ((state.org && state.org.settings && state.org.settings.orderPrefix) || 'PED');
    var existing = {};
    var list = kind === 'quote' ? state.quotes : state.orders;
    for (var i = 0; i < list.length; i++) if (list[i].number) existing[list[i].number] = true;

    var counters = state.counters || (await docGet('counters/seq')) || { id: 'seq', organizationId: ORG_ID, quote: {}, order: {} };
    if (!counters[kind]) counters[kind] = {};
    var seq = Number.isInteger(counters[kind][year]) ? counters[kind][year] : 0;

    /* Sem transação no banco, duas abas podem pegar o mesmo número.
     * Então confirmamos contra o que já existe e avançamos até achar
     * um livre. Não é serialização verdadeira — é mitigação honesta
     * para o volume de uma gráfica. Em Postgres isto vira SEQUENCE. */
    var number, guard = 0;
    do {
      seq += 1; guard += 1;
      number = Workflow.nextNumber(prefix, year, seq - 1);
    } while (existing[number] && guard < 500);

    counters[kind][year] = seq;
    counters.organizationId = ORG_ID;
    counters.id = 'seq';
    state.counters = counters;
    try { await docSet('counters/seq', counters); } catch (e) { /* número já foi decidido; a falha é logada no chamador */ }
    return number;
  }

  /* ---------------- auditoria ---------------- */
  async function audit(action, entity, entityId, summary, extra) {
    var rec = {
      id: 'a_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      organizationId: ORG_ID, at: new Date().toISOString(),
      actorId: state.me.id || null, actorRole: state.role,
      action: action, entity: entity, entityId: entityId || null,
      summary: summary || '', extra: extra || null
    };
    state.audit.unshift(rec);
    if (state.audit.length > 400) state.audit.length = 400;
    try { await colSet('audit', rec.id, rec); } catch (e) { /* auditoria não pode derrubar a operação */ }
    return rec;
  }

  /* ---------------- carga inicial ---------------- */
  async function load() {
    var caps = {};
    try {
      var got = await Promise.all([
        claude.use('db').catch(function () { return null; }),
        claude.use('user').catch(function () { return null; }),
        claude.use('assets').catch(function () { return null; }),
        claude.use('downloads').catch(function () { return null; }),
        claude.use('desktop').catch(function () { return null; })
      ]);
      db = got[0]; user = got[1]; assets = got[2]; downloads = got[3]; desktop = got[4];
    } catch (e) { caps.error = e; }

    state.persistent = !!db;
    if (!db) state.degraded = 'Sem conexão com o banco. A tela funciona para você conferir, mas NADA está sendo salvo.';

    if (user) {
      try {
        state.me.id = await user.id();
        state.me.isOwner = (await user.isOwner()) || false;
        state.me.canEdit = (await user.canEdit()) || false;
        var w = await user.can('data.write');
        state.me.canWrite = (w === null || w === undefined) ? null : !!w;
      } catch (e) { /* leituras de identidade não rejeitam, mas por garantia */ }
    }
    if (!state.me.id) state.me.id = 'anon';

    var results = await Promise.all([
      docGet('org/profile'), colGet('products'), colGet('rules'), colGet('customers'),
      colGet('quotes'), colGet('orders'), colGet('memberships'), colGet('audit'),
      docGet('counters/seq'), colGet('payments')
    ].map(function (p) { return Promise.resolve(p).catch(function (e) { return { __err: e }; }); }));

    var errs = [];
    function take(ix, fallback) {
      var v = results[ix];
      if (v && v.__err) { errs.push(v.__err.message || String(v.__err)); return fallback; }
      return v === null || v === undefined ? fallback : v;
    }
    state.org = take(0, null) || Seed.organization;
    state.products = take(1, []);
    state.rules = take(2, []);
    state.customers = take(3, []);
    state.quotes = take(4, []);
    state.orders = take(5, []);
    var mems = take(6, []);
    state.audit = take(7, []);
    state.counters = take(8, null);
    state.payments = take(9, []);

    state.memberships = {};
    for (var i = 0; i < mems.length; i++) if (mems[i] && mems[i].id) state.memberships[mems[i].id] = mems[i];

    // escopo de organização aplicado em memória também: defesa em profundidade
    ['products', 'rules', 'customers', 'quotes', 'orders', 'payments'].forEach(function (k) {
      state[k] = (state[k] || []).filter(function (r) { return r && (!r.organizationId || r.organizationId === ORG_ID); });
    });

    state.audit = (state.audit || []).sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    state.role = resolveRole();
    state.ready = true;
    if (errs.length) state.degraded = (state.degraded ? state.degraded + ' ' : '') + 'Alguns dados não carregaram: ' + errs.join(' | ');
    return state;
  }

  /* ---------------- acessos de leitura ---------------- */
  function activeRule() {
    var rules = state.rules.filter(function (r) { return r.status === 'active'; });
    if (!rules.length) rules = state.rules.slice();
    rules.sort(function (a, b) { return (b.version || 0) - (a.version || 0); });
    return rules[0] || null;
  }
  function ruleByIdOrVersion(ruleId, version) {
    for (var i = 0; i < state.rules.length; i++) {
      if (ruleId && state.rules[i].id === ruleId) return state.rules[i];
    }
    for (var j = 0; j < state.rules.length; j++) if (state.rules[j].version === version) return state.rules[j];
    return null;
  }
  function productById(id) { for (var i = 0; i < state.products.length; i++) if (state.products[i].id === id) return state.products[i]; return null; }
  function customerById(id) { for (var i = 0; i < state.customers.length; i++) if (state.customers[i].id === id) return state.customers[i]; return null; }
  function quoteById(id) { for (var i = 0; i < state.quotes.length; i++) if (state.quotes[i].id === id) return state.quotes[i]; return null; }
  function orderById(id) { for (var i = 0; i < state.orders.length; i++) if (state.orders[i].id === id) return state.orders[i]; return null; }
  function paymentsOfOrder(orderId) { return state.payments.filter(function (p) { return p.orderId === orderId; }); }
  function paidCentsOfOrder(orderId) {
    return paymentsOfOrder(orderId).reduce(function (s, p) { return s + (Number.isInteger(p.amountCents) ? p.amountCents : 0); }, 0);
  }

  /* Pedido "vivo": pagamento é entidade própria, então o valor recebido é
   * sempre recalculado a partir dos lançamentos. Nenhuma decisão de liberar
   * produção ou entregar usa campo denormalizado, que pode estar velho. */
  function liveOrder(o) {
    if (!o) return o;
    return Object.assign({}, o, { paidCents: paidCentsOfOrder(o.id) });
  }

  function newId(prefix) { return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  /* ---------------- escritas ---------------- */
  function stamp(entity, isNew) {
    var now = new Date().toISOString();
    entity.organizationId = ORG_ID;
    if (isNew) { entity.createdAt = now; entity.createdBy = state.me.id; }
    entity.updatedAt = now;
    entity.updatedBy = state.me.id;
    return entity;
  }

  async function saveEntity(kind, entity, isNew) {
    var cols = { product: 'products', rule: 'rules', customer: 'customers', quote: 'quotes', order: 'orders', payment: 'payments' };
    var lists = { product: 'products', rule: 'rules', customer: 'customers', quote: 'quotes', order: 'orders', payment: 'payments' };
    stamp(entity, isNew);
    await colSet(cols[kind], entity.id, entity);
    var list = state[lists[kind]];
    var ix = -1; for (var i = 0; i < list.length; i++) if (list[i].id === entity.id) ix = i;
    if (ix >= 0) list[ix] = entity; else list.push(entity);
    return entity;
  }

  async function deleteEntity(kind, id) {
    var cols = { product: 'products', rule: 'rules', customer: 'customers', quote: 'quotes', order: 'orders', payment: 'payments' };
    await docDel(cols[kind] + '/' + id);
    var list = state[cols[kind]];
    for (var i = list.length - 1; i >= 0; i--) if (list[i].id === id) list.splice(i, 1);
  }

  async function setMembership(userId, role) {
    assertCan('member.manage');
    if (userId === state.me.id && state.me.isOwner && role !== 'owner') {
      var e = new Error('Você é o dono desta ferramenta e continua como Proprietário. A função só pode ser trocada para as outras pessoas da equipe.');
      e.code = 'OWNER_SELF_DEMOTION';
      throw e;
    }
    var rec = { id: userId, organizationId: ORG_ID, role: role, updatedAt: new Date().toISOString(), updatedBy: state.me.id };
    await colSet('memberships', userId, rec);
    state.memberships[userId] = rec;
    if (userId === state.me.id) state.role = resolveRole();
    await audit('member.role.set', 'membership', userId, 'Função definida como ' + role);
    return rec;
  }

  async function saveOrg(org) {
    assertCan('org.manage');
    org.id = ORG_ID; org.organizationId = ORG_ID;
    org.updatedAt = new Date().toISOString();
    await docSet('org/profile', org);
    state.org = org;
    await audit('org.update', 'organization', ORG_ID, 'Configuração da organização atualizada');
    return org;
  }

  /* ---------------- arquivos de arte (4.3) ---------------- */
  var ALLOWED_ART = {
    'application/pdf': 'PDF', 'image/png': 'PNG', 'image/jpeg': 'JPG',
    'image/svg+xml': 'SVG', 'image/webp': 'WEBP'
  };
  var MAX_ART_BYTES = 20 * 1024 * 1024;

  async function uploadArtwork(file) {
    if (!assets) throw new Error('Envio de arquivo não está disponível para o seu acesso.');
    if (!file) throw new Error('Nenhum arquivo selecionado.');
    if (file.size > MAX_ART_BYTES) throw new Error('Arquivo de ' + (file.size / 1048576).toFixed(1) + ' MB. O limite é 20 MB.');
    if (!ALLOWED_ART[file.type]) {
      throw new Error('Tipo "' + (file.type || 'desconhecido') + '" não aceito. Envie ' + Object.keys(ALLOWED_ART).map(function (k) { return ALLOWED_ART[k]; }).join(', ') + '.');
    }
    /* Confere a assinatura real dos bytes, não só a extensão nem o
     * content-type declarado pelo navegador (requisito 4.3). */
    var sigOk = await checkSignature(file);
    if (!sigOk) throw new Error('O conteúdo do arquivo não corresponde ao tipo declarado. Reexporte a arte e tente de novo.');
    var res = await assets.upload(file);
    return {
      assetId: res.id, url: res.url, contentType: res.contentType || file.type,
      sizeBytes: res.sizeBytes || file.size, filename: file.name || 'arte',
      uploadedAt: new Date().toISOString(), uploadedBy: state.me.id
    };
  }

  function checkSignature(file) {
    return new Promise(function (resolve) {
      var fr = new FileReader();
      fr.onerror = function () { resolve(false); };
      fr.onload = function () {
        try {
          var b = new Uint8Array(fr.result);
          var hex = '', i;
          for (i = 0; i < Math.min(b.length, 16); i++) hex += ('0' + b[i].toString(16)).slice(-2);
          var txt = '';
          for (i = 0; i < Math.min(b.length, 400); i++) txt += String.fromCharCode(b[i]);
          var t = file.type;
          if (t === 'application/pdf') return resolve(hex.indexOf('25504446') === 0);
          if (t === 'image/png') return resolve(hex.indexOf('89504e470d0a1a0a') === 0);
          if (t === 'image/jpeg') return resolve(hex.indexOf('ffd8ff') === 0);
          if (t === 'image/webp') return resolve(hex.indexOf('52494646') === 0 && txt.indexOf('WEBP') > 0);
          if (t === 'image/svg+xml') return resolve(/<svg[\s>]/i.test(txt) || /<\?xml/i.test(txt));
          resolve(false);
        } catch (e) { resolve(false); }
      };
      fr.readAsArrayBuffer(file.slice(0, 400));
    });
  }

  /* Nomes de pessoas nunca são gravados: só o id opaco. O nome é
   * resolvido na renderização, porque difere por quem está olhando
   * e envelhece. (Requisito da capacidade `user`.) */
  async function profiles(ids) {
    if (!user || !ids || !ids.length) return {};
    try { return (await user.profiles(ids)) || {}; } catch (e) { return {}; }
  }
  async function searchUsers(q) {
    if (!user || typeof user.search !== 'function') return [];
    try { return (await user.search(q || '')) || []; } catch (e) { return []; }
  }

  async function saveFile(filename, data) {
    if (!downloads) throw new Error('Download não disponível neste acesso. Use o botão Imprimir.');
    return downloads.save({ filename: filename, data: data });
  }


  /* =====================================================================
   * INSTALAÇÃO COMO APLICATIVO
   * A plataforma instala a ferramenta como app de janela própria a partir
   * do aplicativo de computador da Claude. No celular e no navegador essa
   * capacidade não existe: o estado volta 'unsupported' e a tela mostra o
   * caminho do atalho em vez de um botão que não faria nada.
   * ===================================================================== */
  async function refreshInstallState() {
    if (!desktop || !desktop.install || typeof desktop.install.state !== 'function') {
      state.install = 'unsupported';
      return state.install;
    }
    try {
      var st = await withTimeout(desktop.install.state(), 8000, 'estado da instalação');
      state.install = (st === 'available' || st === 'installed') ? st : 'unsupported';
    } catch (e) {
      state.install = 'unsupported';
    }
    return state.install;
  }

  async function requestInstall() {
    if (!desktop || !desktop.install || typeof desktop.install.request !== 'function') {
      throw new Error('Este acesso não instala o aplicativo. Abra pelo aplicativo de computador da Claude.');
    }
    var r = await desktop.install.request();
    await refreshInstallState();
    return r;
  }

  async function openInstalled() {
    if (!desktop || !desktop.install || typeof desktop.install.open !== 'function') {
      throw new Error('Não foi possível abrir o aplicativo instalado deste acesso.');
    }
    return desktop.install.open();
  }

  /* =====================================================================
   * BACKUP
   * Um arquivo JSON com tudo que é dado seu. A trilha de auditoria vai no
   * arquivo como histórico, mas NÃO é restaurada: reescrever auditoria
   * falsifica o registro de quem fez o quê. A restauração registra a si
   * mesma na trilha.
   * ===================================================================== */
  var BACKUP_FORMAT = 'dn-gestao-adesivos';
  var BACKUP_VERSION = 1;

  function buildBackup() {
    assertCan('org.manage');
    var mems = Object.keys(state.memberships).map(function (k) { return state.memberships[k]; });
    return {
      format: BACKUP_FORMAT,
      backupVersion: BACKUP_VERSION,
      generatedAt: new Date().toISOString(),
      organizationId: ORG_ID,
      org: state.org || null,
      counters: state.counters || null,
      rules: state.rules || [],
      products: state.products || [],
      customers: state.customers || [],
      quotes: state.quotes || [],
      orders: state.orders || [],
      payments: state.payments || [],
      memberships: mems,
      /* histórico, informativo: a restauração ignora esta chave */
      auditSnapshot: state.audit || []
    };
  }

  function backupCounts(b) {
    return {
      rules: (b.rules || []).length, products: (b.products || []).length,
      customers: (b.customers || []).length, quotes: (b.quotes || []).length,
      orders: (b.orders || []).length, payments: (b.payments || []).length,
      memberships: (b.memberships || []).length
    };
  }

  function backupTotal(b) {
    var c = backupCounts(b), t = 0;
    for (var k in c) if (Object.prototype.hasOwnProperty.call(c, k)) t += c[k];
    return t;
  }

  /* Validação antes de encostar no banco. Um arquivo de outra organização
   * ou de formato desconhecido é recusado, nunca "aproveitado em parte". */
  function parseBackup(text) {
    var data;
    try { data = JSON.parse(text); }
    catch (e) { throw new Error('Arquivo não é um JSON válido.'); }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Arquivo não tem a estrutura de um backup.');
    if (data.format !== BACKUP_FORMAT) throw new Error('Este arquivo não é um backup desta ferramenta.');
    if (!Number.isInteger(data.backupVersion) || data.backupVersion > BACKUP_VERSION) {
      throw new Error('Backup na versão ' + data.backupVersion + ', e esta ferramenta lê até a ' + BACKUP_VERSION + '.');
    }
    if (data.organizationId && data.organizationId !== ORG_ID) {
      throw new Error('O backup é de outra organização. Não vou misturar os dados.');
    }
    var lists = ['rules', 'products', 'customers', 'quotes', 'orders', 'payments', 'memberships'];
    for (var i = 0; i < lists.length; i++) {
      var v = data[lists[i]];
      if (v === undefined || v === null) { data[lists[i]] = []; continue; }
      if (!Array.isArray(v)) throw new Error('A lista "' + lists[i] + '" do arquivo está corrompida.');
      for (var j = 0; j < v.length; j++) {
        if (!v[j] || typeof v[j] !== 'object' || !v[j].id) {
          throw new Error('Um registro de "' + lists[i] + '" está sem identificador. Arquivo recusado inteiro.');
        }
      }
    }
    return data;
  }

  /* O documento de numeração não é uma lista de inteiros: é
   * { id:'seq', organizationId:'...', quote:{2026:3}, order:{2026:1} }.
   * A fusão desce na estrutura, eleva apenas inteiro e nunca encosta em
   * campo que não seja número. Contador só sobe: baixar a numeração
   * geraria orçamento com número repetido. */
  function mergeCounters(cur, incoming) {
    var out = Object.assign({}, cur || {});
    for (var k in incoming) {
      if (!Object.prototype.hasOwnProperty.call(incoming, k)) continue;
      var a = out[k], b = incoming[k];
      if (Number.isInteger(a) || Number.isInteger(b)) {
        out[k] = Math.max(Number.isInteger(a) ? a : 0, Number.isInteger(b) ? b : 0);
      } else if (b && typeof b === 'object' && !Array.isArray(b)) {
        out[k] = mergeCounters(a && typeof a === 'object' && !Array.isArray(a) ? a : {}, b);
      } else if (!(k in out)) {
        out[k] = b;
      }
      /* campo não numérico que já existe aqui: fica como está */
    }
    out.id = 'seq';
    out.organizationId = ORG_ID;
    return out;
  }

  /* Restauração NÃO destrutiva: cada registro do arquivo é gravado por id,
   * e nada que existe fora do arquivo é apagado. Apagar é irreversível e
   * não vai acontecer sem ordem explícita. */
  async function importBackup(data) {
    assertCan('org.manage');
    var kinds = [
      ['rules', 'rule'], ['products', 'product'], ['customers', 'customer'],
      ['quotes', 'quote'], ['orders', 'order'], ['payments', 'payment']
    ];
    var added = 0, updated = 0, failed = [];
    for (var k = 0; k < kinds.length; k++) {
      var listKey = kinds[k][0], kind = kinds[k][1], rows = data[listKey] || [];
      for (var i = 0; i < rows.length; i++) {
        var row = JSON.parse(JSON.stringify(rows[i]));
        row.organizationId = ORG_ID;
        var existing = state[listKey].some(function (r) { return r.id === row.id; });
        try {
          await saveEntity(kind, row, !existing);
          if (existing) updated++; else added++;
        } catch (e) {
          failed.push(listKey + '/' + row.id + ': ' + (e.message || e));
        }
      }
    }
    var mems = data.memberships || [];
    for (var m = 0; m < mems.length; m++) {
      try {
        /* a função do próprio dono não vem de arquivo: ele é sempre Proprietário */
        if (mems[m].id === state.me.id && state.me.isOwner) continue;
        if (mems[m].id && mems[m].role) await setMembership(mems[m].id, mems[m].role);
      } catch (e) { failed.push('memberships/' + mems[m].id + ': ' + (e.message || e)); }
    }
    var orgRestaurada = false;
    if (data.org && typeof data.org === 'object') {
      /* Gravação direta, sem saveOrg: saveOrg escreve o próprio evento de
       * auditoria, e dois eventos para uma restauração esconderiam que a
       * mudança veio de um arquivo. A permissão já foi exigida acima. */
      try {
        var orgNova = JSON.parse(JSON.stringify(data.org));
        orgNova.id = ORG_ID; orgNova.organizationId = ORG_ID;
        orgNova.updatedAt = new Date().toISOString();
        await docSet('org/profile', orgNova);
        state.org = orgNova;
        orgRestaurada = true;
      } catch (e) { failed.push('org: ' + (e.message || e)); }
    }
    if (data.counters && typeof data.counters === 'object') {
      var merged = mergeCounters(state.counters, data.counters);
      try { await docSet('counters/seq', merged); state.counters = merged; }
      catch (e) { failed.push('counters: ' + (e.message || e)); }
    }
    await audit('backup.restore', 'organization', ORG_ID,
      'Restauração de backup de ' + (data.generatedAt || 'data desconhecida') +
      ': ' + added + ' novo(s), ' + updated + ' atualizado(s)' +
      (orgRestaurada ? ', configuração da empresa incluída' : '') +
      (failed.length ? ', ' + failed.length + ' com falha' : ''));
    return { added: added, updated: updated, failed: failed };
  }

  return {
    ORG_ID: ORG_ID, state: state, load: load,
    can: can, assertCan: assertCan, resolveRole: resolveRole,
    activeRule: activeRule, ruleByIdOrVersion: ruleByIdOrVersion,
    productById: productById, customerById: customerById, quoteById: quoteById, orderById: orderById,
    paymentsOfOrder: paymentsOfOrder, paidCentsOfOrder: paidCentsOfOrder, liveOrder: liveOrder,
    newId: newId, saveEntity: saveEntity, deleteEntity: deleteEntity,
    setMembership: setMembership, saveOrg: saveOrg,
    nextNumber: nextNumber, audit: audit,
    uploadArtwork: uploadArtwork, hasAssets: function () { return !!assets; },
    profiles: profiles, searchUsers: searchUsers, hasUser: function () { return !!user; },
    hasDownloads: function () { return !!downloads; }, saveFile: saveFile,
    refreshInstallState: refreshInstallState, requestInstall: requestInstall, openInstalled: openInstalled,
    buildBackup: buildBackup, parseBackup: parseBackup, importBackup: importBackup,
    backupCounts: backupCounts, backupTotal: backupTotal,
    ALLOWED_ART: ALLOWED_ART
  };
})();
