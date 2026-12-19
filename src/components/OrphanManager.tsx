import { useEffect, useState } from 'react';
import { api, type OrphanEntry } from '../api';
import { runAction } from '../utils/errors';

export default function OrphanManager() {
  const [entries, setEntries] = useState<OrphanEntry[]>([]);
  const load = () => api.resourceOrphans().then(setEntries).catch(e => console.error('加载孤儿资源失败：', e));
  useEffect(() => { load(); }, []);
  const del = (path: string) => {
    if (confirm('彻底删除该孤儿资源文件？不可恢复。')) return runAction('删除', () => api.resourceDelete({ path }), load);
  };
  const render = (title: string, list: OrphanEntry[]) => <div>
    <h4>{title}（{list.length}）</h4>
    {!list.length ? <p>无</p> : list.map(o =>
      <article key={o.path}><div><span className="tag">{o.category}</span><strong>{o.filename ?? '(未命名)'}</strong>
        <small>{o.path}</small><button className="danger" onClick={() => del(o.path)}>彻底删除</button>
      </div></article>
    )}
  </div>;
  return <>
    <header><h2>孤儿资源</h2><button onClick={load}>刷新</button></header>
    <p>无任何节点引用的资源（含上传后从未挂接的 pending 资源）存放在孤儿区，按查重状态分两类，由你决定是否彻底删除文件。</p>
    {render('已查重（normal）', entries.filter(o => o.category === 'normal'))}
    {render('未查重（pending）', entries.filter(o => o.category === 'pending'))}
  </>;
}
