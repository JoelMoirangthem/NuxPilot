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
      const { app, launched } = await openApp(ctx, name, { signal });
      return { instruction: launched ? `Opened ${app.name}.` : `${app.name} is already open.` };
    }),
  });
};
