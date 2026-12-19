import { useEffect, useMemo, useState } from 'react';
import { api, type TreeStructure, type FocusResult, type PathNode, type UploadItem } from '../api';
import NodeCard from './NodeCard';
import Markdown from './Markdown';
import TokenBadge from './TokenBadge';
import ResourceTray from './ResourceTray';
import { useNodeMenu } from './ContextMenu';

interface ChatProps {
  structure: TreeStructure | null; focusId: number | null; focusData: FocusResult | null; threshold: number | null;
  onFocusChange: (id: number) => void; onDeleteNode: (id: number) => void; onToggleTreeView: () => void;
  onAsk: (input: string, resourceIds: number[]) => Promise<void>;
}
export default function ChatWindow({ structure, focusId, focusData, threshold, onFocusChange, onAsk, onDeleteNode, onToggleTreeView }: ChatProps) {
  const [input, setInput] = useState(''), [sending, setSending] = useState(false);
  const [items, setItems] = useState<(UploadItem & { id: number })[]>([]);
  const [mid, setMid] = useState(0), [detail, setDetail] = useState<PathNode | null>(null);
  const { openMenu, overlay } = useNodeMenu(onDeleteNode, onFocusChange);
  const index = useMemo(() => new Map(structure?.nodes.map(n => [n.id, n])), [structure]);
  const current = focusId == null ? null : index.get(focusId), head = focusId === structure?.headId;
  const children = current?.children ?? [], count = children.length, parent = head ? null : current?.parentId;
  const ancestors = focusData?.ancestors ?? [], node = focusData?.node;
  const badge = (n?: PathNode) => <TokenBadge contextTokens={n?.context_tokens ?? null} threshold={threshold} />;
  useEffect(() => setMid(0), [focusId, count]);
  const shift = (d: number) => setMid(i => (i + d + count) % count);
  const cardEvents = (nodeId: number) => ({
    onContextMenu: (e: React.MouseEvent) => openMenu(e, nodeId),
    onClick: () => api.nodeFocus({ nodeId }).then(r => setDetail(r.node)).catch(e => console.error('加载详情失败：', e)),
  });
  const upload = async (list: UploadItem[]) => {
    const ids = await api.resourceUpload({ items: list });
    setItems(prev => prev.concat(list.map((item, i) => ({ ...item, id: ids[i] }))));
  };
  const submit = async () => {
    if (sending || focusId == null || (!input.trim() && !items.length)) return;
    setSending(true);
    try { await onAsk(input.trim(), items.map(it => it.id)); setInput(''); setItems([]); }
    catch (e) { console.error('提问失败：', e); } finally { setSending(false); }
  };
  return <div className="chat-window">
    <div className="chat-toolbar">
      <button type="button" onClick={() => parent && onFocusChange(parent)} disabled={!parent}>上一级</button>
      <button type="button" onClick={() => children[mid] != null && onFocusChange(children[mid])} disabled={!count}>下一级</button>
      <button type="button" onClick={onToggleTreeView}>树视图</button>
      <span className="chat-toolbar-spacer" />{badge(head ? undefined : node)}
    </div>
    <div className="chat-scroll">
      <div className="path-section">{ancestors.length ? ancestors.map(n =>
        <NodeCard key={n.id} node={n} tokenBadge={badge(n)} {...cardEvents(n.id)} />
      ) : <div className="path-empty">根节点之下（无祖先对话）</div>}</div>
      <div className="focus-section">{!head && node ? <NodeCard node={node} isCurrent detail tokenBadge={badge(node)} /> :
        <div className="focus-placeholder">{head ? '当前在根节点——在此输入开始对话，或从下方子节点 / 左侧树视图切换位置' : '加载中…'}</div>}
      </div>
      <div className="children-section">
        <div className="children-label"><span>子节点（{count}）</span><span className="children-nav">
          <button type="button" onClick={() => shift(-1)} disabled={count <= 1}>‹ 左</button>
          <button type="button" onClick={() => shift(1)} disabled={count <= 1}>右 ›</button>
        </span></div>
        {count ? <div className="children-row">{children.map((id, i) =>
          <div key={id} className={`child-wrap${i === mid ? ' mid' : ''}`}>
            <NodeCard node={{ id, input: index.get(id)?.preview ?? '', reply: '' }} isCurrent={i === mid} {...cardEvents(id)} />
          </div>
        )}</div> : <div className="children-empty">暂无子节点——在本节点输入，回复将成为子节点</div>}
      </div>
    </div>
    <div className="composer">
      <ResourceTray onUploaded={upload} items={items} onRemove={i => setItems(prev => prev.filter((_, j) => i !== j))} />
      <div className="composer-row">
        <textarea value={input} onChange={e => setInput(e.target.value)} placeholder="输入内容…（Enter 发送，Shift+Enter 换行）" rows={3}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }} />
        <button type="button" className="send" disabled={sending || focusId == null} onClick={submit}>{sending ? '发送中…' : '发送'}</button>
      </div>
    </div>
    {detail && <div className="modal-mask" onClick={() => setDetail(null)}>
      <div className="detail-dialog" onClick={e => e.stopPropagation()}>
        <h3>节点详情</h3><div className="detail-q">{detail.input || '(空输入)'}</div>
        <div className="detail-a">{detail.reply ? <Markdown content={detail.reply} /> : '(无回复)'}</div>
        <div className="confirm-actions"><button type="button" onClick={() => setDetail(null)}>关闭</button></div>
      </div>
    </div>}
    {overlay}
  </div>;
}
