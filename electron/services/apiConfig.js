import { getDb, withTx } from '../db.js';
import { randomUUID } from 'crypto';
import { encrypt, decrypt, isEncrypted } from './crypto.js';

// API 方案配置：完全由用户在 UI 中保存并启用（base_url / api_key / model / mock）。
// 本地单用户：配置保存在本机数据库，api_key 落库前经 crypto.js 加密。
// 未配置任何方案时由调用方提示用户去「⚙ API」配置。

function maskKey(k) {
  if (!k) return '';
  if (k.length <= 8) return '****';
  return k.slice(0, 4) + '****' + k.slice(-4);
}

function parseJSON(s, fallback) {
  try {
    return s ? JSON.parse(s) : fallback;
  } catch {
    return fallback;
  }
}

export function listConfigs() {
  const rows = getDb()
    .prepare(
      'SELECT id, name, base_url, api_key, model, is_mock, is_active, paired_models, created_at, updated_at FROM api_configs ORDER BY is_active DESC, updated_at DESC'
    )
    .all();
  return rows.map((r) => ({ ...r, api_key: maskKey(decrypt(r.api_key)), paired_models: parseJSON(r.paired_models, []) }));
}

export function getConfig(id) {
  const row = getDb().prepare('SELECT * FROM api_configs WHERE id = ?').get(id) || null;
  if (row) {
    const dk = decrypt(row.api_key);
    // 解密失败（主密钥已变更）：返回空串，强制用户在编辑表单重新填入，避免把密文二次加密。
    row.api_key = isEncrypted(dk) ? '' : dk;
    row.paired_models = parseJSON(row.paired_models, []);
  }
  return row;
}

export function getActiveConfig() {
  const row = getDb().prepare('SELECT * FROM api_configs WHERE is_active = 1 LIMIT 1').get();
  if (row) {
    const dk = decrypt(row.api_key);
    if (isEncrypted(dk)) {
      // 主密钥不匹配导致无法解密：抛出清晰可执行的错误，而非把密文当作 Key 发给 LLM（会误报 401）。
      throw new Error(
        `API Key 解密失败：主密钥已变更，密文无法还原。请在「⚙ API」中删除并重新添加方案「${row.name}」`
      );
    }
    row.api_key = dk;
  }
  // 未配置任何方案时返回 null，由 chatGenerator 等调用方提示用户去配置。
  return row || null;
}

export function createConfig({ name, base_url, api_key, model, is_mock, paired_models }) {
  const db = getDb();
  const id = randomUUID();
  const now = Date.now();
  const exists = db.prepare('SELECT COUNT(*) AS c FROM api_configs').get().c;
  const is_active = exists === 0 ? 1 : 0; // 首个配置自动启用
  db.prepare(
    `INSERT INTO api_configs (id, name, base_url, api_key, model, is_mock, is_active, paired_models, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`
  ).run(id, name, base_url, encrypt(api_key), model, is_mock ? 1 : 0, is_active, JSON.stringify(paired_models || []), now, now);
  return getConfig(id);
}

export function updateConfig(id, fields) {
  const db = getDb();
  const cur = getConfig(id);
  if (!cur) return null;
  const name = fields.name ?? cur.name;
  const base_url = fields.base_url ?? cur.base_url;
  // 编辑表单回填的是已解密明文，这里一律重新加密后写回。
  const api_key = fields.api_key != null ? encrypt(fields.api_key) : cur.api_key;
  const model = fields.model ?? cur.model;
  const is_mock = fields.is_mock !== undefined ? (fields.is_mock ? 1 : 0) : cur.is_mock;
  // getConfig 已把 paired_models 解析为数组，回写时必须重新序列化为 JSON 字符串。
  const paired_models = fields.paired_models != null ? JSON.stringify(fields.paired_models) : JSON.stringify(cur.paired_models);
  db.prepare(
    'UPDATE api_configs SET name=?, base_url=?, api_key=?, model=?, is_mock=?, paired_models=?, updated_at=? WHERE id=?'
  ).run(name, base_url, api_key, model, is_mock, paired_models, Date.now(), id);
  return getConfig(id);
}

export function deleteConfig(id) {
  const db = getDb();
  db.prepare('DELETE FROM api_configs WHERE id = ?').run(id);
  const still = db.prepare('SELECT COUNT(*) AS c FROM api_configs WHERE is_active = 1').get().c;
  if (still === 0) {
    const next = db.prepare('SELECT id FROM api_configs ORDER BY updated_at DESC LIMIT 1').get();
    if (next) setActive(next.id);
  }
}

export function setActive(id) {
  const db = getDb();
  withTx(() => {
    db.prepare('UPDATE api_configs SET is_active = 0').run();
    db.prepare('UPDATE api_configs SET is_active = 1, updated_at = ? WHERE id = ?').run(Date.now(), id);
  });
}
