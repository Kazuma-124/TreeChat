import { initDb, createTree } from '../dist-electron/electron/db.js';
import { resolveForTree, refresh, getCurrent } from '../dist-electron/electron/services/apiConfig.js';
import { encrypt } from '../dist-electron/electron/services/crypto.js';
import { assert, fixture } from './smokeHelpers.mjs';

const { run, main, split } = fixture(initDb);
const A = main('全局主A', 'https://a/v1', encrypt('sk-A'), 'model-a');
const B = main('树级主B', 'https://b/v1', encrypt('sk-B'), 'model-b', 1);
const S1 = split('全局切分S1', 'https://s1/v1', encrypt('sk-S1'), 'model-s1', 0);
const S2 = split('树级切分S2', 'https://s2/v1', encrypt('sk-S2'), 'model-s2');
run("INSERT INTO settings (key, value) VALUES ('default_api_config_id', ?), ('default_split_config_id', ?)", String(A), String(S1));
const t1 = createTree('树1').id, t2 = createTree('树2').id;
run('UPDATE root_nodes SET api_config_id = ?, split_config_id = ? WHERE node_id = ?', B, S2, t1);

const global = resolveForTree(t2);
assert(global.main?.id === A && global.main?.api_key === 'sk-A', '全局主配置生效且 api_key 已解密');
assert(global.split?.id === S1, '全局切分配置生效');
const local = resolveForTree(t1);
assert(local.main?.id === B && local.main?.api_key === 'sk-B' && local.main?.supports_multimodal === 1, '树级主配置覆盖全局（含多模态标记）');
assert(local.split?.id === S2 && local.split?.image_detail === 'low', '树级切分覆盖全局（含视觉参数）');
run('UPDATE root_nodes SET split_config_id = NULL WHERE node_id = ?', t1);
assert(resolveForTree(t1).split?.id === S1, '树级切分 NULL → 回退全局切分');
run("UPDATE settings SET value = '' WHERE key = 'default_split_config_id'");
assert(resolveForTree(t1).split === null, '无切分配置 → split=null（复用主模型语义）');
run('UPDATE root_nodes SET api_config_id = NULL WHERE node_id = ?', t1);
assert(resolveForTree(t1).main?.id === A, '树级主配置解除引用 → 回退全局主配置');

refresh(t2);
assert(getCurrent().treeId === t2 && getCurrent().main?.id === A && getCurrent().split === null, 'refresh(treeId) 更新会话缓存');
refresh(t1);
assert(getCurrent().main?.id === A && getCurrent().split === null, 'refresh 切换树后沿用全局配置');
run('UPDATE root_nodes SET api_config_id = NULL, split_config_id = NULL');
run('DELETE FROM api_configs');
run("UPDATE settings SET value = '' WHERE key = 'default_api_config_id'");
const empty = resolveForTree(t2);
assert(empty.main === null && empty.split === null, '未配置方案 → main/split 均为 null');
