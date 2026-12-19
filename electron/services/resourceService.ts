// Upload resources to disk, hash content, and return DB ids in input order.
import { insertResource, resourcesDir } from '../db.js';
import { randomUUID, createHash } from 'crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import path from 'path';
import type { UploadItem } from '../../shared/types.js';

const KINDS = new Set(['image', 'file', 'code', 'text']);

const MIME_EXT: Record<string, string> = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/svg+xml': '.svg', 'image/bmp': '.bmp',
};

function mimeExt(dataUrl: string | undefined): string | null {
  const m = /^data:([^;]+);/.exec(dataUrl ?? '');
  return m ? (MIME_EXT[m[1]] ?? null) : null;
}

function ensureDir(dir: string): void { if (!existsSync(dir)) mkdirSync(dir, { recursive: true }); }

export function uploadResources(items: UploadItem[]): number[] {
  if (!Array.isArray(items) || items.length === 0) throw new Error('items 为空（至少一个资源）');
  const dir = resourcesDir();
  ensureDir(dir);
  const ids: number[] = [];
  for (const it of items) {
    if (!it || !KINDS.has(it.kind)) throw new Error(`未知资源类型：${it?.kind}`);
    if (it.path == null && it.text == null && it.dataUrl == null) throw new Error('资源内容缺失（path / text / dataUrl 至少一个）');
    const ext = it.path ? path.extname(it.path) || (it.kind === 'image' ? '.img' : '.bin')
      : it.kind === 'image' ? mimeExt(it.dataUrl) ?? '.img' : '.txt';
    const target = path.join(dir, randomUUID() + ext);
    let content: Buffer;
    if (it.path != null) {
      content = readFileSync(it.path);
    } else if (it.dataUrl != null) {
      const m = /^data:[^;]*;base64,(.*)$/s.exec(it.dataUrl);
      content = Buffer.from(m ? m[1] : it.dataUrl, 'base64');
    } else {
      content = Buffer.from(String(it.text), 'utf8');
    }
    writeFileSync(target, content);
    const hash = createHash('sha256').update(content).digest('hex');
    const filename = it.filename ?? (it.path ? path.basename(it.path) : null);
    ids.push(insertResource({ kind: it.kind, data: target, filename, content_hash: hash, created_at: Date.now() }));
  }
  return ids;
}
