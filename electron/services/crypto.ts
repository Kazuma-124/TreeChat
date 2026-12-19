import { randomBytes, createCipheriv, createDecipheriv, createHash } from 'crypto';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

// AES-256-GCM API-key encryption. The key stays outside the DB.
// Key path priority: setMasterKeyDir > TREECHAT_MASTER_KEY_DIR > services dir.

const PREFIX = 'enc:v1:', ALGO = 'aes-256-gcm', IV_LEN = 12;

let keyPath = path.join(process.env.TREECHAT_MASTER_KEY_DIR || path.dirname(fileURLToPath(import.meta.url)), '.masterkey');

export function setMasterKeyDir(dir: string): void { if (dir) { keyPath = path.join(dir, '.masterkey'); cachedKey = null; } }

const normalizeKey = (raw: string): Buffer => createHash('sha256').update(raw, 'utf8').digest();

let cachedKey: Buffer | null = null;

function getMasterKey(): Buffer {
  if (cachedKey) return cachedKey;
  const envKey = process.env.TREECHAT_MASTER_KEY;
  if (envKey?.length) return cachedKey = normalizeKey(envKey);
  try {
    if (existsSync(keyPath)) {
      const raw = readFileSync(keyPath, 'utf8').trim();
      if (raw) return cachedKey = normalizeKey(raw);
    }
    const generated = randomBytes(32).toString('hex');
    writeFileSync(keyPath, generated, { mode: 0o600 });
    return cachedKey = normalizeKey(generated);
  } catch { return cachedKey = normalizeKey('treechat-default-master-key'); }
}

export function encrypt(plain: string | null | undefined): string | null | undefined {
  if (plain == null || plain === '') return plain;
  const iv = randomBytes(IV_LEN), cipher = createCipheriv(ALGO, getMasterKey(), iv);
  const ct = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return `${PREFIX}${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${ct.toString('hex')}`;
}

export function decrypt(value: string | null | undefined): string | null | undefined {
  if (typeof value !== 'string' || !value.startsWith(PREFIX)) return value;
  try {
    const [ivHex, tagHex, ctHex] = value.slice(PREFIX.length).split(':');
    if (!ivHex || !tagHex || !ctHex) return value;
    const decipher = createDecipheriv(ALGO, getMasterKey(), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(ctHex, 'hex')), decipher.final()]).toString('utf8');
  } catch { return value; }
}

export const isEncrypted = (v: unknown): boolean => typeof v === 'string' && v.startsWith(PREFIX);
