import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  initDb, createTree, insertNode, insertSplitNodes, updateContextTokens, deleteSubtree, dedupResources,
  cleanupOrphans, getAncestorPath, getSubtree, treeSearch, listOrphans, deleteOrphanFile,
} from '../dist-electron/electron/db.js';
import { assert, fixture, throws } from './smokeHelpers.mjs';

const { dir, get, all, run, insert } = fixture(initDb);
const resources = join(dir, 'resources');
mkdirSync(resources, { recursive: true });
function resource(filename, data, hash, status = 'pending') {
  const path = join(resources, filename);
  writeFileSync(path, data);
  return insert('INSERT INTO resources (kind, data, filename, content_hash, dedup_status, created_at) VALUES (?,?,?,?,?,?)',
    filename.endsWith('.png') ? 'image' : 'text', path, filename, hash, status, Date.now());
}
const links = id => all('SELECT resource_id FROM node_resources WHERE node_id=?', id).map(x => x.resource_id);
const count = id => get('SELECT COUNT(*) AS c FROM resources WHERE id=?', id).c;
const byStatus = status => get('SELECT COUNT(*) AS c FROM resources WHERE dedup_status=?', status).c;
const tokens = id => get('SELECT context_tokens FROM nodes WHERE id=?', id).context_tokens;
const pending = hash => existsSync(join(dir, 'orphans', 'pending', `${hash}.txt`));

const head = createTree();
assert(head.parent_id === null && head.input === '' && head.reply === '', '建树：头节点 parent_id=NULL，input/reply 空');
const root = get('SELECT * FROM root_nodes WHERE node_id=?', head.id);
assert(root && root.title === '未命名', '建树：root_nodes 1:1 且默认 title=未命名');
assert(root.api_config_id === null && root.split_config_id === null, '建树：树级模型覆盖初始为 NULL');
const tree2 = createTree('学习');
assert(get('SELECT title FROM root_nodes WHERE node_id=?', tree2.id).title === '学习', '建树：自定义标题');
const n1 = insertNode(head.id, { input: '问1', reply: '答1' });
const n2 = insertNode(head.id, { input: '问2', reply: '答2' });
assert(n1.sibling_index === 0 && n2.sibling_index === 1, '普通节点：sibling_index 按父下 max+1 递增');
assert(n1.context_tokens === null && n2.context_tokens === null, '普通节点：context_tokens 初始 NULL');
assert(n1.raw_input === null, '普通节点：raw_input 为 NULL');

const ridA = resource('a.png', 'AAA', 'H_A'), ridB = resource('b.txt', 'BBB', 'H_B');
const created = insertSplitNodes(head.id, [
  { input: '片段A', reply: '答A', resources: [0] },
  { input: '片段B', reply: '答B', resources: [1] },
  { input: '片段C', reply: '答C', resources: [99] },
], { raw_input: '原始大输入', resourceIds: [ridA, ridB] });
const [a, b, c] = created;
assert(created.length === 3, '切分：生成 3 个子节点');
assert(a.sibling_index === 2 && c.sibling_index === 4, '切分：sibling_index 从父下现有 max+1 连续递增');
assert(a.raw_input === '原始大输入' && c.raw_input === '原始大输入', '切分：raw_input 写入切分节点');
const linkA = links(a.id);
assert(linkA.length === 1 && linkA[0] === ridA, '切分：resources[0] 挂接资源A');
assert(links(c.id).length === 0, '切分：无效资源索引 99 被丢弃');
for (const value of [100, 50, 80]) updateContextTokens(head.id, value);
assert(tokens(head.id) === 50, 'context_tokens：MIN 收敛（100→50→80 保持 50）');
updateContextTokens(n1.id, 999);
assert(tokens(n1.id) === 999, 'context_tokens：NULL 首写直接写入');

const ridC = resource('c.txt', 'CCC', 'H_C');
assert(cleanupOrphans().orphaned === 1, '无引用清理：1 条从未被引用的 pending 资源被清理');
assert(pending('H_C'), '无引用清理：文件移入 orphans/pending/');
assert(count(ridC) === 0, '无引用清理：resources 记录已删除');
const del = deleteSubtree(b.id);
assert(del.deleted === 1 && del.orphaned === 1, '删除节点：级联删 1 节点 + 孤儿转移 1 资源');
assert(pending('H_B'), '删除：资源B 移入 orphans/pending/');
assert(count(ridB) === 0, '删除：资源B 记录已删');
assert(count(ridA) === 1, '删除：仍被片段A引用的资源A 保留在库');
const delTree = deleteSubtree(tree2.id);
assert(delTree.deleted === 1 && delTree.orphaned === 0, '删除树：头节点级联删除');
assert(get('SELECT COUNT(*) AS c FROM root_nodes WHERE node_id=?', tree2.id).c === 0, '删除树：root_nodes 连带删除');

const original = resource('dup1.txt', 'SAME', 'HASHX', 'normal');
const duplicate = resource('dup2.txt', 'SAME', 'HASHX');
run('INSERT INTO node_resources (node_id, resource_id) VALUES (?,?)', a.id, duplicate);
assert(dedupResources().merged === 1, '查重：hash 全等的 pending 被合并（1 条）');
assert(!existsSync(join(resources, 'dup2.txt')), '查重：合并后删除重复文件');
const rel = links(a.id);
assert(rel.includes(original) && !rel.includes(duplicate), '查重：节点关联已重挂到 normal 资源');
assert(byStatus('pending') === 0, '查重：其余无相同 pending 全部标记 normal');
assert(byStatus('normal') === 2, '查重：normal 资源为 2 条（原 normal + 新标记）');

const path = getAncestorPath(a.id);
assert(path.length === 1 && path[0].id === a.id, '查询：祖先路径跳过头节点（只剩当前节点）');
assert(path[0].resources.length === 2, '查询：路径节点附带挂接资源（切分挂 + 查重重挂）');
assert(getAncestorPath(head.id).length === 0, '查询：从头节点取路径为空');
const sub = getSubtree(head.id);
assert(sub.length === 5, '查询：整棵子树含 5 个节点（头+n1+n2+片段A+片段C）');
assert(sub[0].id === head.id && sub[0].depth === 0 && sub[0].preview === '', '查询：子树首节点为头节点 depth=0、预览空');
assert(sub[1].preview === '问1', '查询：子树节点带 input 预览');
const input = treeSearch('片段A'), reply = treeSearch('答2');
assert(input.length === 1 && input[0].nodeId === a.id && input[0].treeId === head.id, '查询：搜索命中 input 且 treeId=所属树头节点');
assert(reply.length === 1 && reply[0].nodeId === n2.id, '查询：搜索命中 reply');
assert(treeSearch('未命名').length === 0, '查询：不搜树名');
const orphans = listOrphans();
const hashes = orphans.filter(x => x.category === 'pending').map(x => x.hash);
assert(hashes.includes('H_B') && hashes.includes('H_C'), '查询：孤儿 pending 含 H_B（删除产生）与 H_C（清理产生）');
assert(!orphans.some(x => x.category === 'normal'), '查询：孤儿 normal 为空');
assert(deleteOrphanFile(orphans.find(x => x.hash === 'H_B').path).deleted === true, '孤儿：删除孤儿文件成功');
assert(listOrphans().length === 1, '孤儿：删除后 pending 仅剩 1 个（H_C）');
assert(throws(() => deleteOrphanFile(join(dir, 'orphans', '..', 'secret.txt'))), '孤儿：越界路径被拒绝（只允许孤儿区）');
