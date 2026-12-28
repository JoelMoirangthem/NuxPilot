'use strict';
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { LOCAL_PORT } = require('./providers');

const DIR = path.join(os.homedir(), '.local/share/nus-linux');
const BIN = path.join(DIR, 'llama/llama-server');
const MODEL = path.join(DIR, 'qwen.gguf');
let server = null;

const WHISPER = path.join(DIR, 'whisper/whisper-cli');
const VOICE = path.join(DIR, 'whisper.bin');
const voiceInstalled = () => fs.existsSync(WHISPER) && fs.existsSync(VOICE);

// Speech to text on this computer. The recording is deleted right afterwards.
async function transcribe(wav) {
  if (!voiceInstalled()) throw new Error('Voice is not installed yet. Open Settings and press Install.');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nus-voice-'));
  const file = path.join(dir, 'ask.wav');
  try {
    fs.writeFileSync(file, wav, { mode: 0o600 });
    const out = await new Promise((resolve, reject) => {
      execFile(WHISPER, ['-m', VOICE, '-f', file, '-nt', '-np', '-t', '4'],
        { timeout: 60000, env: { ...process.env, LD_LIBRARY_PATH: path.dirname(WHISPER) } },
        (err, stdout) => (err ? reject(new Error('Speech recognition failed.')) : resolve(stdout)));
    });
    return out.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

const installed = () => fs.existsSync(BIN) && fs.existsSync(MODEL);

const install = () => new Promise((resolve, reject) => {
  execFile(path.join(__dirname, 'setup-local.sh'), [DIR], { maxBuffer: 16e6 },
    (err, _out, stderr) => (err ? reject(new Error(stderr.trim().split('\n').pop())) : resolve()));
});

const healthy = () => fetch(`http://127.0.0.1:${LOCAL_PORT}/health`).then((r) => r.ok, () => false);

async function start() {
  if (!installed()) throw new Error('Local AI is not installed yet. Press "Install local AI".');
  if (!server) {
    server = spawn(BIN, ['-m', MODEL, '--host', '127.0.0.1', '--port', String(LOCAL_PORT), '--alias', 'local', '-c', '4096', '-t', '4', '--jinja'],
      { stdio: 'ignore', env: { ...process.env, LD_LIBRARY_PATH: path.dirname(BIN) } });
    server.on('exit', () => { server = null; });
    server.on('error', () => { server = null; });
  }
  for (let i = 0; i < 120; i++) {
    if (!server) break;
    if (await healthy()) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('The local AI server did not start.');
}

const stop = () => { if (server) server.kill(); };

module.exports = { voiceInstalled, transcribe, installed, install, start, stop };
