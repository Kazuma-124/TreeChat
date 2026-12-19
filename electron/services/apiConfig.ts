import { getConfigRow, getSetting, getTreeConfigRefs, type ConfigTable } from '../db.js';
import { decrypt, isEncrypted } from './crypto.js';

export interface ResolvedConfig {
  id: number; name: string; base_url: string; api_key: string; model: string;
  supports_multimodal: number; mock: number; send_image: number; image_detail: string | null;
}

interface ApiConfigCache { treeId: number | null; main: ResolvedConfig | null; split: ResolvedConfig | null }

let cache: ApiConfigCache | null = null;

function loadRow(table: ConfigTable, id: number | null): ResolvedConfig | null {
  if (id == null) return null;
  const row = getConfigRow(table, id);
  if (!row) return null;
  const apiKey = decrypt(row.api_key) ?? '';
  return { id: row.id, name: row.name, base_url: row.base_url, api_key: isEncrypted(apiKey) ? '' : apiKey,
    model: row.model, supports_multimodal: row.supports_multimodal ?? 0, mock: row.mock ?? 0,
    send_image: row.send_image ?? 0, image_detail: row.image_detail ?? null };
}

export function resolveForTree(treeId: number | null): ApiConfigCache {
  const treeRow = treeId == null ? null : getTreeConfigRefs(treeId), mainId = getSetting('default_api_config_id'), splitId = getSetting('default_split_config_id');
  const main = loadRow('api_configs', treeRow?.api_config_id ?? null) ?? loadRow('api_configs', mainId ? Number(mainId) : null);
  const split = loadRow('split_configs', treeRow?.split_config_id ?? null) ?? loadRow('split_configs', splitId ? Number(splitId) : null);
  return { treeId: treeId ?? null, main, split };
}

export function getCurrent(): ApiConfigCache | null { return cache; }

export function refresh(treeId: number | null = cache?.treeId ?? null): ApiConfigCache { return cache = resolveForTree(treeId); }

export function getMain(): ResolvedConfig | null { return cache?.main ?? null; }

export function getSplit(): ResolvedConfig | null { return cache?.split ?? null; }
