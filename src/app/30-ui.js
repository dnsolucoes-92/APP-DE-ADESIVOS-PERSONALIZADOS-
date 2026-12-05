/* =====================================================================
 * UI — helpers, escape por padrão, ícones, navegação, modais, avisos.
 * Toda interpolação de dado passa por escape automático: dado vindo do
 * banco ou de outro usuário nunca é tratado como marcação.
 * ===================================================================== */
var UI = (function () {
  'use strict';
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(v) { return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, function (m) { return ESC[m]; }); }
  function raw(s) { return { __raw: String(s) }; }
  function render(v) {
    if (v === null || v === undefined || v === false || v === true) return '';
    if (v && typeof v === 'object' && typeof v.__raw === 'string') return v.__raw;
    if (Array.isArray(v)) { var o = ''; for (var i = 0; i < v.length; i++) o += render(v[i]); return o; }
    return esc(v);
  }
  function html(strings) {
    var out = strings[0];
    for (var i = 1; i < arguments.length; i++) out += render(arguments[i]) + strings[i];
    return raw(out);
  }
  // Só aceita https:// e /_blob/ — nunca javascript: ou data: de terceiro.
  function safeUrl(u) {
    var s = String(u || '');
    if (s.indexOf('https://') === 0) return s;
    if (s.indexOf('/_blob/') === 0) return s;
    return '';
  }

  var ICONS = {
    dash: '<path d="M3 13h8V3H3v10zm10 8h8V11h-8v10zM3 21h8v-6H3v6zM13 9h8V3h-8v6z"/>',
    catalog: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    quote: '<path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/>',
    order: '<path d="M6 2h12l2 5H4z"/><path d="M4 7v13a1 1 0 001 1h14a1 1 0 001-1V7"/><path d="M9 11a3 3 0 006 0"/>',
    factory: '<path d="M2 20h20"/><path d="M4 20V9l5 3V9l5 3V9l5 3v8"/><path d="M8 20v-4h3v4"/>',
    users: '<path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 00-3-3.87"/>',
    cog: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 00.33 1.77l.06.06a2 2 0 11-2.83 2.83l-.06-.06A1.6 1.6 0 0015 19.4a1.6 1.6 0 00-1 1.47V21a2 2 0 11-4 0v-.09A1.6 1.6 0 009 19.4a1.6 1.6 0 00-1.77.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06A1.6 1.6 0 004.6 15a1.6 1.6 0 00-1.47-1H3a2 2 0 110-4h.09A1.6 1.6 0 004.6 9a1.6 1.6 0 00-.33-1.77l-.06-.06a2 2 0 112.83-2.83l.06.06A1.6 1.6 0 009 4.6 1.6 1.6 0 0010 3.13V3a2 2 0 114 0v.09a1.6 1.6 0 001 1.47 1.6 1.6 0 001.77-.33l.06-.06a2 2 0 112.83 2.83l-.06.06A1.6 1.6 0 0019.4 9v0a1.6 1.6 0 001.47 1H21a2 2 0 110 4h-.09a1.6 1.6 0 00-1.51 1z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    x: '<path d="M18 6L6 18M6 6l12 12"/>',
    back: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
    chev: '<path d="M9 18l6-6-6-6"/>',
    warn: '<path d="M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L14.7 3.9a2 2 0 00-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    ok: '<path d="M22 11.1V12a10 10 0 11-5.9-9.1"/><path d="M22 4L12 14.01l-3-3"/>',
    up: '<path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><path d="M17 8l-5-5-5 5M12 3v12"/>',
    file: '<path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/>',
    print: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><path d="M6 14h12v8H6z"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/>',
    trash: '<path d="M3 6h18M8 6V4a1 1 0 011-1h6a1 1 0 011 1v2M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/>',
    money: '<circle cx="12" cy="12" r="10"/><path d="M12 6v12M15 9.5a2.5 2.5 0 00-2.5-2h-1a2.5 2.5 0 000 5h1a2.5 2.5 0 010 5h-1A2.5 2.5 0 019 20.5"/>',
    box: '<path d="M21 16V8a2 2 0 00-1-1.7l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.7l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z"/><path d="M3.3 7L12 12l8.7-5M12 22V12"/>',
    inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1L2 12v6a2 2 0 002 2h16a2 2 0 002-2v-6l-3.5-6.9A2 2 0 0016.8 4H7.2a2 2 0 00-1.7 1.1z"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="M21 21l-4.3-4.3"/>',
    edit: '<path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.1 2.1 0 013 3L12 15l-4 1 1-4z"/>',
    whats: '<path d="M21 11.5a8.4 8.4 0 01-12.1 7.5L3 21l2-5.9A8.4 8.4 0 1121 11.5z"/>'
  };
  function icon(name, size) {
    var p = ICONS[name] || ICONS.info;
    return raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"' +
      (size ? ' style="width:' + size + 'px;height:' + size + 'px"' : '') + ' aria-hidden="true">' + p + '</svg>');
  }

  /* ---------------- avisos (toast) ---------------- */
  function toast(msg, kind, ms) {
    var w = document.getElementById('toasts');
    if (!w) return;
    var d = document.createElement('div');
    d.className = 'toast' + (kind ? ' ' + kind : '');
    d.setAttribute('role', kind === 'bad' ? 'alert' : 'status');
    d.innerHTML = render(icon(kind === 'bad' ? 'warn' : kind === 'ok' ? 'ok' : 'info')) + '<span></span>';
    d.lastChild.textContent = msg;
    w.appendChild(d);
    setTimeout(function () {
      d.style.transition = 'opacity .2s'; d.style.opacity = '0';
      setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 220);
    }, ms || (kind === 'bad' ? 6500 : 3200));
  }

  /* ---------------- modal ---------------- */
  var openSheets = [];
  function sheet(opts) {
    var ov = document.createElement('div');
    ov.className = 'ov';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.innerHTML = render(html`
      <div class="sheet" role="document">
        <div class="sheet-h">
          <div style="min-width:0">
            <h2>${opts.title}</h2>
            ${opts.subtitle ? html`<p class="muted t-s" style="margin-top:3px">${opts.subtitle}</p>` : ''}
          </div>
          <button class="x" data-sheet-close aria-label="Fechar">${icon('x', 15)}</button>
        </div>
        <div class="sheet-b" data-sheet-body></div>
        ${opts.footer === false ? '' : html`<div class="sheet-f" data-sheet-foot></div>`}
      </div>`);
    document.body.appendChild(ov);
    document.body.style.overflow = 'hidden';
    var body = ov.querySelector('[data-sheet-body]');
    var foot = ov.querySelector('[data-sheet-foot]');
    if (opts.body) body.innerHTML = render(opts.body);
    if (foot && opts.footerHtml) foot.innerHTML = render(opts.footerHtml);

    function close() {
      if (ov.parentNode) ov.parentNode.removeChild(ov);
      openSheets = openSheets.filter(function (s) { return s !== api; });
      if (!openSheets.length) document.body.style.overflow = '';
      document.removeEventListener('keydown', onKey);
      if (opts.onClose) opts.onClose();
    }
    function onKey(e) { if (e.key === 'Escape' && openSheets[openSheets.length - 1] === api) { e.preventDefault(); close(); } }
    ov.addEventListener('click', function (e) {
      if (e.target === ov && opts.dismissible !== false) return close();
      if (e.target.closest && e.target.closest('[data-sheet-close]')) return close();
    });
    document.addEventListener('keydown', onKey);
    var api = { el: ov, body: body, foot: foot, close: close };
    openSheets.push(api);
    var first = ov.querySelector('input,select,textarea,button:not(.x)');
    if (first && window.matchMedia && window.matchMedia('(min-width:900px)').matches) { try { first.focus(); } catch (e) {} }
    return api;
  }

  function confirm(opts) {
    return new Promise(function (resolve) {
      var s = sheet({
        title: opts.title,
        subtitle: opts.subtitle || '',
        body: html`<p class="t-s" style="line-height:1.55">${opts.message}</p>
          ${opts.detail ? html`<div class="note ${opts.tone || 'warn'}" style="margin-top:14px">${icon('warn')}<div>${opts.detail}</div></div>` : ''}`,
        footerHtml: html`
          <button class="btn" data-no>${opts.cancelLabel || 'Cancelar'}</button>
          <button class="btn ${opts.danger ? 'btn-d' : 'btn-p'}" data-yes>${opts.confirmLabel || 'Confirmar'}</button>`,
        onClose: function () { resolve(false); }
      });
      s.foot.querySelector('[data-no]').onclick = function () { s.close(); };
      s.foot.querySelector('[data-yes]').onclick = function () {
        s.el.parentNode && s.el.parentNode.removeChild(s.el);
        document.body.style.overflow = '';
        openSheets = openSheets.filter(function (x) { return x.el !== s.el; });
        resolve(true);
      };
    });
  }

  /* ---------------- estados padrão ---------------- */
  function empty(iconName, title, text, actionHtml) {
    return html`<div class="empty">${icon(iconName)}<h3>${title}</h3><p>${text}</p>${actionHtml || ''}</div>`;
  }
  function skeleton(n) {
    var rows = [];
    for (var i = 0; i < (n || 3); i++) rows.push(html`<div class="card card-p"><div class="sk" style="width:58%"></div>
      <div class="sk" style="width:36%;margin-top:9px;height:11px"></div></div>`);
    return html`<div class="list">${rows}</div>`;
  }
  function badge(tone, label) { return html`<span class="bdg ${tone}"><span class="dot"></span>${label}</span>`; }
  function note(tone, text, title) {
    return html`<div class="note ${tone}">${icon(tone === 'bad' ? 'warn' : tone === 'warn' ? 'warn' : tone === 'ok' ? 'ok' : 'info')}
      <div>${title ? html`<b>${title}</b> ` : ''}${text}</div></div>`;
  }

  /* ---------------- datas ---------------- */
  /* "2026-12-07" é data pura, sem fuso. new Date() lê isso como meia-noite
   * UTC, e no Brasil (UTC-3) a conversão para hora local joga para o dia
   * anterior: o cliente escolhia 07/12 e lia 06/12. Data pura é
   * reformatada direto, sem passar por Date. */
  var SO_DATA = /^(\d{4})-(\d{2})-(\d{2})$/;
  function dateBR(iso) {
    if (!iso) return '—';
    var m = String(iso).match(SO_DATA);
    if (m) return m[3] + '/' + m[2] + '/' + m[1];
    var d = new Date(iso);
    if (isNaN(d)) return '—';
    return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
  }
  /* mesma armadilha: diferença entre data pura e instante precisa comparar
   * meia-noite local com meia-noite local */
  function paraLocal(iso) {
    var m = String(iso).match(SO_DATA);
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(iso);
  }
  function isoLocal(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function dateTimeBR(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d)) return '—';
    return dateBR(iso) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function daysBetween(aIso, bIso) {
    var a = paraLocal(aIso), b = paraLocal(bIso);
    return Math.floor((b - a) / 86400000);
  }
  function addDaysIso(iso, days) {
    var d = new Date(iso); d.setDate(d.getDate() + days); return d.toISOString();
  }
  function relative(iso) {
    if (!iso) return '—';
    var diff = daysBetween(iso, new Date().toISOString());
    if (diff === 0) return 'hoje';
    if (diff === 1) return 'ontem';
    if (diff > 1 && diff < 30) return 'há ' + diff + ' dias';
    if (diff < 0 && diff > -30) return 'em ' + Math.abs(diff) + ' dias';
    return dateBR(iso);
  }
  function todayIso() { return new Date().toISOString(); }

  return {
    esc: esc, raw: raw, html: html, render: render, safeUrl: safeUrl,
    icon: icon, toast: toast, sheet: sheet, confirm: confirm,
    empty: empty, skeleton: skeleton, badge: badge, note: note,
    dateBR: dateBR, dateTimeBR: dateTimeBR, daysBetween: daysBetween, isoLocal: isoLocal,
    addDaysIso: addDaysIso, relative: relative, todayIso: todayIso
  };
})();
