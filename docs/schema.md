# The lab file

`data/scaffolding-judge-only.json`, and every file Export writes, has this shape. Import and Export are the only ways data
moves in or out of the lab. `validate()` in `js/schema.js` checks every rule here on import. `tests.html` runs the
same checks.

```
{ schema, exportedAt, about?, config, questions, chats, points, prompts, experiments, replies, verdicts, labels }
```

`schema` is `"tutor-prompt-lab/3"`. Each list holds records with a unique `id`. Records link to each other by id,
and every link must resolve.

## config

These settings are exported with the file.

| Field | Meaning |
|---|---|
| `models.tutor`, `models.judge` | The models used for new runs. `modelChoices` lists the options shown in Settings. |
| `effort`, `concurrency` | The tutor's effort, and how many requests run at once. |
| `helpLabels` | The help labels, as `{ key: name }`: `appropriate_scaffold` Appropriate Scaffolding, `over_scaffold` Over Scaffold, `under_scaffold` Under Scaffold, and `not_applicable` Not a help moment, which only judge verdicts made before the judge stopped offering it carry. Judge verdicts and labels must use these keys. |
| `overScaffoldTypes` | The kinds of Over Scaffold. Verdicts refer to them by number, counting from 1. |
| `slots` | Slot names in the tutor prompt (`activity`, `history`) and the metadata items that fill them (`activityItem`, `historyItem`). |
| `personaWords` | Words the persona check flags in a reply. |
| `tutorJudge` | `{ promptId, v }`: the judge version that tutor evaluations use (`tutorJudge`), picked on the Tutor page. Left out, or naming an archived version, they use the latest judge. Deleting that version removes it. Where this judge has judged a reply, its verdict is the one shown and scored (`verdictFor`). |
| `judgeConfidence` | The instruction `judgeRequest` adds to every judge prompt (except a version saved with `confidence: false`), asking for `p_over_scaffold`, `p_appropriate_scaffold` and `p_under_scaffold`. |

## Records

- **chats**: `{ id, topic, questionId?, note?, split?, dataset?, messages: [{ turn, role: tutor|student, text }], context }`.
  `split: "test"` puts the chat in the test set (see below). Leave it out for every other chat.
  `dataset` names where the chat came from: "Initial Golden Responses", "Codebook Development Labeling" or "Golden
  Responses Batch 2". The Data view lists the chats under it. A chat from a sheet with no question has no `questionId`, and
  Data shows "Question text unavailable" for it.
  `context` is `{ source, kind, metadata: [{ type, name, value }], plan }`, the session data the tutor got.
  A context with no metadata may use `{ text }` instead. Metadata values are one line each; an empty value is not sent.
  No item may be called `Metadata` or `Plan`, which `{Session.Metadata}` and `{Session.Plan}` use.
  `earlierContexts?: [{ n, context }]` keeps a context that replies or verdicts were made with before it was edited in
  the Data view (`editContext`); those replies and verdicts name it with `contextN`, so the Prompt dialog shows what
  was sent (`contextAt`). The Data view sets values (`setMetadataValue`, `setPlan`) and adds or removes a field in every
  chat (`addMetadataField`, `removeMetadataField`). A chat is missing a field another chat has, or one it leaves empty,
  and its plan when another chat has one (`missingMetadata`).
- **questions**: `{ "<questionId>": { text, options, correct, misconceptions, explanations, ... } }`.
- **points**: the test points, `{ id, chatId, turn, kind, expect?, title?, history? }`. Every point is a flagged one
  (`kind: "flagged"`), a prior failure: a moment where production gave too much help.
  A point is the moment just before `turn`. The chat's earlier messages are the history, unless the point has its
  own `history` (made-up student lines). The Data view adds points (`addPoint`, id `<chatId><turn>`), edits their
  `title` and `expect` (`updatePoint`), and removes them with every reply at them (`removePoint`).
- **prompts**: `{ id, role: tutor|judge, name, note, locked?, lastV?, versions: [{ v, fp, text, savedAt, note, archived, committed?, confidence?, fewShot?, reviewOnly? }] }`.
  `fewShot: true` (judge versions only) marks a version whose runs show the judge the labelled replies at the same
  point (few-shot examples); left out, they run without them. The same text with different settings is a different version.
  `confidence: false` (judge versions only) marks a version saved with judge confidence turned off: its runs never ask
  for `probs`. The same text with and without it is two versions; `saveVersion` and `merge` match versions on `fp` and
  this setting together.
  `committed: { at, model }` marks a judge version committed to the test set (`commitJudge`), with the judge model it ran with.
  Versions are numbered from 1 and their text never changes once saved. `fp` is the fingerprint of `text` (`fp()` in `core.js`).
  A version's `note` is its description and can be edited; its text cannot. Archived versions stay in the file but
  are hidden from new runs. `locked: true` means the prompt records what
  students got (Production): it takes no new versions, and an edit of it saves into Tutor or a new tutor prompt. `lastV` is the highest
  number ever used, so the number of a deleted version is not used again.
  `reviewOnly: true` (tutor versions only) marks a version whose `text` and `fp` were removed (`makeReviewOnly`), so the
  file can be shared without the tutor prompt. Its experiments, replies, verdicts and labels stay, and its `note` stays
  but can no longer be edited. It gets no new replies (`evaluationPlan`), only the judge; it has no request to show
  (`replyPromptText` is null); and a prompt whose every version is review only takes no new versions (`saveVersion`).
  `makeLabReviewOnly` does this to every tutor version: `data/scaffolding-judge-only.json` is made so, for judge work.
- **experiments**: `{ id, name, kind: points|imported, tutor: { promptId, v }, judge: { promptId, v, model },
  model, effort, samples, pointIds, runAt, source, partial? }`. `partial: true` means only some of the experiment's
  replies survive. A version's tries at a point are its replies there over all its
  experiments.
- **replies**: `{ id, pointId, chatId, sample, text, author, ms?, cost?, checks?, contextN? }`.
  `author` is either `{ kind: "prompt", promptId, v, experimentId }` or `{ kind: "sme", name: "Subject Matter Expert", technique? }`.
  A reply by a Subject Matter Expert is a Golden Response. The Data view adds them (`addGolden`, id
  `r-sme-<pointId>-<n>`), edits their text and technique (`updateGolden`, which removes the verdicts on old text) and
  removes them with their verdicts and label (`removeGolden`).
- **verdicts**: the judge's output, `{ id, replyId, judge: { promptId, v, model }, help, overScaffoldTypes, mathsNote, why, probs?, source?, contextN? }`.
  A reply can have verdicts from several judges, kept in the order they were made: with no judge named, `verdictFor`
  takes the newest judge version's last verdict. The judge also answers `maths_ok` and `one_ask`, and each run counts
  its cost, but a verdict keeps none of them. `judge.v` is null when the judge's text was not recorded.
  `judge.anchors: false` marks a verdict made without the few-shot examples; a verdict without it was made with them.
  The two are separate judges (`judgeKey`, `judgeName` adds "with few-shot positive examples" to the one with them), so `judgeTable` gives each its own row
  and `verdictFor` with a judge that names `anchors` matches only verdicts made the same way. On the test set, where
  there are never examples, they share one row.
  `probs` is `{ over_scaffold, appropriate_scaffold, under_scaffold }`: the judge's confidence in each label, each from 0 to 1, summing
  to 1. The judge's confidence in its verdict is `probs[help]`. Verdicts made before the lab asked for it have none.
- **labels**: ground truth, `{ id, replyId, field: "help", value, judgement, verdictId?, overScaffoldTypes?, by, at, note?, source? }`.
  Each reply has at most one label.

## Labels

| Action | `judgement` | `value` |
|---|---|---|
| True: the judge, or the current label, is right | `true` | the label that was shown |
| False, then a pick from the other labels | `false` | the label picked |
| Unsure | `unsure` | `null`. Does not count towards accuracy. |
| Given directly, with no verdict to check | `direct` | the label |

`setLabel` makes all four. `direct` is how a Golden Response is labelled when it is added in the Data view, and how
it is relabelled there.
`verdictId` records which verdict the person was shown. Through its reply's `author`, every label leads to the
prompt version that wrote the reply, or to "Subject Matter Expert".

Only `direct` labels are shown to the judge, as already rated replies at the same point (`anchorsFor`). This keeps
the judge's accuracy check from grading its own homework. Labels at a test point are never shown to the judge.

## The test set

Every point in a chat with `split: "test"` is a test point (`isTestPoint`); every other point is train. Tutor
versions work the same on both: evaluation, tutor scores, `versionStatus`, `evaluationPlan` and `reviewQueue` take
every flagged point (`isScoredPoint`). `reviewQueue` takes `split: 'train' | 'test'` to keep one. A label on a test
reply (`testReplies`) is a test label, and a label on a train reply is a development label:

- `judgeTable`, and so the Judge table, `errorQueue`, calibration and the correction of tutor scores, uses the
  development labels only. `judgeTable(lab, ix, { split: 'test' })` gives the test results, for committed judge
  versions only. `errorQueue` and `errorSources` on one of its rows give Analyse errors on the test set. Evaluate has the evaluation judge (`tutorJudge`) judge test replies, but no one sees its test accuracy until it is
  committed.
- `unjudgedLabelled` leaves them out, and `anchorsFor` gives no anchors at a test point.
- Committing a judge version (`commitJudge`) has it judge every labelled test reply it has not judged yet
  (`testPlan`), including ones labelled after the commit.

## Merge

"Merge into the working copy" adds records by id. Versions of a prompt that exists in both files are matched by
fingerprint, or by number when either side's version is review only; the version already here is kept, so a review-only
lab stays review only and a full lab keeps its text. A new version gets the next number, and the merge rewrites every reference to it. A record whose id
exists with different content is a conflict, and the current one stays. So does a second label on a reply that
already has one. Questions merge by key, and `config` stays as it is.

## Export

Export writes JSON only, and only the whole lab.
