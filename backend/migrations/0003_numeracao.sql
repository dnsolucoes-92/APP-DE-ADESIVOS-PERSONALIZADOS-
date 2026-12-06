-- I-08: a API confere se o número do orçamento/pedido já existe antes de
-- gravar. Este índice deixa essa conferência barata (não varre a coleção).
CREATE INDEX IF NOT EXISTS docs_numero ON docs(col, json_extract(data, '$.number'));
-- Limpeza diária de pedidos do site tratados (ver limparAntigos).
CREATE INDEX IF NOT EXISTS site_orders_tratados ON site_orders(status, handled_at);
