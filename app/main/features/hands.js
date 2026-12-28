// Hands: act on the screen with a model, with consent cards. Owned by WP H.
'use strict';
const rules = require('../../act/rules');
const agent = require('../../act/agent');
const instant = require('../../act/instant');
const { execute, readText, sleep } = require('../../act/actions');
const { createConsent } = require('../../act/consent');
const { task } = require('./commands');

exports.register = (ctx) => {
  const consent = createConsent(ctx.emit);
  let running = false, extra = [];

  // Settings saved by the panel. Speed scales the pauses between actions.
  const prefs = () => {
    const p = ctx.settings.get?.('prefs') || {};
    return { pace: { deliberate: 2.5, fast: 0.4 }[p.speed] || 1, instructions: String(p.instructions || '').slice(0, 2000) };
  };

  async function hands(goal) {
    const cfg = ctx.settings.config();
    if (cfg.provider !== 'local' && !cfg.model) throw new Error('Choose a model first: open Settings and press Connect.');
    if (running) throw new Error('Still working on the last request.');
    running = true; extra = [];
    try { return await task(ctx, (opts) => agent.run(ctx, goal, { ...opts, ...prefs(), consent, extra })); }
    finally { running = false; }
  }

  // "press seven": when a control has exactly that name, no model is needed.
  async function pressNamed(name, goal) {
    const window = await ctx.desktop.activeWindow({ excludePid: process.pid, activate: true });
    const controls = window ? await ctx.desktop.controls(window) : [];
    const matches = controls.filter((c) => c.name.replace(/&/g, '').toLowerCase() === name);
    if (matches.length !== 1) {
      const key = rules.instant(goal); // "press enter" with no button of that name is the key
      return key ? direct(key, goal) : hands(goal);
    }
    return task(ctx, async ({ signal, step }) => {
      const read = () => readText(ctx, window, signal).catch(() => '');
      const before = await read();
      const r = await execute(ctx, { action: 'click', id: controls.indexOf(matches[0]) }, { window, controls, screen: before }, { signal, consent });
      if (r.declined) return { instruction: r.stale ? 'The screen changed while you were deciding, so I did not press it.' : 'You did not approve that, so I did not press it.' };
      step(r.done);
      await sleep(400, signal);
      const changed = await read() !== before;
      return { instruction: `Pressed "${matches[0].name}" in ${window.title}.${changed ? '' : ' I saw no change in the window text.'}` };
    });
  }

  // No model: scroll, switch, open an address or folder, mouse, keys, close and quit.
  async function direct(request, goal) {
    const r = await task(ctx, async (opts) => (await instant.run(ctx, request, { ...opts, pace: prefs().pace, consent })) ?? { model: true });
    return r.model ? hands(goal) : r;
  }
  ctx.commands.register({
    match: (text) => {
      const request = rules.instant(text);
      // "press delete" means a button called Delete when there is one.
      return request && request.kind !== 'press' ? { request, text } : null;
    },
    run: ({ request, text }) => direct(request, text),
  });
  ctx.commands.register({
    match: (text) => (!rules.rewriteRequest(text) && rules.isAction(text) ? text : null),
    run: (text) => {
      const name = rules.pressRequest(text);
      return name ? pressNamed(name, text) : hands(text);
    },
  });
  // "Do it for me" on the guide's step card.
  ctx.handle('act', () => (ctx.lastGoal ? hands(ctx.lastGoal) : { error: 'Ask me something first.' }));
  ctx.handle('task.instruct', (a) => {
    if (!running) return { missing: true };
    extra.push(String(a.text || '').slice(0, 300));
    return {};
  });
  ctx.handle('confirm', (a) => (consent.answer(a.id, a.yes) ? {} : { error: 'That question is no longer open.' }));
  ctx.onCancel(consent.cancel);
};
