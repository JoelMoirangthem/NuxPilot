// Instant commands on the real desktop, without a model, the panel or portal input:
// switch to a window behind, move a slider, and decline a close. Only our own windows are touched.
'use strict';
process.env.NUXPILOT_NO_PORTAL = '1';
const { spawn } = require('child_process');
const path = require('path');
const createDesktop = require('../../desktop/client');
const rules = require('../../act/rules');
const instant = require('../../act/instant');
const startFixture = require('../fixtures/start');
const { poll } = require('../../act/window');

let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); if (!ok) failed++; };

(async () => {
  const desktop = createDesktop();
  const before = await desktop.a11yGet();
  const ctx = { desktop, overlay: { draw() {}, clear() {} }, log: console.log };
  let fixture, slider;
  const values = [];
  try {
    await desktop.a11ySet(true);
    fixture = await startFixture(desktop, 'NuxPilot fixture alpha');
    slider = spawn('python3', ['-B', path.join(__dirname, 'slider.py')], { stdio: ['ignore', 'pipe', 'inherit'] });
    slider.stdout.on('data', (d) => values.push(...String(d).trim().split('\n').map(Number)));
    const mine = await poll(async () => (await desktop.windows()).find((w) => w.pid === slider.pid), 8000);
    const front = async () => (await desktop.call('window.active', { excludePid: process.pid }))?.id;
    const go = (text, yes = false) => instant.run(ctx, rules.instant(text), { consent: { ask: async () => yes } });

    await desktop.call('window.activate', { id: mine.id });
    await poll(async () => await front() === mine.id, 2000);
    let r = await go('switch to NuxPilot fixture alpha');
    check('switch raises the window behind', await front() === fixture.win.id && r.verified === true, r.instruction);

    await desktop.call('window.activate', { id: mine.id });
    await poll(async () => await front() === mine.id, 2000);
    r = await go('drag the slider to the right');
    check('slider moves right', values.at(-1) === 50 && r.verified === true, `value ${values.at(-1)}; ${r.instruction}`);

    r = await go('close NuxPilot slider fixture');
    check('close waits for a yes', slider.exitCode === null && /did not approve/.test(r.instruction), r.instruction);
  } catch (e) {
    check('run completed', false, e.message);
  } finally {
    slider?.kill();
    await fixture?.stop().catch(() => {});
    await desktop.a11ySet(before).catch(() => {});
    desktop.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
