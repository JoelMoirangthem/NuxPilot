// A fake provider server speaking all three wire formats.
'use strict';
const http = require('http');
const providers = require('../../ai/providers');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ';

function events(url, piece) {
  if (url.endsWith('/messages')) return { token: { type: 'content_block_delta', delta: { type: 'text_delta', text: piece } }, end: { type: 'message_stop' } };
  if (url.includes(':streamGenerateContent')) return { token: { candidates: [{ content: { parts: [{ text: piece }] } }] }, end: { candidates: [{ finishReason: 'STOP' }] } };
  return { token: { choices: [{ delta: { content: piece } }] }, end: '[DONE]' };
}
const sse = (e) => `data: ${typeof e === 'string' ? e : JSON.stringify(e)}\r\n\r\n`;

async function fakeServer(t, { port = 0 } = {}) {
  const state = { seen: [], hang: false, cut: false, status: 200, models: ['m'], vision: false };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null;
      state.seen.push({ url: req.url, headers: req.headers, body });
      if (state.status !== 200) {
        res.writeHead(state.status);
        return res.end(`bad ${req.headers.authorization || req.headers['x-api-key']}`);
      }
      const reply = (d) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(d)); };
      if (req.url.startsWith('/v1/models') && !body) {
        return reply(req.headers['x-goog-api-key'] ? { models: state.models.map((m) => ({ name: `models/${m}` })) } : { data: state.models.map((id) => ({ id })) });
      }
      if (req.url === '/api/show') return reply({ capabilities: state.vision ? ['completion', 'vision'] : ['completion'] });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const [a, b] = [events(req.url, 'Hello'), events(req.url, ' world')];
      res.write(sse(a.token));
      if (state.hang) return;
      // Split an event across writes, as networks do.
      const second = sse(b.token);
      res.write(second.slice(0, 10));
      setImmediate(() => res.end(second.slice(10) + (state.cut ? '' : sse(a.end))));
    });
  });
  await new Promise((r, j) => server.on('error', j).listen(port, '127.0.0.1', r));
  state.url = `http://127.0.0.1:${server.address().port}/v1`;
  const bases = Object.entries(providers.PROVIDERS).map(([id, p]) => [id, p.base]);
  // Point one provider's built-in address at this server.
  state.use = (id) => { if (providers.PROVIDERS[id].base) providers.PROVIDERS[id].base = state.url; };
  t.after(() => {
    for (const [id, base] of bases) providers.PROVIDERS[id].base = base;
    server.closeAllConnections();
    server.close();
  });
  return state;
}

module.exports = { fakeServer, PNG };
