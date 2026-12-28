// Bringing windows forward, pointing with the mouse, and seeing whether the screen changed.
'use strict';
const { execFile } = require('child_process');
const path = require('path');

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason);
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(signal.reason); }, { once: true });
});

async function poll(fn, ms, signal, every = 100) {
  for (const end = Date.now() + ms; ; await sleep(every, signal)) {
    const v = await fn();
    if (v || Date.now() >= end) return v;
  }
}

const helper = (args, signal) => new Promise((resolve, reject) => {
  execFile('python3', ['-B', path.join(__dirname, 'h_act.py'), ...args], { timeout: 10000, signal }, (err, out) => {
    if (err) return reject(signal?.aborted ? signal.reason : err);
    const r = JSON.parse(out);
    if (r.error) reject(new Error(r.error)); else resolve(r.result);
  });
});

// ctx.nudge replaces the desktop in tests.
const nudge = (ctx, ref, direction, signal) => (ctx.nudge || ((r, d) => helper([r, String(d)], signal)))(ref, direction);

const front = (ctx, signal) => ctx.desktop.call('window.active', { excludePid: process.pid }, { signal });

// Remembers the target now; the result says later whether it is still there, for use after a mouse
// pause. controls: those aimed at, with the rects the coordinates came from. Title and text are
// compared only while nothing has been sent, because our own input changes them.
async function guard(ctx, window, controls, signal) {
  if (!ctx.desktop.reset) return undefined; // no mouse pause on this desktop
  const look = async () => {
    const active = await front(ctx, signal);
    if (active?.id !== window.id) return null;
    const all = await ctx.desktop.controls(active);
    const text = (await ctx.desktop.call('text', { window: active }, { signal })).text || '';
    return {
      all, place: JSON.stringify([active.rect, all.filter((c) => c.states?.includes('focused')).map((c) => c.ref)]),
      content: JSON.stringify([active.title, text]),
    };
  };
  const safe = () => look().catch(() => { signal?.throwIfAborted(); return null; });
  const then = await safe();
  return async (sent) => {
    const now = then && await safe();
    return !!now && now.place === then.place && (sent || now.content === then.content)
      && controls.filter(Boolean).every((c) => now.all.some((n) => n.ref === c.ref && n.name === c.name && n.role === c.role
        && JSON.stringify(n.rect) === JSON.stringify(c.rect)));
  };
}

// True only when the window is seen to be the active one afterwards.
async function raise(ctx, window, signal) {
  const isFront = async () => (await front(ctx, signal))?.id === window.id;
  try {
    await ctx.desktop.call('window.activate', { id: window.id }, { signal });
    return !!await poll(isFront, 1500, signal);
  } catch (e) {
    signal?.throwIfAborted();
    ctx.log?.('raise', e.message);
    return false;
  }
}

const centre = (r) => ({ x: Math.round(r.x + r.w / 2), y: Math.round(r.y + r.h / 2) });
const inside = (p, r) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;

// The ring marks the target; the cursor mark shows that NuxPilot, not the person, is acting.
async function mark(ctx, rect, signal, ms = 150) {
  if (!rect) return;
  ctx.overlay.draw([{ kind: 'ring', rect }, { kind: 'cursor', rect: { ...centre(rect), w: 1, h: 1 } }]);
  await sleep(ms, signal);
}

// Screen points of the controls, after making sure a mouse click there reaches this window.
async function aim(ctx, window, controls, { signal, ms }) {
  for (const c of controls) await mark(ctx, c.rect, signal, ms);
  ctx.overlay.clear();
  if (!await raise(ctx, window, signal)) throw new Error(`I could not bring "${window.title}" to the front, so I did not use the mouse.`);
  const points = controls.map((c) => {
    if (!c.rect) throw new Error(`I cannot see where "${c.name}" is.`);
    return centre(c.rect);
  });
  const mine = (await ctx.desktop.windows()).filter((w) => w.pid === process.pid);
  if (points.some((p) => mine.some((w) => inside(p, w.rect)))) throw new Error('My own panel covers that spot. Move or minimise it and ask again.');
  return points;
}

// What the window shows now, for comparing before and after an action.
async function snapshot(ctx, window, signal) {
  const safe = (p, fallback) => p.catch(() => { signal?.throwIfAborted(); return fallback; });
  const windows = await ctx.desktop.windows();
  const now = windows.find((w) => w.id === window.id);
  const controls = now ? await safe(ctx.desktop.controls(now), []) : [];
  const text = now ? await safe(ctx.desktop.call('text', { window: now }, { signal }).then((r) => r.text), '') : '';
  return JSON.stringify([windows.map((w) => [w.id, w.title]), controls.map((c) => [c.name, c.rect, c.states]), text]);
}

const changed = (ctx, window, before, signal, ms = 2000) => poll(async () => await snapshot(ctx, window, signal) !== before, ms, signal, 250);

module.exports = { sleep, poll, raise, mark, aim, nudge, snapshot, changed, front, guard };
