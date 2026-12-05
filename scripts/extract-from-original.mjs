// Extrai src/ do HTML original, por intervalos de linha do build.manifest.json.
// Uso único (já executado); mantido para auditoria e reprodutibilidade.
// Não sobrescreve arquivos existentes, a menos que receba --force.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

const manifest = JSON.parse(readFileSync('build.manifest.json', 'utf8'));
const force = process.argv.includes('--force');
// Divide mantendo o \n no fim de cada linha (a última linha pode não ter).
const lines = readFileSync(manifest.original, 'utf8').match(/[^\n]*\n|[^\n]+$/g);

let expected = 1;
for (const p of manifest.parts) {
  const [a, b] = p.lines;
  if (a !== expected) throw new Error(`Buraco ou sobreposição antes de ${p.file}: esperado ${expected}, veio ${a}`);
  expected = b + 1;
  if (existsSync(p.file) && !force) { console.log('mantido  ', p.file); continue; }
  mkdirSync(dirname(p.file), { recursive: true });
  writeFileSync(p.file, lines.slice(a - 1, b).join(''));
  console.log('extraído ', p.file);
}
if (expected - 1 !== lines.length) throw new Error(`Manifesto cobre ${expected - 1} de ${lines.length} linhas`);
