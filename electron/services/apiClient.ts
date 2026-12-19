// Shared OpenAI-compatible chat client for both pipeline rounds.

const DEFAULT_TIMEOUT_MS = 120000;

export type ApiErrorKind = 'context' | 'auth' | 'timeout' | 'network' | 'http' | 'config' | 'unknown';

export class ApiError extends Error {
  kind: ApiErrorKind; status: number | null;
  constructor(message: string, kind: ApiErrorKind = 'unknown', status: number | null = null) {
    super(message); this.name = 'ApiError'; this.kind = kind; this.status = status;
  }
}

export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: string } };

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'; content: string | ContentBlock[];
}

export interface ChatConfig {
  base_url?: string; api_key?: string; model?: string; mock?: number | boolean;
}

export interface ChatOptions {
  messages: ChatMessage[]; mockText?: string; jsonMode?: boolean; timeoutMs?: number;
}

export interface ChatResult {
  text: string; usage: { prompt_tokens: number | null; completion_tokens: number | null } | null;
}

function isContextOverflow(status: number, bodyText: string): boolean {
  return status === 429 || /context length|maximum context|token limit|tokens? exceed/i.test(bodyText);
}

export async function chat(config: ChatConfig, options?: ChatOptions): Promise<ChatResult> {
  const { messages, mockText = '', jsonMode = false, timeoutMs = DEFAULT_TIMEOUT_MS } = options ?? {};
  if (!Array.isArray(messages) || messages.length === 0) throw new Error('messages 为空');
  if (config?.mock) return { text: mockText || '（mock 回复）', usage: null };
  if (!config?.base_url || !config?.api_key) throw new ApiError('模型配置不完整（缺少 base_url 或 api_key）', 'config');
  if (!config?.model) throw new ApiError('模型配置缺少 model', 'config');

  const url = String(config.base_url).replace(/\/+$/, '') + '/chat/completions';
  const body: { model: string; messages: ChatMessage[]; response_format?: { type: 'json_object' } } = { model: config.model, messages };
  if (jsonMode) body.response_format = { type: 'json_object' };

  const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let resp: Response;
  try {
    resp = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.api_key}` },
      body: JSON.stringify(body), signal: ctrl.signal,
    });
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') throw new ApiError(`请求超时（${Math.round(timeoutMs / 1000)}s）`, 'timeout');
    throw new ApiError(`网络错误：${e instanceof Error ? e.message : String(e)}`, 'network');
  } finally {
    clearTimeout(timer);
  }

  if (!resp.ok) {
    let text = '';
    try { text = (await resp.text()).slice(0, 500); } catch {}
    if (isContextOverflow(resp.status, text)) {
      throw new ApiError(`API 拒绝：上下文/额度超限（HTTP ${resp.status}）。请切换节点或缩短输入。`, 'context', resp.status);
    }
    if (resp.status === 401 || resp.status === 403) {
      throw new ApiError(`API 鉴权失败（HTTP ${resp.status}），请检查 API key`, 'auth', resp.status);
    }
    throw new ApiError(`API 错误 HTTP ${resp.status}：${text || '(无响应体)'}`, 'http', resp.status);
  }

  const raw: unknown = await resp.json();
  return readChatResponse(raw);
}

function readChatResponse(raw: unknown): ChatResult {
  if (typeof raw !== 'object' || raw === null) throw new ApiError('API 响应格式异常（不是对象）', 'http');
  const obj = raw as Record<string, unknown>;

  let text = '';
  const choices = Array.isArray(obj.choices) ? obj.choices : [];
  const first: unknown = choices[0];
  if (typeof first === 'object' && first !== null) {
    const message: unknown = (first as Record<string, unknown>).message;
    if (typeof message === 'object' && message !== null) {
      const content: unknown = (message as Record<string, unknown>).content;
      if (typeof content === 'string') text = content;
    }
  }

  let usage: ChatResult['usage'] = null;
  const usageRaw: unknown = obj.usage;
  if (typeof usageRaw === 'object' && usageRaw !== null) {
    const u = usageRaw as Record<string, unknown>;
    usage = {
      prompt_tokens: typeof u.prompt_tokens === 'number' ? u.prompt_tokens : null,
      completion_tokens: typeof u.completion_tokens === 'number' ? u.completion_tokens : null,
    };
  }
  return { text, usage };
}
