// Cria a chave de acesso do PROPRIETÁRIO no banco D1 e grava o link
// num arquivo local (fora do git). Uso:
//   node scripts/cf-acesso-proprietario.mjs --local  --url http://127.0.0.1:8787
//   node scripts/cf-acesso-proprietario.mjs --remote --url https://<endereço>                       (homologação)
//   node scripts/cf-acesso-proprietario.mjs --remote --env producao --url https://<endereço> --saida acesso-proprietario-producao.txt
// A chave só existe neste arquivo e no navegador de quem entrar. O banco guarda só o hash.
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const where = args.includes('--remote') ? '--remote' : '--local';
const url = (args[args.indexOf('--url') + 1] || '').replace(/\/$/, '');
const name = args.includes('--nome') ? args[args.indexOf('--nome') + 1] : 'Proprietário';
const persist = args.includes('--persist-to') ? ['--persist-to', args[args.indexOf('--persist-to') + 1]] : [];
const producao = args.includes('--env') && args[args.indexOf('--env') + 1] === 'producao';
const banco = producao ? 'dn-adesivos' : 'dn-adesivos-hml';
const envArgs = producao ? ['--env', 'producao'] : [];
const out = args.includes('--saida') ? args[args.indexOf('--saida') + 1] : 'acesso-proprietario.txt';
if (!/^https?:\/\//.test(url)) { console.error('Informe --url do app.'); process.exit(1); }

const code = randomBytes(32).toString('base64url');
const hash = createHash('sha256').update(code).digest('hex');
const userId = 'u_owner_' + randomBytes(4).toString('hex');
const now = new Date().toISOString();
const esc = (s) => String(s).replace(/'/g, "''");
const sql = `INSERT INTO access_keys (key_hash, user_id, name, is_owner, created_at, created_by) VALUES ('${hash}', '${userId}', '${esc(name)}', 1, '${now}', 'setup');`;

execFileSync('npx', ['wrangler', 'd1', 'execute', banco, where, '--command', sql, ...envArgs, ...persist], { cwd: 'backend', stdio: ['ignore', 'ignore', 'inherit'] });
writeFileSync(out, `Link de acesso do proprietário (não compartilhe):\n${url}/#acesso=${code}\n`, { mode: 0o600 });
console.log(`Chave do proprietário criada (${userId}). Link gravado em ${out}.`);
