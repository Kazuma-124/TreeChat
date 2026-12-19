export default function TokenBadge({
  contextTokens,
  threshold,
}: {
  contextTokens: number | null;
  threshold: number | null;
}) {
  if (contextTokens == null) {
    return <span className="token-badge" title="尚未在该节点下发起过对话，无上下文容量数据">--</span>;
  }
  const over = threshold != null && contextTokens > threshold;
  return <span className={`token-badge${over ? ' over' : ''}`} title={over ? `上下文容量超过阈值 ${threshold}，可能被 API 拒绝` : `路径上下文容量 ${contextTokens}`}>
    {contextTokens.toLocaleString()}{over ? ' ⚠' : ''}
  </span>;
}
