# Proposta: backend próprio sem custo

**Condição do proprietário:** custo zero. **Status:** aprovada pelo proprietário. Etapas 1 a 4 implementadas; publicado em homologação em 2026-12-06 (ver `docs/BACKEND.md`). Falta o ensaio com o backup real e a produção.

## O que o backend resolve

| Problema | Hoje (Claude Artifacts) | Com backend |
|---|---|---|
| C-01 · Dados sem backup automático | Backup manual | Banco com restauração automática para qualquer minuto dos últimos 7 dias, mais exportação diária |
| C-02 · Funções da equipe só no navegador | Qualquer editor grava tudo | Cada gravação é validada no servidor pela função da pessoa |
| I-06 · Auditoria apagável | Mesma regra das demais coleções | Auditoria somente-acréscimo |
| I-08 · Numeração sem transação | Mitigação | Numeração atômica no banco |
| Pedido do site | O cliente manda código pelo WhatsApp e alguém cola no gestor | ✅ Implementado (local): o pedido entra direto na lista "Pedidos do site" e o WhatsApp continua funcionando |

## Opções avaliadas (dez/2026)

| | **Cloudflare (Workers + D1 + Pages)** | Supabase (plano Free) | Ficar no Claude Artifacts |
|---|---|---|---|
| Custo | R$ 0, sem cartão | R$ 0 | R$ 0 |
| Pausa por inatividade | Não | **Sim**: pausa depois de 7 dias de pouca atividade | Não |
| Backup automático | **Restauração para qualquer minuto dos últimos 7 dias** (Time Travel) | Não incluso no Free (backup diário é do plano Pro, US$ 25/mês) | Não |
| Ao estourar o limite | As consultas falham até o dia seguinte (**nunca cobra**) | Restrições ou pausa | — |
| Limites relevantes | 500 MB por banco; limites diários de leitura e escrita muito acima do uso de uma gráfica (o banco atual tem 15 KB) | 500 MB; 2 projetos ativos | 25 mil documentos |
| Você já usa | **Sim**: 4 bancos DN na sua conta (limite gratuito: 10) | Não verificado | Sim |
| Login da equipe | Link de acesso próprio (ADR-010); Cloudflare Access fica como opção | Supabase Auth | Conta Claude |

**Recomendação: Cloudflare.** É a única opção sem custo que tem backup automático e não pausa sozinha, e você já tem a conta e a experiência com ela.
**Descartado: Supabase Free.** Um sistema comercial que "dorme" depois de uma semana parada e não tem backup automático é pior que o cenário atual.

Fontes: [limites do D1](https://developers.cloudflare.com/d1/platform/limits), [changelog de limites do Free](https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/), [pausa no Supabase](https://supabase.com/docs/guides/platform/free-project-pausing), [preços do Supabase](https://supabase.com/docs/pricing).

## Riscos honestos

1. **O plano gratuito pode mudar.** A Cloudflare pode alterar limites. Mitigação: exportação diária e o formato de backup atual (`dn-gestao-adesivos`) continuam funcionando, então dá para voltar ao artifact.
2. **Migração de dados de produção.** Os 24 documentos passam de um banco para outro. Mitigação: backup baixado antes, importação pelo restaurador que já existe (não destrutivo) e conferência registro a registro. O artifact atual fica no ar, intocado, até a nova versão ser aprovada.
3. **Endereço novo.** O app passa a morar em `<nome>.pages.dev` (grátis). Quem tem o link antigo do orçamentador precisa do novo; o artifact antigo pode mostrar um aviso apontando para ele.
4. **Esforço.** É o maior trabalho até aqui: API, esquema do banco, login, nova camada `Store`, publicação e migração. A arquitetura atual ajuda, porque nenhuma tela fala com o banco direto, só o `Store`.

## Plano em etapas (cada uma testada antes da próxima)

1. Banco D1 `dn-adesivos-hml` (homologação) e API em Worker que valida a função em toda gravação.
2. Nova camada `Store` falando com a API, com as mesmas funções que as telas já usam.
3. Testes atuais rodando contra a API real de homologação.
4. Login da equipe por link de acesso, com tela para criar, trocar e desativar acessos (pronto, testado localmente).
5. Ensaio de migração com uma cópia do backup, em homologação.
6. Com sua aprovação: banco de produção, migração real e novo endereço.

## O que preciso do proprietário para começar

1. **Aprovar a Cloudflare** como plataforma.
2. **Um token de API da Cloudflare**, com permissão só para Workers, D1 e Pages. Ele é informado por um formulário seguro da sessão, nunca no chat.
3. **Liberar o acesso de rede** desta sessão a `api.cloudflare.com`. A sessão pede essa aprovação na hora.
