const $ = (id) => document.getElementById(id);
let state;

function fill(select, items, value) {
  select.replaceChildren(...items.map(([v, label]) => new Option(label, v)));
  select.value = value;
}
function render(s) {
  state = s;
  if ($('provider').options.length === 0) fill($('provider'), s.providers.map((p) => [p.id, p.name]), s.provider);
  const p = s.providers.find((x) => x.id === s.provider);
  $('current').textContent = p.name + (s.model && s.provider !== 'local' ? ' / ' + s.model : '');
  $('url').hidden = s.provider !== 'custom';
  $('url').value = s.url;
  $('key').hidden = !p.needsKey;
  $('keypage').hidden = !p.needsKey || s.provider === 'custom';
  $('key').placeholder = s.hasKey ? 'Key saved (leave empty to keep it)' : 'Paste your API key';
  $('install').hidden = s.voiceInstalled && (s.provider !== 'local' || s.localInstalled);
  const list = s.models || (s.model ? [s.model] : []);
  $('model').hidden = s.provider === 'local' || !list.length;
  fill($('model'), [['', 'Choose a model'], ...list.map((m) => [m, m])], s.model);
  $('note').textContent = s.provider === 'local'
    ? 'Runs on this computer. Nothing is sent over the internet.'
    : 'Your question, the window title and its button names are sent to this provider.'
      + (s.secure || !p.needsKey ? '' : ' No wallet found, so the key is kept only until you quit.');
}
async function run(button, label, fn) {
  const buttons = document.querySelectorAll('button');
  buttons.forEach((b) => { b.disabled = true; });
  $('answer').textContent = label;
  const r = await fn();
  buttons.forEach((b) => { b.disabled = false; });
  $('answer').textContent = r.error || r.instruction || '';
  return r;
}
const fields = () => ({ provider: $('provider').value, key: $('key').value.trim(), url: $('url').value.trim() });

$('askform').onsubmit = (e) => { e.preventDefault(); run(e, 'Looking...', () => window.app.invoke('ask', { text: $('goal').value })); };
$('next').onclick = () => run($('next'), 'Looking...', () => window.app.invoke('next'));
$('stop').onclick = async () => { await window.app.invoke('cancel'); $('answer').textContent = ''; };
$('provider').onchange = async () => { $('key').value = ''; render(await window.app.invoke('settings.save', { provider: $('provider').value, url: $('url').value })); };
$('model').onchange = async () => render({ ...await window.app.invoke('settings.save', { ...fields(), model: $('model').value }), models: state.models });
$('keypage').onclick = () => window.app.invoke('connect.keypage', { provider: $('provider').value });
$('connect').onclick = async () => {
  const r = await run($('connect'), 'Connecting...', () => window.app.invoke('connect.models', fields()));
  if (!r.error) { $('key').value = ''; render(r); $('answer').textContent = r.provider === 'local' || r.model ? 'Connected.' : 'Connected. Now choose a model.'; }
};
$('install').onclick = async () => {
  const r = await run($('install'), 'Downloading. This can take several minutes...', () => window.app.invoke('connect.install'));
  if (!r.error) { render(r); $('answer').textContent = 'Installed.'; }
};
// Press once to record, again to stop. Stops by itself after 15 seconds.
let recorder;
async function toWav(blob) {
  const ctx = new AudioContext();
  const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
  await ctx.close();
  const off = new OfflineAudioContext(1, Math.ceil(audio.duration * 16000), 16000);
  const src = off.createBufferSource();
  src.buffer = audio; src.connect(off.destination); src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const v = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const text = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); text(8, 'WAVEfmt ');
  [[16, 16, 4], [20, 1, 2], [22, 1, 2], [24, 16000, 4], [28, 32000, 4], [32, 2, 2], [34, 16, 2]]
    .forEach(([at, n, size]) => (size === 4 ? v.setUint32(at, n, true) : v.setUint16(at, n, true)));
  text(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  pcm.forEach((s, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  return new Uint8Array(v.buffer);
}
$('mic').onclick = async () => {
  if (recorder) { recorder.stop(); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { $('answer').textContent = 'I could not open the microphone.'; return; }
  const chunks = [];
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => chunks.push(e.data);
  const limit = setTimeout(() => recorder?.stop(), 15000);
  recorder.onstop = async () => {
    clearTimeout(limit);
    stream.getTracks().forEach((t) => t.stop());
    recorder = null;
    $('mic').textContent = '🎤 Speak';
    const wav = await toWav(new Blob(chunks));
    const r = await run($('mic'), 'Listening...', () => window.app.invoke('voice.transcribe', { wav }));
    if (r.text) { $('goal').value = r.text; $('askform').requestSubmit(); }
    else if (!r.error) $('answer').textContent = 'I did not hear anything.';
  };
  recorder.start();
  $('mic').textContent = '⏹ Stop';
  $('answer').textContent = 'Speak now...';
};
window.app.invoke('settings.get').then((s) => { render(s); if (s.provider === 'local' ? !s.localInstalled : !s.model) $('settings').open = true; });
window.app.on('ask', (goal) => { $('goal').value = goal; $('askform').requestSubmit(); });
