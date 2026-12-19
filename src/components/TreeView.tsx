import { useMemo, useRef, useState } from 'react';
import type { TreeStructure } from '../api';
import { useNodeMenu } from './ContextMenu';

interface Point { x: number; y: number }
interface Layout extends Point { id: number; preview: string; parent?: Point }
function arrange(tree: TreeStructure | null) {
  const index = new Map(tree?.nodes.map(n => [n.id, n])), nodes: Layout[] = [];
  let width = 300;
  function walk(id: number, x: number, parent?: Point) {
    const n = index.get(id);
    if (!n) return;
    const point = { x, y: nodes.length * 74 };
    nodes.push({ ...point, id, preview: n.preview || '(空)', parent });
    width = Math.max(width, x + 176 + 60);
    n.children.forEach(child => walk(child, x + 210, point));
  }
  if (tree) walk(tree.headId, 0);
  return { nodes, width, height: Math.max(200, (nodes.length - 1) * 74 + 48 + 60) };
}
export default function TreeView({ structure, focusId, onSelect, onClose, onDeleteNode }: {
  structure: TreeStructure | null; focusId: number | null; onSelect: (id: number) => void; onClose: () => void; onDeleteNode: (id: number) => void;
}) {
  const [zoom, setZoom] = useState(1), [pan, setPan] = useState({ x: 40, y: 20 }), drag = useRef<Point | null>(null);
  const { openMenu, overlay } = useNodeMenu(onDeleteNode), { nodes, width, height } = useMemo(() => arrange(structure), [structure]);
  if (!structure) return <div className="treeview-empty">无树数据</div>;
  const stop = () => { drag.current = null; };
  const transform = `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;
  return <><div className="treeview">
    <div className="treeview-header"><span className="treeview-title">树视图 — {structure.title}</span>
      <span className="treeview-tip">滚轮缩放 · 拖动平移 · 点击节点切换位置 · 右键节点删除</span><button type="button" onClick={onClose}>收起</button>
    </div>
    <div className="treeview-canvas" onMouseUp={stop} onMouseLeave={stop}
      onWheel={e => setZoom(z => Math.min(2.5, Math.max(0.3, z * (e.deltaY > 0 ? 0.9 : 1.1))))}
      onMouseDown={e => { if (!e.button) drag.current = { x: e.clientX - pan.x, y: e.clientY - pan.y }; }}
      onMouseMove={e => { if (drag.current) setPan({ x: e.clientX - drag.current.x, y: e.clientY - drag.current.y }); }}>
      <div className="treeview-world" style={{ width, height, transform, transformOrigin: '0 0' }}>
        <svg className="treeview-links" width={width} height={height}>{nodes.map(({ id, x, y, parent: p }) => p &&
          <line key={id} x1={p.x + 88} y1={p.y + 48} x2={x + 88} y2={y} stroke="#888" strokeWidth={1} />)}</svg>
        {nodes.map(n => <div key={n.id} className={`treeview-node${n.id === focusId ? ' focus' : ''}`}
          style={{ left: n.x, top: n.y, width: 176, height: 48 }} onContextMenu={e => openMenu(e, n.id)}
          onClick={e => { e.stopPropagation(); onSelect(n.id); }}>{n.preview}</div>)}
      </div>
    </div>
  </div>{overlay}</>;
}
