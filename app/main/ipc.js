'use strict';
// Only our own panel may call these; errors come back as {error} text.
// Channels that run a task. onBusy hears when the first starts and the last ends.
const TASKS = new Set(['ask', 'next', 'act']);

module.exports = function createIpc(ipcMain, panel, onBusy = () => {}) {
  let running = 0;
  const channels = new Set();
  return {
    handle(name, fn) {
      if (channels.has(name)) throw new Error(`Channel "${name}" is already registered`);
      channels.add(name);
      ipcMain.handle(name, async (event, arg) => {
        if (!panel() || event.sender !== panel().webContents) return { error: 'refused' };
        const task = TASKS.has(name);
        if (task && !running++) onBusy(true);
        try { return await fn(arg || {}); } catch (e) { return { error: e.message }; }
        finally { if (task && !--running) onBusy(false); }
      });
    },
    emit(channel, data) { if (panel() && !panel().isDestroyed()) panel().webContents.send(channel, data); },
  };
};
