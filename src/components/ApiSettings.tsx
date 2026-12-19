import { useEffect, useState } from 'react';
import { api, type ConfigList, type ConfigInput, type Settings } from '../api';
import { runAction } from '../utils/errors';

const EMPTY: ConfigInput = { name: '', base_url: '', api_key: '', model: '', supports_multimodal: false, mock: false, send_image: false, image_detail: 'low' };
const labels = { main: '主模型', split: '切分模型' };
export default function ApiSettings() {
  const [list, setList] = useState<ConfigList | null>(null), [settings, setSettings] = useState<Settings>({});
  const [kind, setKind] = useState<keyof ConfigList>('main'), [form, setForm] = useState(EMPTY);
  const load = async () => {
    const [configs, defaults] = await Promise.all([api.configList(), api.settingsGet()]);
    setList(configs); setSettings(defaults);
  };
  useEffect(() => { load().catch(e => console.error('加载配置失败：', e)); }, []);
  const save = () => {
    if (!form.name.trim() || !form.base_url.trim()) return;
    return runAction('保存', async () => {
      const { warnings } = await api.configSave({ kind, data: form });
      if (warnings?.length) alert(warnings.join('\n'));
      setForm(EMPTY);
    }, load);
  };
  const del = (id: number) => {
    if (confirm(`删除方案 ${id}？树级引用会自动清空。`)) return runAction('删除', () => api.configDelete({ kind, id }), load);
  };
  const key = kind === 'main' ? 'default_api_config_id' : 'default_split_config_id';
  const setDefault = (id: number) => runAction('设置默认', () => api.settingsSet({ key, value: String(id) }), load);
  const field = (k: 'name' | 'base_url' | 'api_key' | 'model' | 'image_detail', label: string, placeholder: string) =>
    <label>{label}<input type={k === 'api_key' ? 'password' : 'text'} value={form[k] ?? ''}
      onChange={e => setForm({ ...form, [k]: e.target.value })} placeholder={placeholder} /></label>;
  const check = (k: 'supports_multimodal' | 'mock' | 'send_image', label: string) =>
    <label><input type="checkbox" checked={!!form[k]} onChange={e => setForm({ ...form, [k]: e.target.checked })} />{label}</label>;
  return <>
    <header><h2>设置 — 模型配置</h2>{(['main', 'split'] as const).map(k =>
      <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{labels[k]}</button>)}</header>
    {list?.[kind].map(c => {
      const current = settings[key] === String(c.id);
      return <article key={c.id} className={current ? 'is-default' : ''}>
        <div><strong>{c.name}</strong><small>{c.model} · {c.base_url}</small>
          {'mock' in c && c.mock === 1 && <span className="tag">mock</span>}
          {'send_image' in c && c.send_image === 1 && <span className="tag">传图 {c.image_detail ?? ''}</span>}
        </div><div>
          <button disabled={current} onClick={() => setDefault(c.id)}>{current ? '当前默认' : '设为默认'}</button>
          <button className="danger" onClick={() => del(c.id)}>删除</button>
        </div>
      </article>;
    })}
    {!list?.[kind].length && <p>暂无{labels[kind]}方案</p>}
    <section><h3>新增 {labels[kind]}方案</h3>
      {field('name', '方案名称', '如 DeepSeek 主模型')}
      {field('base_url', '接口地址', 'https://api.deepseek.com')}
      {field('api_key', 'API Key', 'sk-...')}
      {field('model', '模型名', 'deepseek-chat')}
      {check('supports_multimodal', '支持多模态（可传图）')}
      {kind === 'main' ? check('mock', '模拟模式（mock，仅页面/流程测试）') : <>
        {check('send_image', '第二轮传图（需切分模型支持多模态）')}
        {field('image_detail', '传图精细度（如 low）', 'low / high / auto')}
      </>}
      <div><button onClick={save}>保存方案</button></div>
    </section>
  </>;
}
