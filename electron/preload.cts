import { contextBridge, ipcRenderer } from 'electron';
import { API_CHANNELS, type TreechatApi } from '../shared/types.js';

const api = Object.fromEntries(Object.entries(API_CHANNELS).map(([method, channel]) => [
  method, (...args: unknown[]) => ipcRenderer.invoke(channel, ...args),
])) as TreechatApi;

contextBridge.exposeInMainWorld('treechat', api);
