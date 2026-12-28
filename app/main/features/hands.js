// Hands: act on the screen with a model, with consent cards. Owned by WP H.
'use strict';
const rules = require('../../act/rules');
const agent = require('../../act/agent');
const { execute, readText, sleep } = require('../../act/actions');
const { createConsent } = require('../../act/consent');
const { task } = require('./commands');

exports.register = (ctx) => {
  const consent = createConsent(ctx.emit);
  let running = false, extra = [], lastGoal = '';

  async function hands(goal) {
    const cfg = ctx.settings.config();
    if (cfg.provider !== 'local' && !cfg.model) throw new Error('Choose a model first: open Settings and press Connect.');
    if (running) throw new Error('Still working on the last request.');
    running = true; extra = [];
    try { return await task(ctx, (opts) => agent.run(ctx, goal, { ...opts, consent, extra })); }
    finally { running = false; }
  }

  // "press seven": when a control has exactly that name, no model is needed.
  async function pressNamed(name, goal) {
    const window = await ctx.desktop.activeWindow({ excludePid: process.pid, activate: true });
    const controls = window ? await ctx.desktop.controls(window) : [];
    const matches = controls.filter((c) => c.name.replace(/&/g, '').toLowerCase() === name);
    if (matches.length !== 1) return hands(goal);
    return task(ctx, async ({ signal, step }) => {
      const read = () => readText(ctx, window, signal).catch(() => '');
      const before = await read();
      const r = await execute(ctx, { action: 'click', id: controls.indexOf(matches[0]) }, { window, controls, screen: before }, { signal, consent });
      if (r.declined) return { instruction: 'You did not approve that, so I did not press it.' };
      step(r.done);
      await sleep(400, signal);
      const changed = await read() !== before;
      return { instruction: `Pressed "${matches[0].name}" in ${window.title}.${changed ? '' : ' I saw no change in the window text.'}` };
    });
  }

  ctx.commands.register({
    match: (text) => {
      lastGoal = text;
      return rules.isAction(text) ? text : null;
    },
    run: (text) => {
      const name = rules.pressRequest(text);
      return name ? pressNamed(name, text) : hands(text);
    },
  });
  // "Do it for me" on the guide's step card.
  ctx.handle('act', () => (lastGoal ? hands(lastGoal) : { error: 'Ask me something first.' }));
  ctx.handle('task.instruct', (a) => {
    if (!running) return { missing: true };
    extra.push(String(a.text || '').slice(0, 300));
    return {};
  });
  ctx.handle('confirm', (a) => (consent.answer(a.id, a.yes) ? {} : { error: 'That question is no longer open.' }));
  ctx.onCancel(consent.cancel);
};
