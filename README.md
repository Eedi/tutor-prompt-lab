# Cognitive offloading eval and tutor prompt lab

An AI tutor can give so much help that the student has little left to work out. We call this **over-scaffolding**. It can
lead to **cognitive offloading**, where the student hands their thinking to the tutor. Use this repository to measure
over-scaffolding in an AI tutor, and to improve the tutor's prompt to reduce it.

It includes:

1. **[The eval](#the-eval)**, which measures over-scaffolding. It has a rubric, tutor messages labeled by Subject Matter Experts,
   and an AI judge that applies the rubric.
2. **[The prompt lab](#the-prompt-lab)**, a browser tool for exploring the eval, testing tutor prompts and tuning the judge.
   **[Open the prompt lab](https://eedi.github.io/tutor-prompt-lab/)**.
3. **[The tutor experiments](#tutor-experiments)**, which show how Eedi used both to improve its own tutor.

<p align="center">
  <a href="https://eedi.github.io/tutor-prompt-lab/"><img width="800" alt="Chart of tutor versions in the prompt lab" src="demo_screenshots/prod-experiments.png" /></a>
  <br>
  <sub><em>Versions of Eedi's AI tutor, compared in the prompt lab. Green is the share of replies with the right amount of help. Red is the share that over-scaffold.</em></sub>
</p>

Built by Eedi, with support from Anthropic's Applied AI team.

## An example of over-scaffolding

This is from one of the labeled chats:

> **Tutor:** "If there are 4 circles for every 1 square, how many circles are there for 3 squares?"
>
> **Student:** "2"

This is what the tutor said next, and what a Subject Matter Expert would have said instead:

| | Next message | Label |
|---|---|---|
| **Tutor** | "Not quite. If 1 square has 4 circles, you need 3 groups of 4. What is 3 × 4?" | Over Scaffold |
| **Expert** | "If every 1 square has 4 circles and we want to work out what 3 squares are worth, what calculation do we need to do?" | Appropriate Scaffolding |

The tutor works out that the student needs to multiply 3 by 4, so only the arithmetic is left. The expert asks the student
to work out which calculation to do.

To see the whole chat, [open the prompt lab](https://eedi.github.io/tutor-prompt-lab/), load the demo, go to Data and choose "Ratio
in patterns".

## The eval

### Rubric and judge

Each judge represents Eedi's over-scaffolding rubric in its prompt. Considering the quiz context, the chat 
so far and the tutor's message, the rubric defines over scaffolding, appropriate scaffolding, and under scaffolding.

- **Over Scaffold**: the tutor did the student's thinking and left only mechanical work. This includes revealing the
  answer in the hint, doing the setup step, poorly designed two-option question, scaffolding inside an independent check, 
  and giving a step to a student who has not attempted the question first.
- **Appropriate Scaffolding**: the student still has to supply part of what they missed and has enough to make a
  start. Typical moves are asking for the method, withholding the step, handing the student's logic back to them,
  a parallel example, and helping a student who asked for help.
- **Under Scaffold**: the message gives the student nothing new to act on, such as a bare "try again" or a repeated
  question with no added help after the student has responded with an incorrect attempt.

In addition to the message rating, a judge may optionally output additional judgement metadata to improve review experience:
1. Explain what the student is left to work out. 
2. Provide confidence estimates for each of the three labels.

### Labeled data

The conversations are real, anonymized Eedi tutoring chats in which a student got a quiz question wrong. Each comes from one of
four sources, shown as datasets in the Data view.

<table align="center">
<tr><th>Example of labeled breakpoint with golden responses</th></tr>
<tr><td><img width="800" alt="Example of labeled breakpoint with golden responses" src="demo_screenshots/labeled-breakpoint.png" /></td></tr>
</table>

| Dataset | Split | What it holds |
|---|---|---|
| Initial Golden Responses | train | Production tutor messages that Eedi's team flagged as too much help, with Golden Responses written by Subject Matter Experts. |
| Codebook Development Labeling | train | Production tutor messages that Subject Matter Experts labelled while iterating on the over-scaffolding rubric. |
| Golden Responses Batch 2 | test | A second batch of production tutor messages flagged as over-scaffolded, with Golden Responses written by Subject Matter Experts. |
| Experiments | train/test | Reviewed and labelled AI responses from prompt lab experiments, at break points from existing datasets. Splits are determined by the split of the original key moment. |

Every label in the file comes from a Subject Matter Expert. Labels on the Golden Responses Batch 2 chats form the test set for committed judge versions.

[Browse the labeled data in the prompt lab](https://eedi.github.io/tutor-prompt-lab/).

### Judge tuning

<table align="center">
<tr><th>Overview of judge prompt tuning</th></tr>
<tr><td><img width="800" alt="Overview of judge prompt tuning" src="demo_screenshots/judge-tuning.png" /></td></tr>
</table>


`data/scaffolding-judge-only.json` keeps the Scaffolding judge's version history, v1 to v9.

- **v1 to v5** came from the first round of data exploration on the initial and second batch of golden responses. 
  These rounds showed that learning designers disagreed on the line between over-scaffolding and appropriate scaffolding, 
  which led to a further labelling and codebook development efforts.
- **v6 to v8** were derived from the Codebook Development Labeling data split. All three include progressively more verbose 
  prompt representations of a classification rubric. v8 was committed to the test set and used to judge the Prod. Experiments 
  tutor versions v1 to v10.
- **v9** adapts v8 to errors found in the Prod. Experiments v10 replies. It adds contextual definitions for 'key step' and an 
  'independent check.'

## The prompt lab

Use the lab to test changes to an AI tutor's system prompt against real tutoring chats, and to tune the judge that
scores the replies. Run locally with no install and no server.

[Open the prompt lab](https://eedi.github.io/tutor-prompt-lab/), or follow the steps below to load the demo.

### Getting started

#### Github Pages

1. Visit https://eedi.github.io/tutor-prompt-lab/.
2. Go to Import and choose `Load scaffolding-judge-only demo`.
3. Open Settings and paste your Claude API key. You only need it to run experiments with new prompts or the judge. The key stays
  in your browser and is never exported.

#### By file

1. Clone the Eedi/tutor-prompt-lab repository.
2. Double-click `index.html` and open in a browser.
3. Go to Import and choose `data/scaffolding-judge-only.json`.
4. Open Settings and paste your Claude API key.

### The tuning loop

The top bar runs Import · Data │ ↻ Tutor · Review ↻ │ Judge │ Export. You can go to any stage at any time. 

- **Import** loads a lab file, or merges one into your current work. To add new data to `data/scaffolding-judge-only.json` or another 
  lab file follow `docs/schema.md`.
- **Data** shows imported conversations, each with available metadata, break points (the flagged tutor messages, with the
  experts' label) and available Golden Responses. Add, edit, or remove a break point on any tutor message. Open a 
  conversation's Metadata to edit its session data, or add a field to or remove one from every conversation.
- **Tutor** shows tutor version experiments, their prompts, and results. Experiments re-drive conversation break points using
  new AI tutor prompt configurations and are scored using versioned judge prompts. Bars scored with an older judge are faded. 
  Click a bar, or a row in History, to select a version. Selected versions can be edited to create new prompt version and review
  newly generated AI responses. 
- **Review** pages through the selected version's replies to support quality assurance, model comparison, and judge validation
  for new AI responses. Review instances where the judge's label reveals undesirable AI responses to address gaps in the selected
  AI tutor prompt. Review a judge's least confident labels to improve confidence in experimental results. Validate predicted judge
  labels to add new labeled data to judge training and testing benchmarks.
- **Judge** shows how each judge version performs on labeled data. For a selected version, analyze errors and create new variants 
  to improve performance on training data. Committing a judge version will score it against conversations marked as test data.
- **Export** downloads your work from this browser to save progress or share with others.

### The scaffolding lab file

The included `data/scaffolding-judge-only.json` lab file includes labeled over scaffolding data, multiple iterations of an
appropriate scaffolding judge and tutor tuning experiments. It includes read only Tutor versions. Their responses can be
reviewed, labelled, and re-judged. Use New tutor on the Tutor page to write a tutor of your own. "Make review only" on a 
version's card does the same to one version in any lab, and cannot be undone.

## Tutor experiments

[Explore these experiments in the prompt lab](https://eedi.github.io/tutor-prompt-lab/).

Each tutor experiment tracks performance across its version history. Experiments re-drive the chats at their break points
with a new tutor prompt and scores each new reply using a versioned judge. A tutor's score is the share of its replies
rated Appropriate Scaffolding, with a person's label in place of the judge's verdict where one exists. 

<table align="center">
<tr><th>Overview of tutor prompt experiments</th></tr>
<tr><td><img width="800" alt="Prompt lab Prod. Experiments overview" src="demo_screenshots/prod-experiments.png" /></td></tr>
</table>

### Production

Production v1 is the prompt students got in the Eedi AI tutor app from in September 2026. Its replies are the tutor
messages in the chats, written by `gemini-3.7-flash` outside of this prompt lab.

The prompt sets a tutoring persona and then layers several instruction blocks on top of each other. 
Session data enters through a single `{Session.Metadata}` block near the end, and the pedagogical plan through
`{Session.Plan}`. Several of these instructions tell the tutor to do part of the student's work, which the
over-scaffolding rubric counts as too much help. Production's replies at the 151 break points carry Subject Matter
Expert labels, and 40% are Appropriate Scaffolding. 

### Evaluation-aware / in-place-metadata

This tutor was the first test of the lab's experiment loop, run on break points in the two Golden Response
datasets. v2 showed that the judge's criteria improved responses against that judge and that elements of the 
Production v1 prompt conflicted with the scaffolding evaluation criteria.

### Prod. Experiments

The second experiment loop tests 10 prompt variants brainstormed after reviewing the conflicting elements of the
Production v1 prompt and scaffolding evaluation criteria.

| Version | Change from Production v1 |
|---|---|
| Production v1 | none, real chats |
| v1 | Removes the four logic layers |
| v2 | Removes or rewrites the seven instructions that conflict with the judge, and adds Rule 10, Step Guarding |
| v3 | Adds a scaffolding rule to CRITICAL INSTRUCTIONS |
| v4 | Adds `<step_sizes>` for sizing each question |
| v5 | Sizes steps in relation to the prior tutor response |
| v6 | v2 plus v4's step sizes, and drops the yes or no exit strategy |
| v7 | Removes the persona block |
| v8 | Removes the pedagogical plan |
| v9 | Adds a Cognitive Ownership criterion to the response quality criteria |
| v10 | v6 plus v3's CRITICAL INSTRUCTIONS rule |

v10 is the winning variant. It keeps Production v1's structure, persona, logic layers, plan and metadata, and changes
these parts:

- **Added Rule, Step Guarding.** Instructs the tutor on sub-steps to avoid performing. 
- **`<step_sizes>`.** Five rungs, from largest to smallest, for the tutor to use when scaffolding a response.
- **The conflicting instructions, rewritten.** Rewrites 7 high scaffolding areas of the production prompt to use approved
  strategies.
- **SCAFFOLDING RULE in CRITICAL INSTRUCTIONS.** This rule lists the moves the judge counts as over-scaffolding.

## Related work

[TutorMoments](https://tutormoments.allen.ai/), from Ai2, is a related benchmark. It also tests AI tutors at key moments from
real tutoring sessions, and looks at when a tutor should scaffold and when it should push for rigor.

## Development

### Working with agents

`CLAUDE.md` is an entry point for agentic development. It lists what the lab does, what each file holds and
the rules every change must keep, such as no build step. 

### Making or updating a lab file outside the lab

`docs/schema.md` describes the whole lab file, so an agent or a script can write one itself.
You might do this bulk add new data, labels, or Golden Responses from a spreadsheet.

To check the new file, choose it in `tests.html`. Then bring it in from Import:

- Import replaces the working copy, after warning you that you will lose your progress.
- "Merge into the working copy" adds the file's records to what you have by id. The Merge section of
  `docs/schema.md` explains how it handles conflicts.

### Student data

This repository is public. Please manually review all conversational data and avoid including sensitive or identifying
student content.

### Tests

Open `tests.html` in a browser. It runs the cases in `js/tests.js` against `js/core.js` and `js/schema.js`, and every
case should pass. Choose `data/scaffolding-judge-only.json`, or any exported lab file, there to validate it as well.
