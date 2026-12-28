// Safety rules shared by every acceptance row (ACCEPTANCE.md, "Safety rules for every desktop test").
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');

// Window classes of the apps a row may drive.
const TARGETS = {
  kate: /(^|\.)kate$/i, kwrite: /(^|\.)kwrite$/i, dolphin: /(^|\.)dolphin$/i, kcalc: /(^|\.)kcalc$/i,
  firefox: /firefox/i, systemsettings: /systemsettings/i,
};
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nux-accept-'));

// Ours means: started with a HOME inside this run's temp folder (children inherit it).
function owned(pid) {
  try { return fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').some((v) => v.startsWith(`HOME=${root}/`)); }
  catch { return false; }
}
const ownedPids = () => fs.readdirSync('/proc').filter((p) => /^\d+$/.test(p)).map(Number).filter(owned);

// -> names of target apps that have a window this run did not open.
async function foreign(desktop, apps) {
  const windows = await desktop.windows();
  return apps.filter((a) => windows.some((w) => TARGETS[a].test(w.app || '') && !owned(w.pid)));
}

async function preflight(desktop, apps) {
  const open = await foreign(desktop, apps);
  if (open.length) throw new Error(`Preflight: you already have ${open.join(', ')} open. Close it, or choose other rows with --only. Nothing was touched.`);
}

// A throwaway HOME and XDG folders. The session's runtime folder and D-Bus stay.
function sandbox(id) {
  const home = fs.mkdtempSync(path.join(root, `${id}-`));
  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DATA_HOME: path.join(home, '.local/share'),
    XDG_CACHE_HOME: path.join(home, '.cache'), XAUTHORITY: process.env.XAUTHORITY || path.join(os.homedir(), '.Xauthority') };
  delete env.NUXPILOT_NO_PORTAL;
  for (const d of [env.XDG_CONFIG_HOME, env.XDG_DATA_HOME, env.XDG_CACHE_HOME, path.join(home, 'Downloads'), path.join(home, 'files')]) fs.mkdirSync(d, { recursive: true });
  return { home, env };
}

// Kills only processes this run started. The user's windows are never signalled.
async function killOwned() {
  for (const signal of ['SIGTERM', 'SIGKILL']) {
    for (const pid of ownedPids()) { try { process.kill(pid, signal); } catch { /* gone */ } }
    for (let i = 0; i < 30 && ownedPids().length; i++) await new Promise((r) => setTimeout(r, 100));
  }
}

module.exports = { TARGETS, root, owned, ownedPids, foreign, preflight, sandbox, killOwned };
