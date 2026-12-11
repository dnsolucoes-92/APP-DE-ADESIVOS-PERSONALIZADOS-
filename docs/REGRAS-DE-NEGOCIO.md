# Regras de negócio — DN Adesivos

Estas regras **não podem ser alteradas sem autorização do proprietário**.
Cada uma aponta para onde está no código e para o teste que a verifica.
"Verificado" significa que um teste automatizado passou contra o código atual.

| # | Regra | Onde no código | Teste | Estado |
|---|---|---|---|---|
| R1 | **O proprietário define o preço de venda.** O sistema registra, soma, aplica o desconto mandado e arredonda; nenhum preço nasce de fórmula de custo. Serviço ou material sem preço não vira R$ 0: fica pendente de valor manual. | `src/core/pricing.js` (`price`, `validateConfig`) | `pricing.test.mjs`: "serviço ou modelo sem preço cadastrado…", "preço fechado…" | Verificado |
| R2 | **Dinheiro em centavos inteiros**, sem ponto flutuante. | `src/core/domain.js` | `domain.test.mjs` (todo o arquivo) | Verificado |
| R3 | **Percentual em basis points inteiros** (10000 bps = 100%). | `domain.js` (`pct`, `parsePercentToBps`) | `domain.test.mjs`: "pct…", "parsePercentToBps" | Verificado |
| R4 | **Snapshot de preço no orçamento**: cada item guarda o preço calculado, `ruleId` e `ruleVersion`. Mudar a tabela não altera orçamento emitido. | `src/app/50-comercial-orcamentos.js` (`buildItem`, `ruleOf`) | Sem teste automatizado da tela (ver AUDITORIA, "precisa verificar") | Lido no código |
| R5 | **Deslocamento é por orçamento**, não por item. `price()` não cobra deslocamento; `recalcTotals` soma uma vez. Modos: `separate` (linha visível), `embedded` (no total, sem linha), `none` (não cobra e avisa). | `pricing.js` (`priceTravel`), `50-comercial-orcamentos.js` (`recalcTotals`) | `pricing.test.mjs`: "price() não cobra deslocamento…", "priceTravel…"; E2E do fluxo público | Verificado |
| R6 | **Visita técnica abatível não é somada ao total.** No gestor ela entra como crédito (`visitCreditCents`) que reduz o total. No orçamentador público aparece como recado. Visita **não** abatível entra no total. | `75-cliente.js` (`calcular`), `50-comercial-orcamentos.js` (`recalcTotals`, `q-visit`) | E2E: "fluxo completo do perfurado… visita abatível não somada" | Verificado (público) |
| R6b | **Visita técnica é opcional, combinada e cobrada** (decisão do proprietário, 2026-12-06). O cliente pode pedir a visita no orçamentador; pedida, ela é cobrada à parte, não abatida, e o orçamento vira estimativa. O código DN1 ganha um 13º campo `1` só nesse caso (o de 12 campos continua válido). No gestor, entra como `visitChargeCents`. Obrigatória só se o serviço estiver marcado assim. | `75-cliente.js`, `70-orcamentador-gestor.js` (`lerNovo`, importação), `50-comercial-orcamentos.js`, `backend/src/index.js` (`lerDN1`) | E2E: "visita técnica opcional…", "visita técnica pedida…", "pedido com visita…"; CF: pedido do site com 13 campos | Verificado |
| R6c | **Deslocamento e visita entram na margem** (I-05). Impostos e taxa incidem também sobre o valor cobrado deles, e o valor da tabela conta como custo: cobrem o próprio custo, não geram lucro. Com deslocamento embutido, a proposta distribui o valor nos itens, para a soma dos itens bater com o total. | `50-comercial-orcamentos.js` (`recalcTotals`), `72-documento-proposta.js` | E2E: "margem conta impostos e custo…", "proposta: deslocamento embutido…" | Verificado |
| R6d | **Pagamento na hora pelo link** (pedido do proprietário, 2026-12-11). Os botões de sinal e de total aparecem sempre que o preço não é estimativa (sem visita e com deslocamento definido), também em serviço por m²; nesse caso o cliente é avisado de que a diferença de medida é acertada na instalação. O sinal arredonda para cima (M-01). O clique só registra que o cliente abriu o pagamento, e a mensagem diz isso; o recebimento é confirmado pela equipe. | `75-cliente.js` (`p5`, `valoresPagamento`, `textoWhats`) | E2E: "escolher o serviço já avança…", "sinal arredonda para cima…" | Verificado |
| R7 | **Impostos e taxa de cartão reduzem a margem**; o preço não é inflado para cobri-los. Sem custo cadastrado, a margem não é calculada. | `pricing.js` (final de `price`) | `pricing.test.mjs`: "impostos e taxa de cartão reduzem a margem…", "sem custo cadastrado…" | Verificado |
| R8 | **Arredondamento comercial para cima em múltiplos de R$ 10** (`stepCents: 1000`, `mode: 'up'`), aplicado **por item**, depois de desconto e acréscimo e antes de deslocamento e visita. | `pricing.js`, `domain.js` (`ceilToStep`) | `pricing.test.mjs`: "arredondamento comercial…" | Verificado |
| R9 | **Produção exige sinal pago** (padrão 50%, arredondado para cima) **e arte aprovada** em todo item que pede arte. | `src/core/workflow.js` (guardas `paymentSatisfied`, `artworkReady`) | `rbac-workflow.test.mjs`: "produção exige sinal…", "aplicação exige arte…" | Verificado |
| R10 | **Entrega exige saldo quitado** (pelos dois caminhos: retirada e equipe a caminho). O valor pago é sempre recalculado a partir dos lançamentos de pagamento (`liveOrder`). | `workflow.js` (`fullyPaid`), `20-store.js` (`liveOrder`) | `rbac-workflow.test.mjs`: "entrega exige saldo quitado…" | Verificado |
| R11 | **Pedido do orçamentador público é recalculado com a tabela vigente.** O valor que veio no código do cliente é só referência e, se for diferente, aparece para o proprietário decidir. | `70-orcamentador-gestor.js` (`pb-importar`) | E2E: "código DN1… ida e volta" (leitura); recálculo lido no código | Parcial |
| R12 | **O código do cliente não é confiável.** A soma de verificação detecta truncamento ou adulteração acidental, mas **não** é assinatura: quem quiser forja. Por isso o valor nunca é usado como preço (R11). | `70-orcamentador-gestor.js` (`decodificar`) | E2E: "código adulterado é recusado" | Verificado |
| R13 | **O arquivo público de preços não expõe custo, margem, impostos internos nem credenciais.** A lista de campos é explícita, nunca uma cópia do objeto. | `src/core/publico.js` (`construir`) | `publico.test.mjs`: "arquivo público publicado não expõe…", "construir() com regra que TEM custo…" | Verificado |
| R14 | Desconto comercial entre 0% e 100%; limite por função (comercial 5%, administrador 15%, proprietário 100%). | `pricing.js`, `src/core/rbac.js` | `pricing.test.mjs`, `rbac-workflow.test.mjs` | Verificado |
| R15 | Transição de status inválida é **rejeitada com motivo**, nunca ignorada; toda transição gera evento com autor. | `workflow.js` | `rbac-workflow.test.mjs` | Verificado |
| R16 | Restauração de backup **não apaga** nada que esteja fora do arquivo e **não reescreve** a trilha de auditoria. Contadores só sobem. | `20-store.js` (`importBackup`, `mergeCounters`) | Sem teste automatizado (ver AUDITORIA) | Lido no código |

## Tabela vigente publicada (referência, 2026-12-04)

Do arquivo `public/precos-publicos.json` ("Preço 2027", impressão digital `b6abef39`, que confere com o conteúdo):

- Modelos (R$/m²): perfurado 120,00 · recorte 160,00 · vinil 95,00
- Serviços: instalação do perfurado no vidro traseiro R$ 180,00 (preço fechado); adesivo vinil (m² + R$ 15,00 por peça, mínimo R$ 35,00); adesivo perfurado (m² + R$ 15,00 por peça, mínimo R$ 65,00). Todos pedem arte. Visita técnica opcional (desde 2026-12-06).
- Deslocamento: Diadema R$ 10 · ABC R$ 15 · Jabaquara/Conceição R$ 15 · SP capital R$ 30 · fora da região a combinar
- Visita técnica: R$ 30, opcional, cobrada e não abatida (desde 2026-12-06; antes, abatível)
- Deslocamento: embutido no preço (desde 2026-12-06; antes, à parte)
- Sinal: 50% · validade: 5 dias · arredondamento: R$ 10 para cima

Esses valores são do proprietário. O código não define preço.
