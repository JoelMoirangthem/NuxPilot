// Real model, real KCalc: does it pick the right control, and how fast?
const { spawn } = require('child_process');
const desktop = require('./desktop'), guide = require('./guide'), providers = require('./providers'), local = require('./local');
const CASES = [
  ['press the number seven', ['Seven']], ['I want to type 9', ['Nine']], ['how do I multiply?', ['Multiply']],
  ['clear everything', ['All clear']], ['get the result', ['Equals']], ['add a decimal point', ['Decimal point']],
  ['make the number negative', ['+/−']], ['change the settings of this app', ['Settings']],
  ['how do I divide', ['Divide']], ['book a flight to Delhi', [null]],
];
(async () => {
  const was = await desktop.a11yGet(); await desktop.a11ySet(true);
  const kc = spawn('kcalc', [], { stdio: 'ignore' });
  try {
    await new Promise((r) => setTimeout(r, 5000));
    let t = Date.now(); await local.start(); console.log('model load ms', Date.now() - t);
    const list = await desktop.controls({ pid: kc.pid, title: 'KCalc' });
    console.log('controls', list.length, list.map((c) => c.name).join(', '));
    let right = 0;
    for (const [goal, want] of CASES) {
      const req = guide.request(goal, 'KCalc', list, []);
      t = Date.now();
      const r = guide.parse(await providers.complete({ provider: 'local', model: 'local' }, req.system, req.user, req.schema), list);
      const got = r && r.target ? r.target.name : null;
      const ok = want.includes(got); right += ok;
      console.log(ok ? 'ok ' : 'NO ', ((Date.now() - t) / 1000).toFixed(1) + 's', goal, '->', got);
    }
    console.log(right + '/' + CASES.length);
  } finally { kc.kill(); local.stop(); await desktop.a11ySet(was); }
})();
