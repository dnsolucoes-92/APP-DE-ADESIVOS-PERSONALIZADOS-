# Registro de decisões arquiteturais

Decisões anteriores à migração foram reconstruídas a partir dos comentários do próprio código (a conversa original não foi preservada). Elas estão marcadas como **herdadas**.

---

## ADR-001 · Dinheiro em centavos inteiros e percentual em basis points (herdada)
**Contexto:** ponto flutuante não representa 0,1 exatamente, e o erro acumulado "vaza" margem.
**Decisão:** toda moeda é `int` em centavos e todo percentual é `int` em bps. Área em mm² inteiros, convertida uma única vez.
**Fonte:** cabeçalho de `src/core/domain.js`.

## ADR-002 · O sistema não calcula preço de venda (herdada)
**Decisão:** o preço é sempre digitado pelo proprietário. Custo é opcional e serve só para mostrar margem; sem custo, a margem não é exibida.
**Fonte:** cabeçalho de `src/core/pricing.js`.

## ADR-003 · Núcleo puro e testável em Node (herdada)
**Decisão:** `domain`, `pricing`, `rbac`, `workflow` e `publico` não fazem I/O nem usam `Date.now()`, e expõem UMD (`module.exports` no Node, global no navegador).
**Consequência:** os testes de regra de negócio rodam sem navegador.

## ADR-004 · Um único HTML na plataforma Claude Artifacts (herdada)
**Decisão:** sem servidor próprio; banco, identidade e arquivos vêm da plataforma.
**Consequências:** custo zero de infraestrutura; limitações listadas em `AUDITORIA.md` §4 (permissão fina só no navegador, sem webhook, sem auditoria inviolável).

## ADR-005 · O pedido público viaja como código DN1 pelo WhatsApp e é recalculado (herdada)
**Contexto:** o visitante não tem banco.
**Decisão:** o pedido é serializado em campos separados por `|` com soma de verificação FNV. O gestor sempre recalcula com a tabela vigente; o total do cliente é só referência.

---

## ADR-006 · Migração por extração byte a byte (2026-12-05)
**Contexto:** só existia o HTML publicado; os ~15 arquivos-fonte e os 291 testes originais não foram preservados.
**Decisão:** dividir o HTML original por intervalos de linha em `src/` e remontar com concatenação pura (`scripts/build.mjs`, sem transpilação nem minificação), provando com sha256 que `dist/index.html` é idêntico ao original (`npm run verify`).
**Alternativas descartadas:** reescrever em framework (perderia a fidelidade e não teria como provar equivalência); minificar ou transpilar (impediria a comparação byte a byte).
**Consequência:** nada foi inventado nem perdido. Enquanto o código não for alterado de propósito, `npm run verify` deve passar.

## ADR-007 · O que acontece com `verify` quando o código mudar de propósito (2026-12-05)
**Decisão:** a primeira alteração intencional em `src/` fará `npm run verify` falhar, e isso é esperado. Nesse commit:
1. o original continua intacto em `original/` como referência histórica;
2. o script passa a comparar `dist/` com a **última versão publicada** do artifact (que deve ser copiada para `original/` a cada publicação, com o número da versão no nome da pasta);
3. a mudança é registrada em `CHANGELOG.md`.

## ADR-008 · Suíte de testes reconstruída, sem dependências de execução (2026-12-05)
**Decisão:** `node:test` para o núcleo e Playwright (única dependência de desenvolvimento) para a interface. Os testes do gestor usam um **dublê da plataforma** (banco em memória) declarado em `tests/e2e/harness.mjs`.
**Limite:** o dublê prova a lógica do app, não o comportamento da plataforma real. Um bug conhecido (I-01) fica registrado como teste `todo` até ser corrigido.

## ADR-009 · Nenhuma correção durante a auditoria inicial (2026-12-05)
**Decisão:** os problemas encontrados ficam registrados em `AUDITORIA.md` com evidência e correção proposta, mas não são corrigidos nesta etapa. Correções só com autorização do proprietário, uma por commit, cada uma com teste.
