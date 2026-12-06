// Monta dist-cf/: a versão do app que roda na Cloudflare.
// É o MESMO dist/index.html do artifact, com o adaptador da plataforma
// carregado antes do app. Nada de src/ é duplicado.
import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

execFileSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit' });

const OUT = 'dist-cf';
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync('dist', OUT, { recursive: true });

const html = readFileSync('dist/index.html', 'utf8');
const anchor = '<meta charset="utf-8">';
if (!html.includes(anchor)) throw new Error('build-cf: não achei <meta charset> em dist/index.html');
const tag = '<script src="/plataforma-cf.js"></script>\n<script src="/pedidos-site.js" defer></script>\n<script src="/equipe.js" defer></script>';
writeFileSync(`${OUT}/index.html`, html.replace(anchor, `${anchor}\n${tag}`));
cpSync('src/platform/cf-adapter.js', `${OUT}/plataforma-cf.js`);
cpSync('src/platform/cf-pedidos-site.js', `${OUT}/pedidos-site.js`);
cpSync('src/platform/cf-equipe.js', `${OUT}/equipe.js`);

// Cabeçalhos de segurança dos arquivos estáticos (Workers Static Assets).
writeFileSync(`${OUT}/_headers`, [
  '/*',
  '  X-Content-Type-Options: nosniff',
  '  Referrer-Policy: no-referrer',
  '  X-Frame-Options: DENY',
  '  Permissions-Policy: camera=(), microphone=(), geolocation=()',
  '/index.html',
  '  Cache-Control: no-cache',
  '/',
  '  Cache-Control: no-cache',
  '/plataforma-cf.js',
  '  Cache-Control: no-cache',
  '/pedidos-site.js',
  '  Cache-Control: no-cache',
  '/equipe.js',
  '  Cache-Control: no-cache',
  '/precos-publicos.json',
  '  Cache-Control: no-cache',
  ''
].join('\n'));

if (!existsSync(`${OUT}/precos-publicos.json`)) throw new Error('build-cf: precos-publicos.json ausente');
console.log('dist-cf/ pronto');
