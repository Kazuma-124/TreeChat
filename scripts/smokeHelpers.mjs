import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setMasterKeyDir } from '../dist-electron/electron/services/crypto.js';

// Each smoke entry is a standalone Node process. Keep checking after a failed assertion.
let pass = 0, total = 0;
export function assert(condition, message) {
  total++;
  if (condition) pass++;
  else process.exitCode = 1;
  console.log(condition ? 'ok   -' : 'FAIL -', message);
}
process.once('exit', () => console.log(`--- 通过 ${pass} / ${total} 项断言 ---`));

export function throws(fn) {
  try { fn(); } catch { return true; }
  return false;
}

export function fixture(initDb) {
  const dir = mkdtempSync(join(tmpdir(), 'treechat-smoke-'));
  let db;
  process.once('exit', () => {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  });
  delete process.env.TREECHAT_MASTER_KEY;
  setMasterKeyDir(dir);
  db = initDb?.(dir);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const insert = (sql, ...args) => Number(run(sql, ...args).lastInsertRowid);
  const now = Date.now();
  const main = (name, url, key, model, vision = 0, mock = 0) => insert(
    'INSERT INTO api_configs (name, base_url, api_key, model, supports_multimodal, mock, created_at) VALUES (?,?,?,?,?,?,?)',
    name, url, key, model, vision, mock, now);
  const split = (name, url, key, model, vision = 1) => insert(
    'INSERT INTO split_configs (name, base_url, api_key, model, supports_multimodal, send_image, image_detail, created_at) VALUES (?,?,?,?,?,?,?,?)',
    name, url, key, model, vision, vision, vision ? 'low' : null, now);
  const pack = (name, template, treeId = null, type = 'split', trigger = 'second_round', scope = treeId ? 'tree' : 'global') => insert(
    'INSERT INTO prompt_packs (name, type, trigger, template, enabled, scope, tree_id, created_at) VALUES (?,?,?,?,?,?,?,?)',
    name, type, trigger, template, 1, scope, treeId, now);
  function file(kind, filename, data) {
    const path = join(dir, filename);
    writeFileSync(path, data);
    return { kind, filename, path };
  }
  return { dir, run, get, all, insert, main, split, pack, file };
}
