# How a request is put together

`systemParts(promptText, contextText)` in `js/core.js` builds the tutor's system prompt as labelled parts.
`renderSystem` joins them. The request and the Prompt dialog both use these parts, so what is shown is what is
sent.

A review-only tutor version (`reviewOnly`, see `schema.md`) has no text, so it makes no request: it gets no new
replies, and the Prompt dialog shows only the judge's request for its replies.

The system prompt is the prompt text with its placeholders filled. Nothing is added outside them: a prompt with no
placeholders goes to the tutor as written, without the chat's session data or plan. The editor's status line says
so for such a draft.

`contextText(chat)` writes the chat's session data as one `- **Type** (Name): value` line per metadata item,
followed by the `<pedagogical_plan>`. An item with an empty value is left out.

1. `{{` and `}}` become `{` and `}`.
2. Each placeholder is filled:

| Placeholder | Filled with | When there is nothing |
|---|---|---|
| `{Session.Metadata}` | A `<session_context>` block: `## Session Context`, one line saying what follows, and every item line. | Empty |
| `{Session.Plan}` | The `<pedagogical_plan>`. | Empty |
| `{<slots.activity>}` (by default `{ChatConstants.Activity}`) | The `slots.activityItem` item. | "(not available)" |
| `{<slots.history>}` (by default `{ChatConstants.ConversationHistory}`) | The `slots.historyItem` item. | "(not available)" |
| `{Session.<Name>}` | The item called `<Name>`. | "(not available)" |

`placeholderFor(name)` gives the placeholder for an item. The Tutor editor's placeholder buttons use it, after
"All metadata" (`{Session.Metadata}`) and "Session plan" (`{Session.Plan}`). `Metadata` and `Plan` cannot be item
names.

A context with no metadata (`{ text }`) fills only the Activity slot, with its text.

The placeholders are filled by splitting the text, not with `String.replaceAll`, which would read `$$` in maths as a
special pattern.

## The chat

The chat so far is sent as messages (`toMessages`). Tutor turns become assistant turns, and a chat that starts with
the tutor gets a first user turn, `[The student has joined the chat.]`.

## The judge

`judgeRequest` sends the judge prompt as the system prompt and one user message (`judgeInput`) with these parts:
`<quiz_context>` (the session data without the plan), `<chat_so_far>`, `<already_rated_replies>` (the direct labels
at the same point, other than this reply, rated over_scaffold or appropriate_scaffold), and `<tutor_next_message>`. These examples
(`anchorsFor`) are sent only for a judge version saved with the few-shot tick box on (`fewShot: true`), and
never at a test point. A verdict made without them records `judge.anchors: false`, and the Prompt dialog
leaves them out for it. The answer must match `judgeSchema()`. The
help labels and too-much types in that schema come from `config`. The help labels leave out `not_applicable`, so the
judge never answers "Not a help moment", whatever its prompt says. `config.judgeConfidence` goes at the end of the
system prompt, with the `p_` fields in the schema, unless the judge version was saved with `confidence: false`.
