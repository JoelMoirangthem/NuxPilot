// Acceptance run: node e2e/accept/run.js [--only C1,K1] [--portal] [--list]
// Reads the matrix from ACCEPTANCE.md; evidence goes to e2e/out/accept/ (git-ignored).
'use strict';
const fs = require('fs'), path = require('path');
const createDesktop = require('../../desktop/client');
const safety = require('./safety');
const rows = require('./rows');
const { createHarness, OUT } = require('./harness');

const matrix = () => fs.readFileSync(path.join(__dirname, '../../../ACCEPTANCE.md'), 'utf8').split('\n')
  .map((l) => l.split('|').map((c) => c.trim())).filter((c) => /^[A-Z]\d+$/.test(c[1] || ''))
  .map((c) => ({ id: c[1], phrase: c[2], status: c[c.length - 3] }));

async function main(argv) {
  const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1].split(',') : null;
  const portal = argv.includes('--portal');
  const chosen = matrix().filter((r) => !only || only.includes(r.id));
  if (!chosen.length) throw new Error('No such rows.');
  const built = (r) => r.status !== 'M';
  if (argv.includes('--list')) {
    for (const r of chosen) console.log(`${r.id} ${!built(r) ? 'MISSING' : rows[r.id] ? `check [${rows[r.id].apps.join(' ')}]` : 'NO CHECK'} ${r.phrase}`);
    return 0;
  }
  const runnable = chosen.filter((r) => built(r) && rows[r.id]);
  const desktop = createDesktop();
  const results = [];
  const add = (id, result, detail, evidence = []) => { results.push({ id, result, detail, evidence }); console.log(`${result} ${id}${detail ? ` - ${detail}` : ''}`); };
  let before, stopped = false;
  process.on('SIGINT', () => { stopped = true; safety.killOwned(); });
  try {
    await safety.preflight(desktop, [...new Set(runnable.flatMap((r) => rows[r.id].apps))]);
    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(OUT, { recursive: true });
    before = await desktop.a11yGet();
    await desktop.a11ySet(true); // so that target apps start with accessibility on
    for (const r of chosen) {
      if (!built(r)) { add(r.id, 'MISSING', 'not built'); continue; }
      if (!rows[r.id]) { add(r.id, 'FAIL', 'no check written'); continue; }
      if (stopped) { add(r.id, 'SKIP', 'run stopped'); continue; }
      let t;
      try {
        await safety.preflight(desktop, rows[r.id].apps); // the user may have opened one meanwhile
        await desktop.a11ySet(true); // the previous app restores it on quit
        t = createHarness({ id: r.id, desktop, portal });
        await rows[r.id].run(t);
        add(r.id, 'PASS', '', t.evidence);
      } catch (e) {
        add(r.id, e.skip ? 'SKIP' : 'FAIL', e.message.split('\n')[0], t?.evidence);
      } finally { await t?.close().catch((e) => console.log(`cleanup ${r.id}: ${e.message}`)); }
    }
  } finally {
    await safety.killOwned();
    if (before !== undefined) await desktop.a11ySet(before).catch((e) => console.log(`accessibility was ${before}; restoring failed: ${e.message}`));
    desktop.close();
    fs.rmSync(safety.root, { recursive: true, force: true });
  }
  const count = (k) => results.filter((r) => r.result === k).length;
  const summary = ['PASS', 'FAIL', 'SKIP', 'MISSING'].map((k) => `${k} ${count(k)}`).join(', ');
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(results, null, 2));
  fs.writeFileSync(path.join(OUT, 'report.txt'), results.map((r) => [`${r.result} ${r.id}${r.detail ? ` - ${r.detail}` : ''}`, ...r.evidence.map((e) => `    ${e}`)].join('\n')).join('\n') + `\n${summary}\n`);
  console.log(`${summary}\nEvidence: ${OUT}`);
  return count('FAIL') ? 1 : 0;
}

main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { console.error(e.message); fs.rmSync(safety.root, { recursive: true, force: true }); process.exitCode = 2; });
