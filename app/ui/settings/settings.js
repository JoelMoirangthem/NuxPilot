/* global $, call, view, logic */
let current;
function fill(select, items, value) {
  select.replaceChildren(...items.map(([v, label]) => new Option(label, v)));
  select.value = value;
}
function render(s) {
  if (!s.providers) return;
  current = s;
  if ($('provider').options.length === 0) fill($('provider'), s.providers.map((p) => [p.id, p.name]), s.provider);
  $('provider').value = s.provider;
  const p = s.providers.find((x) => x.id === s.provider);
  $('current').textContent = s.provider === 'local' ? 'Local' : p.name + (s.model ? ' / ' + s.model : '');
  $('url').hidden = $('urllabel').hidden = s.provider !== 'custom';
  $('url').value = s.url;
  $('keypage').hidden = !p.needsKey || s.provider === 'custom';
  $('key').placeholder = s.hasKey ? 'Key saved (leave empty to keep it)' : 'Paste your API key';
  $('install').hidden = s.voiceInstalled && (s.provider !== 'local' || s.localInstalled);
  const list = s.models || (s.model ? [s.model] : []);
  $('model').hidden = $('modellabel').hidden = s.provider === 'local' || !list.length;
  fill($('model'), [['', 'Choose a model'], ...list.map((m) => [m, m])], s.model);
  $('note').textContent = s.provider === 'local'
    ? 'Runs on this computer. Nothing is sent over the internet.'
    : 'Your question, the window title and its button names are sent to this provider.'
      + (s.secure || !p.needsKey ? '' : ' No wallet found, so the key is kept only until you quit.');
}
const fields = () => ({ provider: $('provider').value, key: $('key').value.trim(), url: $('url').value.trim() });
const say = (text) => { $('result').textContent = text; };
const connectLabel = (name) => { $('connect').textContent = name ? `Send key to ${name} and connect` : 'Connect'; };

// The prefix only suggests a provider. Nothing is sent until Connect is pressed.
let agreed = false;
$('key').oninput = async () => {
  agreed = false;
  const key = $('key').value;
  const guess = key ? await call('connect.suggest', { key }) : {};
  if (key !== $('key').value) return;
  const custom = $('provider').value === 'custom';
  if (guess.provider && !custom && guess.provider !== $('provider').value) {
    render(await call('settings.save', { provider: guess.provider, url: $('url').value }));
  }
  const name = current?.providers.find((p) => p.id === $('provider').value)?.name;
  $('detected').hidden = !key;
  $('detected').textContent = guess.provider && !custom ? `This looks like a key for ${guess.name}. Check before connecting.` : 'Choose the provider this key belongs to.';
  connectLabel(key && name);
};
$('provider').onchange = async () => {
  $('key').value = ''; $('detected').hidden = true; say(''); connectLabel(); agreed = false;
  render(await call('settings.save', { provider: $('provider').value, url: $('url').value }));
};
// The person's own choice is kept even if the test fails; the test only reports.
$('model').onchange = async () => {
  const r = await call('settings.save', { ...fields(), model: $('model').value });
  if (r.error) return say(r.error);
  render({ ...r, models: current.models });
  const t = await busyButtons('Testing…', () => call('connect.test', { provider: r.provider, url: r.url }));
  if (t.ok) say(`Connected in ${t.ms} ms.${t.vision === false ? ' This model cannot see screenshots.' : ''}`);
};
$('keypage').onclick = () => call('connect.keypage', { provider: $('provider').value });

async function busyButtons(label, fn) {
  const buttons = [$('connect'), $('install')];
  buttons.forEach((b) => { b.disabled = true; });
  say(label);
  const r = await fn();
  buttons.forEach((b) => { b.disabled = false; });
  if (r.error) say(r.error);
  return r;
}
// Main lists the models, picks one, tries it and saves only if that works.
async function connect(f) {
  if (f.provider === 'custom' && !logic.safeUrl(f.url)) return say('Use an https:// address. Plain http:// works only for this computer.');
  const r = await busyButtons('Connecting…', () => call('connect.models', f));
  if (r.confirm) {
    agreed = true;
    const name = current.providers.find((p) => p.id === f.provider)?.name;
    $('connect').textContent = `Send it to ${name} anyway`;
    return;
  }
  if (!r.providers) return;
  // A failed test saves nothing, so keep showing the provider that was tried.
  if (r.error) return render({ ...r, provider: f.provider, url: f.url, model: '' });
  $('key').value = ''; $('detected').hidden = true; connectLabel(); agreed = false;
  render(r);
  say(r.test?.ok ? `Connected in ${r.test.ms} ms.${r.test.vision === false && r.provider !== 'local' ? ' This model cannot see screenshots.' : ''}` : 'Connected.');
}
$('connect').onclick = () => connect({ ...fields(), ...(agreed && { confirmed: true }) });

// Things already on this computer. Each button says what pressing it will do.
async function detect() {
  const d = await call('connect.detect');
  const offer = (label, f) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.onclick = () => connect(f);
    return b;
  };
  const name = (id) => current?.providers.find((p) => p.id === id)?.name || id;
  $('sources').replaceChildren(...[
    d.ollama?.running && offer('Use Ollama on this computer', { provider: 'ollama' }),
    d.local?.installed && offer('Use the installed local AI', { provider: 'local' }),
    ...(d.env || []).map((e) => offer(`Send ${e.name} to ${name(e.provider)} and connect`, { provider: e.provider, fromEnv: e.name, confirmed: true })),
  ].filter(Boolean));
}
$('install').onclick = async () => {
  const r = await busyButtons('Downloading. This can take several minutes…', () => call('connect.install'));
  if (!r.error) { render(r); say('Installed.'); }
};

// Preferences go to the main process when it can take them, and stay in this page's storage otherwise.
const prefs = { instructions: '', speed: 'balanced', ...JSON.parse(localStorage.getItem('prefs') || '{}') };
function savePrefs() {
  localStorage.setItem('prefs', JSON.stringify(prefs));
  call('settings.prefs.save', prefs);
}
function showPrefs() {
  $('instructions').value = prefs.instructions;
  for (const r of document.querySelectorAll('input[name=speed]')) r.checked = r.value === prefs.speed;
}
$('instructions').onchange = () => { prefs.instructions = $('instructions').value; savePrefs(); };
$('speed').onchange = (e) => { prefs.speed = e.target.value; savePrefs(); };
call('settings.prefs').then((r) => { if (!r.error) Object.assign(prefs, r); showPrefs(); });

function showShortcut(i) {
  if (!i.shortcut) return;
  $('shortcut').value = i.shortcut;
  $('shortcutnote').textContent = i.registered
    ? 'On Wayland it may work only while an X11 window has focus. The tray and taskbar always work.'
    : 'This shortcut could not be registered. Use the tray or taskbar, or try another.';
}
$('saveshortcut').onclick = async () => {
  const r = await call('window.shortcut', { shortcut: $('shortcut').value.trim() });
  if (r.error) $('shortcutnote').textContent = r.error; else showShortcut(r);
};
call('window.info').then(showShortcut);

let armed;
$('reset').onclick = async () => {
  if (!armed) {
    $('reset').textContent = 'Press again to erase memory';
    armed = setTimeout(() => { armed = null; $('reset').textContent = 'Reset memory'; }, 4000);
    return;
  }
  clearTimeout(armed); armed = null;
  $('reset').textContent = 'Reset memory';
  const r = await call('history.clear');
  $('resetnote').textContent = r.missing ? 'Nothing is stored yet, so there is nothing to erase.' : r.error || 'Memory erased.';
};

$('gear').onclick = () => {
  const open = $('settings').hidden;
  view(open ? 'settings' : 'home');
  if (open) detect();
};
$('back').onclick = () => view('home');

call('settings.get').then((s) => {
  render(s);
  if (s.providers && localStorage.getItem('onboarded') && (s.provider === 'local' ? !s.localInstalled : !s.model)) { view('settings'); detect(); }
});
