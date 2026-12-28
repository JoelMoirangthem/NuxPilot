'use strict';
const fs = require('fs');
const path = require('path');

// Loads every file in features/. One broken feature must not stop the others.
module.exports = function loadFeatures(dir, ctx) {
  const loaded = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort()) {
    try { require(path.join(dir, file)).register(ctx); loaded.push(file.slice(0, -3)); }
    catch (e) { ctx.log('feature failed', file, e.message); }
  }
  return loaded;
};
