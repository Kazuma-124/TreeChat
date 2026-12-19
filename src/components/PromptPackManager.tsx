import { useEffect, useState } from 'react';
import { api, type PromptPack, type TreeMeta } from '../api';
import { runAction } from '../utils/errors';

const EMPTY: Partial<PromptPack> = {
  name: '', type: 'split', trigger: 'second_round', template: '', enabled: 1, scope: 'global', tree_id: null,
};
export default function PromptPackManager() {
  const [packs, setPacks] = useState<PromptPack[]>([]), [trees, setTrees] = useState<TreeMeta[]>([]);
  const [form, setForm] = useState(EMPTY);
  const load = async () => {
    const [p, t] = await Promise.all([api.packList(), api.treeList()]);
    setPacks(p); setTrees(t);
  };
  useEffect(() => { load().catch(e => console.error('加载提示词包失败：', e)); }, []);
  const save = () => {
    if (!form.name?.trim() || !form.template?.trim()) return;
    return runAction('保存', async () => {
      await api.packSave({ data: { ...form, tree_id: form.scope === 'tree' ? form.tree_id ?? null : null } });
      setForm(EMPTY);
    }, load);
  };
  const del = (id: number) => {
    if (confirm('删除该提示词包？')) return runAction('删除', () => api.packDelete({ id }), load);
  };
  const exportAll = () => runAction('导出', async () => alert(`已导出 ${(await api.packExport()).length} 个提示词包`));
  const importFile = (file?: File) => {
    if (file) runAction('导入', async () => api.packImport({ data: JSON.parse(await file.text()) }), load);
  };
  const select = (key: 'type' | 'scope' | 'trigger', title: string, options: Record<string, string>) =>
    <label>{title}<select value={form[key] ?? ''} onChange={e => setForm({ ...form, [key]: e.target.value || null })}>
      {Object.entries(options).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></label>;
  return <>
    <header><h2>提示词包</h2>
      <input hidden id="pack-file" type="file" accept="application/json" onChange={e => { importFile(e.target.files?.[0]); e.target.value = ''; }} />
      <button onClick={() => document.getElementById('pack-file')?.click()}>导入</button><button onClick={exportAll}>导出</button>
    </header>
    {packs.map(p => <article key={p.id} className={p.enabled ? '' : 'disabled'}>
      <div><strong>{p.name}</strong><span className="tag">{p.type}</span>
        <span className="tag">{p.scope}{p.tree_id != null ? `#${p.tree_id}` : ''}</span><span className="tag">{p.enabled ? '启用' : '停用'}</span>
      </div><small>{p.template}</small>
      <div><button onClick={() => setForm(p)}>编辑</button><button className="danger" onClick={() => del(p.id)}>删除</button></div>
    </article>)}
    {!packs.length && <p>暂无提示词包（未装配 split 包 = 默认不切分）</p>}
    <section><h3>{form.id == null ? '新建' : '编辑'}提示词包</h3>
      <label>名称<input value={form.name ?? ''} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
      {select('type', '类型', { split: 'split（切分判断）', system: 'system', prefix: 'prefix' })}
      {select('trigger', '触发时机', { '': '不限制', new_conversation: 'new_conversation', each_input: 'each_input', second_round: 'second_round' })}
      {select('scope', '范围', { global: '全局', tree: '树级' })}
      {form.scope === 'tree' && <label>树<select value={form.tree_id ?? ''} onChange={e => setForm({ ...form, tree_id: Number(e.target.value) || null })}>
        <option value="">选择树</option>{trees.map(t => <option key={t.treeId} value={t.treeId}>{t.title}</option>)}
      </select></label>}
      <label><input type="checkbox" checked={!!form.enabled} onChange={e => setForm({ ...form, enabled: Number(e.target.checked) })} />启用</label>
      <label className="block">任务段模板（split 包格式段由应用内置锁定，模型输出结构与解析器强绑定，不可编辑）
        <textarea rows={6} value={form.template ?? ''} onChange={e => setForm({ ...form, template: e.target.value })} placeholder="描述该提示词要模型执行的任务…" />
      </label>
      <div><button onClick={save}>{form.id == null ? '保存' : '保存修改'}</button>
        {form.id != null && <button onClick={() => setForm(EMPTY)}>取消编辑</button>}
      </div>
    </section>
  </>;
}
