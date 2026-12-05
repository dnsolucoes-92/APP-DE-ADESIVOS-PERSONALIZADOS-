-- Pedidos enviados pelo orçamentador do cliente (site). Entram como "novo"
-- e o gestor decide: montar o orçamento (pela importação que já existe)
-- ou descartar. O código DN1 é o mesmo que vai no WhatsApp.
CREATE TABLE IF NOT EXISTS site_orders (
  id         TEXT PRIMARY KEY,
  code       TEXT NOT NULL UNIQUE,      -- código DN1 completo (repetido = mesmo pedido)
  name       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'novo' CHECK (status IN ('novo', 'importado', 'descartado')),
  quote_id   TEXT,
  handled_by TEXT,
  handled_at TEXT
);
CREATE INDEX IF NOT EXISTS site_orders_status ON site_orders(status, created_at);

-- Limite de envios por origem e por hora (protege a cota gratuita).
CREATE TABLE IF NOT EXISTS site_rate (
  bucket TEXT PRIMARY KEY,              -- hash(ip) + hora
  n      INTEGER NOT NULL
);
