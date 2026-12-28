// Requests that need no model: arithmetic in KCalc and "open <app>". Owned by WP H.
'use strict';
const rules = require('../../act/rules');
const catalog = require('../../act/catalog');
const { openApp, calculate } = require('../../act/actions');

// Turns Stop into a plain answer and reports each step to the panel.
async function task(ctx, fn) {
  const signal = ctx.signal;
  let n = 0;
  const step = (instruction) => { ctx.log('act', instruction); ctx.emit('step', { instruction, n: ++n }); };
  try { return await fn({ signal, step }); }
  catch (e) {
    ctx.overlay.clear();
    if (signal.aborted) return { instruction: 'Stopped.' };
    throw e;
  }
}

exports.task = task;
exports.register = (ctx) => {
  // Runs first for every request, so "Do it for me" never acts on an older one.
  ctx.commands.register({ match: (text) => { ctx.lastGoal = text; return null; } });
  ctx.commands.register({
    match: (text) => rules.arithmetic(text),
    run: (sum) => task(ctx, (opts) => calculate(ctx, sum, opts)),
  });
  ctx.commands.register({
    match: (text) => {
      const name = rules.openRequest(text);
      return name && catalog.find(name) ? name : null;
    },
    run: (name) => task(ctx, async ({ signal }) => {
      const { app, launched, raised } = await openApp(ctx, name, { signal });
      if (launched) return { instruction: `Opened ${app.name}.`, verified: true };
      return { instruction: raised ? `${app.name} was already open. I brought it to the front.` : `${app.name} is already open, but I could not bring it to the front.`, verified: raised };
    }),
  });
};
