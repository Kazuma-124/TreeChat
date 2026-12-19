export interface SplitPair {
  input: string; reply: string; resources: number[];
}

export type ParseSplitResult = { split: false; error?: string } | { split: true; pairs: SplitPair[] };

function isResourceIndex(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v);
}

export function parseSplit(raw: string, resourceCount = 0): ParseSplitResult {
  if (typeof raw !== 'string' || !raw.trim()) return { split: false, error: '第二轮无输出' };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { split: false, error: '切分输出不是合法 JSON' };
  }
  if (!data || typeof data !== 'object') return { split: false, error: '切分输出不是 JSON 对象' };
  const obj = data as { split?: unknown; pairs?: unknown };
  if (obj.split === false) return { split: false };
  if (obj.split === true) {
    if (!Array.isArray(obj.pairs)) return { split: false, error: 'split=true 但缺少 pairs 数组' };
    if (obj.pairs.length < 2) return { split: false, error: 'split=true 但 pairs 少于 2 个（无切分意义）' };
    const pairs: SplitPair[] = [];
    for (const p of obj.pairs) {
      if (!p || typeof p !== 'object') return { split: false, error: 'pairs 元素不是对象' };
      const pp = p as { input?: unknown; reply?: unknown; resources?: unknown };
      if (typeof pp.input !== 'string' || typeof pp.reply !== 'string') return { split: false, error: 'pairs 元素缺少 input/reply 字符串' };
      const resources: number[] = [];
      const arr = Array.isArray(pp.resources) ? pp.resources : [];
      for (const i of arr) {
        if (isResourceIndex(i) && i >= 0 && i < resourceCount && !resources.includes(i)) resources.push(i);
      }
      pairs.push({ input: pp.input, reply: pp.reply, resources });
    }
    return { split: true, pairs };
  }
  return { split: false, error: '切分输出缺少 split 字段' };
}
