import { useRef, useState } from 'react';
import type { UploadItem } from '../api';

export default function ResourceTray({
  onUploaded,
  items,
  onRemove,
}: {
  onUploaded: (items: UploadItem[]) => Promise<void>;
  items: UploadItem[];
  onRemove: (index: number) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [picking, setPicking] = useState(false);

  const pickFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    setPicking(true);
    try {
      const list: UploadItem[] = await Promise.all(files.map((f) => new Promise<UploadItem>((resolve, reject) => {
        const kind = f.type.startsWith('image/') ? 'image' : 'file';
        const reader = new FileReader();
        reader.onload = () => resolve({ kind, dataUrl: String(reader.result), filename: f.name });
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(f);
      })));
      await onUploaded(list);
    } catch (err) {
      console.error('资源上传失败：', err);
    } finally {
      setPicking(false);
    }
  };

  return <div className="resource-tray">
    <input ref={fileRef} type="file" multiple hidden onChange={pickFiles} />
    {items.length > 0 && <div className="resource-chips">{items.map((it, i) =>
      <span key={i} className="chip">{it.kind}:{it.filename ?? '内容'} <button type="button" onClick={() => onRemove(i)} title="移除">×</button></span>
    )}</div>}
    <button type="button" disabled={picking} onClick={() => fileRef.current?.click()}>{picking ? '上传中…' : '＋ 附加资源'}</button>
  </div>;
}
