# Skill Workflow Editor

[日本語](README.ja.md)

Edit SKILL.md files with a form, and see them as workflow diagrams that anyone can read. A VS Code extension (preview).

![A skill open in VS Code, with the form on the left and the workflow diagram on the right](images/editor.png)

A skill is a set of instructions for work you hand to an AI. The more elaborate it is, the harder it is to tell what it does. This extension shows its flow at a glance, so you can understand a skill before you adopt it and write skills that others can follow. The diagram is also a good starting point for rethinking the process itself.

- **It stays plain Markdown.** The diagram is generated from your SKILL.md, and the form changes only the part you edit.
- **No custom syntax.** A heading becomes a step, and a link becomes a line between steps. See [Notation](#notation).
- **Export to an image.** Save the diagram as PNG or SVG and paste it into your documents.

Buttons and labels are always in English. Hints and messages are in Japanese when VS Code is set to Japanese, and in English otherwise. Skills can be written in any language.

## Install

1. In VS Code, open the Extensions view (`Ctrl`+`Shift`+`X`, or `Cmd`+`Shift`+`X` on macOS).
2. Search for `Skill Workflow Editor` and select **Install**.

To install from a file instead, download the `.vsix` from [Releases](https://github.com/forestnoon/skill-workflow-editor/releases) and run `Extensions: Install from VSIX...` from the Command Palette.

## Try it in three steps

Turn a skill you already have into a diagram that shows its flow. You need an AI tool such as Claude Code.

![An AI rewrites a skill with no lines between its steps, and the diagram then shows the branches](images/convert.gif)

*The time the AI takes to rewrite the skill is cut.*

1. **Open the skill.** Open its SKILL.md and select the diagram icon at the top right of the editor.
2. **Ask your AI to rewrite it.** Select **Convert with AI** above the diagram. If it is not there, select the workflow icon in the Activity Bar and expand **Convert with AI** at the top. The first time, choose where to add the skill that tells the AI how to convert. A request is copied to the clipboard. Paste it into your AI tool and send it.
3. **See the flow.** Open the SKILL.md in the `workflow` folder created next to the original folder. The diagram shows the flow, and you can select a card to edit it in the form.

The original file is not changed. An AI can change the meaning when it rewrites a skill, so always compare the result with the original before you use it. See [Turn an existing skill into a diagram](#turn-an-existing-skill-into-a-diagram) for details.

### Create a new skill

You can also build a skill from scratch with the form. No AI tool is needed.

1. Select the workflow icon in the Activity Bar.
2. Select **Create a new skill**, then choose a name and a location. The form and the diagram open. If another SKILL.md is open and you do not see the button, use the icon at the top right of the Skill Editor.
3. Describe what the skill does under **Basics**. Then add steps with **+** next to **Steps**, and choose what comes next under **Next steps**. The diagram updates as you go.
4. Select **Save**.

## Usage

### Edit steps

Select an item in the outline or a card in the diagram to edit it in the form.

![Adding an approval step in the form while the diagram updates](images/demo.gif)

- **Add a step:** Select **+** in the outline. The new step goes right after the selected one, or at the end if no step is selected.
- **Rename a step:** Links to the step are updated for you.
- **Add a frontmatter field:** Use **+ Add a field** under **Basics** to add fields such as `license`.

If a change would break the structure of the Markdown, it is not applied, and the reason appears below the field.

### Connect steps

Choose what comes after a step under **Next steps**.

- Use **+ Add a next step** to choose a step, or **End** if the flow ends there.
- With two or more next steps, you can enter a condition for each one.
- Nothing leads to a newly added step yet. Choose it under **Next steps** of an earlier step.

If a skill has no next steps at all, a **Connect from top to bottom** button appears above the diagram. It connects all the steps in the order they are written.

### Have the AI ask you first

Under **Ask the user**, write what the AI should confirm with you before going on, one per line. Say when to ask and what to ask, such as "If the amount cannot be read, the correct amount" or "Before recording, whether the claim may be recorded as it is". The diagram shows a card beside the step, so you can see at a glance where a person decides.

This is an instruction to the AI. It cannot force the AI to ask every time.

### Read the diagram

- **See the details:** Cards that leave something out have a **Details** button. Select it to see everything, or select **Open all** to open them all at once.
- **Spot problems:** Steps that nothing leads to, missing conditions, and so on are pointed out above the diagram and on the cards.
- **Look inside reference files:** Markdown files that a step refers to appear as cards beside it. Select the number of sections, such as `12 sections`, to list the headings, and select a heading to open the file there.
- **Zoom:** Use `Ctrl`+`+` and `Ctrl`+`-`, `Ctrl` and the mouse wheel, or pinch on a touchpad. `Ctrl`+`0` resets the zoom. On macOS, use `Cmd`+`+`, `Cmd`+`-`, and `Cmd`+`0`.

### Export the diagram

Select the **Export** button at the top right of the diagram, then choose what to include and the file format (PNG or SVG).

![The Export button at the top right of the diagram, and the menu it opens](images/export.png)

- **Full text** leaves nothing out of the steps. For the Markdown files they refer to, it shows the summary and headings.
- **Summary** hides the details, so the whole flow is easy to see. Cards with more to show are marked with "…".

Exported diagrams always use light colors. This one was saved with **Summary as PNG**.

![An example of a workflow diagram exported as PNG](images/diagram.png)

### Commands

You can also use the Command Palette.

| Command | What it does |
|---|---|
| `Skill: Create a New Skill` | Creates a folder with a SKILL.md, and opens the form and the diagram |
| `Skill: Open Workflow Diagram Preview` | Shows the diagram beside the editor |
| `Skill: Convert to Workflow with AI` | Copies a request that asks your AI to rewrite the skill |
| `Skill: Export Workflow Diagram` | Saves the diagram as a PNG or SVG file |

## Notation

You do not need to learn the notation to use the form. Refer to it when you write the Markdown yourself or read a skill that someone else wrote.

| In Markdown | In the diagram |
|---|---|
| Frontmatter (`name`, `description`, and so on) | **Basics** at the top |
| `#` heading | The title of the diagram |
| `##` heading | A step card |
| `###` heading | A small card inside the step card |
| `[Step name](#step-name)` below `Next:` | A line to the next step |
| `condition → [Step name](#step-name)` | A line with a condition |
| `[End](#end)` | A line to **End** |
| A bulleted list below `Ask the user:` | An **Ask the user** card beside the step |
| `Read:` followed by a link to a file | A card for the file, beside the step |
| `## Overview` | Prerequisites, shown before the flow |
| `## Notes`, `## Examples`, `## References` | Notes, examples, and a list of files, shown after the flow |

For example, this is the skill built in the GIF under [Edit steps](#edit-steps).

```markdown
---
name: expense-approval
description: Check expense claims and record them in the ledger. Use when asked to process an expense claim.
---

# Process an expense claim

## Read the claim

Extract the amount, the claimant, and the purpose.

Next:

- [Check the claim](#check-the-claim)

## Check the claim

Compare the claim with the company rules.

Next:

- Under $1,000 → [Record the claim](#record-the-claim)
- $1,000 or more → [Request approval](#request-approval)

## Request approval

Ask the manager to approve the claim.

Next:

- [Record the claim](#record-the-claim)

## Record the claim

Record the claim in the ledger and tell the claimant that it is done.

Next:

- [End](#end)
```

Only the links you write become lines. Putting steps in order does not connect them.

See [SPEC.md](SPEC.md) for the full rules.

## Turn an existing skill into a diagram

When you open a skill that does not say how its steps connect, two buttons appear above the diagram.

- **Connect from top to bottom** is for a skill that simply runs in order. One click connects all the steps.
- **Convert with AI** is for a skill that branches or goes back. The AI tool you use rewrites the skill for you.

If the skill has no `##` headings, only **Convert with AI** appears.

The buttons above the diagram go away once the steps are connected. **Convert with AI** is always at the top of the sidebar, too. Expand it to use it on any skill you have open.

To use **Convert with AI**:

1. Select the button. The first time, choose where to add the skill that tells the AI how to convert. For Claude Code, choose **This project** or **All projects**.
2. A request for the AI is copied. Paste it into your AI tool and send it.
3. If the AI asks you about something the original does not say, such as where the flow goes back to, answer it.

A short skill takes a few minutes. A long one can take more than ten.

The original file is not changed. Unless you say otherwise, the rewritten skill goes in a `workflow` folder next to the original folder.

If a skill is mainly knowledge or rules with no order, a diagram does not suit it. The AI explains why instead of rewriting it.

An AI may change the meaning or drop a short phrase, such as "do not guess", so always compare the result with the original before you use it.

<details>
<summary>Check the result with a script</summary>

If you have Node.js, the AI also runs a check script. You can use the script by itself, too. This example is for a skill added to **This project**.

```sh
node .claude/skills/convert-skill-to-workflow/scripts/check.cjs SKILL.md --original original-SKILL.md --svg flow.svg
```

It prints the flow and any problems with the notation. With `--original`, it also lists code and links that are missing from the rewritten file. The exit code is 1 if there are errors or warnings.

</details>

## Yellow squiggles under links

VS Code may show the warning `File '#…' not found` for links to headings in a SKILL.md, because it mistakes the headings for file names. This does not affect the diagram.

To hide the warnings, add this to `.vscode/settings.json`. VS Code's own checks and completions for skills will then no longer work.

```json
{
  "files.associations": {
    "SKILL.md": "markdown"
  }
}
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to build and test. Report bugs and request features in [Issues](https://github.com/forestnoon/skill-workflow-editor/issues).

## License

[MIT License](LICENSE)
