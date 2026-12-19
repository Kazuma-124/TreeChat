import { initDb, createTree, insertNode, insertSplitNodes, deleteSubtree } from '../dist-electron/electron/db.js';
import { initTreeStore, applyChange, getTree, getNode, getPathIds, getChildren, listTrees } from '../dist-electron/electron/services/treeStore.js';
import { assert, fixture } from './smokeHelpers.mjs';

fixture(initDb);
const children = id => getChildren(id).map(x => x.id);
function added(node, input = node.input, createdAt = node.created_at) {
  const { id, parent_id: parentId, sibling_index: siblingIndex } = node;
  applyChange({ type: 'nodesAdded', nodes: [{ id, parentId, siblingIndex, input, createdAt }] });
}
const t1 = createTree('树1');
const t2 = createTree('树2');
const n1 = insertNode(t1.id, { input: '第一个问题', reply: '第一个回答' });
const n2 = insertNode(t1.id, { input: '第二个问题', reply: '第二个回答' });
const splits = insertSplitNodes(n1.id, [{ input: '片段A', reply: '答A' }, { input: '片段B', reply: '答B' }]);

const store = initTreeStore();
assert(listTrees().length === 2, '全量构建：两棵树入内存');
assert(store.nodes.size === 6, '全量构建：节点数 6（头×2 + n1 + n2 + 片段×2）');
assert(getNode(n1.id).preview === '第一个问题', '全量构建：preview = input 前 20 字');
assert(children(t1.id).join(',') === `${n1.id},${n2.id}`, '全量构建：children 按 sibling 序');

const t3 = createTree('树3');
applyChange({ type: 'created', treeId: t3.id, title: '树3', createdAt: t3.created_at });
assert(listTrees().length === 3 && getNode(t3.id).parentId === null, '增量：created 后树条目+头节点入内存');
const n3 = insertNode(t2.id, { input: '新问题', reply: '新回答' });
added(n3);
assert(children(t2.id).includes(n3.id), '增量：nodesAdded 后子节点入内存');
applyChange({ type: 'rename', treeId: t1.id, title: '改名' });
assert(listTrees().find((t) => t.treeId === t1.id).title === '改名', '增量：rename 更新标题');

deleteSubtree(n1.id);
applyChange({ type: 'removed', nodeId: n1.id });
assert(!getNode(n1.id) && !getNode(splits[0].id) && !getNode(splits[1].id), '增量：removed 级联删除子树（含切分节点）');
assert(children(t1.id).join(',') === String(n2.id), '增量：removed 后兄弟列表正确');
const tree1 = getTree(t1.id);
assert(tree1.nodes.length === 2 && tree1.nodes[0].id === t1.id, 'getTree：头节点 + n2（n1 子树已删）');
assert(tree1.nodes[0].children.join(',') === String(n2.id), 'getTree：头节点 children 索引正确');
assert(getPathIds(n2.id).join(',') === `${t1.id},${n2.id}`, 'getPathIds：头节点 → n2');

deleteSubtree(t2.id);
applyChange({ type: 'removed', nodeId: t2.id });
assert(!getNode(t2.id) && !getNode(n3.id) && listTrees().length === 2, 'removed：删头节点连带子树与 trees 条目');
added(n2, '不应覆盖', 0);
assert(getNode(n2.id).preview === '第二个问题', 'nodesAdded 防重复：已存在节点不覆盖');
