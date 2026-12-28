// Saved preferences and memory reset. Owned by WP D. Features read settings.get('prefs').
'use strict';

const SPEEDS = ['deliberate', 'balanced', 'fast'];

exports.register = (ctx) => {
  const view = () => ({ instructions: '', speed: 'balanced', ...ctx.settings.get('prefs') });
  ctx.handle('settings.prefs', view);
  ctx.handle('settings.prefs.save', (a) => {
    const next = view();
    if (typeof a.instructions === 'string') next.instructions = a.instructions.slice(0, 2000);
    if (SPEEDS.includes(a.speed)) next.speed = a.speed;
    ctx.settings.set('prefs', next);
    return next;
  });
  ctx.handle('history.clear', async () => {
    ctx.lastGoal = '';
    await ctx.store.clear?.();
    return {};
  });
};
