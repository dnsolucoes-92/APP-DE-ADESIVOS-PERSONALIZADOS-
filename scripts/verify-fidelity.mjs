// Prova de fidelidade: dist/ (montado de src/) deve ser idêntico byte a
// byte à ÚLTIMA VERSÃO PUBLICADA no artifact (manifest.baseline; sem ela,
// o original extraído). Falha com código 1 se qualquer arquivo diferir.
// Depois de mudar src/ de propósito, o esperado é falhar até publicar e
// registrar a nova versão em original/ (ADR-007).
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';

const manifest = JSON.parse(readFileSync('build.manifest.json', 'utf8'));
const origDir = dirname(manifest.baseline || manifest.original);
console.log('Comparando com ' + origDir + '\n');
const sha = f => createHash('sha256').update(readFileSync(f)).digest('hex');
const files = ['index.html', ...manifest.static.map(s => s.to)];
let ok = true;
for (const f of files) {
  const a = sha(join(origDir, f)), b = sha(join('dist', f));
  console.log(`${a === b ? 'IGUAL    ' : 'DIFERENTE'} ${f}  ${b}`);
  if (a !== b) ok = false;
}
if (!ok) { console.error('\nFALHOU: dist/ difere da versão publicada. Se a mudança foi intencional, publique e registre a nova versão (ADR-007).'); process.exit(1); }
console.log('\nOK: dist/ é idêntico à versão publicada (' + origDir + ').');
