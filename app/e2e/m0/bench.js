// Real model, real KCalc: does it pick the right control, and how fast?
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const createDesktop = require('../../desktop/client'), createA11y = require('../../desktop/a11y');
const createAI = require('../../ai'), local = require('../../ai/local'), pointing = require('../../guide/pointing');
const { fakes } = require('../../shared/contracts');
const CASES = [
  ['press the number seven', ['Seven']], ['I want to type 9', ['Nine']], ['how do I multiply?', ['Multiply']],
  ['clear everything', ['All clear']], ['get the result', ['Equals']], ['add a decimal point', ['Decimal point']],
  ['make the number negative', ['+/−']], ['change the settings of this app', ['Settings']],
  ['how do I divide', ['Divide']], ['book a flight to Delhi', [null]],
];
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nus-bench-'));
  const desktop = createDesktop(), a11y = createA11y(desktop, path.join(dir, 'a11y.json')), ai = createAI(fakes.settings());
  let kc;
  try {
    await a11y.enable();
    kc = spawn('kcalc', [], { stdio: 'ignore' });
    await new Promise((r) => setTimeout(r, 5000));
    let t = Date.now(); await local.start(); console.log('model load ms', Date.now() - t);
    const win = (await desktop.windows()).find((w) => w.pid === kc.pid);
    const list = await desktop.controls(win);
    console.log('controls', list.length);
    let right = 0;
    for (const [goal, want] of CASES) {
      const req = pointing.request(goal, 'KCalc', list, []);
      t = Date.now();
      const r = pointing.parse(await ai.stream({ system: req.system, turns: [{ role: 'user', content: req.user }], schema: req.schema }), list);
      const got = r && r.target ? r.target.name : null;
      const ok = want.includes(got); right += ok;
      console.log(ok ? 'ok ' : 'NO ', ((Date.now() - t) / 1000).toFixed(1) + 's', goal, '->', got);
    }
    console.log(right >= 7 ? 'PASS' : 'FAIL', right + '/' + CASES.length);
    process.exitCode = right >= 7 ? 0 : 1;
  } finally {
    kc?.kill(); local.stop(); await a11y.restore(); desktop.close(); fs.rmSync(dir, { recursive: true, force: true });
  }
})();
