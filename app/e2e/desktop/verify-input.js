// Needs you: KDE asks to allow remote control. Clicks and types in the fixture window only.
// Keep your hands off the mouse and keyboard after allowing. Run twice: the second run should not ask.
'use strict';
const createDesktop = require('../../desktop/client');
const startFixture = require('../fixtures/start');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const desktop = createDesktop();
  let fx, ok = false;
  try {
    fx = await startFixture(desktop);
    const centre = async (name) => {
      const win = (await desktop.windows()).find((w) => w.pid === fx.child.pid);
      const c = (await desktop.controls(win)).find((x) => x.name === name);
      return { x: c.rect.x + c.rect.w / 2, y: c.rect.y + c.rect.h / 2 };
    };
    // Opens the session (and the dialog) without clicking.
    await desktop.call('input.pointer', { ...(await centre('Name')), button: 'none' });
    await desktop.activeWindow({ activate: true });
    const front = await desktop.activeWindow();
    if (front.pid !== fx.child.pid) throw new Error('Another window is on top; close or move it and retry.');
    await desktop.call('input.pointer', await centre('Name'));
    await sleep(300);
    await desktop.call('input.text', { text: 'Hello é 7!' });
    await desktop.call('input.key', { chord: 'Ctrl+A' });
    await desktop.call('input.text', { text: 'done' });
    await desktop.call('input.pointer', await centre('Press me'));
    await sleep(500);
    const typed = fx.events.filter((e) => e.event === 'changed').map((e) => e.text);
    ok = typed.includes('Hello é 7!') && typed.at(-1) === 'done' && fx.events.some((e) => e.name === 'Press me');
    console.log(ok ? 'PASS: pointer, text and chord' : `FAIL: ${JSON.stringify(fx.events)}`);
  } catch (e) {
    console.log(`FAIL: ${e.message}`);
  } finally {
    await fx?.stop();
    desktop.close();
    process.exitCode = ok ? 0 : 1;
  }
})();
