// The fixed list of things Hands can do, each checked at execution time and verified by reading.
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const catalog = require('./catalog');
const { needed } = require('./consent');

// App strings go into model prompts and history: one line each.
const line = (s) => String(s ?? '').replace(/[\s\u0085\u2028\u2029]+/g, ' ').trim();
const { sleep, poll, raise, mark, aim, nudge, snapshot, changed, guard } = require('./window');

const readText = async (ctx, window, signal) => (await ctx.desktop.call('text', { window }, { signal })).text || '';

const launch = (app) => new Promise((resolve, reject) => {
  const c = spawn('gio', ['launch', app.file], { detached: true, stdio: 'ignore' });
  c.on('error', reject);
  c.on('spawn', () => { c.unref(); resolve(); });
});

// Returns {window, launched, raised}. An open window is brought forward. Throws unless a window of the app is really there.
async function openApp(ctx, name, { signal, apps = catalog.load(), start = launch, timeout = 15000 } = {}) {
  const found = catalog.matching(name, apps);
  if (!found.length) throw new Error(`I found no installed app called "${name}".`);
  const windowOf = async (list) => {
    const window = (await ctx.desktop.windows()).filter((w) => list.some((a) => catalog.owns(a, w))).pop();
    return window && { window, app: list.find((a) => catalog.owns(a, window)) };
  };
  const open = await windowOf(found); // any app that answers to the name, so "text editor" finds the open one
  if (open) return { ...open, launched: false, raised: await raise(ctx, open.window, signal) };
  const app = found[0];
  signal?.throwIfAborted();
  await start(app);
  const hit = await poll(() => windowOf([app]), timeout, signal, 300);
  if (!hit) throw new Error(`I started ${app.name}, but I see no window for it.`);
  return { ...hit, launched: true, raised: true };
}

const opener = (target) => new Promise((resolve, reject) => {
  const c = spawn('gio', ['open', target], { detached: true, stdio: 'ignore' });
  c.on('error', reject);
  c.on('exit', (code) => (code ? reject(new Error(`The desktop could not open ${target}.`)) : resolve()));
});

// target is an http(s) address or an existing folder. Verified by a window appearing or changing its title.
async function openTarget(ctx, target, { signal, open = opener, timeout = 10000 } = {}) {
  const url = /^https?:\/\//i.test(target);
  if (url) new URL(target);
  else if (!path.isAbsolute(target) || !fs.statSync(target, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`"${target}" is not a web address or a folder on this computer.`);
  }
  const titles = async () => (await ctx.desktop.windows()).filter((w) => w.pid !== process.pid);
  const before = await titles();
  signal?.throwIfAborted();
  await open(target);
  const window = await poll(async () => (await titles()).find((w) => !before.some((b) => b.id === w.id && b.title === w.title)
    && (url || w.title.includes(path.basename(target)))), timeout, signal, 300)
    || (!url && before.find((w) => w.title.includes(path.basename(target))));
  if (!window) return { instruction: `I asked the desktop to open ${target}, but I saw no window change, so I cannot confirm it.`, verified: false };
  await raise(ctx, window, signal);
  return { instruction: `Opened ${target}. The window "${window.title}" shows it.`, verified: true };
}

const DIGITS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const OPS = { '+': 'Add', '-': 'Subtract', '*': 'Multiply', '/': 'Divide' };
const SHOWN = { '*': '×', '/': '÷' };

async function press(ctx, window, control, signal) {
  signal?.throwIfAborted();
  const check = await guard(ctx, window, [control], signal);
  await ctx.desktop.call('control.act', { ref: control.ref, action: 'press' }, { signal, check });
}

// The display is the first line of KCalc's text. decimal is the locale's separator.
const firstLine = (text, decimal) => {
  const line = (text.split('\n')[0] || '').replace(/\s/g, '').replace(/−/g, '-');
  return decimal === ',' ? line.replace(/\./g, '').replace(/,/g, '.') : line.replace(/,/g, '');
};
const NUMBER = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i;

// Types the expression into KCalc, checking the display after every key.
async function calculate(ctx, { tokens, value }, { signal, step = () => {}, decimal, ...opening } = {}) {
  decimal ||= new Intl.NumberFormat(process.env.LC_ALL || process.env.LC_NUMERIC?.replace('_', '-').split('.')[0] || undefined)
    .formatToParts(1.5).find((p) => p.type === 'decimal').value;
  if (!Number.isFinite(value)) return { instruction: 'That divides by zero, so it has no answer.', verified: false };
  const { window, launched } = await openApp(ctx, 'kcalc', { signal, ...opening });
  step(launched ? 'Opened KCalc.' : 'Found KCalc.');
  const controls = await poll(async () => {
    const c = await ctx.desktop.controls(window);
    return c.some((x) => x.name === 'Equals') && c;
  }, 8000, signal, 300);
  if (!controls) throw new Error('KCalc does not show its buttons. Close it and ask again.');
  const button = (name) => {
    const c = controls.find((x) => x.name === name);
    if (!c) throw new Error(`KCalc has no "${name}" button in this mode.`);
    return c;
  };
  const display = async () => firstLine(await readText(ctx, window, signal), decimal);
  const keys = [];
  for (const t of tokens) {
    if (OPS[t]) keys.push([OPS[t], SHOWN[t] || t]);
    else for (const ch of t) keys.push(ch === '.' ? ['Decimal point', '.'] : [DIGITS[Number(ch)], ch]);
  }
  const all = [...keys.map(([n]) => button(n)), button('Equals'), button('All clear')]; // all exist before any press
  await press(ctx, window, all.at(-1), signal);
  let typed = '', shown = '';
  for (let i = 0; i < keys.length; i++) {
    const [name, symbol] = keys[i];
    await mark(ctx, all[i].rect, signal, 120);
    await press(ctx, window, all[i], signal);
    // KCalc may write ".5" as "0.5".
    typed += symbol === '.' && !/\d$/.test(typed) ? '0.' : symbol;
    if (!await poll(async () => (shown = await display()) === typed, 1500, signal)) {
      throw new Error(`I pressed ${name}, but KCalc shows "${shown}" instead of "${typed}", so I stopped.`);
    }
    step(`Pressed ${name}. Display: ${shown}`);
  }
  await mark(ctx, button('Equals').rect, signal, 120);
  await press(ctx, window, button('Equals'), signal);
  await poll(async () => NUMBER.test(shown = await display()), 2000, signal);
  ctx.overlay.clear();
  const expression = tokens.map((t) => SHOWN[t] || t).join(' ');
  if (!NUMBER.test(shown)) return { instruction: `I pressed Equals, but KCalc shows "${shown}". I have no result.`, verified: false };
  step(`Pressed Equals. Display: ${shown}`);
  if (Math.abs(Number(shown) - value) > 1e-9 * Math.max(1, Math.abs(value))) {
    return { instruction: `KCalc shows ${shown} for ${expression}, but I expected ${value}. I could not verify the result.`, verified: false };
  }
  return { instruction: `${expression} = ${shown} (read from KCalc's display).`, verified: true, display: shown };
}

const KEY = /^(?:(?:ctrl|shift|alt)\+){0,3}(?:enter|return|tab|escape|backspace|delete|space|home|end|left|right|up|down|pageup|pagedown|f(?:[1-9]|1[0-2])|[a-z0-9])$/i;
const secret = (c) => !!c && (c.sensitive || c.role === 'password text');

// Has the thing the person said Yes to changed while the card was open?
async function unchanged(ctx, seen, controls, signal) {
  const now = (await ctx.desktop.windows()).find((w) => w.id === seen.window.id);
  if (!now || now.title !== seen.window.title) return false;
  const fresh = await ctx.desktop.controls(now);
  if (!controls.filter(Boolean).every((c) => fresh.some((f) => f.ref === c.ref && f.name === c.name && f.role === c.role))) return false;
  const text = (await readText(ctx, now, signal).catch(() => { signal?.throwIfAborted(); return ''; })).slice(0, 4000);
  return text === seen.screen.slice(0, 4000);
}
const STALE = { declined: true, stale: true };

const BUTTON = { double_click: ['left', 'left'], right_click: ['right'] };

async function pointer(ctx, window, control, action, { signal, pace = 1 }) {
  const [p] = await aim(ctx, window, [control], { signal, ms: 250 * pace });
  const before = await snapshot(ctx, window, signal); // after aim: raising the window is not a change
  const check = await guard(ctx, window, [control], signal);
  for (const button of BUTTON[action]) await ctx.desktop.call('input.pointer', { ...p, button }, { signal, check });
  return !!await changed(ctx, window, before, signal);
}

// Keys do the scrolling: the desktop has no wheel primitive.
const SCROLL = { up: 'pageup', down: 'pagedown', left: 'left', right: 'right', top: 'ctrl+home', bottom: 'ctrl+end' };
async function sendKey(ctx, window, chord, { signal, times = 1, wait = 2000 }) {
  const before = await snapshot(ctx, window, signal);
  if (!await raise(ctx, window, signal)) throw new Error(`I could not bring "${window.title}" to the front, so I did not press ${chord}.`);
  const check = await guard(ctx, window, [], signal);
  for (let i = 0; i < times; i++) await ctx.desktop.call('input.key', { chord }, { signal, timeout: 100000, check: check && (() => check(i > 0)) });
  return !!await changed(ctx, window, before, signal, wait);
}

// Scrolling is done with keys, which change the value of some controls instead of moving the page.
async function scroll(ctx, window, direction, { signal, little } = {}) {
  const held = (await ctx.desktop.controls(window)).find((c) => c.states?.includes('focused') && /^(combo box|spin button|slider)$/i.test(c.role));
  if (held) throw Object.assign(new Error(`"${held.name}" has the focus and scroll keys would change its value. Click the page first.`), { code: 'focus' });
  return little && /^(up|down)$/.test(direction) ? sendKey(ctx, window, direction, { signal, times: 4 }) : sendKey(ctx, window, SCROLL[direction], { signal });
}

// from: a control. to: a control, or a direction for a slider.
async function drag(ctx, window, from, to, { signal, pace = 1 }) {
  if (from.role === 'slider' && typeof to === 'string') {
    await mark(ctx, from.rect, signal, 250 * pace);
    const r = await nudge(ctx, from.ref, to === 'right' || to === 'up' ? 1 : -1, signal);
    ctx.overlay.clear();
    return { verified: r.after !== r.before, note: `The slider went from ${r.before} to ${r.after}.` };
  }
  if (typeof to === 'string') throw new Error('Tell me what to drag it onto.');
  const [a, b] = await aim(ctx, window, [from, to], { signal, ms: 250 * pace });
  const before = await snapshot(ctx, window, signal);
  const check = await guard(ctx, window, [from, to], signal);
  try { await ctx.desktop.call('input.drag', { x: a.x, y: a.y, toX: b.x, toY: b.y }, { signal, check }); }
  catch (e) {
    if (e.code !== 'unsupported') throw e;
    throw Object.assign(new Error('I cannot drag yet: the desktop helper has no drag function.'), { code: 'unsupported' });
  }
  return { verified: !!await changed(ctx, window, before, signal) };
}

// One action from the model. seen is the observation the model chose from.
async function execute(ctx, action, seen, { signal, consent, confirmAll = false, goal = '', pace = 1, user = false, ...opening }) {
  if (action.action === 'open_app') {
    const found = catalog.find(action.name, opening.apps);
    const why = needed({ action: 'open_app', name: `${action.name} ${found?.id} ${found?.name} ${found?.generic}` })
      || (confirmAll ? 'The model on this computer can be wrong, so each step needs your Yes.' : null);
    if (why && !await consent.ask({ action: `Open ${JSON.stringify(action.name)}. ${why}`, target: action.name, app: action.name }, signal)) return { declined: true };
    const { app } = await openApp(ctx, action.name, { signal, ...opening });
    return { done: `Opened ${app.name}.`, app: app.name };
  }
  if (action.action === 'open_url') {
    // An address the person did not say could carry screen text to a stranger, so it needs a yes.
    const said = goal.toLowerCase().includes(action.name.toLowerCase());
    if ((confirmAll || !said) && !await consent.ask({ action: `Open ${action.name}`, target: action.name, app: 'desktop' }, signal)) return { declined: true };
    const r = await openTarget(ctx, action.name, { signal, ...opening });
    return { done: r.instruction };
  }
  const { window, controls } = seen;
  if (!window) throw new Error('No window is open.');
  const control = action.id >= 0 ? controls[action.id] : undefined;
  const pointed = ['click', 'double_click', 'right_click', 'drag'].includes(action.action);
  const to = action.action === 'drag' ? (action.to >= 0 ? controls[action.to] : action.text) : undefined;
  if (pointed || action.action === 'type') {
    if (!control) throw new Error(`There is no control with id ${action.id}.`);
    if (secret(control) || secret(to)) throw Object.assign(new Error('That is a password field. I do not touch passwords.'), { code: 'refused' });
  }
  if (action.action === 'drag' && !to) throw new Error('There is nowhere to drag it to.');
  if (action.action === 'type' && !action.text) throw new Error('There is no text to type.');
  if (action.action === 'key' && !KEY.test(action.key)) throw new Error(`I do not press "${action.key}".`);
  if (action.action === 'scroll' && !SCROLL[action.text]) throw new Error('Scroll up, down, left, right, top or bottom.');
  if ((action.action === 'type' || action.action === 'key') && controls.some((c) => secret(c) && c.states?.includes('focused'))) {
    throw Object.assign(new Error('A password field has the focus. I do not type there.'), { code: 'refused' });
  }
  const q = (v) => JSON.stringify(line(v));
  const what = action.action === 'click' ? `Click ${q(control.name)}` : action.action === 'double_click' ? `Double click ${q(control.name)}`
    : action.action === 'right_click' ? `Right click ${q(control.name)}` : action.action === 'drag' ? `Drag ${q(control.name)} to ${to.name ? q(to.name) : `the ${line(to)}`}`
      : action.action === 'scroll' ? `Scroll ${action.text}` : action.action === 'key' ? `Press ${action.key}`
        // The whole text, with newlines and tabs visible: the person approves exactly what is typed.
        : `Type ${JSON.stringify(action.text)} into ${q(control.name)}`;
  const focused = controls.find((c) => c.states?.includes('focused'));
  const reason = needed(action, { window, control: action.action === 'key' ? focused : control, user })
    || (confirmAll && action.action !== 'scroll' ? 'The model on this computer can be wrong, so each step needs your Yes.' : null);
  if (reason) {
    if (!await consent.ask({ action: `${what}. ${reason}`, target: control?.name || action.key, app: window.title }, signal)) return { declined: true };
    signal?.throwIfAborted();
    if (!await unchanged(ctx, seen, [control, typeof to === 'object' ? to : null], signal)) return STALE;
  }
  signal?.throwIfAborted();
  let seenChange = true;
  if (action.action === 'click') {
    await mark(ctx, control.rect, signal, 250 * pace);
    await press(ctx, window, control, signal);
    ctx.overlay.clear();
  } else if (action.action === 'type') {
    // Keys go to whatever has focus, so make sure that is still the window we looked at.
    const front = await ctx.desktop.call('window.active', { excludePid: process.pid, activate: true }, { signal });
    if (front?.id !== window.id) throw new Error('Another window came to the front, so I did not type.');
    await ctx.desktop.call('control.act', { ref: control.ref, action: 'focus' }, { signal, check: await guard(ctx, window, [control], signal) });
    await ctx.desktop.call('input.text', { text: action.text }, { signal, timeout: 100000, check: await guard(ctx, window, [control], signal) });
  } else if (action.action === 'key') {
    const front = await ctx.desktop.call('window.active', { excludePid: process.pid, activate: true }, { signal });
    if (front?.id !== window.id) throw new Error('Another window came to the front, so I did not type.');
    await ctx.desktop.call('input.key', { chord: action.key }, { signal, timeout: 100000, check: await guard(ctx, window, [], signal) });
  } else if (action.action === 'scroll') seenChange = await scroll(ctx, window, action.text, { signal });
  else if (action.action === 'drag') seenChange = (await drag(ctx, window, control, to, { signal, pace })).verified;
  else seenChange = await pointer(ctx, window, control, action.action, { signal, pace });
  return { done: `${what}.${seenChange ? '' : ' I saw no change on screen.'}` };
}

module.exports = { line, unchanged, openApp, openTarget, calculate, execute, pointer, scroll, sendKey, drag, readText, sleep, poll, firstLine };
