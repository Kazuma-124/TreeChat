import { initDb, createTree } from '../dist-electron/electron/db.js';
import { assembleSplitPrompt, isSplitEnabled, assembleScenePacks, SPLIT_FORMAT_SECTION } from '../dist-electron/electron/services/promptAssembler.js';
import { assert, fixture } from './smokeHelpers.mjs';

const { run, pack } = fixture(initDb);
const t1 = createTree('树1').id, t2 = createTree('树2').id;
const prompt = () => assembleSplitPrompt(t1);
assert(isSplitEnabled(t1) === false, '无 split 包 → 不切分');
assert(prompt() === null, '无 split 包 → 提示词 null');
const g1 = pack('G1', '全局切分任务段');
assert(isSplitEnabled(t1) === true, '有全局 split 包 → 切分启用');
const global = prompt();
assert(global.includes('全局切分任务段') && global.includes('【输出格式】') && global.includes(SPLIT_FORMAT_SECTION), '提示词 = 任务段 + 内置格式段');
assert(global.includes('split=true 时 pairs 至少 2 个元素'), '格式段含唯一权威结构规则');

pack('T1', '树1专属任务段', t1);
const local = prompt();
assert(local.includes('树1专属任务段') && !local.includes('全局切分任务段'), '树级 split 包覆盖全局（t1）');
assert(assembleSplitPrompt(t2).includes('全局切分任务段'), 't2 无树级包 → 仍用全局');
const t1B = pack('T1B', '树1第二个任务段', t1);
assert(prompt().includes('树1专属任务段'), '同层多包无绑定 → 最早创建');
run("INSERT INTO settings (key, value) VALUES ('global_pack_bindings', ?)", JSON.stringify({ split: t1B }));
assert(prompt().includes('树1第二个任务段') && !prompt().includes('树1专属任务段'), 'bindings 同层多包选定（树级两包 → 绑定后者）');
run('UPDATE settings SET value=? WHERE key=?', JSON.stringify({ split: g1 }), 'global_pack_bindings');
assert(prompt().includes('树1专属任务段'), 'bindings 不跨层：树级有包 → 树级优先');

pack('E1', '错误触发任务段', null, 'split', 'each_input');
assert(!prompt().includes('错误触发任务段'), 'trigger=each_input 的包不参与第二轮回合');
pack('SYS', '系统提示', null, 'system', 'new_conversation');
pack('PREF', '前缀提示', null, 'prefix', null);
const texts = scene => assembleScenePacks(scene, t1).map(p => p.text);
const first = texts('new_conversation'), next = texts('each_input');
assert(first.includes('系统提示') && first.includes('前缀提示'), 'new_conversation 场景装配 system+prefix');
assert(!next.includes('系统提示') && next.includes('前缀提示'), 'each_input 场景：trigger 过滤生效，无 trigger 的 prefix 仍装');
