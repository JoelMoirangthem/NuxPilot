// The fixed list of things Hands can do, each checked at execution time and verified by reading.
'use strict';
const { spawn } = require('child_process');
const catalog = require('./catalog');
const { needed } = require('./consent');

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

const readText = async (ctx, window, signal) => (await ctx.desktop.call('text', { window }, { signal })).text || '';

const launch = (app) => new Promise((resolve, reject) => {
  const c = spawn('gio', ['launch', app.file], { detached: true, stdio: 'ignore' });
  c.on('error', reject);
  c.on('spawn', () => { c.unref(); resolve(); });
});

// Returns {window, launched}. Throws unless a window of the app is really there.
async function openApp(ctx, name, { signal, apps, start = launch, timeout = 15000 } = {}) {
  const app = catalog.find(name, apps);
  if (!app) throw new Error(`I found no installed app called "${name}".`);
  const windowOf = async () => (await ctx.desktop.windows()).filter((w) => catalog.owns(app, w)).pop();
  const open = await windowOf();
  if (open) return { app, window: open, launched: false };
  signal?.throwIfAborted();
  await start(app);
  const window = await poll(windowOf, timeout, signal, 300);
  if (!window) throw new Error(`I started ${app.name}, but I see no window for it.`);
  return { app, window, launched: true };
}

const DIGITS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const OPS = { '+': 'Add', '-': 'Subtract', '*': 'Multiply', '/': 'Divide' };
const SHOWN = { '*': '×', '/': '÷' };

async function ring(ctx, control, signal, ms = 120) {
  if (!control.rect) return;
  ctx.overlay.draw([{ kind: 'ring', rect: control.rect }]);
  await sleep(ms, signal);
}

async function press(ctx, control, signal) {
  signal?.throwIfAborted();
  await ctx.desktop.call('control.act', { ref: control.ref, action: 'press' }, { signal });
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
  await press(ctx, all.at(-1), signal);
  let typed = '', shown = '';
  for (let i = 0; i < keys.length; i++) {
    const [name, symbol] = keys[i];
    await ring(ctx, all[i], signal);
    await press(ctx, all[i], signal);
    // KCalc may write ".5" as "0.5".
    typed += symbol === '.' && !/\d$/.test(typed) ? '0.' : symbol;
    if (!await poll(async () => (shown = await display()) === typed, 1500, signal)) {
      throw new Error(`I pressed ${name}, but KCalc shows "${shown}" instead of "${typed}", so I stopped.`);
    }
    step(`Pressed ${name}. Display: ${shown}`);
  }
  await ring(ctx, button('Equals'), signal);
  await press(ctx, button('Equals'), signal);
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

// One action from the model. seen is the observation the model chose from.
async function execute(ctx, action, seen, { signal, consent, confirmAll = false, ...opening }) {
  if (action.action === 'open_app') {
    if (confirmAll && !await consent.ask({ action: 'Open an app', target: action.name, app: action.name }, signal)) return { declined: true };
    const { app } = await openApp(ctx, action.name, { signal, ...opening });
    return { done: `Opened ${app.name}.`, app: app.name };
  }
  const { window, controls } = seen;
  if (!window) throw new Error('No window is open.');
  const control = action.id >= 0 ? controls[action.id] : undefined;
  if (action.action === 'click' || action.action === 'type') {
    if (!control) throw new Error(`There is no control with id ${action.id}.`);
    if (secret(control)) throw Object.assign(new Error('That is a password field. I do not touch passwords.'), { code: 'refused' });
  }
  if (action.action === 'type' && !action.text) throw new Error('There is no text to type.');
  if (action.action === 'key' && !KEY.test(action.key)) throw new Error(`I do not press "${action.key}".`);
  if (action.action !== 'click' && controls.some((c) => secret(c) && c.states?.includes('focused'))) {
    throw Object.assign(new Error('A password field has the focus. I do not type there.'), { code: 'refused' });
  }
  const what = action.action === 'click' ? `Click "${control.name}"` : action.action === 'key' ? `Press ${action.key}`
    : `Type ${JSON.stringify(action.text.slice(0, 80))} into "${control.name}"`;
  const focused = controls.find((c) => c.states?.includes('focused'));
  const reason = needed(action, { ...seen, control: action.action === 'key' ? focused : control })
    || (action.action === 'key' && /^(enter|return|space)$/i.test(action.key) ? needed({ action: 'click' }, { ...seen, control: focused }) : null)
    || (confirmAll ? 'The model on this computer can be wrong, so each step needs your Yes.' : null);
  if (reason && !await consent.ask({ action: `${what}. ${reason}`, target: control?.name || action.key, app: window.title }, signal)) {
    return { declined: true };
  }
  signal?.throwIfAborted();
  if (action.action === 'click') {
    await ring(ctx, control, signal, 250);
    await press(ctx, control, signal);
    ctx.overlay.clear();
  } else {
    // Keys go to whatever has focus, so make sure that is still the window we looked at.
    const front = await ctx.desktop.call('window.active', { excludePid: process.pid, activate: true }, { signal });
    if (front?.id !== window.id) throw new Error('Another window came to the front, so I did not type.');
    if (action.action === 'type') {
      await ctx.desktop.call('control.act', { ref: control.ref, action: 'focus' }, { signal });
      await ctx.desktop.call('input.text', { text: action.text }, { signal, timeout: 100000 });
    } else {
      await ctx.desktop.call('input.key', { chord: action.key }, { signal, timeout: 100000 });
    }
  }
  return { done: `${what}.` };
}

module.exports = { openApp, calculate, execute, readText, sleep, poll, firstLine };
