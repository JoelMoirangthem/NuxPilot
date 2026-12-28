const { contextBridge, ipcRenderer } = require('electron');
const names = ['state', 'connect', 'save', 'install', 'ask', 'next', 'stop', 'keypage', 'transcribe'];
contextBridge.exposeInMainWorld('nus', {
  ...Object.fromEntries(names.map((n) => [n, (arg) => ipcRenderer.invoke(n, arg)])),
  onAsk: (fn) => ipcRenderer.on('ask', (_e, goal) => fn(goal)),
});
