// 验证 IPC handler 使用的 SQL 和约束，独立于 Electron。
import { initDb, createTree } from '../dist-electron/electron/db.js';
import { encrypt, isEncrypted } from '../dist-electron/electron/services/crypto.js';
import { assert, fixture, throws } from './smokeHelpers.mjs';

const { run, get, main, split, pack } = fixture(initDb);
const mainId = main('主方案', 'https://a/v1', encrypt('sk-main'), 'model-a');
const savedMain = get('SELECT * FROM api_configs WHERE id = ?', mainId);
assert(savedMain && isEncrypted(savedMain.api_key) && savedMain.model === 'model-a', 'config:save 主模型落库（api_key 为密文）');
const splitId = split('切分方案', 'https://s/v1', encrypt('sk-split'), 'model-s');
const savedSplit = get('SELECT * FROM split_configs WHERE id = ?', splitId);
assert(savedSplit && savedSplit.send_image === 1 && savedSplit.image_detail === 'low', 'config:save 切分模型落库（含视觉参数）');
const tree = createTree('树1').id;
run('UPDATE root_nodes SET api_config_id = ?, split_config_id = ? WHERE node_id = ?', mainId, splitId, tree);
run('UPDATE root_nodes SET api_config_id = NULL WHERE api_config_id = ?', mainId);
run('UPDATE root_nodes SET split_config_id = NULL WHERE split_config_id = ?', splitId);
run('DELETE FROM api_configs WHERE id = ?', mainId);
run('DELETE FROM split_configs WHERE id = ?', splitId);
assert(get('SELECT COUNT(*) AS c FROM api_configs').c === 0 && get('SELECT COUNT(*) AS c FROM split_configs').c === 0, 'config:delete 清引用后可删（FK 不拦截）');

for (const value of ['1', '2']) run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', 'default_api_config_id', value);
assert(get("SELECT value FROM settings WHERE key = 'default_api_config_id'").value === '2', 'settings:set upsert 覆盖生效');
assert(pack('全局system', '你是助手', null, 'system', null) > 0, 'pack:save global 级插入成功');
pack('树级split', '判断是否切分', tree);
assert(get('SELECT COUNT(*) AS c FROM prompt_packs').c === 2, 'pack:save tree 级插入成功（含 split 类型）');
assert(throws(() => pack('非法', 'x', tree, 'split', null, 'global')), 'pack CHECK 约束：global 级不能带 tree_id');
run('UPDATE prompt_packs SET template = ?, created_at = ? WHERE id = ?', '新模板', Date.now(), 1);
assert(get('SELECT template FROM prompt_packs WHERE id = 1').template === '新模板', 'pack:save UPDATE 生效');
run('UPDATE root_nodes SET title = ? WHERE node_id = ?', '改标题', tree);
assert(get('SELECT title FROM root_nodes WHERE node_id = ?', tree).title === '改标题', 'tree:rename 生效');
