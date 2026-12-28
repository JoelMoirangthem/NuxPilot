/* global logic */
const $ = (id) => document.getElementById(id);
// Channels that do not exist yet reject; callers get {missing:true} and carry on.
const call = async (channel, arg) => {
  try { return (await window.app.invoke(channel, arg)) || {}; }
  catch (e) {
    return /No handler registered/.test(e.message) ? { missing: true, error: 'This is not available yet.' } : { error: e.message };
  }
};

const STATES = {
  idle: ['●', 'Ready'], listening: ['🎙', 'Listening'], looking: ['👁', 'Looking'],
  thinking: ['✦', 'Thinking'], acting: ['➤', 'Acting'], waiting: ['✋', 'Waiting for your yes'],
  paused: ['⏸', 'Paused while you use the mouse'],
};
function setState(name, detail) {
  const [icon, word] = STATES[name] || STATES.idle;
  $('status').dataset.state = STATES[name] ? name : 'idle';
  $('statusicon').textContent = icon;
  $('statusword').textContent = detail ? `${word} (${detail})` : word;
  if (name !== 'listening') $('level').hidden = true;
}
function view(name) {
  for (const id of ['home', 'settings', 'setup']) $(id).hidden = id !== name;
  $('gear').setAttribute('aria-expanded', String(name === 'settings'));
  scrollTo(0, 0);
}

let busy = false, queued = '', steps = 0, streamed = false, generation = 0;
const showQueued = () => {
  $('queued').hidden = !queued;
  $('queued').textContent = queued && `Next up: ${queued}`;
};

async function run(channel, arg) {
  if (busy) return;
  const mine = ++generation;
  busy = true; streamed = false;
  $('next').disabled = $('act').disabled = true;
  $('card').hidden = false;
  $('answer').textContent = '';
  setState('looking');
  const r = await call(channel, arg);
  if (mine !== generation) return; // stopped meanwhile
  busy = false;
  $('next').disabled = $('act').disabled = false;
  setState('idle');
  if (r.error) $('answer').textContent = r.error;
  else if (r.answer) $('answer').textContent = r.answer;
  else if (r.instruction) { $('answer').textContent = r.instruction; $('steplabel').textContent = `Step ${++steps}`; }
  $('card').hidden = !!r.answer || (!!r.error && !steps); // an answer is not a step
  if (queued) { const text = queued; queued = ''; showQueued(); ask(text); }
}

// A new instruction while a task runs is kept and sent when the current step ends.
async function ask(text) {
  text = text.trim();
  if (!text) return;
  view('home');
  $('goal').value = text;
  if (logic.isClear(text)) { await call('window.clearMarks'); $('goal').value = ''; return; }
  if (busy) {
    const r = await call('task.instruct', { text });
    if (r.missing) queued = text;
    showQueued();
    return;
  }
  steps = 0;
  run('ask', { text });
}

async function stopTask() {
  generation++;
  busy = false; queued = ''; steps = 0;
  showQueued();
  stopRecording(true);
  $('card').hidden = $('consent').hidden = true;
  $('next').disabled = $('act').disabled = false;
  $('answer').textContent = '';
  setState('idle');
  await call('cancel');
}

$('askform').onsubmit = (e) => { e.preventDefault(); ask($('goal').value); };
$('next').onclick = () => run('next');
$('act').onclick = () => run('act');
$('stop').onclick = stopTask;
$('clearmarks').onclick = () => call('window.clearMarks');
$('min').onclick = () => call('window.minimise');

const escTwice = logic.doubleTap();
// From this window, or from the global shortcut while a task runs.
function escape() {
  if (!$('consent').hidden) answerConsent(false);
  if (escTwice(performance.now())) stopTask();
}
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') escape();
  else if (e.altKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp'].includes(e.key)) {
    e.preventDefault();
    call('window.corner', { corner: { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'centre' }[e.key] });
  }
});

// Consent: nothing is focused by default and Enter never approves.
let pending, shownAt = 0;
function showConsent(c) {
  pending = c.id;
  shownAt = performance.now();
  view('home');
  $('caction').textContent = c.action || 'Unknown action';
  $('ctarget').textContent = c.target || 'Unknown';
  $('capp').textContent = c.app || 'Unknown';
  $('consent').hidden = false;
  $('caction').scrollTop = 0;
  setState('waiting');
  call('window.show');
  $('consent').focus();
}
async function answerConsent(yes) {
  if ($('consent').hidden) return;
  // A click already on its way when the card appeared is not a yes.
  if (yes && performance.now() - shownAt < 600) return;
  $('consent').hidden = true;
  setState(busy ? 'acting' : 'idle');
  const r = await call('confirm', { id: pending, yes });
  if (r.error) $('answer').textContent = r.error;
}
$('yes').onclick = () => answerConsent(true);
$('no').onclick = () => answerConsent(false);
$('yes').onkeydown = (e) => { if (e.key === 'Enter') e.preventDefault(); };

// Voice. Press once to record, again to stop. Stops by itself after 15 seconds.
let recorder, muted = localStorage.getItem('muted') === '1', discard = false, starting = false;
function showMute() {
  $('mute').setAttribute('aria-pressed', String(muted));
  $('mute').firstChild.textContent = muted ? '🔇' : '🔊';
  $('mute').title = muted ? 'Unmute microphone' : 'Mute microphone';
  $('mic').disabled = muted;
}
$('mute').onclick = () => {
  muted = !muted;
  localStorage.setItem('muted', muted ? '1' : '0');
  if (muted) stopRecording(true);
  showMute();
  call('voice.mute', { muted });
};
showMute();

function stopRecording(throwAway) {
  if (throwAway) starting = false;
  if (!recorder) return;
  discard = throwAway;
  recorder.stop();
}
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
  if (recorder) { stopRecording(false); return; }
  if (muted || starting) return;
  starting = true;
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { starting = false; $('answer').textContent = 'I could not open the microphone.'; return; }
  // Muted or stopped while the microphone was opening.
  if (!starting || muted) { stream.getTracks().forEach((t) => t.stop()); return; }
  starting = false; discard = false;
  const chunks = [];
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => chunks.push(e.data);
  const meter = new AudioContext(), analyser = meter.createAnalyser();
  meter.createMediaStreamSource(stream).connect(analyser);
  const samples = new Uint8Array(analyser.fftSize);
  const tick = setInterval(() => {
    analyser.getByteTimeDomainData(samples);
    $('level').value = Math.min(1, Math.max(...samples.map((s) => Math.abs(s - 128))) / 64);
  }, 100);
  const limit = setTimeout(() => stopRecording(false), 15000);
  const micButton = (on) => {
    $('mic').setAttribute('aria-pressed', String(on));
    $('micicon').textContent = on ? '⏹' : '🎤';
  };
  recorder.onstop = async () => {
    clearTimeout(limit); clearInterval(tick); meter.close();
    stream.getTracks().forEach((t) => t.stop());
    recorder = null;
    micButton(false);
    $('partial').hidden = true;
    setState(busy ? 'thinking' : 'idle');
    if (discard) return;
    const mine = generation;
    const r = await call('voice.transcribe', { wav: await toWav(new Blob(chunks)) });
    if (mine !== generation) return;
    if (r.text) ask(r.text);
    else $('answer').textContent = r.error || 'I did not hear anything.';
  };
  recorder.start();
  micButton(true);
  setState('listening');
  $('level').hidden = false;
};

const on = window.app.on;
on('ask', (text) => ask(String(text)));
on('state', (s) => setState(s?.state ?? s, s?.detail));
on('token', (t) => {
  if (!busy) return;
  if (!streamed) { streamed = true; $('answer').textContent = ''; setState('thinking'); }
  $('answer').textContent += t?.text ?? t;
  $('answer').scrollTop = $('answer').scrollHeight;
});
on('step', (s) => {
  view('home');
  $('card').hidden = false;
  if (s?.instruction) $('answer').textContent = s.instruction;
  steps = s?.n || steps + 1;
  $('steplabel').textContent = `Step ${steps}`;
});
on('consent', showConsent);
on('escape', escape);
on('error', (e) => { $('answer').textContent = e?.message ?? String(e); setState('idle'); });
on('voice:level', (v) => { $('level').hidden = false; $('level').value = v?.level ?? v; });
on('voice:partial', (v) => { $('partial').hidden = false; $('partial').textContent = v?.text ?? v; });

call('window.info').then((i) => { if (i.name) $('name').textContent = i.name; });
new ResizeObserver(() => call('window.resize', { height: Math.ceil($('app').getBoundingClientRect().height) })).observe($('app'));
