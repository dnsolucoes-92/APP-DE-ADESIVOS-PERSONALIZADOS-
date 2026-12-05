# Arquitetura — DN Adesivos

## Visão geral

O aplicativo é **um único arquivo HTML** (CSS e JavaScript embutidos, sem framework e sem dependências de execução) que roda dentro da plataforma **Claude Artifacts**. A plataforma fornece banco de dados, identidade do usuário, armazenamento de arquivos, downloads e instalação como app (`window.claude.use(...)`).

O mesmo arquivo tem **dois modos**, decididos na inicialização (`src/app/90-boot.js`):

| Modo | Quando | O que faz |
|---|---|---|
| **Gestor** | Quem abre com conta Claude e com acesso ao banco | Operação completa: orçamentos, pedidos, produção, clientes, configuração, auditoria, backup |
| **Orçamentador público** | Visitante sem banco (sem conta, ou fora da plataforma), ou `#orcamento` | Cliente monta o pedido no celular com a tabela de `precos-publicos.json` e envia pelo WhatsApp com um código DN1 |

`#gestor` força o gestor; `#orcamento` força o orçamentador.

## Mapa de módulos

O build concatena os arquivos abaixo, nesta ordem, em `dist/index.html` (fonte da verdade: `build.manifest.json`). A coluna "linhas" é a origem de cada um no HTML original.

| Arquivo | Global | Linhas | Responsabilidade |
|---|---|---|---|
| `src/shell/10-head.html` | — | 1–12 | `<head>`, metadados, ícones |
| `src/styles/10-design-system.css` | — | 13–323 | Tokens e componentes do gestor |
| `src/styles/20-orcamentador-cliente.css` | — | 324–446 | Estilos do orçamentador público |
| `src/shell/20-body.html` | — | 447–457 | `<body>`, tela de carregamento |
| `src/core/domain.js` | `Domain` | 458–675 | Dinheiro em centavos, bps, área, CPF/CNPJ, formatação. **Puro** |
| `src/core/pricing.js` | `Pricing` | 676–930 | Motor de preço e deslocamento. **Puro** |
| `src/core/rbac.js` | `Rbac` | 931–1055 | Matriz de permissões e limites de desconto. **Puro** |
| `src/core/workflow.js` | `Workflow` | 1056–1268 | Máquinas de estado de orçamento e pedido, com travas. **Puro** |
| `src/core/publico.js` | `Publico` | 1269–1404 | Tabela pública, impressão digital, link InfinitePay. **Puro** |
| `src/core/seed.js` | `Seed` | 1405–1542 | Estrutura inicial (sem preços inventados) |
| `src/app/20-store.js` | `Store` | 1543–2150 | Persistência, escopo de organização, identidade, auditoria, upload, instalação, backup |
| `src/app/30-ui.js` | `UI` | 2151–2369 | Escape de HTML, ícones, modais, avisos, datas |
| `src/app/40-app-shell-catalogo.js` | `App` | 2370–2971 | Navegação, painel, catálogo, configurador de item |
| `src/app/50-comercial-orcamentos.js` | `Commerce` | 2972–3689 | Item com snapshot, orçamentos, totais, conversão em pedido |
| `src/app/51-comercial-pedidos-clientes.js` | (estende `Commerce`) | 3690–4124 | Pedidos, pagamentos, clientes |
| `src/app/60-operacao-producao-precos.js` | `Ops` | 4125–4516 | Fila de produção, tabela de preços |
| `src/app/61-operacao-produtos-equipe.js` | (estende `Ops`) | 4517–4886 | Serviços, equipe, empresa, auditoria |
| `src/app/65-app-backup.js` | — | 4887–5110 | Telas de instalação e backup |
| `src/app/70-orcamentador-gestor.js` | — | 5111–5438 | Publicação da tabela e importação do código DN1 |
| `src/app/71-infinitepay.js` | — | 5439–5519 | Cobrança por link InfinitePay |
| `src/app/72-documento-proposta.js` | — | 5520–5723 | Proposta para impressão/PDF e WhatsApp |
| `src/app/75-cliente.js` | `Cliente` | 5724–6393 | Orçamentador público |
| `src/app/90-boot.js` | — | 6394–6491 | Inicialização e escolha de modo |
| `src/shell/90-tail.html` | — | 6492 | Fechamento do HTML |

**Sobre os nomes:** os 6 módulos de `src/core/` têm o nome original comprovado (o próprio código faz `require('./domain.js')` e `require('./rbac.js')`). Os nomes de `src/app/` foram **deduzidos**: sabemos que existiam `20-store.js`, `30-ui.js`, telas de 40 a 70 e `75-cliente.js`, mas não a divisão exata das telas.

## Dados (banco da plataforma)

| Coleção / documento | Conteúdo | Gravação no servidor |
|---|---|---|
| `org/profile` | Empresa, prazos, sinal, contato, InfiniteTag | dono |
| `rules/*` | Versões da tabela de preços | dono |
| `memberships/*` | Função de cada pessoa | dono |
| `products/*` | Serviços | edição |
| `customers/*` | Clientes | edição |
| `quotes/*` | Orçamentos, com itens e snapshot de preço | edição |
| `orders/*` | Pedidos | edição |
| `payments/*` | Lançamentos de pagamento (o saldo é sempre recalculado a partir deles) | edição |
| `counters/seq` | Numeração por ano | edição |
| `audit/*` | Trilha de auditoria | edição |

Toda entidade carrega `organizationId = 'org_dn'` e toda leitura filtra por ele, o que prepara uma migração para Postgres com RLS.

## Fluxo do pedido público

```
Cliente (celular, sem conta)               Proprietário (gestor)
 precos-publicos.json ──► motor Pricing      cola o código DN1
 monta o pedido ─► WhatsApp com DN1 ───────► decodifica e confere a soma
                                             RECALCULA com a tabela viva
                                             mostra a diferença, se houver
                                             cria cliente e orçamento
```

## Evolução recomendada (não iniciada; precisa de autorização)

| Fase | Objetivo | O que muda |
|---|---|---|
| 0 (feita) | Fonte versionada, testes, documentação | Nada no app |
| 1 | Corrigir I-01, I-02, I-03, M-01, M-02 | Ajustes pequenos em `src/app`, com testes |
| 2 | Backend próprio (ex.: Postgres gerenciado com RLS + API) | Trocar só a camada `Store` (o resto do app não fala com o banco). Permissão validada no servidor, auditoria somente-acréscimo, backup automático, numeração por SEQUENCE |
| 3 | Login próprio e equipe | Substitui `claude.use('user')` |
| 4 | Webhook de pagamento | Confirmação automática do sinal e do saldo |

A fase 2 é a de maior impacto e custo, e envolve decisões de fornecedor e de custo mensal. Ela será apresentada à parte, com estimativa, antes de qualquer implementação.
