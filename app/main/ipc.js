'use strict';
// Only our own panel may call these; errors come back as {error} text.
module.exports = function createIpc(ipcMain, panel) {
  const channels = new Set();
  return {
    handle(name, fn) {
      if (channels.has(name)) throw new Error(`Channel "${name}" is already registered`);
      channels.add(name);
      ipcMain.handle(name, async (event, arg) => {
        if (!panel() || event.sender !== panel().webContents) return { error: 'refused' };
        try { return await fn(arg || {}); } catch (e) { return { error: e.message }; }
      });
    },
    emit(channel, data) { if (panel() && !panel().isDestroyed()) panel().webContents.send(channel, data); },
  };
};
