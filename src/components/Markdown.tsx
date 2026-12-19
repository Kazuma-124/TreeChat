import {
  Children, isValidElement, memo, useCallback, useEffect, useMemo, useRef, useState,
  type ReactNode,
} from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import 'highlight.js/styles/github-dark.css';

const LANG_PATTERN = /language-([\w+#.-]+)/;
const COPY_FEEDBACK_MS = 1500;

type CopyState = 'idle' | 'ok' | 'fail';

function extractLang(children: ReactNode): string {
  const first = Children.toArray(children).find((child) => isValidElement<{ className?: string }>(child));
  const match = first && isValidElement<{ className?: string }>(first) && LANG_PATTERN.exec(first.props.className ?? '');
  return match ? match[1] : '';
}

async function writeClipboard(text: string): Promise<void> {
  if (typeof navigator.clipboard?.writeText === 'function') { await navigator.clipboard.writeText(text); return; }
  const ta = document.createElement('textarea');
  ta.value = text;
  Object.assign(ta.style, { position: 'fixed', top: '-1000px', opacity: '0' });
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } finally { document.body.removeChild(ta); }
  if (!ok) throw new Error('execCommand("copy") 返回 false');
}

function CodeBlock({ lang, compact, children }: { lang: string; compact: boolean; children: ReactNode }) {
  const preRef = useRef<HTMLPreElement>(null);
  const [copyState, setCopyState] = useState<CopyState>('idle');

  const copy = useCallback(() => {
    const text = preRef.current?.textContent ?? '';
    writeClipboard(text).then(() => setCopyState('ok'), (e: unknown) => { console.error('复制代码失败：', e); setCopyState('fail'); });
  }, []);

  useEffect(() => {
    if (copyState === 'idle') return;
    const timer = window.setTimeout(() => setCopyState('idle'), COPY_FEEDBACK_MS);
    return () => window.clearTimeout(timer);
  }, [copyState]);

  return <div className="md-codeblock"><div className="md-codebar">
    <span className="md-codelang">{lang || 'text'}</span>
    {!compact && <button type="button" className="md-copy" onClick={copy} disabled={copyState !== 'idle'}>
      {copyState === 'ok' ? '已复制' : copyState === 'fail' ? '复制失败' : '复制'}
    </button>}
  </div><pre ref={preRef}>{children}</pre></div>;
}

export interface MarkdownProps {
  content: string;
  compact?: boolean;
}

function Markdown({ content, compact = false }: MarkdownProps) {
  const components = useMemo<Components>(
    () => ({
      pre: ({ node: _node, children }) => <CodeBlock lang={extractLang(children)} compact={compact}>{children}</CodeBlock>,
      a: ({ node: _node, children, ...rest }) => <a {...rest} target="_blank" rel="noreferrer noopener">{children}</a>,
      table: ({ node: _node, children, ...rest }) => <div className="md-table-wrap"><table {...rest}>{children}</table></div>,
    }),
    [compact]
  );

  return <div className={`markdown${compact ? ' compact' : ''}`}>
    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]} components={components}>{content}</ReactMarkdown>
  </div>;
}

export default memo(Markdown);
