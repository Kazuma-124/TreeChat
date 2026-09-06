import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync } from 'fs';
import path from 'path';

// 本地 SQLite 存储（Node 内置 node:sqlite，无需原生模块编译）。
// 库文件由主进程在 app.getPath('userData') 下创建，目录通过 initDb() 注入。
let db = null;

export function initDb(dir) {
  if (db) return db;
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  db = new DatabaseSync(path.join(dir, 'treechat.db'), {
    // 导入语句的具名参数较多，允许传入 SQL 未声明的 key，避免 ERR_INVALID_STATE
    allowUnknownNamedParameters: true,
  });
  db.exec('PRAGMA journal_mode = WAL');
  db.exec(SCHEMA);
  return db;
}

export function getDb() {
  if (!db) throw new Error('数据库尚未初始化：initDb() 必须在主进程启动时调用');
  return db;
}

// node:sqlite 没有 db.transaction()，用显式事务替代。
export function withTx(fn) {
  const d = getDb();
  d.exec('BEGIN');
  try {
    const out = fn(d);
    d.exec('COMMIT');
    return out;
  } catch (e) {
    d.exec('ROLLBACK');
    throw e;
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS conversation_trees (
  id            TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  root_node_id  TEXT,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS context_elements (
  id                  TEXT PRIMARY KEY,
  tree_id             TEXT NOT NULL,
  parent_id           TEXT,
  sibling_index       INTEGER NOT NULL DEFAULT 0,
  depth               INTEGER NOT NULL DEFAULT 0,
  user_message        TEXT NOT NULL,
  ai_message          TEXT,
  model               TEXT,
  model_config        TEXT,
  status              TEXT NOT NULL DEFAULT 'pending',
  summary             TEXT,
  tags                TEXT,
  token_count         INTEGER NOT NULL DEFAULT 0,
  context_element_ids TEXT,
  context_trace       TEXT,
  embedding           TEXT,
  resources           TEXT,
  has_resource        INTEGER NOT NULL DEFAULT 0,
  is_volatile         INTEGER NOT NULL DEFAULT 0,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS api_configs (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  base_url      TEXT NOT NULL,
  api_key       TEXT NOT NULL,
  model         TEXT NOT NULL,
  is_mock       INTEGER NOT NULL DEFAULT 0,
  is_active     INTEGER NOT NULL DEFAULT 0,
  paired_models TEXT,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ce_tree    ON context_elements(tree_id);
CREATE INDEX IF NOT EXISTS idx_ce_parent  ON context_elements(parent_id);
CREATE INDEX IF NOT EXISTS idx_cfg_active ON api_configs(is_active);

-- 每次模型调用的用量计量（检索 / 生成 / 资源简介），用于核对真实成本与缓存命中率
CREATE TABLE IF NOT EXISTS usage_log (
  id                TEXT PRIMARY KEY,
  node_id           TEXT,
  tree_id           TEXT,
  call_type         TEXT NOT NULL,
  model             TEXT,
  prompt_tokens     INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  cache_hit_tokens  INTEGER NOT NULL DEFAULT 0,
  cache_miss_tokens INTEGER NOT NULL DEFAULT 0,
  latency_ms        INTEGER NOT NULL DEFAULT 0,
  created_at        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_node ON usage_log(node_id);
`;
