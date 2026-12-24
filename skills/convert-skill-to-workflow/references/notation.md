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
- Write `Next:`, `Read:`, `Run:`, and `[End](#end)` in English, whatever language the skill is written in.
- With one target, you can omit the condition. With two or more, write a condition for every one.
- Write the end as `[End](#end)`.
- Writing steps in order does not connect them. Always write a link.
- A link to a step draws a line in the diagram even if it is not a next step. If you do not want a line, write only the name without a link.

Match the anchors that GitHub generates from headings: letters in lowercase, spaces as `-`, and symbols removed. For example, `Check the input (PDF)` becomes `#check-the-input-pdf`.

## Files

- Write paths relative to the folder that contains SKILL.md, as in `[references/policy.md](references/policy.md)`.
- Put `Read:` before files to be read, and `Run:` before scripts to be run.
- When the file to read depends on the situation, list the files below a `Read:` line as `- condition → [file](path)`. Do not list files under `Next:`.
- Do not make a step that only lists files. Link to each file from the step that uses it.
