// Calls to Claude: the tutor and the judge. Raw fetch, straight from the browser.
// cfg: { apiKey, baseUrl?, models: { tutor, judge }, effort }.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class LabError extends Error {
  constructor(message, kind) { super(message); this.kind = kind; }
}

function apiHeaders(cfg) {
  return {
    'content-type': 'application/json', 'anthropic-version': '2023-06-01',
    'x-api-key': cfg.apiKey, 'anthropic-dangerous-direct-browser-access': 'true',
  };
}

async function callClaude(cfg, body, signal) {
  if (!cfg.apiKey) throw new LabError('Add your Claude API key in Settings first.', 'auth');
  const url = (cfg.baseUrl || 'https://api.anthropic.com').replace(/\/$/, '') + '/v1/messages';
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(url, { method: 'POST', headers: apiHeaders(cfg), body: JSON.stringify(body), signal });
    } catch (e) {
      if (signal?.aborted) throw new LabError('Stopped', 'stopped');
      if (attempt >= 4) throw new LabError(`Could not reach Claude (${e.message})`, 'network');
      await sleep(1000 * attempt + Math.random() * 500);
      continue;
    }
    if (res.ok) {
      const data = await res.json();
      // A reply from another model would measure nothing, so a swap is an error.
      if (!data.model?.startsWith(body.model)) throw new LabError(`Asked for ${body.model} but ${data.model} answered.`, 'model');
      return data;
    }
    const text = await res.text();
    let msg = text;
    try { msg = JSON.parse(text).error?.message || text; } catch {}
    if (res.status === 401 || res.status === 403) throw new LabError(`The API key was not accepted: ${msg}`, 'auth');
    if ((res.status === 429 || res.status >= 500) && attempt < 6) {
      const wait = Number(res.headers.get('retry-after')) * 1000 || 1500 * 2 ** (attempt - 1);
      await sleep(Math.min(wait, 30000) + Math.random() * 1000);
      continue;
    }
    throw new LabError(`Claude returned an error (${res.status}): ${msg}`, res.status === 429 ? 'rate_limit' : 'api');
  }
}

const textOf = (data) => data.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
function costOf(model, usage) {
  const p = PRICES[Object.keys(PRICES).find((k) => model.startsWith(k))];
  if (!p || !usage) return 0;
  const inTok = (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) * 1.25 + (usage.cache_read_input_tokens || 0) * 0.1;
  return (inTok * p[0] + (usage.output_tokens || 0) * p[1]) / 1e6;
}

// The exact request the tutor gets. The Prompt dialog shows this body.
function tutorRequest(cfg, prompt, ctxText, history) {
  const body = { model: cfg.models.tutor, max_tokens: 4000, system: renderSystem(prompt, ctxText), messages: toMessages(history) };
  if (takesEffort(cfg.models.tutor)) body.output_config = { effort: cfg.effort };
  return body;
}

async function tutorReply(cfg, prompt, ctxText, history, signal) {
  const t0 = Date.now();
  const data = await callClaude(cfg, tutorRequest(cfg, prompt, ctxText, history), signal);
  if (data.stop_reason === 'refusal') throw new LabError('Claude declined to reply', 'refusal');
  if (data.stop_reason === 'max_tokens') throw new LabError('The reply was cut off', 'truncated');
  return { text: textOf(data), ms: Date.now() - t0, cost: costOf(data.model, data.usage) };
}

// confidence: append the config's instruction asking for p_over_scaffold, p_appropriate_scaffold and p_under_scaffold. New verdicts
// ask unless the judge version was saved with confidence off; the Prompt dialog asks only when the verdict it rebuilds
// has probabilities.
function judgeRequest(cfg, judgePrompt, input, { confidence = true } = {}) {
  return {
    model: cfg.models.judge, max_tokens: 8000, system: confidence ? `${judgePrompt.trimEnd()}\n\n${CONF.judgeConfidence}` : judgePrompt,
    messages: [{ role: 'user', content: judgeInput(input) }],
    output_config: { format: { type: 'json_schema', schema: judgeSchema({ confidence }) } },
  };
}

// Returns the verdict in the lab file's field names, and what it cost (cost), which the run counts but the lab file
// does not keep. The judge's maths_ok and one_ask answers are not kept either.
async function judgeReply(cfg, judgePrompt, input, signal, { confidence = true } = {}) {
  const data = await callClaude(cfg, judgeRequest(cfg, judgePrompt, input, { confidence }), signal);
  if (data.stop_reason !== 'end_turn') throw new LabError(`The judge did not finish (${data.stop_reason})`, 'judge');
  const v = JSON.parse(textOf(data)), probs = judgeProbs(v);
  return { help: v.help, overScaffoldTypes: v.over_scaffold_types, mathsNote: v.maths_note, why: v.why,
    ...(probs ? { probs } : {}), cost: costOf(data.model, data.usage) };
}
