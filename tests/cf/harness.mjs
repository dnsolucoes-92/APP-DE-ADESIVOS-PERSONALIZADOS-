// Sobe o Worker de verdade (workerd local, via wrangler dev) com um banco
// D1 local NOVO em pasta temporária, aplica as migrações e cria a chave
// do proprietário. Nada aqui fala com a conta da Cloudflare.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const BACKEND = join(ROOT, 'backend');
const npx = (args, opts = {}) => execFileSync('npx', args, { cwd: BACKEND, stdio: ['ignore', 'ignore', 'pipe'], ...opts });

export async function startWorker() {
  execFileSync(process.execPath, ['scripts/build-cf.mjs'], { cwd: ROOT, stdio: 'ignore' });
  const dir = mkdtempSync(join(tmpdir(), 'dn-cf-'));
  const persist = join(dir, 'state');
  npx(['wrangler', 'd1', 'migrations', 'apply', 'dn-adesivos-hml', '--local', '--persist-to', persist]);
  const port = 8800 + Math.floor(Math.random() * 800);
  const url = `http://127.0.0.1:${port}`;
  const saida = join(dir, 'acesso.txt');
  execFileSync(process.execPath, ['scripts/cf-acesso-proprietario.mjs', '--local', '--url', url, '--persist-to', persist, '--saida', saida],
    { cwd: ROOT, stdio: 'ignore' });
  const ownerLink = readFileSync(saida, 'utf8').split('\n')[1].trim();

  const proc = spawn('npx', ['wrangler', 'dev', '--local', '--ip', '127.0.0.1', '--port', String(port), '--persist-to', persist,
    '--show-interactive-dev-session=false'], { cwd: BACKEND, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = '';
  proc.stdout.on('data', (d) => { log += d; });
  proc.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(url + '/api/me'); if (r.status === 401) break; } catch (e) { /* subindo */ }
    if (i === 119) throw new Error('Worker não subiu:\n' + log.slice(-2000));
    await new Promise((r) => setTimeout(r, 500));
  }
  return {
    url, ownerLink, ownerCode: ownerLink.split('acesso=')[1], log: () => log,
    async close() {
      try { process.kill(-proc.pid, 'SIGTERM'); } catch (e) { /* já saiu */ }
      await new Promise((r) => setTimeout(r, 300));
      rmSync(dir, { recursive: true, force: true });
    }
  };
}
