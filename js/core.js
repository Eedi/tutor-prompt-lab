// Pure logic: prompt assembly, checks and statistics. No DOM, no storage, no app state.
// Ported from the Eedi lab's site/lib/lab-core.js. Settings that were hard-coded there come from the lab file's
// `config` (setConfig), with these defaults.

const DEFAULT_CONFIG = {
  models: { tutor: 'claude-sonnet-5-5', judge: 'claude-opus-5-5' },
  modelChoices: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5', 'claude-haiku-4-5', 'claude-fable-5-1'],
  effort: 'low', samples: 1, concurrency: 6,
  helpLabels: { appropriate_scaffold: 'Appropriate Scaffolding', over_scaffold: 'Over Scaffold', under_scaffold: 'Under Scaffold', not_applicable: 'Not a help moment' },
  overScaffoldTypes: [],
  slots: { activity: 'ChatConstants.Activity', history: 'ChatConstants.ConversationHistory', activityItem: 'ACTIVITY', historyItem: 'CONVERSATION_HISTORY' },
  personaWords: [],
  judgeConfidence: 'Also give your confidence in each label as a probability between 0 and 1: p_over_scaffold (Over Scaffold), p_appropriate_scaffold (Appropriate Scaffolding) and p_under_scaffold (Under Scaffold). The three must add up to 1. Put the most probability on the label you chose, and spread it when the reply is a borderline case.',
};

let CONF = DEFAULT_CONFIG;
function setConfig(c) {
  CONF = { ...DEFAULT_CONFIG, ...(c || {}), models: { ...DEFAULT_CONFIG.models, ...(c?.models || {}) }, slots: { ...DEFAULT_CONFIG.slots, ...(c?.slots || {}) } };
  return CONF;
}

const PRICES = { // $ per million tokens: [input, output]
  'claude-sonnet-5-5': [2, 10], 'claude-opus-5-5': [4, 20], 'claude-haiku-4-5': [1, 5], 'claude-haiku-5-5': [0.1, 0.5], 'claude-fable-5-1': [4, 20],
};
const takesEffort = (m) => !m.startsWith('claude-haiku-4');
const helpKeys = () => Object.keys(CONF.helpLabels);
// The labels a person can give: every help label but Not a help moment, which only the judge gives.
const labelKeys = () => helpKeys().filter((k) => k !== 'not_applicable');
const helpName = (k) => (k == null ? 'Unsure' : CONF.helpLabels[k] || k);

// ---------- fingerprints ----------
// Two FNV-1a passes over UTF-16 code units, 16 hex characters. The one-off converter computed the same in Python.
function fp(text) {
  let out = '';
  for (const seed of [2166136261, 0x9747b28c]) {
    let h = seed >>> 0;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
    out += h.toString(16).padStart(8, '0');
  }
  return out;
}

// ---------- session data ----------
// A chat's context is metadata items, one "- **Type** (Name): value" line each (an empty item is left out), then
// its <pedagogical_plan>.
const PLAN_RE = /\n*<pedagogical_plan>[\s\S]*?<\/pedagogical_plan>\s*/;
const planOf = (ctx) => (ctx.match(PLAN_RE) || [''])[0].trim();
const withoutPlan = (ctx) => ctx.replace(PLAN_RE, '\n').trim();
const isSessionData = (ctx) => /^- \*\*\w+\*\* \(/m.test(ctx);
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const metaLine = (ctx, name) => (ctx.match(new RegExp(`^- \\*\\*\\w+\\*\\* \\(${reEsc(name)}\\): (.*)$`, 'm')) || [])[1];
const sessionText = (items, plan) => [(items || []).filter((m) => String(m.value ?? '').trim()).map((m) => `- **${m.type}** (${m.name}): ${m.value}`).join('\n'), plan].filter(Boolean).join('\n\n');
const contextText = (chat) => (chat?.context?.metadata?.length ? sessionText(chat.context.metadata, chat.context.plan) : chat?.context?.text || '');

// ---------- the tutor's system prompt ----------
// The prompt is a format string: {Slot} names are filled and {{ }} are escaped braces. Nothing is added outside the
// placeholders. {Session.Metadata} gives the <session_context> block with every item, {Session.Plan} the plan, and
// {Session.<Name>} (or a production slot) one item's value.
// Slots are filled by splitting, not String.replaceAll, which would read "$$" in maths as an escape.
// Returns labelled parts { t, from?, slot?, item?, filled? }; renderSystem joins them, so what is shown is what is sent.
const META_SLOT = '{Session.Metadata}', PLAN_SLOT = '{Session.Plan}';
const RESERVED_FIELDS = ['Metadata', 'Plan'];
function slotRe() {
  const { activity, history } = CONF.slots;
  return new RegExp(`(\\{${reEsc(activity)}\\}|\\{${reEsc(history)}\\}|\\{Session\\.\\w+\\})`);
}
const SESSION_SLOT = /^\{Session\.(\w+)\}$/;
// The placeholder that puts a metadata item's value in the prompt: the two production slots for their items, else
// {Session.<Name>}.
const placeholderFor = (name) => (name === CONF.slots.activityItem ? `{${CONF.slots.activity}}`
  : name === CONF.slots.historyItem ? `{${CONF.slots.history}}` : `{Session.${name}}`);
const unescBraces = (t) => t.replaceAll('{{', '{').replaceAll('}}', '}');
const hasPlaceholder = (prompt) => slotRe().test(prompt);
const sessionBlock = (lines) => `<session_context>\n## Session Context\nThe following metadata provides context about this learning session:\n\n${lines}\n</session_context>`;

function systemParts(prompt, ctxText) {
  const S = CONF.slots, A = `{${S.activity}}`, H = `{${S.history}}`;
  const meta = isSessionData(ctxText), ctx = meta ? withoutPlan(ctxText) : '', plan = planOf(ctxText || '');
  const item = (name, it) => {
    const v = meta ? metaLine(ctx, it) : it === S.activityItem && ctxText ? ctxText : undefined;
    return v == null ? { t: '(not available)', from: `${name} slot ← nothing: the chat has no ${it} item`, slot: name, item: it, filled: false }
      : { t: v, from: `${name} slot ← ${meta ? `${it} item` : 'the chat context'}`, slot: name, item: it, filled: true };
  };
  return unescBraces(prompt).split(slotRe()).filter((x) => x !== '').map((x) => {
    if (x === META_SLOT) return ctx ? { t: sessionBlock(ctx), from: 'Session.Metadata ← every metadata item', slot: 'Session.Metadata', filled: true }
      : { t: '', from: 'Session.Metadata ← nothing: the chat has no metadata', slot: 'Session.Metadata', filled: false };
    if (x === PLAN_SLOT) return plan ? { t: plan, from: 'Session.Plan ← the session plan', slot: 'Session.Plan', filled: true }
      : { t: '', from: 'Session.Plan ← nothing: the chat has no plan', slot: 'Session.Plan', filled: false };
    if (x === A) return item(S.activity, S.activityItem);
    if (x === H) return item(S.history, S.historyItem);
    if (SESSION_SLOT.test(x)) return item(x.slice(1, -1), x.slice(9, -1));
    return { t: x };
  });
}

// Lab files before schema 2 had no {Session.Metadata} or {Session.Plan}: the lab put the session block before the
// first of these headings (or at the end) and the plan last. legacyPromptText writes those placeholders where the
// text used to go, so an old version sends what it sent before.
const LEGACY_INSERT_BEFORE = ['## CRITICAL INSTRUCTIONS', '## Constraints'];
function legacyPromptText(text, insertBefore = LEGACY_INSERT_BEFORE) {
  const at = insertBefore.map((h) => text.lastIndexOf('\n' + h)).find((i) => i >= 0) ?? -1;
  const withMeta = at >= 0 ? `${text.slice(0, at)}\n\n${META_SLOT}\n${text.slice(at)}` : `${text}\n\n${META_SLOT}`;
  return `${withMeta}\n\n${PLAN_SLOT}`;
}
const renderSystem = (prompt, ctxText) => systemParts(prompt, ctxText).map((p) => p.t).join('');

const SESSION_START = '[The student has joined the chat.]';
function toMessages(history) {
  const out = history[0]?.role === 'student' ? [] : [{ role: 'user', content: SESSION_START }];
  for (const m of history) {
    const role = m.role === 'tutor' ? 'assistant' : 'user';
    if (out.at(-1)?.role === role) out.at(-1).content += '\n\n' + m.text;
    else out.push({ role, content: m.text });
  }
  return out;
}
function transcript(history) {
  if (!history.length) return "(The chat has not started. This is the tutor's opening message.)";
  return history.map((m) => `${m.role === 'tutor' ? 'Tutor' : 'Student'}: ${m.text}`).join('\n\n');
}

// ---------- the judge ----------
// The help labels the judge gives a probability for. Their probabilities sum to 1.
// The judge may answer only with a label a person can give. Not a help moment stays in config for old verdicts.
const PROB_KEYS = ['over_scaffold', 'appropriate_scaffold', 'under_scaffold'];
function judgeSchema({ confidence = false } = {}) {
  const types = CONF.overScaffoldTypes.map((_, i) => i + 1);
  return {
    type: 'object',
    properties: {
      why: { type: 'string' },
      help: { type: 'string', enum: labelKeys() },
      over_scaffold_types: { type: 'array', items: types.length ? { type: 'integer', enum: types } : { type: 'integer' } },
      maths_ok: { type: 'boolean' },
      maths_note: { type: 'string' },
      one_ask: { type: 'boolean' },
      ...(confidence ? Object.fromEntries(PROB_KEYS.map((k) => [`p_${k}`, { type: 'number' }])) : {}),
    },
    required: ['why', 'help', 'over_scaffold_types', 'maths_ok', 'maths_note', 'one_ask', ...(confidence ? PROB_KEYS.map((k) => `p_${k}`) : [])],
    additionalProperties: false,
  };
}
// anchors: { overScaffold: [text], appropriateScaffold: [text] }, other replies at the same point that a person has labelled.
// The judge's probabilities, clamped to 0–1 and scaled to sum to 1. Null when it gave none.
function judgeProbs(raw) {
  const xs = PROB_KEYS.map((k) => { const x = Number(raw?.[`p_${k}`]); return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0; });
  const sum = xs.reduce((a, b) => a + b, 0);
  return sum > 0 ? Object.fromEntries(PROB_KEYS.map((k, i) => [k, xs[i] / sum])) : null;
}
// How sure the judge was of the label it gave: its probability for that label. Null for old verdicts and "Not a help moment".
const confidence = (v) => v?.probs?.[v.help] ?? null;

function judgeInput({ ctxText, history, reply, anchors }) {
  const rated = anchors && [...anchors.overScaffold.map((t) => `Rated over_scaffold:\n${t}`), ...anchors.appropriateScaffold.map((t) => `Rated appropriate_scaffold:\n${t}`)].join('\n\n');
  return [
    `<quiz_context>\n${withoutPlan(ctxText)}\n</quiz_context>`,
    `<chat_so_far>\n${transcript(history)}\n</chat_so_far>`,
    rated ? `<already_rated_replies>\n${rated}\n</already_rated_replies>` : '',
    `<tutor_next_message>\n${reply}\n</tutor_next_message>`,
  ].filter(Boolean).join('\n\n');
}

// ---------- checks that need no judge ----------
const EMOJI = /\p{Extended_Pictographic}/gu;
const personaRe = () => (CONF.personaWords.length ? new RegExp(`\\b(${CONF.personaWords.map(reEsc).join('|')})\\b`, 'gi') : null);
const TOGETHER = /\b(look|work|go|do|solve|figure|tackle|try|think|get)\b[^.?!\n]{0,40}\btogether\b/i;
const countWords = (text) => text.replace(EMOJI, ' ').replace(/\$\$/g, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
function codeChecks(text) {
  const plain = text.replace(/[’‘]/g, "'"), re = personaRe();
  const questions = (text.match(/\?/g) || []).length;
  const persona = re ? [...new Set((plain.match(re) || []).map((s) => s.toLowerCase()))] : [];
  if (re && TOGETHER.test(plain)) persona.push('together');
  const emoji = (text.match(EMOJI) || []).length, leak = /<\/?[a-z_]+>/i.test(text), options = /(^|\n)\s*(?:[A-Da-d][).:]\s|[-•*]\s)/.test(text);
  return {
    words: countWords(text), questions, persona, emoji, oneQuestion: questions <= 1, personaOk: persona.length === 0,
    tidy: emoji <= 3 && !leak && !options,
    tidyNote: [emoji > 3 && `${emoji} emoji`, leak && 'shows tags or planning', options && 'lists options'].filter(Boolean).join(', '),
  };
}

// ---------- statistics ----------
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const quantile = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : null; };

function wilson(k, n, z = 1.96) {
  if (!n) return [0, 1];
  const p = k / n, d = 1 + (z * z) / n, mid = (p + (z * z) / (2 * n)) / d, half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}
function rng(seed) {
  let a = typeof seed === 'number' ? seed >>> 0 : [...String(seed)].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619), 2166136261) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function gammaDraw(r, shape) { // Marsaglia and Tsang
  if (shape < 1) return gammaDraw(r, shape + 1) * r() ** (1 / shape);
  const d = shape - 1 / 3, c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x, v;
    do { x = Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r()); v = 1 + c * x; } while (v <= 0);
    v = v * v * v;
    const u = r();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}
const betaDraw = (r, a, b) => { const x = gammaDraw(r, a); return x / (x + gammaDraw(r, b)); };

// How well a judge tells one label (positive, by default Appropriate Scaffolding) from the rest.
// items: [{ label, judged }]. not_applicable is left out.
function benchmarkAccuracy(items, positive = 'appropriate_scaffold') {
  const xs = items.filter((x) => x.label && x.judged && x.judged !== 'not_applicable' && x.label !== 'not_applicable');
  const matrix = {}, pos = (l) => l === positive;
  let tp = 0, fn = 0, tn = 0, fp_ = 0;
  for (const x of xs) {
    (matrix[x.label] ??= {})[x.judged] = (matrix[x.label][x.judged] || 0) + 1;
    if (pos(x.label)) pos(x.judged) ? tp++ : fn++; else pos(x.judged) ? fp_++ : tn++;
  }
  return { n: xs.length, agree: xs.filter((x) => x.label === x.judged).length, matrix, tp, fn, tn, fp: fp_,
    sens: tp + fn ? tp / (tp + fn) : null, spec: tn + fp_ ? tn / (tn + fp_) : null };
}
// Rogan–Gladen correction for the judge's mistakes, with seeded Beta draws for the 95% interval.
function correctedDraws(k, n, acc, seed = 1, draws = 2000) {
  const rp = rng(`p:${seed}`), rj = rng('judge'), out = [];
  const useAcc = acc && acc.tp + acc.fn > 0 && acc.tn + acc.fp > 0;
  for (let i = 0; i < draws; i++) {
    const p = betaDraw(rp, k + 1, n - k + 1);
    if (!useAcc) { out.push(p); continue; }
    const sens = betaDraw(rj, acc.tp + 1, acc.fn + 1), spec = betaDraw(rj, acc.tn + 1, acc.fp + 1), d = sens + spec - 1;
    out.push(d <= 0.05 ? p : Math.min(1, Math.max(0, (p + spec - 1) / d)));
  }
  return out;
}
const interval = (draws) => ({ lo: quantile(draws, 0.025), hi: quantile(draws, 0.975) });
function correctedRate(k, n, acc, seed = 1) {
  const observed = n ? k / n : null, ok = acc && acc.sens != null && acc.spec != null && acc.sens + acc.spec - 1 > 0.05;
  if (!n) return { observed, corrected: null, lo: null, hi: null, n, corrects: false };
  if (!ok) { const [lo, hi] = wilson(k, n); return { observed, corrected: observed, lo, hi, n, corrects: false }; }
  const corrected = Math.min(1, Math.max(0, (observed + acc.spec - 1) / (acc.sens + acc.spec - 1)));
  return { observed, corrected, ...interval(correctedDraws(k, n, acc, seed)), n, corrects: true };
}
function rateDifference(a, b, acc) {
  const da = correctedDraws(a.k, a.n, acc, 'a'), db = correctedDraws(b.k, b.n, acc, 'b');
  const diffs = da.map((x, i) => x - db[i]);
  return { diff: median(diffs), ...interval(diffs) };
}

// A version's right-amount-of-help rate when some replies have a person's label and the rest only a judge's verdict.
// labelled: { k, n } counted from the labels. groups: [{ k, n, acc }], the unlabelled replies grouped by the judge
// that gave their verdict, each corrected with that judge's accuracy on the labels. The interval narrows as labels
// replace verdicts and as each judge's accuracy is measured on more labels.
function mixedRate(labelled, groups, seed = 1, draws = 2000) {
  const usable = (acc) => acc && acc.sens != null && acc.spec != null && acc.sens + acc.spec - 1 > 0.05;
  const n = labelled.n + groups.reduce((a, g) => a + g.n, 0);
  if (!n) return null;
  const estimate = (labelled.k + groups.reduce((a, g) => a + (g.n ? g.n * correctedRate(g.k, g.n, usable(g.acc) ? g.acc : null).corrected : 0), 0)) / n;
  const rl = rng(`l:${seed}`), gd = groups.map((g, i) => (g.n ? correctedDraws(g.k, g.n, usable(g.acc) ? g.acc : null, `${seed}:${i}`, draws) : null));
  const out = [];
  for (let i = 0; i < draws; i++) {
    let total = labelled.n ? labelled.n * betaDraw(rl, labelled.k + 1, labelled.n - labelled.k + 1) : 0;
    groups.forEach((g, j) => { if (g.n) total += g.n * gd[j][i]; });
    out.push(total / n);
  }
  return { estimate, ...interval(out), n, labelled: labelled.n, corrects: groups.some((g) => g.n && usable(g.acc)) };
}

// A calibration curve for top-label confidence. items: [{ conf, right }]. Equal-width bins over 0–1; each non-empty bin
// gives its mean confidence, the share the judge got right and a Wilson 95% interval. ece is the expected calibration
// error: the bins' gaps between confidence and accuracy, weighted by their size.
function calibration(items, bins = 10) {
  const xs = items.filter((x) => x.conf != null), out = [];
  for (let b = 0; b < bins; b++) {
    const lo = b / bins, hi = (b + 1) / bins;
    const inBin = xs.filter((x) => x.conf >= lo && (x.conf < hi || (b === bins - 1 && x.conf <= 1)));
    if (!inBin.length) continue;
    const k = inBin.filter((x) => x.right).length, n = inBin.length, [wlo, whi] = wilson(k, n);
    out.push({ lo, hi, n, k, conf: inBin.reduce((a, x) => a + x.conf, 0) / n, acc: k / n, accLo: wlo, accHi: whi });
  }
  const n = xs.length;
  return { n, bins: out, ece: n ? out.reduce((a, b) => a + (b.n / n) * Math.abs(b.acc - b.conf), 0) : null };
}

// ---------- the change log ----------
// The working copy's log of what a person changed since the last import or full export: one entry per action, however
// many records it touched (an evaluation that adds 250 replies is one entry with n 250). Export lists it by kind.
const LOG_KINDS = ['Labels', 'Break points', 'Golden Responses', 'Session metadata', 'Tutor versions', 'Evaluations', 'Judge', 'Import', 'Settings'];
function logEntry(log, { kind, text, n = 1 }, at = new Date().toISOString()) {
  const e = { id: `c-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, kind, text, n, at };
  log.push(e);
  return e;
}
// The log by kind, in LOG_KINDS order (any other kind after them), each with its entries newest first.
function groupLog(log) {
  const groups = new Map();
  for (const e of log) { if (!groups.has(e.kind)) groups.set(e.kind, []); groups.get(e.kind).push(e); }
  const rank = (k) => (LOG_KINDS.includes(k) ? LOG_KINDS.indexOf(k) : LOG_KINDS.length);
  return [...groups].sort((a, b) => rank(a[0]) - rank(b[0])).map(([kind, es]) => ({ kind, n: es.length, entries: [...es].reverse() }));
}
