/* =====================================================================
 * Adaptador da plataforma para a versão Cloudflare.
 *
 * O app foi escrito para o Claude Artifacts e fala com o banco só pelo
 * Store, usando window.claude.use('db' | 'user' | ...). Este arquivo
 * define window.claude em cima da API própria (/api), com a MESMA forma
 * que o Store já espera. Assim nenhuma tela muda, e a versão do artifact
 * continua idêntica.
 *
 * Quem decide o que pode ser gravado é o servidor. Aqui só se transporta.
 *
 * Sem sessão: use('db') falha, e o app abre o orçamentador do cliente,
 * exatamente como no artifact sem banco.
 * Entrada da equipe: o link de acesso tem a forma  /#acesso=<código>.
 * O código vai para o servidor, que devolve um cookie HttpOnly, e sai
 * da barra de endereço na hora.
 * ===================================================================== */
(function () {
  'use strict';

  function avisar(msg) {
    function show() {
      var d = document.createElement('div');
      d.setAttribute('role', 'alert');
      d.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:9999;padding:12px 14px;border-radius:10px;' +
        'background:#7f1d1d;color:#fff;font:14px/1.4 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.25)';
      d.textContent = msg;
      document.body.appendChild(d);
      setTimeout(function () { d.remove(); }, 12000);
    }
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
  }

  var HDR = { 'content-type': 'application/json', 'x-dn': '1' };

  function api(method, path, body) {
    return fetch('/api/' + path, {
      method: method,
      credentials: 'same-origin',
      headers: method === 'GET' ? { 'x-dn': '1' } : HDR,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store'
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) {
          var e = new Error((j && j.error && j.error.message) || ('HTTP ' + r.status));
          e.code = (j && j.error && j.error.code) || ('HTTP_' + r.status);
          e.status = r.status;
          throw e;
        }
        return j;
      });
    });
  }

  function splitPath(p) {
    var parts = String(p).split('/');
    if (parts.length !== 2 || !parts[0] || !parts[1]) throw new Error('Caminho inválido: ' + p);
    return { col: parts[0], id: encodeURIComponent(parts[1]) };
  }

  function snap(id, data) {
    return { id: id, exists: data !== null && data !== undefined, data: function () { return data === null ? undefined : data; } };
  }

  var db = {
    collection: function (col) {
      return {
        get: function () {
          return api('GET', 'col/' + encodeURIComponent(col)).then(function (rows) {
            return rows.map(function (r) { return snap(r.id, r.data); });
          });
        }
      };
    },
    doc: function (path) {
      var p = splitPath(path);
      return {
        get: function () { return api('GET', 'doc/' + p.col + '/' + p.id).then(function (r) { return snap(decodeURIComponent(p.id), r.data); }); },
        set: function (value) { return api('PUT', 'doc/' + p.col + '/' + p.id, value).then(function () { return undefined; }); },
        delete: function () { return api('DELETE', 'doc/' + p.col + '/' + p.id).then(function () { return undefined; }); }
      };
    }
  };

  /* Entrada pelo link de acesso: troca o código por cookie e limpa a URL. */
  var login = null;
  var m = /(?:^#|&)acesso=([A-Za-z0-9_-]{30,100})/.exec(location.hash || '');
  if (m) {
    var code = m[1];
    try { history.replaceState(null, '', location.pathname + location.search + '#gestor'); } catch (e) { location.hash = '#gestor'; }
    login = api('POST', 'login', { code: code }).catch(function (e) {
      avisar('Este link de acesso não funcionou (' + e.message + '). Peça um link novo ao proprietário.');
      return null;
    });
  }

  var mePromise = Promise.resolve(login).then(function () { return api('GET', 'me'); });
  mePromise.catch(function () { /* sem sessão: tratado em use() */ });

  var peopleCache = null;
  function people() {
    if (!peopleCache) peopleCache = api('GET', 'people').catch(function () { return []; });
    return peopleCache;
  }

  function makeUser(me) {
    return {
      id: function () { return Promise.resolve(me.userId); },
      isOwner: function () { return Promise.resolve(!!me.isOwner); },
      // canEdit do artifact dava "admin" a quem não tinha atribuição. Aqui a
      // função vem sempre do servidor (memberships), então canEdit é falso
      // e a pessoa sem atribuição fica só consultando.
      canEdit: function () { return Promise.resolve(false); },
      can: function () { return Promise.resolve(me.role !== 'customer'); },
      profiles: function (ids) {
        return people().then(function (list) {
          var out = {};
          (list || []).forEach(function (p) { if (ids.indexOf(p.userId) >= 0) out[p.userId] = { name: p.name }; });
          if (ids.indexOf(me.userId) >= 0) out[me.userId] = { name: me.name };
          return out;
        });
      },
      search: function (q) {
        q = String(q || '').toLowerCase();
        return people().then(function (list) {
          return (list || []).filter(function (p) { return p.active && (!q || p.name.toLowerCase().indexOf(q) >= 0); })
            .map(function (p) { return { id: p.userId, name: p.name }; });
        });
      }
    };
  }

  var downloads = {
    save: function (o) {
      var blob = o.data instanceof Blob ? o.data : new Blob([o.data], { type: 'application/octet-stream' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = o.filename || 'arquivo';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      return Promise.resolve(true);
    }
  };

  window.claude = {
    use: function (name) {
      if (name === 'db') return mePromise.then(function () { return db; });
      if (name === 'user') return mePromise.then(makeUser);
      if (name === 'downloads') return mePromise.then(function () { return downloads; });
      // Envio de arquivo de arte (assets) e instalação como app (desktop)
      // não existem nesta versão ainda: o app já trata a ausência.
      return Promise.reject(new Error('Recurso "' + name + '" indisponível nesta versão.'));
    }
  };

  window.dnPlataforma = {
    nome: 'cloudflare',
    sair: function () { return api('POST', 'logout').then(function () { location.href = '/'; }); },
    pessoas: function () { peopleCache = null; return people(); },
    criarAcesso: function (name, role) { peopleCache = null; return api('POST', 'people', { name: name, role: role }); },
    revogarAcesso: function (userId) { peopleCache = null; return api('POST', 'people/' + encodeURIComponent(userId) + '/revoke'); },
    publicarPrecos: function () { return api('POST', 'publicar-precos'); },
    novoLink: function (userId) { peopleCache = null; return api('POST', 'people/' + encodeURIComponent(userId) + '/novo-link'); }
  };
})();
