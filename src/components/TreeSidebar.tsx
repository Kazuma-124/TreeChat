import { useEffect, useState, type CSSProperties } from 'react';
import { api, type TreeMeta, type SearchHit } from '../api';
import ContextMenu from './ContextMenu';

const links = [['orphans', '孤儿资源'], ['packs', '提示词包'], ['settings', '设置']] as const;
export default function TreeSidebar({ trees, currentTreeId, onSelectTree, onCreate, onRename, onDelete, onOpenPage, style }: {
  trees: TreeMeta[]; currentTreeId: number | null; onSelectTree: (treeId: number, node?: number) => void; onCreate: () => void;
  onRename: (treeId: number, title: string) => void; onDelete: (treeId: number) => void;
  onOpenPage: (page: typeof links[number][0]) => void; style: CSSProperties;
}) {
  const [q, setQ] = useState(''), [hits, setHits] = useState<SearchHit[] | null>([]);
  const [menu, setMenu] = useState<{ x: number; y: number; id: number } | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const query = q.trim();
  useEffect(() => {
    if (!query) return;
    let active = true;
    setHits(null);
    api.treeSearch({ q: query }).catch(e => { console.error('搜索失败：', e); return []; })
      .then(result => { if (active) setHits(result); });
    return () => { active = false; };
  }, [query]);
  return <div className="sidebar" style={style}>
    <div className="sidebar-header"><button className="new-tree" onClick={onCreate}>＋ 新建树</button></div>
    <div className="sidebar-search"><input value={q} onChange={e => setQ(e.target.value)} placeholder="搜索所有树（input + reply）" /></div>
    {query ? <div className="search-results">
      {!hits?.length && <div className="sidebar-empty">{hits ? '无匹配' : '搜索中…'}</div>}
      {hits?.map(h => <button key={h.nodeId} className="search-hit" onClick={() => onSelectTree(h.treeId, h.nodeId)}>
        <div className="hit-q">{h.inputPreview}</div><div className="hit-a">{h.replyPreview}</div>
      </button>)}
    </div> : <div className="tree-list">
      {!trees.length && <div className="sidebar-empty">暂无对话树</div>}
      {trees.map(({ treeId: id, title }) => editing === id ? <div key={id} className="tree-item editing">
        <input className="tree-rename-input" defaultValue={title} autoFocus
          onBlur={e => { setEditing(null); if (e.target.value.trim() !== title) onRename(id, e.target.value); }}
          onKeyDown={e => {
            if (e.key === 'Escape') { e.currentTarget.value = title; setEditing(null); }
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
          }} />
      </div> : <div key={id} className={`tree-item${currentTreeId === id ? ' current' : ''}`}
        onClick={() => onSelectTree(id)} onDoubleClick={() => setEditing(id)}
        onContextMenu={e => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, id }); }}>
        <span className="tree-title">{title}</span>
      </div>)}
    </div>}
    <div className="sidebar-footer">{links.map(([page, label]) => <button key={page} onClick={() => onOpenPage(page)}>{label}</button>)}</div>
    {menu && <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)} items={[
      { label: '重命名', onClick: () => setEditing(menu.id) }, { label: '删除', danger: true, onClick: () => onDelete(menu.id) },
    ]} />}
  </div>;
}
