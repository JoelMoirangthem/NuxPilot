// Starts the fixture window with accessibility on, then puts the setting back.
'use strict';
const { spawn } = require('child_process');
const path = require('path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = async function startFixture(desktop, title = 'NuxPilot fixture') {
  const before = await desktop.a11yGet();
  if (!before) await desktop.a11ySet(true);
  const child = spawn('python3', ['-B', path.join(__dirname, 'window.py'), title], { stdio: ['ignore', 'pipe', 'inherit'] });
  const events = [];
  let rest = '';
  child.stdout.on('data', (d) => {
    const lines = (rest + d).split('\n');
    rest = lines.pop();
    events.push(...lines.map((l) => JSON.parse(l)));
  });
  const stop = async () => { child.kill(); await desktop.a11ySet(before); };
  try {
    for (let i = 0; i < 100; i++, await sleep(100)) {
      const win = events.length && (await desktop.windows()).find((w) => w.pid === child.pid);
      if (win && (await desktop.controls(win)).length) return { child, win, events, stop };
    }
    throw new Error('The fixture window did not appear');
  } catch (e) { await stop(); throw e; }
};
