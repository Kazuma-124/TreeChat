import { randomUUID } from 'crypto';
import { ipcMain, BrowserWindow } from 'electron';
import { getDb, withTx } from '../db.js';
import {
  listConfigs,
  getConfig,
  createConfig,
  updateConfig,
  deleteConfig,
  setActive,
} from '../services/apiConfig.js';
import { processMessage } from '../services/messageProcessor.js';

// 统一入口：异常收敛为 Error(message)，让渲染侧 catch 到可读错误。
function handle(channel, fn) {
  ipcMain.handle(channel, async (event, arg = {}) => {
    try {
      return await fn(arg, event);
    } catch (e) {
      throw new Error(e?.message || String(e));
    }
  });
}

function parseResources(json) {
  if (!json) return [];
  try {
    const arr = JSON.parse(json);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function toMarkdown(tree, nodes) {
  const lines = [`# ${tree.title || '对话树'}`, ''];
  for (const n of nodes) {
    const indent = '  '.repeat(n.depth || 0);
    lines.push(`${indent}> **Q:** ${n.user_message || ''}`);
    const res = parseResources(n.resources);
    if (res.length) {
      lines.push(`${indent}> **资源(${res.length}):**`);
      for (const r of res) {
        const meta = [r.kind || '', r.filename || ''].filter(Boolean).join(' · ');
        const desc = r.description ? ` — ${r.description}` : '';
        const tags = Array.isArray(r.tags) && r.tags.length ? `  [${r.tags.join(', ')}]` : '';
        lines.push(`${indent}>   - ${meta}${desc}${tags}`);
      }
    }
    if (n.ai_message) lines.push(`${indent}> **A:** ${n.ai_message}`);
    if (n.summary) lines.push(`${indent}> *摘要: ${n.summary}*`);
    lines.push('');
  }
  return lines.join('\n');
}

// 跨树搜索：匹配 问题/回答/摘要/标签/资源描述，排除 volatile 子树。
function searchNodes(q) {
  const needle = String(q || '').trim().toLowerCase();
  if (!needle) return [];
  const db = getDb();
  const nodes = db.prepare('SELECT * FROM context_elements').all();
  const volatile = new Set();
  const byParent = new Map();
  for (const n of nodes) {
    if (!byParent.has(n.parent_id)) byParent.set(n.parent_id, []);
    byParent.get(n.parent_id).push(n.id);
  }
  const stack = nodes.filter((n) => n.is_volatile).map((n) => n.id);
  while (stack.length) {
    const cur = stack.pop();
    if (volatile.has(cur)) continue;
    volatile.add(cur);
    for (const kid of byParent.get(cur) || []) stack.push(kid);
  }
  const resText = (json) => {
    let arr;
    try { arr = JSON.parse(json); } catch { return ''; }
    if (!Array.isArray(arr)) return '';
    return arr
      .map((r) => [r.description, r.filename, Array.isArray(r.tags) ? r.tags.join(' ') : ''].filter(Boolean).join(' '))
      .join(' ')
      .toLowerCase();
  };
  const out = [];
  for (const n of nodes) {
    if (volatile.has(n.id)) continue;
    const hay = [
      n.user_message || '', n.ai_message || '', n.summary || '', n.tags || '', resText(n.resources),
    ].join(' ').toLowerCase();
    if (hay.includes(needle)) out.push(n);
  }
  return out.slice(0, 50);
}

export function registerIpc() {
  // ---- 对话树 ----
  handle('trees:list', () =>
    getDb().prepare('SELECT * FROM conversation_trees ORDER BY updated_at DESC').all()
  );

  handle('trees:create', ({ title }) => {
    const db = getDb();
    const id = randomUUID();
    const now = Date.now();
    const t = title && String(title).trim() ? String(title).trim() : '新对话树';
    db.prepare(
      'INSERT INTO conversation_trees (id, title, root_node_id, created_at, updated_at) VALUES (?,?,NULL,?,?)'
    ).run(id, t, now, now);
    return db.prepare('SELECT * FROM conversation_trees WHERE id = ?').get(id);
  });

  handle('trees:get', ({ id }) => {
    const db = getDb();
    const tree = db.prepare('SELECT * FROM conversation_trees WHERE id = ?').get(id);
    if (!tree) throw new Error('tree not found');
    const nodes = db.prepare('SELECT * FROM context_elements WHERE tree_id = ? ORDER BY created_at ASC').all(id);
    const parsed = nodes.map((n) => ({ ...n, resources: parseResources(n.resources) }));
    return { ...tree, nodes: parsed };
  });

  handle('trees:delete', ({ id }) => {
    const db = getDb();
    withTx((d) => {
      d.prepare('DELETE FROM context_elements WHERE tree_id = ?').run(id);
      d.prepare('DELETE FROM conversation_trees WHERE id = ?').run(id);
    });
    return { ok: true, id };
  });

  handle('trees:rename', ({ id, title }) => {
    const db = getDb();
    const t = String(title || '').trim();
    if (!t) throw new Error('title required');
    db.prepare('UPDATE conversation_trees SET title = ?, updated_at = ? WHERE id = ?').run(t, Date.now(), id);
    return db.prepare('SELECT * FROM conversation_trees WHERE id = ?').get(id);
  });

  handle('trees:import', ({ tree, nodes }) => {
    const db = getDb();
    if (!Array.isArray(nodes) || !nodes.length) throw new Error('invalid import payload');
    const newTreeId = randomUUID();
    const now = Date.now();
    const title = tree?.title || '导入的对话树';
    const idMap = {};
    for (const n of nodes) idMap[n.id] = randomUUID();
    db.prepare(
      'INSERT INTO conversation_trees (id, title, root_node_id, created_at, updated_at) VALUES (?,?,?,?,?)'
    ).run(newTreeId, title, idMap[nodes[0].id] || null, now, now);
    const insert = db.prepare(
      `INSERT INTO context_elements
        (id, tree_id, parent_id, sibling_index, depth, user_message, ai_message, model,
         model_config, status, summary, tags, token_count, context_element_ids, embedding, is_volatile, resources, has_resource, created_at, updated_at)
       VALUES (@id,@tree_id,@parent_id,@sibling_index,@depth,@user_message,@ai_message,@model,@model_config,'completed',@summary,@tags,@token_count,@context_element_ids,@embedding,@is_volatile,@resources,@has_resource,@created_at,@updated_at)`
    );
    for (const n of nodes) {
      insert.run({
        id: idMap[n.id],
        tree_id: newTreeId,
        parent_id: n.parent_id ? idMap[n.parent_id] ?? null : null,
        sibling_index: n.sibling_index || 0,
        depth: n.depth || 0,
        user_message: n.user_message || '',
        ai_message: n.ai_message ?? null,
        model: n.model ?? null,
        model_config: n.model_config ?? '{}',
        summary: n.summary ?? null,
        tags: n.tags ?? null,
        token_count: n.token_count || 0,
        context_element_ids: n.context_element_ids ?? null,
        embedding: n.embedding ?? null,
        is_volatile: n.is_volatile ? 1 : 0,
        resources: n.resources ?? null,
        has_resource: n.has_resource ? 1 : 0,
        created_at: now,
        updated_at: now,
      });
    }
    return db.prepare('SELECT * FROM conversation_trees WHERE id = ?').get(newTreeId);
  });

  handle('trees:export', ({ id, format }) => {
    const db = getDb();
    const tree = db.prepare('SELECT * FROM conversation_trees WHERE id = ?').get(id);
    if (!tree) throw new Error('tree not found');
    const nodes = db.prepare('SELECT * FROM context_elements WHERE tree_id = ? ORDER BY created_at ASC').all(id);
    const parsed = nodes.map((n) => ({ ...n, resources: parseResources(n.resources) }));
    if (format === 'md') {
      return {
        filename: `${(tree.title || 'tree').replace(/[^\w.-]/g, '_')}.md`,
        mime: 'text/markdown; charset=utf-8',
        content: toMarkdown(tree, parsed),
      };
    }
    return {
      filename: `${(tree.title || 'tree').replace(/[^\w.-]/g, '_')}.json`,
      mime: 'application/json',
      content: JSON.stringify({ tree, nodes: parsed }, null, 2),
    };
  });

  // ---- 搜索 ----
  handle('search', ({ q }) => {
    const db = getDb();
    const hits = searchNodes(q);
    return hits.map((n) => {
      const tree = db.prepare('SELECT title FROM conversation_trees WHERE id = ?').get(n.tree_id) || {};
      return {
        id: n.id,
        tree_id: n.tree_id,
        tree_title: tree.title || '',
        user_message: n.user_message,
        ai_message: n.ai_message,
        summary: n.summary,
        depth: n.depth,
        tags: n.tags,
      };
    });
  });

  // ---- API 方案 ----
  handle('configs:list', () => listConfigs());
  handle('configs:get', ({ id }) => {
    const c = getConfig(id);
    if (!c) throw new Error('not found');
    return c;
  });
  handle('configs:create', ({ name, base_url, api_key, model, is_mock, paired_models }) => {
    if (!name || !base_url || !api_key) throw new Error('名称/基地址/密钥均为必填');
    return createConfig({
      name: String(name),
      base_url: String(base_url),
      api_key: String(api_key),
      model: model ? String(model) : 'gpt-4o-mini',
      is_mock: !!is_mock,
      paired_models,
    });
  });
  handle('configs:update', ({ id, ...fields }) => {
    const c = updateConfig(id, fields);
    if (!c) throw new Error('not found');
    return c;
  });
  handle('configs:delete', ({ id }) => {
    deleteConfig(id);
    return { ok: true };
  });
  handle('configs:activate', ({ id }) => {
    setActive(id);
    return getConfig(id);
  });

  // ---- 节点 ----
  handle('nodes:updateTags', ({ id, tags }) => {
    if (!Array.isArray(tags)) throw new Error('tags must be an array');
    getDb().prepare('UPDATE context_elements SET tags = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(tags), Date.now(), id
    );
    return { ok: true, id, tags };
  });

  handle('nodes:delete', ({ id, mode }) => {
    const db = getDb();
    const m = mode === 'merge' ? 'merge' : 'discard';
    const node = db.prepare('SELECT * FROM context_elements WHERE id = ?').get(id);
    if (!node) throw new Error('node not found');
    const children = db.prepare('SELECT * FROM context_elements WHERE parent_id = ?').all(id);
    const tree = db.prepare('SELECT * FROM conversation_trees WHERE id = ?').get(node.tree_id);
    const isRoot = !!tree && tree.root_node_id === id;
    withTx((d) => {
      if (m === 'merge' && children.length) {
        const baseSibling = d
          .prepare('SELECT COUNT(*) AS c FROM context_elements WHERE parent_id IS ?')
          .get(node.parent_id ?? null).c;
        children.forEach((c, i) => {
          d.prepare('UPDATE context_elements SET parent_id = ?, sibling_index = ? WHERE id = ?').run(
            node.parent_id ?? null, baseSibling + i, c.id
          );
        });
        const upd = d.prepare('UPDATE context_elements SET depth = ? WHERE id = ?');
        const queue = children.map((c) => ({ id: c.id, depth: node.depth || 0 }));
        while (queue.length) {
          const cur = queue.shift();
          upd.run(cur.depth, cur.id);
          const kids = d.prepare('SELECT id FROM context_elements WHERE parent_id = ?').all(cur.id);
          for (const k of kids) queue.push({ id: k.id, depth: cur.depth + 1 });
        }
        d.prepare('DELETE FROM context_elements WHERE id = ?').run(id);
      } else {
        const st = [id];
        while (st.length) {
          const cur = st.pop();
          const kids = d.prepare('SELECT id FROM context_elements WHERE parent_id = ?').all(cur);
          for (const k of kids) st.push(k.id);
          d.prepare('DELETE FROM context_elements WHERE id = ?').run(cur);
        }
      }
      if (isRoot) {
        if (m === 'merge' && children.length) {
          const nr = children[0];
          d.prepare('UPDATE conversation_trees SET root_node_id = ?, title = ? WHERE id = ?').run(
            nr.id, (nr.user_message || '').slice(0, 60), tree.id
          );
        } else {
          const another = d.prepare('SELECT * FROM context_elements WHERE tree_id = ? AND parent_id IS NULL LIMIT 1').get(tree.id);
          d.prepare('UPDATE conversation_trees SET root_node_id = ?, title = ? WHERE id = ?').run(
            another ? another.id : null,
            another ? (another.user_message || '').slice(0, 60) : tree.title,
            tree.id
          );
        }
      }
      d.prepare('UPDATE conversation_trees SET updated_at = ? WHERE id = ?').run(Date.now(), node.tree_id);
    });
    return { ok: true, mode: m, id };
  });

  // ---- 流式发送 ----
  handle('chat:send', async ({ requestId, ...payload }) => {
    const push = (type, p) => {
      const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed()) || null;
      if (win) win.webContents.send('chat:stream', { requestId, type, payload: p });
    };
    return await processMessage({
      ...payload,
      onStart: (info) => push('start', info),
      onToken: (delta) => push('token', { delta }),
    });
  });
}
