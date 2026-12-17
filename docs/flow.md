# The tuning flow

```
Import ✓ · Data │ ↻ Tutor · Review ↻ │ Judge (12) │ Export (3 not exported)
```

Import and Export sit at either end, and Data, a view of what was imported, follows Import. Tutor and Review form a loop: evaluate a version, review its replies, go again.
Judge stands apart, for checking and tuning the judge. You can click any stage at any time and skip any of them. The
badges show what a skipped stage left open. Nothing has to be finished. A version's score has a 95% interval built
from the judge's accuracy, and each label narrows it.

## The selected version

One tutor version is selected at a time (`S.exemplar`, as `promptId:v`). The Tutor page centres on it and Review
shows only its replies. The browser remembers the choice (`LOCAL.exemplar`). With nothing remembered, or when the
remembered version is gone, `defaultExemplar` picks the version run most recently, or else the one saved most
recently. Review is disabled in the top bar only when there is no version at all.

## Badges and the undo notice

`stageCounts(lab, ix, exemplar)` in `js/schema.js` counts the open work in each stage:

| Stage | Badge counts |
|---|---|
| Tutor | No badge: the History table shows each version's evaluation (`stageCounts` still counts the versions not up to date with the evaluation judge) |
| Review | No badge: labelling is open-ended (`stageCounts` still counts the selected version's unlabelled replies) |
| Judge | Labelled replies the latest judge has not judged |
| Export | Actions in the change log, since the import or the last full export |

Under the bar, the notice row shows what the last action did, with Undo and Dismiss. Every action a person takes
that adds, removes or edits data passes `change()` an entry (`{ kind, text }`); `change()` keeps a copy of the lab
from before it, and Undo puts that copy back and drops the entry from the change log. Only the last action can be
undone, and the next logged action replaces it. A run (Evaluate, a judge run, a test-set run) is one action: Undo
appears when it ends, unless another logged action came while it ran. There is no Undo while a run is going.

The change log (`S.work.log`, kept with the working copy) has one entry per action, however many records it touched,
so an evaluation that writes 250 replies is one entry that says "(250 updates)". `logEntry` and `groupLog` are in
`js/core.js`. A working copy kept before the log existed gets one entry for its earlier count (`upgradeWork`).

## Stages

- **Import** reads a JSON lab file. It shows the counts and any `validate()` problems, and won't import a file with
  errors. "Replace the working copy" warns you when there are changes you have not exported, and offers to export
  them first. "Merge into the working copy" shows what would be added and any conflicts before you confirm. After an
  import, the page opens on Tutor. When the page is served over http(s), such as on GitHub Pages, "Load
  scaffolding-judge-only demo" fetches `data/scaffolding-judge-only.json` into the same preview. It is hidden from
  `file://`, where browsers block the fetch.
- **Data** shows every conversation, one at a time from a list. The list is grouped into Train and Test, and within
  each into the chat's source (`dataset`): Initial Golden Responses, Codebook Development Labeling and Golden
  Responses Batch 2. Every group heading folds (`S.data.closed`). A test conversation has a "Test set" chip beside its
  title. Each conversation shows its quiz question (options, the correct answer and each wrong answer's
  misconception), or "Question text unavailable" in the same grey box when it has none, where its session data came
  from, and the transcript. Each break point (a
  flagged tutor message, at `point.turn`) is marked in the transcript with the experts' label on the real message and,
  beside it, the Golden Responses at that point with their labels. These come from `pointLabelData`: the labelled
  data that no tutor prompt experiment made (imported experiments and Subject Matter Expert replies). Under the real
  message, "Labelled experiment replies" lists the replies tutor versions made at that point in the lab and a person
  has validated or corrected, each named by its version (and try) with its label. Unsure labels are left out. The
  toggle "Show labelled experiment replies" above the list (`S.data.experiments`, on by default) shows or hides them.
  The real message and each labelled experiment reply have Relabel, which shows the two other labels. For the real
  message the pick is a direct label, as the experts gave it, and the experts' note on the old label goes with it.
  For an experiment reply it is a correction (`setLabel`
  with `answer: 'false'`), which keeps the verdict it was checked against.
  At each break point, "Add a Golden Response" opens a form for the reply and an optional technique. A new Golden
  Response is labelled Appropriate Scaffolding (`addGolden`). Each Golden Response has Edit, Relabel and Remove. Edit
  changes its text or technique (`updateGolden`); new text removes the judge's verdicts on it, and the label stays.
  Relabel shows the two other labels, and the pick is a direct label (`setLabel` with `answer: 'direct'`), so the
  Golden Response stays an example for the judge. Remove deletes the reply with its verdicts and label after a
  warning (`removeGolden`). Judge (Analyse errors) and Review (Validated Responses) show "Remove this Golden
  Response" under each Golden Response too, with the same warning. Their Remove next to the label removes only the label.
  Under the question, Metadata opens the conversation's session data as editable fields, one per metadata field any
  conversation has, then the session plan. A field saves when it loses focus. "Add to every conversation" adds a field
  with an empty value to each one (an empty value is not sent), and "Remove from every conversation" removes it after
  a warning. A conversation is missing a field another one has, or one it leaves empty, and its plan when another has
  one (`missingMetadata`). The list marks each conversation that is missing any. Replies and verdicts made before an
  edit keep the context they were sent (`editContext`).
  The list has two groups, Train and Test. Within each, conversations are listed under where they came from
  (`chat.dataset`, grouped by `chatsByDataset`) when the file has more than one source. Each level is indented under
  the one above it. A conversation in the test set says so above its question. Its break
  points and Golden Responses look and edit the same, and tutor versions are evaluated there too, but its labels are
  kept out of the judge's development accuracy (see "The test set" in `docs/schema.md`).
  Break points can be edited there:
  - "Make this a break point" under any other tutor message adds one (`addPoint`). Every tutor version then counts it
    as a point with no reply, so Evaluate fills it.
  - Edit changes its title and what should happen there (`updatePoint`). Its turn stays fixed, because every reply at
    it was written for that moment.
  - Remove warns with the replies (including Golden Responses), verdicts and labels at it, then removes them and the
    point (`removePoint`). Every version's score loses the point.
- **Tutor** has two parts.
  - At the top, one card holds "Appropriate Scaffolding by version" with the History table directly under it.
    The chart shows Appropriate Scaffolding at prior failures (the flagged points) for every version that is not
    archived, grouped by prompt name and then by version, each with its 95% interval. The bars are the green of the
    Appropriate Scaffolding label. A bar is solid when every reply behind it has a label or a verdict from the
    evaluation judge, and faded otherwise. Two toggles add Over Scaffold (red) and Under Scaffold (blue) bars beside
    each version's Appropriate Scaffolding bar, each scored one label at a time (`versionScore` with a label), so the
    three need not add up to 100%. "Adjust for judge accuracy (Rogan-Gladen)" (`S.tutor.correct`, off by default)
    corrects the bars and the History scores for the judge's sensitivity and specificity on the labels. Off, they
    show the verdicts as given, with labels in place of verdicts. Clicking a bar or a History row selects that
    version. The selected bar and row share a highlight, and pointing at one highlights the other.
  - History: a table of every version with a tick box, its score, how many are reviewed and its evaluation.
    "Evaluate N ticked versions" runs the plan for each ticked version with the chosen
    tries. The small Judge select in the chart's toolbar, beside "Adjust for judge accuracy", picks the evaluation judge (`config.tutorJudge`, `tutorJudge`): "Latest" or any
    judge version that is not archived, by version number; each option's tooltip says how often it agrees with the development labels. Every Evaluate,
    the evaluation status and the scores follow it. Where it has judged a reply, its verdict
    is the one shown and scored. The Judge page picks its own judge for its runs.
  - New tutor, beside the page title, opens the prompt editor on a blank draft (`startCreate` with no base). It saves
    only as a new tutor, with the name given ("Save as a new tutor", `newPrompt`). It is the way on when every tutor
    is review only, as in `data/scaffolding-judge-only.json`.
  - The selected version's config, under that card. Under its header (name, version, Edit, Make review only, Delete) are its
    description (editable, through `setVersionNote`), its score, how many replies are reviewed (labelled), its tries
    per point, its evaluation, the share of each label at its replies, and the Tries, Evaluate and Review controls,
    then its prompt across the full width. Its score and label shares are always the verdicts as given, with labels
    in place of verdicts (`versionScore` with `correct` false).
    - "Exclude replies without metadata" (off by default) narrows the score, the reviewed count, the tries line, the
      evaluation status, the label shares and the Evaluations table to the replies made with the session data picked
      (`needFilter`). Configure opens a switch for each thing a reply's conversation can be required to have had: a
      quiz question, a session plan, and a value for each metadata field, each with how many conversations have it. A
      reply must have had all that are on. Until someone changes them, the switches on are the selected version's
      default: the session data its placeholders use (`placeholderNeeds`: `{Session.Plan}` and each item's
      placeholder, not `{Session.Metadata}`, which sends whichever items have a value). The default follows the
      selected version; a changed set stays as it is across versions until "Reset to default" puts the default back. It counts by the context it was sent with; a flagged point by its conversation's context now.
      Beside the switch are what is picked and how many replies are left. Review has the same filter, and the two
      share one setting (`S.need`): turning it on, or picking a field, on one page holds on the other. It does not
      change the chart, History or what Evaluate runs, and it is cleared on import.
    - Tries (×1 to ×5) and Evaluate. Evaluation always runs at the flagged points, train and test. `evaluationPlan` adds that many
      replies at every point with no reply yet (points that have replies are not topped up), and has the evaluation judge
      judge the replies it has not judged and no one has labelled.
    - Review opens Review on this version.
    - Edit gives the whole config to the editor, on a copy of the prompt. Above the text, "All metadata" inserts
      `{Session.Metadata}` and "Session plan" inserts `{Session.Plan}`, then one button per metadata field
      inserts its placeholder at the cursor (`placeholderFor`: `{ChatConstants.Activity}` and
      `{ChatConstants.ConversationHistory}` for ACTIVITY and CONVERSATION_HISTORY, `{Session.<Name>}` for the rest).
      A button is marked when the draft already has its placeholder, and its tooltip says how many conversations
      have a value to fill it. The prompt gets session data only where it has a placeholder; the status line says when a
      draft has none. "Save as Tutor vN" adds the next version of
      the same prompt (Tutor, when the prompt is locked, as Production is). "Save as a new tutor" starts a new prompt
      with the name given. Either way the saved version becomes the selected one.
    - Delete warns with the number of experiments, replies, verdicts and labels it removes (`versionFootprint`), then
      removes them (`deleteVersion`). Production is locked and has no Delete.
    - Make review only warns with the evaluations and replies that stay (`reviewOnlyFootprint`), then removes the
      version's text and fingerprint for good (`makeReviewOnly`). It cannot be undone: it keeps no copy of the lab from
      before, and clears the Undo of the action before it. Export first for a copy with the prompt. A review-only
      version shows a "review only" chip here and in History, and a note in place of its prompt. It has no Edit or
      Make review only, and its description is read only. Evaluate only re-judges its replies; Review, labelling and
      Delete work as for any version. The Prompt dialog says its tutor request cannot be shown, and shows the judge's.
    - Evaluations lists each experiment of the version, newest first, with its run date, judge, replies and how many
      are reviewed. Delete on a row warns with the replies, verdicts and labels it removes (`experimentFootprint`),
      then removes them and the experiment (`deleteExperiment`). The version stays, and Evaluate can run its points
      again. Imported experiments and those of a locked prompt have no Delete (`canDeleteExperiment`).
- **Review** pages through the selected version's judged replies, one at a time (`reviewQueue`). The filters sit on
  one line: Split (Train, the default, or Test; the two are never mixed), Show, Judge's label, Order and Compare with.
  Show picks "Not reviewed" (the default: replies with no label), "Reviewed" (only labelled ones) or "All". Each
  reply says which split it is in. Above the chat, each reply shows its
  conversation's quiz question, with the correct option and each wrong option's misconception, as Data does
  (`questionBlock`). Previous and Next sit at the bottom of the card, under the label buttons, with "N of M" between
  them; the arrow keys work too. Under "Not reviewed" a reply leaves the list once it has a
  label, and the one after it takes its place, so the list shrinks; under "Reviewed" or "All" the labelled reply
  stays and Review moves on to the next. A labelled reply is also under "Labels not exported yet", where Edit opens
  it again. Each reply shows the chat history (the last four
  messages), the version's reply at that turn, and the judge's proposed label with its
  confidence and, on the same line, Why. Why opens the judge's reason and the three probabilities under the line.
  Two switches sit on the row of label buttons and stay as set from reply to reply: "Show full chat history" shows
  every earlier message, and "Show validated responses (N)" opens the Validated Responses. Every reply made by a
  prompt version has a Prompt link beside its name, which opens the tutor request that made it (a Golden Response has
  none). Every judged reply has a Judge Prompt link, by its label or the judge's line, which opens the judge request
  behind the verdict. Elsewhere, Prompt opens both. "Show validated responses" puts the reply in a column and, in one list to its
  right, every other labelled reply at the same moment (`validatedAt`): the Golden Responses, the real message and any
  tutor version's labelled replies, Appropriate, Over and Under Scaffold alike. With Compare with on as well, the
  compared version's reply heads the same list, and is not shown again among the Validated Responses when it is one.
  Each is titled "Golden Response" when a Subject Matter Expert wrote it and with its prompt version otherwise, then
  the reply, the judge's verdict with Why, and its label with "Edit its label", which moves the label buttons to it. Their Why opens where the reply came from, who wrote and labelled it and when, any note, and the judge's
  verdict and reason. The label buttons are at
  most three: True, False and Unsure, also on keys 1, 2 and 3. False swaps them for the two other labels,
  and Back undoes that.
  - "Exclude replies without metadata" is the Tutor page's filter, with the same setting (`S.need`): it keeps only
    the replies made with everything picked under Configure.
  - "Judge's label" shows only replies the judge gave one label.
  - "Least confident first" (the default) sorts by the judge's confidence, lowest first. Verdicts made before the lab
    asked for confidence come last, in chat order. Re-judging the version gives them a confidence.
  - "Compare with" puts another tutor version's reply at the same point beside the reviewed one (`compareReply`: the
    same try if it has one, otherwise its first), each with the judge's verdict and its label. The three label buttons
    work on one reply at a time: "Label this one" or "Edit its label" moves them to that reply. Labelling the compared
    reply or a Validated Response keeps the reply on screen; labelling the reviewed one moves on to the next.
  - "Labels not exported yet" lists every label made or changed since the last import or full export (`labelsSince`,
    by each label's `at`), with Edit and Remove. A removed label just leaves the list. It survives a reload and
    empties on the next import or full export. "Show all" lists every label.
- **Judge** opens with "Judge versions", one table with train results on the left and test results on the right.
  Each side has agreement, sensitivity (finding Appropriate Scaffolding), specificity (finding the rest) and
  calibration error; each share's 95% Wilson interval is in its tooltip. A row is a judge that has judged a labelled
  train reply, or a saved version that is not archived or is committed (`judgeRows`). A version run with few-shot
  examples has its own row, marked "with few-shot positive examples". Under each name are the judge model, the date
  saved and how many labelled train and test replies it judged. "Not a help moment" is left out, and Unsure labels do
  not count.

  The test columns stay empty until a version is committed. "Commit" on a saved version that is not archived asks
  first, then records the commit and judges every labelled test reply it has not judged yet, with no anchors. A
  committed version cannot be committed again. Evaluate may have judged test replies already, but they count only
  once the version is committed. If its run stopped, or test replies were added later, "Judge N left" finishes it.
  The Run select, on its own row between the heading and the table, picks the judge version to run on the labelled
  train replies: "Latest" (the default) or any saved version that is not archived, each with how often it agrees with
  the labels under the current judge model and the version's own few-shot setting (`trainJudge`). Beside it, "Judge N
  labelled train replies with vX" judges the ones that version has not judged. When it has judged them all, the
  button stays, greyed out, and reads "Up to date". The top bar's Judge badge still counts the latest judge's.

  Picking a row shows a card with its confusion matrix and calibration curve, then Analyse errors. A Train | Test
  switch picks the replies they use; Test is open only for a committed version with judged test replies, so a
  version is already reported before anyone reads its test errors. Train and Test look the same. One label filter drives the matrix, the curve
  and Analyse errors: clicking a label in the matrix (a row) sets it, clicking it again clears it, and the Label
  select in Analyse errors sets the same filter. The matrix highlights the filtered row, and tints the cells whose
  replies Analyse errors is showing in the same pale red as its card. The curve's title says "all labels" or the
  label. A version saved with judge confidence off has no curve and its Calibration cells read "Off".

  Analyse errors shows the labelled replies this judge judged, one at a time (`errorQueue`): where the judge and the
  label differ (the default), or every one. A labelled reply the judge never saw, such as one from a tutor version
  made after it, is left out here, as it is from the judge's accuracy, matrix and curve. The Source select, shown
  even when there is one source, keeps one source (the chat's `dataset`), with the number of judged replies from each
  (`errorSources`). It filters only Analyse errors; the matrix and the curve still count
  every source. "Most confident first" puts the judge's most confident wrong verdicts first; a version with
  confidence off does not offer it. "Oldest version first" starts at the oldest tutor version and leaves out
  Production and the Golden Responses. Each reply has Chat history and Prompt, the judge's verdict, and its ground
  truth, which says how the reply was made: "Golden Response" for one a Subject Matter Expert wrote, or the prompt
  version that generated it. Edit and Remove work there in place. Everyone's labels count the same.

  "Edit the judge prompt" is at the bottom, with two switches under the text. "Add judge confidence" is on by
  default and belongs to the version: turning it off starts a draft, and saving makes a version with
  `confidence: false` whose runs never ask for confidence, even when its text matches another version's. "Add
  few-shot positive ground truth examples" works the same way: it is off by default, and saving with it ticked makes a version with `fewShot: true` whose runs show
  the judge the labelled replies at the same point. Nothing already judged changes.
- **Export** downloads the whole lab as JSON that Import accepts. Under
  the count of changes not exported, the change log lists them grouped by kind (Labels, Break points, Golden
  Responses, Session metadata, Tutor versions, Evaluations, Judge, Import, Settings), newest first, one line per
  action. Only a full export empties the log and resets the count.

## The labels

| Key | Name |
|---|---|
| `appropriate_scaffold` | Appropriate Scaffolding |
| `over_scaffold` | Over Scaffold |
| `under_scaffold` | Under Scaffold |
| `not_applicable` | Not a help moment |

The names come from `config.helpLabels`. A lab whose config still has the names of an earlier version of the lab
(`OLD_HELP_LABELS`) gets the current names when it is loaded (`upgradeLabels`), including a working copy kept in
the browser and a file merged into one. A schema 2 lab also gets the schema 3 keys (`upgradeHelpKeys`, see
`docs/schema.md`). People and the judge use the first three only. `judgeSchema` leaves "Not a help
moment" out, so no judge version can answer it. Older verdicts that gave it still show it and are left out of the
judge's accuracy.

## The score

`versionScore` takes a version's replies at flagged points. A labelled reply counts as its label. Each unlabelled
reply counts as its newest verdict, grouped by the judge that gave it. Each group is corrected for that judge's
sensitivity and specificity on the labels (Rogan–Gladen). With `correct` false, the groups are not corrected. `mixedRate` turns the groups into an estimate and a 95%
interval. Labels narrow the interval in two ways: they replace verdicts, and they measure each judge more precisely.

## The judge's confidence

`judgeRequest` adds `config.judgeConfidence` to the end of the judge prompt and asks for `p_over_scaffold`,
`p_appropriate_scaffold` and `p_under_scaffold` in the structured output. `judgeProbs` clamps them to 0–1 and scales them to sum
to 1, and the verdict keeps them as `probs`. The confidence of a verdict is `probs[help]`. "Not a help moment" has
none. A judge version saved with `confidence: false` is never asked: its verdicts have no `probs`, Review's "Least
confident first" is hidden when it is the evaluation judge, and Review uses chat order.

`calibration` puts the labelled replies into ten equal bins by confidence. For each bin it gives the mean confidence,
the share the judge got right and its Wilson interval. The calibration error is the bins' gaps between those two,
weighted by size. A dot below the diagonal means the judge was surer than it was right.

## The prompt editor

`promptEditor(role)` in `js/editor.js` is the only place prompt text is edited. On the Judge page, typing into a saved
version starts a draft, held in memory. "Save as version N" adds a version, and "Show changes" diffs the draft against
the version it came from. Archive hides a version from new runs. The newest saved judge version that is not archived
judges every new run. "Delete vN" and "Delete the judge" (also Delete on each row of the judge table) warn with the
verdicts they remove, then remove them (`deleteJudge`). Labels stay, since they are ground truth, but lose their link
to a deleted verdict, and experiments stop naming the deleted judge. A deleted version's number is not used again. On the Tutor page the editor appears only after Edit (`startCreate`), on a copy of the selected
version, and shows changes against it, or after New tutor, on a blank draft. A version that is review only has no
Edit. An edit of a locked prompt, or of one whose every version is review only, saves into the first tutor prompt that takes new versions.
