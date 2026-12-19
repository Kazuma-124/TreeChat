import { useEffect, useRef, useState } from 'react';
import ConfirmDialog from './ConfirmDialog';

export interface MenuItem { label: string; danger?: boolean; onClick: () => void }
interface MenuProps { x: number; y: number; items: MenuItem[]; onClose: () => void }
export default function ContextMenu({ x, y, items, onClose }: MenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  const left = Math.min(x, window.innerWidth - 180), top = Math.min(y, window.innerHeight - items.length * 34 - 12);
  return <div ref={ref} className="ctx-menu" style={{ position: 'fixed', left, top, zIndex: 2000 }}>{items.map(it =>
    <button key={it.label} type="button" className={`ctx-item${it.danger ? ' danger' : ''}`} onClick={() => { onClose(); it.onClick(); }}>{it.label}</button>
  )}</div>;
}

export function useNodeMenu(remove: (id: number) => void, focus?: (id: number) => void) {
  const [menu, setMenu] = useState<MenuProps | null>(null), [pending, setPending] = useState<number | null>(null);
  const openMenu = (e: React.MouseEvent, id: number) => {
    e.preventDefault(); e.stopPropagation();
    const items: MenuItem[] = [{ label: '删除（含子树）', danger: true, onClick: () => setPending(id) }];
    if (focus) items.unshift({ label: '切换到此节点', onClick: () => focus(id) });
    setMenu({ x: e.clientX, y: e.clientY, items, onClose: () => setMenu(null) });
  };
  const overlay = pending != null ? <ConfirmDialog title="删除节点" confirmText="删除"
    message="确定删除该节点及其整棵子树？节点及其资源关联将被级联删除，无引用资源将移入孤儿区。此操作不可恢复。"
    onCancel={() => setPending(null)} onConfirm={() => { remove(pending); setPending(null); }} /> : menu && <ContextMenu {...menu} />;
  return { openMenu, overlay };
}
