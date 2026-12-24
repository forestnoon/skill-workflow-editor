# Notation quick reference

It is all ordinary Markdown. There is no custom syntax.

## Overall structure

````markdown
---
name: expense-approval
description: Check expense claims, and record them once they are approved. Use when asked to process an expense claim.
---

# Process an expense claim

## Overview

- You have the expense claim as a PDF

## Check the claim

Check the claim against these criteria.

- The amount matches the receipt
- The purpose is written

Next:

- Something is wrong → [Return the claim](#return-the-claim)
- Nothing is wrong → [Record the claim](#record-the-claim)

## Record the claim

Record the claim in the ledger.

Read: [references/ledger.md](references/ledger.md)

Ask the user:

- Before recording, whether the claim may be recorded as it is

Next:

- [End](#end)

## Return the claim

Return the claim to the claimant with the reason.

Next:

- Resubmitted → [Check the claim](#check-the-claim)
- Withdrawn → [End](#end)

## Notes

- Never guess an amount.
````

## Headings

| Heading | Role |
|---|---|
| `# Title` | The title of the diagram. Write only one |
| `## Overview` | What must be in place before starting |
| `## Notes` | Notes about the whole skill |
| `## Examples` | Sample inputs and expected results |
| `## References` | Files used by more than one step |
| Any other `##` | A step. The flow starts from the first one |
| `###` and below | Details inside a step. Use them to divide combined tasks. The names of `###` headings are listed on the card |

- Write the four role names above in English. Leave out the ones you have nothing to write for.
- Give each step a name that says what to do, such as "Check the claim". Avoid duplicates and `End`.
- Start the body of a step with one sentence that says what to do. A closed card shows the first paragraph and the names of the `###` headings.
- Write notes and examples about a single step in that step.

## Next steps

- At the end of a step, write a line that says `Next:`, and below it a bulleted list of `- condition → [Name of the target](#anchor)`. Do not leave this line out, even if there is only one target.
- Write `Next:`, `Ask the user:`, `Read:`, `Run:`, and `[End](#end)` in English, whatever language the skill is written in.
- Write nothing between the arrow and the link. If there is something to do before moving on, such as "reflect the feedback", write it in the text of the step.
- With one target, you can omit the condition. With two or more, write a condition for every one.
- Write the end as `[End](#end)`.
- Writing steps in order does not connect them. Always write a link.
- A link to a step draws a line in the diagram even if it is not a next step. If you do not want a line, write only the name without a link.

Match the anchors that GitHub generates from headings: letters in lowercase, spaces as `-`, and symbols removed. For example, `Check the input (PDF)` becomes `#check-the-input-pdf`.

## Asking the user

- When the AI should confirm something with the user before going on, write a line that says only `Ask the user:`, and below it a bulleted list of what to confirm. Do not put it inside a list item.
- Put it where the AI should ask. If the question comes last in the step, that is right before `Next:`. If more work follows the answer, put it before that work, for example at the end of a `###` part. Do not repeat the question elsewhere in the text.
- Write unclear points and approvals in the same way. In each item, say when to ask and what to ask, as in `If the amount cannot be read, the correct amount`.
- After asking, the flow comes back to the same step. If the answer changes where the flow goes, write it as a condition under `Next:`. If waiting for the answer is a step of its own in the original, keep it as a step.
- Use it only for the user who is talking to the AI. Write approval by another person or department as a step.

## Files

- Write paths relative to the folder that contains SKILL.md, as in `[references/policy.md](references/policy.md)`.
- Put `Read:` before files to be read, and `Run:` before scripts to be run.
- When the file to read depends on the situation, list the files below a `Read:` line as `- condition → [file](path)`. Do not list files under `Next:`.
- Do not make a step that only lists files. Link to each file from the step that uses it.
