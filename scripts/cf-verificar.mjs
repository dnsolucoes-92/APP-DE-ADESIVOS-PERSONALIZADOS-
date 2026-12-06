// Conferência pós-publicação da versão Cloudflare, contra o endereço REAL.
// Não apaga nada. Grava só um pedido do site de teste, que é descartado no fim.
//
// Uso: node scripts/cf-verificar.mjs --url https://<endereço> --acesso acesso-proprietario-hml.txt
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const args = process.argv.slice(2);
const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
const url = (opt('--url') || '').replace(/\/$/, '');
const m = /#acesso=([A-Za-z0-9_-]{30,100})/.exec(readFileSync(opt('--acesso') || 'acesso-proprietario-hml.txt', 'utf8'));
if (!/^https:\/\//.test(url) || !m) { console.error('Uso: --url https://... --acesso <arquivo com o link do proprietário>'); process.exit(1); }
const code = m[1];

const resultados = [];
async function checar(nome, fn) {
  try { await fn(); resultados.push(['OK  ', nome]); }
  catch (e) { resultados.push(['FALHA', nome + ' → ' + (e && e.message || e)]); }
}
function exigir(cond, msg) { if (!cond) throw new Error(msg); }
const api = (method, path, body, extra = {}) => fetch(url + '/api/' + path, {
  method, headers: Object.assign({ cookie: 'dn_s=' + code, 'x-dn': '1', 'content-type': 'application/json' }, extra),
  body: body === undefined ? undefined : JSON.stringify(body)
});

const browser = await chromium.launch();
try {
  await checar('cabeçalhos de segurança no app', async () => {
    const r = await fetch(url + '/');
    exigir(r.status === 200, 'HTTP ' + r.status);
    exigir(r.headers.get('x-frame-options') === 'DENY', 'sem X-Frame-Options');
    exigir(r.headers.get('x-content-type-options') === 'nosniff', 'sem nosniff');
    exigir(r.headers.get('referrer-policy') === 'no-referrer', 'sem Referrer-Policy');
  });

  await checar('API sem sessão recusa (401) e gravação sem cabeçalho próprio recusa (403)', async () => {
    exigir((await fetch(url + '/api/me')).status === 401, 'me sem sessão não deu 401');
    const r = await fetch(url + '/api/doc/customers/c_x', { method: 'PUT', headers: { cookie: 'dn_s=' + code }, body: '{}' });
    exigir(r.status === 403, 'PUT sem x-dn deu ' + r.status);
  });

  await checar('proprietário: sessão válida, função owner', async () => {
    const me = await (await api('GET', 'me')).json();
    exigir(me.role === 'owner', 'função ' + me.role);
  });

  await checar('catálogo presente (empresa, tabela de preços, serviços)', async () => {
    const org = await (await api('GET', 'doc/org/profile')).json();
    const rules = await (await api('GET', 'col/rules')).json();
    const prods = await (await api('GET', 'col/products')).json();
    exigir(org.exists, 'sem empresa');
    exigir(rules.length > 0, 'sem tabela de preços');
    exigir(prods.length > 0, 'sem serviços');
  });

  let codigoTeste = null;
  await checar('orçamentador público no celular: abre, sem erro e sem rolagem horizontal', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const erros = [];
    page.on('pageerror', (e) => erros.push(String(e)));
    await page.goto(url + '/');
    await page.waitForSelector('[data-cli="servico"]', { timeout: 20000 });
    exigir(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'rolagem horizontal');
    exigir(!erros.length, erros.join('; '));
    await ctx.close();
  });

  await checar('pedido do site: a API recebe um código válido (teste, descartado em seguida)', async () => {
    const soma = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; } return ('0000000' + h.toString(16)).slice(-8); };
    const prods = await (await api('GET', 'col/products')).json();
    const corpo = [prods[0].id, '', '', '', 1, '', '', 0, '00000000', 'Verificacao automatica ' + Date.now(), '', 'teste de publicacao'].join('|');
    codigoTeste = 'DN1|' + corpo + '|' + soma(corpo);
    const r = await fetch(url + '/api/pedidos-site', { method: 'POST', headers: { 'x-dn': '1', 'content-type': 'application/json' }, body: JSON.stringify({ codigo: codigoTeste }) });
    exigir(r.status === 201, 'HTTP ' + r.status);
    const lista = await (await api('GET', 'pedidos-site')).json();
    const p = lista.find((x) => x.codigo === codigoTeste);
    exigir(p, 'pedido não apareceu na lista do gestor');
    const d = await api('POST', 'pedidos-site/' + p.id + '/status', { status: 'descartado' });
    exigir(d.status === 200, 'descartar deu ' + d.status);
  });

  await checar('arquivo de preços do cliente: formato certo, sem custo, margem ou imposto', async () => {
    const r = await fetch(url + '/precos-publicos.json');
    exigir(r.status === 200, 'HTTP ' + r.status);
    const t = await r.json();
    exigir(t.format === 'dn-precos-publicos' && t.services.length > 0, 'formato ou serviços');
    exigir(!/costCents|margin|taxes/i.test(JSON.stringify(t)), 'campo interno no arquivo público');
  });

  await checar('gestor: entra pelo link, cookie protegido, link do cliente no Painel, tela de Equipe', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const erros = [];
    page.on('pageerror', (e) => erros.push(String(e)));
    await page.goto(url + '/#acesso=' + code);
    await page.waitForFunction(() => window.Store && window.Store.state.ready, null, { timeout: 30000 });
    exigir(!/acesso=/.test(page.url()), 'o código ficou na barra de endereço');
    exigir(await page.evaluate(() => Store.state.role) === 'owner', 'não abriu como proprietário');
    const c = (await ctx.cookies()).find((x) => x.name === 'dn_s');
    exigir(c && c.httpOnly && c.secure && c.sameSite === 'Strict', 'cookie sem as proteções');
    await page.locator('[data-link-cliente-url]').waitFor({ timeout: 20000 });
    const link = await page.locator('[data-link-cliente-url]').innerText();
    exigir(link === url + '/#orcamento', 'link do cliente no Painel aponta para ' + link);
    await page.evaluate(() => { location.hash = '#/settings/team'; });
    await page.locator('[data-cfe-pessoa]').first().waitFor({ timeout: 20000 });
    exigir(!erros.length, erros.join('; '));
    await ctx.close();
  });
} finally {
  await browser.close();
}

for (const [s, n] of resultados) console.log(s, n);
const falhas = resultados.filter((r) => r[0] === 'FALHA').length;
console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
