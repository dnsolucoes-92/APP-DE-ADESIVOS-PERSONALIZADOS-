/* ===== NÚCLEO ===== */
/* =====================================================================
 * DN ADESIVOS — NÚCLEO DE DOMÍNIO
 * Puro, determinístico, sem I/O, sem Date.now(), sem ponto flutuante
 * para dinheiro. Toda moeda em centavos inteiros (BRL).
 * Todo percentual em basis points inteiros (bps): 10000 bps = 100%.
 * Este mesmo arquivo roda em Node (testes) e no navegador (aplicação).
 * ===================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Domain = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------------------------------------------------------
   * 1. ARITMÉTICA MONETÁRIA
   * Ponto flutuante binário não representa 0,1 exatamente. Somar
   * centavos como float acumula erro e a margem vaza. Tudo inteiro.
   * ------------------------------------------------------------- */
  var BPS = 10000;

  function isInt(n) { return typeof n === 'number' && Number.isInteger(n); }

  function reqInt(n, field) {
    if (!isInt(n)) throw new TypeError('valor inteiro obrigatório em "' + field + '", recebido: ' + JSON.stringify(n));
    return n;
  }

  function intOr(n, fallback) { return isInt(n) ? n : fallback; }

  // Divisão com arredondamento meio-para-cima, estável para negativos.
  function roundDiv(num, den) {
    if (den === 0) throw new RangeError('divisão por zero');
    if (num >= 0) return Math.floor((num + Math.floor(den / 2)) / den);
    return -Math.floor((-num + Math.floor(den / 2)) / den);
  }

  function ceilDiv(num, den) {
    if (den === 0) throw new RangeError('divisão por zero');
    return Math.ceil(num / den);
  }

  // Percentual (bps) de um valor em centavos.
  function pct(cents, bps) { return roundDiv(cents * bps, BPS); }

  // Arredonda para cima até o próximo múltiplo de step (política comercial).
  function ceilToStep(cents, step) {
    if (!step || step <= 1) return cents;
    return Math.ceil(cents / step) * step;
  }

  function sumCents(list) {
    var t = 0;
    for (var i = 0; i < list.length; i++) t += list[i];
    return t;
  }

  function formatBRL(cents) {
    var neg = cents < 0;
    var v = Math.abs(cents);
    var reais = Math.floor(v / 100);
    var cent = v % 100;
    var s = String(reais).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (neg ? '-' : '') + 'R$ ' + s + ',' + (cent < 10 ? '0' + cent : String(cent));
  }

  function formatBps(bps) {
    var sign = bps < 0 ? '-' : '';
    var a = Math.abs(bps);
    var whole = Math.floor(a / 100);
    var frac = a % 100;
    return sign + whole + (frac ? ',' + (frac < 10 ? '0' + frac : frac) : '') + '%';
  }

  /* Markup é RAZÃO preço/custo (20000 bps = 2,00x), nunca percentual.
   * Exibir markup como "239%" ao lado de margem "48%" é o convite ao erro
   * que já custou dinheiro em planilha de gráfica. */
  function formatMultiplier(bps) {
    if (bps === null || bps === undefined) return '—';
    var whole = Math.floor(bps / BPS);
    var frac = Math.round((bps % BPS) / 100);
    if (frac === 100) { whole += 1; frac = 0; }
    return whole + ',' + (frac < 10 ? '0' + frac : frac) + 'x';
  }

  // Converte texto digitado ("1.234,56", "1234.56", "R$ 90") em centavos.
  function parseMoneyToCents(text) {
    if (isInt(text)) return text;
    if (typeof text !== 'string') return null;
    var s = text.trim().replace(/[R$\s ]/gi, '');
    if (!s) return null;
    var hasComma = s.indexOf(',') >= 0, hasDot = s.indexOf('.') >= 0;
    if (hasComma && hasDot) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (hasComma) s = s.replace(',', '.');
    if (!/^-?\d*(\.\d*)?$/.test(s)) return null;
    var parts = s.split('.');
    var intPart = parts[0] === '' || parts[0] === '-' ? parts[0] + '0' : parts[0];
    var frac = (parts[1] || '').slice(0, 3);
    var negative = intPart.charAt(0) === '-';
    if (negative) intPart = intPart.slice(1);
    var centsFrac;
    if (frac.length === 0) centsFrac = 0;
    else if (frac.length === 1) centsFrac = parseInt(frac, 10) * 10;
    else if (frac.length === 2) centsFrac = parseInt(frac, 10);
    else centsFrac = roundDiv(parseInt(frac, 10), 10);
    var total = parseInt(intPart, 10) * 100 + centsFrac;
    if (!isFinite(total)) return null;
    return negative ? -total : total;
  }

  // Percentual digitado ("80", "80,5", "80.5%") -> bps
  function parsePercentToBps(text) {
    if (isInt(text)) return text * 100;
    if (typeof text !== 'string') return null;
    var s = text.trim().replace(/[%\s ]/g, '').replace(',', '.');
    if (!s || !/^-?\d*(\.\d*)?$/.test(s)) return null;
    var f = parseFloat(s);
    if (!isFinite(f)) return null;
    return Math.round(f * 100);
  }

  /* ---------------------------------------------------------------
   * 2. GEOMETRIA
   * Área calculada em mm² inteiro. Conversão para m² acontece uma
   * única vez, dentro do cálculo de custo, com um só arredondamento.
   * ------------------------------------------------------------- */
  var MM2_PER_M2 = 1000000;

  function areaMm2(widthMm, heightMm) {
    return reqInt(widthMm, 'widthMm') * reqInt(heightMm, 'heightMm');
  }

  // custo = área(mm²) * preço_por_m²(centavos) / 1.000.000
  function costFromAreaMm2(mm2, costPerM2Cents) {
    return roundDiv(mm2 * costPerM2Cents, MM2_PER_M2);
  }

  /* Em português "6,000 m²" se lê como seis mil metros quadrados. Zero à
   * direita sai fora: 6 m², 0,5 m², 0,96 m². Continua tudo em inteiro,
   * sem ponto flutuante. */
  function mm2ToM2Text(mm2) {
    var milli = roundDiv(mm2, 1000); // m² * 1000
    var neg = milli < 0;
    if (neg) milli = -milli;
    var whole = Math.floor(milli / 1000);
    var frac = milli % 1000;
    var dec = String(frac + 1000).slice(1).replace(/0+$/, '');
    return (neg ? '-' : '') + whole + (dec ? ',' + dec : '') + ' m²';
  }

  /* ---------------------------------------------------------------
   * 3. IDENTIFICADORES FISCAIS (dígitos verificadores reais)
   * ------------------------------------------------------------- */
  function onlyDigits(s) { return String(s || '').replace(/\D/g, ''); }

  function isValidCPF(value) {
    var c = onlyDigits(value);
    if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
    var i, sum = 0, rest;
    for (i = 1; i <= 9; i++) sum += parseInt(c.substring(i - 1, i), 10) * (11 - i);
    rest = (sum * 10) % 11; if (rest === 10 || rest === 11) rest = 0;
    if (rest !== parseInt(c.substring(9, 10), 10)) return false;
    sum = 0;
    for (i = 1; i <= 10; i++) sum += parseInt(c.substring(i - 1, i), 10) * (12 - i);
    rest = (sum * 10) % 11; if (rest === 10 || rest === 11) rest = 0;
    return rest === parseInt(c.substring(10, 11), 10);
  }

  function isValidCNPJ(value) {
    var c = onlyDigits(value);
    if (c.length !== 14 || /^(\d)\1{13}$/.test(c)) return false;
    var calc = function (len) {
      var nums = c.substring(0, len), pos = len - 7, sum = 0;
      for (var i = len; i >= 1; i--) {
        sum += parseInt(nums.charAt(len - i), 10) * pos--;
        if (pos < 2) pos = 9;
      }
      var r = sum % 11;
      return r < 2 ? 0 : 11 - r;
    };
    return calc(12) === parseInt(c.charAt(12), 10) && calc(13) === parseInt(c.charAt(13), 10);
  }

  function isValidDocument(value) {
    var c = onlyDigits(value);
    if (c.length === 11) return isValidCPF(c);
    if (c.length === 14) return isValidCNPJ(c);
    return false;
  }

  function formatDocument(value) {
    var c = onlyDigits(value);
    if (c.length === 11) return c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
    if (c.length === 14) return c.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
    return value || '';
  }

  function isValidEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || '').trim()); }

  function formatPhone(v) {
    var d = onlyDigits(v);
    if (d.length === 11) return d.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
    if (d.length === 10) return d.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
    return v || '';
  }

  return {
    BPS: BPS, MM2_PER_M2: MM2_PER_M2,
    isInt: isInt, reqInt: reqInt, intOr: intOr,
    roundDiv: roundDiv, ceilDiv: ceilDiv, pct: pct, ceilToStep: ceilToStep, sumCents: sumCents,
    formatBRL: formatBRL, formatBps: formatBps, formatMultiplier: formatMultiplier,
    parseMoneyToCents: parseMoneyToCents, parsePercentToBps: parsePercentToBps,
    areaMm2: areaMm2, costFromAreaMm2: costFromAreaMm2, mm2ToM2Text: mm2ToM2Text,
    onlyDigits: onlyDigits, isValidCPF: isValidCPF, isValidCNPJ: isValidCNPJ,
    isValidDocument: isValidDocument, formatDocument: formatDocument,
    isValidEmail: isValidEmail, formatPhone: formatPhone
  };
});
