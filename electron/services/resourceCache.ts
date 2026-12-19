import { readFileSync } from 'fs';

export interface ResourceLike { id: number; kind: string; data: string; filename: string | null }

const TTL_MS = 30 * 60 * 1000;

interface CacheEntry { kind: string; content: string; path: string; lastUsedAt: number }

const cache = new Map<number, CacheEntry>();

const now = (): number => Date.now();

function sweep(): void { const cutoff = now() - TTL_MS; for (const [id, v] of cache) if (v.lastUsedAt < cutoff) cache.delete(id); }

const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  bmp: 'image/bmp', svg: 'image/svg+xml', ico: 'image/x-icon',
};

const guessMime = (filename: string | null): string => MIME[String(filename ?? '').split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

function buildContent(res: ResourceLike): { kind: string; content: string; path: string } {
  if (res.kind === 'image') return { kind: 'image', path: res.data, content: `data:${guessMime(res.filename)};base64,${readFileSync(res.data).toString('base64')}` };
  let text = '';
  try { text = readFileSync(res.data, 'utf8'); } catch { text = '（无法读取的文件内容）'; }
  return { kind: 'text', content: text, path: res.data };
}

export function getBlock(res: ResourceLike): { kind: string; content: string } {
  sweep();
  const hit = cache.get(res.id);
  if (hit && hit.path === res.data) { hit.lastUsedAt = now(); return { kind: hit.kind, content: hit.content }; }
  const v = buildContent(res);
  cache.set(res.id, { ...v, lastUsedAt: now() });
  return { kind: v.kind, content: v.content };
}

export function invalidateFiles(paths?: string[]): void {
  if (!paths?.length) return;
  const set = new Set(paths);
  for (const [id, v] of cache) if (set.has(v.path)) cache.delete(id);
}

export function invalidateAll(): void { cache.clear(); }

export function cacheSize(): number { return cache.size; }
