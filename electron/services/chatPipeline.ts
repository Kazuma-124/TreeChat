// Orchestrate node:ask. A failed split round falls back to one unsplit node.
import { getResourcesByIds, insertNode, insertSplitNodes, updateContextTokens } from '../db.js';
import { getPathIds } from './treeStore.js';
import { getMain, getSplit } from './apiConfig.js';
import { chat } from './apiClient.js';
import { buildPathMessages, buildSplitMessages } from './messageBuilder.js';
import { assembleSplitPrompt } from './promptAssembler.js';
import { parseSplit, type ParseSplitResult } from './splitParser.js';
import { emit } from '../ipc/dispatch.js';
import type { AskResult } from '../../shared/types.js';

interface RunAskArgs {
  nodeId: number; input?: string; resourceIds?: number[];
  opts?: { mockText?: string; splitMockText?: string };
}

export async function runAsk({ nodeId, input = '', resourceIds, opts = {} }: RunAskArgs): Promise<AskResult> {
  const rids = resourceIds ?? [];
  if (nodeId == null) throw new Error('nodeId 必填');
  if (!String(input ?? '').trim() && !rids.length) throw new Error('输入为空（纯资源输入暂不支持）');
  const treeId = getPathIds(nodeId)[0];
  if (treeId == null) throw new Error('节点不存在');
  const resourceRows = getResourcesByIds(rids);
  const hasImage = resourceRows.some((r) => r.kind === 'image');

  const main = getMain();
  if (!main) throw new Error('未配置主模型方案（请先在设置中配置或选择模型方案）');
  if (hasImage && !main.supports_multimodal) throw new Error('本次输入带图片，但当前主模型不支持多模态');

  const messages = buildPathMessages(nodeId, input, rids);
  const mockFirst = opts.mockText ?? `（模拟回复）${String(input ?? '').trim()}`;
  const first = await chat(main, { messages, mockText: mockFirst });
  if (first.usage?.prompt_tokens != null) updateContextTokens(nodeId, first.usage.prompt_tokens);
  const reply = first.text;

  const splitPrompt = assembleSplitPrompt(treeId);
  let parsed: ParseSplitResult = { split: false };
  if (splitPrompt) {
    const cfg = getSplit() ?? main;
    const messages = buildSplitMessages(splitPrompt, { input, reply, resourceIds: rids, resourceRows,
      sendImages: hasImage && !!cfg.supports_multimodal, imageDetail: cfg.image_detail ?? null });
    try {
      const second = await chat(cfg, { messages, jsonMode: true, mockText: opts.splitMockText ?? '{"split":false}' });
      parsed = parseSplit(second.text, rids.length);
    } catch (e) { parsed = { split: false, error: e instanceof Error ? e.message : String(e) }; }
  }
  const nodes = parsed.split ? insertSplitNodes(nodeId, parsed.pairs, { raw_input: input, resourceIds: rids })
    : [insertNode(nodeId, { input, reply })];
  emit('tree', { type: 'nodesAdded', nodes: nodes.map(n => ({
    id: n.id, parentId: n.parent_id, siblingIndex: n.sibling_index, input: n.input, createdAt: n.created_at,
  })) });
  return splitPrompt && !parsed.split ? { nodes, split: false, error: parsed.error } : { nodes, split: parsed.split };
}
