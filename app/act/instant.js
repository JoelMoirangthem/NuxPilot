// Carries out a rules.instant() request on the real screen and reports what was seen.
'use strict';
const { execFile } = require('child_process');
const os = require('os');
const path = require('path');
const catalog = require('./catalog');
const { needed } = require('./consent');
const { openApp, openTarget, execute, pointer, scroll, sendKey, drag, unchanged, readText } = require('./actions');
const { raise } = require('./window');

const xdg = (name) => new Promise((resolve) => {
  if (name === 'HOME') return resolve(os.homedir());
  execFile('xdg-user-dir', [name], (e, out) => resolve((!e && out.trim()) || os.homedir()));
});

const plain = (s) => String(s).replace(/[&_]/g, '').trim().toLowerCase();
// Exact name, then a name that starts with it ("old" -> "old.txt"). Only a single hit counts.
function named(controls, name) {
  for (const test of [(n) => n === name, (n) => n.startsWith(`${name}.`) || n.startsWith(`${name} `)]) {
    const hits = controls.filter((c) => test(plain(c.name)));
    if (hits.length === 1) return hits[0];
    if (hits.length) throw new Error(`I see ${hits.length} things called "${name}", so I did not guess.`);
  }
  return null;
}

async function frontWindow(ctx) {
  const window = await ctx.desktop.activeWindow({ excludePid: process.pid, activate: true });
  if (!window) throw new Error('No other window is open.');
  return window;
}

// The open window an app name or title stands for.
async function findWindow(ctx, name, apps) {
  const found = catalog.matching(name, apps);
  const windows = (await ctx.desktop.windows()).filter((w) => w.pid !== process.pid);
  return windows.filter((w) => found.some((a) => catalog.owns(a, w))).pop() || windows.filter((w) => w.title.toLowerCase().includes(name)).pop() || null;
}

// Returns null when this needs the model after all.
async function run(ctx, r, { signal, consent, pace = 1, apps = catalog.load(), ...opening }) {
  const result = (instruction, verified) => ({ instruction, verified });
  const seen = (verified, done) => result(verified ? `${done} I saw the screen change.` : `${done} I saw no change on screen, so I cannot confirm it.`, verified);

  if (r.kind === 'url') return openTarget(ctx, r.url, { signal, ...opening });
  if (r.kind === 'folder') {
    const dir = r.place ? await xdg(r.place) : path.resolve(r.path.replace(/^~(?=\/|$)/, os.homedir()));
    return openTarget(ctx, dir, { signal, ...opening });
  }
  if (r.kind === 'switch') {
    const window = await findWindow(ctx, r.name, apps);
    if (window) {
      return await raise(ctx, window, signal) ? result(`"${window.title}" is now in front.`, true) : result(`I could not bring "${window.title}" to the front.`, false);
    }
    if (!catalog.find(r.name, apps)) return r.strict ? result(`I see no open window for "${r.name}".`, false) : null;
    const { app } = await openApp(ctx, r.name, { signal, apps, ...opening });
    return result(`${app.name} was not open, so I opened it.`, true);
  }
  if (r.kind === 'close') {
    let window;
    if (r.name) {
      window = await findWindow(ctx, r.name, apps);
      if (!window) return null; // "close the sidebar" and the like
    } else window = await frontWindow(ctx);
    const what = r.chord === 'ctrl+w' ? `Close the current tab in "${window.title}"` : r.chord === 'ctrl+q' ? `Quit the app showing "${window.title}"` : `Close "${window.title}"`;
    if (!await consent.ask({ action: `${what}. Unsaved work could be lost.`, target: r.chord, app: window.title }, signal)) return result('You did not approve that, so I closed nothing.', false);
    signal?.throwIfAborted();
    if ((await ctx.desktop.windows()).find((w) => w.id === window.id)?.title !== window.title) return result('The window changed while you were deciding, so I closed nothing.', false);
    await sendKey(ctx, window, r.chord, { signal });
    const now = (await ctx.desktop.windows()).find((w) => w.id === window.id);
    if (!now) return result(`Closed "${window.title}".`, true);
    if (r.chord === 'ctrl+w' && now.title !== window.title) return result(`Closed the tab. The window now shows "${now.title}".`, true);
    return result(`I pressed ${r.chord}, but "${now.title}" is still open. It may be asking you something.`, false);
  }

  const window = await frontWindow(ctx);
  if (r.kind === 'scroll') {
    let moved;
    try { moved = await scroll(ctx, window, r.direction, { signal, little: r.little }); }
    catch (e) { if (e.code !== 'focus') throw e; return result(e.message, false); }
    return seen(moved, `Scrolled ${r.direction} in "${window.title}".`);
  }
  if (r.kind === 'key' || r.kind === 'press') {
    const controls = await ctx.desktop.controls(window);
    if (controls.some((c) => (c.sensitive || c.role === 'password text') && c.states?.includes('focused'))) return result('A password field has the focus. I do not type there.', false);
    const focused = controls.find((c) => c.states?.includes('focused'));
    const reason = needed({ action: 'key', key: r.chord }, { window, control: focused, user: true });
    if (reason) {
      const screen = await readText(ctx, window, signal).catch(() => '');
      if (!await consent.ask({ action: `Press ${r.chord}. ${reason}`, target: r.chord, app: window.title }, signal)) return result('You did not approve that, so I did not press it.', false);
      signal?.throwIfAborted();
      if (!await unchanged(ctx, { window, screen }, [], signal)) return result('The screen changed while you were deciding, so I did not press it.', false);
    }
    signal?.throwIfAborted();
    return seen(await sendKey(ctx, window, r.chord, { signal }), `Pressed ${r.chord} in "${window.title}".`);
  }

  const controls = await ctx.desktop.controls(window);
  const screen = await readText(ctx, window, signal).catch(() => '');
  const control = named(controls, r.name) || (/slider/.test(r.name) ? controls.filter((c) => c.role === 'slider').at(0) : null);
  if (!control) return null;
  if (control.sensitive) return result('That is a password field. I do not touch passwords.', false);
  if (r.kind === 'drag') {
    const to = r.direction || named(controls, r.to);
    if (!to) return null;
    if (r.direction && control.role !== 'slider') return result(`"${control.name}" is not a slider. Tell me what to drag it onto.`, false);
    if (control.role !== 'slider' && !await consent.ask({ action: `Drag "${control.name}" to "${to.name || to}". Dragging can move files or content.`, target: control.name, app: window.title }, signal)) {
      return result('You did not approve that, so I did not drag it.', false);
    }
    if (control.role !== 'slider' && !await unchanged(ctx, { window, screen }, [control, to], signal)) return result('The screen changed while you were deciding, so I did not drag it.', false);
    const d = await drag(ctx, window, control, to, { signal, pace });
    return seen(d.verified, d.note || `Dragged "${control.name}".`);
  }
  if (r.kind === 'double_click') {
    const e = await execute(ctx, { action: 'double_click', id: controls.indexOf(control) }, { window, controls, screen }, { signal, consent, pace, user: true });
    if (e.declined) return result(e.stale ? 'The screen changed while you were deciding, so I did not click it.' : 'You did not approve that, so I did not click it.', false);
    return result(e.done, !/no change/.test(e.done));
  }
  return seen(await pointer(ctx, window, control, r.kind, { signal, pace }), `Right clicked "${control.name}".`);
}

module.exports = { run, named, findWindow };
