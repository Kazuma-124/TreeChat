const { contextBridge, ipcRenderer } = require('electron');
const { randomUUID } = require('crypto');

// 渲染进程通过 window.treechat 与主进程通信：
//  - invoke(channel, arg)：一次性请求/响应（对应原 api 的 req）
//  - chatSend(payload)：流式发送，返回最终节点；token 通过 onStream 回调
//  - onStream(cb)：注册流式事件监听，返回取消函数
//  - saveFile({defaultPath, content})：弹系统保存框
const api = {
  invoke(channel, arg) {
    return ipcRenderer.invoke(channel, arg);
  },
  chatSend(payload) {
    return ipcRenderer.invoke('chat:send', payload);
  },
  onStream(cb) {
    const wrapped = (_e, ev) => cb(ev);
    ipcRenderer.on('chat:stream', wrapped);
    return () => ipcRenderer.removeListener('chat:stream', wrapped);
  },
  saveFile(opts) {
    return ipcRenderer.invoke('dialog:saveFile', opts);
  },
};

contextBridge.exposeInMainWorld('treechat', api);
