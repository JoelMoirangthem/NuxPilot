// Screen questions, marks and notes, offered to the ask handler in guide.js. Owned by WP G.
'use strict';
const screen = require('../../guide/screen');

exports.register = (ctx) => {
  ctx.screen = {
    // Before the commands: "add a note" would otherwise look like an action.
    mark(text) {
      const label = screen.noteText(text);
      if (label) return () => screen.note(ctx, label);
      return screen.isDrawing(text) ? (signal) => screen.draw(ctx, text, signal) : null;
    },
    question: (text) => (screen.isQuestion(text) ? (signal) => screen.question(ctx, text, signal) : null),
  };
};
