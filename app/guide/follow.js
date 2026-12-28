// Notices that the person clicked the ringed control. Wayland gives no click events, so:
// the pointer was on the control and something about it or the window changed. Owned by WP G.
'use strict';

const GAINED = ['focused', 'checked', 'selected', 'expanded'];
const over = (p, r) => p.x >= r.x - 4 && p.x <= r.x + r.w + 4 && p.y >= r.y - 4 && p.y <= r.y + r.h + 4;

async function snapshot(desktop, win, target) {
  const controls = await desktop.controls(win);
  const t = controls.find((c) => c.name === target.name && c.role === target.role);
  return {
    target: !!t,
    states: (t?.states || []).filter((s) => GAINED.includes(s)),
    names: controls.map((c) => `${c.role} ${c.name}`).join('\n'),
    windows: (await desktop.windows()).filter((w) => w.pid !== process.pid).map((w) => `${w.id} ${w.title}`).sort().join('\n'),
  };
}

const clicked = (a, b) => a.names !== b.names || a.windows !== b.windows || a.target !== b.target || b.states.some((s) => !a.states.includes(s));

// -> stop(). Calls done() once. Gives up after `limit` ms or if the desktop cannot say.
function follow(desktop, win, target, done, { every = 300, limit = 180000 } = {}) {
  let stopped = false, timer;
  const stop = () => { stopped = true; clearTimeout(timer); };
  (async () => {
    const end = Date.now() + limit;
    let base = await snapshot(desktop, win, target), taken = Date.now(), lastOver = -Infinity;
    const tick = async () => {
      if (stopped || Date.now() > end) return;
      const at = await desktop.call('cursor.position');
      if (over(at, target.rect)) lastOver = Date.now();
      // Some apps react a moment after the pointer has moved on.
      if (Date.now() - lastOver < 2000) {
        const now = await snapshot(desktop, win, target);
        if (!stopped && clicked(base, now)) { stop(); done(); return; }
      } else if (Date.now() - taken > 1500) { base = await snapshot(desktop, win, target); taken = Date.now(); }
      if (!stopped) timer = setTimeout(() => tick().catch(stop), every);
    };
    await tick();
  })().catch(stop);
  return stop;
}

module.exports = follow;
