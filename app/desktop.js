// KDE Wayland: which window is the user working in, and where is it?
'use strict';
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const run = (cmd, args) => new Promise((resolve, reject) => {
  execFile(cmd, args, { timeout: 20000, maxBuffer: 4e6 }, (err, out) => (err ? reject(err) : resolve(out)));
});
const A11Y = ['org.a11y.Bus', '/org/a11y/bus', 'org.a11y.Status', 'IsEnabled'];
const a11yGet = async () => (await run('busctl', ['--user', 'get-property', ...A11Y])).includes('true');
const a11ySet = (on) => run('busctl', ['--user', 'set-property', ...A11Y, 'b', String(on)]);
const kwin = (...args) => run('qdbus6', ['org.kde.KWin', '/Scripting', `org.kde.kwin.Scripting.${args[0]}`, ...args.slice(1)]);

// Activates and returns the topmost normal window that is not ours.
async function targetWindow(ownPid) {
  const tag = `NUS-${ownPid}-${Date.now()}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nus-'));
  const file = path.join(dir, 'win.js');
  fs.writeFileSync(file, `
    const w = workspace.stackingOrder.filter((w) => (w.normalWindow || w.dialog) && !w.minimized && w.pid !== ${Number(ownPid)}).pop();
    if (w) { workspace.activeWindow = w; print('${tag}', JSON.stringify({pid: w.pid, title: w.caption, x: w.clientGeometry.x, y: w.clientGeometry.y})); }
  `);
  try {
    await kwin('loadScript', file, tag);
    await kwin('start');
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 150));
      const log = await run('journalctl', ['--user', '--since', '-15s', '-o', 'cat']);
      const line = log.split('\n').find((l) => l.includes(tag + ' '));
      if (line) return JSON.parse(line.slice(line.indexOf(tag) + tag.length + 1));
    }
    return null;
  } finally {
    await kwin('unloadScript', tag).catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const controls = async (win) => JSON.parse(await run('python3', [path.join(__dirname, 'screen.py'), String(win.pid), win.title]));

module.exports = { a11yGet, a11ySet, targetWindow, controls };
