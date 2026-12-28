// Installed apps from .desktop files.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const dirs = () => [process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'),
  ...(process.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':'), '/var/lib/flatpak/exports/share']
  .map((d) => path.join(d, 'applications'));

function parse(source) {
  const entry = {};
  let on = false;
  for (const line of source.split('\n')) {
    if (line.startsWith('[')) on = line.trim() === '[Desktop Entry]';
    else if (on) { const m = /^([A-Za-z]+)=(.*)$/.exec(line); if (m) entry[m[1]] = m[2].trim(); }
  }
  return entry;
}

function load(folders = dirs()) {
  const apps = new Map(); // the first folder wins, as the desktop does
  for (const dir of folders) {
    let files;
    try { files = fs.readdirSync(dir); } catch { continue; }
    for (const f of files.filter((x) => x.endsWith('.desktop'))) {
      const id = f.slice(0, -8);
      if (apps.has(id)) continue;
      let e;
      try { e = parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { continue; }
      const hidden = e.Type !== 'Application' || e.NoDisplay === 'true' || e.Hidden === 'true';
      apps.set(id, hidden ? null : { id, file: path.join(dir, f), name: e.Name || id, generic: e.GenericName || '', wmClass: e.StartupWMClass || '' });
    }
  }
  return [...apps.values()].filter(Boolean);
}

// Exact name, short id, generic name, then the last word of the generic name ("calculator").
function matching(query, apps = load()) {
  const q = String(query).toLowerCase().trim();
  const tests = [
    (a) => a.name.toLowerCase() === q,
    (a) => a.id.toLowerCase() === q || a.id.toLowerCase().split('.').pop() === q,
    (a) => a.generic.toLowerCase() === q,
    (a) => a.generic.toLowerCase().endsWith(` ${q}`),
    (a) => a.name.toLowerCase().split(' ').includes(q),
  ];
  for (const t of tests) { const hits = apps.filter(t); if (hits.length) return hits; }
  return [];
}
const find = (query, apps) => matching(query, apps)[0] || null;

// Whether a window (KWin resource class) belongs to the app.
function owns(app, win) {
  const c = String(win.app || '').toLowerCase();
  const ids = [app.id, app.id.split('.').pop(), app.wmClass, app.name].map((s) => s.toLowerCase());
  return !!c && ids.some((i) => i && (i === c || c.split('.').pop() === i));
}

module.exports = { load, find, matching, owns, parse };
