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

const SITE = /^(?:(?:https?:\/\/|www\.)\S+|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|net|io|dev|edu|gov|in|uk|de)(?:\/\S*)?)$/i;
const PLACES = { home: 'HOME', downloads: 'DOWNLOAD', documents: 'DOCUMENTS', desktop: 'DESKTOP', pictures: 'PICTURES', music: 'MUSIC', videos: 'VIDEOS' };
// Phrases that are one key chord. "save the file" -> ctrl+s.
const CHORDS = [
  [/^(?:go to (?:the )?)?next tab$/, 'ctrl+tab'], [/^(?:go to (?:the )?)?(?:previous|last) tab$/, 'ctrl+shift+tab'], [/^(?:open a )?new tab$/, 'ctrl+t'],
  [/^go back$/, 'alt+left'], [/^go forward$/, 'alt+right'], [/^(?:reload|refresh)(?: (?:the )?page)?$/, 'f5'],
  [/^copy(?: that| this| it| the selection)?$/, 'ctrl+c'], [/^paste(?: that| it| here)?$/, 'ctrl+v'], [/^cut(?: that| this| the selection)?$/, 'ctrl+x'],
  [/^undo(?: that)?$/, 'ctrl+z'], [/^redo(?: that)?$/, 'ctrl+shift+z'], [/^select all$/, 'ctrl+a'], [/^save(?: (?:the |this )?(?:file|document))?$/, 'ctrl+s'],
];
const KEYNAME = /^(?:(?:(?:ctrl|shift|alt)\+){0,3}(?:enter|return|tab|escape|backspace|delete|space|home|end|left|right|up|down|pageup|pagedown|f(?:[1-9]|1[0-2]))|(?:(?:ctrl|shift|alt)\+){1,3}[a-z0-9])$/;
const keyName = (s) => { const k = String(s).replace(/\bcontrol\b/g, 'ctrl').replace(/\bpage (up|down)\b/g, 'page$1').replace(/\s*(?:\+|\bplus\b)\s*| /g, '+'); return KEYNAME.test(k) ? k : null; };
const bare = (s) => s.replace(/^(?:the|my|this|that|a) /, '').trim();

// Requests Hands can carry out without a model. -> {kind, ...} or null.
function instant(text) {
  const s = clean(text);
  const raw = String(text || '').trim().replace(/[.?!]+$/, '');
  let m;
  if ((m = /\b(?:open|go to|visit|browse to)\b (?:the )?(?:local )?(?:page |site |website |url |address )?(\S+)$/i.exec(raw)) && SITE.test(m[1])
    && /^(?:(?:please|can you|could you) +)*(?:open|go to|visit|browse to)\b/i.test(raw)) return { kind: 'url', url: /^https?:/i.test(m[1]) ? m[1] : `https://${m[1]}` };
  if ((m = /^(?:open|show)(?: me)? (?:the |my )?(?:folder |directory )?((?:~|\/)\S*)$/i.exec(raw))) return { kind: 'folder', path: m[1] };
  if ((m = /^(?:open|show)(?: me)? (.+?) (?:folder|directory)$/.exec(s))) {
    const name = bare(m[1]);
    return PLACES[name] ? { kind: 'folder', place: PLACES[name] } : { kind: 'double_click', name };
  }
  if ((m = /^scroll(?: (?:the )?(?:page|window))?(?: (?:all the way )?(?:to (?:the )?)?)?(up|down|left|right|top|bottom)( a (?:bit|little)| slightly)?$/.exec(s))) return { kind: 'scroll', direction: m[1], little: !!m[2] };
  if ((m = /^(double|right)[ -]?click(?: on)? (.+?)(?: (?:folder|file|icon|button))?$/.exec(s))) return { kind: `${m[1]}_click`, name: bare(m[2]) };
  if ((m = /^drag (.+?) (?:to|onto|into|towards) (.+?)$/.exec(s))) {
    const to = bare(m[2]).replace(/(?: (?:folder|side))$/, '');
    const way = /^(left|right|up|down)$/.exec(to);
    return { kind: 'drag', name: bare(m[1]), to: way ? null : to, direction: way?.[1] };
  }
  for (const [re, chord] of CHORDS) if (re.test(s)) return { kind: 'key', chord };
  if ((m = /^(?:close|quit|exit)(?: (.+))?$/.exec(s))) {
    const what = bare(m[1] || 'window');
    if (/^(?:current )?tab$/.test(what)) return { kind: 'close', chord: 'ctrl+w' };
    if (/^(?:current )?(?:window|dialog)$/.test(what)) return { kind: 'close', chord: 'alt+f4' };
    if (/^(?:drawings?|marks?|panel)$/.test(what)) return null;
    const quit = !s.startsWith('close');
    const name = /^(?:app|application|program)$/.test(what) ? '' : what.replace(/ (?:window|app)$/, '');
    return { kind: 'close', chord: quit ? 'ctrl+q' : 'alt+f4', name };
  }
  if ((m = /^(switch(?: over)? to|go to|bring up|bring|focus(?: on)?|raise) (.+?)(?: window| app)?(?: to the front| forward)?$/.exec(s))) {
    return { kind: 'switch', name: bare(m[2]), strict: !/^go to/.test(m[1]) };
  }
  if ((m = /^(?:press|hit) (?:the )?(.+?)(?: key)?$/.exec(s)) && keyName(m[1])) return { kind: 'press', chord: keyName(m[1]) };
  return null;
}

// "make this more polite" -> the instruction, for the selected text. "make this window full screen"
// and "make it louder" are actions, so "make" needs a word about writing.
const STYLE = '(?:polite|formal|informal|casual|friendly|professional|concise|brief|short(?:er)?|long(?:er)?|clear(?:er)?|simpl(?:e|er)|soft(?:er)?|warm(?:er)?|direct|natural|fluent|readable|confident|persuasive|apologetic|grammatical|bullet(?:ed)? (?:points|list)|(?:an? )?(?:list|email|haiku|poem|summary|paragraph|sentence))';
function rewriteRequest(text) {
  const s = clean(text);
  const target = '(?:this|that|it|the selection|the selected text|my selection)';
  const make = `make (?:${target}|(?:this|that|the) (?:text|sentence|paragraph|message|email|reply|draft)) (?:sound |read )?(?:(?:a (?:bit|little) |much |even )?(?:more |less )?)${STYLE}(?: and .+| please| in .+)?`;
  return new RegExp(`^(?:${make}|(?:rewrite|rephrase|reword|proofread|shorten|summari[sz]e and replace)(?: ${target}\\b.*)?|fix (?:the )?(?:grammar|spelling|typos)(?: (?:in|of) ${target})?|translate ${target} (?:in)?to .+)$`).test(s) ? String(text).trim() : null;
}

const VERBS = /^(?:open|launch|start|run|press|click|tap|hit|type|write|enter|select|choose|check|uncheck|toggle|scroll|close|save|delete|remove|send|submit|pay|buy|create|make|fill|search|go to|switch|bring|focus|raise|drag|double[ -]?click|right[ -]?click|quit|exit|visit|browse|cut|undo|redo|reload|refresh|add|set|change|turn|switch|rename|copy|paste|play|pause|insert|clear|do|use)\b/;
// Questions about where or how stay with the guide, which only points.
const isAction = (text) => VERBS.test(clean(text)) && !/^clear( (the )?(drawings?|marks?|screen))?$/.test(clean(text));

module.exports = { arithmetic, openRequest, pressRequest, instant, rewriteRequest, isAction, clean };
