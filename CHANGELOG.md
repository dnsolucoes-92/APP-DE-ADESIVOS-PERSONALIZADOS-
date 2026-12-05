# Histórico de mudanças

## 2026-12-05: migração para repositório (sem mudança no app)
- Artifact publicado (versão `1796427845-f9e0`) preservado em `original/`, com SHA256SUMS.
- Código extraído em `src/` com prova de fidelidade byte a byte (`npm run verify`).
- Declaração da plataforma (regras de acesso do banco) preservada em `platform/`.
- Suíte de testes reconstruída: 59 de núcleo e 9 de navegador (1 marcado como bug conhecido).
- Documentação: README, regras de negócio, auditoria, arquitetura, decisões.
- **O comportamento do aplicativo não foi alterado.**
