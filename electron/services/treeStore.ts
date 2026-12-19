import { listAllNodes, listTreeRoots } from '../db.js';
import type { TreeChange, TreeChangeNode, TreeStructure, TreeNodeStructure } from '../../shared/types.js';
export type { TreeChange, TreeChangeNode };
export interface StoreNode extends Omit<TreeNodeStructure, 'children'> {}
export interface StoreTree extends Omit<TreeStructure, 'nodes'> { createdAt: number }
interface TreeStoreData {
  trees: Map<number, StoreTree>;
  nodes: Map<number, StoreNode>;
  children: Map<number, number[]>;
}

// 只投影结构和输入预览。启动时全量加载，此后由 applyChange 增量维护。
let store: TreeStoreData | null = null;
export function getStore(): TreeStoreData {
  if (!store) throw new Error('treeStore 未初始化：main.js 启动时调用 initTreeStore()');
  return store;
}
export function initTreeStore(): TreeStoreData {
  if (store) return store;
  store = { trees: new Map(), nodes: new Map(), children: new Map() };
  for (const { treeId, title, created_at: createdAt } of listTreeRoots()) {
    store.trees.set(treeId, { treeId, title, headId: treeId, createdAt });
  }
  for (const n of listAllNodes()) {
    addNode({ id: n.id, parentId: n.parent_id, siblingIndex: n.sibling_index, input: n.input, createdAt: n.created_at });
  }
  return store;
}
function addNode(n: TreeChangeNode): void {
  const { id, input } = n, parentId = n.parentId ?? null;
  const { nodes, children } = getStore();
  nodes.set(id, { id, parentId, siblingIndex: n.siblingIndex ?? 0, preview: (input ?? '').slice(0, 20), createdAt: n.createdAt ?? Date.now() });
  if (parentId == null) return;
  const list = children.get(parentId) ?? [];
  if (!list.includes(id)) list.push(id);
  const index = (key: number) => nodes.get(key)?.siblingIndex ?? 0;
  children.set(parentId, list.sort((a, b) => index(a) - index(b)));
}
export function applyChange(c: TreeChange): void {
  if (!store) return;
  const { trees, nodes } = store;
  switch (c.type) {
    case 'created': {
      const { treeId, title, createdAt } = c;
      addNode({ id: treeId, parentId: null, siblingIndex: 0, input: '', createdAt: createdAt ?? Date.now() });
      trees.set(treeId, { treeId, title: title ?? '未命名', headId: treeId, createdAt: createdAt ?? Date.now() });
      break;
    }
    case 'rename': {
      const tree = trees.get(c.treeId);
      if (tree) tree.title = c.title;
      break;
    }
    case 'removed': return removeSubtree(c.nodeId);
    case 'nodesAdded':
      for (const n of c.nodes) if (n?.id && !nodes.has(n.id)) addNode(n);
      break;
    default: c satisfies never;
  }
}
function removeSubtree(nodeId: number): void {
  const { nodes, children, trees } = getStore();
  const node = nodes.get(nodeId);
  if (!node) return;
  const parent = node.parentId, siblings = parent == null ? undefined : children.get(parent);
  if (parent != null && siblings) children.set(parent, siblings.filter(id => id !== nodeId));
  const stack = [nodeId];
  for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
    if (!nodes.delete(id)) continue;
    for (const child of children.get(id) ?? []) stack.push(child);
    children.delete(id);
  }
  trees.delete(nodeId);
}

export function getTree(treeId: number): TreeStructure | null {
  const s = getStore(), tree = s.trees.get(treeId);
  if (!tree) return null;
  const nodes: TreeNodeStructure[] = [], stack = [treeId];
  for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
    const node = s.nodes.get(id);
    if (!node) continue;
    const children = s.children.get(id) ?? [];
    nodes.push({ ...node, children: children.slice() });
    for (let i = children.length - 1; i >= 0; i--) if (children[i] !== treeId) stack.push(children[i]);
  }
  return { treeId, title: tree.title, headId: tree.headId, nodes };
}
export function getNode(nodeId: number): StoreNode | null { return getStore().nodes.get(nodeId) ?? null; }
export function getPathIds(nodeId: number): number[] {
  const ids = new Set<number>();
  for (let n = getNode(nodeId); n && !ids.has(n.id); n = n.parentId == null ? null : getNode(n.parentId)) {
    ids.add(n.id);
  }
  return [...ids].reverse();
}
export function getChildren(parentId: number): StoreNode[] {
  const { nodes, children } = getStore();
  return (children.get(parentId) ?? []).map(id => nodes.get(id)).filter((n): n is StoreNode => Boolean(n));
}
export function listTrees(): StoreTree[] { return [...getStore().trees.values()]; }
