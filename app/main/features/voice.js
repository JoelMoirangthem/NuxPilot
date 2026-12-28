// Speech to text for the panel's mic button. Owned by WP V.
'use strict';
const stt = require('../../voice/stt');

exports.register = ({ handle }) => {
  let busy = false;
  handle('voice.transcribe', async (a) => {
    if (!(a.wav instanceof Uint8Array) || a.wav.length > 2e6) return { error: 'Recording too long.' };
    if (busy) return { error: 'Still working on the last request.' };
    busy = true;
    try { return { text: await stt.transcribe(Buffer.from(a.wav)) }; } finally { busy = false; }
  });
};
