-- Tabela de preços que o orçamentador do cliente lê (precos-publicos.json).
-- Montada PELO SERVIDOR a partir da tabela ativa (src/core/publico.js), sem
-- custo, margem nem imposto. Uma linha só: a versão no ar.
CREATE TABLE IF NOT EXISTS public_prices (
  id           TEXT PRIMARY KEY CHECK (id = 'atual'),
  data         TEXT NOT NULL,
  fingerprint  TEXT NOT NULL,
  published_at TEXT NOT NULL,
  published_by TEXT NOT NULL
);
