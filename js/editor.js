// The one prompt editor, for tutor and judge prompts alike. Saved versions never change: typing into a saved
// version starts a draft (kept in memory), and "Save as version N" adds a new version.
// State per role in S.editor[role]: { promptId, v, draft, note, diff, base, name, confidence, fewShot }.
// confidence and fewShot (judge only): the draft's settings, saved with it. Left out, the draft keeps the shown
// version's settings.
// base ('promptId:v') puts the editor in edit-a-copy mode (the Tutor page's Edit): the draft starts as that version's
// text, changes are shown against it, and saving adds the next version to promptId (the base's prompt, or Tutor when
// that is locked) or makes a new tutor prompt called name. base BLANK (New tutor on the Tutor page) starts from no
// text, and can only be saved as a new tutor.
const BLANK = '__blank';
// The change-log kind (LOG_KINDS) of a saved prompt, by role.
const PROMPT_KIND = { tutor: 'Tutor versions', judge: 'Judge' };

function editorState(role) {
  const lab = S.work.lab, st = (S.editor[role] ||= { promptId: null, v: null, draft: null, note: '', diff: false });
  const ps = promptsOf(lab, role);
  if (!ps.some((p) => p.id === st.promptId)) { // start on the prompt saved most recently
    const newest = (p) => p.versions.reduce((m, v) => (String(v.savedAt || '') > m ? String(v.savedAt || '') : m), '');
    st.promptId = [...ps].sort((a, b) => newest(b).localeCompare(newest(a)))[0]?.id || null; st.v = null; st.draft = null;
  }
  const p = ps.find((x) => x.id === st.promptId);
  if (p && !p.versions.some((x) => x.v === st.v)) st.v = latestVersion(p)?.v ?? p.versions.at(-1)?.v ?? null;
  return { st, p, ps, version: p ? p.versions.find((x) => x.v === st.v) : null };
}

// The saved version the editor shows, or null while there is an unsaved draft.
function editorVersion(role) {
  const { st, p, version } = editorState(role);
  return p && version && st.draft == null ? { prompt: p, version } : null;
}

// Where a new version started from base goes: the base's own prompt, or the first tutor prompt that takes new
// versions when that one is locked or review only. None for BLANK.
function createTarget(lab, base) {
  if (base === BLANK) return null;
  const [pid] = base.split(':'), p = lab.prompts.find((x) => x.id === pid), open = (x) => !x.locked && !allReviewOnly(x);
  if (p && open(p)) return p.id;
  return promptsOf(lab, p?.role || 'tutor').find(open)?.id || null;
}
function baseName(base) {
  const [pid, v] = base.split(':');
  return `${S.work.lab.prompts.find((x) => x.id === pid)?.name || pid} v${v}`;
}
function baseText(st) {
  if (st.base === BLANK) return '';
  const [pid, v] = st.base.split(':'), version = versionOf(S.work.lab, pid, Number(v));
  return isReviewOnly(version) ? '' : version?.text ?? '';
}
// Open the editor on a new draft started from a saved version.
function startCreate(role, base) {
  S.editor[role] = { promptId: createTarget(S.work.lab, base), v: null, draft: null, note: '', diff: false, base, name: '' };
  S.editor[role].draft = baseText(S.editor[role]);
}

function createEditor(role) {
  const L = S.work.lab, st = S.editor[role], target = L.prompts.find((x) => x.id === st.promptId);
  const next = target ? nextVersion(target) : 1;
  const blank = st.base === BLANK;
  return `<div class="editor" data-role="${role}">
    <div class="row"><h3>${blank ? `New ${role}` : 'Edit a copy'}</h3><span class="spacer"></span><span class="muted" id="ed-status-${role}">${editorStatus(role)}</span></div>
    ${role === 'tutor' ? placeholderBar(st.draft) : ''}
    <textarea class="prompt" data-ed="text" data-role="${role}" spellcheck="false">${esc(st.draft)}</textarea>
    <input class="wide" data-ed="note" data-role="${role}" placeholder="What changed in this version (optional)" value="${esc(st.note)}">
    <div class="row">
      ${blank ? '' : `<button class="btn primary" data-act="ed-save" data-role="${role}" ${target ? '' : 'disabled'}>Save as ${esc(target?.name || 'a new prompt')} v${next}</button>
      <span class="muted">or</span>`}
      <input data-ed="name" data-role="${role}" placeholder="Name of a new ${role}" value="${esc(st.name)}" aria-label="Name of a new ${role}">
      <button class="btn ${blank ? 'primary' : 'secondary outline'}" data-act="ed-save-new" data-role="${role}">Save as a new ${role}</button>
      <span class="spacer"></span>
      ${blank ? '' : `<button class="btn secondary outline" data-act="ed-diff" data-role="${role}">${st.diff ? 'Hide changes' : 'Show changes'}</button>`}
      <button class="btn quiet secondary outline" data-act="ed-cancel" data-role="${role}">Cancel</button></div>
    ${st.diff ? `<pre class="diff">${diffHtml(baseText(st), st.draft)}</pre>` : ''}
  </div>`;
}

function promptEditor(role) {
  if (S.editor[role]?.base) return createEditor(role);
  const { st, p, ps, version } = editorState(role);
  if (!p) return `<article class="card"><p>No ${role} prompt yet.</p><button class="btn secondary outline" data-act="ed-new" data-role="${role}">Add a ${role} prompt</button></article>`;
  const text = st.draft ?? version?.text ?? '', next = nextVersion(p);
  const versions = [...p.versions].sort((a, b) => b.v - a.v);
  return `<article class="card editor" data-role="${role}">
    <div class="row">
      <label class="field">${role === 'judge' ? 'Judge prompt' : 'Tutor prompt'}
        <select data-ed="prompt" data-role="${role}">${ps.map((x) => `<option value="${esc(x.id)}" ${x.id === p.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}<option value="__new">New prompt, copied from this one…</option></select></label>
      <label class="field">Version
        <select data-ed="version" data-role="${role}">${versions.map((x) => `<option value="${x.v}" ${x.v === st.v ? 'selected' : ''}>v${x.v}${x.archived ? ' (archived)' : ''} · ${esc(fmtDate(x.savedAt))}${x.note ? ' · ' + esc(x.note.slice(0, 40)) : ''}</option>`).join('')}</select></label>
      <span class="spacer"></span>
      <span class="muted" id="ed-status-${role}">${editorStatus(role)}</span>
    </div>
    <textarea class="prompt" data-ed="text" data-role="${role}" spellcheck="false">${esc(text)}</textarea>
    ${role === 'judge' ? judgeSwitches(st, version) : ''}
    ${st.draft != null ? `<div class="row">
      <input class="grow" data-ed="note" data-role="${role}" placeholder="What changed in this version (optional)" value="${esc(st.note)}">
      <button class="btn primary" data-act="ed-save" data-role="${role}">Save as version ${next}</button>
      <button class="btn secondary outline" data-act="ed-diff" data-role="${role}">${st.diff ? 'Hide changes' : 'Show changes'}</button>
      <button class="btn quiet secondary outline" data-act="ed-discard" data-role="${role}">Discard draft</button></div>
      ${st.diff ? `<pre class="diff">${diffHtml(version?.text || '', st.draft)}</pre>` : ''}`
    : version ? `<div class="row"><span class="muted">Type to start a draft of version ${next}.${version.note ? ' Note on v' + version.v + ': ' + esc(version.note) : ''}</span><span class="spacer"></span>
      <button class="btn quiet secondary outline" data-act="ed-archive" data-role="${role}">${version.archived ? 'Unarchive' : 'Archive'} v${version.v}</button>
      ${role === 'judge' ? `<button class="btn danger outline" data-act="judge-delete" data-v="${esc(`${p.id}:${version.v}`)}">Delete v${version.v}</button>
        <button class="btn danger outline" data-act="judge-delete" data-v="${esc(p.id)}">Delete the judge ${esc(p.name)}</button>` : ''}</div>` : ''}
  </article>`;
}

// The judge's two switches. Both belong to the version: changing one starts a draft, saved as a new version.
const draftSettings = (st, version) => ({ confidence: st.confidence ?? asksConfidence(version), fewShot: st.fewShot ?? usesFewShot(version) });
const settingsChanged = (st, version) => { const a = draftSettings(st, version), b = judgeSettings(version); return a.confidence !== b.confidence || a.fewShot !== b.fewShot; };
function judgeSwitches(st, version) {
  const set = draftSettings(st, version);
  return `<div class="row wrap switches">
    <label class="checkline"><input type="checkbox" role="switch" data-ed="confidence" data-role="judge" ${set.confidence ? 'checked' : ''}> Add judge confidence</label>
    <label class="checkline"><input type="checkbox" role="switch" data-ed="fewShot" data-role="judge" ${set.fewShot ? 'checked' : ''}> Add few-shot positive ground truth examples</label></div>`;
}
// What a version's settings add to the status line.
const settingsNote = (set) => `${set.confidence ? '' : ', confidence off'}${set.fewShot ? ', with few-shot positive examples' : ''}`;

// A tutor draft with no placeholder sends no session data, which the status line says.
function editorStatus(role) {
  const text = editorStatusText(role), draft = S.editor[role]?.draft;
  return role === 'tutor' && draft != null && !hasPlaceholder(draft) ? `${text}. This prompt sends no session data.` : text;
}
function editorStatusText(role) {
  const cs = S.editor[role];
  if (cs?.base === BLANK) return cs.draft.trim() ? `${countWords(cs.draft)} words, not saved` : 'Write the prompt, name the tutor, then save';
  if (cs?.base) {
    const changed = lineDiff(baseText(cs), cs.draft).filter((x) => x.op !== '=').length;
    return changed ? `${changed} line${changed === 1 ? '' : 's'} changed, not saved` : 'No changes yet';
  }
  const { st, version } = editorState(role);
  if (st.draft == null) return version ? `v${version.v}, ${countWords(version.text)} words, saved${role === 'judge' ? settingsNote(judgeSettings(version)) : ''}` : '';
  const d = lineDiff(version?.text || '', st.draft), changed = d.filter((x) => x.op !== '=').length;
  const set = draftSettings(st, version), was = judgeSettings(version);
  const turned = role !== 'judge' ? '' : `${set.confidence !== was.confidence ? `, confidence turned ${set.confidence ? 'on' : 'off'}` : ''}${set.fewShot !== was.fewShot ? `, few-shot examples turned ${set.fewShot ? 'on' : 'off'}` : ''}`;
  return `Draft from v${version?.v ?? '?'}: ${changed} line${changed === 1 ? '' : 's'} changed${turned}, not saved`;
}

// Typing updates the draft without a full render, so the cursor stays put.
// "All metadata" and "Session plan", then one button per metadata field any conversation has. A button inserts its
// placeholder at the cursor, and is marked when the draft already has it. A field's title says how many
// conversations have a value to fill it with.
function placeholderBar(draft) {
  const L = S.work.lab, n = L.chats.length;
  return `<div class="row wrap placeholders"><span class="muted">Insert a metadata placeholder</span>
    <button class="btn small secondary outline ${draft.includes(META_SLOT) ? 'on' : ''}" data-act="ed-insert" data-v="${META_SLOT}" title="${META_SLOT} · the session context block, with every metadata item that has a value">All metadata</button>
    <button class="btn small secondary outline ${draft.includes(PLAN_SLOT) ? 'on' : ''}" data-act="ed-insert" data-v="${PLAN_SLOT}" title="${PLAN_SLOT} · the conversation's pedagogical plan">Session plan</button>
    ${metadataFields(L).map((f) => { const ph = placeholderFor(f.name);
      return `<button class="btn small secondary outline ${draft.includes(ph) ? 'on' : ''}" data-act="ed-insert" data-v="${esc(ph)}" title="${esc(ph)} · filled in ${f.chats} of ${plural(n, 'conversation')}">${esc(f.name)}</button>`; }).join('')}</div>`;
}
function markPlaceholders(draft) {
  for (const b of document.querySelectorAll('.placeholders [data-act="ed-insert"]')) b.classList.toggle('on', draft.includes(b.dataset.v));
}

function editorInput(el) {
  const role = el.dataset.role, cs = S.editor[role];
  if (cs?.base) {
    if (el.dataset.ed === 'note') cs.note = el.value;
    if (el.dataset.ed === 'name') cs.name = el.value;
    if (el.dataset.ed === 'text') { cs.draft = el.value; const s = document.getElementById(`ed-status-${role}`); if (s) s.textContent = editorStatus(role); markPlaceholders(cs.draft); }
    return false;
  }
  const { st, version } = editorState(role);
  if (el.dataset.ed === 'note') { st.note = el.value; return false; }
  if (el.dataset.ed !== 'text') return false;
  const wasDraft = st.draft != null;
  st.draft = el.value === version?.text && !settingsChanged(st, version) ? null : el.value;
  if (wasDraft !== (st.draft != null)) return true; // the buttons change
  const s = document.getElementById(`ed-status-${role}`);
  if (s) s.textContent = editorStatus(role);
  return false;
}

function editorChange(el) {
  const role = el.dataset.role;
  if (S.editor[role]?.base) return false;
  const { st, p, version } = editorState(role);
  if (el.dataset.ed === 'confidence' || el.dataset.ed === 'fewShot') {
    if (el.dataset.ed === 'confidence') st.confidence = el.checked; else st.fewShot = el.checked;
    const text = st.draft ?? version?.text ?? '';
    st.draft = text === version?.text && !settingsChanged(st, version) ? null : text;
    return true;
  }
  if (el.dataset.ed === 'prompt') {
    if (el.value === '__new') {
      const name = window.prompt(`Name the new ${role} prompt`, `${p.name} copy`);
      if (name) {
        const text = st.draft ?? versionOf(S.work.lab, p.id, st.v)?.text ?? '';
        let made;
        change(() => { made = newPrompt(S.work.lab, role, name, text, draftSettings(st, versionOf(S.work.lab, p.id, st.v))); }, { kind: PROMPT_KIND[role], text: `Added the ${role} prompt ${name}.` });
        Object.assign(st, { promptId: made.id, v: 1, draft: null, note: '', confidence: undefined, fewShot: undefined });
      }
      return true;
    }
    if (st.draft != null && !confirm('Discard the unsaved draft?')) return true;
    Object.assign(st, { promptId: el.value, v: null, draft: null, note: '', confidence: undefined, fewShot: undefined });
    return true;
  }
  if (el.dataset.ed === 'version') {
    if (st.draft != null && !confirm('Discard the unsaved draft?')) return true;
    Object.assign(st, { v: Number(el.value), draft: null, note: '', confidence: undefined, fewShot: undefined });
    return true;
  }
  return false;
}

const editorActions = {
  // Put a placeholder at the cursor (replacing any selection) without re-rendering, so the cursor stays.
  'ed-insert': (d) => {
    const ta = document.querySelector('.editor[data-role="tutor"] textarea[data-ed="text"]');
    if (!ta) return false;
    ta.focus();
    ta.setRangeText(d.v, ta.selectionStart, ta.selectionEnd, 'end');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    return false;
  },
  'ed-save': (d) => {
    const cs = S.editor[d.role], { st, p } = cs?.base ? { st: cs, p: S.work.lab.prompts.find((x) => x.id === cs.promptId) } : editorState(d.role);
    let res;
    const set = cs?.base ? {} : draftSettings(st, editorState(d.role).version);
    change(() => (res = saveVersion(S.work.lab, p.id, st.draft, st.note, set)).created, { kind: PROMPT_KIND[d.role], text: `Saved a new version of ${p.name}.` });
    if (!res.created) notice(`That text is already saved as ${p.name} v${res.version.v}.`);
    else if (cs?.base) notice(`Saved ${p.name} v${res.version.v}. Evaluate it to give it a score.`);
    if (cs?.base) { S.editor[d.role] = {}; setExemplar(`${p.id}:${res.version.v}`); return; }
    Object.assign(st, { v: res.version.v, draft: null, note: '', diff: false, base: null, confidence: undefined, fewShot: undefined });
  },
  // Edit a copy, saved as the first version of a new prompt with the name given.
  'ed-save-new': (d) => {
    const cs = S.editor[d.role], name = (cs.name || '').trim();
    if (!name) { notice(`Type a name for the new ${d.role} first.`); return; }
    if (!cs.draft.trim()) { notice(`Write the new ${d.role}'s prompt first.`); return; }
    let made;
    change((L) => { made = newPrompt(L, d.role, name, cs.draft); setVersionNote(L, made.id, 1, cs.note || (cs.base === BLANK ? 'First version' : `Copied from ${baseName(cs.base)}.`)); }, { kind: PROMPT_KIND[d.role], text: `Saved ${name} v1.` });
    notice(`Saved ${made.name} v1. Evaluate it to give it a score.`);
    S.editor[d.role] = {};
    setExemplar(`${made.id}:1`);
  },
  'ed-cancel': (d) => {
    const cs = S.editor[d.role];
    if (cs.draft !== baseText(cs) && !confirm('Discard this new version?')) return false;
    S.editor[d.role] = {};
  },
  'ed-discard': (d) => { Object.assign(S.editor[d.role], { draft: null, note: '', diff: false, confidence: undefined, fewShot: undefined }); },
  'ed-diff': (d) => { S.editor[d.role].diff = !S.editor[d.role].diff; },
  'ed-archive': (d) => {
    const { version } = editorState(d.role);
    change(() => { version.archived = !version.archived; }, { kind: PROMPT_KIND[d.role], text: `${version.archived ? 'Unarchived' : 'Archived'} v${version.v}.` });
  },
  // A new tutor opens the editor on a blank draft, saved with a name; a new judge is named first and starts empty.
  'ed-new': (d) => {
    if (d.role === 'tutor') { startCreate('tutor', BLANK); return; }
    const name = window.prompt(`Name the new ${d.role} prompt`);
    if (!name) return;
    let made;
    change(() => { made = newPrompt(S.work.lab, d.role, name, ''); }, { kind: PROMPT_KIND[d.role], text: `Added the ${d.role} prompt ${name}.` });
    S.editor[d.role] = { promptId: made.id, v: 1, draft: null, note: '', diff: false };
  },
};

// ---------- line diff ----------
function lineDiff(a, b) {
  const x = a.split('\n'), y = b.split('\n'), n = x.length, m = y.length;
  let s = 0;
  while (s < n && s < m && x[s] === y[s]) s++;
  let e = 0;
  while (e < n - s && e < m - s && x[n - 1 - e] === y[m - 1 - e]) e++;
  const xs = x.slice(s, n - e), ys = y.slice(s, m - e);
  const L = Array.from({ length: xs.length + 1 }, () => new Uint16Array(ys.length + 1));
  for (let i = xs.length - 1; i >= 0; i--) for (let j = ys.length - 1; j >= 0; j--) L[i][j] = xs[i] === ys[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = x.slice(0, s).map((t) => ({ op: '=', t }));
  let i = 0, j = 0;
  while (i < xs.length || j < ys.length) {
    if (i < xs.length && j < ys.length && xs[i] === ys[j]) { out.push({ op: '=', t: xs[i] }); i++; j++; }
    else if (i < xs.length && (j >= ys.length || L[i + 1][j] >= L[i][j + 1])) out.push({ op: '-', t: xs[i++] });
    else out.push({ op: '+', t: ys[j++] });
  }
  return out.concat(x.slice(n - e).map((t) => ({ op: '=', t })));
}
function diffHtml(a, b) {
  const d = lineDiff(a, b), keep = new Set();
  d.forEach((x, i) => { if (x.op !== '=') for (let k = i - 2; k <= i + 2; k++) keep.add(k); });
  let out = '', gap = false;
  d.forEach((x, i) => {
    if (!keep.has(i)) { if (!gap) out += '<span class="gap">…</span>\n'; gap = true; return; }
    gap = false;
    out += `<span class="${x.op === '+' ? 'add' : x.op === '-' ? 'del' : ''}">${x.op === '=' ? ' ' : x.op} ${esc(x.t)}</span>\n`;
  });
  return out || 'No changes.';
}
