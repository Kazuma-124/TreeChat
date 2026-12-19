import { memo } from 'react';
import Markdown from './Markdown';

export interface CardNode {
  id: number;
  input: string;
  reply: string;
  context_tokens?: number | null;
}

export default memo(function NodeCard({
  node,
  isCurrent = false,
  detail = false,
  tokenBadge,
  onClick,
  onContextMenu,
}: {
  node: CardNode;
  isCurrent?: boolean;
  detail?: boolean; // true = 大卡牌（当前聚焦/详情弹窗），false = 统一小卡牌截断
  tokenBadge?: React.ReactNode;
  onClick?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
}) {
  return <div className={`node-card${isCurrent ? ' current' : ''}${detail ? ' detail' : ''}`} onClick={onClick} onContextMenu={onContextMenu}>
    <div className="node-card-q">{node.input || '(空输入)'}</div>
    <div className="node-card-a">{node.reply ? <Markdown content={node.reply} compact={!detail} /> : '(无回复)'}</div>
    {tokenBadge && <div className="node-card-badge">{tokenBadge}</div>}
  </div>;
});
