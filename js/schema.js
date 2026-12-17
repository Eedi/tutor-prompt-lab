// The lab file (data/scaffolding-judge-only.json): checks, lookups, label actions, prompt versions, merge and the
// counts behind the top bar. Pure functions over a lab object. No DOM or storage. See docs/schema.md.

const SCHEMA = 'tutor-prompt-lab/3';
const LEGACY_SCHEMA = 'tutor-prompt-lab/1';
const OLD_KEYS_SCHEMA = 'tutor-prompt-lab/2';
const SME = 'Subject Matter Expert';
const COLLECTIONS = ['chats', 'points', 'prompts', 'experiments', 'replies', 'verdicts', 'labels'];
const JUDGEMENTS = ['true', 'false', 'unsure', 'direct'];
const EXP_KINDS = ['points', 'imported'];

const uid = (prefix) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const nowIso = () => new Date().toISOString();

function emptyLab() {
  return { schema: SCHEMA, exportedAt: null, config: JSON.parse(JSON.stringify(DEFAULT_CONFIG)), questions: {},
    chats: [], points: [], prompts: [], experiments: [], replies: [], verdicts: [], labels: [] };
}

// Names the help labels had in earlier versions of the lab. A lab still holding one of these sets gets the current
// names (upgradeLabels), so a working copy or a merge into one reads the same as a fresh import.
const OLD_HELP_LABELS = [
  { appropriate_scaffold: 'Right amount of help', over_scaffold: 'Too much help', under_scaffold: 'Too little help' },
  { appropriate_scaffold: 'Appropriate Scaffolding', over_scaffold: 'Too Much Scaffolding', under_scaffold: 'Too Little Scaffolding' },
];
function upgradeLabels(lab) {
  const h = lab?.config?.helpLabels;
  if (!h || !OLD_HELP_LABELS.some((o) => Object.keys(o).every((k) => h[k] === o[k]))) return false;
  const now = DEFAULT_CONFIG.helpLabels;
  lab.config.helpLabels = { ...h, appropriate_scaffold: now.appropriate_scaffold, over_scaffold: now.over_scaffold, under_scaffold: now.under_scaffold };
  return true;
}

// The help label keys before schema 3, and the confidence instruction that went with them.
const OLD_HELP_KEYS = { too_much: 'over_scaffold', about_right: 'appropriate_scaffold', too_little: 'under_scaffold' };
const OLD_JUDGE_CONFIDENCE = 'Also give your confidence in each help label as a probability between 0 and 1: p_too_much (too much help), p_about_right (the right amount of help) and p_too_little (too little help). The three must add up to 1. Put the most probability on the label you chose, and spread it when the reply is a borderline case.';
const newHelpKeys = (text) => text.replace(/too_much|about_right|too_little/g, (k) => OLD_HELP_KEYS[k]);

// A schema 2 lab used the keys too_much, about_right and too_little. upgradeHelpKeys gives every label, verdict,
// confidence and config field the schema 3 keys, and writes them into every judge version's text (with a new
// fingerprint), so past judge runs read as if the judge had been asked for the new keys. Tutor prompts are left as
// they were sent.
function upgradeHelpKeys(lab) {
  const key = (k) => OLD_HELP_KEYS[k] || k, rekey = (o) => Object.fromEntries(Object.entries(o).map(([k, x]) => [key(k), x]));
  const types = (x) => { // renames tooMuchTypes in place, keeping the field order
    if (!('tooMuchTypes' in x)) return;
    const es = Object.entries(x);
    for (const [k] of es) delete x[k];
    for (const [k, val] of es) x[k === 'tooMuchTypes' ? 'overScaffoldTypes' : k] = val;
  };
  const c = lab.config || {};
  if (c.helpLabels) c.helpLabels = rekey(c.helpLabels);
  types(c);
  if (typeof c.judgeConfidence === 'string') c.judgeConfidence = c.judgeConfidence === OLD_JUDGE_CONFIDENCE ? DEFAULT_CONFIG.judgeConfidence : newHelpKeys(c.judgeConfidence);
  for (const v of lab.verdicts || []) { v.help = key(v.help); if (v.probs) v.probs = rekey(v.probs); types(v); }
  for (const l of lab.labels || []) { l.value = key(l.value); types(l); }
  for (const p of lab.prompts || []) if (p.role === 'judge') for (const v of p.versions || []) { v.text = newHelpKeys(v.text || ''); v.fp = fp(v.text); }
}

// Brings a lab from an earlier schema up to this one. A schema 1 lab put the session data into the tutor prompt
// without a placeholder: upgradeLab writes {Session.Metadata} and {Session.Plan} into each tutor version where that
// text went (legacyPromptText), so every version sends what it sent before and the prompt shows all of it. A schema 2
// lab gets the new help label keys (upgradeHelpKeys). Then upgradeLabels gives old label names the current ones.
// Returns true when it changed the lab.
function upgradeLab(lab) {
  let changed = false;
  if (lab?.schema === LEGACY_SCHEMA) {
    const before = lab.config?.insertBefore || LEGACY_INSERT_BEFORE;
    for (const p of lab.prompts || []) if (p.role === 'tutor') for (const v of p.versions || []) {
      v.text = legacyPromptText(v.text || '', before); v.fp = fp(v.text);
    }
    if (lab.config) delete lab.config.insertBefore;
    lab.schema = OLD_KEYS_SCHEMA; changed = true;
  }
  if (lab?.schema === OLD_KEYS_SCHEMA) { upgradeHelpKeys(lab); lab.schema = SCHEMA; changed = true; }
  changed = upgradeDatasets(lab) || changed;
  // Few-shot was once one setting for the whole lab (config.judgeAnchors). It now belongs to each judge version.
  if (lab?.config && 'judgeAnchors' in lab.config) { delete lab.config.judgeAnchors; changed = true; }
  return upgradeLabels(lab) || changed;
}

// The chat sources' earlier names, and the note each Codebook Development Labeling chat carried about its sheet,
// which the source name now says.
const OLD_DATASETS = { 'Eedi lab': 'Initial Golden Responses', 'Over-scaffolding labelling': 'Codebook Development Labeling', 'Sample 2': 'Golden Responses Batch 2' };
const SHEET_NOTE = /^Over-scaffolding labelling sheet, Sheet\d+\. The sheet keeps only the messages that matter for scaffolding, so the chat starts part-way through\.$/;
// Gives chat sources their current names and drops the sheet notes. Returns true when it changed the lab.
function upgradeDatasets(lab) {
  let changed = false;
  for (const c of lab?.chats || []) {
    if (OLD_DATASETS[c.dataset]) { c.dataset = OLD_DATASETS[c.dataset]; changed = true; }
    if (SHEET_NOTE.test(c.note || '')) { delete c.note; changed = true; }
  }
  return changed;
}

// ---------- lookups ----------
// An index is rebuilt after every change (a few thousand records, so this is cheap).
function indexLab(lab) {
  const by = (xs) => new Map(xs.map((x) => [x.id, x]));
  const group = (xs, key) => { const m = new Map(); for (const x of xs) { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };
  return {
    chat: by(lab.chats), point: by(lab.points), prompt: by(lab.prompts), exp: by(lab.experiments), reply: by(lab.replies), verdict: by(lab.verdicts),
    verdicts: group(lab.verdicts, (v) => v.replyId),
    label: new Map(lab.labels.map((l) => [l.replyId, l])),
    byExp: group(lab.replies.filter((r) => r.author?.experimentId), (r) => r.author.experimentId),
    byPoint: group(lab.replies.filter((r) => r.pointId), (r) => r.pointId),
    // The judge picked for tutor evaluations, when one is picked: its verdict is the one shown and scored (verdictFor).
    prefer: lab.config?.tutorJudge ? tutorJudge(lab) : null,
  };
}

// The test set: every point in a chat with split "test"; every other point is train. Tutor versions are evaluated and
// reviewed on both. A label on a test reply measures the judge only in the test table, which counts committed judge
// versions alone (commitJudge). Test labels never enter the judge's development accuracy or its anchors.
const isTestChat = (chat) => chat?.split === 'test';
const isTestPoint = (ix, pointId) => isTestChat(ix.chat.get(ix.point.get(pointId)?.chatId));
// A point that counts towards tutor scores and evaluation: flagged, on either split.
const isScoredPoint = (ix, pointId) => ix.point.get(pointId)?.kind === 'flagged';
// split: '' (both), 'train' or 'test'.
const inSplit = (ix, pointId, split) => !split || isTestPoint(ix, pointId) === (split === 'test');
// The chats grouped by where they came from (chat.dataset), in the order each dataset first appears. A chat with no
// dataset is in the group named ''.
function chatsByDataset(chats) {
  const out = new Map();
  for (const c of chats) { const k = c.dataset || ''; if (!out.has(k)) out.set(k, []); out.get(k).push(c); }
  return [...out].map(([name, cs]) => ({ name, chats: cs }));
}

// A review-only tutor version keeps its replies, experiments, verdicts and labels, but not its text or fingerprint:
// it cannot be edited, extended or given new replies, only reviewed, labelled and re-judged (makeReviewOnly).
const isReviewOnly = (version) => version?.reviewOnly === true;
// A prompt every version of which is review only has no text to copy a new version from.
const allReviewOnly = (p) => !!p?.versions.length && p.versions.every(isReviewOnly);
const versionOf = (lab, promptId, v) => lab.prompts.find((p) => p.id === promptId)?.versions.find((x) => x.v === v) || null;
const latestVersion = (prompt) => [...(prompt?.versions || [])].filter((x) => !x.archived).sort((a, b) => b.v - a.v)[0] || null;
const promptsOf = (lab, role) => lab.prompts.filter((p) => p.role === role);
// The judge every new evaluation uses: the most recently saved version, of any judge prompt, that is not archived.
// anchors: whether it is shown the labelled replies at the same point (on for a version saved with fewShot: true).
// confidence: whether it is asked for its confidence (off for a version saved with confidence: false).
const usesFewShot = (version) => version?.fewShot === true;
const asksConfidence = (version) => version?.confidence !== false;
// A judge version's two settings, which belong to the version as its text does.
const judgeSettings = (version) => ({ confidence: asksConfidence(version), fewShot: usesFewShot(version) });
function latestJudge(lab) {
  const all = promptsOf(lab, 'judge').flatMap((p) => p.versions.filter((v) => !v.archived).map((v) => ({ promptId: p.id, v: v.v, text: v.text, savedAt: v.savedAt || '', anchors: usesFewShot(v), confidence: asksConfidence(v) })));
  const j = all.sort((a, b) => b.savedAt.localeCompare(a.savedAt) || b.v - a.v)[0];
  return j || null;
}
// The judge tutor evaluations use: config.tutorJudge ({ promptId, v }) when it names a judge version that is not
// archived, or else the latest judge. The Judge page's own runs always use the latest judge.
function tutorJudge(lab) {
  const pick = lab.config?.tutorJudge;
  return (pick && judgeVersion(lab, pick.promptId, pick.v)) || latestJudge(lab);
}
// A saved judge version that is not archived, as a judge to run with its own settings, or null.
function judgeVersion(lab, promptId, v) {
  const p = lab.prompts.find((x) => x.id === promptId && x.role === 'judge'), ver = p?.versions.find((x) => x.v === v && !x.archived);
  return ver ? { promptId: p.id, v: ver.v, text: ver.text, savedAt: ver.savedAt || '', anchors: usesFewShot(ver), confidence: asksConfidence(ver) } : null;
}
// The judge the Judge page runs on the labelled train replies: the version picked there (pick, 'promptId:v'), or the
// latest judge when none is picked or the picked one is gone.
function trainJudge(lab, pick) {
  const [pid, v] = (pick || '').split(':');
  return (pid && judgeVersion(lab, pid, Number(v))) || latestJudge(lab);
}
// A verdict's judge records anchors: false when it was made without the labelled replies at the same point. Older
// verdicts have no anchors field and were made with them. Each setting is its own judge in the table, and only the
// one with anchors (few-shot) is marked in its name.
const usedAnchors = (j) => j?.anchors !== false;
const judgeKey = (j) => (j ? `${j.promptId}:${j.v ?? 'unrecorded'}:${j.model}${usedAnchors(j) ? '' : ':no-anchors'}` : '');
const judgeName = (lab, j) => {
  if (!j) return 'no judge';
  const p = lab.prompts.find((x) => x.id === j.promptId);
  return `${p?.name || j.promptId} ${j.v == null ? '(version not recorded)' : `v${j.v}`} · ${j.model}${usedAnchors(j) ? ' · with few-shot positive examples' : ''}`;
};

// The text the tutor got for a reply: its prompt version. Null for a Golden Response and a review-only version.
function replyPromptText(lab, reply) {
  const a = reply.author, version = a?.kind === 'prompt' ? versionOf(lab, a.promptId, a.v) : null;
  return version && !isReviewOnly(version) ? version.text ?? null : null;
}

// The chat so far when the reply was written.
function replyHistory(lab, reply, ix = indexLab(lab)) {
  const point = reply.pointId ? ix.point.get(reply.pointId) : null;
  return point ? pointHistory(lab, point, ix) : [];
}
function pointHistory(lab, point, ix = indexLab(lab)) {
  if (point.history) return point.history;
  const chat = ix.chat.get(point.chatId);
  return (chat?.messages || []).filter((m) => m.turn < point.turn).map((m) => ({ role: m.role, text: m.text }));
}

// The given judge's verdict on a reply. A judge that says whether it uses anchors matches only verdicts made the same
// way. With no judge: the verdict of the judge picked for tutor evaluations (ix.prefer), or else the newest verdict of
// the newest judge version (verdicts are kept in the order they were made).
function verdictFor(ix, replyId, judge) {
  const vs = ix.verdicts.get(replyId) || [];
  if (!judge && ix.prefer) { const v = verdictFor(ix, replyId, ix.prefer); if (v) return v; }
  if (judge) return vs.find((v) => v.judge?.promptId === judge.promptId && v.judge?.v === judge.v && (judge.anchors == null || usedAnchors(v.judge) === judge.anchors)) || null;
  return vs.map((v, i) => [v, i]).sort(([a, i], [b, j]) => (b.judge?.v ?? -1) - (a.judge?.v ?? -1) || j - i)[0]?.[0] || null;
}

// Labelled replies at the same point, shown to the judge as already rated. Only labels a person gave directly
// (Subject Matter Expert labels), never the reply being judged.
// A test point has none: its other replies' labels are the answer the judge is being tested on.
function anchorsFor(lab, pointId, skipReplyId, ix = indexLab(lab)) {
  if (isTestPoint(ix, pointId)) return null;
  const rs = (ix.byPoint.get(pointId) || []).filter((r) => r.id !== skipReplyId);
  const got = (value) => rs.filter((r) => { const l = ix.label.get(r.id); return l?.judgement === 'direct' && l.value === value; }).map((r) => r.text);
  const overScaffold = got('over_scaffold'), appropriateScaffold = got('appropriate_scaffold');
  return overScaffold.length || appropriateScaffold.length ? { overScaffold, appropriateScaffold } : null;
}

// ---------- labels ----------
// Every validate or correct action goes through setLabel. answer: 'true' | 'false' | 'unsure' | 'direct'; value: the
// label picked after 'false', or the label given directly. The label is checked against the verdict (or the current
// label) the person was shown. 'direct' is for a label given with nothing to check, such as a Golden Response's.
function setLabel(lab, replyId, { answer, value, verdictId, shown, by, note }) {
  if (!['true', 'false', 'unsure', 'direct'].includes(answer)) throw new Error(`Unknown answer ${answer}`);
  if (answer === 'false' && (!value || value === shown)) throw new Error('Pick the label that is right.');
  if (answer === 'direct' && !labelKeys().includes(value)) throw new Error('Pick a label.');
  const old = lab.labels.find((l) => l.replyId === replyId && l.field === 'help');
  const label = {
    id: old?.id || uid('l'), replyId, field: 'help',
    value: answer === 'true' ? shown : answer === 'false' || answer === 'direct' ? value : null,
    judgement: answer, by: by || 'Lab user', at: nowIso(),
  };
  if (verdictId) label.verdictId = verdictId;
  if (note ?? old?.note) label.note = note ?? old.note;
  if (old?.overScaffoldTypes && label.value === 'over_scaffold') label.overScaffoldTypes = old.overScaffoldTypes;
  if (old) lab.labels[lab.labels.indexOf(old)] = label; else lab.labels.push(label);
  return label;
}
// Labels made or changed after a moment (the working copy's last import or full export), newest first. setLabel stamps
// every label with when it was set, so these are the labels the next export would add.
function labelsSince(lab, since) {
  return lab.labels.filter((l) => !since || String(l.at || '') > since).sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
}
function removeLabel(lab, replyId) {
  const i = lab.labels.findIndex((l) => l.replyId === replyId);
  if (i >= 0) lab.labels.splice(i, 1);
  return i >= 0;
}
const truth = (ix, replyId) => ix.label.get(replyId)?.value ?? null;

// Replies a person still needs to check in Review: judged, not yet labelled. reviewed: 'no' (the default) keeps the
// replies with no label, 'yes' only the labelled ones, 'all' both, in their place, so Review can page back to them.
// labelled: true is the same as reviewed: 'all'. version: 'promptId:v' keeps only replies written by that prompt version. experimentId: one experiment.
// help: only replies the judge proposed that label for. split: '' (both), 'train' or 'test'. order: 'chat' (chat order, then turn and try) or 'confidence'
// (the judge's least confident verdicts first; verdicts with no confidence last, in chat order).
// only: a needFilter, which keeps the replies made with the session data asked for.
function reviewQueue(lab, ix, { experimentId, version, help, split = '', order = 'chat', labelled = false, reviewed = labelled ? 'all' : 'no', only = null } = {}) {
  const chatAt = new Map(lab.chats.map((c, i) => [c.id, i]));
  const byVersion = (r) => !version || (r.author?.kind === 'prompt' && `${r.author.promptId}:${r.author.v}` === version);
  const items = lab.replies
    .filter((r) => (reviewed === 'all' ? ix.verdicts.get(r.id)?.length || ix.label.has(r.id) : reviewed === 'yes' ? ix.label.has(r.id) : ix.verdicts.get(r.id)?.length && !ix.label.has(r.id)) && (!experimentId || r.author?.experimentId === experimentId) && byVersion(r) && inSplit(ix, r.pointId, split) && (!only || only.reply(r)))
    .map((r) => ({ r, v: verdictFor(ix, r.id), turn: ix.point.get(r.pointId)?.turn ?? r.turn ?? 0 }))
    .filter((x) => !help || x.v?.help === help);
  const inChat = (a, b) => (chatAt.get(a.r.chatId) ?? 1e9) - (chatAt.get(b.r.chatId) ?? 1e9) || a.turn - b.turn || String(a.r.pointId || '').localeCompare(String(b.r.pointId || '')) || a.r.sample - b.r.sample;
  const conf = (x) => confidence(x.v) ?? 2;
  items.sort(order === 'confidence' ? (a, b) => conf(a) - conf(b) || inChat(a, b) : inChat);
  return items.map((x) => x.r);
}

// ---------- the judge against the labels ----------
// Every judge that has judged a labelled reply, with its accuracy on those replies. split: 'dev' (the default) leaves
// out the test set; 'test' keeps only the test set, and only committed judge versions, so no one sees a test accuracy
// for a version they are still tuning.
function judgeTable(lab, ix = indexLab(lab), { split = 'dev' } = {}) {
  const rows = new Map();
  for (const v of lab.verdicts) {
    const t = truth(ix, v.replyId);
    if (!t || isTestPoint(ix, ix.reply.get(v.replyId)?.pointId) !== (split === 'test')) continue;
    if (split === 'test' && !versionOf(lab, v.judge?.promptId, v.judge?.v)?.committed) continue;
    // A test point never has anchors, so on the test set every verdict counts as made without them.
    const j = split === 'test' ? { promptId: v.judge.promptId, v: v.judge.v, model: v.judge.model, anchors: false } : v.judge, k = judgeKey(j);
    if (!rows.has(k)) rows.set(k, { judge: j, items: [] });
    rows.get(k).items.push({ label: t, judged: v.help, conf: confidence(v), replyId: v.replyId, verdictId: v.id });
  }
  return [...rows.values()].map((r) => ({ ...r, acc: benchmarkAccuracy(r.items), cal: calibration(r.items.filter((x) => x.label !== 'not_applicable').map((x) => ({ conf: x.conf, right: x.label === x.judged }))) }))
    .sort((a, b) => (b.judge.v ?? -1) - (a.judge.v ?? -1) || usedAnchors(a.judge) - usedAnchors(b.judge));
}
// Two judges on the labelled replies both judged: how often each agrees with the label, and how many replies the
// second gets right that the first got wrong (fixed), and the other way round (broke).
function judgeCompare(a, b) {
  const right = (row) => new Map(row.items.filter((x) => x.label !== 'not_applicable').map((x) => [x.replyId, x.label === x.judged]));
  const ra = right(a), rb = right(b), both = [...ra.keys()].filter((id) => rb.has(id));
  const n = both.length, agreeA = both.filter((id) => ra.get(id)).length, agreeB = both.filter((id) => rb.get(id)).length;
  return { n, agreeA, agreeB, fixed: both.filter((id) => !ra.get(id) && rb.get(id)).length, broke: both.filter((id) => ra.get(id) && !rb.get(id)).length };
}
// Analyse errors: the labelled replies this judge judged, with its verdict on each (row is a judgeTable row). A reply
// the judge never saw is left out, as it is from the judge's accuracy.
// show: 'differ' (the judge and the label differ) or 'all'. label: one help label, or every one.
// order: 'confidence' (the most confident verdict first, none last) or 'version' (tutor versions oldest first, leaving
// out locked prompts and Subject Matter Expert replies). source: a chat dataset name ('' for chats with none), or
// null for every source. Returns [{ l, x, r }].
function errorQueue(lab, ix, row, { show = 'differ', label = '', order = 'confidence', source = null } = {}) {
  const keys = helpKeys().filter((k) => k !== 'not_applicable'), chatAt = new Map(lab.chats.map((c, i) => [c.id, i]));
  const verdictOf = new Map((row?.items || []).map((x) => [x.replyId, x]));
  let items = lab.labels.filter((l) => keys.includes(l.value) && (!label || l.value === label))
    .map((l) => ({ l, x: verdictOf.get(l.replyId) || null, r: ix.reply.get(l.replyId) }))
    .filter(({ l, x, r }) => x && (show === 'all' || x.judged !== l.value) && (source == null || (ix.chat.get(r.chatId)?.dataset || '') === source));
  const turn = (r) => ix.point.get(r.pointId)?.turn ?? 0;
  const inChat = (a, b) => (chatAt.get(a.r.chatId) ?? 1e9) - (chatAt.get(b.r.chatId) ?? 1e9) || turn(a.r) - turn(b.r) || a.r.sample - b.r.sample;
  if (order === 'version') {
    const saved = (r) => String(versionOf(lab, r.author.promptId, r.author.v)?.savedAt || '');
    items = items.filter(({ r }) => r.author?.kind === 'prompt' && !ix.prompt.get(r.author.promptId)?.locked);
    return items.sort((a, b) => saved(a.r).localeCompare(saved(b.r)) || a.r.author.v - b.r.author.v || inChat(a, b));
  }
  const conf = (x) => x.x?.conf ?? -1;
  return items.sort((a, b) => conf(b) - conf(a) || inChat(a, b));
}

// The sources (chat datasets) of the labelled replies a judge judged (row is a judgeTable row), in the order each
// dataset first appears among the chats: [{ name, n }], name '' for chats with none.
function errorSources(lab, ix, row) {
  const n = new Map();
  for (const x of row?.items || []) { const k = ix.chat.get(ix.reply.get(x.replyId)?.chatId)?.dataset || ''; n.set(k, (n.get(k) || 0) + 1); }
  return chatsByDataset(lab.chats).map((g) => g.name).filter((k) => n.has(k)).map((name) => ({ name, n: n.get(name) }));
}

// The labelled data at a break point: the replies of imported experiments (the real chat's flagged message, labelled
// by the experts), the Golden Responses a Subject Matter Expert wrote, and the replies tutor versions made there in
// the lab that a person has labelled (Unsure left out), by prompt, version and try.
// Returns { original: [{ r, l }], golden: [{ r, l }], experiments: [{ r, l }] }.
function pointLabelData(lab, ix, pointId) {
  const out = { original: [], golden: [], experiments: [] };
  for (const r of ix.byPoint.get(pointId) || []) {
    const l = ix.label.get(r.id) || null;
    if (r.author?.kind === 'sme') out.golden.push({ r, l });
    else if (l && ix.exp.get(r.author?.experimentId)?.kind === 'imported') out.original.push({ r, l });
    else if (l?.value && r.author?.kind === 'prompt') out.experiments.push({ r, l });
  }
  out.experiments.sort((a, b) => String(a.r.author.promptId).localeCompare(String(b.r.author.promptId)) || a.r.author.v - b.r.author.v || a.r.sample - b.r.sample);
  return out;
}

// Every labelled reply at a point other than skipReplyId, whoever wrote it: Golden Responses, the real message and
// labelled replies of any tutor version. Sorted by label (Appropriate, Over, Under), Golden Responses first within
// each. Unsure labels are left out. Returns [{ r, l }].
function validatedAt(lab, ix, pointId, skipReplyId = null) {
  const order = ['appropriate_scaffold', 'over_scaffold', 'under_scaffold'];
  return (ix.byPoint.get(pointId) || []).filter((r) => r.id !== skipReplyId && order.includes(ix.label.get(r.id)?.value))
    .map((r) => ({ r, l: ix.label.get(r.id) }))
    .sort((a, b) => order.indexOf(a.l.value) - order.indexOf(b.l.value) || (b.r.author?.kind === 'sme') - (a.r.author?.kind === 'sme'));
}

// Another tutor version's reply (key 'promptId:v') at the same point as r, to compare side by side: the same try if
// it has one, otherwise its first. Null when that version has no reply there.
function compareReply(lab, ix, r, key) {
  const [pid, v] = String(key).split(':');
  const rs = (ix.byPoint.get(r.pointId) || []).filter((x) => x.author?.kind === 'prompt' && x.author.promptId === pid && x.author.v === Number(v))
    .sort((a, b) => a.sample - b.sample);
  return rs.find((x) => x.sample === r.sample) || rs[0] || null;
}

// ---------- break points ----------
// A break point is a flagged tutor message: the point sits just before that message's turn.
function addPoint(lab, chatId, turn, { title = '', expect = '' } = {}) {
  const chat = lab.chats.find((c) => c.id === chatId);
  if (!chat) throw new Error(`No chat ${chatId}`);
  if (!chat.messages.some((m) => m.turn === turn && m.role === 'tutor')) throw new Error(`Turn ${turn} of chat ${chatId} is not a tutor message.`);
  if (lab.points.some((p) => p.chatId === chatId && p.turn === turn)) throw new Error(`Turn ${turn} of chat ${chatId} is already a break point.`);
  let id = `${chatId}${turn}`, i = 2;
  while (lab.points.some((p) => p.id === id)) id = `${chatId}${turn}-${i++}`;
  const point = { id, chatId, kind: 'flagged', topic: chat.topic, turn };
  if (title.trim()) point.title = title.trim();
  if (expect.trim()) point.expect = expect.trim();
  lab.points.push(point);
  return point;
}
// Only the description changes; the turn stays, because every reply at the point was written for that moment.
function updatePoint(lab, id, { title, expect }) {
  const p = lab.points.find((x) => x.id === id);
  if (!p) throw new Error(`No break point ${id}`);
  for (const [k, v] of [['title', title], ['expect', expect]]) if (v != null) { if (String(v).trim()) p[k] = String(v).trim(); else delete p[k]; }
  return p;
}
// What removing a break point removes: the replies at it (from every version and the Golden Responses), and their
// verdicts and labels. Experiments that list it lose it from pointIds.
function pointFootprint(lab, id) {
  const replies = lab.replies.filter((r) => r.pointId === id), ids = new Set(replies.map((r) => r.id));
  return { replies, verdicts: lab.verdicts.filter((v) => ids.has(v.replyId)), labels: lab.labels.filter((l) => ids.has(l.replyId)),
    golden: replies.filter((r) => r.author?.kind === 'sme').length };
}
function removePoint(lab, id) {
  const f = pointFootprint(lab, id), drop = (c, xs) => { const set = new Set(xs); lab[c] = lab[c].filter((x) => !set.has(x)); };
  drop('replies', f.replies); drop('verdicts', f.verdicts); drop('labels', f.labels);
  lab.points = lab.points.filter((p) => p.id !== id);
  for (const e of lab.experiments) if (e.pointIds) e.pointIds = e.pointIds.filter((x) => x !== id);
  return f;
}

// ---------- Golden Responses ----------
// A Golden Response is a reply a Subject Matter Expert wrote at a break point. The Data view adds, edits, relabels and
// removes them. Its label is given directly (setLabel with answer 'direct'), so it is shown to the judge as an anchor.
const isGolden = (r) => r?.author?.kind === 'sme';
function goldenReply(lab, replyId) {
  const r = lab.replies.find((x) => x.id === replyId);
  if (!isGolden(r)) throw new Error(`No Golden Response ${replyId}`);
  return r;
}
// Adds a Golden Response at a break point with a direct label (Appropriate Scaffolding unless value says otherwise).
function addGolden(lab, pointId, { text, technique = '', value = 'appropriate_scaffold', by } = {}) {
  const p = lab.points.find((x) => x.id === pointId);
  if (!p) throw new Error(`No break point ${pointId}`);
  if (!String(text || '').trim()) throw new Error('Write the Golden Response first.');
  let n = 1;
  while (lab.replies.some((r) => r.id === `r-sme-${pointId}-${n}`)) n++;
  const author = { kind: 'sme', name: SME };
  if (technique.trim()) author.technique = technique.trim();
  const r = { id: `r-sme-${pointId}-${n}`, pointId, chatId: p.chatId, sample: 0, text: String(text).trim(), author };
  lab.replies.push(r);
  setLabel(lab, r.id, { answer: 'direct', value, by: by || SME });
  return r;
}
// Changes a Golden Response's text or technique. New text removes the judge's verdicts on it, which judged the old
// text; the label stays, because the expert gave it to the reply they meant. Returns the number of verdicts removed.
function updateGolden(lab, replyId, { text, technique }) {
  const r = goldenReply(lab, replyId);
  let removed = 0;
  if (text != null) {
    if (!String(text).trim()) throw new Error('A Golden Response needs some text.');
    if (String(text).trim() !== r.text) {
      r.text = String(text).trim();
      const before = lab.verdicts.length;
      lab.verdicts = lab.verdicts.filter((v) => v.replyId !== replyId);
      removed = before - lab.verdicts.length;
      for (const l of lab.labels) if (l.replyId === replyId) delete l.verdictId;
    }
  }
  if (technique != null) { if (technique.trim()) r.author.technique = technique.trim(); else delete r.author.technique; }
  return removed;
}
// What removing a Golden Response removes: the reply, its verdicts and its label.
function goldenFootprint(lab, replyId) {
  return { verdicts: lab.verdicts.filter((v) => v.replyId === replyId), labels: lab.labels.filter((l) => l.replyId === replyId) };
}
function removeGolden(lab, replyId) {
  goldenReply(lab, replyId);
  const f = goldenFootprint(lab, replyId);
  lab.replies = lab.replies.filter((r) => r.id !== replyId);
  lab.verdicts = lab.verdicts.filter((v) => v.replyId !== replyId);
  lab.labels = lab.labels.filter((l) => l.replyId !== replyId);
  return f;
}

// ---------- session metadata ----------
// A chat's metadata items are { type, name, value }, keyed by name. The lab's fields are every name any chat has, in
// the order first seen. A chat is missing a field it lacks or leaves empty (an empty item is not sent), and is missing
// its plan when another chat has one.
function metadataFields(lab) {
  const out = new Map();
  for (const c of lab.chats) for (const m of c.context?.metadata || []) {
    const f = out.get(m.name) || out.set(m.name, { type: m.type, name: m.name, chats: 0 }).get(m.name);
    if (String(m.value ?? '').trim()) f.chats++;
  }
  return [...out.values()];
}
function missingMetadata(lab, chat, fields = metadataFields(lab)) {
  if (chat.context?.text && !chat.context.metadata?.length) return { names: [], plan: false };
  const has = new Set((chat.context?.metadata || []).filter((m) => String(m.value ?? '').trim()).map((m) => m.name));
  return { names: fields.map((f) => f.name).filter((n) => !has.has(n)),
    plan: !chat.context?.plan?.trim() && lab.chats.some((c) => c.context?.plan?.trim()) };
}
// Every metadata edit goes through here, so the Prompt dialog stays exact: when the text sent for a chat changes and
// replies or verdicts were made with the old text, the old context is kept in chat.earlierContexts and they point
// to it with contextN.
function editContext(lab, chatId, fn) {
  const chat = lab.chats.find((c) => c.id === chatId);
  if (!chat) throw new Error(`No chat ${chatId}`);
  const before = contextText(chat), old = JSON.parse(JSON.stringify(chat.context || {}));
  chat.context = chat.context || { metadata: [] };
  if (!chat.context.text) chat.context.metadata = chat.context.metadata || [];
  fn(chat.context);
  if (contextText(chat) === before) return chat;
  const replies = lab.replies.filter((r) => r.chatId === chatId), ids = new Set(replies.map((r) => r.id));
  const made = [...replies, ...lab.verdicts.filter((v) => ids.has(v.replyId))].filter((x) => x.contextN == null);
  if (made.length) {
    const n = Math.max(0, ...(chat.earlierContexts || []).map((x) => x.n)) + 1;
    chat.earlierContexts = [...(chat.earlierContexts || []), { n, context: old }];
    for (const x of made) x.contextN = n;
  }
  return chat;
}
const oneLine = (v) => String(v ?? '').replace(/\s*\n\s*/g, ' ').trim();
const FIELD_RE = /^\w+$/;
function setMetadataValue(lab, chatId, name, value) {
  const type = metadataFields(lab).find((f) => f.name === name)?.type;
  if (!type) throw new Error(`No metadata field ${name}`);
  return editContext(lab, chatId, (ctx) => {
    const m = ctx.metadata.find((x) => x.name === name);
    if (m) m.value = oneLine(value); else ctx.metadata.push({ type, name, value: oneLine(value) });
  });
}
function setPlan(lab, chatId, plan) {
  return editContext(lab, chatId, (ctx) => { if (String(plan).trim()) ctx.plan = String(plan).trim(); else delete ctx.plan; });
}
// A new field goes into every chat with an empty value, so each one shows it as missing until it is filled.
function addMetadataField(lab, type, name) {
  type = String(type).trim(); name = String(name).trim();
  if (!FIELD_RE.test(type) || !FIELD_RE.test(name)) throw new Error('A type and a name are each one word of letters, digits or underscores.');
  if (RESERVED_FIELDS.includes(name)) throw new Error(`${name} is kept for {Session.${name}}. Choose another name.`);
  if (metadataFields(lab).some((f) => f.name === name)) throw new Error(`There is already a field called ${name}.`);
  for (const c of lab.chats) if (!c.context?.text || c.context.metadata?.length) editContext(lab, c.id, (ctx) => ctx.metadata.push({ type, name, value: '' }));
}
function removeMetadataField(lab, name) {
  for (const c of lab.chats) if (c.context?.metadata?.some((m) => m.name === name)) editContext(lab, c.id, (ctx) => { ctx.metadata = ctx.metadata.filter((m) => m.name !== name); });
}
// The context a reply or verdict was made with.
function contextAt(ix, chatId, n) {
  const chat = ix.chat.get(chatId);
  if (n == null) return contextText(chat);
  const old = chat?.earlierContexts?.find((x) => x.n === n);
  return old ? contextText({ context: old.context }) : contextText(chat);
}

// Labelled replies the given judge has not judged yet, outside the test set.
function unjudgedLabelled(lab, ix, judge) {
  return lab.replies.filter((r) => truth(ix, r.id) && !isTestPoint(ix, r.pointId) && !verdictFor(ix, r.id, judge));
}
// The test set's labelled replies (Unsure labels are left out).
const testReplies = (lab, ix) => lab.replies.filter((r) => truth(ix, r.id) && isTestPoint(ix, r.pointId));
// The test replies a judge version has not judged yet: all of them at its commit, or those added after it.
const testPlan = (lab, ix, judge) => testReplies(lab, ix).filter((r) => !verdictFor(ix, r.id, judge));

// ---------- experiments ----------
// Appropriate Scaffolding at the flagged points: { k, n }, using a person's label where there is one.
function experimentRate(lab, exp, ix = indexLab(lab)) {
  const rs = (ix.byExp.get(exp.id) || []).filter((r) => isScoredPoint(ix, r.pointId));
  let k = 0, n = 0, labelled = 0;
  for (const r of rs) {
    const t = truth(ix, r.id), v = verdictFor(ix, r.id);
    const help = t || v?.help;
    if (!help) continue;
    n++; if (t) labelled++;
    if (help === 'appropriate_scaffold') k++;
  }
  return { k, n, labelled };
}

// Every experiment a tutor prompt version was run in, newest first.
const versionExperiments = (lab, promptId, v) => lab.experiments.filter((e) => e.tutor?.promptId === promptId && e.tutor?.v === v)
  .sort((a, b) => String(b.runAt || '').localeCompare(String(a.runAt || '')));

// A version's replies at flagged points outside the test set, over all its experiments.
// only: a filter from needFilter, which keeps the replies made with the session data asked for.
const versionReplies = (lab, ix, promptId, v, only = null) => versionExperiments(lab, promptId, v).flatMap((e) => ix.byExp.get(e.id) || [])
  .filter((r) => isScoredPoint(ix, r.pointId) && (!only || only.reply(r)));

// The session-data filter Tutor and Review share: which replies count, by the session data their conversation had.
// needs: what a reply must have had, all of them: 'question' (the conversation has a quiz question), 'plan' (there
// was a session plan), 'field:<Name>' (that metadata item had a value). A reply is judged by the context it was sent
// with (contextAt), a point by its conversation's context now. Null when needs is empty.
function needFilter(lab, ix, needs) {
  if (!needs?.length) return null;
  const meetsOne = (need, chatId, ctx) => {
    if (need === 'question') return !!lab.questions?.[ix.chat.get(chatId)?.questionId];
    if (need === 'plan') return !!planOf(ctx || '');
    if (need.startsWith('field:')) {
      const name = need.slice(6);
      return isSessionData(ctx || '') ? !!String(metaLine(withoutPlan(ctx), name) ?? '').trim() : name === CONF.slots.activityItem && !!String(ctx || '').trim();
    }
    throw new Error(`Unknown filter ${need}`);
  };
  const meets = (chatId, ctx) => needs.every((need) => meetsOne(need, chatId, ctx));
  return {
    reply: (r) => meets(r.chatId, contextAt(ix, r.chatId, r.contextN)),
    point: (p) => meets(p.chatId, contextText(ix.chat.get(p.chatId))),
  };
}

// The filter's default for a prompt: the session data its placeholders use. {Session.Plan} needs the plan, and an
// item's placeholder ({Session.<Name>}, or a production slot) needs that metadata field, when some conversation has
// it. {Session.Metadata} needs none in particular: it sends whichever items have a value.
function placeholderNeeds(lab, promptText) {
  const fields = new Set(metadataFields(lab).map((f) => f.name));
  const keys = systemParts(promptText || '', '').filter((x) => x.slot)
    .map((x) => (x.slot === 'Session.Plan' ? 'plan' : x.item && fields.has(x.item) ? `field:${x.item}` : null)).filter(Boolean);
  return [...new Set(keys)];
}

// A version's score: the share of one label (by default Appropriate Scaffolding) at flagged points. A reply with a
// label counts as its label; the others count as their verdict (verdictFor), corrected for how well that judge finds that
// label (judgeTable). Null when it has no flagged replies.
// correct: false leaves the verdicts as the judge gave them, so the interval covers sampling only.
function versionScore(lab, ix, promptId, v, table = judgeTable(lab, ix), label = 'appropriate_scaffold', correct = true, only = null) {
  const rs = versionReplies(lab, ix, promptId, v, only);
  const labelled = { k: 0, n: 0 }, groups = new Map();
  for (const r of rs) {
    const t = truth(ix, r.id);
    if (t) { labelled.n++; if (t === label) labelled.k++; continue; }
    const vd = verdictFor(ix, r.id);
    if (!vd) continue;
    const key = judgeKey(vd.judge);
    if (!groups.has(key)) {
      const row = table.find((t2) => judgeKey(t2.judge) === key);
      groups.set(key, { k: 0, n: 0, judge: vd.judge, acc: row && correct ? (label === 'appropriate_scaffold' ? row.acc : benchmarkAccuracy(row.items, label)) : null });
    }
    const g = groups.get(key);
    g.n++; if (vd.help === label) g.k++;
  }
  const gs = [...groups.values()], rate = mixedRate(labelled, gs, label === 'appropriate_scaffold' ? `${promptId}:${v}` : `${promptId}:${v}:${label}`);
  return rate && { ...rate, k: labelled.k + gs.reduce((a, g) => a + g.k, 0), judges: gs, correct };
}

// Whether a version has been evaluated, and with which judge.
// state: 'none' (not evaluated), 'stale' (some replies lack a verdict from the latest judge and a label; todo lists
// them), 'current' (every reply has a label or a verdict from the latest judge). perPoint: replies at each flagged
// point; tries: the fewest at any of them.
function versionStatus(lab, ix, promptId, v, judge = tutorJudge(lab), only = null) {
  const replies = versionReplies(lab, ix, promptId, v, only), perPoint = new Map(lab.points.filter((p) => isScoredPoint(ix, p.id) && (!only || only.point(p))).map((p) => [p.id, 0]));
  for (const r of replies) perPoint.set(r.pointId, (perPoint.get(r.pointId) || 0) + 1);
  const tries = perPoint.size ? Math.min(...perPoint.values()) : 0;
  if (!replies.length) return { state: 'none', replies, todo: [], judges: [], perPoint, tries };
  const judges = [...new Map(replies.map((r) => verdictFor(ix, r.id)?.judge).filter(Boolean).map((j) => [judgeKey(j), j])).values()];
  const todo = judge ? replies.filter((r) => !ix.label.has(r.id) && !verdictFor(ix, r.id, judge)) : [];
  return { state: todo.length ? 'stale' : 'current', replies, todo, judges, perPoint, tries };
}

// What evaluating versions (keys 'promptId:v') with the given tries does: that many new replies at each flagged point
// with no reply yet (add: [{ pointId, n }]; points that have replies are not topped up), and the latest judge on the
// replies it has not judged (todo). Versions with nothing to do are left out. A review-only version gets no new
// replies, only the judge.
function evaluationPlan(lab, ix, keys, tries, judge = tutorJudge(lab)) {
  return keys.map((key) => {
    const [pid, v] = key.split(':'), st = versionStatus(lab, ix, pid, Number(v), judge);
    const add = isReviewOnly(versionOf(lab, pid, Number(v))) ? [] : [...st.perPoint].filter(([, n]) => !n).map(([pointId]) => ({ pointId, n: tries }));
    const fresh = add.reduce((a, x) => a + x.n, 0);
    return { key, pid, v: Number(v), st, add, fresh, todo: st.todo, calls: fresh + st.todo.length, cost: fresh * 0.06 + st.todo.length * 0.03 };
  }).filter((x) => x.calls);
}

// The version to show when none is picked: the one run most recently, or else the one saved most recently.
function defaultExemplar(lab, ix) {
  const vs = promptsOf(lab, 'tutor').flatMap((p) => p.versions.filter((v) => !v.archived).map((v) => ({ key: `${p.id}:${v.v}`, saved: String(v.savedAt || ''),
    ran: versionExperiments(lab, p.id, v.v).filter((e) => (ix.byExp.get(e.id) || []).length).map((e) => String(e.runAt || '')).sort().at(-1) || '' })));
  return [...vs].sort((a, b) => b.ran.localeCompare(a.ran) || b.saved.localeCompare(a.saved))[0]?.key || null;
}

// A version's description can change; its text never does. A review-only version's description is read only.
function setVersionNote(lab, promptId, v, note) {
  const version = versionOf(lab, promptId, v);
  if (!version) throw new Error(`No version ${v} of ${promptId}`);
  if (isReviewOnly(version)) throw new Error(`Version ${v} of ${promptId} is review only, so its description cannot change.`);
  version.note = String(note || '').trim();
  return version;
}

// ---------- prompt versions ----------
// Saving text that matches an existing version returns that version; saved versions never change.
// Judge prompts only: confidence: false saves a version whose runs never ask the judge for its confidence, and
// fewShot: true one whose runs show the judge the labelled replies at the same point. The same text with different
// settings makes different versions.
function saveVersion(lab, promptId, text, note, { confidence = true, fewShot = false } = {}) {
  const p = lab.prompts.find((x) => x.id === promptId);
  if (!p) throw new Error(`No prompt ${promptId}`);
  if (p.locked) throw new Error(`${p.name} is locked: it records what students got. Save into another prompt.`);
  if (allReviewOnly(p)) throw new Error(`${p.name} is review only: its prompt is not in this lab. Make a new tutor instead.`);
  const set = p.role === 'judge' ? { confidence: confidence !== false, fewShot: fewShot === true } : judgeSettings(null);
  const f = fp(text), same = p.versions.find((x) => sameVersion(x, f, set));
  if (same) return { version: same, created: false };
  const version = { v: nextVersion(p), fp: f, text, savedAt: nowIso(), note: note || '', archived: false,
    ...(set.confidence ? {} : { confidence: false }), ...(set.fewShot ? { fewShot: true } : {}) };
  p.versions.push(version);
  return { version, created: true };
}
// A saved version with this fingerprint and these settings ({ confidence, fewShot }). A review-only version has no
// fingerprint, so it is never the same as text being saved.
const sameVersion = (x, f, set) => !!x.fp && x.fp === f && asksConfidence(x) === set.confidence && usesFewShot(x) === set.fewShot;
// The next version number. lastV remembers deleted numbers, so a number is never used twice.
const nextVersion = (p) => Math.max(p.lastV || 0, ...p.versions.map((x) => x.v)) + 1;

// What deleting a tutor version removes: its experiments, their replies, and the verdicts and labels on those replies.
function versionFootprint(lab, promptId, v) {
  const exps = lab.experiments.filter((e) => e.tutor?.promptId === promptId && e.tutor?.v === v), expIds = new Set(exps.map((e) => e.id));
  const replies = lab.replies.filter((r) => r.author?.kind === 'prompt' && ((r.author.promptId === promptId && r.author.v === v) || expIds.has(r.author.experimentId)));
  const ids = new Set(replies.map((r) => r.id));
  return { experiments: exps, replies, verdicts: lab.verdicts.filter((x) => ids.has(x.replyId)), labels: lab.labels.filter((l) => ids.has(l.replyId)) };
}
// Deletes a tutor version and its footprint. The prompt keeps the number in lastV; a prompt left with no versions goes.
function deleteVersion(lab, promptId, v) {
  const p = lab.prompts.find((x) => x.id === promptId);
  if (!p || p.role !== 'tutor') throw new Error('Only tutor prompt versions can be deleted.');
  const f = versionFootprint(lab, promptId, v), drop = (c, xs) => { const set = new Set(xs); lab[c] = lab[c].filter((x) => !set.has(x)); };
  drop('experiments', f.experiments); drop('replies', f.replies); drop('verdicts', f.verdicts); drop('labels', f.labels);
  p.lastV = Math.max(p.lastV || 0, ...p.versions.map((x) => x.v));
  p.versions = p.versions.filter((x) => x.v !== v);
  if (!p.versions.length) lab.prompts.splice(lab.prompts.indexOf(p), 1);
  return f;
}
// What making a tutor version review only touches: its experiments and their replies, which all stay.
function reviewOnlyFootprint(lab, promptId, v) {
  const experiments = lab.experiments.filter((e) => e.tutor?.promptId === promptId && e.tutor?.v === v);
  const replies = lab.replies.filter((r) => r.author?.kind === 'prompt' && r.author.promptId === promptId && r.author.v === v);
  return { experiments, replies };
}
// Removes a tutor version's text and fingerprint for good, so the lab can be shared without the prompt. Its replies,
// experiments, verdicts, labels and description stay; the description becomes read only.
function makeReviewOnly(lab, promptId, v) {
  const p = lab.prompts.find((x) => x.id === promptId), version = versionOf(lab, promptId, v);
  if (!version) throw new Error(`No version ${v} of ${promptId}`);
  if (p.role !== 'tutor') throw new Error('Only tutor prompt versions can be made review only.');
  if (isReviewOnly(version)) throw new Error(`${p.name} v${v} is already review only.`);
  delete version.text; delete version.fp;
  version.reviewOnly = true;
  return reviewOnlyFootprint(lab, promptId, v);
}
// Every tutor version review only: the lab file for judge work, with no tutor prompt in it. Returns how many changed.
function makeLabReviewOnly(lab) {
  let n = 0;
  for (const p of promptsOf(lab, 'tutor')) for (const v of p.versions) if (!isReviewOnly(v)) { makeReviewOnly(lab, p.id, v.v); n++; }
  return n;
}
// An evaluation is an experiment. Imported ones, and those of a locked prompt, record what students got and stay.
const canDeleteExperiment = (lab, e) => !!e && e.kind !== 'imported' && !lab.prompts.find((p) => p.id === e.tutor?.promptId)?.locked;
// What deleting an evaluation removes: the experiment, its replies, and the verdicts and labels on those replies.
function experimentFootprint(lab, id) {
  const replies = lab.replies.filter((r) => r.author?.kind === 'prompt' && r.author.experimentId === id), ids = new Set(replies.map((r) => r.id));
  return { experiments: lab.experiments.filter((e) => e.id === id), replies, verdicts: lab.verdicts.filter((x) => ids.has(x.replyId)), labels: lab.labels.filter((l) => ids.has(l.replyId)) };
}
// Deletes one evaluation and its footprint. The tutor version stays, so its points can be evaluated again.
function deleteExperiment(lab, id) {
  const e = lab.experiments.find((x) => x.id === id);
  if (!e) throw new Error(`No experiment ${id}`);
  if (!canDeleteExperiment(lab, e)) throw new Error(`${e.name} records what students got, so it can't be deleted.`);
  const f = experimentFootprint(lab, id), drop = (c, xs) => { const set = new Set(xs); lab[c] = lab[c].filter((x) => !set.has(x)); };
  drop('experiments', f.experiments); drop('replies', f.replies); drop('verdicts', f.verdicts); drop('labels', f.labels);
  return f;
}
// What deleting a judge removes: its verdicts (v given: that version's, null for those with no recorded version;
// undefined: every version's). Labels stay, as ground truth, but lose the link to a deleted verdict, and experiments
// stop naming it as their judge.
function judgeFootprint(lab, promptId, v) {
  const match = (j) => j?.promptId === promptId && (v === undefined || (j.v ?? null) === v);
  const verdicts = lab.verdicts.filter((x) => match(x.judge)), ids = new Set(verdicts.map((x) => x.id));
  return { verdicts, labels: lab.labels.filter((l) => ids.has(l.verdictId)), experiments: lab.experiments.filter((e) => match(e.judge)), match };
}
function deleteJudge(lab, promptId, v) {
  const p = lab.prompts.find((x) => x.id === promptId);
  if (!p || p.role !== 'judge') throw new Error('Only judge prompts can be deleted here.');
  const f = judgeFootprint(lab, promptId, v), ids = new Set(f.verdicts.map((x) => x.id));
  lab.verdicts = lab.verdicts.filter((x) => !ids.has(x.id));
  for (const l of f.labels) delete l.verdictId;
  for (const e of f.experiments) e.judge = null;
  const pick = lab.config?.tutorJudge;
  if (pick?.promptId === promptId && (v === undefined || pick.v === v)) delete lab.config.tutorJudge;
  if (v === undefined) lab.prompts.splice(lab.prompts.indexOf(p), 1);
  else if (v != null) {
    p.lastV = Math.max(p.lastV || 0, ...p.versions.map((x) => x.v));
    p.versions = p.versions.filter((x) => x.v !== v);
    if (!p.versions.length) lab.prompts.splice(lab.prompts.indexOf(p), 1);
  }
  return f;
}
// Committing a judge version gives it its one run on the test set. The commit is recorded before the run, so a
// stopped run can finish later through testPlan. A version is committed once, with the judge model of the time.
function commitJudge(lab, promptId, v, model) {
  const p = lab.prompts.find((x) => x.id === promptId), version = versionOf(lab, promptId, v);
  if (!version || p.role !== 'judge') throw new Error(`No judge version ${promptId} v${v}`);
  if (version.committed) throw new Error(`${p.name} v${v} was committed on ${version.committed.at.slice(0, 10)}. A version is committed once.`);
  if (version.archived) throw new Error(`${p.name} v${v} is archived.`);
  version.committed = { at: nowIso(), model };
  return version;
}

function newPrompt(lab, role, name, text, opts) {
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'prompt';
  let unique = id, i = 2;
  while (lab.prompts.some((p) => p.id === unique)) unique = `${id}-${i++}`;
  const p = { id: unique, role, name, note: '', versions: [] };
  lab.prompts.push(p);
  saveVersion(lab, unique, text, 'First version', opts);
  return p;
}

// ---------- the top bar ----------
// exemplar: the selected tutor version ('promptId:v'), which Review shows.
function stageCounts(lab, ix, exemplar = null) {
  const j = latestJudge(lab), tj = tutorJudge(lab);
  const tutorVersions = promptsOf(lab, 'tutor').flatMap((p) => p.versions.filter((v) => !v.archived).map((v) => ({ p, v })));
  return {
    tutor: tutorVersions.filter(({ p, v }) => versionStatus(lab, ix, p.id, v.v, tj).state !== 'current').length,
    review: exemplar ? reviewQueue(lab, ix, { version: exemplar }).length : 0,
    judge: j ? unjudgedLabelled(lab, ix, j).length : 0,
  };
}
// ---------- checks ----------
function validate(lab) {
  const errors = [], warnings = [];
  const err = (t) => errors.push(t), warn = (t) => warnings.push(t);
  if (!lab || typeof lab !== 'object') return { errors: ['The file is not a lab file.'], warnings };
  if (lab.schema !== SCHEMA) err(`The file says schema "${lab.schema}", but this lab reads "${SCHEMA}".`);
  for (const c of COLLECTIONS) if (!Array.isArray(lab[c])) err(`"${c}" is missing or is not a list.`);
  if (errors.length) return { errors, warnings };
  for (const c of COLLECTIONS) {
    const seen = new Set();
    for (const x of lab[c]) { if (!x.id) err(`A record in ${c} has no id.`); else if (seen.has(x.id)) err(`Two records in ${c} have the id "${x.id}".`); seen.add(x.id); }
  }
  const ix = indexLab(lab), help = Object.keys(lab.config?.helpLabels || DEFAULT_CONFIG.helpLabels);
  const versionOk = (promptId, v, role) => {
    const p = ix.prompt.get(promptId);
    if (!p) return `prompt "${promptId}" does not exist`;
    if (role && p.role !== role) return `prompt "${promptId}" is a ${p.role} prompt, not a ${role} prompt`;
    if (v == null) return role === 'judge' ? null : 'it names no prompt version';
    return p.versions.some((x) => x.v === v) ? null : `prompt "${promptId}" has no version ${v}`;
  };
  for (const p of lab.prompts) {
    if (!['tutor', 'judge'].includes(p.role)) err(`Prompt "${p.id}" has role "${p.role}"; use tutor or judge.`);
    if (p.locked != null && typeof p.locked !== 'boolean') err(`Prompt "${p.id}" has locked "${p.locked}"; use true or false.`);
    if (p.lastV != null && !Number.isInteger(p.lastV)) err(`Prompt "${p.id}" has lastV "${p.lastV}"; use a whole number.`);
    const vs = new Set();
    for (const v of p.versions || []) {
      if (vs.has(v.v)) err(`Prompt "${p.id}" has two versions numbered ${v.v}.`);
      vs.add(v.v);
      if (v.reviewOnly != null) {
        if (v.reviewOnly !== true || p.role !== 'tutor') err(`Prompt "${p.id}" version ${v.v} has reviewOnly "${v.reviewOnly}"; leave it out, or use true on a tutor prompt.`);
        if (v.text != null || v.fp != null) err(`Prompt "${p.id}" version ${v.v} is review only but still has its text or fingerprint.`);
      } else if (v.fp !== fp(v.text || '')) err(`Prompt "${p.id}" version ${v.v} has a fingerprint that does not match its text.`);
      if (v.confidence != null && (p.role !== 'judge' || v.confidence !== false)) err(`Prompt "${p.id}" version ${v.v} has confidence "${v.confidence}"; leave it out, or use false on a judge prompt.`);
      if (v.fewShot != null && (p.role !== 'judge' || v.fewShot !== true)) err(`Prompt "${p.id}" version ${v.v} has fewShot "${v.fewShot}"; leave it out, or use true on a judge prompt.`);
      if (v.committed != null && (p.role !== 'judge' || typeof v.committed.at !== 'string' || typeof v.committed.model !== 'string')) err(`Prompt "${p.id}" version ${v.v} has a commit that is not { at, model } on a judge prompt.`);
    }
  }
  for (const c of lab.chats) for (const m of c.context?.metadata || []) if (RESERVED_FIELDS.includes(m.name)) err(`Chat "${c.id}" has a metadata item called ${m.name}, a name kept for {Session.${m.name}}.`);
  if (lab.config?.tutorJudge != null) { const why = versionOk(lab.config.tutorJudge.promptId, lab.config.tutorJudge.v, 'judge') || (lab.config.tutorJudge.v == null ? 'it names no version' : null); if (why) err(`config.tutorJudge cannot be used: ${why}.`); }
  for (const c of lab.chats) if (c.split != null && c.split !== 'test') err(`Chat "${c.id}" has split "${c.split}"; leave it out, or use "test".`);
  for (const c of lab.chats) if (c.dataset != null && (typeof c.dataset !== 'string' || !c.dataset.trim())) err(`Chat "${c.id}" has a dataset that is not a name; leave it out, or name where the chat came from.`);
  for (const pt of lab.points) {
    if (!ix.chat.has(pt.chatId)) err(`Point "${pt.id}" names chat "${pt.chatId}", which does not exist.`);
    else if (!pt.history && !ix.chat.get(pt.chatId).messages.some((m) => m.turn === pt.turn)) warn(`Point "${pt.id}" is at turn ${pt.turn}, which chat "${pt.chatId}" does not have.`);
  }
  for (const e of lab.experiments) {
    if (!EXP_KINDS.includes(e.kind)) err(`Experiment "${e.id}" has kind "${e.kind}"; use ${EXP_KINDS.join(' or ')}.`);
    if (e.tutor) { const m = versionOk(e.tutor.promptId, e.tutor.v, 'tutor'); if (m) err(`Experiment "${e.id}": ${m}.`); }
    if (e.judge) { const m = versionOk(e.judge.promptId, e.judge.v, 'judge'); if (m) err(`Experiment "${e.id}" judge: ${m}.`); }
  }
  for (const r of lab.replies) {
    if (r.pointId && !ix.point.has(r.pointId)) err(`Reply "${r.id}" names point "${r.pointId}", which does not exist.`);
    if (!ix.chat.has(r.chatId)) err(`Reply "${r.id}" names chat "${r.chatId}", which does not exist.`);
    else if (r.contextN != null && !ix.chat.get(r.chatId).earlierContexts?.some((x) => x.n === r.contextN)) err(`Reply "${r.id}" names earlier context ${r.contextN} of chat "${r.chatId}", which it does not have.`);
    const a = r.author;
    if (a?.kind === 'sme') { if (!a.name) err(`Reply "${r.id}" is by a subject matter expert with no name.`); }
    else if (a?.kind === 'prompt') {
      const m = versionOk(a.promptId, a.v, 'tutor'); if (m) err(`Reply "${r.id}": ${m}.`);
      if (!ix.exp.has(a.experimentId)) err(`Reply "${r.id}" names experiment "${a.experimentId}", which does not exist.`);
    } else err(`Reply "${r.id}" has no author: link it to a prompt version or to "${SME}".`);
  }
  for (const v of lab.verdicts) {
    if (!ix.reply.has(v.replyId)) err(`Verdict "${v.id}" names reply "${v.replyId}", which does not exist.`);
    else if (v.contextN != null && !ix.chat.get(ix.reply.get(v.replyId).chatId)?.earlierContexts?.some((x) => x.n === v.contextN)) err(`Verdict "${v.id}" names earlier context ${v.contextN}, which its chat does not have.`);
    if (v.judge?.anchors != null && v.judge.anchors !== false) err(`Verdict "${v.id}" has anchors "${v.judge.anchors}"; leave it out, or use false.`);
    const m = v.judge ? versionOk(v.judge.promptId, v.judge.v, 'judge') : 'it names no judge';
    if (m) err(`Verdict "${v.id}": ${m}.`);
    if (!help.includes(v.help)) err(`Verdict "${v.id}" has help "${v.help}", which is not one of the help labels.`);
    if (v.probs != null) {
      const ps = Object.entries(v.probs), sum = ps.reduce((a, [, x]) => a + x, 0);
      if (ps.some(([k, x]) => !help.includes(k) || typeof x !== 'number' || x < 0 || x > 1) || Math.abs(sum - 1) > 0.01) err(`Verdict "${v.id}" has probabilities that are not help labels with values from 0 to 1 summing to 1.`);
    }
  }
  const labelled = new Set();
  for (const l of lab.labels) {
    if (!ix.reply.has(l.replyId)) err(`Label "${l.id}" names reply "${l.replyId}", which does not exist.`);
    if (labelled.has(l.replyId)) err(`Reply "${l.replyId}" has more than one label.`);
    labelled.add(l.replyId);
    if (l.value != null && !help.includes(l.value)) err(`Label "${l.id}" has value "${l.value}", which is not one of the help labels.`);
    if (!JUDGEMENTS.includes(l.judgement)) err(`Label "${l.id}" has judgement "${l.judgement}"; use ${JUDGEMENTS.join(', ')}.`);
    if (l.judgement === 'unsure' && l.value != null) err(`Label "${l.id}" is unsure but has a value.`);
    if (l.judgement !== 'unsure' && l.value == null) err(`Label "${l.id}" has no value.`);
    if (l.verdictId && !ix.verdict.has(l.verdictId)) err(`Label "${l.id}" names verdict "${l.verdictId}", which does not exist.`);
  }
  return { errors, warnings };
}

const counts = (lab) => Object.fromEntries(COLLECTIONS.map((c) => [c, lab?.[c]?.length || 0]));

// ---------- merge ----------
// Adds the incoming file's records to the current lab. Prompt versions are matched by fingerprint and judge settings,
// or by number when either is review only (the one here is kept, so a review-only version stays so), and renumbered
// where needed, with every reference to them rewritten. A record whose id exists with different content is a
// conflict: the current one is kept. Returns { lab, added, conflicts } and leaves both inputs untouched.
function merge(current, incoming) {
  const lab = JSON.parse(JSON.stringify(current)), inc = JSON.parse(JSON.stringify(incoming));
  const added = Object.fromEntries(COLLECTIONS.map((c) => [c, 0])), conflicts = [];
  const remap = new Map(); // `${promptId}:${v}` -> new v
  for (const p of inc.prompts || []) {
    const mine = lab.prompts.find((x) => x.id === p.id);
    if (!mine) { lab.prompts.push(p); added.prompts++; continue; }
    if (mine.role !== p.role) { conflicts.push(`Prompt "${p.id}" is a ${mine.role} prompt here but a ${p.role} prompt in the file, so its versions were not added.`); continue; }
    for (const v of p.versions) {
      const same = isReviewOnly(v) || mine.versions.some((x) => x.v === v.v && isReviewOnly(x))
        ? mine.versions.find((x) => x.v === v.v) : mine.versions.find((x) => sameVersion(x, v.fp, judgeSettings(v)));
      if (same) { if (v.committed && !same.committed) same.committed = v.committed; remap.set(`${p.id}:${v.v}`, same.v); continue; }
      const nv = nextVersion(mine);
      remap.set(`${p.id}:${v.v}`, nv);
      mine.versions.push({ ...v, v: nv });
    }
  }
  const fix = (ref) => { if (ref && ref.v != null && remap.has(`${ref.promptId}:${ref.v}`)) ref.v = remap.get(`${ref.promptId}:${ref.v}`); };
  for (const e of inc.experiments || []) { fix(e.tutor); fix(e.judge); }
  for (const r of inc.replies || []) if (r.author?.kind === 'prompt') fix(r.author);
  for (const v of inc.verdicts || []) fix(v.judge);
  for (const c of COLLECTIONS.filter((c) => c !== 'prompts')) {
    const have = new Map(lab[c].map((x) => [x.id, x]));
    const labelled = c === 'labels' ? new Map(lab.labels.map((l) => [l.replyId, l])) : null;
    for (const x of inc[c] || []) {
      const mine = have.get(x.id);
      if (mine) { if (JSON.stringify(mine) !== JSON.stringify(x)) conflicts.push(`${c}: "${x.id}" differs from the one already here; the one here was kept.`); continue; }
      if (labelled?.has(x.replyId)) { conflicts.push(`labels: reply "${x.replyId}" already has a label here; that one was kept.`); continue; }
      lab[c].push(x); added[c]++;
    }
  }
  for (const [k, q] of Object.entries(inc.questions || {})) if (!lab.questions[k]) lab.questions[k] = q;
  return { lab, added, conflicts };
}

