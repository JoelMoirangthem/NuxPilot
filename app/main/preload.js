// Channels are not listed here: main only answers ones a feature registered,
// and only for this panel.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('app', {
  invoke: (channel, arg) => ipcRenderer.invoke(String(channel), arg),
  on: (channel, fn) => ipcRenderer.on(String(channel), (_e, data) => fn(data)),
});
