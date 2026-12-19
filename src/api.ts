import type { TreechatApi } from '../shared/types';
export type * from '../shared/types';

declare global { interface Window { treechat: TreechatApi } }
// Electron 在加载渲染模块前注入白名单接口。
export const api: TreechatApi = window.treechat;
