# DN Adesivos

Sistema de orçamento, venda e gestão de serviços de instalação de adesivos da **DN Soluções Personalizadas**.

- **Gestor** (uso interno): orçamentos, pedidos, sinal e saldo, produção, aprovação de arte, entrega, clientes, tabela de preços, equipe, auditoria, backup e cobrança por link InfinitePay.
- **Orçamentador público** (cliente, no celular): escolhe o serviço, informa a medida e a região, vê o valor e envia o pedido pelo WhatsApp.

Hoje o app roda publicado como Claude Artifact:
https://claude.ai/artifact/JFUTxxrm8cbuxAyCddQoPR

Versão Cloudflare em **produção**: https://dn-adesivos.dn-grafica.workers.dev (link para clientes: `/#orcamento`)
Homologação (testes, sem dados de clientes): https://dn-adesivos-hml.dn-grafica.workers.dev

> **Estado do repositório:** fonte recuperada do artifact (versão `1796427845-f9e0`) e evoluída; versão publicada atual do artifact: `1796529089-0138`, com fidelidade byte a byte comprovada. Os arquivos-fonte e os testes originais não foram preservados; a suíte de testes atual foi reconstruída. Veja `docs/AUDITORIA.md`.

## Estrutura

```
original/                 artifact publicado, intocado, com SHA256SUMS (não editar)
src/
  core/                   regras de negócio puras (domínio, preço, permissões, fluxos, tabela pública)
  app/                    persistência, interface e telas
  styles/  shell/         CSS e moldura do HTML
src/platform/             adaptador da versão Cloudflare (não entra no artifact)
backend/                  API (Worker), esquema do banco D1 e configuração
public/                   precos-publicos.json e imagens
platform/                 declaração do artifact (regras de acesso do banco no servidor)
scripts/                  build, verificação de fidelidade, servidor local, extração
tests/unit/               testes do núcleo (node:test)
tests/e2e/                testes no navegador (Playwright/Chromium)
tests/cf/                 versão Cloudflare: app real contra Worker real
docs/                     regras de negócio, auditoria, arquitetura, decisões
build.manifest.json       ordem de montagem de dist/index.html
```

## Instalação

Requisitos: Node.js 20 ou superior.

```bash
npm install                          # instala o Playwright (só para os testes de interface)
npx playwright install chromium      # baixa o navegador dos testes, se ainda não tiver
```

O app não tem dependências de execução nem variáveis de ambiente (ver `.env.example`). O `wrangler` só é usado para a versão Cloudflare.

## Comandos

| Comando | O que faz |
|---|---|
| `npm run build` | Monta `dist/` a partir de `src/` e `public/` |
| `npm run verify` | Monta e prova que `dist/` é idêntico ao artifact original |
| `npm start` | Monta e serve em http://127.0.0.1:8080 (abre o **orçamentador público**; o gestor precisa do banco da plataforma) |
| `npm test` | Testes do núcleo |
| `npm run test:e2e` | Testes no Chromium |
| `npm run build:cf` / `npm run cf:dev` | Monta e sobe localmente a versão Cloudflare (ver `docs/BACKEND.md`) |
| `npm run test:cf` | App real contra o Worker e o banco D1 locais |
| `node scripts/cf-verificar.mjs --url <endereço>` | Conferência pós-publicação no endereço real |
| `npm run check` | Tudo acima |

## Como alterar e publicar

1. Edite os arquivos em `src/` (nunca `original/` nem `dist/`).
2. `npm run check`. Antes de qualquer alteração, `verify` passa. Depois da primeira alteração intencional, siga a ADR-007 em `docs/DECISOES.md`.
3. Publique `dist/` no artifact (`index.html`, `precos-publicos.json`, `assets/`). **Os dados de produção ficam no banco do artifact**: republicar o código não apaga dados, mas mudanças no formato dos dados precisam de plano de migração.
4. Copie a versão publicada para `original/artifact-<versão>/` e registre em `CHANGELOG.md`.

## Documentação

- `docs/REGRAS-DE-NEGOCIO.md`: regras que não mudam sem autorização, com o teste de cada uma
- `docs/AUDITORIA.md`: problemas encontrados, limitações e o que está ou não verificado
- `docs/ARQUITETURA.md`: módulos, dados, fluxos e evolução recomendada
- `docs/DECISOES.md`: decisões arquiteturais
- `docs/PROPOSTA-BACKEND.md`: backend próprio sem custo (aprovada)
- `docs/BACKEND.md`: como o backend funciona, o que ele garante e o que ainda não

## Segurança e dados

- Nunca versione backups (`dn-gestao-adesivos*.json`): eles têm dados de clientes. O `.gitignore` bloqueia esses arquivos.
- Nunca coloque chave de API de pagamento no código: o app roda no navegador. O link InfinitePay usa só a InfiniteTag pública.
- No artifact, as funções de equipe só são aplicadas no navegador (`docs/AUDITORIA.md`, C-02). Não dê acesso de edição do artifact a quem não deve ver tudo. Na versão Cloudflare, o servidor confere a função em toda gravação e o proprietário gerencia os acessos pela tela de Equipe.
