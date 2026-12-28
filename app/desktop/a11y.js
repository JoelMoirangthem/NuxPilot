// Turns desktop accessibility on while the app runs. The earlier value is saved
// on disk first, so a crash is repaired at the next start.
'use strict';
const fs = require('fs');
const path = require('path');

module.exports = function createA11y(desktop, file) {
  async function restore() {
    let was;
    try { ({ was } = JSON.parse(fs.readFileSync(file, 'utf8'))); }
    catch (e) { if (e.code !== 'ENOENT') fs.rmSync(file, { force: true }); return; }
    await desktop.a11ySet(!!was);
    fs.rmSync(file, { force: true });
  }
  async function enable() {
    await restore(); // left over from a crash
    if (await desktop.a11yGet()) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ was: false }), { mode: 0o600 });
    await desktop.a11ySet(true);
  }
  return { enable, restore };
};
