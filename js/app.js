// State, the top bar, events, dialogs and runs. Views for each stage are in stages.js; the prompt editor in editor.js.

const STAGES = [
  ['import', 'Import'], ['data', 'Data'], ['tutor', 'Tutor'], ['review', 'Review'], ['judge', 'Judge'], ['export', 'Export'],
];

const S = {
  work: null, ix: null, stage: 'import', pending: null, modal: null, note: '', job: null,
  undo: null, // the last logged action, which the notice row can undo: { text, before (the lab as JSON), id (its log entry) } labeling: null, deleting: null,
  exemplar: null, // the selected tutor version, 'promptId:v'; kept in this browser (LOCAL.exemplar)
  review: { version: null, help: '', split: 'train', reviewed: 'no', order: 'confidence', replyId: null, all: false, earlier: false, validated: false, compare: '', target: 'a', why: new Set() },
  editor: {},
  judge: { key: null, split: 'dev', run: '', source: null, at: 0, show: 'differ', label: '', order: 'confidence', hist: false },
  data: { closed: new Set(), experiments: true, chat: null, editing: null, removing: null, meta: false, field: null, golden: null, relabel: null, removingGolden: null },
  tutor: { sel: [], tries: 1, show: { over_scaffold: false, under_scaffold: false }, correct: false },
  // The session-data filter Tutor and Review share, so a change on one page holds on the other: on (the switch), keys
  // (what a reply's conversation must have had, for needFilter; null for the selected version's default) and open
  // (the Configure panel).
  need: { on: false, keys: null, open: false },
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'date unknown');
const fmtPct = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const lab = () => S.work.lab;

function notice(text) { S.note = text; }

// Every change to the lab goes through here, and keeps the working copy. entry ({ kind, text }, LOG_KINDS): the
// person's action, which goes in the change log as one item and can be undone from the notice row until the next
// logged change. Without an entry, the change belongs to the run going on (S.job), whose one log item counts it.
// fn returning false means nothing changed, so nothing is logged. entry.noUndo: the action cannot be undone (Make
// review only), so no copy of the lab from before it is kept, and the Undo of an earlier action goes too.
function change(fn, entry) {
  const W = S.work, before = entry && !entry.noUndo && !S.job ? JSON.stringify(W.lab) : null;
  const out = fn(W.lab);
  if (out !== false) {
    // An older notice gives way, so the row shows this action and its Undo; the action may set its own notice after.
    if (entry) { const e = logEntry(W.log, entry); S.undo = before ? { text: entry.text, before, id: e.id, replyId: S.review.replyId } : null; S.note = ''; }
    else if (S.job?.entry) S.job.entry.n++;
    else logEntry(W.log, { kind: 'Settings', text: 'Changed the lab.' });
  }
  reindex();
  saveWork(W);
  return out;
}
// How many logged actions are not exported yet.
const unexported = () => S.work?.log?.length || 0;
// A working copy kept by an older lab has a count of changes and no log.
function upgradeWork(w) {
  if (!w.log) w.log = w.changes ? [{ id: 'c-earlier', kind: 'Earlier changes', text: `Changes made before the lab kept a change log (${w.changes})`, n: w.changes, at: w.importedAt }] : [];
  delete w.changes;
  return w;
}
function reindex() { if (upgradeLab(S.work.lab)) saveWork(S.work); S.ix = indexLab(S.work.lab); setConfig(S.work.lab.config); }

// The selected tutor version: the one picked in this browser if it still exists, otherwise the one run most recently.
function exemplarKey() {
  if (!S.work) return null;
  const ok = (k) => k && S.ix.prompt.get(k.split(':')[0])?.versions.some((v) => String(v.v) === k.split(':')[1] && !v.archived);
  if (!ok(S.exemplar)) S.exemplar = ok(localGet(LOCAL.exemplar)) ? localGet(LOCAL.exemplar) : defaultExemplar(lab(), S.ix);
  return S.exemplar;
}
function setExemplar(key) {
  S.exemplar = key;
  localSet(LOCAL.exemplar, key);
  S.review = { ...S.review, replyId: null };
  S.labeling = null;
}

function claudeCfg() {
  const c = lab().config;
  return { apiKey: localGet(LOCAL.key), models: c.models, effort: c.effort };
}

// ---------- the top bar ----------
function topBar() {
  const has = !!S.work, ex = has ? exemplarKey() : null, counts = has ? stageCounts(lab(), S.ix, ex) : {};
  // Only Judge has a count. Tutor and Review have none: labelling is open-ended, and the Tutor page shows each
  // version's evaluation itself.
  const badge = (id) => {
    if (!has) return '';
    if (id === 'import') return '<span class="tick">✓</span>';
    if (id === 'export') return unexported() ? `<span class="badge warn">${unexported()} not exported</span>` : '<span class="tick">✓</span>';
    return counts[id] && id === 'judge' ? `<span class="badge">${counts[id]}</span>` : '';
  };
  const off = (id) => (!has && id !== 'import') || (id === 'review' && !ex);
  const btn = ([id, name]) => `<button class="stage ${S.stage === id ? 'on' : 'secondary outline'}" ${S.stage === id ? 'aria-current="page"' : ''} data-act="stage" data-v="${id}" ${off(id) ? `disabled ${id === 'review' && has ? 'title="Pick a tutor version on the Tutor page first"' : ''}` : ''}>${name}${badge(id)}</button>`;
  const job = S.job ? `<span class="job">${esc(S.job.label)}: ${S.job.done} of ${S.job.total}${S.job.errors ? `, ${S.job.errors} failed` : ''} · $${S.job.cost.toFixed(2)} <button class="btn quiet secondary outline" data-act="job-stop">Stop</button></span>` : '';
  return `<header>
    <nav class="loop container">
      <ul><li>${btn(STAGES[0])}</li><li class="dot">·</li><li>${btn(STAGES[1])}</li><li class="sep">│</li>
        <li class="cycle" title="Tutor and Review form a loop: evaluate a version, review its replies, and go again.">↻ ${STAGES.slice(2, 4).map(btn).join('<span class="dot">·</span>')} ↻</li>
        <li class="sep">│</li><li>${btn(STAGES[4])}</li><li class="sep">│</li><li>${btn(STAGES[5])}</li></ul>
      <span class="spacer"></span>
      <ul>${job ? `<li>${job}</li>` : ''}<li><button class="btn quiet secondary outline" data-act="settings" title="API key and models">Settings${localGet(LOCAL.key) ? '' : ' <span class="badge warn">no key</span>'}</button></li></ul>
    </nav>
    ${has && workKept === false ? '<div class="notice warnbox container">This browser cannot keep the working copy between visits, so your work is lost when the page closes. Export before you leave, or open index.html in Chrome.</div>' : ''}
    ${noticeRow()}
  </header>`;
}

// The notice row: the last message, and Undo for the last logged action while no run is going.
function noticeRow() {
  const u = S.undo && !S.job ? S.undo : null, text = S.note || u?.text;
  if (!text) return '';
  return `<div class="notice container"><span>${esc(text)}</span>${u ? '<a href="#" data-act="undo">Undo</a>' : ''}<a href="#" data-act="dismiss">Dismiss</a></div>`;
}

function render() {
  if (S.stage === 'review' && !exemplarKey()) S.stage = 'tutor';
  const view = { import: viewImport, data: viewData, review: viewReview, judge: viewJudge, tutor: viewTutor, export: viewExport }[S.stage] || viewTutor;
  const scroll = window.scrollY;
  const body = view();
  document.getElementById('app').innerHTML = topBar() + `<main class="container">${body}</main>` + (S.modal ? modal() : '');
  window.scrollTo(0, scroll);
}

// ---------- dialogs ----------
function modal() {
  const m = S.modal;
  const body = m.kind === 'settings' ? modalSettings() : m.kind === 'sent' ? modalSent(m.replyId, m.part) : m.kind === 'confirm' ? modalConfirm(m) : '';
  return `<dialog open class="veil" data-act="close-modal"><article class="modal" data-stop>${body}</article></dialog>`;
}

function modalConfirm(m) {
  return `<h2>${esc(m.title)}</h2><p>${esc(m.text)}</p><footer>
    ${m.extra ? `<button class="btn secondary outline" data-act="${m.extra.act}">${esc(m.extra.label)}</button>` : ''}
    <button class="btn secondary outline" data-act="close-modal">Cancel</button><button class="btn danger outline" data-act="${m.act}">${esc(m.ok)}</button></footer>`;
}

function modalSettings() {
  const c = (S.work && lab()?.config) || DEFAULT_CONFIG, opts = (sel) => c.modelChoices.map((m) => `<option ${m === sel ? 'selected' : ''}>${esc(m)}</option>`).join('');
  return `<h2>Settings</h2>
    <p class="muted">Your API key is stored in your local browser and is never exported in the lab file. Username, models and effort are included in the lab file.</p>
    <details class="key-help"><summary>What does this mean?</summary>
      <p class="muted">On Chrome or Edge, your locally stored API key is accessible in your browser to any page with the same origin.
      If you're running the lab locally as file://.../index.html, any other local file could access your key.
      If you're accessing the prompt lab via eedi.github.io pages, your API key could be accessed by another eedi.github.io page (if you visit it).
      If you're hosting a local web server (http://localhost:&lt;port&gt;), another local server on the same port could access your key.</p>
    </details>
    <label class="field">Claude API key<input type="password" id="set-key" value="${esc(localGet(LOCAL.key))}" placeholder="sk-ant-…" autocomplete="off"></label>
    ${localGet(LOCAL.key) ? '<div class="row"><button class="btn secondary outline" data-act="settings-remove-key">Remove key</button></div>' : ''}
    <label class="field">Username, saved on the labels you add<input id="set-name" value="${esc(localGet(LOCAL.name))}" placeholder="Lab user"></label>
    ${S.work ? `<div class="grid3 grid">
      <label class="field">Tutor model<select id="set-tutor">${opts(c.models.tutor)}</select></label>
      <label class="field">Judge model<select id="set-judge">${opts(c.models.judge)}</select></label>
      <label class="field">Tutor effort<select id="set-effort">${['low', 'medium', 'high'].map((e) => `<option ${e === c.effort ? 'selected' : ''}>${e}</option>`).join('')}</select></label>
      <label class="field">Requests at once<input type="number" id="set-conc" min="1" max="20" value="${c.concurrency}"></label>
    </div>` : '<p class="muted">Import a lab file to choose models.</p>'}
    <footer><button class="btn secondary outline" data-act="close-modal">Cancel</button><button class="btn primary" data-act="settings-save">Save</button></footer>`;
}

// The exact requests behind a reply, rebuilt from what the lab file saved.
function sentRequests(replyId) {
  const L = lab(), ix = S.ix, r = ix.reply.get(replyId), exp = ix.exp.get(r.author?.experimentId);
  const ctx = contextAt(ix, r.chatId, r.contextN), history = replyHistory(L, r, ix), prompt = replyPromptText(L, r, ix);
  const cfg = { apiKey: '', models: { ...L.config.models, tutor: exp?.model || L.config.models.tutor }, effort: exp?.effort || L.config.effort };
  const reviewOnly = r.author?.kind === 'prompt' && isReviewOnly(versionOf(L, r.author.promptId, r.author.v));
  const tutor = prompt == null ? null : { parts: systemParts(prompt, ctx), body: tutorRequest(cfg, prompt, ctx, history) };
  const v = verdictFor(ix, r.id), jv = v?.judge?.v != null ? versionOf(L, v.judge.promptId, v.judge.v) : null;
  const judge = v && jv ? judgeRequest({ ...cfg, models: { ...cfg.models, judge: v.judge.model } }, jv.text,
    { ctxText: contextAt(ix, r.chatId, v.contextN), history, reply: r.text, anchors: r.pointId && usedAnchors(v.judge) ? anchorsFor(L, r.pointId, r.id, ix) : null }, { confidence: !!v.probs }) : null;
  return { r, exp, tutor, judge, v, reviewOnly };
}

// part: 'tutor' for the tutor request only, 'judge' for the judge request only, or null for both.
function modalSent(replyId, part = null) {
  const { r, exp, tutor, judge, v, reviewOnly } = sentRequests(replyId);
  const partsHtml = tutor ? tutor.parts.map((p) => (p.from ? `<mark title="${esc(p.from)}">${esc(p.t)}</mark>` : esc(p.t))).join('') : '';
  const msgs = tutor ? tutor.body.messages.map((m) => `<div class="msg ${m.role === 'assistant' ? 'tutor' : 'student'}"><b>${m.role}</b> ${esc(m.content)}</div>`).join('') : '';
  const showTutor = part !== 'judge', showJudge = part !== 'tutor';
  return `<h2>${part === 'judge' ? 'Judge prompt' : part === 'tutor' ? 'Tutor prompt' : 'Prompt'}</h2>
    ${!showTutor ? '' : `${reviewOnly ? `<p>${esc(REVIEW_ONLY_NOTE)} The tutor request cannot be shown.</p>` : ''}${r.author?.kind === 'sme' ? `<p>A ${esc(r.author.name)} wrote this reply${r.author.technique ? ` (${esc(r.author.technique)})` : ''}, so no tutor request was sent.</p>` : ''}
    ${exp?.kind === 'imported' && tutor ? `<p class="warnbox">This reply came from ${esc(exp.name)}, not from the lab. The request below is how the lab would send the same prompt and chat. ${esc(exp.source || '')}</p>` : ''}
    ${tutor ? `<p class="muted">Model ${esc(tutor.body.model)}${tutor.body.output_config ? `, effort ${esc(tutor.body.output_config.effort)}` : ''}. Highlighted text came from the chat's session data; hover to see where.</p>
      <h3>System prompt</h3><pre class="sent">${partsHtml}</pre><h3>Messages</h3>${msgs}` : ''}`}
    ${!showJudge ? '' : `${part ? '' : '<h3>Judge</h3>'}${judge ? `<p class="muted">${esc(judgeName(lab(), v.judge))}</p>${v.probs ? `<details><summary>System prompt, with the confidence instruction at the end</summary><pre class="sent">${esc(judge.system)}</pre></details>` : ''}<pre class="sent">${esc(judge.messages[0].content)}</pre>`
      : v ? `<p>${esc(judgeName(lab(), v.judge))}: the judge prompt was not recorded with this verdict, so its request cannot be rebuilt.</p>` : '<p>Not judged yet.</p>'}`}
    <footer><button class="btn secondary outline" data-act="sent-download" data-id="${esc(replyId)}">Download the requests (JSON)</button><button class="btn secondary outline" data-act="close-modal">Close</button></footer>`;
}

// ---------- runs ----------
// A run is one item in the change log (log: { kind, text }), however many replies and verdicts it writes, and can be
// undone as a whole when it ends, unless another logged change came after it started.
function startJob(label, total, log) {
  const ctrl = new AbortController(), W = S.work;
  S.job = { label, total, done: 0, errors: 0, stopped: 0, cost: 0, ctrl, lastError: '' };
  if (log) { S.job.before = JSON.stringify(W.lab); S.job.entry = logEntry(W.log, { ...log, n: 0 }); S.undo = null; }
  return S.job;
}
function endJob(job) {
  if (S.job === job) S.job = null;
  const W = S.work, e = job.entry;
  if (e && !e.n) W.log.splice(W.log.indexOf(e), 1);
  else if (e) { e.text = `${e.text} (${plural(e.n, 'update')})`; S.undo = W.log.at(-1) === e ? { text: e.text, before: job.before, id: e.id } : null; }
  saveWork(W);
  const finished = job.done - job.errors - job.stopped;
  if (job.lastError) notice(`${job.label}: ${job.errors} failed${job.stopped ? `, and the run stopped after ${finished} of ${job.total}` : ''}. Last error: ${job.lastError}`);
  else if (job.stopped) notice(`${job.label}: stopped after ${finished} of ${job.total}.`);
  render();
}
let renderTimer = null;
const renderSoon = () => { clearTimeout(renderTimer); renderTimer = setTimeout(render, 250); };
const fatal = (e) => ['auth', 'network', 'model', 'stopped'].includes(e.kind);
// A request cut off by Stop, or by another request's fatal error, is not a failure of its own: counting it would
// hide the error that stopped the run behind "Stopped".
function jobError(job, e) {
  if (e.kind === 'stopped' || e.name === 'AbortError') { job.stopped++; return; }
  job.errors++; job.lastError = e.message;
  if (fatal(e)) job.ctrl.abort();
}

function addReplyAndVerdict(expId, reply, verdict) {
  change((L) => {
    L.replies.push(reply);
    if (verdict) L.verdicts.push(verdict);
  });
}

// judge.anchors false is recorded on the verdict, so it stays apart from verdicts made with anchors.
function verdictRecord(replyId, judge, v, model = lab().config.models.judge) {
  const { cost, ...verdict } = v; // the run counts the cost; the verdict does not keep it
  return { id: uid('v'), replyId, judge: { promptId: judge.promptId, v: judge.v, model, ...(usedAnchors(judge) ? {} : { anchors: false }) }, ...verdict };
}
// The labelled replies at a point that the judge sees, unless the judge runs without them.
const judgeAnchors = (L, judge, pointId, skipReplyId, ix) => (pointId && usedAnchors(judge) ? anchorsFor(L, pointId, skipReplyId, ix) : null);

// Test points: each job { id, s } (a point and a try) gets a tutor reply, judged by the evaluation judge (tutorJudge).
async function runPoints(exp, promptText, jobs, job) {
  const cfg = claudeCfg(), L = lab(), judge = tutorJudge(L);
  await pool(jobs, L.config.concurrency, async ({ id, s }) => {
    if (job.ctrl.signal.aborted) return;
    const ix = S.ix, point = ix.point.get(id), chat = ix.chat.get(point.chatId), ctx = contextText(chat), history = pointHistory(L, point, ix);
    try {
      const t = await tutorReply(cfg, promptText, ctx, history, job.ctrl.signal);
      const reply = { id: uid('r'), pointId: id, chatId: chat.id, sample: s, text: t.text,
        author: { kind: 'prompt', promptId: exp.tutor.promptId, v: exp.tutor.v, experimentId: exp.id }, ms: t.ms, cost: t.cost, checks: codeChecks(t.text) };
      job.cost += t.cost;
      let verdict = null;
      try {
        const v = await judgeReply(cfg, judge.text, { ctxText: ctx, history, reply: t.text, anchors: judgeAnchors(L, judge, id, null, S.ix) }, job.ctrl.signal, { confidence: judge.confidence !== false });
        verdict = verdictRecord(reply.id, judge, v); job.cost += v.cost;
      } catch (e) { jobError(job, e); }
      addReplyAndVerdict(exp.id, reply, verdict);
    } catch (e) { jobError(job, e); }
    job.done++;
    renderSoon();
  });
}

function newExperiment(fields) {
  const L = lab(), judge = tutorJudge(L);
  const exp = { id: uid('exp'), kind: 'points', judge: { promptId: judge.promptId, v: judge.v, model: L.config.models.judge, ...(usedAnchors(judge) ? {} : { anchors: false }) },
    model: L.config.models.tutor, effort: L.config.effort, runAt: nowIso(), source: 'Run in the lab', ...fields };
  change((L2) => L2.experiments.push(exp));
  return exp;
}

// Evaluate tutor versions (keys 'promptId:v') in one job, at the flagged points with the chosen number of tries
// (evaluationPlan): new replies at the points with none, and the evaluation judge on replies it has not judged.
async function startEvaluate(keys) {
  const L = lab(), judge = tutorJudge(L), tries = S.tutor.tries;
  if (!judge) return notice('Add a judge prompt in Judge first.');
  if (!localGet(LOCAL.key)) { S.modal = { kind: 'settings' }; return notice('Add your Claude API key to evaluate.'); }
  const plan = evaluationPlan(L, S.ix, keys, tries, judge);
  if (!plan.length) return notice(`Every version you chose has ${plural(tries, 'try', 'tries')} at each flagged point and is up to date with the evaluation judge.`);
  const names = plan.map((x) => `${S.ix.prompt.get(x.pid).name} v${x.v}`).join(', ');
  const job = startJob(`Evaluating ${plural(plan.length, 'version')}`, plan.reduce((a, x) => a + x.calls, 0), { kind: 'Evaluations', text: `Evaluated ${names}` });
  render();
  for (const x of plan) {
    if (job.ctrl.signal.aborted) break;
    const p = S.ix.prompt.get(x.pid), version = p.versions.find((y) => y.v === x.v);
    if (x.fresh && isReviewOnly(version)) throw new Error(`${p.name} v${x.v} is review only, so it cannot make new replies.`);
    if (x.todo.length) await runRejudge(x.todo, judge, job);
    if (x.fresh && !job.ctrl.signal.aborted) {
      const exp = newExperiment({ name: `${p.name} v${x.v} · test points`, kind: 'points', tutor: { promptId: x.pid, v: x.v }, samples: Math.max(...x.add.map((a) => a.n)), pointIds: x.add.map((a) => a.pointId) });
      await runPoints(exp, version.text, x.add.flatMap((a) => Array.from({ length: a.n }, (_, s) => ({ id: a.pointId, s }))), job);
    }
  }
  S.tutor.sel = S.tutor.sel.filter((k) => !plan.some((x) => x.key === k));
  endJob(job);
}

// A judge on replies that already exist: labelled replies (for its accuracy) or a version's replies. model:
// the judge model, when it is not the one in Settings (a committed version keeps the model it was committed with).
async function runRejudge(replies, judge, job, model = lab().config.models.judge) {
  const L = lab(), base = claudeCfg(), cfg = { ...base, models: { ...base.models, judge: model } };
  await pool(replies, L.config.concurrency, async (r) => {
    if (job.ctrl.signal.aborted) return;
    const ix = S.ix, ctx = contextText(ix.chat.get(r.chatId)), history = replyHistory(L, r, ix);
    try {
      const v = await judgeReply(cfg, judge.text, { ctxText: ctx, history, reply: r.text, anchors: judgeAnchors(L, judge, r.pointId, r.id, ix) }, job.ctrl.signal, { confidence: judge.confidence !== false });
      job.cost += v.cost;
      change((L2) => L2.verdicts.push(verdictRecord(r.id, judge, v, model)));
    } catch (e) { jobError(job, e); }
    job.done++;
    renderSoon();
  });
}

// Judge every labelled train reply the picked judge version (or the latest) has not judged, so its accuracy is
// measured on all the labels.
async function startRejudge() {
  const L = lab(), judge = trainJudge(L, S.judge.run);
  if (!judge) return notice('Add a judge prompt first.');
  if (!localGet(LOCAL.key)) { S.modal = { kind: 'settings' }; return notice('Add your Claude API key to run the judge.'); }
  const todo = unjudgedLabelled(L, S.ix, judge);
  const job = startJob(`Judging with v${judge.v}`, todo.length, { kind: 'Judge', text: `Judged ${plural(todo.length, 'labelled train reply', 'labelled train replies')} with v${judge.v}` });
  render();
  await runRejudge(todo, judge, job);
  endJob(job);
}

// A judge version on the held-out test set (key 'promptId:v'). commit: record the commit first, with the judge model
// in Settings; otherwise finish a committed version's run on the test replies it has not judged.
async function startTestRun(key, commit) {
  const [pid, vs] = key.split(':'), v = Number(vs), L = lab(), p = S.ix.prompt.get(pid), version = versionOf(L, pid, v);
  if (!localGet(LOCAL.key)) { S.modal = { kind: 'settings' }; return notice('Add your Claude API key to run the judge.'); }
  if (commit) {
    try { change((L2) => commitJudge(L2, pid, v, L2.config.models.judge), { kind: 'Judge', text: `Committed ${p.name} v${v}.` }); } catch (e) { return notice(e.message); }
  }
  const judge = { promptId: pid, v, text: version.text, confidence: asksConfidence(version) }, todo = testPlan(lab(), S.ix, judge);
  const job = startJob(`${p.name} v${v} on the test set`, todo.length, { kind: 'Judge', text: `Judged the test set with ${p.name} v${v}` });
  render();
  await runRejudge(todo, judge, job, version.committed.model);
  endJob(job);
}

// ---------- import ----------
const takeFile = (file) => takeText(file.name, () => readFile(file));

// The demo lab, fetched from the site. Only over http(s): browsers block fetch from file://.
const DEMO_LAB = 'data/scaffolding-judge-only.json';
const canFetchDemo = () => /^https?:$/.test(location.protocol);
const takeDemo = () => takeText(DEMO_LAB, async () => {
  const res = await fetch(DEMO_LAB, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`The demo lab could not be loaded (${res.status}).`);
  return res.text();
});

// Reads a lab file into the Import preview, where it is checked and replaces or merges into the working copy.
async function takeText(name, getText) {
  S.pending = { kind: 'reading', name };
  S.stage = 'import';
  render();
  try {
    const data = JSON.parse(await getText());
    upgradeLab(data);
    S.pending = { kind: 'json', name, data, check: validate(data) };
  } catch (e) {
    S.pending = { kind: 'bad', name, error: e.message };
  }
  S.stage = 'import';
  render();
}

function replaceWork(p) {
  S.work = { lab: p.data, log: [], source: p.name, importedAt: nowIso(), exportedAt: null };
  S.pending = null;
  S.undo = null;
  S.review = { ...S.review, version: null, help: '', split: 'train', reviewed: 'no', replyId: null };
  S.tutor.sel = [];
  S.need = { on: false, keys: null, open: false };
  S.exemplar = null;
  S.labeling = null;
  S.editor = {};
  reindex();
  saveWork(S.work);
  S.stage = 'tutor';
  notice(`Imported ${p.name}.`);
}

// ---------- events ----------
const actions = {
  ...editorActions, ...stageActions,
  stage: (d) => { S.stage = d.v; S.note = ''; window.scrollTo(0, 0); },
  dismiss: () => { S.note = ''; S.undo = null; },
  undo: () => {
    const u = S.undo;
    if (!u || S.job) return;
    S.work.lab = JSON.parse(u.before);
    S.work.log = S.work.log.filter((e) => e.id !== u.id);
    S.undo = null; S.labeling = null; S.modal = null;
    reindex();
    saveWork(S.work);
    S.review.replyId = u.replyId && S.ix.reply.has(u.replyId) ? u.replyId : S.review.replyId && S.ix.reply.has(S.review.replyId) ? S.review.replyId : null;
    notice(`Undone: ${u.text}`);
  },
  settings: () => { S.modal = { kind: 'settings' }; },
  'close-modal': () => { S.modal = null; },
  // Deletes the key from this browser. A run reads the key when it starts, so it is stopped too: nothing more is sent with it.
  'settings-remove-key': () => {
    S.job?.ctrl.abort();
    localSet(LOCAL.key, '');
    S.modal = null;
    notice('Your API key has been removed from this browser.');
  },
  'settings-save': () => {
    localSet(LOCAL.key, document.getElementById('set-key').value.trim());
    localSet(LOCAL.name, document.getElementById('set-name').value.trim());
    if (S.work) {
      const c = lab().config, val = (id) => document.getElementById(id).value;
      const next = { tutor: val('set-tutor'), judge: val('set-judge') }, effort = val('set-effort'), conc = Math.max(1, Math.min(20, Number(val('set-conc')) || 6));
      if (JSON.stringify(next) !== JSON.stringify(c.models) || effort !== c.effort || conc !== c.concurrency) change((L) => { L.config.models = next; L.config.effort = effort; L.config.concurrency = conc; }, { kind: 'Settings', text: 'Changed the models in Settings.' });
    }
    S.modal = null;
  },
  'job-stop': () => { S.job?.ctrl.abort(); },
  sent: (d) => { S.modal = { kind: 'sent', replyId: d.id, part: d.part || null }; },
  'sent-download': (d) => {
    const { tutor, judge } = sentRequests(d.id);
    download(`sent-${d.id}.json`, JSON.stringify({ tutor: tutor?.body || null, judge }, null, 2));
    return false;
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  if (el.dataset.act === 'close-modal' && e.target.closest('[data-stop]') && !e.target.closest('button[data-act="close-modal"]')) return;
  e.preventDefault();
  const fn = actions[el.dataset.act];
  if (!fn) return;
  const out = fn(el.dataset, el);
  if (out instanceof Promise) { render(); out.then(render); } else if (out !== false) render();
});
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset.ed) { if (editorInput(el)) render(); return; }
  if (stageInput(el)) render();
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.type === 'file') { if (el.files[0]) takeFile(el.files[0]); el.value = ''; return; }
  if (el.dataset.ed) { if (editorChange(el)) render(); return; }
  if (stageChange(el)) render();
});
// Pointing at a version's bar in the Tutor chart highlights its History row, and the other way round.
const hoverVersion = (e, on) => {
  const el = e.target.closest?.('[data-ver]');
  if (!el || (!on && el.contains(e.relatedTarget))) return;
  for (const x of document.querySelectorAll(`[data-ver="${CSS.escape(el.dataset.ver)}"]`)) x.classList.toggle('hover', on);
};
document.addEventListener('mouseover', (e) => hoverVersion(e, true));
document.addEventListener('mouseout', (e) => hoverVersion(e, false));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && S.modal) { S.modal = null; render(); return; }
  if (S.modal || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
  if (S.stage === 'review' && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
    const b = document.querySelector(`[data-act="rev-at"][data-v="${e.key === 'ArrowLeft' ? -1 : 1}"]`);
    if (b && !b.disabled) { e.preventDefault(); b.click(); }
    return;
  }
  if ((S.stage === 'review' || S.labeling) && ['1', '2', '3'].includes(e.key)) {
    const b = document.querySelector(`[data-key="${e.key}"]`);
    if (b) { e.preventDefault(); b.click(); }
  }
});
// The drop overlay shows only while files are dragged over the page. It never takes clicks, and anything that
// ends a drag (drop, leaving the window, Escape, a click) clears it, so a cancelled drag cannot block the page.
const dragsFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
const dropOff = () => document.body.classList.remove('dropping');
document.addEventListener('dragover', (e) => { if (!dragsFiles(e)) return; e.preventDefault(); document.body.classList.add('dropping'); });
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget || e.clientX <= 0 || e.clientY <= 0 || e.clientX >= innerWidth || e.clientY >= innerHeight) dropOff(); });
document.addEventListener('drop', (e) => {
  e.preventDefault();
  dropOff();
  if (e.dataTransfer?.files[0]) takeFile(e.dataTransfer.files[0]);
});
['dragend', 'pointerdown', 'blur'].forEach((ev) => window.addEventListener(ev, dropOff));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') dropOff(); });

// Show any error on the page, so a failure is never a silent freeze.
function showError(msg) {
  notice(`Something went wrong: ${msg}. If it keeps happening, reload the page; your working copy is kept.`);
  try { render(); } catch (e) { document.getElementById('app').insertAdjacentHTML('afterbegin', `<div class="errbox">${esc(S.note)}</div>`); }
}
window.addEventListener('error', (e) => showError(e.message || 'an error in the page'));
window.addEventListener('unhandledrejection', (e) => showError(e.reason?.message || String(e.reason)));
window.addEventListener('beforeunload', (e) => {
  flushWork();
  if (unexported() || S.job) { e.preventDefault(); e.returnValue = ''; }
});

// Render straight away, then bring back the working copy. A browser that blocks IndexedDB on file:// pages only
// loses the working copy between visits; it never stops the page.
(async function start() {
  render();
  const work = await loadWork();
  if (work && !S.work) {
    S.work = upgradeWork(work);
    reindex();
    S.stage = 'tutor';
    render();
  }
})();
