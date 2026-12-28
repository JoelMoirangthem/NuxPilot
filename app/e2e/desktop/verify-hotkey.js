// Needs you: registers Ctrl+Space for 30 s and prints press and release.
'use strict';
const createDesktop = require('../../desktop/client');

(async () => {
  const desktop = createDesktop();
  let down = 0, up = 0, t = 0;
  desktop.on('hotkey.down', () => { down++; t = Date.now(); console.log('down'); });
  desktop.on('hotkey.up', () => { up++; console.log(`up after ${Date.now() - t} ms`); });
  const done = () => {
    console.log(down && up ? 'PASS: press and release both arrive' : `FAIL: ${down} press, ${up} release`);
    process.exitCode = down && up ? 0 : 1;
    desktop.close(); // also removes the shortcut
  };
  await desktop.call('hotkey.register', { id: 'verify', preferred: 'Ctrl+Space' });
  console.log('Hold Ctrl+Space for two seconds, then let go. Try it twice. (30 s, Ctrl+C to stop)');
  const timer = setTimeout(done, 30000);
  process.on('SIGINT', () => { clearTimeout(timer); done(); });
})().catch((e) => { console.error(e.message); process.exit(1); });
