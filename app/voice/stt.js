'use strict';
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { APP_NAME } = require('../shared/contracts');

const DIR = path.join(os.homedir(), '.local/share/nus-linux');
const WHISPER = path.join(DIR, 'whisper/whisper-cli');
const VOICE = path.join(DIR, 'whisper.bin');
const installed = () => fs.existsSync(WHISPER) && fs.existsSync(VOICE);

// Speech to text on this computer. The recording is deleted right afterwards.
async function transcribe(wav) {
  if (!installed()) throw new Error('Voice is not installed yet. Open Settings and press Install.');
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

module.exports = { installed, transcribe };
