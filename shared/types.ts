export interface TreeMeta { treeId: number; title: string; created_at: number }

export interface TreeNodeStructure {
  id: number; parentId: number | null; siblingIndex: number;
  preview: string; createdAt: number; children: number[];
}

export interface TreeStructure {
  treeId: number; title: string; headId: number; nodes: TreeNodeStructure[];
}

export interface NodeResource {
  id: number; kind: ResourceKind; data: string; filename: string | null;
}

export type ResourceKind = 'image' | 'file' | 'code' | 'text';

export interface PathNode extends AskNode { resources: NodeResource[] }
export interface FocusResult { node: PathNode; ancestors: PathNode[]; pathIds: number[] }

export interface AskNode {
  id: number; parent_id: number | null; sibling_index: number;
  input: string; reply: string; raw_input: string | null;
  context_tokens: number | null; created_at: number;
}

export interface AskResult { nodes: AskNode[]; split: boolean; error?: string }
export interface SearchHit {
  nodeId: number; treeId: number; inputPreview: string; replyPreview: string; created_at: number;
}

interface ModelConfig {
  id: number; name: string; base_url: string; model: string; supports_multimodal: number; created_at: number;
}
export interface MainConfig extends ModelConfig { mock: number }
export interface SplitConfig extends ModelConfig { send_image: number; image_detail: string | null }
export interface ConfigList { main: MainConfig[]; split: SplitConfig[] }
export interface ConfigInput {
  id?: number; name: string; base_url: string; api_key: string; model?: string;
  supports_multimodal?: boolean; mock?: boolean; send_image?: boolean; image_detail?: string;
}
export interface ConfigSaveResult { id: number; kind: keyof ConfigList; warnings: string[] }

export type PackType = 'split' | 'system' | 'prefix';
export interface PromptPack {
  id: number; name: string; type: PackType; trigger: string | null;
  template: string; enabled: number; scope: 'global' | 'tree';
  tree_id: number | null; created_at: number;
}

export interface Settings { [key: string]: string | null }
export interface UploadItem {
  kind: ResourceKind; path?: string; text?: string; filename?: string;
  dataUrl?: string; // base64 dataUrl（渲染进程直传；主进程按 mime 写盘）
}

export interface OrphanEntry {
  category: 'normal' | 'pending'; hash: string; filename: string | null;
  size: number; path: string; mtime: number;
}

export interface TreeChangeNode extends Omit<TreeNodeStructure, 'preview' | 'children'> { input: string }
export type TreeChange =
  | { type: 'created'; treeId: number; title?: string; createdAt?: number }
  | { type: 'rename'; treeId: number; title: string }
  | { type: 'removed'; nodeId: number }
  | { type: 'nodesAdded'; nodes: TreeChangeNode[] };
export type ConfigChange =
  | { type: 'saved'; kind: 'main' | 'split'; id: number }
  | { type: 'deleted'; kind: 'main' | 'split'; id: number }
  | { type: 'settings'; key: string };
export type ResourceChange =
  | { type: 'dedup'; result: { merged: number; markedNormal: number } }
  | { type: 'orphanDeleted'; path: string };

export interface ProjectionChangeMap {
  tree: TreeChange;
  config: ConfigChange;
  resource: ResourceChange;
}
export type ProjectionDomain = keyof ProjectionChangeMap;
export type ProjectionChange = ProjectionChangeMap[ProjectionDomain];

export interface IpcContract {
  'tree:list': { arg: void; result: TreeMeta[] };
  'tree:create': { arg: { title?: string }; result: { treeId: number; title: string } };
  'tree:rename': { arg: { treeId: number; title: string }; result: { treeId: number; title: string } };
  'tree:get': { arg: { treeId: number }; result: TreeStructure };
  'tree:delete': { arg: { treeId: number }; result: { deleted: number; orphaned: number } };
  'tree:search': { arg: { q: string }; result: SearchHit[] };
  'node:focus': { arg: { nodeId: number }; result: FocusResult };
  'node:ask': { arg: { nodeId: number; input: string; resourceIds?: number[] }; result: AskResult };
  'node:delete': { arg: { nodeId: number }; result: { deleted: number; orphaned: number } };
  'resource:upload': { arg: { items: UploadItem[] }; result: number[] };
  'resource:dedup': { arg: void; result: { merged: number; markedNormal: number } };
  'resource:orphans': { arg: void; result: OrphanEntry[] };
  'resource:delete': { arg: { path: string }; result: { deleted: boolean } };
  'config:list': { arg: void; result: ConfigList };
  'config:save': { arg: { kind: 'main' | 'split'; data: ConfigInput }; result: ConfigSaveResult };
  'config:delete': { arg: { kind: 'main' | 'split'; id: number }; result: { ok: boolean; kind: string; id: number } };
  'settings:get': { arg: void; result: Settings };
  'settings:set': { arg: { key: string; value: string }; result: { key: string; value: string } };
  'pack:list': { arg: void; result: PromptPack[] };
  'pack:save': { arg: { data: Partial<PromptPack> }; result: PromptPack };
  'pack:delete': { arg: { id: number }; result: { ok: boolean; id: number } };
  'pack:import': { arg: { data: unknown }; result: { imported: number } };
  'pack:export': { arg: void; result: PromptPack[] };
  'dialog:saveFile': { arg: { defaultPath?: string; content: string }; result: boolean };
}

export const API_CHANNELS = {
  treeList: 'tree:list', treeCreate: 'tree:create', treeRename: 'tree:rename', treeGet: 'tree:get', treeDelete: 'tree:delete', treeSearch: 'tree:search',
  nodeFocus: 'node:focus', nodeAsk: 'node:ask', nodeDelete: 'node:delete',
  resourceUpload: 'resource:upload', resourceDedup: 'resource:dedup', resourceOrphans: 'resource:orphans', resourceDelete: 'resource:delete',
  configList: 'config:list', configSave: 'config:save', configDelete: 'config:delete', settingsGet: 'settings:get', settingsSet: 'settings:set',
  packList: 'pack:list', packSave: 'pack:save', packDelete: 'pack:delete', packImport: 'pack:import', packExport: 'pack:export', dialogSaveFile: 'dialog:saveFile',
} as const satisfies Record<string, IpcChannel>;
export type ApiChannelMap = typeof API_CHANNELS;

export type TreechatApi = {
  [M in keyof ApiChannelMap]: IpcContract[ApiChannelMap[M]]['arg'] extends void
    ? () => Promise<IpcContract[ApiChannelMap[M]]['result']>
    : (arg: IpcContract[ApiChannelMap[M]]['arg']) => Promise<IpcContract[ApiChannelMap[M]]['result']>;
};

export type IpcChannel = keyof IpcContract;

type ApiChannel = ApiChannelMap[keyof ApiChannelMap];
export const IPC_CHANNELS: readonly ApiChannel[] = Object.values(API_CHANNELS);
export const IPC_CHANNELS_COMPLETE: Exclude<IpcChannel, ApiChannel> extends never
  ? true : ['契约中的通道未登记进 IPC_CHANNELS：', Exclude<IpcChannel, ApiChannel>] = true;
