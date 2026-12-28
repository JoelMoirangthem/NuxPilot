// What needs the person's Yes. Adapted from NŪS companion/src/hands/consent.js (Apache-2.0,
// Pranav Desu; see ../THIRD-PARTY.md). Modified: Linux keys and controls, generic confirm
// buttons, one pending card answered only from the panel.
'use strict';

const RISKY_LABEL = /\b(buy|purchase|pay|checkout|check out|place order|order now|confirm order|send|submit|delete|remove|discard|erase|trash|transfer|subscribe|sign out|log out|logout|book|publish|post|share|merge|deploy|exit|uninstall|reset|format|empty|clear all|apply|save changes|turn in|hand in|overwrite|replace|shut ?down|restart|quit)\b/i;
const SAFE_LABEL = /\b(apply (filters?|changes?|settings?)|sort|filter|search|cancel|close|back|next|previous|open|view|show|details?|more|less|expand|collapse|refresh|reload|home|help)\b/i;
const HARD = /\b(send|submit|buy|pay|delete|post|publish)\b/i;
const CLOSE_LABEL = /^(close( (tab|window|all|document|file|app))?|quit|exit)\b/i;
// Ask by default: only what is listed here runs without the person's Yes. The whole label must match.
const SAFE_CLICK = /^(next|previous|back|forward|cancel|search|find|home|help|refresh|reload|more|less|expand|collapse|menu|(show|view|hide)( (details|more|less|all))?|details|zoom (in|out)|[0-9]|zero|one|two|three|four|five|six|seven|eight|nine)$/i;
const CALCULATOR = /^(add|subtract|multiply|divide|equals|all clear|clear|decimal point)$/i; // only inside KCalc
const SAFE_ROLES = /^(page tab|menu|entry|text|combo box)$/i; // clicking these only shows or focuses
const EDITABLE = /^(entry|text|document.*|editbar|combo box|spin button|autocomplete)$/i;
const SAFE_KEYS = /^(up|down|left|right|pageup|pagedown|home|end|tab|shift\+tab|escape|ctrl\+(tab|shift\+tab|c|a|f|t|home|end)|alt\+(left|right))$/i;
const USER_KEYS = /^(ctrl\+(s|v|x|z|shift\+z)|f5)$/i; // fine when the person named them, not when a model chose them
const TERMINAL = /konsole|yakuake|xterm|terminal|terminator|kitty|alacritty|wezterm|tilix|ghostty|urxvt|guake|krunner|rofi|wofi|ulauncher|(^|[.\s])foot(\s|$)/i;
const isTerminal = (window = {}) => TERMINAL.test(`${window.app || ''} ${window.title || ''}`);

function riskyLabel(text) {
  const t = String(text || '').replace(/[&_]/g, '');
  if (!t.trim()) return false;
  if (SAFE_LABEL.test(t) && !HARD.test(t)) return false;
  return RISKY_LABEL.test(t);
}

// action = {action, text?, key?}; seen = {control?, window, user?}. user: the person named this action
// themselves (no model chose it). -> why it needs a Yes, or null when it is on the safe list.
function needed(action, { control, window = {}, user = false } = {}) {
  const label = String(control?.name || '').replace(/[&_]/g, '').trim();
  const role = control?.role || '';
  const terminal = isTerminal(window);
  const unsure = 'I cannot tell that this is harmless.';
  const risky = () => (CLOSE_LABEL.test(label) ? 'This closes something; unsaved work could be lost.'
    : riskyLabel(label) ? 'This may delete, send, pay or submit something.' : null);
  switch (action.action) {
    case 'click':
    case 'double_click': {
      if (terminal) return 'This is a terminal or launcher, where a click can run a command.';
      if (risky()) return risky();
      if (action.action === 'double_click') return user ? null : 'A double click can open or run a file.';
      if (SAFE_CLICK.test(label) || SAFE_ROLES.test(role) || (/kcalc/i.test(window.app || '') && CALCULATOR.test(label))) return null;
      return unsure;
    }
    case 'right_click':
    case 'scroll':
      return null;
    case 'drag':
      // Scroll and split panes are containers: a drag from their middle can move a file.
      return /^(slider|scroll ?bar)$/i.test(role) ? null : 'Dragging can move files or content.';
    case 'key': {
      const key = String(action.key).replace(/\s+/g, '');
      if (terminal) return 'This is a terminal or launcher, where keys can run commands.';
      if (SAFE_KEYS.test(key) || (user && USER_KEYS.test(key))) return null;
      return 'That key may send, confirm, delete or close something.';
    }
    case 'type':
      if (terminal) return 'This is a terminal or launcher, where typed text can run commands.';
      if (/[\n\r\t]/.test(action.text)) return 'The text contains Enter or Tab, which can send or confirm something.';
      return EDITABLE.test(role) ? null : unsure;
    case 'open_app':
      return TERMINAL.test(action.name) ? 'A terminal or launcher can run commands.' : null;
    default:
      return unsure;
  }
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

module.exports = { riskyLabel, needed, createConsent, isTerminal };
