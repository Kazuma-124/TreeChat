import { initDb, createTree, insertNode } from '../dist-electron/electron/db.js';
import { buildPathMessages, buildSplitMessages } from '../dist-electron/electron/services/messageBuilder.js';
import { getBlock, invalidateFiles, invalidateAll, cacheSize } from '../dist-electron/electron/services/resourceCache.js';
import { uploadResources } from '../dist-electron/electron/services/resourceService.js';
import { assert, fixture } from './smokeHelpers.mjs';

const { get, all, file } = fixture(initDb);
const tree = createTree('树1');
const resourceIds = uploadResources([
  file('text', 'src.txt', '这是一段文本资源内容'),
  file('image', 'src.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])),
]);
const [txtId, imgId] = resourceIds;
const n1 = insertNode(tree.id, { input: '第一个问题', reply: '第一个回答', resourceIds: [txtId] });
const n2 = insertNode(n1.id, { input: '追问', reply: '追问回答' });
insertNode(n1.id, { input: '兄弟问题', reply: '兄弟回答' });
const msgs = buildPathMessages(n2.id, '当前输入', [imgId]);
assert(msgs.length === 5, `路径消息数 = 5（n1 user/assistant + n2 user/assistant + 当前输入 user）实际 ${msgs.length}`);
const [first, reply, second, , last] = msgs;
assert(first.role === 'user' && first.content[0].text === '第一个问题', '首条 = n1 的 input');
assert(first.content.length === 2 && first.content[1].type === 'text' && first.content[1].text === '这是一段文本资源内容', 'n1 挂接文本资源 → 内容块');
assert(reply.role === 'assistant' && reply.content === '第一个回答', 'n1 的 reply');
assert(second.content[0].text === '追问', 'n2 的 input（头节点已跳过）');
assert(last.content[0].text === '当前输入' && last.content[1].type === 'image_url' && last.content[1].image_url.url.startsWith('data:image/png;base64,'), '当前输入 + 图片 base64 dataUrl');

const txtPath = get('SELECT data FROM resources WHERE id=?', txtId).data;
const block = () => getBlock({ id: txtId, kind: 'text', data: txtPath });
const before = cacheSize();
assert(block().content === block().content && cacheSize() === before, '缓存命中：同资源同路径 → 不重建');
invalidateFiles([txtPath]);
assert(cacheSize() === before - 1, 'invalidateFiles：按路径清除一条');
block();
invalidateAll();
assert(cacheSize() === 0, 'invalidateAll：全清');

const resourceRows = all('SELECT id, kind, data, filename FROM resources WHERE id IN (?,?)', txtId, imgId);
const options = { input: '原始', reply: '回复', resourceIds, resourceRows };
const [system, user] = buildSplitMessages('切分提示词', { ...options, sendImages: true, imageDetail: 'low' });
assert(system.role === 'system' && system.content === '切分提示词', '第二轮首条 = system 切分提示词');
const [input, answer, text, image] = user.content;
assert(input.text.includes('【原始输入】') && answer.text.includes('【第一轮回复】'), '带标识的原始输入/第一轮回复');
assert(text.type === 'text' && image.type === 'image_url' && image.image_url.detail === 'low', '文本资源块 + 图片 low detail');
const filtered = buildSplitMessages('切分提示词', { ...options, sendImages: false });
assert(!filtered[1].content.some(c => c.type === 'image_url'), '切分模型不支持多模态 → 不传图（文本资源保留）');
