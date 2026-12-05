// Prova de fidelidade: dist/ (montado de src/) deve ser idêntico byte a
// byte ao artifact original. Falha com código 1 se qualquer arquivo diferir.
// Quando o código passar a evoluir de propósito, este teste deixa de valer
// para index.html e o original vira apenas referência histórica.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';

const manifest = JSON.parse(readFileSync('build.manifest.json', 'utf8'));
const origDir = dirname(manifest.original);
const sha = f => createHash('sha256').update(readFileSync(f)).digest('hex');
const files = ['index.html', ...manifest.static.map(s => s.to)];
let ok = true;
for (const f of files) {
  const a = sha(join(origDir, f)), b = sha(join('dist', f));
  console.log(`${a === b ? 'IGUAL    ' : 'DIFERENTE'} ${f}  ${b}`);
  if (a !== b) ok = false;
}
if (!ok) { console.error('\nFALHOU: dist/ difere do original.'); process.exit(1); }
console.log('\nOK: dist/ é idêntico ao artifact original.');
