'use strict';
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const net = require('net');

const DIR = path.join(os.homedir(), '.local/share/nus-linux');
const BIN = path.join(DIR, 'llama/llama-server');
const MODEL = path.join(DIR, 'qwen.gguf');
let server = null;

const installed = () => fs.existsSync(BIN) && fs.existsSync(MODEL);

const install = () => new Promise((resolve, reject) => {
  execFile(path.join(__dirname, 'setup-local.sh'), [DIR], { maxBuffer: 16e6 },
    (err, _out, stderr) => (err ? reject(new Error(stderr.trim().split('\n').pop())) : resolve()));
});

// A free port and a fresh key each run, so another program listening on a known
// port is not trusted with questions. The key goes by environment, not argv.
let endpoint = null, starting = null;

const freePort = () => new Promise((resolve, reject) => {
  const srv = net.createServer().on('error', reject);
  srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
});
const healthy = (url) => fetch(`${url}/health`).then((r) => r.ok, () => false);

async function launch() {
  const port = await freePort();
  const key = crypto.randomBytes(32).toString('hex');
  const child = spawn(BIN, ['-m', MODEL, '--host', '127.0.0.1', '--port', String(port), '--alias', 'local', '-c', '4096', '-t', '4', '--jinja'],
    { stdio: 'ignore', env: { ...process.env, LD_LIBRARY_PATH: path.dirname(BIN), LLAMA_API_KEY: key } });
  server = child;
  const gone = () => { if (server === child) { server = null; endpoint = null; } };
  child.on('exit', gone);
  child.on('error', gone);
  const root = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 120 && server === child; i++) {
    if (await healthy(root) && server === child) return (endpoint = { url: `${root}/v1`, key });
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill();
  throw new Error('The local AI server did not start.');
}

// Resolves to {url, key} of our own server.
function start() {
  if (!installed()) return Promise.reject(new Error('Local AI is not installed yet. Press "Install local AI".'));
  if (endpoint) return Promise.resolve(endpoint);
  starting ||= launch().finally(() => { starting = null; });
  return starting;
}

const stop = () => { if (server) server.kill(); server = null; endpoint = null; };

module.exports = { installed, install, start, stop };
