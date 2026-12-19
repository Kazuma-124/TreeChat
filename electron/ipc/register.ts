import * as db from '../db.js';
import { refresh } from '../services/apiConfig.js';
import { getTree, getNode, getPathIds } from '../services/treeStore.js';
import { encrypt } from '../services/crypto.js';
import { runAsk } from '../services/chatPipeline.js';
import { uploadResources } from '../services/resourceService.js';
import { handle, emit } from './dispatch.js';
import { invalidateFiles, invalidateAll } from '../services/resourceCache.js';
import type { ConfigInput, PromptPack } from '../../shared/types.js';

function configTable(kind: string): db.ConfigTable {
  if (kind === 'main') return 'api_configs';
  if (kind === 'split') return 'split_configs';
  throw new Error('kind 必须是 main / split');
}
function splitWarnings(data: ConfigInput) {
  const warnings = ['切分依赖 JSON mode：若模型不支持，运行时将自动回退不切分（可正常对话）'];
  if (data.send_image && !data.supports_multimodal) warnings.unshift('send_image 已开启但该切分模型标记为不支持多模态，第二轮将不传图');
  return warnings;
}
function remove(id: number, key: 'treeId' | 'nodeId') {
  if (!id) throw new Error(`${key} 必填`);
  const result = key === 'treeId' ? db.deleteTree(id) : db.deleteSubtree(id);
  emit('tree', { type: 'removed', nodeId: id });
  return result;
}
function readPacks(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  if (typeof data !== 'string') throw new Error('导入内容必须是数组或 JSON 数组文本');
  try { const parsed: unknown = JSON.parse(data); if (Array.isArray(parsed)) return parsed; } catch { /* 统一提示 */ }
  throw new Error('导入内容不是合法 JSON 数组');
}
// 导入时容忍旧格式，交互保存时由 handler 严格校验。
function packRow(p: Partial<PromptPack>, name: string, template: string, tree_id: number | null, created_at: number): db.PackRowInput {
  return { name: name.trim(), template, type: p.type === 'split' || p.type === 'prefix' ? p.type : 'system',
    trigger: p.trigger ?? null, enabled: p.enabled ? 1 : 0, scope: tree_id == null ? 'global' : 'tree', tree_id, created_at };
}
export function registerIpc(): void {
  handle('tree:list')(db.listTrees);
  handle('tree:create')(({ title }) => {
    const head = db.createTree(title), tree = { treeId: head.id, title: title ?? '未命名' };
    emit('tree', { type: 'created', ...tree, createdAt: head.created_at });
    return tree;
  });
  handle('tree:rename')(({ treeId, title }) => {
    title = String(title ?? '').trim();
    if (!treeId) throw new Error('treeId 必填');
    if (!title) throw new Error('标题不能为空');
    db.renameTree(treeId, title);
    emit('tree', { type: 'rename', treeId, title });
    return { treeId, title };
  });
  handle('tree:get')(({ treeId }) => {
    if (!treeId) throw new Error('treeId 必填');
    refresh(treeId);
    const tree = getTree(treeId);
    if (!tree) throw new Error('树不存在');
    return tree;
  });
  handle('tree:delete')(({ treeId }) => remove(treeId, 'treeId'));
  handle('node:focus')(({ nodeId }) => {
    if (!nodeId) throw new Error('nodeId 必填');
    const ancestors = getNode(nodeId) ? db.getAncestorPath(nodeId) : [], node = ancestors.pop();
    if (!node) throw new Error('节点不存在');
    return { node, ancestors, pathIds: getPathIds(nodeId) };
  });
  handle('node:ask')(({ nodeId, input, resourceIds }) => runAsk({ nodeId, input, resourceIds }));
  handle('node:delete')(({ nodeId }) => remove(nodeId, 'nodeId'));
  handle('tree:search')(({ q }) => db.treeSearch(q));
  handle('resource:upload')(({ items }) => uploadResources(items));
  handle('resource:dedup')(() => {
    const result = db.dedupResources();
    invalidateAll();
    emit('resource', { type: 'dedup', result });
    return result;
  });
  handle('resource:orphans')(db.listOrphans);
  handle('resource:delete')(({ path }) => {
    if (!path) throw new Error('path 必填');
    const result = db.deleteOrphanFile(path);
    invalidateFiles([path]);
    emit('resource', { type: 'orphanDeleted', path });
    return result;
  });
  handle('config:list')(db.listConfigs);
  handle('config:save')(({ kind, data }) => {
    const table = configTable(kind), name = data.name?.trim();
    if (!name) throw new Error('方案名称必填');
    if (!data.base_url?.trim()) throw new Error('接口地址必填');
    let id = data.id;
    const key = id == null ? data.api_key ?? '' : String(data.api_key || '').trim();
    const row = { name, base_url: data.base_url.trim(), model: data.model?.trim() || 'gpt-4o-mini',
      api_key: id != null && !key ? db.getConfigApiKey(table, id) ?? '' : encrypt(key) ?? null,
      supports_multimodal: data.supports_multimodal ? 1 : 0, mock: data.mock ? 1 : 0,
      send_image: data.send_image ? 1 : 0, image_detail: data.image_detail ?? null, created_at: Date.now() };
    if (id == null) id = db.insertConfig(table, row);
    else db.updateConfig(table, id, row);
    emit('config', { type: 'saved', kind, id });
    return { id, kind, warnings: kind === 'split' ? splitWarnings(data) : [] };
  });
  handle('config:delete')(({ kind, id }) => {
    db.deleteConfig(configTable(kind), id);
    emit('config', { type: 'deleted', kind, id });
    return { ok: true, kind, id };
  });
  handle('settings:get')(db.listSettings);
  handle('settings:set')(({ key, value }) => {
    if (!key) throw new Error('key 必填');
    value = String(value ?? '');
    db.setSetting(key, value);
    if (['default_api_config_id', 'default_split_config_id'].includes(key)) emit('config', { type: 'settings', key });
    return { key, value };
  });
  handle('pack:list')(db.listPacks);
  handle('pack:save')(({ data }) => {
    if (!data.name?.trim()) throw new Error('包名称必填');
    if (!['split', 'system', 'prefix'].includes(data.type ?? '')) throw new Error('type 必须是 split / system / prefix');
    if (!data.template) throw new Error('模板内容必填');
    const treeId = data.scope === 'tree' ? data.tree_id ?? null : null;
    if (data.scope === 'tree' && treeId == null) throw new Error('tree 级包必须指定 tree_id');
    const row = packRow(data, data.name, data.template, treeId, Date.now());
    let id = data.id;
    if (id == null) id = db.insertPack(row);
    else db.updatePack(id, row);
    const saved = db.getPack(id);
    if (!saved) throw new Error(`提示词包写入后读取失败：id=${id}`);
    return saved;
  });
  handle('pack:delete')(({ id }) => { db.deletePack(id); return { ok: true, id }; });
  handle('pack:import')(({ data }) => {
    const packs = readPacks(data), now = Date.now();
    let imported = 0;
    for (const item of packs) {
      if (!item || typeof item !== 'object') continue;
      const p = item as Record<string, unknown>;
      if (typeof p.name !== 'string' || typeof p.template !== 'string') continue;
      const treeId = p.scope === 'tree' && typeof p.tree_id === 'number' ? p.tree_id : null;
      const type = p.type === 'split' || p.type === 'prefix' ? p.type : 'system';
      const trigger = typeof p.trigger === 'string' ? p.trigger : null;
      db.insertPack(packRow({ type, trigger, enabled: Number(!!p.enabled) }, p.name, p.template, treeId, now));
      imported++;
    }
    return { imported };
  });
  handle('pack:export')(db.listPacks);
}
