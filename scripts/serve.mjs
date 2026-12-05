// Servidor estático mínimo para dist/. Sem a plataforma Claude (sem
// window.claude), o app abre o ORÇAMENTADOR PÚBLICO, que funciona sozinho
// com precos-publicos.json. O gestor precisa do banco da plataforma.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { pathToFileURL } from 'node:url';

const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };

export async function startServer(root = 'dist', port = 0) {
  const server = createServer(async (req, res) => {
    let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    if (path.endsWith('/')) path += 'index.html';
    try {
      const body = await readFile(join(root, path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
      res.end(body);
    } catch { res.writeHead(404); res.end('não encontrado'); }
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise((r) => server.close(r)) };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { url } = await startServer('dist', Number(process.env.PORT) || 8080);
  console.log(`DN Adesivos em ${url}  (orçamentador público; Ctrl+C para sair)`);
}
