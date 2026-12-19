import { createServer } from 'node:http';
import { initDb, createTree } from '../dist-electron/electron/db.js';
import { encrypt } from '../dist-electron/electron/services/crypto.js';
import { refresh } from '../dist-electron/electron/services/apiConfig.js';
import { getNode, applyChange } from '../dist-electron/electron/services/treeStore.js';
import { runAsk } from '../dist-electron/electron/services/chatPipeline.js';
import { uploadResources } from '../dist-electron/electron/services/resourceService.js';
import { registerAllProjections } from '../dist-electron/electron/ipc/dispatch.js';
import { assert, fixture } from './smokeHelpers.mjs';

const { main, split, pack, run, get, all, file } = fixture(initDb);
const first = { status: 200, content: '第一轮回答', pt: 500, ct: 10 };
const second = { status: 200, content: null, pt: 0, ct: 0 };
const server = createServer(async (req, res) => {
  if (!req.url?.endsWith('/chat/completions') || req.method !== 'POST') return res.writeHead(404).end();
  let body = '';
  for await (const chunk of req) body += chunk;
  const isSplit = JSON.parse(body).messages?.some(m => m.role === 'system' && String(m.content).includes('【输出格式】'));
  const mode = isSplit ? second : first;
  res.writeHead(mode.status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(mode.status !== 200 ? { error: { message: 'mock 拒绝' } } : {
    choices: [{ message: { content: mode.content ?? first.content } }],
    usage: { prompt_tokens: mode.pt, completion_tokens: mode.ct },
  }));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
process.once('exit', () => { if (server.listening) server.close(); });
const url = `http://127.0.0.1:${server.address().port}`;
const key = encrypt('sk-test-key');
const mainId = main('主模型', url, key, 'm1');
const splitId = split('切分模型', url, key, 's1');
run("INSERT INTO settings (key, value) VALUES ('default_api_config_id', ?), ('default_split_config_id', ?)", String(mainId), String(splitId));
registerAllProjections();
const { id, created_at } = createTree('树1');
applyChange({ type: 'created', treeId: id, title: '树1', createdAt: created_at });
refresh(id);
const ask = (input, resourceIds) => runAsk({ nodeId: id, input, resourceIds });
const tokens = () => get('SELECT context_tokens FROM nodes WHERE id=?', id).context_tokens;
async function rejects(request, pattern) {
  try { await request; } catch (error) { return pattern.test(error.message); }
  return false;
}

const single = await ask('你好');
assert(single.split === false && single.nodes.length === 1, '单轮：1 个节点，split=false');
assert(single.nodes[0].input === '你好' && single.nodes[0].reply === '第一轮回答', '单轮：input/reply 正确');
assert(tokens() === 500, '真实请求 → context_tokens = usage.prompt_tokens(500)');
assert(getNode(single.nodes[0].id)?.preview === '你好', 'treeStore 投影：nodesAdded 增量同步（emit → applyChange）');
for (const [pt, input] of [[300, '再问'], [700, '再问2']]) {
  first.pt = pt;
  await ask(input);
}
assert(tokens() === 300, 'MIN 收敛：更小更新(300)、更大不变(仍 300)');

pack('切分包', '判断是否需要切分');
const rid = uploadResources([{ kind: 'text', text: '这是一段共享文本资源' }]);
second.content = JSON.stringify({ split: true, pairs: [
  { input: '片段1', reply: '回1' }, { input: '片段2', reply: '回2', resources: [0] },
] });
const result = await ask('拆一下', rid);
const [a, b] = result.nodes;
assert(result.split === true && result.nodes.length === 2, '切分：2 个平级子节点');
assert(a.parent_id === id && a.raw_input === '拆一下', '切分节点：挂父节点 + raw_input=原始输入');
const links = all('SELECT resource_id FROM node_resources WHERE node_id=?', b.id);
assert(links.some(x => x.resource_id === rid[0]), '切分：pairs[1].resources=[0] → 片段2 挂资源');
assert(b.sibling_index === a.sibling_index + 1, '切分：sibling_index 递增');

second.content = '这不是 JSON';
const invalid = await ask('再拆');
assert(invalid.split === false && invalid.nodes.length === 1 && invalid.error, '非法 JSON → 回退不切分 + error 提示');
assert(invalid.nodes[0].reply === '第一轮回答', '回退：用第一轮回复');
second.status = 429;
const limited = await ask('再来');
assert(limited.split === false && limited.nodes.length === 1 && /429|拒绝|超限/.test(limited.error ?? ''), '第二轮 429 → 回退不切分 + error 提示');
second.status = 200;
first.status = 429;
assert(await rejects(ask('触发超限'), /429|超限/), '第一轮 429 → 抛错终止');
first.status = 200;
const images = uploadResources([file('image', 'x.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 9, 9, 9]))]);
assert(await rejects(ask('看图', images), /多模态/), '带图 + 主模型不支持多模态 → 报错不发起请求');

const mockId = main('模拟方案', '', '', 'mock-model', 0, 1);
run('UPDATE settings SET value=? WHERE key=?', String(mockId), 'default_api_config_id');
refresh(id);
const mock = await ask('mock问');
assert(mock.nodes[0].reply === '（模拟回复）mock问', 'mock：回复 = 预设文本');
assert(tokens() === 300, 'mock：无 usage → context_tokens 保持 300 不变');
server.close();
