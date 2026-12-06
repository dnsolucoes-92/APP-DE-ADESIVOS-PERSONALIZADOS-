// Coloca o CATÁLOGO inicial num banco novo da versão Cloudflare (homologação):
// empresa, tabela de preços de referência e os serviços do arquivo de preços
// público. Nenhum dado de cliente. Só grava o que ainda NÃO existe: rodar de
// novo não sobrescreve nada (nem o que o proprietário já ajustou).
//
// Uso: node scripts/cf-semear-catalogo.mjs --url https://<endereço> --acesso acesso-proprietario-hml.txt
// O código do proprietário é lido do arquivo (nunca passado na linha de comando).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Seed = require('../src/core/seed.js');
const args = process.argv.slice(2);
const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
const url = (opt('--url') || '').replace(/\/$/, '');
const arquivo = opt('--acesso') || 'acesso-proprietario-hml.txt';
if (!/^https?:\/\//.test(url)) { console.error('Informe --url do app.'); process.exit(1); }
const m = /#acesso=([A-Za-z0-9_-]{30,100})/.exec(readFileSync(arquivo, 'utf8'));
if (!m) { console.error('Não achei o link de acesso em ' + arquivo); process.exit(1); }
const code = m[1];

async function api(method, path, body) {
  const r = await fetch(url + '/api/' + path, {
    method, headers: { cookie: 'dn_s=' + code, 'x-dn': '1', 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${path}: HTTP ${r.status} ${JSON.stringify(j)}`);
  return j;
}

const me = await api('GET', 'me');
if (me.role !== 'owner') { console.error('O link informado não é do proprietário.'); process.exit(1); }

const pub = JSON.parse(readFileSync(new URL('../public/precos-publicos.json', import.meta.url), 'utf8'));
const docs = { 'org/profile': Seed.organization, 'rules/rule_v1': Seed.priceRuleV1 };
for (const p of Seed.products) docs['products/' + p.id] = p;
for (const sv of pub.services) {
  docs['products/' + sv.id] = Object.assign({ organizationId: Seed.ORG_ID, status: 'active', costCents: 0, minBillableMm2: 0 }, sv);
}

let criados = 0, mantidos = 0;
for (const [path, data] of Object.entries(docs)) {
  const atual = await api('GET', 'doc/' + path);
  if (atual.exists) { mantidos++; continue; }
  await api('PUT', 'doc/' + path, data);
  criados++;
}
console.log(`Catálogo: ${criados} documento(s) criado(s), ${mantidos} já existia(m) e ficaram como estavam.`);
