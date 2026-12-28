// What needs the person's Yes. Adapted from NŪS companion/src/hands/consent.js (Apache-2.0,
// Pranav Desu; see ../THIRD-PARTY.md). Modified: Linux keys and controls, generic confirm
// buttons, one pending card answered only from the panel.
'use strict';

const RISKY_LABEL = /\b(buy|purchase|pay|checkout|check out|place order|order now|confirm order|send|submit|delete|remove|discard|erase|trash|transfer|subscribe|sign out|log out|logout|book|publish|post|share|merge|deploy|uninstall|reset|format|empty|clear all|apply|save changes|turn in|hand in|overwrite|replace|shut ?down|restart|quit)\b/i;
const SAFE_LABEL = /\b(apply (filters?|changes?|settings?)|sort|filter|search|cancel|close|back|next|previous|open|view|show|details?|more|less|expand|collapse|refresh|reload|home|help)\b/i;
const HARD = /\b(send|submit|buy|pay|delete|post|publish)\b/i;
const CONFIRM_LABEL = /^&?(ok|okay|yes|confirm|continue|proceed|accept|do it)$/i;
const RISKY_KEYS = /^(?:(?:ctrl|shift)\+)*(?:delete)$|^ctrl\+(?:shift\+)?(?:enter|return|q|d)$|^alt\+f4$/i;
const ACTIVATE_KEYS = /^(?:enter|return|space)$/i;
const MESSAGE_FIELD = /\b(message|chat|reply|comment|compose|email|mail|to:|subject|post|tweet|status|discord|slack|teams|whatsapp|messenger|telegram|signal)\b/i;

function riskyLabel(text) {
  const t = String(text || '').replace(/[&_]/g, '');
  if (!t.trim()) return false;
  if (SAFE_LABEL.test(t) && !HARD.test(t)) return false;
  return RISKY_LABEL.test(t);
}

// action = {action, text?, key?}; seen = {control?, window, controls, screen}. -> reason or null.
function needed(action, { control, window = {}, controls = [], screen = '' } = {}) {
  const title = window.title || '';
  if (action.action === 'click') {
    if (riskyLabel(control?.name)) return 'This may delete, send, pay or submit something.';
    if (CONFIRM_LABEL.test(control?.name || '') && (riskyLabel(title) || riskyLabel(screen))) return 'This confirms something that may not be undoable.';
  }
  if (action.action === 'key') {
    const key = String(action.key).replace(/\s+/g, '');
    if (RISKY_KEYS.test(key)) return 'That key may send, delete or close something.';
    if (ACTIVATE_KEYS.test(key) && (MESSAGE_FIELD.test(title) || controls.some((c) => riskyLabel(c.name)))) return 'That key may send or confirm something.';
  }
  if (action.action === 'type' && /[\n\r]/.test(action.text) && MESSAGE_FIELD.test(`${control?.name || ''} ${title}`)) return 'This types and sends a message.';
  return null;
}

// One card at a time. Anything but an explicit yes from the panel is a no.
function createConsent(emit, ms = 120000) {
  let pending = null, next = 0;
  const settle = (yes) => { const p = pending; pending = null; p?.done(yes); };
  return {
    ask(card, signal) {
      settle(false);
      return new Promise((resolve) => {
        if (signal?.aborted) return resolve(false);
        const id = `consent-${++next}`;
        const onAbort = () => settle(false);
        const timer = setTimeout(onAbort, ms);
        signal?.addEventListener('abort', onAbort, { once: true });
        pending = { id, done: (yes) => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); resolve(yes); } };
        emit('consent', { id, ...card });
      });
    },
    answer(id, yes) {
      if (!pending || pending.id !== id) return false;
      settle(yes === true);
      return true;
    },
    cancel: () => settle(false),
  };
}

module.exports = { riskyLabel, needed, createConsent };
