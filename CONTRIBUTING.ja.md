# 開発に参加する

[English](CONTRIBUTING.md)

## 準備

```sh
npm install
npm run build
```

VS Codeでこのフォルダーを開いて`F5`を押すと、開発中の拡張機能を読み込んだウィンドウが開きます。

## テスト

```sh
npm test
npm run typecheck
```

## ビルドで作られるファイル

`npm run build`を実行すると、`skills/convert-skill-to-workflow/scripts`に`check.cjs`と`THIRD_PARTY_NOTICES.txt`も作られます。フォルダーをコピーするだけでSkillを使えるように、この2つはリポジトリに含めています。

`src/core`か`src/cli`を変更したときは、ビルドし直して、この2つのファイルも一緒にコミットしてください。
