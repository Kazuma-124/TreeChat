import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { existsSync, mkdirSync, renameSync, rmSync, readdirSync, statSync } from 'fs';
import path from 'path';
import type { AskNode, NodeResource, OrphanEntry, SearchHit, TreeMeta, MainConfig, ConfigList,
  PromptPack, PackType, Settings } from '../shared/types.js';

export interface NodeRow extends AskNode {}
export interface StoreNodeRow extends Pick<NodeRow, 'id' | 'parent_id' | 'sibling_index' | 'input' | 'created_at'> {}
export interface TreeRootRow extends TreeMeta {}
export interface TreeConfigRefs { api_config_id: number | null; split_config_id: number | null }
export interface RootRow extends TreeConfigRefs { node_id: number; title: string; created_at: number }
export interface ResourceRow {
  id: number; kind: string; data: string; filename: string | null;
  content_hash: string; dedup_status: string; created_at: number;
}
export interface ResourceInsertInput extends Omit<NodeResource, 'id'> { content_hash: string; created_at: number }
export type AncestorNode = NodeRow & { resources: NodeResource[] };
export type ConfigTable = 'api_configs' | 'split_configs';
export interface ConfigRowInput extends Omit<MainConfig, 'id' | 'mock'> {
  api_key: string | null; mock?: number; send_image?: number; image_detail?: string | null;
}
export interface ConfigRow extends Omit<ConfigRowInput, 'mock' | 'send_image'> {
  id: number; mock?: number | null; send_image?: number | null;
}
export interface PackRowInput extends Omit<PromptPack, 'id'> {}

const modelColumns = `id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, base_url TEXT NOT NULL,
  api_key TEXT NOT NULL, model TEXT NOT NULL, supports_multimodal INTEGER NOT NULL DEFAULT 0`;
const SCHEMA = `
CREATE TABLE IF NOT EXISTS api_configs (
  ${modelColumns}, mock INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS split_configs (
  ${modelColumns}, send_image INTEGER NOT NULL DEFAULT 0, image_detail TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS nodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id INTEGER REFERENCES nodes(id), sibling_index INTEGER NOT NULL DEFAULT 0,
  input TEXT NOT NULL, reply TEXT NOT NULL DEFAULT '', raw_input TEXT, context_tokens INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS root_nodes (
  node_id INTEGER PRIMARY KEY REFERENCES nodes(id), title TEXT NOT NULL DEFAULT '未命名',
  api_config_id INTEGER REFERENCES api_configs(id), split_config_id INTEGER REFERENCES split_configs(id), created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS resources (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL CHECK(kind IN ('image','file','code','text')),
  data TEXT NOT NULL, filename TEXT, content_hash TEXT NOT NULL,
  dedup_status TEXT NOT NULL DEFAULT 'pending' CHECK(dedup_status IN ('pending','normal')), created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS node_resources (
  node_id INTEGER NOT NULL REFERENCES nodes(id), resource_id INTEGER NOT NULL REFERENCES resources(id),
  PRIMARY KEY (node_id, resource_id));
CREATE TABLE IF NOT EXISTS prompt_packs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, type TEXT NOT NULL CHECK(type IN ('split','system','prefix')),
  trigger TEXT, template TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
  scope TEXT NOT NULL DEFAULT 'global' CHECK(scope IN ('global','tree')),
  tree_id INTEGER REFERENCES root_nodes(node_id), created_at INTEGER NOT NULL,
  CHECK ((scope = 'global' AND tree_id IS NULL) OR (scope = 'tree' AND tree_id IS NOT NULL)));
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_nodes_parent_sibling ON nodes(parent_id, sibling_index);
CREATE INDEX IF NOT EXISTS idx_nodes_created ON nodes(created_at);
CREATE INDEX IF NOT EXISTS idx_resources_hash ON resources(content_hash);
CREATE INDEX IF NOT EXISTS idx_resources_dedup ON resources(dedup_status);
CREATE INDEX IF NOT EXISTS idx_prompt_packs_type_scope ON prompt_packs(type, scope);
CREATE INDEX IF NOT EXISTS idx_root_nodes_created ON root_nodes(created_at);`;

let db: DatabaseSync | null = null, dataDir = '';
export function initDb(dir: string): DatabaseSync {
  if (db) return db;
  dataDir = dir;
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  db = new DatabaseSync(path.join(dir, 'treechat.db'), { allowUnknownNamedParameters: true });
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; ${SCHEMA}`);
  return db;
}
export function resourcesDir(): string { return path.join(dataDir, 'resources'); }
export function orphansDir(): string { return path.join(dataDir, 'orphans'); }
export function getDb(): DatabaseSync {
  if (!db) throw new Error('数据库尚未初始化：initDb() 必须在主进程启动时调用');
  return db;
}
export function withTx<T>(fn: (d: DatabaseSync) => T): T {
  const d = getDb();
  d.exec('BEGIN');
  try {
    const out = fn(d);
    d.exec('COMMIT');
    return out;
  } catch (e) { d.exec('ROLLBACK'); throw e; }
}

// node:sqlite 不推断查询列，行类型只在数据层声明。所有值均通过占位符绑定。
const marks = (values: readonly unknown[]) => values.map(() => '?').join(',');
const run = (sql: string, ...args: SQLInputValue[]) => getDb().prepare(sql).run(...args);
const all = <T>(sql: string, ...args: SQLInputValue[]): T[] => getDb().prepare(sql).all(...args) as unknown as T[];
function one<T>(sql: string, ...args: SQLInputValue[]): T | null {
  return (getDb().prepare(sql).get(...args) as T | undefined) ?? null;
}
function requireNode(id: number): NodeRow {
  const node = one<NodeRow>('SELECT * FROM nodes WHERE id = ?', id);
  if (!node) throw new Error(`节点写入后读取失败：id=${id}`);
  return node;
}
const insertNodeSql = `INSERT INTO nodes (parent_id, sibling_index, input, reply, raw_input, context_tokens, created_at)
  VALUES (?, ?, ?, ?, ?, NULL, ?)`;
export function createTree(title = '未命名'): NodeRow {
  return withTx(() => {
    const now = Date.now();
    const id = Number(run(insertNodeSql, null, 0, '', '', null, now).lastInsertRowid);
    run('INSERT INTO root_nodes (node_id, title, api_config_id, split_config_id, created_at) VALUES (?, ?, NULL, NULL, ?)', id, title, now);
    return requireNode(id);
  });
}
// 同一批兄弟节点共用时间戳，序号从当前最大值递增。
function nodeWriter(d: DatabaseSync, parent: number, raw: string | null) {
  const now = Date.now();
  let next = one<{ n: number }>('SELECT COALESCE(MAX(sibling_index) + 1, 0) AS n FROM nodes WHERE parent_id = ?', parent)?.n ?? 0;
  const insert = d.prepare(insertNodeSql);
  const link = d.prepare('INSERT OR IGNORE INTO node_resources (node_id, resource_id) VALUES (?, ?)');
  return (input: string, reply: string, ids: number[]): NodeRow => {
    const id = Number(insert.run(parent, next++, input, reply, raw, now).lastInsertRowid);
    for (const rid of ids) link.run(id, rid);
    return requireNode(id);
  };
}
type NodeOptions = { raw_input?: string | null; resourceIds?: number[] };
type SplitPair = { input?: string; reply?: string; resources?: number[] };
export function insertNode(parentId: number, opts: NodeOptions & { input: string; reply: string }): NodeRow {
  const { input, reply, raw_input = null, resourceIds = [] } = opts;
  return withTx(d => nodeWriter(d, parentId, raw_input)(input, reply, resourceIds));
}
export function insertSplitNodes(parentId: number, pairs: SplitPair[], opts: NodeOptions = {}): NodeRow[] {
  const { raw_input = null, resourceIds = [] } = opts;
  return withTx(d => {
    const add = nodeWriter(d, parentId, raw_input);
    return pairs.map(p => add(p.input ?? '', p.reply ?? '',
      (p.resources ?? []).map(i => resourceIds[i]).filter(id => id !== undefined)));
  });
}
export function updateContextTokens(nodeId: number, promptTokens: number): void {
  if (nodeId == null || promptTokens == null) return;
  run(`UPDATE nodes SET context_tokens = CASE WHEN context_tokens IS NULL OR ? < context_tokens THEN ?
    ELSE context_tokens END WHERE id = ?`, promptTokens, promptTokens, nodeId);
}

// 文件缺失时仍删除数据库记录，避免重复孤儿化。
function moveToOrphans(d: DatabaseSync, ids: number[]): number {
  if (!ids.length) return 0;
  const find = d.prepare('SELECT id, data, filename, content_hash, dedup_status FROM resources WHERE id = ?');
  const del = d.prepare('DELETE FROM resources WHERE id = ?');
  for (const id of ids) {
    const r = find.get(id) as Pick<ResourceRow, 'data' | 'filename' | 'content_hash' | 'dedup_status'> | undefined;
    if (!r) continue;
    const dir = path.join(orphansDir(), r.dedup_status);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, r.content_hash + path.extname(r.filename ?? ''));
    try { renameSync(r.data, dest); } catch {}
    del.run(id);
  }
  return ids.length;
}
// 每个节点只有一个父节点，下行若成环必回到起点。查询与删除共用同一遍历。
const subtree = `WITH RECURSIVE subtree(id, depth, root) AS (SELECT id, 0, id FROM nodes WHERE id = ? UNION ALL
  SELECT n.id, s.depth + 1, s.root FROM nodes n JOIN subtree s ON n.parent_id = s.id WHERE n.id <> s.root)`;
export function deleteSubtree(nodeId: number): { deleted: number; orphaned: number } {
  return withTx(d => {
    // 自引用外键无 CASCADE，必须先解除关联再从叶子向上删。
    const ids = all<{ id: number }>(`${subtree} SELECT id FROM subtree ORDER BY depth DESC`, nodeId).map(r => r.id);
    if (!ids.length) return { deleted: 0, orphaned: 0 };
    const where = `FROM node_resources WHERE node_id IN (${marks(ids)})`;
    const linked = all<{ resource_id: number }>(`SELECT DISTINCT resource_id ${where}`, ...ids);
    run('DELETE FROM root_nodes WHERE node_id = ? AND EXISTS (SELECT 1 FROM nodes WHERE id = ? AND parent_id IS NULL)', nodeId, nodeId);
    run(`DELETE ${where}`, ...ids);
    const del = d.prepare('DELETE FROM nodes WHERE id = ?');
    for (const id of ids) del.run(id);
    const refs = d.prepare('SELECT COUNT(*) AS c FROM node_resources WHERE resource_id = ?');
    const unused = linked.map(r => r.resource_id).filter(id => refs.get(id)?.c === 0);
    return { deleted: ids.length, orphaned: moveToOrphans(d, unused) };
  });
}
export function deleteTree(treeId: number): { deleted: number; orphaned: number } { return deleteSubtree(treeId); }
export function cleanupOrphans(): { orphaned: number } {
  return withTx(d => {
    const rows = all<{ id: number }>(`SELECT r.id FROM resources r WHERE NOT EXISTS
      (SELECT 1 FROM node_resources nr WHERE nr.resource_id = r.id) ORDER BY r.id`);
    return { orphaned: moveToOrphans(d, rows.map(r => r.id)) };
  });
}
export function dedupResources(): { merged: number; markedNormal: number } {
  return withTx(d => {
    const pending = all<ResourceRow>("SELECT * FROM resources WHERE dedup_status = 'pending' ORDER BY id");
    const find = d.prepare("SELECT id FROM resources WHERE dedup_status = 'normal' AND content_hash = ? ORDER BY id LIMIT 1");
    const mark = d.prepare("UPDATE resources SET dedup_status = 'normal' WHERE id = ?");
    const reassign = d.prepare('UPDATE node_resources SET resource_id = ? WHERE resource_id = ?');
    const del = d.prepare('DELETE FROM resources WHERE id = ?');
    let merged = 0, markedNormal = 0;
    for (const p of pending) {
      const twin = find.get(p.content_hash);
      if (!twin) { mark.run(p.id); markedNormal++; continue; }
      reassign.run(twin.id, p.id);
      del.run(p.id);
      try { rmSync(p.data, { force: true }); } catch {}
      merged++;
    }
    return { merged, markedNormal };
  });
}

const ancestors = `WITH RECURSIVE path AS (SELECT id, parent_id FROM nodes WHERE id = ? UNION
  SELECT n.id, n.parent_id FROM nodes n JOIN path p ON n.id = p.parent_id)`;
export function getAncestorPath(nodeId: number): AncestorNode[] {
  const nodes = all<NodeRow>(`${ancestors} SELECT n.* FROM path JOIN nodes n USING (id)
    WHERE input <> '' OR reply <> '' ORDER BY n.id`, nodeId);
  if (!nodes.length) return [];
  const ids = nodes.map(n => n.id);
  const resources = all<NodeResource & { node_id: number }>(`SELECT nr.node_id, r.id, r.kind, r.data, r.filename
    FROM node_resources nr JOIN resources r ON r.id = nr.resource_id WHERE nr.node_id IN (${marks(ids)}) ORDER BY nr.node_id`, ...ids);
  const byNode = new Map<number, NodeResource[]>(ids.map(id => [id, []]));
  for (const { node_id, ...resource } of resources) byNode.get(node_id)?.push(resource);
  return nodes.map(n => ({ ...n, resources: byNode.get(n.id) ?? [] }));
}
type SubtreeRow = Omit<StoreNodeRow, 'input'> & { depth: number; preview: string };
export function getSubtree(nodeId: number, previewLen = 20): SubtreeRow[] {
  return all(`${subtree} SELECT n.id, n.parent_id, n.sibling_index, n.created_at, s.depth, substr(n.input, 1, ?) AS preview
    FROM subtree s JOIN nodes n ON n.id = s.id ORDER BY s.depth, n.parent_id, n.sibling_index`, nodeId, previewLen);
}
export function treeSearch(keyword: string, limit = 100): SearchHit[] {
  const d = getDb();
  if (!keyword) return [];
  const kw = `%${keyword}%`;
  const hits = all<Pick<NodeRow, 'id' | 'input' | 'reply' | 'created_at'>>(`SELECT id, input, reply, created_at FROM nodes
    WHERE input LIKE ? OR reply LIKE ? ORDER BY created_at DESC LIMIT ?`, kw, kw, limit);
  const root = d.prepare(`${ancestors} SELECT COALESCE(parent_id, id) AS treeId FROM path p
    WHERE NOT EXISTS (SELECT 1 FROM nodes WHERE id = p.parent_id)`);
  return hits.flatMap(({ id: nodeId, input, reply, created_at }) => {
    const treeId = root.get(nodeId)?.treeId;
    if (typeof treeId !== 'number') return [];
    return [{ nodeId, treeId, inputPreview: input.slice(0, 60), replyPreview: reply.slice(0, 60), created_at }];
  });
}
export function listOrphans(): OrphanEntry[] {
  const items: OrphanEntry[] = [];
  for (const category of ['normal', 'pending'] as const) {
    const dir = path.join(orphansDir(), category);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      if (!f.isFile()) continue;
      const fp = path.join(dir, f.name), st = statSync(fp);
      items.push({ category, hash: path.parse(f.name).name, filename: f.name, size: st.size, path: fp, mtime: st.mtimeMs });
    }
  }
  return items;
}
export function deleteOrphanFile(filePath: string): { deleted: boolean } {
  const p = path.resolve(filePath);
  if (!p.startsWith(path.resolve(orphansDir()) + path.sep)) throw new Error('只允许删除孤儿区内的文件');
  if (!existsSync(p)) return { deleted: false };
  rmSync(p, { force: true });
  return { deleted: true };
}

export function listTrees(): TreeMeta[] { return all('SELECT node_id AS treeId, title, created_at FROM root_nodes ORDER BY created_at'); }
export function listTreeRoots(): TreeRootRow[] { return listTrees(); }
export function renameTree(treeId: number, title: string): void { run('UPDATE root_nodes SET title = ? WHERE node_id = ?', title, treeId); }
export function listAllNodes(): StoreNodeRow[] {
  return all('SELECT id, parent_id, sibling_index, input, created_at FROM nodes ORDER BY id');
}
export function listConfigs(): ConfigList {
  const fields = 'SELECT id, name, base_url, model, supports_multimodal,';
  return { main: all(`${fields} mock, created_at FROM api_configs ORDER BY created_at`),
    split: all(`${fields} send_image, image_detail, created_at FROM split_configs ORDER BY created_at`) };
}
export function getConfigApiKey(table: ConfigTable, id: number): string | undefined {
  return one<{ api_key: string }>(`SELECT api_key FROM ${table} WHERE id = ?`, id)?.api_key;
}
export function getConfigRow(table: ConfigTable, id: number): ConfigRow | null {
  return one(`SELECT * FROM ${table} WHERE id = ?`, id);
}
export function getTreeConfigRefs(treeId: number): TreeConfigRefs | null {
  return one('SELECT api_config_id, split_config_id FROM root_nodes WHERE node_id = ?', treeId);
}

// SQL 列名仅来自内部固定字段，不能直接拼接调用方传入的对象键。
type Fields = Record<string, SQLInputValue>;
function insert(table: ConfigTable | 'prompt_packs' | 'resources', fields: Fields): number {
  const cols = Object.keys(fields);
  return Number(run(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${marks(cols)})`, ...Object.values(fields)).lastInsertRowid);
}
function update(table: ConfigTable | 'prompt_packs', id: number, fields: Fields): void {
  const sets = Object.keys(fields).map(k => `${k}=?`).join(',');
  run(`UPDATE ${table} SET ${sets} WHERE id=?`, ...Object.values(fields), id);
}
function configFields(table: ConfigTable, row: ConfigRowInput): Fields {
  const { name, base_url, api_key, model, supports_multimodal, created_at } = row;
  const base = { name, base_url, api_key, model, supports_multimodal };
  return table === 'api_configs' ? { ...base, mock: row.mock ?? 0, created_at }
    : { ...base, send_image: row.send_image ?? 0, image_detail: row.image_detail ?? null, created_at };
}
export function insertConfig(table: ConfigTable, row: ConfigRowInput): number { return insert(table, configFields(table, row)); }
export function updateConfig(table: ConfigTable, id: number, row: ConfigRowInput): void { update(table, id, configFields(table, row)); }
export function deleteConfig(table: ConfigTable, id: number): void {
  const ref = table === 'api_configs' ? 'api_config_id' : 'split_config_id';
  run(`UPDATE root_nodes SET ${ref} = NULL WHERE ${ref} = ?`, id);
  run(`DELETE FROM ${table} WHERE id = ?`, id);
}
export function listSettings(): Settings {
  const out: Settings = {};
  for (const r of all<{ key: string; value: string }>('SELECT key, value FROM settings')) out[r.key] = r.value;
  return out;
}
export function setSetting(key: string, value: string): void { run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', key, value); }
export function getSetting(key: string): string | null {
  return one<{ value: string }>('SELECT value FROM settings WHERE key = ?', key)?.value ?? null;
}
function packFields({ name, type, trigger, template, enabled, scope, tree_id, created_at }: PackRowInput) {
  return { name, type, trigger, template, enabled, scope, tree_id, created_at };
}
export function listPacks(): PromptPack[] { return all('SELECT * FROM prompt_packs ORDER BY created_at'); }
export function getPack(id: number): PromptPack | null { return one('SELECT * FROM prompt_packs WHERE id = ?', id); }
export function insertPack(row: PackRowInput): number { return insert('prompt_packs', packFields(row)); }
export function updatePack(id: number, row: PackRowInput): void { update('prompt_packs', id, packFields(row)); }
export function deletePack(id: number): void { run('DELETE FROM prompt_packs WHERE id = ?', id); }
export function listEnabledPacks(type: PackType, scene: string, treeId: number | null): PromptPack[] {
  const scope = treeId == null ? "scope='global'" : "scope='tree' AND tree_id=?";
  return all(`SELECT * FROM prompt_packs WHERE ${scope} AND type=? AND enabled=1 AND (trigger IS NULL OR trigger=?) ORDER BY id`,
    ...(treeId == null ? [type, scene] : [treeId, type, scene]));
}
export function getResourcesByIds(ids: number[]): NodeResource[] {
  return ids.length ? all(`SELECT id, kind, data, filename FROM resources WHERE id IN (${marks(ids)}) ORDER BY id`, ...ids) : [];
}
export function insertResource({ kind, data, filename, content_hash, created_at }: ResourceInsertInput): number {
  return insert('resources', { kind, data, filename, content_hash, dedup_status: 'pending', created_at });
}
