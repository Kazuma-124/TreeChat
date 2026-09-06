// 用量计量工具:把 OpenAI 风格 usage 归一化后写入 usage_log,并支持汇总。
// 所有函数都是 best-effort:永不抛错、绝不阻断主流程(计量失败只记一条 console.error)。

import { getDb } from '../db.js';
import { randomUUID } from 'crypto';

// 归一化不同厂商的 usage 字段(OpenAI 的 prompt_tokens_details.cached_tokens /
// DeepSeek 的 prompt_cache_hit_tokens / prompt_cache_miss_tokens)。
export function normalizeUsage(usage = {}) {
  const cacheHit =
    usage.prompt_cache_hit_tokens ??
    usage.prompt_tokens_details?.cached_tokens ??
    0;
  const prompt = usage.prompt_tokens ?? 0;
  const cacheMiss =
    usage.prompt_cache_miss_tokens ?? Math.max(0, prompt - cacheHit);
  return {
    promptTokens: prompt,
    completionTokens: usage.completion_tokens ?? 0,
    cacheHitTokens: cacheHit,
    cacheMissTokens: cacheMiss,
  };
}

// 把若干原始 usage 对象(可能为 null)合并成一个(仍为原始字段风格)。
// 全部为 null/undefined 时返回 null(调用方据此跳过落库)。
export function combineUsage(...usages) {
  const out = {
    prompt_tokens: 0,
    completion_tokens: 0,
    prompt_cache_hit_tokens: 0,
    prompt_cache_miss_tokens: 0,
  };
  let any = false;
  for (const u of usages) {
    if (!u) continue;
    any = true;
    out.prompt_tokens += u.prompt_tokens || 0;
    out.completion_tokens += u.completion_tokens || 0;
    out.prompt_cache_hit_tokens += u.prompt_cache_hit_tokens || 0;
    out.prompt_cache_miss_tokens += u.prompt_cache_miss_tokens || 0;
  }
  return any ? out : null;
}

// 落库一条调用记录。usage 为 null(如 MOCK/无响应)时直接跳过。
export function logUsage({ nodeId, treeId, callType, model, usage, latencyMs }) {
  if (!usage) return;
  try {
    const u = normalizeUsage(usage);
    getDb()
      .prepare(
        `INSERT INTO usage_log
          (id, node_id, tree_id, call_type, model,
           prompt_tokens, completion_tokens, cache_hit_tokens, cache_miss_tokens, latency_ms, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        randomUUID(),
        nodeId ?? null,
        treeId ?? null,
        callType,
        model || '',
        u.promptTokens,
        u.completionTokens,
        u.cacheHitTokens,
        u.cacheMissTokens,
        Math.max(0, Math.round(latencyMs || 0)),
        Date.now()
      );
  } catch (e) {
    console.error('logUsage failed:', e.message);
  }
}

// 汇总一次提问涉及的全部调用条目(entries = [{ usage, ... }]),返回紧凑汇总对象,
// 供接口响应附加 node.usage 展示。
export function aggregateUsage(entries = []) {
  const s = {
    calls: 0,
    prompt_tokens: 0,
    completion_tokens: 0,
    cache_hit_tokens: 0,
    cache_miss_tokens: 0,
  };
  for (const e of entries) {
    if (!e || !e.usage) continue;
    const u = normalizeUsage(e.usage);
    s.calls += 1;
    s.prompt_tokens += u.promptTokens;
    s.completion_tokens += u.completionTokens;
    s.cache_hit_tokens += u.cacheHitTokens;
    s.cache_miss_tokens += u.cacheMissTokens;
  }
  return s;
}
