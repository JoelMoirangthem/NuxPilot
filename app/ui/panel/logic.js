// Pure helpers, shared by the panel, main/windows.js and the unit tests.
(function (root) {
  const api = {
    // HTTPS only, except for this computer.
    safeUrl(url) {
      try {
        const u = new URL(url);
        return u.protocol === 'https:' || (u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname));
      } catch { return false; }
    },
    // Where the panel rests: top left, top centre or top right of the work area.
    snap(x, width, area, margin = 8) {
      const spots = { left: area.x + margin, centre: area.x + Math.round((area.width - width) / 2), right: area.x + area.width - width - margin };
      const corner = Object.keys(spots).sort((a, b) => Math.abs(spots[a] - x) - Math.abs(spots[b] - x))[0];
      return { corner, x: spots[corner], y: area.y + margin };
    },
    isClear: (text) => /^\s*clear( (the )?(drawings?|marks?|screen))?[.!]?\s*$/i.test(text),
    // Esc twice within one second stops the task.
    doubleTap(ms = 1000) {
      let last = -Infinity;
      return (now) => { const hit = now - last <= ms; last = hit ? -Infinity : now; return hit; };
    },
  };
  if (typeof module === 'object') module.exports = api; else root.logic = api;
})(this);
