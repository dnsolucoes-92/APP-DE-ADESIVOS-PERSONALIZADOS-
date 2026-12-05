// Monta dist/ a partir de src/ e public/, na ordem do build.manifest.json.
// Sem dependências, sem transformação: concatenação pura, para que o
// resultado possa ser comparado byte a byte com o original (npm run verify).
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

const manifest = JSON.parse(readFileSync('build.manifest.json', 'utf8'));
const out = 'dist';
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const html = manifest.parts.map(p => readFileSync(p.file)).reduce((a, b) => Buffer.concat([a, b]));
writeFileSync(join(out, 'index.html'), html);
for (const s of manifest.static) {
  mkdirSync(dirname(join(out, s.to)), { recursive: true });
  copyFileSync(s.from, join(out, s.to));
}
console.log(`dist/index.html: ${html.length} bytes, ${manifest.parts.length} partes`);
