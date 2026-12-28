// Requests understood without a model. Pure functions.
'use strict';

const WORDS = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ');
const POLITE = /^(?:(?:hey|please|can you|could you|would you)[, ]+)+/;
const N = String.raw`(\d+(?:\.\d+)?|\.\d+)`;

const clean = (text) => String(text || '').toLowerCase().trim().replace(POLITE, '').replace(/[\s.?!=]+$/, '').replace(/[, ]+please$/, '');

// -> {tokens: ['4','+','6'], value: 10} or null
function arithmetic(text) {
  let s = clean(text)
    .replace(/^(?:(?:open|launch|start|use)(?: up)? (?:the )?(?:calculator|kcalc)(?:,? and| and then| then| to|,)? *)/, '')
    .replace(/^in (?:the )?(?:calculator|kcalc),? */, '')
    .replace(/ (?:in|on|using|with) (?:the |a )?(?:calculator|kcalc)(?: app)?$/, '')
    .replace(/^(?:what(?:'s| is)|calculate|compute|work out|how much is|find) +/, '')
    .replace(/^the (?=sum|product)/, '')
    .replace(new RegExp(String.raw`\b(${WORDS.join('|')})\b`, 'g'), (w) => WORDS.indexOf(w))
    .replace(/(\d),(?=\d{3}\b)/g, '$1');
  const verbs = [
    [/^(?:add|sum of) (.+) (?:and|to) (\S+)$/, (a, b) => `${a.replace(/ and |, */g, '+')}+${b}`],
    [/^subtract (\S+) from (\S+)$/, (a, b) => `${b}-${a}`],
    [/^(?:multiply|product of) (\S+) (?:by|and|with) (\S+)$/, (a, b) => `${a}*${b}`],
    [/^divide (\S+) by (\S+)$/, (a, b) => `${a}/${b}`],
  ];
  for (const [re, make] of verbs) {
    const m = re.exec(s);
    if (m) { s = make(m[1], m[2]); break; }
  }
  s = s.replace(/\bplus\b/g, '+').replace(/\bminus\b/g, '-').replace(/\b(?:times|multiplied by|into)\b/g, '*')
    .replace(/\b(?:divided by|over)\b/g, '/').replace(/(\d)\s*x\s*(?=[\d.])/g, '$1*')
    .replace(/[×]/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/\s+/g, '');
  if (!new RegExp(`^${N}(?:[-+*/]${N})+$`).test(s)) return null;
  const tokens = s.match(/\d*\.?\d+|[-+*/]/g);
  return { tokens, value: evaluate(tokens) };
}

// Usual precedence, which KCalc also applies.
function evaluate(tokens) {
  const terms = [Number(tokens[0])];
  for (let i = 1; i < tokens.length; i += 2) {
    const op = tokens[i], n = Number(tokens[i + 1]);
    if (op === '*') terms.push(terms.pop() * n);
    else if (op === '/') terms.push(terms.pop() / n);
    else terms.push(op === '-' ? -n : n);
  }
  return terms.reduce((a, b) => a + b, 0);
}

// "open kate" -> "kate". Compound requests go to the agent.
function openRequest(text) {
  const m = /^(?:open|launch|start|run)(?: up)? (?:the |my |a )?(.+?)(?: app| application)?$/.exec(clean(text));
  return m && !/ and | then |,/.test(m[1]) ? m[1] : null;
}

// "press the number seven" -> "seven"
function pressRequest(text) {
  const m = /^(?:press|click|tap|hit)(?: on)? (?:the )?(?:number |digit )?(.+?)(?: button| key)?$/.exec(clean(text));
  if (!m || / and | then |,/.test(m[1])) return null;
  return /^\d$/.test(m[1]) ? WORDS[Number(m[1])] : m[1];
}

const VERBS = /^(?:open|launch|start|run|press|click|tap|hit|type|write|enter|select|choose|check|uncheck|toggle|scroll|close|save|delete|remove|send|submit|pay|buy|create|make|fill|search|go to|add|set|change|turn|switch|rename|copy|paste|play|pause|insert|clear|do|use)\b/;
// Questions about where or how stay with the guide, which only points.
const isAction = (text) => VERBS.test(clean(text)) && !/^clear( (the )?(drawings?|marks?|screen))?$/.test(clean(text));

module.exports = { arithmetic, openRequest, pressRequest, isAction, clean };
