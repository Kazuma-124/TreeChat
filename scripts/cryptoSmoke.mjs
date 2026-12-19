import { existsSync, readFileSync, renameSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { setMasterKeyDir, encrypt, decrypt, isEncrypted } from '../dist-electron/electron/services/crypto.js';
import { assert, fixture } from './smokeHelpers.mjs';

const { dir } = fixture();
const keyFile = join(dir, '.masterkey');
const plain = 'sk-abcdefg1234567890';
const enc = encrypt(plain);
assert(typeof enc === 'string' && enc.startsWith('enc:v1:'), '密文带 enc:v1: 前缀');
assert(!enc.includes(plain), '密文不含明文');
assert(encrypt(plain) !== enc, '同一明文两次加密结果不同（随机 IV）');
assert(existsSync(keyFile), '首次调用自动生成 .masterkey 文件');
assert(readFileSync(keyFile, 'utf8').trim().length === 64, 'masterkey 为 32 字节 hex（64 字符）');
assert(decrypt(enc) === plain, 'decrypt 还原明文');
assert(encrypt('') === '', '空串加密原样返回');
assert(decrypt('sk-plain-old') === 'sk-plain-old', '无前缀历史明文原样返回（不崩溃）');
assert(isEncrypted(enc) === true && isEncrypted('sk-plain') === false, 'isEncrypted 判定正确');

// 在临时目录内模拟迁移，用旧密文验证新目录加载的是同一把密钥。
const migrated = mkdtempSync(join(dir, 'migration-'));
const target = join(migrated, '.masterkey');
renameSync(keyFile, target);
assert(existsSync(target) && !existsSync(keyFile), '迁移：新目录已预置密钥，旧文件已移走');
setMasterKeyDir(migrated);
assert(decrypt(enc) === plain && decrypt(encrypt('sk-migration-check')) === 'sk-migration-check', '迁移：旧密文可解密，新密文可往返');
