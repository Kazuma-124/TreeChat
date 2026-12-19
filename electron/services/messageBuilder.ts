// Build chat history and resource blocks for both rounds.
import { getAncestorPath, getResourcesByIds } from '../db.js';
import { getBlock, type ResourceLike } from './resourceCache.js';
import type { ChatMessage, ContentBlock } from './apiClient.js';

function resourceBlocks(resources: ResourceLike[]): ContentBlock[] {
  return resources.map<ContentBlock>((r) => {
    const b = getBlock(r);
    return r.kind === 'image' ? { type: 'image_url', image_url: { url: b.content } } : { type: 'text', text: b.content };
  });
}

export function buildPathMessages(parentId: number, currentInput = '', resourceIds: number[] = []): ChatMessage[] {
  const path = getAncestorPath(parentId);
  const messages: ChatMessage[] = [];
  for (const node of path) {
    const userContent: ContentBlock[] = [{ type: 'text', text: node.input ?? '' }, ...(node.resources?.length ? resourceBlocks(node.resources) : [])];
    messages.push({ role: 'user', content: userContent });
    if (node.reply) messages.push({ role: 'assistant', content: node.reply });
  }
  const currentBlocks: ContentBlock[] = [{ type: 'text', text: currentInput ?? '' }];
  if (resourceIds.length) {
    const rows = getResourcesByIds(resourceIds);
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const rid of resourceIds) {
      const r = byId.get(rid);
      if (r) currentBlocks.push(...resourceBlocks([r]));
    }
  }
  messages.push({ role: 'user', content: currentBlocks });
  return messages;
}

export function buildSplitMessages(
  splitPrompt: string,
  opts: { input?: string; reply?: string; resourceIds?: number[]; resourceRows?: ResourceLike[]; sendImages?: boolean; imageDetail?: string | null } = {},
): ChatMessage[] {
  const { input = '', reply = '', resourceIds = [], resourceRows = [], sendImages = true, imageDetail = null } = opts;
  const userContent: ContentBlock[] = [{ type: 'text', text: `【原始输入】\n${input ?? ''}` }, { type: 'text', text: `【第一轮回复】\n${reply ?? ''}` }];
  for (const rid of resourceIds) {
    const r = resourceRows.find((x) => x.id === rid);
    if (!r) continue;
    if (r.kind === 'image') {
      if (!sendImages) continue;
      const b = getBlock(r);
      userContent.push({ type: 'image_url', image_url: { url: b.content, ...(imageDetail ? { detail: imageDetail } : {}) } });
    } else {
      const b = getBlock(r);
      userContent.push({ type: 'text', text: b.content });
    }
  }
  return [{ role: 'system', content: splitPrompt }, { role: 'user', content: userContent }];
}
