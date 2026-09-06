// 前端统一 API 层：不再走 HTTP，全部经 window.treechat（Electron 主进程的 contextBridge）走 IPC。
// 导出签名与改造前保持一致，组件层（App / ChatWindow / ApiSettings / ConversationCard）几乎零改动。

export interface ContextElement {
  id: string;
  tree_id: string;
  parent_id: string | null;
  sibling_index: number;
  depth: number;
  user_message: string;
  ai_message: string | null;
  model: string | null;
  model_config: string | null;
  status: string;
  summary: string | null;
  tags: string | null;
  token_count: number;
  context_element_ids: string | null;
  context_trace: string | null;
  embedding: string | null;
  is_volatile: number;
  created_at: number;
  updated_at: number;
  resources?: Resource[];
  has_resource?: number;
}

export interface Resource {
  id: string;
  kind: 'image' | 'text' | 'code' | 'file';
  mime?: string;
  filename?: string;
  content?: string; // base64（image）或原文（text/code）
  description?: string; // 模型生成的资源简介
  tags?: string[];
}

export interface PairedModel {
  config_id: string;
  role: string; // 例如 'vision' | 'ocr' ...
  enabled: boolean;
}

export interface Tree {
  id: string;
  title: string;
  root_node_id: string | null;
  created_at: number;
  updated_at: number;
}

// API 方案配置（列表中的 api_key 已脱敏）
export interface ApiConfig {
  id: string;
  name: string;
  base_url: string;
  api_key: string;
  model: string;
  is_mock: number;
  is_active: number;
  paired_models?: PairedModel[];
  created_at: number;
  updated_at: number;
}

export type ApiConfigInput = {
  name: string;
  base_url: string;
  api_key: string;
  model?: string;
  is_mock?: boolean;
  paired_models?: PairedModel[];
};

export const MODELS = ['deepseek-chat', 'deepseek-reasoner', 'gpt-4o-mini', 'gpt-4o', 'claude-3-5-sonnet'];
export const DEFAULT_MODEL = 'deepseek-chat';

// 跨树搜索命中项
export interface SearchHit {
  id: string;
  tree_id: string;
  tree_title: string;
  user_message: string;
  ai_message: string | null;
  summary: string | null;
  depth: number;
  tags: string | null;
}

const bridge = (): any => (window as any).treechat;

// SSE 流式发送：通过回调推送 start / token / done / error
export function sendMessageStream(opts: {
  treeId: string;
  parentId: string | null;
  userMessage: string;
  model?: string;
  isVolatile?: boolean;
  contextElementIds?: string[];
  resources?: Resource[];
  onStart?: (info: { id: string }) => void;
  onToken?: (delta: string) => void;
  onDone?: (node: ContextElement) => void;
  onError?: (msg: string) => void;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const requestId =
      (window.crypto && window.crypto.randomUUID && window.crypto.randomUUID()) ||
      Math.random().toString(36).slice(2);
    const off = bridge().onStream((ev: any) => {
      if (ev.requestId !== requestId) return;
      if (ev.type === 'start') opts.onStart?.(ev.payload);
      else if (ev.type === 'token') opts.onToken?.(ev.payload?.delta || '');
      else if (ev.type === 'error') opts.onError?.(ev.payload?.message || 'error');
    });
    bridge()
      .chatSend({ ...opts, requestId })
      .then((node: ContextElement) => {
        off();
        opts.onDone?.(node);
        resolve();
      })
      .catch((e: any) => {
        off();
        opts.onError?.(e?.message || String(e));
        reject(e);
      });
  });
}

export const api = {
  listTrees: () => bridge().invoke('trees:list') as Promise<Tree[]>,
  createTree: (title?: string) => bridge().invoke('trees:create', { title }) as Promise<Tree>,
  getTree: (id: string) => bridge().invoke('trees:get', { id }) as Promise<Tree & { nodes: ContextElement[] }>,
  deleteTree: (id: string) => bridge().invoke('trees:delete', { id }),
  renameTree: (id: string, title: string) => bridge().invoke('trees:rename', { id, title }) as Promise<Tree>,
  deleteNode: (id: string, mode: 'merge' | 'discard') => bridge().invoke('nodes:delete', { id, mode }),
  updateTags: (id: string, tags: string[]) => bridge().invoke('nodes:updateTags', { id, tags }),
  search: (q: string) => bridge().invoke('search', { q }) as Promise<SearchHit[]>,
  // API 方案配置
  listConfigs: () => bridge().invoke('configs:list') as Promise<ApiConfig[]>,
  getConfig: (id: string) => bridge().invoke('configs:get', { id }) as Promise<ApiConfig>,
  createConfig: (body: ApiConfigInput) => bridge().invoke('configs:create', body) as Promise<ApiConfig>,
  updateConfig: (id: string, body: ApiConfigInput) =>
    bridge().invoke('configs:update', { id, ...body }) as Promise<ApiConfig>,
  deleteConfig: (id: string) => bridge().invoke('configs:delete', { id }),
  activateConfig: (id: string) => bridge().invoke('configs:activate', { id }) as Promise<ApiConfig>,
  exportTree: async (id: string, format: 'json' | 'md') => {
    const { filename, content, mime } = await bridge().invoke('trees:export', { id, format });
    const ok = await bridge().saveFile({ defaultPath: filename, content, mime });
    return ok ? filename : null;
  },
  importTree: (payload: { tree: unknown; nodes: ContextElement[] }) =>
    bridge().invoke('trees:import', payload) as Promise<Tree>,
};
