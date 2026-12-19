// Select enabled prompt packs by tree/global scope, binding, and scene.
import { getSetting, listEnabledPacks } from '../db.js';
import type { PromptPack } from '../../shared/types.js';

// Locked format shared with splitParser.
export const SPLIT_FORMAT_SECTION = `【输出格式】（必须严格遵守；只输出一个 JSON 对象，不要输出任何其他内容）
不切分：{"split": false}
切分：{"split": true, "pairs": [{"input": "片段1的独立输入", "reply": "片段1对应的回复", "resources": [0]}, {"input": "片段2的独立输入", "reply": "片段2对应的回复", "resources": []}]}

规则：
- split=true 时 pairs 至少 2 个元素；split=false 时不要输出 pairs。
- pairs[i].input / pairs[i].reply 为字符串：换行、引号、代码块、Markdown 一律按 JSON 转义规则原样保留，不要改写。
- pairs[i].resources 为可选数组，元素是本次输入附带资源的索引（0 起）；该片段不需要资源时写空数组或不写。
- 每个片段必须是相互独立的可单独理解的输入+回复，不要重复引用其他片段的内容。`;

function readBindings(): Record<string, unknown> {
  const raw = getSetting('global_pack_bindings');
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch { /* 绑定表损坏 → 当作无绑定 */ }
  return {};
}

function pickPack(type: PromptPack['type'], treeId: number, scene: string): PromptPack | null {
  const bindings = readBindings();
  const boundRaw: unknown = bindings[type];
  const boundId = typeof boundRaw === 'number' ? boundRaw : null;
  const byScope = (scope: 'tree' | 'global'): PromptPack[] => listEnabledPacks(type, scene, scope === 'tree' ? treeId : null);
  for (const scope of ['tree', 'global'] as const) {
    const packs = byScope(scope);
    if (packs.length === 0) continue;
    if (boundId != null) {
      const hit = packs.find((p) => p.id === boundId);
      if (hit) return hit;
    }
    return packs[0];
  }
  return null;
}

export function assembleSplitPrompt(treeId: number): string | null {
  const pack = pickPack('split', treeId, 'second_round');
  if (!pack) return null;
  return `${pack.template.trim()}\n\n${SPLIT_FORMAT_SECTION}`;
}

export function isSplitEnabled(treeId: number): boolean {
  return pickPack('split', treeId, 'second_round') !== null;
}

export function assembleScenePacks(scene: string, treeId: number): { type: string; text: string }[] {
  const out: { type: string; text: string }[] = [];
  for (const type of ['system', 'prefix'] as const) {
    const pack = pickPack(type, treeId, scene);
    if (pack) out.push({ type, text: pack.template });
  }
  return out;
}
