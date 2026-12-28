// Find a named control and ring it. Owned by WP G.
'use strict';
const pointing = require('../../guide/pointing');

exports.register = (ctx) => {
  const { handle, settings, ai, desktop, overlay, commands, onCancel } = ctx;
  let goal = '', history = [], busy = false;

  async function step() {
    const signal = ctx.signal;
    overlay.clear();
    const cfg = settings.config();
    if (!cfg.model) throw new Error('Choose a model first: open Settings and press Connect.');
    const win = await desktop.activeWindow({ excludePid: process.pid, activate: true });
    if (!win) throw new Error('No other window is open.');
    const controls = await desktop.controls(win);
    if (!controls.length) throw new Error(`"${win.title}" exposes no buttons. Try restarting that app while this one is running.`);
    const req = pointing.request(goal, win.title, controls, history);
    const text = await ai.stream({
      system: req.system, turns: [{ role: 'user', content: req.user }], schema: req.schema, maxTokens: 1024, signal,
    });
    const reply = pointing.parse(text, controls);
    if (!reply) throw new Error('The model did not give a usable answer. Try again or pick another model.');
    signal.throwIfAborted();
    const t = reply.target;
    if (t) { overlay.draw([{ kind: 'ring', rect: t.rect }]); history.push(t.name); }
    ctx.log('step', { found: !!t, name: t?.name, window: win.title });
    return { instruction: reply.instruction, found: !!t, window: win.title };
  }

  async function guarded(fn) {
    if (busy) return { error: 'Still working on the last request.' };
    busy = true;
    try { return await fn(); } finally { busy = false; }
  }

  handle('ask', (a) => guarded(async () => {
    const text = String(a.text || '').slice(0, 300);
    const command = await commands.run(text, ctx);
    if (command !== undefined) return command;
    goal = text; history = [];
    return step();
  }));
  handle('next', () => guarded(step));
  onCancel(() => { goal = ''; history = []; });
};
