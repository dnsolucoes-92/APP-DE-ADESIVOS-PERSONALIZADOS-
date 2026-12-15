# Histórico de mudanças

## 2026-12-15: gestor enxuto (avaliação pelos vídeos do proprietário)
- **Endereço de teste identificado:** os vídeos mostram o uso em `dn-adesivos-hml…` (homologação). Nesse endereço aparece agora uma faixa vermelha "ENDEREÇO DE TESTE" com o link do oficial. O que é lançado lá não está na produção.
- **Menu:** Painel, Orçamentos, Pedidos, Clientes, Instalações, Configuração. Saíram do menu "Serviços" (o catálogo vira a tela "Novo orçamento", aberta pelos botões de criar) e "Auditoria" (vira "Histórico de alterações" dentro da Configuração). As rotas continuam funcionando.
- **Cabeçalho:** sem a linha "Proprietário da empresa · dono da ferramenta". "Seu acesso" mostra só a função; permissões e origem ficam em "Detalhes técnicos", recolhido.
- **Configuração em linguagem simples:** Link do cliente, Meus preços, Serviços que eu faço, Empresa, Equipe, Backup, Histórico de alterações.
- **Link do cliente:** primeiro o link e o botão de copiar, a situação dos preços numa linha ("em dia" ou "desatualizados") e "Receber o pedido do cliente". Pagamento (InfinitePay) e a lista do que o cliente pode pedir ficam recolhidos; impressão digital e explicações técnicas saíram.
- **Serviços que eu faço:** só os em uso; os fora de uso ficam em "Fora de uso (N)", recolhido. O "Novo orçamento" lista só serviços em uso, sem filtros de categoria nem selos de arte/prazo.
- **Orçamento:** sem os selos "tabela vN", "sem custo" e a margem por item. Custo, margem e lucro numa linha discreta "Só você vê". "Composição" virou "Custo e margem". Ações: o botão principal do status, "Mandar pelo WhatsApp" e "Mais opções" (Imprimir/PDF, Baixar, Link de pagamento).
- **Equipe e Backup:** matriz de permissões recolhida; explicação de PWA/instalação removida; backup primeiro, atalho no celular recolhido.
- **Painel:** "Mais números" virou "Orçamentos recentes" (sem a grade de indicadores e o ranking).
- Defeito visual corrigido: campo do tipo endereço (link do cliente) aparecia sem o estilo dos outros campos.
- Nada mudou no cálculo, no código DN1, nas permissões nem no servidor.
- Testes: 64 núcleo, 34 navegador (1 novo: menu enxuto, Configuração e aviso de teste), 19 Cloudflare (tela de Equipe ajustada ao texto novo).
- **Não publicado:** aguarda autorização do proprietário.

## 2026-12-11 (3): editar e excluir orçamento e pedido
- **Orçamento:** botão "Editar orçamento" em qualquer status antes de virar pedido (volta para rascunho, fica no histórico). Em edição: "Definir cliente"/"Trocar"/"Editar" (nome, telefone…), itens (Adicionar, Editar, excluir item), "Alterar datas" (validade e data da instalação, que já preenche o pedido). "Excluir orçamento" com confirmação, só proprietário e administrador.
- **Pedido:** "Mudar data da instalação" (no histórico), editar o cliente, "Excluir pedido" só sem pagamento (o orçamento volta a aprovado para ser editado). Com pagamento, continua "Cancelar".
- **Servidor:** apagar orçamento/pedido passou a exigir permissão própria (antes bastava poder gravar orçamento, o que incluía a função Comercial e a de Cliente). Exclusão no modo sem banco agora remove de verdade.
- Testes: 64 núcleo (3 novos), 33 navegador (3 novos), 19 Cloudflare (exclusão negada ao Comercial).
- **Publicado com autorização do proprietário:** homologação (versão `0313a741`) e produção (versão `ad6629bc`), conferência 8 de 8 nas duas.

## 2026-12-11 (2): fotos reais no link, lembrete de orçamento, pedido mais curto
- **Fotos reais da DN no link do cliente:** 14 fotos de trabalhos enviadas pelo proprietário, separadas por serviço (vidro traseiro 2, perfurado 2, vinil 6, recortado 3, papel de parede 1). Cada cartão de serviço mostra a foto do seu tipo (o desenho continua para serviço sem foto) e o passo 1 ganhou a faixa "Trabalhos que já fizemos" (rola de lado no celular; grade de 12 no computador). Fotos em WebP de até 800 px, 20 a 80 KB cada, carregadas só quando aparecem, **sem os dados de GPS** das fotos originais. Ficaram de fora: uma foto noturna de baixa qualidade, duas duplicadas e três com personagem/marca de terceiros ou placa de carro visível.
- **Lembrete de orçamento sem resposta (R6e):** item no Painel, filtro "Lembrar o cliente" na lista, aviso "sem resposta há N dias" na linha e cartão no orçamento com o botão "Lembrar o cliente no WhatsApp" (mensagem pronta; registra no histórico sem mudar o status).
- **Pedido mais curto (R6f):** "Iniciar aplicação" → "Instalação concluída" → "Finalizar serviço". As etapas raras ficam em "Outras etapas"; colunas vazias de acabamento e conferência saem do quadro. Pedidos já gravados não mudam.
- **Defeito antigo corrigido:** o filtro escolhido nas listas (orçamentos, pedidos, catálogo, auditoria) nunca aparecia marcado, porque verdadeiro/falso não era escrito no HTML. Agora aparece, e o teste do lembrete cobre isso.
- Nada mudou no cálculo, no código DN1 nem no servidor.
- Testes: 61 núcleo (2 novos), 30 navegador (3 novos: fotos, lembrete, pedido), 19 Cloudflare.
- **Publicado com autorização do proprietário:** homologação (versão `6d37faa6`) e produção (versão `fb1980ac`), conferência 8 de 8 nas duas. No endereço real: 14 fotos carregando, 3 serviços com foto, perfurado 100 x 50 cm = R$ 95,00, sem erro de página (nenhum pedido enviado nem pagamento aberto).

## 2026-12-11: link do cliente com cor e movimento; Painel enxuto
- **Link do cliente:** topo colorido com trilha de passos; abertura com selos ("Preço na hora", "Sem cadastro", "Pix ou cartão"); cartões de serviço com ilustração própria em SVG (carro, vitrine, parede, fachada, geladeira, adesivo), escolhida pelo nome do serviço; entrada animada a cada passo e valor que "pula" quando muda (desligado para quem pede menos movimento no aparelho).
- Um toque no serviço (e no material) já avança. Medidas com prévia da peça na proporção digitada e quantidade no − / +. A observação fica recolhida.
- **Resumo e envio viraram uma tela só** ("Seu orçamento está pronto"): total grande, nome e WhatsApp, pagamento e botão verde do WhatsApp. Eram 6 passos, agora são até 5 (3 para serviço de preço fechado).
- **Pagar na hora:** os botões de sinal e total aparecem sempre que o preço está definido (sem visita e com deslocamento definido), inclusive em serviço por m², com o aviso de que a diferença de medida é acertada na instalação. Quando o cliente abre o pagamento, a mensagem do WhatsApp diz "abri o link para pagar o sinal… Confira o recebimento". Quem confirma o recebimento continua sendo a equipe.
- **Painel:** "Bom dia" e a lista do que precisa de você (atrasadas, pedidos do site, pedidos para confirmar, orçamentos prontos para enviar, esperando pagamento, instalações para agendar, esperando o cliente), cada linha leva à tela certa. Só dois números: "A receber" e "Recebido no mês". Próximas instalações. O resto (orçado, aprovado, conversão, recentes) fica em "Mais números", recolhido.
- "Produção" passa a se chamar **Instalações** no menu e no título.
- No orçamento saem da frente "Enviar para análise" (para quem já pode enviar ao cliente) e "Cliente analisando". O fluxo continua com essas transições; só não ocupam botão.
- Nada mudou no cálculo, no código DN1 nem no servidor.
- Testes: 59 núcleo, 27 navegador (2 novos: pagamento na hora com aviso na mensagem; Painel com pendências), 19 Cloudflare.
- **Revisão antes de publicar:** a mensagem guarda o valor do pagamento que o cliente abriu, mesmo se ele mudar o pedido depois; selo "Pix ou cartão" só com pagamento configurado; Painel só aponta para telas que a função pode abrir; link do cliente no computador ocupava só 600 px encostado à esquerda (defeito antigo, corrigido e coberto por teste).
- **Publicado com autorização do proprietário:** homologação (versão `0cb31447`) e produção (versão `e9a0d0cd`), conferência 8 de 8 nas duas. No endereço real: fluxo novo sem erro de página, perfurado 100 x 50 cm = R$ 95,00, sinal R$ 47,50 com link da InfinitePay já preenchido (não foi aberto nenhum pagamento nem enviado pedido).

## 2026-12-06: decisões I-05 e M-03 do proprietário
- **Deslocamento embutido** no preço: o cliente vê só o valor final; a lista de regiões não mostra valor; a proposta distribui o deslocamento nos itens.
- **Margem (I-05):** impostos e taxa também sobre deslocamento e visita cobrados; o valor da tabela conta como custo (margem deixa de sair otimista).
- **Visita técnica opcional (M-03):** o cliente pode pedir no orçamentador; é cobrada à parte e não abatida. O código DN1 ganha o 13º campo só quando há visita (o de 12 continua válido). No gestor, a tela "Visita técnica" registra a cobrança e a importação já monta o orçamento com ela.
- **Produção (dados):** tabela de preços v2 (deslocamento embutido, visita R$ 30 não abatida), "Adesivo vinil" sem visita obrigatória, preços republicados; tudo na auditoria. Conferência 8 de 8.
- Testes: 59 núcleo, 25 navegador (5 novos), 19 Cloudflare (com o pedido de 13 campos).
- **Código publicado na Cloudflare** com autorização explícita do proprietário: homologação (versão `a420c01a`) e produção (versão `2d6bd82a`), conferência 8 de 8 nas duas. No endereço real: regiões sem valor, botão de visita opcional, total com visita (R$ 195 + R$ 30 = R$ 225 no ABC) e API aceitando o pedido com visita (teste descartado). O artifact não foi republicado (é cópia antiga; `npm run verify` acusa diferença, esperado pela ADR-007).

## 2026-12-06: dados migrados para a produção e aviso no artifact (autorizado pelo proprietário)
- **Migração:** backup montado a partir do banco do artifact (empresa, tabela de preços, 3 serviços, 1 orçamento, numeração; 24 documentos com a auditoria) e restaurado na produção pela tela do app. Nada apagado; cópia da produção feita antes.
- O catálogo de referência que não existe no artifact (8 serviços e a tabela `rule_v1`) foi marcado como **inativo/arquivado**, não apagado, com registro na auditoria.
- Preços publicados na produção: os mesmos 3 serviços do artifact. Conferência no endereço real 8 de 8.
- **Artifact `1796529089-0138`:** aviso "A ferramenta mudou de endereço" no Painel, e o link para clientes aponta para a produção.
- **Pendente:** publicar este código na Cloudflare (a mudança não altera nada visível lá). A trava de segurança da sessão recusou o deploy.

## 2026-12-06: artifact republicado (`1796528375-66ce`, autorizado pelo proprietário)
- Leva ao artifact o que já estava na produção: cartão "Link para seus clientes" no Painel, I-04, M-01 e M-02.
- Texto do dono passa a depender da plataforma ("dono da ferramenta" na Cloudflare, "dono do artefato" no artifact).
- Só o `index.html` mudou. Dados conferidos depois da publicação: serviços, orçamento e auditoria no lugar.
- Registrado em `original/artifact-v1796528375-66ce/`; `npm run verify` OK.

## 2026-12-06: PRODUÇÃO publicada (autorizada pelo proprietário)
- https://dn-adesivos.dn-grafica.workers.dev — link para clientes: `/#orcamento`.
- Banco `dn-adesivos` separado da homologação; chave do proprietário nova; catálogo de referência; conferência no endereço real 8 de 8.
- Falta: migração dos dados reais (backup do artifact → restaurar), publicar preços, criar acessos da equipe.

## 2026-12-06: link do cliente à vista, preços publicados pelo gestor, correções I-04, M-01, M-02
- **Painel:** cartão "Link para seus clientes" (copiar, WhatsApp, ver como o cliente). Na versão Cloudflare o link é o do próprio endereço, não o do artifact.
- **Versão Cloudflare:** botão "Publicar preços agora"; o servidor monta a tabela do cliente sem custo (migração `0004`).
- **I-04:** o orçamentador do cliente respeita o modo de deslocamento (não cobrar / embutir / à parte), igual ao gestor.
- **M-01:** sinal do orçamentador arredonda para cima, igual à trava de produção.
- **M-02:** a importação só acusa diferença de valor quando ela existe, comparando o total com o total.
- Testes: 20 no navegador (5 novos), 19 na versão Cloudflare (2 novos). Homologação atualizada e conferida (8 de 8).
- **Artifact NÃO republicado** e **produção NÃO publicada**: as duas ações foram bloqueadas pela trava de segurança da sessão e aguardam autorização explícita. Até o artifact ser republicado, `npm run verify` acusa `index.html` diferente (esperado, ADR-007).
- Banco de produção `dn-adesivos` criado e com as tabelas, vazio.

## 2026-12-06: versão Cloudflare publicada em homologação
- https://dn-adesivos-hml.dn-grafica.workers.dev, com banco D1 próprio, migrações 0001 a 0003 e rotina diária agendada.
- Só catálogo de referência (`scripts/cf-semear-catalogo.mjs`); nenhum dado de cliente.
- `scripts/cf-verificar.mjs`: conferência no endereço real, 7 de 7 itens OK.
- Teste novo do ensaio de migração (backup do artifact restaurado pela tela; 17 na versão Cloudflare).
- **Produção não foi criada; artifact intocado.**

## 2026-12-06: acessos da equipe pela tela, numeração e limpeza (versão Cloudflare, testado localmente)
- **Configuração → Equipe:** o proprietário cria o acesso de cada pessoa, gera link novo (o antigo para na hora) e desativa acesso. O link aparece uma vez, com copiar e enviar pelo WhatsApp.
- Criar, trocar link e desativar ficam na auditoria, gravados pelo servidor.
- **I-08 resolvido na versão Cloudflare:** o servidor recusa número de orçamento/pedido repetido e o contador nunca volta.
- **Rotina diária:** pedidos do site já tratados há mais de 90 dias são apagados (dados pessoais do público).
- Migração `0003_numeracao.sql` (só índices; não altera dados).
- 5 testes novos (16 na versão Cloudflare). Artifact intocado (`npm run verify` igual).
- **Nada foi publicado na Cloudflare.**

## 2026-12-05: pedido do site entra direto no gestor (versão Cloudflare, testado localmente)
- O cliente continua enviando pelo WhatsApp; o mesmo pedido também chega ao sistema.
- No gestor, o botão "Pedidos do site" lista os pedidos novos; "Montar orçamento" usa a importação que já existia.
- API pública com conferência do código, repetido ignorado e limite de envios; lista só para quem cria orçamento.
- 3 testes novos (11 no total da versão Cloudflare). Artifact intocado (`npm run verify` igual).

## 2026-12-05: backend Cloudflare implementado e testado localmente (artifact intocado)
- API em Worker com banco D1 (`backend/`): sessão por link de acesso, documentos, gestão de acessos.
- O servidor valida a função em toda gravação (C-02, parcial: leitura e conteúdo ainda no app).
- Auditoria somente-acréscimo no banco, com autor definido pelo servidor (I-06 resolvido na versão Cloudflare).
- Adaptador `src/platform/cf-adapter.js` e build `dist-cf/`; nenhuma tela alterada; `npm run verify` continua igual.
- 8 testes novos do app real contra o Worker real (`npm run test:cf`), incluídos no CI.
- Playwright fixado em 1.63.0 (versão do navegador instalado); wrangler como dependência de desenvolvimento.
- **Nada foi publicado na Cloudflare e nenhum dado de produção foi migrado.**

## 2026-12-05: versão publicada `1796507189-09ab` (correções autorizadas)
- **I-01:** o seletor de deslocamento do orçamento mostrava "R$ NaN,NaN"; agora mostra o valor da região. O total já estava correto.
- **I-02:** o dono do artifact não perde mais o acesso de Proprietário: nem por atribuição na tela de Equipe, nem por backup restaurado. Quem já tinha se rebaixado volta a ser Proprietário.
- **I-03:** a importação do orçamentador só reaproveita cadastro com telefone igual; com nome igual, pergunta antes de juntar.
- Publicado apenas o `index.html`; arquivo de preços, imagens e dados (24 documentos) intocados e conferidos após a publicação.
- 6 testes novos falham na versão anterior e passam nesta.

## 2026-12-05: migração para repositório (sem mudança no app)
- Artifact publicado (versão `1796427845-f9e0`) preservado em `original/`, com SHA256SUMS.
- Código extraído em `src/` com prova de fidelidade byte a byte (`npm run verify`).
- Declaração da plataforma (regras de acesso do banco) preservada em `platform/`.
- Suíte de testes reconstruída: 59 de núcleo e 9 de navegador (1 marcado como bug conhecido).
- Documentação: README, regras de negócio, auditoria, arquitetura, decisões.
- **O comportamento do aplicativo não foi alterado.**
