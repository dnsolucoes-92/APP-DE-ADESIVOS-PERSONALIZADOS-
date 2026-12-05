# Backend próprio (Cloudflare Workers + D1)

**Estado:** implementado e testado **localmente** (Worker e banco D1 rodando no `workerd`, sem conta). **Ainda não existe na Cloudflare:** nada foi criado na conta e nenhum dado de produção foi migrado. O artifact continua sendo o sistema em uso.

## Como funciona

```
navegador ──► Worker "dn-adesivos-hml"
               ├─ /api/*   API: sessão, documentos, pessoas (valida a função em toda gravação)
               │            └─► D1 "dn-adesivos-hml"
               └─ resto    app estático (dist-cf/)
```

- **O app é o mesmo.** `dist-cf/index.html` é o `dist/index.html` do artifact com uma linha a mais: carrega `plataforma-cf.js` (`src/platform/cf-adapter.js`). Esse adaptador cria `window.claude` com a mesma forma que o Store já usa. Nenhuma tela foi alterada, e `npm run verify` continua provando que o artifact está intacto.
- **Sem sessão**, a raiz abre o **orçamentador do cliente**. É o link que vai para o cliente.
- **Com sessão**, abre o **gestor**.

## Entrada da equipe: link de acesso (ADR-010)

- Cada pessoa recebe um link `https://<endereço>/#acesso=<código>`. O código tem 256 bits aleatórios.
- Ao abrir o link, o código vai para a API, que devolve um cookie `HttpOnly; Secure; SameSite=Strict`. O código sai da barra de endereço na hora.
- O banco guarda **só o hash SHA-256** do código. Quem tiver acesso ao banco não consegue entrar.
- **Tirar o acesso** de alguém vale na hora, em qualquer aparelho.
- O **proprietário** é definido pela chave criada na instalação (`scripts/cf-acesso-proprietario.mjs`), nunca por um documento. Ninguém o rebaixa nem revoga pela API.

## O que o servidor garante (e antes só o navegador garantia)

| Regra | Onde |
|---|---|
| Cada coleção só é gravada por quem tem a permissão da função (`WRITE_PERMS`, usando a mesma matriz `src/core/rbac.js` do app) | `backend/src/index.js` |
| Só o proprietário gerencia funções e acessos | idem |
| Pessoa sem função atribuída só consulta | `roleOf` |
| "Proprietário" gravado para outra pessoa vira "Administrador" | `roleOf` |
| Auditoria somente-acréscimo; o autor é o autenticado, não o que o navegador diz | gatilhos SQL em `backend/migrations/0001_inicial.sql` e `putDoc` |
| Gravação exige cabeçalho próprio (`x-dn`) e cookie SameSite=Strict, contra CSRF | `handleApi` |
| Identificador, coleção, formato e tamanho do documento validados | `handleApi`, `putDoc` |

### O que ainda NÃO é garantido no servidor (registrado, não escondido)

- **Leitura:** toda pessoa com acesso lê todas as coleções, inclusive custos. O cálculo de preço roda no navegador e precisa da tabela com custos. Separar isso exige mover o cálculo para o servidor.
- **Conteúdo do documento:** o servidor confere quem grava em qual coleção, mas não recalcula preço nem limite de desconto. Essas regras continuam no app.
- **Envio de arte e instalação como app de computador** não existem nesta versão (dependiam da plataforma do Claude). O app já trata a ausência.
- **Numeração (I-08):** continua a mitigação do app. A numeração atômica no banco é o próximo passo natural.
- **Tela para criar acessos da equipe:** a API existe (`POST /api/people`) e está testada; a tela ainda não. Ver "Pendências".

## Custo e limites (plano gratuito)

- Workers Free: 100 mil requisições por dia. Uma abertura do gestor faz cerca de 12 requisições.
- D1 Free: 5 GB no total, 5 milhões de leituras e 100 mil escritas por dia. O banco atual tem 15 KB.
- Ao passar do limite, as requisições falham até o dia seguinte. **Não há cobrança.**
- Risco: alguém mal-intencionado pode gastar a cota de leitura com tentativas de login. Mitigação disponível sem custo: uma regra de limite de taxa no painel da Cloudflare para `/api/login`.

## Comandos

| Comando | O que faz |
|---|---|
| `npm run build:cf` | Monta `dist-cf/` |
| `npm run cf:dev` | Sobe tudo localmente em http://127.0.0.1:8787 (banco local em `backend/.wrangler/`) |
| `node scripts/cf-acesso-proprietario.mjs --local --url http://127.0.0.1:8787` | Cria a chave do proprietário local e grava o link em `acesso-proprietario.txt` (fora do git) |
| `npm run test:cf` | Testes do app real contra o Worker real, com banco novo a cada execução |

## Publicação (ainda não feita)

Só em **homologação**, e só com o token da Cloudflare informado pelo formulário seguro da sessão:

1. `wrangler d1 create dn-adesivos-hml` e colocar o `database_id` em `backend/wrangler.toml`.
2. `wrangler d1 migrations apply dn-adesivos-hml --remote`.
3. `npm run build:cf && cd backend && wrangler deploy`.
4. `node scripts/cf-acesso-proprietario.mjs --remote --url https://dn-adesivos-hml.<conta>.workers.dev`.
5. Ensaio de migração com uma **cópia** do backup, pelo restaurador que já existe no app.

Produção (banco próprio, migração real, novo endereço): **só com aprovação do proprietário**.

## Backup e recuperação

- D1 Time Travel: restaura o banco para qualquer minuto dos últimos 7 dias (`wrangler d1 time-travel restore`), incluso no plano gratuito.
- O backup do app (`dn-gestao-adesivos`) continua funcionando nesta versão, e é a rota de volta para o artifact.
