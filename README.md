# Skill Workflow Editor

[日本語](README.ja.md)

Build SKILL.md files with a form, and see them as workflow diagrams that anyone can read. A VS Code extension (preview).

![A skill open in VS Code, with the form on the left and the workflow diagram on the right](images/editor.png)

The more elaborate a skill is, the harder it is for the people who use it to know what it does. This extension draws its flow, so you can understand a skill before you adopt it and write skills that others can follow. The diagram is also a good starting point for rethinking the process itself.

- **Your Markdown stays the source.** The diagram is generated from it, and the form changes only the part you edit.
- **No custom syntax.** A step is a heading, and a line is an ordinary link. The notation is described in [SPEC.md](SPEC.md).

Buttons and labels are always in English. Hints and messages are in Japanese when VS Code is set to Japanese, and in English otherwise. Skills can be written in any language.

## Install

1. Download the `.vsix` file from [Releases](https://github.com/forestnoon/skill-workflow-editor/releases).
2. In VS Code, run `Extensions: Install from VSIX...` from the Command Palette and choose the file.

## Usage

### Build a skill with the form

Select the workflow icon in the Activity Bar to open the Skill Editor, which shows the structure of the skill and a form. If no SKILL.md is open, start with **Create a new skill**.

- Select **+** in the outline to add prerequisites, steps, and so on. A new step goes after the selected one.
- The H3 headings in a step are listed below it. Select one to jump to it in the content.
- Under **Basics**, use **+ Add a field** to add other frontmatter fields, such as `license`. The diagram shows all of them at the top.
- Select an item in the outline or a card in the diagram to edit it in the form.
- Select **Details** on a card to open it and see everything in it. **Open all** opens every card at once.
- Zoom with `Ctrl`+`+` and `Ctrl`+`-`, by pinching on a touchpad, or with `Ctrl` and the mouse wheel. `Ctrl`+`0` or the percentage above the diagram resets the zoom. On macOS, use `Cmd` for the keys.
- Markdown files that a step refers to appear as cards beside it, with their title and summary. Select the number of sections, such as `12 sections`, to list the headings, and select a heading to open the file there.
- Select a file name on a card or in the form to open that file in the editor.
- Your changes appear in the Markdown and the diagram right away. Select **Save** to write them to the file.

Renaming a step also updates the links to it. If a change would break the structure of the Markdown, it is not applied, and the reason appears below the field.

Use **Next steps** to connect steps.

- Until you choose a next step, the step leads nowhere, and its card says "Next step not decided".
- Use **+ Add a next step** to choose what comes next. Choose **End** if the flow ends there.
- With two or more next steps, each one gets a field for its condition. The Markdown becomes `condition → [Target](#target)`.
- Nothing leads to a newly added step yet. Choose it under **Next steps** of an earlier step.

If a skill has no next steps at all, a **Connect from top to bottom** button appears above the diagram. It adds links that follow the order of the steps.

### Commands

| Command | What it does |
|---|---|
| `Skill: Create a New Skill` | Creates a folder with a SKILL.md, and opens the form and the diagram |
| `Skill: Open Workflow Diagram Preview` | Shows the diagram to the side and updates it as you edit |
| `Skill: Export Workflow Diagram` | Saves the diagram as a PNG or SVG file |

You can also open the preview with the button at the top right of a SKILL.md, and export with the **Export** button above the diagram or the icon above the Skill Editor.

### Export the diagram

![A workflow diagram exported as PNG](images/diagram.png)

Choose what to include and the file format. Which cards are open in the preview makes no difference.

- **Full text** opens every card and leaves nothing out of the steps. For the Markdown files they refer to, it shows the summary and headings.
- **Summary** hides the details, so the flow is visible at a glance. Cards with more to show are marked with "…".

Exported diagrams always use light colors. PNG files normally have twice the resolution.

## Convert an existing skill

A skill that does not use this notation will not show a useful flow. [skills/convert-skill-to-workflow](skills/convert-skill-to-workflow/SKILL.md) is a skill that has an AI rewrite it for you. Its instructions are written in Japanese.

1. Copy the `skills/convert-skill-to-workflow` folder from this repository to where your AI tool keeps its skills (`~/.claude/skills/` for Claude Code).
2. Give the AI your SKILL.md and ask for something like "Turn this skill into a workflow diagram".

It rewrites a copy and leaves the original as it is. If a skill is mainly knowledge or rules with no order, it explains why instead of rewriting it. An AI may change the meaning, so compare the result with the original before you use it.

If you have Node.js, the AI also runs a check script. You can use the script by itself, too.

```sh
node skills/convert-skill-to-workflow/scripts/check.cjs SKILL.md --original original-SKILL.md --svg flow.svg
```

It prints the flow and any problems with the notation. With `--original`, it also lists code and links that are missing from the rewritten file. The exit code is 1 if there are errors or warnings.

## Yellow squiggles under in-page links

VS Code treats SKILL.md as a language of its own, "skill", and may mistake links to headings for file names and warn that `File '#…' not found`. This does not affect the diagram.

To hide the warnings, treat SKILL.md as ordinary Markdown in `.vscode/settings.json`. VS Code's own checks and completions for skills will then no longer work.

```json
{
  "files.associations": {
    "SKILL.md": "markdown"
  }
}
```

## Development

```sh
npm install
npm run build
npm test
npm run typecheck
```

Open this folder in VS Code and press F5 to start a window with the extension loaded.

`npm run build` also generates `check.cjs` and `THIRD_PARTY_NOTICES.txt` in `skills/convert-skill-to-workflow/scripts`. They are committed so that the skill works by copying its folder. When you change `src/core` or `src/cli`, commit the rebuilt files as well.

## License

[MIT License](LICENSE)
