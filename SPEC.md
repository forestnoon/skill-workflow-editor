# Skill Workflow Editor notation v0.3 (draft)

[日本語](SPEC.ja.md)

How to write a SKILL.md file so that it can be shown as a workflow diagram.

## The notation in 30 seconds

1. Each H2 heading becomes a step card.
2. At the end of a step, write `Next:` and, below it, an in-page link to the step that comes next: `[Step name](#step-name)`. Lines you do not write are not drawn.
3. When the flow branches, list one `condition → [Step name](#step-name)` per branch.
4. To finish, write `[End](#end)`.
5. List what to confirm with the user before going on below a line that says `Ask the user:`.
6. Four H2 headings are not steps: `Overview`, `Notes`, `Examples`, and `References`.

It is all ordinary Markdown. There is no custom syntax. Fixed words such as `Next:` are in English, whatever language the skill is written in.

## Example

````markdown
---
name: expense-approval
description: Check expense claims, get a manager's approval when needed, and record them in the ledger. Use when asked to process an expense claim.
---

# Process an expense claim

## Overview

- You have the expense claim as a PDF

## Read the claim

Extract the amount, the claimant, and the purpose.

Next:

- [Check the claim](#check-the-claim)

## Check the claim

Compare the claim with the [expense policy](references/policy.md).

Next:

- Something is wrong → [Return the claim](#return-the-claim)
- No problems, $1,000 or more → [Request approval](#request-approval)
- No problems, under $1,000 → [Record the claim](#record-the-claim)

## Request approval

Send the manager a summary of the claim and ask for approval.

Next:

- Approved → [Record the claim](#record-the-claim)
- Rejected → [Return the claim](#return-the-claim)

## Record the claim

Record the claim in the ledger and tell the claimant that it is done.

Ask the user:

- Before recording, whether the claim may be recorded as it is

Next:

- Recorded → [End](#end)

## Return the claim

Return the claim to the claimant with the reason.

Next:

- Resubmitted → [Read the claim](#read-the-claim)
- Withdrawn → [End](#end)

## Notes

- Never guess an amount. If it cannot be read, treat the claim as having a problem.

## Examples

Input: a claim for a $32 taxi ride
Result: recorded in the ledger without a manager's approval

## References

- [Expense policy](references/policy.md)
````

This example is shown as the following flow.

```mermaid
flowchart TD
    A[Read the claim] --> B[Check the claim]
    B -->|Something is wrong| E[Return the claim]
    B -->|"No problems, $1,000 or more"| C[Request approval]
    B -->|"No problems, under $1,000"| D[Record the claim]
    C -->|Approved| D
    C -->|Rejected| E
    D -->|Recorded| Z([End])
    E -->|Resubmitted| A
    E -->|Withdrawn| Z
```

## Rules

### The whole file

- The frontmatter follows the [Agent Skills specification](https://agentskills.io/specification). This notation adds no fields of its own.
- Every frontmatter field is shown in full under "Basics" at the top of the diagram.
- You can add fields that are not in the specification, but some places, such as uploads to claude.ai, may reject them.
- The H1 heading is the title of the diagram. Without one, the `name` in the frontmatter is used.
- Headings and links inside code blocks are ignored.

### Reserved headings

These four H2 headings have a fixed role and are not steps.

| Heading | What to write | In the diagram |
|---|---|---|
| `Overview` | What must be in place before starting | A `Prerequisites` box above the flow |
| `Notes` | Notes about the whole skill | A `Notes` box below the flow |
| `Examples` | Sample inputs and results | An `Examples` box below the flow |
| `References` | A list of reference files | A `References` box below the flow |

- All of them are optional. Leave out the ones you have nothing to write for.
- Use each one only once.
- Upper and lower case are treated the same.
- They can go anywhere, but put `Overview` first and the others last if you can.
- Notes and examples about a single step belong in that step.

### Steps

- Every H2 heading that is not reserved is a step.
- The first step in the file is where the flow starts.
- Give each step a unique name that says what to do, such as "Check the claim".
- If only the material or the target differs and the work is the same, keep it as one step. Split steps only where the flow changes.
- If a long stretch has no branches or loops, make each chapter or phase one step, and write the details under H3 headings. Aim for about ten cards at most.
- Start each step with one sentence that says what to do. A closed card shows the first paragraph and the names of the H3 headings.
- Write the rest however you like. You can leave the details to the AI instead of prescribing them.
- H3 headings are shown as cards nested inside the step card. They do not always describe an order, so no lines are drawn between them. H4 and deeper headings are subheadings within them.
- An open card shows everything, with formatting such as bold text, lists, and code blocks.

### Connectors

| In the step | Leads to |
|---|---|
| An in-page link | The linked step |
| A link to `#end` | The end |
| Neither | Nothing (the next step is not decided) |

- The only lines drawn are the links written in the Markdown. The order of the steps is never used to guess them. The one exception is the line from "Start" to the first step.
- An in-page link to a step becomes a connector wherever it is written. If you do not want a line, mention the step in plain text instead.
- Use the name of the target as the link text. Write the end as `[End](#end)`.
- Write a condition before the link on the same line: `condition → [Target](#target)`. It becomes the label of the line. `->` also works as the arrow.
- When there are two or more next steps, give each one a condition. A single next step does not need one.
- If there is no arrow and the link text differs from the name of the target, the link text is read as the condition, as in `[Something is wrong](#return-the-claim)`. Avoid this in new files, because the text alone does not say where it leads.
- Put next steps at the end of the step, as a bulleted list below a line that says `Next:`. The line makes them easy to find and keeps them apart from lists in the content.
- Next steps are read the same way without that line, as long as they do not directly follow another bulleted list.
- A link to an earlier step means going back to redo it.
- Links to reserved headings, H1, or H3 and deeper headings, and links written under reserved headings, are not connectors.
- Link targets follow the anchors GitHub generates from headings: letters become lowercase, spaces become `-`, and most symbols are removed.
- Do not name a step `End`, because it cannot be told apart from `#end`.

### Asking the user

- To have the AI confirm something with the user before going on, write a line that says `Ask the user:` and list what to confirm below it. The diagram shows an "Ask the user" card beside the step.
- Write questions about unclear points and approvals before an action in the same way.
- In each item, say when to ask and what to ask, such as `If the amount cannot be read, the correct amount` or `Before recording, whether the claim may be recorded as it is`.
- Put it where the AI should ask. If the question comes last in the step, that is right before `Next:`. If more work in the step follows the answer, put it before that work. It appears in the diagram either way, but in the middle of a step you edit it under "Content" in the form.
- It does not become a card when it is nested, such as inside a list item.
- After asking, the flow comes back to the same step. If the answer changes where the flow goes, write it as a condition under `Next:`.
- The one to ask is the user who is talking to the AI. Write approval by another person or department as a step that requests it.

### Reference files

- A link to a file in a step is shown as a file used by that step.
- Write paths relative to the folder that contains SKILL.md, such as `[examples/faq.md](examples/faq.md)`. A leading `./` makes no difference.
- Use the path or a clear name as the link text, so that the text alone says which file to read.
- Put `Read: ` before files to be read and `Run: ` before scripts to be run.
- When the file to read depends on the situation, list the files under a `Read:` line as `- condition → [file](path)`. The diagram shows the condition on the dotted line to the file.
- Do not list files under `Next:`. After reading a file, the flow comes back to the same step.
- Markdown files (`.md`) appear as cards beside the step, with their title, summary, and H2 headings. Other files are listed by name inside the step's card.
- The summary is the `description` in the file's own frontmatter, or its opening paragraph if there is none. An AI sees that `description` only after opening the file, so write when to read it as a condition in SKILL.md.
- List files used by several steps, or by the whole skill, under `References`.
- Keep references one level deep from SKILL.md. Do not make a reference file refer to further files.

## Checks

| Severity | Problem |
|---|---|
| Error | There are no steps |
| Error | A linked step does not exist |
| Error | A step name is duplicated, or is `End` |
| Error | A reserved heading is duplicated |
| Error | `name` or `description` is missing from the frontmatter |
| Warning | No next steps are written at all, although there are two or more steps, or one step that contains a whole procedure |
| Warning | A step cannot be reached from the start |
| Warning | A step never reaches the end |
| Warning | SKILL.md has 500 lines or more |
| Warning | A linked reference file does not exist (check command only) |
| Warning | The `name` in the frontmatter differs from the folder name (check command only) |
| Info | The next step of a step is not decided |
| Info | There are two or more next steps, but a condition is missing |
| Info | A file is listed as a next step |
| Info | There is no list of what to ask below `Ask the user:` |

Errors mean that the diagram cannot be drawn correctly or that the file does not work as a skill. Warnings suggest something to review. Info points out unfinished parts. Even with errors, the preview keeps showing whatever can be drawn.

## Not covered in v0.3

- Steps that run in parallel
- Who performs each step (AI, a person, or a script), and marks for operations that cannot be undone
- Reserved headings in Japanese (they are treated as steps)
- Flows that span several skills
- Notations for things other than skills, such as agents, rules, and harnesses
