import electron from 'electron';
import { refresh } from '../services/apiConfig.js';
import { initTreeStore, applyChange } from '../services/treeStore.js';
import { IPC_CHANNELS, type IpcContract, type IpcChannel, type ProjectionDomain, type ProjectionChangeMap } from '../../shared/types.js';
export type { ProjectionDomain, ProjectionChange, ProjectionChangeMap } from '../../shared/types.js';

const registered = new Set<IpcChannel>();
export const getRegisteredChannels = () => [...registered];
export function assertAllChannelsHandled(): void {
  const missing = IPC_CHANNELS.filter(ch => !registered.has(ch));
  if (missing.length) throw new Error(`以下 IPC 通道在契约中存在但主进程未注册 handler：${missing.join(', ')}`);
}

type Handler<K extends IpcChannel, R = IpcContract[K]['result']> = (arg: IpcContract[K]['arg']) => R | Promise<R>;
export function handle<K extends IpcChannel>(channel: K) {
  return (fn: Handler<K>) => {
    electron.ipcMain.handle(channel, async (_event, arg: unknown = {}) => {
      if (arg !== null && (typeof arg !== 'object' || Array.isArray(arg))) {
        throw new Error(`通道 ${channel} 的入参必须是对象，实际收到${Array.isArray(arg) ? '数组' : typeof arg}`);
      }
      try { return await fn((arg ?? {}) as IpcContract[K]['arg']); }
      catch (e) { throw new Error(e instanceof Error ? e.message : String(e)); }
    });
    registered.add(channel);
  };
}

type Listener<D extends ProjectionDomain> = (change: ProjectionChangeMap[D]) => void;
const projections: { [D in ProjectionDomain]: Listener<D>[] } = { config: [], tree: [], resource: [] };
export function registerProjection<D extends ProjectionDomain>(domain: D, fn: Listener<D>): void {
  projections[domain].push(fn);
}
export function emit<D extends ProjectionDomain>(domain: D, change: ProjectionChangeMap[D]): void {
  for (const fn of projections[domain]) {
    try { fn(change); } catch { /* 一个投影失败不影响其他订阅者 */ }
  }
}
type Entry<D extends ProjectionDomain = ProjectionDomain> = {
  [K in D]: { domain: K; init: () => void; apply: Listener<K>; desc: string }
}[D];
function registerEntry<D extends ProjectionDomain>(p: Entry<D>) { registerProjection<D>(p.domain, p.apply); }
export function registerAllProjections(): Entry[] {
  const table: Entry[] = [
    { domain: 'config', init: () => {}, apply: () => refresh(), desc: 'apiConfig 会话缓存：配置/设置变更后刷新当前方案' },
    { domain: 'tree', init: initTreeStore, apply: applyChange, desc: 'treeStore 树结构投影：tree:get / node:focus 的秒读数据源' },
  ];
  for (const p of table) p.init();
  for (const p of table) registerEntry(p);
  return table;
}
