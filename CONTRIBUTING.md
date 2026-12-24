# Contributing

[日本語](CONTRIBUTING.ja.md)

## Set up

```sh
npm install
npm run build
```

Open this folder in VS Code and press `F5` to start a window with the extension loaded.

## Test

```sh
npm test
npm run typecheck
```

## Generated files

`npm run build` also generates `check.cjs` and `THIRD_PARTY_NOTICES.txt` in `skills/convert-skill-to-workflow/scripts`. They are committed so that the skill works by copying its folder.

When you change `src/core` or `src/cli`, commit the rebuilt files as well.
