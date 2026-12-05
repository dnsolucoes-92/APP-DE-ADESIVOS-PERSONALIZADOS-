# Histórico de mudanças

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
