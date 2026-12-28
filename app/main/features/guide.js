// Find a named control and ring it. Owned by WP G.
'use strict';
const pointing = require('../../guide/pointing');
const follow = require('../../guide/follow');
const { destination, withInstructions } = require('../../guide/screen');

exports.register = (ctx) => {
  const { handle, settings, ai, desktop, overlay, commands, emit, onCancel } = ctx;
  let goal = '', history = [], busy = false, unfollow = () => {};

  async function step() {
    const signal = ctx.signal;
    unfollow();
    overlay.clear();
    const cfg = settings.config();
    if (!cfg.model) throw new Error('Choose a model first: open Settings and press Connect.');
    const win = await desktop.activeWindow({ excludePid: process.pid, activate: true });
    if (!win) throw new Error('No other window is open.');
    const controls = await desktop.controls(win);
    if (!controls.length) throw new Error(`"${win.title}" exposes no buttons. Try restarting that app while this one is running.`);
    const req = pointing.request(goal, win.title, controls, history);
    const text = await ai.stream({
      system: withInstructions(req.system, settings), turns: [{ role: 'user', content: req.user }], schema: req.schema, maxTokens: 1024, signal,
    });
    const reply = pointing.parse(text, controls);
    if (!reply) throw new Error('The model did not give a usable answer. Try again or pick another model.');
    signal.throwIfAborted();
    const t = reply.target;
    if (t) {
      overlay.draw([{ kind: 'ring', rect: t.rect }]);
      history.push(t.name);
      // "where is X" only points; anything else is a walk-through that follows their clicks.
      if (!/^\s*where\b/i.test(goal)) unfollow = follow(desktop, win, t, () => advance(signal));
    }
    ctx.log('step', { found: !!t, name: t?.name, window: win.title });
    const to = destination(ai, settings);
    const sent = to ? `\n(Sent to ${to}: your request, the window title and its button names.)` : '';
    return { instruction: reply.instruction + sent, found: !!t, window: win.title };
  }

  // The person did the step themselves: show the next one.
  async function advance(signal) {
    await new Promise((r) => setTimeout(r, 600)); // let the app react
    if (signal.aborted || busy) return;
    const r = await guarded(step).catch((e) => ({ error: e.message }));
    if (signal.aborted) return;
    if (r.error) emit('error', r.error);
    else emit('step', { instruction: r.instruction, n: history.length + (r.found ? 0 : 1) });
  }

  async function guarded(fn) {
    if (busy) return { error: 'Still working on the last request.' };
    busy = true;
    try { return await fn(); } finally { busy = false; }
  }

  handle('ask', (a) => guarded(async () => {
    const text = String(a.text || '').slice(0, 300);
    unfollow();
    const signal = ctx.signal;
    const mark = ctx.screen?.mark(text);
    if (mark) { goal = ''; overlay.clear(); return mark(signal); }
    const command = await commands.run(text, ctx);
    if (command !== undefined) return command;
    const question = ctx.screen?.question(text);
    if (question) { goal = ''; overlay.clear(); return question(signal); }
    goal = text; history = [];
    return step();
  }));
  handle('next', () => guarded(step));
  onCancel(() => { unfollow(); goal = ''; history = []; });
  ctx.onQuit?.(() => unfollow());
};
