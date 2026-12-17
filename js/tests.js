// Tests for tests.html. test(name, fn) cases run on load; fileTest(name, fn) cases run once a lab file is chosen.

const TESTS = [], FILE_TESTS = [];
const test = (name, fn) => TESTS.push({ name, fn });
const fileTest = (name, fn) => FILE_TESTS.push({ name, fn });
function eq(a, b, msg = '') {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`${msg} expected ${y}, got ${x}`);
}
function ok(v, msg = 'expected true') { if (!v) throw new Error(msg); }
function throws(fn, msg = 'expected an error') { try { fn(); } catch { return; } throw new Error(msg); }

// A small lab with every kind of record.
function fixture() {
  const L = emptyLab();
  L.config.overScaffoldTypes = ['Answer in the hint'];
  L.chats.push({ id: 'A', topic: 'Ratio', messages: [
    { turn: 1, role: 'tutor', text: 'How many squares for 1 triangle?' }, { turn: 2, role: 'student', text: '9' },
    { turn: 3, role: 'tutor', text: 'Not quite. What is 3 x 3?' }, { turn: 4, role: 'student', text: '9' }],
    context: { metadata: [{ type: 'AssessmentContext', name: 'ACTIVITY', value: 'Quiz on ratio' }, { type: 'Mood', name: 'Mood', value: 'Calm' }], plan: '<pedagogical_plan>Ask first.</pedagogical_plan>' } });
  L.points.push({ id: 'A3', chatId: 'A', turn: 3, kind: 'flagged' });
  newPrompt(L, 'tutor', 'Tutor', 'Hello\n{ChatConstants.Activity}\n\n{Session.Metadata}\n## Constraints\nBe brief.\n\n{Session.Plan}');
  newPrompt(L, 'judge', 'Judge', 'Judge the reply.', { fewShot: true }); // its verdicts have no anchors field, so they were made with few-shot examples
  L.experiments.push({ id: 'e1', name: 'Run 1', kind: 'points', tutor: { promptId: 'tutor', v: 1 }, judge: { promptId: 'judge', v: 1, model: 'm' }, pointIds: ['A3'], runAt: '2026-11-01T00:00:00Z' });
  L.replies.push({ id: 'r1', pointId: 'A3', chatId: 'A', sample: 0, text: 'What do you notice?', author: { kind: 'prompt', promptId: 'tutor', v: 1, experimentId: 'e1' } });
  L.replies.push({ id: 'r2', pointId: 'A3', chatId: 'A', sample: 1, text: 'It is 3 x 3 = 9.', author: { kind: 'prompt', promptId: 'tutor', v: 1, experimentId: 'e1' } });
  L.replies.push({ id: 's1', pointId: 'A3', chatId: 'A', sample: 0, text: 'Try drawing it.', author: { kind: 'sme', name: SME } });
  L.verdicts.push({ id: 'v1', replyId: 'r1', judge: { promptId: 'judge', v: 1, model: 'm' }, help: 'appropriate_scaffold' });
  L.verdicts.push({ id: 'v2', replyId: 'r2', judge: { promptId: 'judge', v: 1, model: 'm' }, help: 'appropriate_scaffold' });
  L.labels.push({ id: 'ls1', replyId: 's1', field: 'help', value: 'appropriate_scaffold', judgement: 'direct', by: SME, at: '2026-11-01T00:00:00Z' });
  setConfig(L.config);
  return L;
}

// ---------- core ----------
test('fp gives 16 hex characters and differs for different text', () => {
  ok(/^[0-9a-f]{16}$/.test(fp('abc'))); ok(fp('abc') !== fp('abd')); eq(fp('😀'), fp('😀'));
});
test('systemParts fills the Activity slot and puts session data and the plan where their placeholders are', () => {
  setConfig(DEFAULT_CONFIG);
  const L = fixture(), ctx = contextText(L.chats[0]), text = renderSystem(L.prompts[0].versions[0].text, ctx);
  ok(text.includes('Hello\nQuiz on ratio'), 'slot filled');
  ok(text.indexOf('<session_context>') < text.indexOf('## Constraints'), 'session data before Constraints');
  ok(text.includes('- **Mood** (Mood): Calm'), 'every item in the block');
  ok(text.endsWith('</pedagogical_plan>'), 'plan last');
  eq(systemParts(L.prompts[0].versions[0].text, ctx).map((p) => p.t).join(''), text, 'parts join to the text');
});
test('systemParts adds nothing outside the placeholders', () => {
  setConfig(DEFAULT_CONFIG);
  const L = fixture(), ctx = contextText(L.chats[0]);
  eq(renderSystem('Be kind.\n## Constraints\nBe brief.', ctx), 'Be kind.\n## Constraints\nBe brief.');
  eq(renderSystem('A {Session.Plan} B', sessionText([{ type: 'T', name: 'X', value: 'x' }], '')), 'A  B', 'no plan fills empty');
  eq(renderSystem('Now: {ChatConstants.Activity}. Then {ChatConstants.ConversationHistory}. {Session.Metadata}', 'Plain text context'),
    'Now: Plain text context. Then (not available). ', 'a context without metadata fills only the Activity slot');
  ok(!hasPlaceholder('No slots here.')); ok(hasPlaceholder('x {Session.Plan}'));
});
// The assembly before schema 2, kept as the reference for legacyPromptText.
function oldRender(prompt, ctxText) {
  const s = unescBraces(prompt), ctx = withoutPlan(ctxText), plan = planOf(ctxText);
  const fill = (t) => t.split(slotRe()).filter((x) => x !== '').map((x) => { const name = x.slice(1, -1);
    const it = x === '{ChatConstants.Activity}' ? 'ACTIVITY' : x === '{ChatConstants.ConversationHistory}' ? 'CONVERSATION_HISTORY' : SESSION_SLOT.test(x) ? x.slice(9, -1) : null;
    return it == null ? x : metaLine(ctx, it) ?? '(not available)'; }).join('');
  const block = `<session_context>\n## Session Context\nThe following metadata provides context about this learning session:\n\n${ctx}\n</session_context>`;
  const at = ['## CRITICAL INSTRUCTIONS', '## Constraints'].map((h) => s.lastIndexOf('\n' + h)).find((i) => i >= 0) ?? -1;
  const out = at >= 0 ? `${fill(s.slice(0, at))}\n\n${block}\n${fill(s.slice(at))}` : `${fill(s)}\n\n${block}`;
  return plan ? `${out}\n\n${plan}` : out;
}
test('legacyPromptText sends what the old assembly sent, with a heading and without one', () => {
  setConfig(DEFAULT_CONFIG);
  const ctx = contextText(fixture().chats[0]);
  for (const t of ['Hi {{x}}\n{ChatConstants.Activity}\n## Rules\nA\n## Constraints\nB $$2$$', 'Only text, {Session.Mood}.', 'X\n## CRITICAL INSTRUCTIONS\nY\n## Constraints\nZ']) {
    eq(renderSystem(legacyPromptText(t), ctx), oldRender(t, ctx), t);
  }
});
test('upgradeLab writes the placeholders into schema 1 tutor versions once, and leaves judge prompts alone', () => {
  const L = fixture(), tv = L.prompts[0].versions[0], jv = L.prompts[1].versions[0], judgeText = jv.text;
  tv.text = 'Hello\n## Constraints\nBe brief.'; tv.fp = fp(tv.text);
  L.schema = 'tutor-prompt-lab/1'; L.config.insertBefore = ['## Constraints'];
  ok(upgradeLab(L));
  eq(tv.text, 'Hello\n\n{Session.Metadata}\n\n## Constraints\nBe brief.\n\n{Session.Plan}');
  eq([jv.text, L.schema, 'insertBefore' in L.config], [judgeText, SCHEMA, false]);
  eq(validate(L).errors, []);
  eq(upgradeLab(L), false); eq(tv.text.match(/Session\.Plan/g).length, 1);
});
test('upgradeLab gives a schema 2 lab the new help keys in labels, verdicts, config and judge prompts', () => {
  const now = fixture();
  now.prompts.forEach((p) => p.versions.forEach((v) => { if (p.role === 'judge') { v.text += '\nRate over_scaffold, appropriate_scaffold or under_scaffold.'; v.fp = fp(v.text); } }));
  now.verdicts[0] = { ...now.verdicts[0], help: 'over_scaffold', overScaffoldTypes: [1], why: 'x', probs: { over_scaffold: 0.6, appropriate_scaffold: 0.3, under_scaffold: 0.1 } };
  const tutorText = 'Never say too_much.';
  now.prompts[0].versions[0].text = tutorText; now.prompts[0].versions[0].fp = fp(tutorText);
  const back = { over_scaffold: 'too_much', appropriate_scaffold: 'about_right', under_scaffold: 'too_little', overScaffoldTypes: 'tooMuchTypes' };
  const L = JSON.parse(JSON.stringify(now).replace(/over_scaffold|appropriate_scaffold|under_scaffold|overScaffoldTypes/g, (k) => back[k]));
  L.schema = 'tutor-prompt-lab/2'; L.prompts.forEach((p) => p.versions.forEach((v) => { v.fp = fp(v.text); }));
  ok(L.verdicts.some((v) => v.help === 'too_much' || v.help === 'about_right'), 'the fixture has old keys to rename');
  ok(upgradeLab(L));
  eq(L, now, 'everything reads as if it had used the new keys');
  eq(L.prompts[0].versions[0].text, tutorText, 'tutor prompts keep what they sent');
  eq(validate(L).errors, []);
  eq(upgradeLab(L), false, 'a second upgrade changes nothing');
  const C = JSON.parse(JSON.stringify(now)); C.schema = 'tutor-prompt-lab/2'; C.config.judgeConfidence = OLD_JUDGE_CONFIDENCE;
  upgradeLab(C); eq(C.config.judgeConfidence, DEFAULT_CONFIG.judgeConfidence, 'the old confidence instruction becomes the new one');
});
test('Metadata and Plan cannot be field names', () => {
  const L = fixture();
  for (const n of RESERVED_FIELDS) { let threw = false; try { addMetadataField(L, 'T', n); } catch { threw = true; } ok(threw, n); }
  L.chats[0].context.metadata.push({ type: 'T', name: 'Plan', value: 'x' });
  ok(validate(L).errors.some((e) => e.includes('Plan')));
});
test('systemParts keeps $$ in maths', () => {
  setConfig(DEFAULT_CONFIG);
  const ctx = sessionText([{ type: 'T', name: 'ACTIVITY', value: 'Find $$3 : 2$$' }], '');
  ok(renderSystem('{ChatConstants.Activity}', ctx).includes('$$3 : 2$$'));
});
test('the slot names come from config', () => {
  setConfig({ slots: { activity: 'Lesson.Now', activityItem: 'NOW' } });
  const ctx = sessionText([{ type: 'T', name: 'NOW', value: 'fractions' }], '');
  ok(renderSystem('Doing {Lesson.Now}.', ctx).startsWith('Doing fractions.'));
  setConfig(DEFAULT_CONFIG);
});
test('toMessages starts with the student and merges turns', () => {
  eq(toMessages([{ role: 'tutor', text: 'Hi' }, { role: 'student', text: 'a' }, { role: 'student', text: 'b' }]),
    [{ role: 'user', content: SESSION_START }, { role: 'assistant', content: 'Hi' }, { role: 'user', content: 'a\n\nb' }]);
});
test('codeChecks counts words and questions and finds persona words from config', () => {
  setConfig({ personaWords: ['we', 'let me'] });
  const c = codeChecks('Let me see 🙂 what we can do? And $$3$$?');
  eq(c.questions, 2); eq(c.oneQuestion, false); eq(c.persona.sort(), ['let me', 'we']);
  setConfig(DEFAULT_CONFIG);
});
test('benchmarkAccuracy treats appropriate_scaffold as positive and leaves out not_applicable', () => {
  const a = benchmarkAccuracy([{ label: 'appropriate_scaffold', judged: 'appropriate_scaffold' }, { label: 'over_scaffold', judged: 'appropriate_scaffold' }, { label: 'over_scaffold', judged: 'over_scaffold' }, { label: 'not_applicable', judged: 'over_scaffold' }]);
  eq([a.n, a.tp, a.fp, a.tn, a.fn], [3, 1, 1, 1, 0]);
});
test('correctedRate falls back to the Wilson interval without a useful judge accuracy', () => {
  const r = correctedRate(5, 10, null);
  eq(r.corrects, false); eq(r.corrected, 0.5); ok(r.lo < 0.5 && r.hi > 0.5);
  const c = correctedRate(5, 10, { sens: 0.9, spec: 0.9, tp: 9, fn: 1, tn: 9, fp: 1 });
  eq(c.corrects, true); ok(Math.abs(c.corrected - 0.5) < 1e-9);
});
test('the judge schema lists the help labels but Not a help moment, and the too-much types from config', () => {
  setConfig({ overScaffoldTypes: ['x', 'y'] });
  eq(judgeSchema().properties.help.enum, ['appropriate_scaffold', 'over_scaffold', 'under_scaffold']);
  ok(!judgeSchema({ confidence: true }).properties.help.enum.includes('not_applicable'));
  eq(judgeSchema().properties.over_scaffold_types.items.enum, [1, 2]);
  setConfig(DEFAULT_CONFIG);
});

// ---------- the lab file ----------
test('the fixture is valid', () => { eq(validate(fixture()).errors, []); });
test('validate finds broken references and duplicate ids', () => {
  const L = fixture();
  L.replies.push({ ...L.replies[0] });
  L.verdicts[0].replyId = 'nope';
  L.labels.push({ id: 'x', replyId: 'r9', field: 'help', value: 'bad', judgement: 'maybe' });
  const e = validate(L).errors.join('\n');
  ok(e.includes('Two records in replies'), e); ok(e.includes('"nope"'), e); ok(e.includes('"r9"'), e); ok(e.includes('"bad"'), e); ok(e.includes('"maybe"'), e);
});
test('validate requires every reply to link to a prompt version or a subject matter expert', () => {
  const L = fixture();
  delete L.replies[0].author;
  ok(validate(L).errors.some((e) => e.includes('has no author')));
  const M = fixture();
  M.replies[0].author.v = 7;
  ok(validate(M).errors.some((e) => e.includes('no version 7')));
});
test('validate catches a prompt text edited after saving', () => {
  const L = fixture();
  L.prompts[0].versions[0].text += '!';
  ok(validate(L).errors.some((e) => e.includes('fingerprint')));
});
test('setLabel: True keeps the judge label, False takes the pick, Unsure has no value', () => {
  const L = fixture();
  eq(setLabel(L, 'r1', { answer: 'true', shown: 'appropriate_scaffold', verdictId: 'v1' }).value, 'appropriate_scaffold');
  eq(L.labels.filter((l) => l.replyId === 'r1').length, 1);
  const f = setLabel(L, 'r1', { answer: 'false', value: 'over_scaffold', shown: 'appropriate_scaffold', verdictId: 'v1' });
  eq([f.value, f.judgement, f.verdictId], ['over_scaffold', 'false', 'v1']);
  eq(L.labels.filter((l) => l.replyId === 'r1').length, 1, 'edits replace the label');
  eq(setLabel(L, 'r1', { answer: 'unsure', shown: 'appropriate_scaffold' }).value, null);
  throws(() => setLabel(L, 'r1', { answer: 'false', value: 'appropriate_scaffold', shown: 'appropriate_scaffold' }));
  eq(validate(L).errors, []);
  ok(removeLabel(L, 'r1')); eq(L.labels.some((l) => l.replyId === 'r1'), false);
});
test('reviewQueue lists judged replies with no label', () => {
  const L = fixture();
  eq(reviewQueue(L, indexLab(L)).map((r) => r.id), ['r1', 'r2']);
  setLabel(L, 'r1', { answer: 'true', shown: 'appropriate_scaffold' });
  eq(reviewQueue(L, indexLab(L)).map((r) => r.id), ['r2']);
});
test('reviewQueue filters on the proposed label and puts the least confident first, with no confidence last', () => {
  const L = fixture();
  L.replies.push({ id: 'r3', pointId: 'A3', chatId: 'A', sample: 2, text: 'Three.', author: { kind: 'prompt', promptId: 'tutor', v: 1, experimentId: 'e1' } });
  L.verdicts.push({ id: 'v3', replyId: 'r3', judge: { promptId: 'judge', v: 1, model: 'm' }, help: 'over_scaffold', probs: { over_scaffold: 0.55, appropriate_scaffold: 0.4, under_scaffold: 0.05 } });
  L.verdicts[1].probs = { over_scaffold: 0.1, appropriate_scaffold: 0.9, under_scaffold: 0 };
  const ix = indexLab(L);
  eq(reviewQueue(L, ix, { order: 'confidence' }).map((r) => r.id), ['r3', 'r2', 'r1']);
  eq(reviewQueue(L, ix).map((r) => r.id), ['r1', 'r2', 'r3'], 'chat order by default');
  eq(reviewQueue(L, ix, { help: 'over_scaffold' }).map((r) => r.id), ['r3']);
  eq(reviewQueue(L, ix, { version: 'tutor:1', help: 'appropriate_scaffold' }).map((r) => r.id), ['r1', 'r2']);
});
test('judgeProbs scales to sum to 1 and confidence is the probability of the label given', () => {
  const p = judgeProbs({ p_over_scaffold: 0.6, p_appropriate_scaffold: 0.3, p_under_scaffold: 0.3 });
  eq(p, { over_scaffold: 0.5, appropriate_scaffold: 0.25, under_scaffold: 0.25 });
  eq(judgeProbs({ p_over_scaffold: 3, p_appropriate_scaffold: 1, p_under_scaffold: 0 }), { over_scaffold: 0.5, appropriate_scaffold: 0.5, under_scaffold: 0 }, 'clamped to 1 first');
  eq(judgeProbs({ p_over_scaffold: -1, p_appropriate_scaffold: 0 }), null);
  eq(confidence({ help: 'appropriate_scaffold', probs: p }), 0.25);
  eq(confidence({ help: 'not_applicable', probs: p }), null);
  eq(confidence({ help: 'over_scaffold' }), null);
});
test('the judge request asks for confidence only when told to', () => {
  setConfig(DEFAULT_CONFIG);
  const cfg = { models: { judge: 'm' } }, input = { ctxText: '', history: [], reply: 'x' };
  const a = judgeRequest(cfg, 'Judge.', input), b = judgeRequest(cfg, 'Judge.', input, { confidence: false });
  ok(a.system.endsWith(DEFAULT_CONFIG.judgeConfidence) && a.system.startsWith('Judge.'));
  ok(a.output_config.format.schema.required.includes('p_appropriate_scaffold'));
  eq(b.system, 'Judge.'); ok(!b.output_config.format.schema.required.includes('p_appropriate_scaffold'));
});
test('calibration is near 0 for a calibrated judge and larger for an overconfident one', () => {
  const make = (conf, rightShare, n = 100) => Array.from({ length: n }, (_, i) => ({ conf, right: i < rightShare * n }));
  const good = calibration([...make(0.6, 0.6), ...make(0.9, 0.9)]), over = calibration([...make(0.95, 0.6), ...make(0.85, 0.5)]);
  ok(good.ece < 0.01, `calibrated ${good.ece}`); ok(over.ece > 0.3, `overconfident ${over.ece}`);
  eq(good.bins.map((b) => b.n), [100, 100]); ok(good.bins[0].accLo < 0.6 && good.bins[0].accHi > 0.6);
  eq(calibration([{ conf: null, right: true }]).ece, null);
  eq(calibration([{ conf: 1, right: true }]).bins.length, 1, 'confidence 1 lands in the top bin');
});
test('validate checks verdict probabilities', () => {
  const L = fixture();
  L.verdicts[0].probs = { over_scaffold: 0.2, appropriate_scaffold: 0.8, under_scaffold: 0 };
  eq(validate(L).errors, []);
  L.verdicts[0].probs = { over_scaffold: 0.5, appropriate_scaffold: 0.8, under_scaffold: 0 };
  ok(validate(L).errors.some((e) => e.includes('probabilities')));
});
test('deleteVersion removes the version with its replies, verdicts and labels, and never reuses the number', () => {
  const L = fixture();
  setLabel(L, 'r1', { answer: 'true', shown: 'appropriate_scaffold', verdictId: 'v1' });
  saveVersion(L, 'tutor', 'Second');
  const f = versionFootprint(L, 'tutor', 1);
  eq([f.experiments.length, f.replies.length, f.verdicts.length, f.labels.length], [1, 2, 2, 1]);
  deleteVersion(L, 'tutor', 1);
  eq([L.experiments.length, L.replies.map((r) => r.id), L.verdicts.length, L.labels.map((l) => l.replyId)], [0, ['s1'], 0, ['s1']]);
  eq(validate(L).errors, []);
  deleteVersion(L, 'tutor', 2);
  eq(L.prompts.some((p) => p.id === 'tutor'), false, 'a prompt with no versions goes');
  const M = fixture();
  saveVersion(M, 'tutor', 'Second'); deleteVersion(M, 'tutor', 2);
  eq(saveVersion(M, 'tutor', 'Third').version.v, 3, 'v2 is not used again');
  throws(() => deleteVersion(M, 'judge', 1));
});
test('deleteExperiment removes one evaluation with its replies, verdicts and labels, and keeps the version', () => {
  const L = fixture();
  setLabel(L, 'r1', { answer: 'true', shown: 'appropriate_scaffold', verdictId: 'v1' });
  L.experiments.push({ id: 'e2', name: 'Run 2', kind: 'points', tutor: { promptId: 'tutor', v: 1 }, judge: null, pointIds: ['A3'], runAt: '2026-11-02T00:00:00Z' });
  L.replies.push({ id: 'r3', pointId: 'A3', chatId: 'A', sample: 0, text: 'Count the squares.', author: { kind: 'prompt', promptId: 'tutor', v: 1, experimentId: 'e2' } });
  const f = experimentFootprint(L, 'e1');
  eq([f.experiments.length, f.replies.length, f.verdicts.length, f.labels.length], [1, 2, 2, 1]);
  deleteExperiment(L, 'e1');
  eq([L.experiments.map((e) => e.id), L.replies.map((r) => r.id), L.verdicts.length, L.labels.map((l) => l.replyId)], [['e2'], ['s1', 'r3'], 0, ['s1']]);
  eq(L.prompts.find((p) => p.id === 'tutor').versions.map((x) => x.v), [1], 'the version stays');
  eq(validate(L).errors, []);
  throws(() => deleteExperiment(L, 'nope'));
  L.experiments.push({ id: 'imp', name: 'Real chats', kind: 'imported', tutor: { promptId: 'tutor', v: 1 }, judge: null, pointIds: [] });
  eq(canDeleteExperiment(L, L.experiments.at(-1)), false); throws(() => deleteExperiment(L, 'imp'), 'an imported experiment stays');
  L.prompts.find((p) => p.id === 'tutor').locked = true;
  eq(canDeleteExperiment(L, L.experiments[0]), false); throws(() => deleteExperiment(L, 'e2'), "a locked prompt's experiment stays");
});
test('deleteJudge removes a version or a whole judge with its verdicts and keeps the labels', () => {
  const L = fixture();
  setLabel(L, 'r1', { answer: 'true', shown: 'appropriate_scaffold', verdictId: 'v1' });
  saveVersion(L, 'judge', 'Judge v2');
  L.verdicts.push({ id: 'v1b', replyId: 'r1', judge: { promptId: 'judge', v: 2, model: 'm' }, help: 'over_scaffold' });
  L.verdicts.push({ id: 'vn', replyId: 'r2', judge: { promptId: 'judge', v: null, model: 'm' }, help: 'over_scaffold' });
  const f = judgeFootprint(L, 'judge', 1);
  eq([f.verdicts.map((x) => x.id), f.labels.length, f.experiments.map((e) => e.id)], [['v1', 'v2'], 1, ['e1']]);
  deleteJudge(L, 'judge', 1);
  eq([L.verdicts.map((x) => x.id), L.prompts.find((p) => p.id === 'judge').versions.map((x) => x.v), 'verdictId' in L.labels.find((l) => l.replyId === 'r1'), L.experiments[0].judge], [['v1b', 'vn'], [2], false, null]);
  eq(validate(L).errors, []);
  eq(saveVersion(L, 'judge', 'Judge v3').version.v, 3, 'v1 is not used again');
  deleteJudge(L, 'judge', null);
  eq(L.verdicts.map((x) => x.id), ['v1b'], 'the unrecorded version goes on its own');
  deleteJudge(L, 'judge');
  eq([L.prompts.some((p) => p.id === 'judge'), L.verdicts.length, L.labels.length], [false, 0, 2]);
  eq(validate(L).errors, []);
  throws(() => deleteJudge(L, 'tutor', 1));
});
test('a locked prompt takes no new versions', () => {
  const L = fixture();
  L.prompts[0].locked = true;
  throws(() => saveVersion(L, 'tutor', 'Changed'));
  eq(validate(L).errors, []);
});
test('versionStatus: not evaluated, then behind a newer judge, then up to date', () => {
  const L = fixture();
  saveVersion(L, 'tutor', 'Second');
  eq(versionStatus(L, indexLab(L), 'tutor', 2).state, 'none');
  eq(versionStatus(L, indexLab(L), 'tutor', 1).state, 'current');
  saveVersion(L, 'judge', 'Judge v2', '', { fewShot: true }); // the fixture's verdicts were made with few-shot
  let st = versionStatus(L, indexLab(L), 'tutor', 1);
  eq([st.state, st.todo.map((r) => r.id), st.judges.map((j) => j.v)], ['stale', ['r1', 'r2'], [1]]);
  L.verdicts.push({ id: 'v1b', replyId: 'r1', judge: { promptId: 'judge', v: 2, model: 'm' }, help: 'over_scaffold' });
  st = versionStatus(L, indexLab(L), 'tutor', 1);
  eq([st.state, st.todo.map((r) => r.id)], ['stale', ['r2']]);
  L.verdicts.push({ id: 'v2b', replyId: 'r2', judge: { promptId: 'judge', v: 2, model: 'm' }, help: 'over_scaffold' });
  eq(versionStatus(L, indexLab(L), 'tutor', 1).state, 'current');
  eq(versionScore(L, indexLab(L), 'tutor', 1).k, 0, 'the score uses the newer judge');
});
test('versionStatus counts tries per flagged point, and evaluationPlan fills only the points with no reply', () => {
  const L = fixture();
  L.points.push({ id: 'A1', chatId: 'A', turn: 1, kind: 'flagged' });
  let st = versionStatus(L, indexLab(L), 'tutor', 1);
  eq([st.tries, st.perPoint.get('A3'), st.perPoint.get('A1')], [0, 2, 0]);
  let plan = evaluationPlan(L, indexLab(L), ['tutor:1'], 2);
  eq([plan[0].add, plan[0].fresh, plan[0].todo.length], [[{ pointId: 'A1', n: 2 }], 2, 0]);
  eq(evaluationPlan(L, indexLab(L), ['tutor:1'], 3)[0].add, [{ pointId: 'A1', n: 3 }], 'A3 has replies, so it is not topped up');
  L.points.pop();
  eq(evaluationPlan(L, indexLab(L), ['tutor:1'], 3), [], 'every point has a reply: nothing to do');
  saveVersion(L, 'judge', 'Judge v2');
  plan = evaluationPlan(L, indexLab(L), ['tutor:1'], 1);
  eq([plan[0].fresh, plan[0].todo.map((r) => r.id)], [0, ['r1', 'r2']], 'a newer judge re-judges');
  setLabel(L, 'r1', { answer: 'true', shown: 'appropriate_scaffold', verdictId: 'v1' });
  eq(evaluationPlan(L, indexLab(L), ['tutor:1'], 1)[0].todo.map((r) => r.id), ['r2'], 'a labelled reply needs no verdict');
});
test('versionScore scores any label, corrected for how well the judge finds that label', () => {
  const L = fixture();
  setLabel(L, 'r2', { answer: 'false', value: 'over_scaffold', shown: 'appropriate_scaffold', verdictId: 'v2' });
  const ix = indexLab(L), much = versionScore(L, ix, 'tutor', 1, judgeTable(L, ix), 'over_scaffold');
  eq([much.n, much.labelled, much.k], [2, 1, 1]);
  eq(benchmarkAccuracy([{ label: 'over_scaffold', judged: 'over_scaffold' }, { label: 'appropriate_scaffold', judged: 'over_scaffold' }], 'over_scaffold').fp, 1);
});
test('versionScore with correct false counts the verdicts as given', () => {
  const L = fixture(), ix = indexLab(L), raw = versionScore(L, ix, 'tutor', 1, judgeTable(L, ix), 'appropriate_scaffold', false);
  eq([raw.correct, raw.corrects, raw.judges.every((g) => g.acc === null)], [false, false, true]);
  eq(raw.estimate, raw.k / raw.n, 'the raw score is the share of labels and verdicts');
  eq(versionScore(L, ix, 'tutor', 1).correct, true, 'scores are corrected by default');
});
test('upgradeLabels gives an old lab the current label names and leaves custom names alone', () => {
  const L = fixture();
  L.config.helpLabels = { appropriate_scaffold: 'Appropriate Scaffolding', over_scaffold: 'Too Much Scaffolding', under_scaffold: 'Too Little Scaffolding', not_applicable: 'Not a help moment' };
  ok(upgradeLabels(L)); eq(L.config.helpLabels.over_scaffold, DEFAULT_CONFIG.helpLabels.over_scaffold); eq(L.config.helpLabels.not_applicable, 'Not a help moment');
  L.config.helpLabels.over_scaffold = 'Mine';
  eq(upgradeLabels(L), false); eq(L.config.helpLabels.over_scaffold, 'Mine');
});
test('pointLabelData finds the Golden Responses and the labelled imported replies at a point', () => {
  const L = fixture();
  L.experiments.push({ id: 'imp', name: 'Real', kind: 'imported', tutor: { promptId: 'tutor', v: 1 }, pointIds: ['A3'] });
  L.replies.push({ id: 'o1', pointId: 'A3', chatId: 'A', sample: 0, text: 'Not quite. What is 3 x 3?', author: { kind: 'prompt', promptId: 'tutor', v: 1, experimentId: 'imp' } });
  L.labels.push({ id: 'lo1', replyId: 'o1', field: 'help', value: 'over_scaffold', judgement: 'direct', by: SME });
  const d = pointLabelData(L, indexLab(L), 'A3');
  eq([d.original.map((x) => x.r.id), d.golden.map((x) => x.r.id), d.golden[0].l.value], [['o1'], ['s1'], 'appropriate_scaffold']);
  eq(pointLabelData(L, indexLab(L), 'nope'), { original: [], golden: [], experiments: [] });
});
test('pointLabelData lists the labelled replies tutor versions made at a point, leaving out Unsure and unlabelled ones', () => {
  const L = fixture();
  eq(pointLabelData(L, indexLab(L), 'A3').experiments, [], 'no reply is labelled yet');
  setLabel(L, 'r1', { answer: 'true', shown: 'appropriate_scaffold', verdictId: 'v1' });
  const d = pointLabelData(L, indexLab(L), 'A3');
  eq([d.experiments.map((x) => x.r.id), d.experiments[0].l.value, d.golden.map((x) => x.r.id)], [['r1'], 'appropriate_scaffold', ['s1']]);
  setLabel(L, 'r1', { answer: 'unsure', verdictId: 'v1' });
  eq(pointLabelData(L, indexLab(L), 'A3').experiments, [], 'an Unsure label is not validated');
});
test('break points: add on a tutor message, edit the description, remove with everything at it', () => {
  const L = fixture();
  throws(() => addPoint(L, 'A', 2), 'a student message is not a break point');
  throws(() => addPoint(L, 'A', 3), 'already a break point');
  const p = addPoint(L, 'A', 1, { title: 'Opening', expect: '' });
  eq([p.id, p.kind, p.turn, p.title, 'expect' in p], ['A1', 'flagged', 1, 'Opening', false]);
  eq(validate(L).errors, []);
  eq(versionStatus(L, indexLab(L), 'tutor', 1).tries, 0, 'a new break point has no replies yet');
  updatePoint(L, 'A1', { title: '', expect: 'Ask what they notice.' });
  eq([L.points.find((x) => x.id === 'A1').title, L.points.find((x) => x.id === 'A1').expect], [undefined, 'Ask what they notice.']);
  setLabel(L, 'r1', { answer: 'true', shown: 'appropriate_scaffold', verdictId: 'v1' });
  const f = pointFootprint(L, 'A3');
  eq([f.replies.length, f.verdicts.length, f.labels.length, f.golden], [3, 2, 2, 1]);
  removePoint(L, 'A3');
  eq([L.points.map((x) => x.id), L.replies.length, L.verdicts.length, L.labels.length, L.experiments[0].pointIds], [['A1'], 0, 0, 0, []]);
  eq(validate(L).errors, []);
});
test('setLabel: direct gives a label with nothing to check, and needs a label a person can give', () => {
  const L = fixture();
  const l = setLabel(L, 's1', { answer: 'direct', value: 'over_scaffold', by: SME });
  eq([l.id, l.value, l.judgement, 'verdictId' in l], ['ls1', 'over_scaffold', 'direct', false], 'replaces the old label in place');
  throws(() => setLabel(L, 's1', { answer: 'direct', value: 'not_applicable' }), 'Not a help moment is never a label');
  throws(() => setLabel(L, 's1', { answer: 'direct' }));
  eq(anchorsFor(L, 'A3', 'r1').overScaffold, ['Try drawing it.'], 'a direct label is still an anchor');
});
test('Golden Responses: add with a direct label, edit, relabel and remove', () => {
  const L = fixture();
  throws(() => addGolden(L, 'nope', { text: 'Hi' }));
  throws(() => addGolden(L, 'A3', { text: '  ' }), 'needs text');
  const g = addGolden(L, 'A3', { text: ' What is 3 lots of 3? ', technique: 'Smaller step', by: 'Ana' });
  eq([g.id, g.chatId, g.text, g.author], ['r-sme-A3-1', 'A', 'What is 3 lots of 3?', { kind: 'sme', name: SME, technique: 'Smaller step' }]);
  let ix = indexLab(L);
  eq([ix.label.get(g.id).value, ix.label.get(g.id).judgement, ix.label.get(g.id).by], ['appropriate_scaffold', 'direct', 'Ana']);
  eq(pointLabelData(L, ix, 'A3').golden.map((x) => x.r.id), ['s1', 'r-sme-A3-1']);
  eq(addGolden(L, 'A3', { text: 'Another' }).id, 'r-sme-A3-2', 'the next free number');
  eq(validate(L).errors, []);
  L.verdicts.push({ id: 'vg', replyId: g.id, judge: { promptId: 'judge', v: 1, model: 'm' }, help: 'over_scaffold' });
  L.labels.find((l) => l.replyId === g.id).verdictId = 'vg';
  eq(updateGolden(L, g.id, { text: 'What is 3 lots of 3?', technique: '' }), 0, 'the same text keeps the verdicts');
  eq(['technique' in g.author, L.verdicts.length], [false, 3]);
  eq(updateGolden(L, g.id, { text: 'What is 3 + 3 + 3?' }), 1, 'new text removes the verdicts on the old text');
  ix = indexLab(L);
  eq([g.text, ix.verdicts.get(g.id), ix.label.get(g.id).value, 'verdictId' in ix.label.get(g.id)], ['What is 3 + 3 + 3?', undefined, 'appropriate_scaffold', false]);
  throws(() => updateGolden(L, 'r1', { text: 'x' }), 'only a Golden Response');
  throws(() => updateGolden(L, g.id, { text: ' ' }));
  setLabel(L, g.id, { answer: 'direct', value: 'under_scaffold' });
  eq(indexLab(L).label.get(g.id).value, 'under_scaffold');
  throws(() => removeGolden(L, 'r1'), 'only a Golden Response');
  const f = removeGolden(L, g.id);
  eq([f.labels.length, L.replies.some((r) => r.id === g.id), L.labels.some((l) => l.replyId === g.id)], [1, false, false]);
  eq(validate(L).errors, []);
});
test('a chat names where it came from with dataset, and chatsByDataset groups them in order', () => {
  const L = fixture();
  L.chats.push({ ...L.chats[0], id: 'B', dataset: 'Sheet', messages: [] }, { ...L.chats[0], id: 'C', dataset: 'Lab', messages: [] }, { ...L.chats[0], id: 'D', dataset: 'Sheet', messages: [] });
  eq(chatsByDataset(L.chats).map((g) => [g.name, g.chats.map((c) => c.id)]), [['', ['A']], ['Sheet', ['B', 'D']], ['Lab', ['C']]]);
  eq(validate(L).errors, []);
  L.chats[1].dataset = ' ';
  ok(validate(L).errors.some((e) => e.includes('dataset')));
});
test('validatedAt lists every labelled reply at a point but the one under review, by label', () => {
  const L = fixture();
  setLabel(L, 'r2', { answer: 'false', value: 'over_scaffold', shown: 'appropriate_scaffold', verdictId: 'v2' });
  setLabel(L, 'r1', { answer: 'unsure', shown: 'appropriate_scaffold' });
  const ix = indexLab(L);
  eq(validatedAt(L, ix, 'A3').map((x) => [x.r.id, x.l.value]), [['s1', 'appropriate_scaffold'], ['r2', 'over_scaffold']], 'unsure left out');
  eq(validatedAt(L, ix, 'A3', 'r2').map((x) => x.r.id), ['s1']);
});
test('compareReply pairs a reply with another version at the same point, same try first', () => {
  const L = fixture();
  saveVersion(L, 'tutor', 'Second');
  L.experiments.push({ id: 'e2', name: 'Run 2', kind: 'points', tutor: { promptId: 'tutor', v: 2 }, pointIds: ['A3'] });
  L.replies.push({ id: 'b0', pointId: 'A3', chatId: 'A', sample: 0, text: 'B first', author: { kind: 'prompt', promptId: 'tutor', v: 2, experimentId: 'e2' } });
  L.replies.push({ id: 'b1', pointId: 'A3', chatId: 'A', sample: 1, text: 'B second', author: { kind: 'prompt', promptId: 'tutor', v: 2, experimentId: 'e2' } });
  const ix = indexLab(L), r2 = ix.reply.get('r2');
  eq(compareReply(L, ix, r2, 'tutor:2').id, 'b1', 'same try');
  L.replies = L.replies.filter((x) => x.id !== 'b1');
  eq(compareReply(L, indexLab(L), r2, 'tutor:2').id, 'b0', 'else the first');
  eq(compareReply(L, indexLab(L), r2, 'tutor:9'), null);
});
test('defaultExemplar is the version run most recently, else the one saved most recently', () => {
  const L = fixture();
  saveVersion(L, 'tutor', 'Second');
  eq(defaultExemplar(L, indexLab(L)), 'tutor:1', 'v2 was never run');
  L.experiments[0].tutor.v = 2; L.replies.forEach((r) => { if (r.author.kind === 'prompt') r.author.v = 2; });
  eq(defaultExemplar(L, indexLab(L)), 'tutor:2');
  L.experiments.length = 0;
  L.prompts[0].versions[0].savedAt = '2027-01-01T00:00:00Z';
  eq(defaultExemplar(L, indexLab(L)), 'tutor:1', 'no runs: newest saved');
});
test('setVersionNote changes the description and leaves the text and fingerprint alone', () => {
  const L = fixture(), v = L.prompts[0].versions[0], before = v.fp;
  L.prompts[0].locked = true;
  eq(setVersionNote(L, 'tutor', 1, '  Asks first.  ').note, 'Asks first.');
  eq(v.fp, before); eq(validate(L).errors, []);
  throws(() => setVersionNote(L, 'tutor', 9, 'x'));
});
test('errorQueue: most confident errors first, or tutor versions oldest first without locked prompts and experts', () => {
  const L = fixture();
  L.labels.push({ id: 'l1', replyId: 'r1', field: 'help', value: 'over_scaffold', judgement: 'false', by: 'x' });
  L.labels.push({ id: 'l2', replyId: 'r2', field: 'help', value: 'over_scaffold', judgement: 'false', by: 'x' });
  L.verdicts[0].probs = { over_scaffold: 0.4, appropriate_scaffold: 0.6, under_scaffold: 0 };
  L.verdicts[1].probs = { over_scaffold: 0.1, appropriate_scaffold: 0.9, under_scaffold: 0 };
  L.verdicts.push({ id: 'v3', replyId: 's1', judge: { promptId: 'judge', v: 1, model: 'm' }, help: 'over_scaffold' });
  const ix = indexLab(L), row = judgeTable(L, ix)[0], ids = (o) => errorQueue(L, ix, row, o).map((x) => x.r.id);
  eq(ids({}), ['r2', 'r1', 's1'], 'most confident first, no confidence last');
  eq(ids({ label: 'appropriate_scaffold' }), ['s1']);
  eq(ids({ order: 'version' }), ['r1', 'r2'], 'no expert replies');
  eq(ids({ show: 'all', label: 'appropriate_scaffold' }), ['s1']);
  L.replies.push({ id: 'r9', pointId: 'A3', chatId: 'A', sample: 2, text: 'New', author: { kind: 'prompt', promptId: 'tutor', v: 1, experimentId: 'e1' } });
  L.verdicts.push({ id: 'v9', replyId: 'r9', judge: { promptId: 'judge', v: 2, model: 'm' }, help: 'appropriate_scaffold' });
  L.labels.push({ id: 'l9', replyId: 'r9', field: 'help', value: 'over_scaffold', judgement: 'false', by: 'x' });
  const ix2 = indexLab(L), v1row = judgeTable(L, ix2).find((t) => t.judge.v === 1);
  ok(!errorQueue(L, ix2, v1row, { show: 'all' }).some((x) => x.r.id === 'r9'), 'a reply only a newer judge judged is not in the older judge\'s list');
  ok(!v1row.items.some((x) => x.replyId === 'r9'), 'nor in its accuracy');
  L.prompts[0].locked = true;
  eq(errorQueue(L, indexLab(L), row, { order: 'version' }).length, 0, 'locked prompts are left out');
});
test('errorQueue and errorSources filter Analyse errors by where the chat came from', () => {
  const L = fixture();
  L.chats[0].dataset = 'Eedi lab';
  L.chats.push({ ...L.chats[0], id: 'B', dataset: 'Over-scaffolding labelling' });
  L.chats.push({ ...L.chats[0], id: 'C', dataset: undefined });
  L.points.push({ id: 'B3', chatId: 'B', turn: 3, kind: 'flagged' }, { id: 'C3', chatId: 'C', turn: 3, kind: 'flagged' });
  Object.assign(L.replies.find((r) => r.id === 'r2'), { chatId: 'B', pointId: 'B3' });
  Object.assign(L.replies.find((r) => r.id === 's1'), { chatId: 'C', pointId: 'C3' });
  L.labels.push({ id: 'l1', replyId: 'r1', field: 'help', value: 'over_scaffold', judgement: 'false', by: 'x' });
  L.labels.push({ id: 'l2', replyId: 'r2', field: 'help', value: 'over_scaffold', judgement: 'false', by: 'x' });
  L.verdicts.push({ id: 'v3', replyId: 's1', judge: { promptId: 'judge', v: 1, model: 'm' }, help: 'over_scaffold' });
  const ix = indexLab(L), row = judgeTable(L, ix)[0], ids = (o) => errorQueue(L, ix, row, o).map((x) => x.r.id).sort();
  eq(ids({}), ['r1', 'r2', 's1'], 'every source when none is picked');
  eq(ids({ source: 'Eedi lab' }), ['r1']);
  eq(ids({ source: 'Over-scaffolding labelling' }), ['r2']);
  eq(ids({ source: '' }), ['s1'], 'chats with no dataset');
  eq(ids({ source: 'Sample 2' }), []);
  eq(errorSources(L, ix, row), [{ name: 'Eedi lab', n: 1 }, { name: 'Over-scaffolding labelling', n: 1 }, { name: '', n: 1 }]);
});
test('judgeCompare counts what a newer judge fixed and broke on the replies both judged', () => {
  const row = (pairs) => ({ items: pairs.map(([replyId, label, judged]) => ({ replyId, label, judged })) });
  const a = row([['x', 'over_scaffold', 'over_scaffold'], ['y', 'appropriate_scaffold', 'over_scaffold'], ['z', 'over_scaffold', 'over_scaffold']]);
  const b = row([['x', 'over_scaffold', 'appropriate_scaffold'], ['y', 'appropriate_scaffold', 'appropriate_scaffold'], ['w', 'over_scaffold', 'over_scaffold']]);
  eq(judgeCompare(a, b), { n: 2, agreeA: 1, agreeB: 1, fixed: 1, broke: 1 });
});
test('replyHistory gives the chat before the point', () => {
  const L = fixture();
  eq(replyHistory(L, L.replies[0]).length, 2);
});
test('validate accepts only test-point and imported experiments', () => {
  const L = fixture();
  L.experiments[0].kind = 'whole-chat';
  ok(validate(L).errors.some((e) => e.includes('kind "whole-chat"')));
});
test('anchorsFor uses only direct labels at the same point and skips the reply itself', () => {
  const L = fixture();
  eq(anchorsFor(L, 'A3', null), { overScaffold: [], appropriateScaffold: ['Try drawing it.'] });
  eq(anchorsFor(L, 'A3', 's1'), null);
  setLabel(L, 'r2', { answer: 'false', value: 'over_scaffold', shown: 'appropriate_scaffold' });
  eq(anchorsFor(L, 'A3', null).overScaffold, [], 'a validated label is not an anchor');
});
test('judgeTable measures each judge on the labelled replies', () => {
  const L = fixture();
  setLabel(L, 'r2', { answer: 'false', value: 'over_scaffold', shown: 'appropriate_scaffold', verdictId: 'v2' });
  const t = judgeTable(L);
  eq(t.length, 1); eq([t[0].acc.n, t[0].acc.agree, t[0].acc.fp], [1, 0, 1]);
});
test('saveVersion adds a version, and saving the same text again returns it', () => {
  const L = fixture();
  const a = saveVersion(L, 'tutor', 'New text', 'shorter');
  eq([a.created, a.version.v], [true, 2]);
  const b = saveVersion(L, 'tutor', 'New text');
  eq([b.created, b.version.v], [false, 2]);
  eq(L.prompts[0].versions[0].text.startsWith('Hello'), true, 'v1 unchanged');
});
test('a judge version saved with confidence off is its own version, and its runs do not ask for confidence', () => {
  const L = fixture(), text = versionOf(L, 'judge', 1).text;
  eq(latestJudge(L).confidence, true);
  const a = saveVersion(L, 'judge', text, 'no confidence', { confidence: false, fewShot: true });
  eq([a.created, a.version.v, a.version.confidence], [true, 2, false], 'the same text with confidence off');
  eq(saveVersion(L, 'judge', text, '', { confidence: false, fewShot: true }).created, false, 'saving it again reuses it');
  eq(saveVersion(L, 'judge', text, '', { fewShot: true }).version.v, 1, 'with confidence on, the old version');
  eq([latestJudge(L).v, latestJudge(L).confidence], [2, false]);
  eq([judgeVersion(L, 'judge', 1).confidence, judgeVersion(L, 'judge', 2).confidence], [true, false]);
  eq(saveVersion(L, 'tutor', 'Tutor text', '', { confidence: false }).version.confidence, undefined, 'tutor versions have no setting');
  eq(validate(L).errors, []);
  const M = merge(fixture(), L).lab;
  eq(M.prompts.find((p) => p.id === 'judge').versions.map((v) => [v.v, v.confidence]), [[1, undefined], [2, false]], 'merge keeps the two apart');
  a.version.confidence = true;
  ok(validate(L).errors.some((e) => e.includes('confidence')), 'confidence is false or left out');
});
test('upgradeLab gives the chat sources their current names and drops the sheet notes', () => {
  const L = testFixture();
  L.chats[0].dataset = 'Eedi lab'; L.chats[1].dataset = 'Over-scaffolding labelling';
  L.chats[1].note = 'Over-scaffolding labelling sheet, Sheet3. The sheet keeps only the messages that matter for scaffolding, so the chat starts part-way through.';
  ok(upgradeLab(L));
  eq([L.chats[0].dataset, L.chats[1].dataset, L.chats[1].note], ['Initial Golden Responses', 'Codebook Development Labeling', undefined]);
  eq(upgradeLab(L), false, 'a second upgrade changes nothing');
  L.chats[0].dataset = 'Sample 2'; L.chats[0].note = 'Checked by hand.';
  upgradeLab(L);
  eq([L.chats[0].dataset, L.chats[0].note], ['Golden Responses Batch 2', 'Checked by hand.'], 'other notes stay');
  L.config.judgeAnchors = true;
  ok(upgradeLab(L), 'the old lab-wide few-shot setting is dropped');
  eq('judgeAnchors' in L.config, false);
});
test('latestJudge is the newest saved version that is not archived', () => {
  const L = fixture();
  const { version } = saveVersion(L, 'judge', 'Judge v2');
  eq(latestJudge(L).v, 2);
  version.archived = true;
  eq(latestJudge(L).v, 1);
});
test('stageCounts counts the work open in Tutor, Review and Judge', () => {
  const L = fixture(), c = stageCounts(L, indexLab(L), 'tutor:1');
  eq(c, { tutor: 0, review: 2, judge: 1 });
  eq(stageCounts(L, indexLab(L)).review, 0, 'Review counts only the selected version');
  saveVersion(L, 'tutor', 'Not run yet');
  eq(stageCounts(L, indexLab(L)).tutor, 1, 'a version not evaluated counts');
});
test('merge renumbers a new prompt version and rewrites the references to it', () => {
  const A = fixture(), B = fixture();
  saveVersion(A, 'tutor', 'Only in A');
  B.prompts[0].versions.push({ v: 2, fp: fp('Only in B'), text: 'Only in B', savedAt: '', note: '', archived: false });
  B.experiments.push({ id: 'e2', name: 'B run', kind: 'points', tutor: { promptId: 'tutor', v: 2 }, pointIds: ['A3'] });
  B.replies.push({ id: 'rb', pointId: 'A3', chatId: 'A', sample: 0, text: 'B reply', author: { kind: 'prompt', promptId: 'tutor', v: 2, experimentId: 'e2' } });
  const m = merge(A, B);
  const v3 = m.lab.prompts[0].versions.find((v) => v.text === 'Only in B');
  eq(v3.v, 3); eq(m.lab.replies.find((r) => r.id === 'rb').author.v, 3); eq(m.lab.experiments.find((e) => e.id === 'e2').tutor.v, 3);
  eq(m.added.replies, 1); eq(m.conflicts, []); eq(validate(m.lab).errors, []);
  eq(A.replies.length, 3, 'inputs untouched');
});
test('merge keeps the current record on a conflict and one label per reply', () => {
  const A = fixture(), B = fixture();
  B.replies[0].text = 'changed';
  B.labels.push({ id: 'other', replyId: 's1', field: 'help', value: 'over_scaffold', judgement: 'direct', by: 'x' });
  const m = merge(A, B);
  eq(m.lab.replies[0].text, 'What do you notice?');
  eq(m.conflicts.length, 2); eq(validate(m.lab).errors, []);
});
test('makeReviewOnly drops a tutor version\'s text and fingerprint and keeps everything made with it', () => {
  const L = fixture(), before = counts(L);
  const f = makeReviewOnly(L, 'tutor', 1), v = versionOf(L, 'tutor', 1);
  eq([v.text, v.fp, v.reviewOnly, v.note], [undefined, undefined, true, 'First version']);
  eq([f.experiments.length, f.replies.length], [1, 2]);
  eq(counts(L), before, 'no record removed');
  eq(validate(L).errors, []);
  throws(() => makeReviewOnly(L, 'tutor', 1), 'already review only');
  throws(() => makeReviewOnly(L, 'judge', 1), 'judge prompts cannot be review only');
});
test('makeLabReviewOnly leaves no tutor text and every judge text', () => {
  const L = fixture();
  saveVersion(L, 'tutor', 'Second');
  eq(makeLabReviewOnly(L), 2);
  ok(promptsOf(L, 'tutor').every((p) => p.versions.every((v) => v.text == null && v.fp == null && isReviewOnly(v))));
  ok(versionOf(L, 'judge', 1).text === 'Judge the reply.');
  eq(makeLabReviewOnly(L), 0);
});
test('validate accepts a review-only tutor version and rejects one with text, a fingerprint, or on a judge', () => {
  const L = fixture();
  makeReviewOnly(L, 'tutor', 1);
  eq(validate(L).errors, []);
  const v = versionOf(L, 'tutor', 1);
  v.text = 'back'; ok(validate(L).errors.some((e) => e.includes('review only')), 'text');
  delete v.text; v.fp = fp(''); ok(validate(L).errors.some((e) => e.includes('review only')), 'fingerprint');
  delete v.fp; v.reviewOnly = 'yes'; ok(validate(L).errors.some((e) => e.includes('reviewOnly')), 'not true');
  v.reviewOnly = true;
  versionOf(L, 'judge', 1).reviewOnly = true; ok(validate(L).errors.some((e) => e.includes('reviewOnly')), 'judge');
});
test('a review-only version takes no new versions or description edits, and makes no request', () => {
  const L = fixture();
  makeReviewOnly(L, 'tutor', 1);
  throws(() => saveVersion(L, 'tutor', 'More'), 'no new version from a review-only prompt');
  throws(() => setVersionNote(L, 'tutor', 1, 'x'), 'description read only');
  eq(replyPromptText(L, L.replies[0]), null);
  eq(placeholderNeeds(L, versionOf(L, 'tutor', 1).text), []);
  const p = newPrompt(L, 'tutor', 'Fresh', 'New prompt'); // a new tutor still works
  eq(validate(L).errors, []); eq(p.versions[0].v, 1);
});
test('evaluationPlan gives a review-only version no new replies, only the judge', () => {
  const L = fixture();
  L.points.push({ id: 'A1', chatId: 'A', turn: 1, kind: 'flagged' });
  makeReviewOnly(L, 'tutor', 1);
  eq(evaluationPlan(L, indexLab(L), ['tutor:1'], 1), [], 'A1 has no reply, but none is added');
  L.verdicts = [];
  const plan = evaluationPlan(L, indexLab(L), ['tutor:1'], 1)[0];
  eq([plan.fresh, plan.add, plan.todo.length], [0, [], 2]);
});
test('merge matches review-only versions by number and keeps the one here', () => {
  const full = fixture(), ro = fixture();
  makeReviewOnly(ro, 'tutor', 1);
  const a = merge(full, ro);
  eq(a.lab.prompts[0].versions.length, 1); ok(a.lab.prompts[0].versions[0].text.startsWith('Hello'), 'the full file keeps its text');
  eq(a.conflicts, []); eq(validate(a.lab).errors, []);
  const b = merge(ro, full);
  eq(b.lab.prompts[0].versions.length, 1); ok(isReviewOnly(b.lab.prompts[0].versions[0]), 'a review-only lab stays review only');
  eq(b.conflicts, []); eq(validate(b.lab).errors, []);
});
test('metadataFields and missingMetadata: a field another chat has, or an empty one, is missing', () => {
  const L = fixture();
  L.chats.push({ id: 'B', topic: 'Area', messages: [], context: { metadata: [{ type: 'AssessmentContext', name: 'ACTIVITY', value: 'Area quiz' }, { type: 'Mood', name: 'Mood', value: ' ' }] } });
  eq(metadataFields(L).map((f) => [f.name, f.chats]), [['ACTIVITY', 2], ['Mood', 1]]);
  eq(missingMetadata(L, L.chats[0]), { names: [], plan: false });
  eq(missingMetadata(L, L.chats[1]), { names: ['Mood'], plan: true });
});
test('an empty metadata value is not sent', () => {
  const L = fixture();
  L.chats[0].context.metadata[1].value = '';
  ok(!contextText(L.chats[0]).includes('(Mood)'));
});
test('editing metadata keeps the context that replies and verdicts were made with', () => {
  const L = fixture(), before = contextText(L.chats[0]);
  setMetadataValue(L, 'A', 'Mood', 'Anxious\nand tired');
  eq(L.chats[0].context.metadata[1].value, 'Anxious and tired', 'one line');
  eq(L.chats[0].earlierContexts.length, 1);
  eq([L.replies.map((r) => r.contextN), L.verdicts.map((v) => v.contextN)], [[1, 1, 1], [1, 1]]);
  let ix = indexLab(L);
  eq(contextAt(ix, 'A', 1), before);
  ok(contextAt(ix, 'A', undefined).includes('Anxious and tired'));
  setPlan(L, 'A', '<pedagogical_plan>Wait.</pedagogical_plan>');
  eq(L.chats[0].earlierContexts.length, 1, 'nothing new was made with the first edit');
  setMetadataValue(L, 'A', 'Mood', 'Anxious and tired');
  eq(L.chats[0].earlierContexts.length, 1, 'no change, no snapshot');
  eq(validate(L).errors, []);
  L.replies[0].contextN = 9;
  ok(validate(L).errors.some((e) => e.includes('earlier context 9')));
});
test('addMetadataField and removeMetadataField work on every chat', () => {
  const L = fixture();
  L.chats.push({ id: 'B', topic: 'Area', messages: [], context: { metadata: [{ type: 'AssessmentContext', name: 'ACTIVITY', value: 'Area quiz' }] } });
  addMetadataField(L, 'Signals', 'Effort');
  eq(L.chats.map((c) => c.context.metadata.at(-1)), [{ type: 'Signals', name: 'Effort', value: '' }, { type: 'Signals', name: 'Effort', value: '' }]);
  eq(L.chats[0].earlierContexts, undefined, 'an empty field changes nothing sent');
  eq(missingMetadata(L, L.chats[0]).names, ['Effort']);
  throws(() => addMetadataField(L, 'Signals', 'Effort'));
  throws(() => addMetadataField(L, 'Two words', 'X'));
  setMetadataValue(L, 'B', 'Mood', 'Calm');
  eq(L.chats[1].context.metadata.at(-1), { type: 'Mood', name: 'Mood', value: 'Calm' }, 'a missing field is added with its type');
  removeMetadataField(L, 'Mood');
  eq(L.chats.map((c) => c.context.metadata.map((m) => m.name)), [['ACTIVITY', 'Effort'], ['ACTIVITY', 'Effort']]);
  eq(L.chats[0].earlierContexts.length, 1);
  eq(validate(L).errors, []);
});
test('placeholderFor uses the production slots for their items and Session for the rest, and each fills', () => {
  const L = fixture();
  eq([placeholderFor('ACTIVITY'), placeholderFor('CONVERSATION_HISTORY'), placeholderFor('Mood')], ['{ChatConstants.Activity}', '{ChatConstants.ConversationHistory}', '{Session.Mood}']);
  const parts = systemParts('Mood: ' + placeholderFor('Mood') + '\n## Constraints\nBe brief.', contextText(L.chats[0]));
  eq(parts.find((p) => p.slot === 'Session.Mood')?.t, 'Calm');
});
test('mixedRate equals the labelled rate when every reply is labelled', () => {
  const r = mixedRate({ k: 6, n: 10 }, []);
  eq(r.estimate, 0.6); eq(r.labelled, 10); ok(r.lo < 0.6 && r.hi > 0.6);
});
test('mixedRate narrows as labels replace verdicts and as the judge is measured on more labels', () => {
  const acc = (t) => ({ tp: 8 * t, fn: 2 * t, tn: 8 * t, fp: 2 * t, sens: 0.8, spec: 0.8 });
  const width = (r) => r.hi - r.lo;
  const none = mixedRate({ k: 0, n: 0 }, [{ k: 30, n: 60, acc: acc(1) }]);
  const half = mixedRate({ k: 15, n: 30 }, [{ k: 15, n: 30, acc: acc(1) }]);
  const better = mixedRate({ k: 0, n: 0 }, [{ k: 30, n: 60, acc: acc(10) }]);
  ok(none.corrects, 'corrected for the judge');
  ok(width(half) < width(none), `labels narrow it: ${width(half)} < ${width(none)}`);
  ok(width(better) < width(none), `a better-measured judge narrows it: ${width(better)} < ${width(none)}`);
  eq(mixedRate({ k: 0, n: 0 }, []), null);
});
test('versionScore counts labels where there are any and verdicts elsewhere', () => {
  const L = fixture();
  let sc = versionScore(L, indexLab(L), 'tutor', 1);
  eq([sc.n, sc.labelled, sc.k], [2, 0, 2]);
  setLabel(L, 'r2', { answer: 'false', value: 'over_scaffold', shown: 'appropriate_scaffold', verdictId: 'v2' });
  sc = versionScore(L, indexLab(L), 'tutor', 1);
  eq([sc.n, sc.labelled, sc.k], [2, 1, 1]);
  eq(versionScore(L, indexLab(L), 'judge', 1), null);
});
test('labelsSince lists the labels set after the last import or export, newest first', () => {
  const L = fixture();
  setLabel(L, 'r1', { answer: 'true', shown: 'appropriate_scaffold', verdictId: 'v1' });
  L.labels.find((l) => l.replyId === 'r1').at = '2026-11-10T10:00:00Z';
  setLabel(L, 'r2', { answer: 'false', value: 'over_scaffold', shown: 'appropriate_scaffold' });
  L.labels.find((l) => l.replyId === 'r2').at = '2026-11-10T11:00:00Z';
  eq(labelsSince(L, '2026-11-05T00:00:00Z').map((l) => l.replyId), ['r2', 'r1'], 'the imported SME label is older');
  eq(labelsSince(L, '2026-11-10T10:30:00Z').map((l) => l.replyId), ['r2']);
});
test('reviewQueue shows the replies with no label, only the labelled ones, or all of them', () => {
  const L = fixture();
  setLabel(L, 'r1', { answer: 'true', shown: 'appropriate_scaffold', verdictId: 'v1' });
  const ix = indexLab(L), ids = (reviewed) => reviewQueue(L, ix, { version: 'tutor:1', reviewed }).map((r) => r.id);
  eq(ids(undefined), ['r2'], 'not reviewed by default');
  eq(ids('no'), ['r2']);
  eq(ids('yes'), ['r1']);
  eq(ids('all'), ['r1', 'r2']);
  eq(reviewQueue(L, ix, { reviewed: 'yes' }).map((r) => r.id), ['r1', 's1'], 'a labelled reply with no verdict counts as reviewed');
});
test('logEntry adds one entry per action and groupLog groups them by kind, newest first', () => {
  const log = [];
  logEntry(log, { kind: 'Labels', text: 'Labelled a reply.' }, '2026-12-01T10:00:00Z');
  logEntry(log, { kind: 'Evaluations', text: 'Evaluated Tutor v3.' }, '2026-12-01T11:00:00Z').n += 250;
  logEntry(log, { kind: 'Labels', text: 'Removed a label.' }, '2026-12-01T12:00:00Z');
  eq(log.length, 3, 'one entry per action, however many records it touched');
  eq(log[1].n, 251);
  const g = groupLog(log);
  eq(g.map((x) => x.kind), ['Labels', 'Evaluations'], 'kinds in their set order');
  eq(g[0].entries.map((e) => e.text), ['Removed a label.', 'Labelled a reply.']);
  eq(g[0].n, 2);
  eq(groupLog([{ kind: 'Something new', text: 'x', n: 1, at: '' }])[0].kind, 'Something new', 'an unknown kind still shows');
});
test('verdictFor picks the newest judge version, then the verdict made last, with no time on the verdicts', () => {
  const L = fixture();
  L.verdicts.push({ id: 'v1b', replyId: 'r1', judge: { promptId: 'judge', v: 1, model: 'm' }, help: 'over_scaffold' });
  eq(verdictFor(indexLab(L), 'r1').id, 'v1b', 'the later verdict of the same version');
  saveVersion(L, 'judge', 'Judge v2');
  L.verdicts.push({ id: 'v2a', replyId: 'r1', judge: { promptId: 'judge', v: 2, model: 'm' }, help: 'under_scaffold' });
  L.verdicts.push({ id: 'v1c', replyId: 'r1', judge: { promptId: 'judge', v: 1, model: 'm' }, help: 'appropriate_scaffold' });
  eq(verdictFor(indexLab(L), 'r1').id, 'v2a', 'a newer version beats a later verdict of an older one');
});
test('needFilter narrows a version to the replies made with the session data asked for', () => {
  const L = fixture();
  L.chats.push({ id: 'B', topic: 'Bare', messages: [{ turn: 1, role: 'student', text: 'Hi' }, { turn: 2, role: 'tutor', text: 'Hello' }], context: { metadata: [] } });
  L.points.push({ id: 'B2', chatId: 'B', turn: 2, kind: 'flagged' });
  L.replies.push({ id: 'rb', pointId: 'B2', chatId: 'B', sample: 0, text: 'Hi there', author: { kind: 'prompt', promptId: 'tutor', v: 1, experimentId: 'e1' } });
  L.verdicts.push({ id: 'vb', replyId: 'rb', judge: { promptId: 'judge', v: 1, model: 'm' }, help: 'over_scaffold' });
  L.questions = { 7: { text: 'What is 3 x 3?' } }; L.chats[0].questionId = 7;
  const text = L.prompts[0].versions[0].text;
  let ix = indexLab(L);
  const ids = (need) => versionReplies(L, ix, 'tutor', 1, needFilter(L, ix, need ? need.split(',') : [])).map((r) => r.id);
  eq(needFilter(L, ix, []), null, 'nothing picked filters nothing');
  eq(ids('question'), ['r1', 'r2']);
  eq(ids('field:Mood'), ['r1', 'r2']);
  eq(ids('plan'), ['r1', 'r2']);
  eq(placeholderNeeds(L, text), ['field:ACTIVITY', 'plan'], 'the default: what the placeholders use, not {Session.Metadata}');
  eq(placeholderNeeds(L, 'Hi {Session.Mood} {Session.Nope}'), ['field:Mood'], 'a field no conversation has is left out');
  eq(ids(placeholderNeeds(L, text).join(',')), ['r1', 'r2'], 'chat B has no ACTIVITY');
  eq(ids('question,field:Nope'), [], 'a reply must meet every need picked');
  eq(reviewQueue(L, ix, { version: 'tutor:1', only: needFilter(L, ix, ['question']) }).map((r) => r.id), ['r1', 'r2'], 'Review takes the same filter');
  eq(versionScore(L, ix, 'tutor', 1, judgeTable(L, ix), 'appropriate_scaffold', false, needFilter(L, ix, ['question'])).n, 2);
  eq(versionScore(L, ix, 'tutor', 1, judgeTable(L, ix), 'appropriate_scaffold', false).n, 3);
  setMetadataValue(L, 'A', 'Mood', '');
  ix = indexLab(L);
  eq(ids('field:Mood'), ['r1', 'r2'], 'a reply counts the context it was sent with');
  eq([...versionStatus(L, ix, 'tutor', 1, undefined, needFilter(L, ix, ['question'])).perPoint.keys()], ['A3'], 'the points left out are left out of the tries too');
});
test('reviewQueue with labelled keeps labelled replies in their place', () => {
  const L = fixture();
  setLabel(L, 'r1', { answer: 'true', shown: 'appropriate_scaffold', verdictId: 'v1' });
  const ix = indexLab(L);
  eq(reviewQueue(L, ix, { version: 'tutor:1' }).map((r) => r.id), ['r2']);
  eq(reviewQueue(L, ix, { version: 'tutor:1', labelled: true }).map((r) => r.id), ['r1', 'r2']);
});
test('versionExperiments and the Review queue by version', () => {
  const L = fixture(), ix = indexLab(L);
  eq(versionExperiments(L, 'tutor', 1).map((e) => e.id), ['e1']);
  eq(reviewQueue(L, ix, { version: 'tutor:1' }).length, 2);
  eq(reviewQueue(L, ix, { version: 'tutor:2' }).length, 0);
});
test('experimentRate uses a label where there is one', () => {
  const L = fixture();
  eq(experimentRate(L, L.experiments[0]), { k: 2, n: 2, labelled: 0 });
  setLabel(L, 'r2', { answer: 'false', value: 'over_scaffold', shown: 'appropriate_scaffold' });
  eq(experimentRate(L, L.experiments[0]), { k: 1, n: 2, labelled: 1 });
});

// ---------- the held-out test set ----------
// The fixture with a second chat T in the test set: point T1, the real message (labelled Over Scaffold) and a Golden
// Response, plus a Tutor v1 reply there, which counts towards Tutor v1's score.
function testFixture() {
  const L = fixture();
  L.chats.push({ id: 'T', topic: 'Held out', split: 'test', messages: [{ turn: 1, role: 'tutor', text: 'Is it 4 or 5?' }], context: { metadata: [], plan: '' } });
  L.points.push({ id: 'T1', chatId: 'T', turn: 1, kind: 'flagged' });
  newPrompt(L, 'tutor', 'Production', 'What students got.');
  L.experiments.push({ id: 'eT', name: 'Real', kind: 'imported', tutor: { promptId: 'production', v: 1 }, judge: null, pointIds: ['T1'] });
  L.replies.push({ id: 'tp', pointId: 'T1', chatId: 'T', sample: 0, text: 'Is it 4 or 5?', author: { kind: 'prompt', promptId: 'production', v: 1, experimentId: 'eT' } });
  L.replies.push({ id: 'ts', pointId: 'T1', chatId: 'T', sample: 0, text: 'How did you get that?', author: { kind: 'sme', name: SME } });
  L.replies.push({ id: 'tr', pointId: 'T1', chatId: 'T', sample: 0, text: 'Think again.', author: { kind: 'prompt', promptId: 'tutor', v: 1, experimentId: 'e1' } });
  L.labels.push({ id: 'ltp', replyId: 'tp', field: 'help', value: 'over_scaffold', judgement: 'direct', by: SME, at: '2026-11-01T00:00:00Z' });
  L.labels.push({ id: 'lts', replyId: 'ts', field: 'help', value: 'appropriate_scaffold', judgement: 'direct', by: SME, at: '2026-11-01T00:00:00Z' });
  L.labels.push({ id: 'ltr', replyId: 'tr', field: 'help', value: 'appropriate_scaffold', judgement: 'direct', by: SME, at: '2026-11-01T00:00:00Z' });
  L.verdicts.push({ id: 'vtr', replyId: 'tr', judge: { promptId: 'judge', v: 1, model: 'm' }, help: 'over_scaffold' });
  return L;
}
test('the test set fixture is valid, and a split other than test is not', () => {
  const L = testFixture();
  eq(validate(L).errors, []);
  L.chats[1].split = 'train';
  ok(validate(L).errors.some((e) => e.includes('split')), 'bad split');
});
test('test points count towards tutor scores and evaluation like train points', () => {
  const L = testFixture(), ix = indexLab(L), st = versionStatus(L, ix, 'tutor', 1);
  ok(isTestPoint(ix, 'T1') && !isTestPoint(ix, 'A3'), 'T1 is a test point');
  eq([...st.perPoint.keys()], ['A3', 'T1']);
  ok(st.replies.some((r) => r.id === 'tr'), 'the reply at T1 is scored');
  eq(versionScore(L, ix, 'tutor', 1).n, 3);
  eq(experimentRate(L, L.experiments[0], ix), { k: 3, n: 3, labelled: 1 });
  newPrompt(L, 'tutor', 'Fresh', 'New.');
  eq(evaluationPlan(L, indexLab(L), ['fresh:1'], 1).map((x) => x.add.map((a) => a.pointId)), [['A3', 'T1']]);
});
test('Review shows replies on both splits, and its split filter keeps one', () => {
  const L = testFixture(), ix = indexLab(L), ids = (split) => reviewQueue(L, ix, { version: 'tutor:1', labelled: true, split }).map((r) => r.id);
  ok(ids('').includes('tr') && ids('').includes('r1'), 'both splits');
  eq(ids('test'), ['tr']);
  ok(!ids('train').includes('tr') && ids('train').includes('r1'), 'train only');
});
test('the development judge table leaves out the test set, and the test table counts only committed judges', () => {
  const L = testFixture(), ix = indexLab(L), dev = judgeTable(L, ix);
  ok(dev.every((t) => t.items.every((x) => x.replyId !== 'tr')), 'tr not in the dev table');
  eq(unjudgedLabelled(L, ix, { promptId: 'judge', v: 1 }).map((r) => r.id), ['s1']);
  eq(judgeTable(L, ix, { split: 'test' }), [], 'no committed judge yet');
  commitJudge(L, 'judge', 1, 'm');
  eq(judgeTable(L, indexLab(L), { split: 'test' }).map((t) => t.items.map((x) => x.replyId)), [['tr']]);
});
test('Analyse errors on a committed judge\'s test row lists test replies only, and the train row none', () => {
  const L = testFixture();
  L.labels.push({ id: 'l1', replyId: 'r1', field: 'help', value: 'over_scaffold', judgement: 'false', by: 'x' });
  commitJudge(L, 'judge', 1, 'm');
  const ix = indexLab(L), test = judgeTable(L, ix, { split: 'test' })[0], dev = judgeTable(L, ix).find((t) => t.judge.v === 1);
  eq(errorQueue(L, ix, test, {}).map((x) => x.r.id), ['tr'], 'the judge said Over Scaffold where the label is Appropriate');
  eq(errorQueue(L, ix, test, { show: 'all' }).map((x) => x.r.id), ['tr']);
  ok(!errorQueue(L, ix, dev, { show: 'all' }).some((x) => x.r.id === 'tr'), 'no test reply in the train row');
  eq(errorSources(L, ix, test), [{ name: '', n: 1 }]);
});
test('few-shot belongs to the judge version, a judge without anchors is a separate judge, and older verdicts count as made with them', () => {
  const L = fixture(), text = versionOf(L, 'judge', 1).text;
  eq([latestJudge(L).anchors, judgeVersion(L, 'judge', 1).anchors], [true, true], 'v1 was saved with few-shot');
  const b = saveVersion(L, 'judge', text);
  eq([b.created, b.version.v, b.version.fewShot], [true, 2, undefined], 'the same text without few-shot is a new version, off by default');
  eq(saveVersion(L, 'judge', text, '', { fewShot: true }).version.v, 1, 'with few-shot, the old version');
  eq(merge(fixture(), L).lab.prompts.find((p) => p.id === 'judge').versions.map((v) => [v.v, v.fewShot]), [[1, true], [2, undefined]], 'merge keeps the two apart');
  eq(saveVersion(L, 'tutor', 'Tutor text', '', { fewShot: true }).version.fewShot, undefined, 'tutor versions have no setting');
  b.version.fewShot = false;
  ok(validate(L).errors.some((e) => e.includes('fewShot')), 'fewShot is true or left out');
  delete b.version.fewShot;
  L.verdicts.push({ id: 'vs', replyId: 's1', judge: { promptId: 'judge', v: 2, model: 'm' }, help: 'appropriate_scaffold' });
  const j = latestJudge(L);
  eq([j.v, j.anchors], [2, false]);
  eq(unjudgedLabelled(L, indexLab(L), j).map((r) => r.id), ['s1'], 'the verdict with anchors does not count');
  L.verdicts.push({ id: 'vn', replyId: 's1', judge: { promptId: 'judge', v: 2, model: 'm', anchors: false }, help: 'over_scaffold' });
  const ix = indexLab(L), rows = judgeTable(L, ix);
  eq(unjudgedLabelled(L, ix, j), []);
  eq(verdictFor(ix, 's1', { promptId: 'judge', v: 2, anchors: true }).id, 'vs');
  eq(rows.map((t) => [usedAnchors(t.judge), t.acc.agree]), [[false, 0], [true, 1]], 'no-anchors row first, then the one with anchors');
  ok(judgeName(L, rows[0].judge).endsWith('· m'), 'the default has no marker');
  ok(judgeName(L, rows[1].judge).endsWith('· with few-shot positive examples'));
  eq(validate(L).errors, []);
  L.verdicts[L.verdicts.length - 1].judge.anchors = true;
  ok(validate(L).errors.some((e) => e.includes('anchors')), 'anchors is false or left out');
});
test('the Judge page runs the picked judge version on the train labels, or the latest', () => {
  const L = fixture();
  saveVersion(L, 'judge', 'Judge v2');
  eq(trainJudge(L, '').v, 2, 'the latest judge when none is picked');
  eq([trainJudge(L, 'judge:1').v, trainJudge(L, 'judge:1').text], [1, versionOf(L, 'judge', 1).text], 'the picked version and its text');
  eq(trainJudge(L, 'judge:9').v, 2, 'a missing version falls back to the latest judge');
  eq([trainJudge(L, 'judge:1').anchors, trainJudge(L, 'judge:2').anchors], [true, false], 'each version\'s own few-shot setting');
  const ix = indexLab(L), todo = unjudgedLabelled(L, ix, trainJudge(L, 'judge:1')).map((r) => r.id);
  ok(todo.every((id) => !isTestPoint(ix, ix.reply.get(id).pointId)), 'only train replies');
  L.prompts.find((p) => p.id === 'judge').versions.find((v) => v.v === 1).archived = true;
  eq(trainJudge(L, 'judge:1').v, 2, 'an archived version falls back to the latest judge');
});
test('tutor evaluations use the picked judge, and its verdicts are the ones shown and scored', () => {
  const L = fixture();
  saveVersion(L, 'judge', 'Judge v2');
  L.verdicts.push({ id: 'v1b', replyId: 'r1', judge: { promptId: 'judge', v: 2, model: 'm' }, help: 'over_scaffold' });
  eq(tutorJudge(L).v, 2, 'the latest judge when none is picked');
  eq(verdictFor(indexLab(L), 'r1').id, 'v1b', 'the newest verdict when none is picked');
  L.config.tutorJudge = { promptId: 'judge', v: 1 };
  const ix = indexLab(L);
  eq([tutorJudge(L).v, latestJudge(L).v], [1, 2], 'the Judge page keeps the latest judge');
  eq(verdictFor(ix, 'r1').id, 'v1', 'the picked judge\'s verdict');
  eq(versionStatus(L, ix, 'tutor', 1).state, 'current', 'judge v1 has judged every reply');
  eq(versionScore(L, ix, 'tutor', 1).judges.map((g) => g.judge.v), [1]);
  eq(stageCounts(L, ix).tutor, 0);
  eq(validate(L).errors, []);
  L.config.tutorJudge = { promptId: 'judge', v: 9 };
  ok(validate(L).errors.some((e) => e.includes('tutorJudge')), 'a missing version is an error');
  eq(tutorJudge(L).v, 2, 'a missing version falls back to the latest judge');
  L.config.tutorJudge = { promptId: 'judge', v: 1 };
  L.prompts.find((p) => p.id === 'judge').versions.find((v) => v.v === 1).archived = true;
  eq(tutorJudge(L).v, 2, 'an archived version falls back to the latest judge');
  delete L.prompts.find((p) => p.id === 'judge').versions.find((v) => v.v === 1).archived;
  deleteJudge(L, 'judge', 1);
  eq(L.config.tutorJudge, undefined, 'deleting the picked version clears the pick');
});
test('the test table keeps one row per committed judge whatever its anchors setting', () => {
  const L = testFixture();
  L.verdicts.push({ id: 'vtp', replyId: 'tp', judge: { promptId: 'judge', v: 1, model: 'm', anchors: false }, help: 'over_scaffold' });
  commitJudge(L, 'judge', 1, 'm');
  const rows = judgeTable(L, indexLab(L), { split: 'test' });
  eq(rows.map((t) => t.items.length), [2]);
  ok(!usedAnchors(rows[0].judge) && !judgeName(L, rows[0].judge).includes('few-shot'), 'named as made without examples');
});
test('anchorsFor gives nothing at a test point', () => {
  const L = testFixture();
  eq(anchorsFor(L, 'T1', 'tp'), null);
  ok(anchorsFor(L, 'A3', null), 'the development point still has anchors');
});
test('commitJudge records the commit once, and testPlan lists the test replies the judge has not judged', () => {
  const L = testFixture(), j = { promptId: 'judge', v: 1 };
  eq(testPlan(L, indexLab(L), j).map((r) => r.id), ['tp', 'ts']);
  const v = commitJudge(L, 'judge', 1, 'm');
  eq(v.committed.model, 'm');
  eq(validate(L).errors, []);
  throws(() => commitJudge(L, 'judge', 1, 'm'), 'a second commit');
  throws(() => commitJudge(L, 'tutor', 1, 'm'), 'a tutor version');
  L.verdicts.push({ id: 'vtp', replyId: 'tp', judge: { promptId: 'judge', v: 1, model: 'm' }, help: 'over_scaffold' });
  eq(testPlan(L, indexLab(L), j).map((r) => r.id), ['ts']);
  const again = merge(testFixture(), L).lab;
  ok(again.prompts.find((p) => p.id === 'judge').versions[0].committed, 'merge keeps the commit');
});

// ---------- the committed data/scaffolding-judge-only.json ----------
fileTest('the file is valid', (L) => { const { errors } = validate(L); eq(errors.slice(0, 5), []); });
fileTest('the chats, break points and Golden Responses are all there', (L) => {
  const c = counts(L);
  ok(c.chats >= 11 && c.points >= 35 && c.labels >= 137, JSON.stringify(c));
  ok(L.points.every((p) => p.kind === 'flagged'), 'only flagged points');
  ok(L.experiments.every((e) => EXP_KINDS.includes(e.kind) && !e.chunks), 'no whole chats or best chunks');
});
fileTest('the labels are named for scaffolding', (L) => {
  eq([L.config.helpLabels.appropriate_scaffold, L.config.helpLabels.over_scaffold, L.config.helpLabels.under_scaffold], ['Appropriate Scaffolding', 'Over Scaffold', 'Under Scaffold']);
});
fileTest('it keeps Production v1 (locked) and the Scaffolding judge from v1', (L) => {
  const prod = L.prompts.find((p) => p.id === 'production'), judge = L.prompts.find((p) => p.id === 'scaffolding');
  eq([prod.locked, prod.versions[0].v], [true, 1]);
  eq([judge.role, judge.name, judge.versions[0].v], ['judge', 'Scaffolding', 1]);
  ok(!judge.versions[0].text.includes('meets_expectation'), 'the text of the former Help judge v2');
});
fileTest('every verdict comes from the Scaffolding judge and has a confidence', (L) => {
  ok(L.verdicts.every((v) => v.judge.promptId === 'scaffolding' && v.judge.v != null && v.probs), 'Scaffolding judge with probs');
});
fileTest('the Subject Matter Expert replies and flagged originals are labelled', (L) => {
  const ix = indexLab(L), sme = L.replies.filter((r) => r.author.kind === 'sme');
  ok(sme.length >= 102, `${sme.length} SME replies`);
  ok(sme.every((r) => ix.label.has(r.id)), 'every SME reply is labelled');
  ok(sme.filter((r) => truth(ix, r.id) === 'appropriate_scaffold').length >= 0.9 * sme.length, 'nearly every SME reply is appropriate_scaffold');
  const prod = ix.byExp.get('exp-production') || [];
  ok(prod.length >= 35 && prod.every((r) => ix.label.has(r.id)), 'every flagged original is labelled');
  ok(prod.filter((r) => truth(ix, r.id) === 'over_scaffold').length >= 0.9 * prod.length, 'nearly every flagged original is over_scaffold');
});
// S2-G1 was removed in the judge v16 test set review (December 2026): which answer the student chose is not known.
fileTest('the Golden Responses Batch 2 test set holds 10 chats, 31 break points and 133 labelled replies', (L) => {
  const ix = indexLab(L), chats = L.chats.filter(isTestChat), pts = L.points.filter((p) => isTestPoint(ix, p.id)), rs = testReplies(L, ix);
  eq([chats.length, pts.length, rs.length], [10, 31, 133]);
  ok(!ix.point.has('S2-G1'), 'S2-G1 is removed');
  ok(rs.every((r) => ix.label.has(r.id)), 'every test reply is labelled');
  ok(rs.every((r) => !r.text.includes('~~')), 'no struck-through text');
  ok(ix.reply.get('r-sme-S2-A5-1').text.startsWith('That would be x + y'), 'the struck first attempt is gone');
  ok(L.chats.filter((c) => !isTestChat(c)).length >= 11, 'the development chats are still there');
});
fileTest('the Codebook Development Labeling chats are train, with one labelled Production reply at each key moment', (L) => {
  const ix = indexLab(L), chats = L.chats.filter((c) => c.dataset === 'Codebook Development Labeling');
  if (!chats.length) return; // a file from before the labelling sheet was added
  const pts = L.points.filter((p) => chats.some((c) => c.id === p.chatId)), rs = ix.byExp.get('exp-labelling-production') || [];
  eq([chats.length, pts.length, rs.length], [10, 85, 85]);
  ok(chats.every((c) => !isTestChat(c) && c.questionId == null), 'train, with no question');
  ok(rs.every((r) => r.author.promptId === 'production' && r.author.v === 1 && ix.label.get(r.id)?.judgement === 'direct'), 'Production v1, labelled directly');
  eq([rs.filter((r) => truth(ix, r.id) === 'over_scaffold').length, rs.filter((r) => truth(ix, r.id) === 'appropriate_scaffold').length], [35, 50]);
});
fileTest('every prompt fingerprint matches what this browser computes', (L) => {
  for (const p of L.prompts) for (const v of p.versions) if (!isReviewOnly(v)) eq(fp(v.text), v.fp, `${p.id} v${v.v}`);
});
fileTest('a review-only version keeps no text or fingerprint', (L) => {
  for (const p of L.prompts) for (const v of p.versions) if (isReviewOnly(v)) ok(v.text == null && v.fp == null && p.role === 'tutor', `${p.id} v${v.v}`);
});
fileTest('every reply can rebuild its request, unless its version is review only', (L) => {
  setConfig(L.config);
  const ix = indexLab(L);
  for (const r of L.replies.filter((x) => x.author.kind === 'prompt' && !isReviewOnly(versionOf(L, x.author.promptId, x.author.v))).slice(0, 200)) {
    const p = replyPromptText(L, r);
    ok(p != null, r.id);
    ok(renderSystem(p, contextText(ix.chat.get(r.chatId))).length > 100, r.id);
  }
});
fileTest('exporting and importing again gives the same counts', (L) => {
  const again = JSON.parse(JSON.stringify(L));
  eq(counts(again), counts(L));
  eq(validate(merge(L, again).lab).errors, []);
  eq(merge(L, again).conflicts, []);
});

// ---------- runner ----------
function runAll(list, arg) {
  return list.map(({ name, fn }) => { try { fn(arg); return { name, pass: true }; } catch (e) { return { name, pass: false, error: e.message }; } });
}
