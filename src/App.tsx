import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { api, type TreeMeta, type TreeStructure, type FocusResult } from './api';
import TreeSidebar from './components/TreeSidebar';
import ChatWindow from './components/ChatWindow';
import TreeView from './components/TreeView';
import ApiSettings from './components/ApiSettings';
import PromptPackManager from './components/PromptPackManager';
import OrphanManager from './components/OrphanManager';
import ErrorBoundary from './components/ErrorBoundary';
import ConfirmDialog from './components/ConfirmDialog';
import { runAction } from './utils/errors';

const pages = { orphans: OrphanManager, packs: PromptPackManager, settings: ApiSettings };
type Page = keyof typeof pages | 'chat';
const panel = (width: number) => ({ flex: `0 0 ${width}px`, width });

export default function App() {
  const [trees, setTrees] = useState<TreeMeta[]>([]), [currentTreeId, setCurrentTreeId] = useState<number | null>(null);
  const [structure, setStructure] = useState<TreeStructure | null>(null), [focusId, setFocusId] = useState<number | null>(null);
  const [focusData, setFocusData] = useState<FocusResult | null>(null), [page, setPage] = useState<Page>('chat');
  const [showTreeView, setShowTreeView] = useState(false), [threshold, setThreshold] = useState<number | null>(null);
  const [pendingDelete, setPendingDelete] = useState<number | null>(null), appRef = useRef<HTMLDivElement>(null);
  const [sidebarWidth, setSidebarWidth] = useState(230), [treeviewWidth, setTreeviewWidth] = useState(460);
  const startDrag = (e: ReactMouseEvent, left: boolean) => {
    e.preventDefault();
    const rect = appRef.current?.getBoundingClientRect();
    if (!rect) return;
    const onMove = (ev: MouseEvent) => left
      ? setSidebarWidth(Math.min(420, Math.max(180, Math.round(ev.clientX - rect.left))))
      : setTreeviewWidth(Math.min(760, Math.max(320, Math.round(rect.right - ev.clientX))));
    const style = document.body.style;
    style.userSelect = 'none'; style.cursor = 'col-resize';
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', () => {
      window.removeEventListener('mousemove', onMove);
      style.userSelect = ''; style.cursor = '';
    }, { once: true });
  };
  const loadTrees = useCallback(async () => {
    const list = await api.treeList();
    setTrees(list);
    setCurrentTreeId(cur => cur ?? list[0]?.treeId ?? null);
  }, []);
  const resetTree = useCallback((tree: TreeStructure | null) => {
    setStructure(tree); setFocusId(tree?.headId ?? null); setFocusData(null);
  }, []);
  const target = useRef<number | null>(null), activeTree = useRef<number | null>(null);
  useEffect(() => {
    let active = true;
    setFocusData(null);
    if (focusId != null && focusId !== structure?.headId) {
      api.nodeFocus({ nodeId: focusId }).then(data => { if (active) setFocusData(data); }).catch(() => {});
    }
    return () => { active = false; };
  }, [focusId, structure?.headId]);
  useEffect(() => { loadTrees().catch(e => console.error('加载树列表失败：', e)); }, [loadTrees]);
  useEffect(() => {
    activeTree.current = currentTreeId;
    if (currentTreeId == null) return;
    let active = true;
    api.treeGet({ treeId: currentTreeId }).then(tree => {
      if (!active) return;
      resetTree(tree);
      if (target.current != null) setFocusId(target.current);
      target.current = null;
    }).catch(e => console.error('加载树失败：', e));
    return () => { active = false; };
  }, [currentTreeId, resetTree]);
  useEffect(() => {
    api.settingsGet().then(s => setThreshold(Number(s.token_warn_threshold ?? 20000))).catch(console.error);
  }, []);

  const createTree = () => runAction('新建树', async () => {
    const tree = await api.treeCreate({});
    await loadTrees();
    selectTree(tree.treeId);
  });
  const renameTree = (treeId: number, title: string) => {
    if (title.trim()) return runAction('重命名', async () => {
      const saved = await api.treeRename({ treeId, title: title.trim() });
      setStructure(t => t?.headId === treeId ? { ...t, title: saved.title } : t);
    }, loadTrees);
  };
  const leaveTree = (id: number) => {
    selectTree(trees.find(t => t.treeId !== id)?.treeId ?? null);
  };
  const confirmDelete = () => {
    const treeId = pendingDelete;
    setPendingDelete(null);
    if (treeId != null) return runAction('删除', async () => {
      await api.treeDelete({ treeId });
      if (treeId === activeTree.current) leaveTree(treeId);
    }, loadTrees);
  };
  const ask = (input: string, resourceIds: number[]) => runAction('提问', async () => {
    if (focusId == null || currentTreeId == null) return;
    const { nodes, error } = await api.nodeAsk({ nodeId: focusId, input, resourceIds });
    if (activeTree.current !== currentTreeId) return;
    if (error) alert(error);
    const tree = await api.treeGet({ treeId: currentTreeId });
    if (activeTree.current !== currentTreeId) return;
    setStructure(tree);
    if (nodes.length) setFocusId(id => id === focusId ? nodes[0].id : id);
  });
  const deleteNode = (nodeId: number) => runAction('删除', async () => {
    if (currentTreeId == null) return;
    await api.nodeDelete({ nodeId });
    if (activeTree.current !== currentTreeId) return;
    if (nodeId === structure?.headId) return leaveTree(currentTreeId);
    const tree = await api.treeGet({ treeId: currentTreeId });
    if (activeTree.current !== currentTreeId) return;
    setStructure(tree);
    setFocusId(id => tree.nodes.some(n => n.id === id) ? id : tree.headId);
  }, loadTrees);
  function selectTree(id: number | null, node: number | null = null) {
    if (node != null) setPage('chat');
    if (id === currentTreeId && structure) {
      if (node != null) setFocusId(node);
      return;
    }
    activeTree.current = id;
    target.current = node;
    resetTree(null);
    setCurrentTreeId(id);
  }
  const Manager = page === 'chat' ? null : pages[page];
  const openPage = (p: Page) => setPage(cur => cur === p ? 'chat' : p);
  const splitter = (left: boolean) => <div className="splitter" role="separator" aria-orientation="vertical"
    aria-label={left ? '调整侧边栏宽度' : '调整树视图宽度'} onMouseDown={e => startDrag(e, left)} />;
  return <ErrorBoundary>
    <div className="app" ref={appRef}>
      <TreeSidebar trees={trees} currentTreeId={currentTreeId} onSelectTree={selectTree} onCreate={createTree}
        onRename={renameTree} onDelete={setPendingDelete} onOpenPage={openPage} style={panel(sidebarWidth)} />
      {splitter(true)}
      <main className="main">
        {Manager ? <div className="page">
          <button className="back" onClick={() => setPage('chat')}>返回对话</button><Manager />
        </div> : currentTreeId == null ?
          <div className="empty"><p>还没有对话树</p><button type="button" onClick={createTree}>＋ 新建一个</button></div> :
          <ChatWindow structure={structure} focusId={focusId} focusData={focusData} threshold={threshold} onFocusChange={setFocusId}
            onAsk={ask} onDeleteNode={deleteNode} onToggleTreeView={() => setShowTreeView(v => !v)} />}
      </main>
      {showTreeView && structure && <>{splitter(false)}
        <div className="treeview-panel" style={panel(treeviewWidth)}>
          <TreeView structure={structure} focusId={focusId} onSelect={setFocusId} onClose={() => setShowTreeView(false)} onDeleteNode={deleteNode} />
        </div>
      </>}
    </div>
    {pendingDelete != null && <ConfirmDialog title="删除对话树" confirmText="删除" onConfirm={confirmDelete} onCancel={() => setPendingDelete(null)}
      message={`确定删除「${trees.find(t => t.treeId === pendingDelete)?.title ?? ''}」？所有节点与消息将一并删除，且不可恢复。`} />}
  </ErrorBoundary>;
}
