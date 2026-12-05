-- DN Adesivos — esquema inicial do banco D1.
-- Os documentos do app continuam no mesmo formato JSON que ele já usa
-- (coleção/id), para que o Store e o backup não mudem. O que muda é que
-- toda gravação passa pela API, que confere a função da pessoa.

CREATE TABLE IF NOT EXISTS docs (
  col        TEXT NOT NULL,
  id         TEXT NOT NULL,
  data       TEXT NOT NULL,           -- JSON do documento
  updated_at TEXT NOT NULL,           -- carimbo do servidor (ISO)
  updated_by TEXT NOT NULL,           -- id da pessoa autenticada
  PRIMARY KEY (col, id)
);

-- Auditoria somente-acréscimo (I-06): o banco recusa alterar ou apagar.
CREATE TABLE IF NOT EXISTS audit_log (
  id    TEXT PRIMARY KEY,
  data  TEXT NOT NULL,
  actor TEXT NOT NULL,                -- id autenticado, não o que o navegador disse
  at    TEXT NOT NULL                 -- carimbo do servidor
);
CREATE INDEX IF NOT EXISTS audit_log_at ON audit_log(at);
CREATE TRIGGER IF NOT EXISTS audit_log_sem_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'auditoria é somente-acréscimo'); END;
CREATE TRIGGER IF NOT EXISTS audit_log_sem_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'auditoria é somente-acréscimo'); END;

-- Chaves de acesso da equipe. Só o hash SHA-256 da chave é guardado.
-- A chave tem 256 bits aleatórios, então um hash rápido basta (não é senha
-- escolhida por pessoa, não há dicionário para testar).
CREATE TABLE IF NOT EXISTS access_keys (
  key_hash     TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL,
  name         TEXT NOT NULL,
  is_owner     INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  created_by   TEXT NOT NULL,
  revoked_at   TEXT,
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS access_keys_user ON access_keys(user_id);
