// Unattended desktop checks against the fixture window. Never opens a portal dialog.
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
process.env.NUXPILOT_NO_PORTAL = '1';
const createDesktop = require('../../desktop/client');
const startFixture = require('../fixtures/start');

const OUT = path.join(__dirname, '../out/desktop');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); if (!ok) failed++; };

// Counts pixels of an image region: [black, total].
function black(file, r) {
  return JSON.parse(execFileSync('python3', ['-B', '-c', `
import gi,sys,json
gi.require_version("GdkPixbuf","2.0")
from gi.repository import GdkPixbuf
p=GdkPixbuf.Pixbuf.new_from_file(sys.argv[1]); d=p.get_pixels(); n=p.get_n_channels(); s=p.get_rowstride()
x,y,w,h=map(int,sys.argv[2:])
print(json.dumps([sum(1 for j in range(y,y+h) for i in range(x,x+w) if d[j*s+i*n:j*s+i*n+3]==bytes(3)), w*h]))`,
  file, ...[r.x, r.y, r.w, r.h].map((v) => String(Math.round(v)))]).toString());
}

(async () => {
  const desktop = createDesktop({ log: (...a) => console.log(...a) });
  const before = await desktop.a11yGet();
  const events = { down: [], up: [], changed: [] };
  desktop.on('hotkey.down', (d) => events.down.push(d));
  desktop.on('hotkey.up', (d) => events.up.push(d));
  desktop.on('window.changed', (w) => events.changed.push(w));
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  let fx, shot;
  try {
    fx = await startFixture(desktop);
    const { win } = fx;
    await sleep(500);
    check('window.changed fires', events.changed.some((w) => w?.pid === fx.child.pid), `${events.changed.length} events`);

    const controls = await desktop.controls(win);
    const by = (name) => controls.find((c) => c.name === name);
    check('controls lists buttons, entry and password', ['Press me', 'Delete', 'Name'].every(by) && by('Password')?.sensitive);
    const { text } = await desktop.call('text', { window: win });
    check('text reads the window without the password', text.includes('Error 42') && !text.includes('hunter2') && !text.includes('●'), JSON.stringify(text));

    await desktop.call('control.act', { ref: by('Press me').ref, action: 'press' });
    await desktop.call('control.act', { ref: by('Name').ref, action: 'set', value: 'Ada' });
    await sleep(300);
    check('control.act presses a button', fx.events.some((e) => e.event === 'clicked' && e.name === 'Press me'));
    check('control.act sets text', fx.events.some((e) => e.text === 'Ada'));
    const refused = await desktop.call('control.act', { ref: by('Password').ref, action: 'set', value: 'x' }).catch((e) => e.code);
    check('control.act refuses the password field', refused === 'refused');
    const stale = await desktop.call('control.act', { ref: by('Save').ref.replace(/\w+$/, '00000000'), action: 'press' }).catch((e) => e.message);
    check('control.act rejects a stale ref', /changed/.test(stale));

    shot = await desktop.call('capture', { window: win });
    const rel = (r) => ({ x: r.x - shot.origin.x, y: r.y - shot.origin.y, w: r.w, h: r.h });
    const [hit, all] = black(shot.path, rel(by('Password').rect));
    const [other, size] = black(shot.path, rel(by('Name').rect));
    check('capture blacks out the password field only', hit === all && other < size / 2 && !shot.unchecked.length, `password ${hit}/${all}, name ${other}/${size}`);
    check('capture file is mode 0600', (fs.statSync(shot.path).mode & 0o777) === 0o600);
    fs.copyFileSync(shot.path, path.join(OUT, 'fixture.png')); // the fixture window only

    // Full-screen capture: checked, then deleted at once. The screen is private.
    const full = await desktop.call('capture', {});
    try {
      const [h2, a2] = black(full.path, { ...by('Password').rect, x: by('Password').rect.x - full.origin.x, y: by('Password').rect.y - full.origin.y });
      check('full capture masks it too', h2 === a2);
    } finally { fs.rmSync(full.path, { force: true }); }

    const at = await desktop.call('cursor.position');
    check('cursor.position answers', Number.isInteger(at.x) && Number.isInteger(at.y));

    const off = await desktop.call('input.text', { text: 'x' }).catch((e) => e.code);
    check('portal input stays off in unattended runs', off === 'unsupported');

    const reg = await desktop.call('hotkey.register', { id: 'e2e', preferred: 'Ctrl+Space' }).catch((e) => e.message);
    check('Ctrl+Space registers', reg.shortcut === 'Ctrl+Space', JSON.stringify(reg));
    if (reg.shortcut) {
      // invokeShortcut fakes a press only; a real press and release need verify-hotkey.js.
      execFileSync('busctl', ['--user', 'call', 'org.kde.kglobalaccel', '/component/nuxpilot', 'org.kde.kglobalaccel.Component', 'invokeShortcut', 's', 'e2e']);
      await sleep(300);
      check('hotkey.down reaches Node', events.down[0]?.id === 'e2e');
      await desktop.call('hotkey.unregister', { id: 'e2e' });
    }
  } catch (e) {
    check('run completed', false, e.stack);
  } finally {
    if (shot) fs.rmSync(shot.path, { force: true });
    await fx?.stop();
    desktop.close();
  }
  await sleep(500);
  const d2 = createDesktop();
  check('accessibility is back to its earlier value', await d2.a11yGet() === before);
  d2.close();
  console.log(failed ? `FAIL: ${failed} check(s)` : 'PASS: desktop');
  process.exitCode = failed ? 1 : 0;
})();
