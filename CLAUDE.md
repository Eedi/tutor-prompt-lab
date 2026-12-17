# CLAUDE.md

Read this before any change to the UI (`index.html`, `js/`) or to the tuning flow. Every UI change touches at least
one of the seven things the lab does:

1. import labelled data, prompts and experiments, view the conversations by source, their break points and Golden
   Responses, add, edit or remove break points, and add, edit, relabel or remove Golden Responses;
2. select a tutor version, see its prompt and score beside every other version's, edit it into a new version or a new
   named tutor, and delete versions or one of their evaluations;
3. evaluate tutor versions at the flagged points with no reply yet, one or many at once, with the latest judge or a
   picked one, and re-judge them when that judge changes;
4. review the selected version's replies one at a time, least confident first, beside the validated responses at
   the same moment or another version's reply;
5. validate or correct the judge's verdicts, in the same Review screen;
6. edit, version and delete judge prompts, run any version on the train labels, track each version's accuracy and
   calibration, and analyse its errors,
   then commit a version to report on the test set and analyse its errors there;
7. export labelled data, prompts and experiments.

The top bar is Import · Data │ ↻ Tutor · Review ↻ │ Judge │ Export. Tutor and Review form a loop around the selected tutor
version; Judge stands apart. Any stage can be skipped.

## Why

Learning designers and machine learning engineers use the lab to test changes to an AI tutor's system prompt against real 
tutoring chats, and to tune the judge model that scores the replies. A person's labels are the ground truth for both: they 
show how often the judge is right, and improves confidence in offline, probablistic results.

## What

- `index.html` holds the page shell, links `css/semantic-css/pico.min.css` first, and loads `js/` in this order: core, claude, schema, io, editor, stages, app.
  Its `<style>` block holds only what Semantic CSS has no part for (top bar, chats, chips, charts, the Data view).
- `js/core.js`: prompt assembly (`systemParts`), checks and statistics (`mixedRate` for the scores,
  `judgeProbs` and `calibration` for the judge's confidence). Pure, no DOM.
- `js/claude.js`: requests to Claude for the tutor and the judge.
- `js/schema.js`: the lab file. `validate`, `merge`, `setLabel`, prompt versions (`saveVersion`,
  `deleteVersion`, `deleteJudge`, `setVersionNote`, review only: `isReviewOnly`, `reviewOnlyFootprint`, `makeReviewOnly`, `makeLabReviewOnly`), evaluations (`canDeleteExperiment`, `experimentFootprint`, `deleteExperiment`), `versionScore`, `versionStatus`, `needFilter`, `placeholderNeeds`, `evaluationPlan`, `defaultExemplar`,
  `reviewQueue`, `labelsSince`, `validatedAt`, `compareReply`, `judgeTable`, `errorQueue`, `errorSources`, `pointLabelData`, the test set
  (`isTestPoint`, `isScoredPoint`, `testReplies`, `testPlan`, `commitJudge`), break points (`addPoint`, `updatePoint`,
  `removePoint`), Golden Responses (`addGolden`, `updateGolden`, `removeGolden`), `chatsByDataset`, session metadata (`metadataFields`, `missingMetadata`, `setMetadataValue`, `setPlan`,
  `addMetadataField`, `removeMetadataField`, all through `editContext`), and the counts behind the top bar.
- `js/io.js`: import, export, the browser's working copy, and localStorage for the API key, name and selected version.
- `js/editor.js`: the one prompt editor, used for both tutor and judge prompts.
- `js/stages.js`: the views for Import, Data, Tutor, Review, Judge and Export.
- `js/app.js`: state, the top bar, events, dialogs and the runs (`startEvaluate`, `runRejudge`).
- `data/scaffolding-judge-only.json`: the lab file. Real data converted from the Eedi lab and its backup, public on purpose. Every tutor
  version in it is review only (`makeLabReviewOnly`), so it holds no tutor prompt text.
- `tests.html` and `js/tests.js`: the tests, which run in the browser.

## How

- Run: open `index.html` in a browser, then Import `data/scaffolding-judge-only.json`.
- Test: open `tests.html`. Every case should pass. Choose `data/scaffolding-judge-only.json` there to check the file too.
- After a UI change, import the file and use the change in the browser before calling it done.
- After a data change, Export, replace `data/scaffolding-judge-only.json`, and check it in `tests.html`.

## Rules

- The lab runs from `file://`. Classic `<script>` files only. No modules, build step, Node, npm or CDN.
  The one exception is the house stylesheet, Semantic CSS (`@eedi/semantic-css`, MIT, a successor to Pico CSS).
  Its built file is vendored unchanged in `css/semantic-css/` with its licence and version. Update it only by copying
  a new built file in by hand, as `css/semantic-css/README.md` describes. Never link it from npm or a CDN.
- Markup follows Semantic CSS: a card is `<article class="card">`, a dialog is `<dialog open><article>` with a
  `<footer>` for its buttons, main content sits in `.container`, buttons take its classes (`secondary outline` for
  ordinary buttons, none for the primary one), and colours come from its `--pico-*` variables. Keep the lab's own
  class names on elements too: the `<style>` block in `index.html` styles by them.
- Data enters only through Import and leaves only through Export. The browser keeps one working copy in IndexedDB
  until the next Import. Import replaces it only after the lose-progress warning.
- Every validate or correct action writes a label through `setLabel`, in the schema's label format. There is no
  other way to record a person's judgement.
- Every reply has an author: a prompt version (`promptId`, `v`, `experimentId`) or a Subject Matter Expert.
- There is one prompt editor (`promptEditor`). Do not add a second way to edit prompt text. On the Tutor page it opens
  only from Edit, on a copy of the selected version, or from New tutor, on a blank draft.
- A saved version's text never changes, except when `upgradeLab` brings a file from an older schema, or when Make
  review only (`makeReviewOnly`) removes a tutor version's text and fingerprint for good. A review-only version has no
  Edit, no new replies and a read-only note; its replies can still be reviewed, labelled and re-judged. Edits make a new
  version, and `validate` checks each version's fingerprint.
  Its description (`note`) can be edited. A locked prompt (Production) takes no new versions. A deleted version's
  number is kept in `lastV` and never reused.
- Tutor versions are evaluated only at the flagged points. There are no whole new chats or best-chunks runs.
- Chats with `split: "test"` are the test set; every other chat is train. Tutor versions are evaluated, scored and
  reviewed on both. Test labels never enter the judge's development accuracy, its anchors or the train Analyse
  errors. The judge's test results, and Analyse errors on the test set, count only committed versions, and a version
  is committed once.
- The judge's confidence instruction (`config.judgeConfidence`) is added only by `judgeRequest`, never written into a
  judge prompt, and never for a judge version saved with `confidence: false`. The Prompt dialog adds it only for
  verdicts that have `probs`.
- What is shown is what is sent. The tutor's system prompt comes only from `systemParts`, and the Prompt dialog uses
  it too. Nothing goes into the tutor prompt outside its placeholders: session data and the plan appear only where
  `{Session.Metadata}`, `{Session.Plan}` or an item's placeholder stands. A chat's session data changes only through `editContext`, which keeps the old context for replies and
  verdicts already made with it (`contextN`, read back with `contextAt`).
- Labelling shows at most three buttons at a time: True, False, Unsure, or the two other labels after False.
- The labels are Appropriate Scaffolding, Over Scaffold and Under Scaffold (`config.helpLabels`).
  "Not a help moment" is never a label or a filter, and the judge no longer gives it. It stays in config only for old verdicts.
- Subject Matter Expert replies (Golden Responses) are label data, not an experiment. They appear in Judge, not in
  Review. Every person's label counts the same.
- Every score shows its 95% interval. Nothing in the flow has to be finished; labelling more replies narrows the
  interval. Scores show the verdicts as given, with labels in place of verdicts. The Tutor chart's "Adjust for judge
  accuracy (Rogan-Gladen)" toggle (`S.tutor.correct`, off by default) corrects the chart and History scores for the
  judge's accuracy on the labels. The selected version's card always shows the raw score.
- JSON is the only import and export format.
- Review shows the selected tutor version, one reply at a time.
- The page is light only. There is no dark mode. `<html data-theme="light">` keeps Semantic CSS light when the
  system is in dark mode.
- Add a test to `js/tests.js` for every logic change in `core.js` or `schema.js`.
- UI copy is plain British English in full sentences.

## Read before you change

- `docs/schema.md`: the lab file's fields and link rules. Read it before changing data or `schema.js`.
- `docs/flow.md`: the stages, badges, undo notice, change log and label actions. Read it before changing a stage or the top bar.
- `docs/prompt-assembly.md`: how a prompt and a chat become a request. Read it before changing `systemParts` or `claude.js`.
