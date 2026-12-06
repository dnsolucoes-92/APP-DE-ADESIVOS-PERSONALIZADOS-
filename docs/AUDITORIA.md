# Auditoria técnica inicial — DN Adesivos

- **Data:** 2026-12-05
- **Base auditada:** artifact versão `1796427845-f9e0`, extraído em `src/` com fidelidade byte a byte (`npm run verify`)
- **Regra desta etapa:** nenhuma funcionalidade foi alterada durante a auditoria.
- **Atualização de 2026-12-05 (versão publicada `1796507189-09ab`):** I-01, I-02 e I-03 **corrigidos** com autorização do proprietário, cada um com testes que falham na versão antiga e passam na nova. I-07 confirmado pelo proprietário. Os demais itens continuam registrados e aguardando decisão.
- **Atualização de 2026-12-06 (versão publicada `1796528375-66ce`):** I-04, M-01 e M-02 publicados no artifact, com o cartão "Link para seus clientes" no Painel. Só o `index.html` mudou; os dados do banco do artifact foram conferidos depois da publicação e estão intactos.
- **Atualização de 2026-12-06 (`1796529089-0138`):** dados migrados para a produção (C-01 passa a ter banco real com backup automático do D1); o artifact mostra o aviso de mudança de endereço.

Legenda das evidências:
- **[teste]**: reproduzido por teste automatizado deste repositório
- **[navegador]**: reproduzido no Chromium durante a auditoria
- **[código]**: deduzido da leitura do código, sem execução

---

## 1. Problemas críticos

### C-01 · Os dados de produção existem em um único lugar, sem backup automático
Clientes, orçamentos, pedidos e pagamentos ficam só no banco do artifact (24 documentos na data da auditoria). O backup existe, mas é **manual**: o proprietário precisa clicar em "Backup › baixar". Se o artifact for apagado, a conta perder acesso ou a plataforma mudar, os dados se perdem.
**Impacto:** perda total dos dados operacionais. **Evidência:** [código] `20-store.js` (`load`, `buildBackup`) e leitura do uso do banco.
**Recomendação imediata (sem código):** baixar um backup agora e manter uma rotina semanal, guardando o arquivo fora do celular e fora do repositório. **Recomendação estrutural:** backend próprio com backup automático (ver `docs/ARQUITETURA.md`, fase 2).

### C-02 · As funções de equipe (comercial, produção) só são respeitadas no navegador · 🟡 **RESOLVIDO EM PARTE na versão Cloudflare** (gravação validada no servidor; leitura e conteúdo ainda no app; ver `BACKEND.md`). Continua aberto no artifact.
O servidor da plataforma conhece apenas dois níveis: **dono** e **quem pode editar** (`platform/artifact-declaration.json`). A separação entre administrador, comercial e produção é feita em JavaScript, dentro do navegador (`Rbac.assert`). Quem tem nível de edição na plataforma pode gravar diretamente em pedidos, pagamentos e auditoria pelo console do navegador, ignorando a função atribuída. A própria tela de Equipe já avisa disso.
**Hoje:** o artifact é compartilhado **só com o dono**, então não há como explorar. **Passa a ser crítico** no momento em que alguém da equipe receber acesso de edição.
**Evidência:** [código] regras do banco + `20-store.js` (`capRole`, `saveEntity` sem verificação de servidor).
**Recomendação:** não compartilhar com edição antes de existir um backend que valide permissões no servidor.

---

## 2. Problemas importantes

### I-01 · O seletor de deslocamento mostra "R$ NaN,NaN" · ✅ **CORRIGIDO** em `1796507189-09ab`
No orçamento do gestor, **Deslocamento → Região do atendimento** lista todas as regiões como "Diadema — R$ NaN,NaN". A tela lê `zones[k].costCents`, mas as zonas guardam o valor em `valueCents`. **O total do orçamento está correto**: o cálculo usa `Pricing.priceTravel`, que lê `valueCents`.
**Evidência:** [navegador] + [teste] marcado como `todo` em `tests/e2e/app.e2e.mjs`. **Local:** `src/app/50-comercial-orcamentos.js:541`.
**Correção aplicada:** a tela lê `valueCents`. Teste: `app.e2e.mjs`, "seletor de deslocamento… (correção I-01)".

### I-02 · O proprietário pode tirar o próprio acesso de gestão · ✅ **CORRIGIDO** em `1796507189-09ab`
Em **Configuração › Equipe** não há trava para a própria função. Se o dono se atribuir "Comercial", ou restaurar um backup que traga isso, perde na hora o acesso a preços, equipe e backup, e **não consegue desfazer pela tela**.
**Evidência:** [navegador] a função mudou de `owner` para `sales` e `member.manage` ficou negado. Que o bloqueio persiste após recarregar é [código] (`resolveRole` prioriza a atribuição gravada); o banco simulado dos testes não persiste entre recargas.
**Recuperação hoje:** apagar o documento `memberships/<id do dono>` pelas ferramentas de banco da plataforma.
**Correção aplicada:** (1) quem é dono do artifact na plataforma é sempre Proprietário, o que também destrava quem já tinha se rebaixado; (2) a tela de Equipe recusa o rebaixamento do próprio dono com mensagem clara; (3) a restauração de backup ignora a função antiga do dono sem acusar falha. Três testes.

### I-03 · A importação do orçamentador pode juntar clientes diferentes com o mesmo nome · ✅ **CORRIGIDO** em `1796507189-09ab`
Ao montar o orçamento a partir do código DN1, o cliente existente é escolhido por **telefone igual OU nome igual** (sem diferenciar maiúsculas). Dois "João Silva" diferentes viram o mesmo cadastro, e o orçamento cai no histórico errado.
**Evidência:** [código] `70-orcamentador-gestor.js`, handler `pb-importar`.
**Correção aplicada:** reaproveita o cadastro automaticamente só com telefone igual (10 dígitos ou mais). Com nome igual, pergunta "É a mesma pessoa?", e a opção segura é criar cadastro novo. Três testes.

### I-04 · O orçamentador público ignora o modo de cobrança do deslocamento (divergência latente) · ✅ **CORRIGIDO no código** (2026-12-06; no ar na versão Cloudflare e no artifact `1796528375-66ce`)
No gestor, um orçamento novo nasce com o modo padrão da tabela (`50-comercial-orcamentos.js:141`): com "Não cobrar", o deslocamento não entra no total; com "Embutir", entra sem linha. No orçamentador público (`75-cliente.js`, `calcular`), o deslocamento da região **sempre** soma e **sempre** aparece como linha, qualquer que seja o modo.
**Hoje não há efeito:** a tabela publicada usa `separate`, e nesse modo os dois lados concordam. **Passa a divergir** se o proprietário mudar o padrão para "Não cobrar" (o cliente veria um total maior que o do gestor) ou "Embutir".
**Evidência:** [código]. Observação: dentro de `Pricing.priceTravel` há uma leitura de `defaultMode` que nunca executa, porque o modo chega com `|| 'separate'`. Isso é só código morto, sem efeito porque a tela já passa o modo. O comportamento está documentado em `pricing.test.mjs`.
**Correção proposta:** o orçamentador aplicar o mesmo modo do gestor. Esforço: ~1 h, mais o teste E2E.

### I-05 · A margem do orçamento fica otimista quando há deslocamento · ✅ **DECIDIDO E CORRIGIDO** (2026-12-06: deslocamento embutido no preço e na conta da margem; produção com a tabela v2; falta publicar o código na Cloudflare)
`recalcTotals` conta a receita do deslocamento como lucro integral: não existe campo de custo do deslocamento e os impostos e taxas são calculados só sobre os itens. Há ainda um comentário no código que promete o contrário ("o custo do deslocamento entra na margem…"), sem implementação correspondente.
**Evidência:** [código] `50-comercial-orcamentos.js` (`recalcTotals`).
**Impacto:** só a margem exibida; o preço cobrado não muda. **Precisa de decisão do proprietário:** como o deslocamento deve entrar na margem.

### I-06 · A trilha de auditoria pode ser apagada por quem grava · ✅ **RESOLVIDO na versão Cloudflare** (gatilhos no banco + autor definido pelo servidor). Continua aberto no artifact.
A coleção `audit` tem a mesma regra de gravação das demais (`admin`). Limitação conhecida e avisada na própria tela.
**Evidência:** [código] + regras do banco. **Correção:** armazenamento de auditoria somente-acréscimo no backend próprio.

### I-07 · O formato do link de pagamento InfinitePay não foi validado formalmente · ✅ **CONFIRMADO pelo proprietário** (link funciona)
`https://pay.infinitepay.io/<tag>/<valor>` foi tirado de um exemplo, não de documentação. O próprio código pede "um teste de R$ 1,00 antes de ir para cliente". A InfinitePay também não avisa o sistema quando o cliente paga: o pagamento é lançado à mão.
**Evidência:** [código] `src/core/publico.js`. **Ação:** o proprietário faz um pagamento real de R$ 1,00 pelo link gerado.

### I-08 · A numeração de orçamento e pedido não usa transação · 🟢 **RESOLVIDO na versão Cloudflare** (o servidor recusa número repetido e o contador não regride; testado com duas abas). Continua aberto no artifact.
Duas abas criando orçamento ao mesmo tempo podem disputar o mesmo número. Há mitigação (confere os números existentes e avança), mas não é garantia.
**Evidência:** [código] `20-store.js` (`nextNumber`). Baixo risco no volume atual.

---

## 3. Melhorias recomendadas

| ID | Melhoria | Esforço |
|---|---|---|
| M-01 ✅ corrigido e publicado (`1796528375-66ce`) | O sinal no orçamentador público usa arredondamento meio-para-cima (`D.pct`); a trava de produção exige arredondamento para cima (`Math.ceil`). Com sinal diferente de 50% pode faltar 1 centavo e travar a produção. Unificar a regra. | 30 min |
| M-02 ✅ corrigido e publicado (`1796528375-66ce`) | A confirmação da importação diz "o cliente viu X… sai por X" mesmo quando os valores são iguais (a variável se chama `diferente`, mas só checa se os dois existem). | 15 min |
| M-03 ✅ decidido (2026-12-06: visita opcional, combinada e cobrada; nenhum serviço obriga a visita na produção) | Todos os serviços publicados exigem visita técnica, então os botões "Pagar sinal / total" do orçamentador **nunca aparecem** (só aparecem em preço fechado sem visita). É consequência da configuração, não bug; vale revisar se é o desejado. | decisão |
| M-04 | Auditoria em memória limitada a 400 registros por sessão; a tela não pagina o restante. | 1 h |
| M-05 | CI no GitHub (verificação de fidelidade + testes) a cada envio. | adicionado nesta migração, se a permissão permitir |
| M-06 | Gerar `package-lock.json` na primeira instalação, para builds reproduzíveis. | 5 min |

---

## 4. Limitações da plataforma (Claude Artifacts)

1. **Sem servidor próprio:** não há webhook (pagamento não confirma sozinho), nem validação de permissão por função no servidor, nem auditoria inviolável.
2. **Identidade vem da plataforma** (`claude.use('user')`): sem conta Claude não há login; visitante só vê o orçamentador.
3. **O visitante não tem banco:** o orçamentador público não salva o pedido. O pedido viaja pelo WhatsApp como código DN1 e é colado no gestor.
4. **Permissões do banco em só dois níveis** (dono / edição).
5. **Instalação como app** só pelo aplicativo de computador da Claude; no celular é atalho do navegador.
6. **Arquivos de arte** dependem do armazenamento de assets da plataforma.
7. **Publicar o arquivo de preços** é uma ação dentro da plataforma (republicar o artifact).

---

## 5. Funcionalidades que estão funcionando (com evidência)

- Aritmética monetária em centavos, percentuais em bps, arredondamento, formatação BRL e conversão de texto digitado. [teste]
- Motor de preço: preço fechado, por m² com taxa de instalação por peça, preço mínimo, desconto manual e por quantidade, valor manual, pendências de preço, validações. [teste]
- Margem com impostos e taxas; recusa em inventar margem sem custo. [teste]
- Deslocamento por orçamento (separado, embutido, não cobrado). [teste]
- Permissões por função e limites de desconto. [teste]
- Máquinas de estado de orçamento e pedido, incluindo as travas de sinal, arte e quitação. [teste]
- Arquivo público sem custo, margem ou imposto; impressão digital conferindo; links InfinitePay no formato atual. [teste]
- Orçamentador público completo no celular (390 px): serviço, medida, região, data, resumo com deslocamento e visita abatível, mensagem de WhatsApp com código DN1. [teste E2E]
- O código DN1 gerado pelo cliente é lido de volta pelo gestor sem perda; código adulterado é recusado. [teste E2E]
- Proteção contra XSS: nome com HTML não executa, nem no orçamentador nem na lista de clientes. [teste E2E]
- O gestor abre como proprietário quando há banco; a função comercial não vê Configuração e o servidor do app recusa `saveOrg` para ela. [teste E2E]
- Sem rolagem horizontal no celular, no painel do gestor e no orçamentador. [teste E2E]
- Erro de carga do arquivo de preços mostra mensagem em vez de tela quebrada. [teste E2E]

## 6. Funcionalidades que precisam ser verificadas

Existem no código, mas **não foram exercitadas** nesta auditoria:

- Fluxo completo na tela: criar orçamento → enviar → aprovar → converter em pedido → registrar pagamentos → produção → entrega.
- Snapshot de preço (R4) depois de mudar a tabela: um orçamento antigo mantém o valor? (No código, sim.)
- Crédito de visita técnica no gestor (`q-visit`).
- Envio de arte (assinatura de bytes, limite de 20 MB) com o armazenamento real da plataforma.
- Backup: baixar e **restaurar** na plataforma real (o teste precisa de uma cópia de teste do artifact, nunca do banco de produção).
- Impressão/PDF da proposta e texto para WhatsApp do gestor.
- Publicação do `precos-publicos.json` pelo gestor e o aviso de tabela desatualizada.
- Link InfinitePay com pagamento real (I-07).
- Instalação como app no computador.
- Comportamento no Safari do iPhone (testes rodaram só no Chromium).

---

## 7. Segurança: resumo

| Item | Situação |
|---|---|
| XSS | Escape automático em toda interpolação (`UI.html`); todo `UI.raw` encontrado é estático ou escapado; URLs filtradas por `safeUrl`. Testado. |
| Credenciais | Nenhuma senha, token ou chave no código nem no repositório. O link de pagamento usa só a InfiniteTag pública. |
| Dados pessoais | Nenhum dado de cliente no repositório. O `.gitignore` bloqueia arquivos de backup. |
| Permissões | No servidor: dono / edição. Funções finas: só no navegador (C-02). |
| Entrada do público | O código DN1 tem tamanhos limitados (nome 60, obs 120), recálculo obrigatório e soma de verificação (não é assinatura). |
| Upload | Tipo permitido + assinatura dos bytes + 20 MB. |

## 8. Testes automatizados

A suíte original (291 testes) **não foi preservada**. Esta suíte foi reconstruída:
- `npm test`: 59 testes de núcleo (domínio, preço, permissões, fluxos, tabela pública).
- `npm run test:e2e`: 15 testes no Chromium, todos passando (inclui 7 das correções I-01, I-02 e I-03).
- `npm run verify`: prova de que `src/` remonta exatamente a versão publicada no artifact.

Os testes de gestor usam um **dublê da plataforma** (banco em memória). Eles provam a lógica do app, não o comportamento da plataforma real.
