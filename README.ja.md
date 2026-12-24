# Skill Workflow Editor

[English](README.md)

SKILL.mdをフォームで組み立て、誰でも読めるワークフロー図として表示するVS Code拡張機能（プレビュー版）。

![VS CodeでSkillを開いた画面。左にフォーム、右にワークフロー図が並ぶ](images/editor.png)

AIに任せる業務の手順書（Skill）は、作り込まれているほど、使う人には中身が分かりにくい。流れを図にして、導入する前に何をするSkillかを把握できるようにし、読みやすいSkillを作りやすくする。業務の手順そのものを見直す材料にもなる。

記法は[SPEC.ja.md](SPEC.ja.md)に定める。正本は常にMarkdownで、図はそこから生成する。

ボタンや項目名、図の中の「Start」などの短い言葉は、いつも英語で表示する。使い方の説明とメッセージは、VS Codeの表示言語が日本語なら日本語に、それ以外なら英語になる。Skillの本文は、どの言語でも書ける。

## インストール

1. [Releases](https://github.com/forestnoon/skill-workflow-editor/releases)から、`.vsix`ファイルをダウンロードする。
2. VS Codeのコマンドパレットで「拡張機能: VSIX からのインストール...」を実行し、そのファイルを選ぶ。

## 使い方

### フォームで組み立てる

画面左端のSkillアイコンを押すと、サイドバーの「Skill Editor」に、Skillの構成と入力フォームが表示される。SKILL.mdを開いていなければ、「Create a new skill」から始められる。

- 一覧の「+」で、前提条件（Prerequisites）やステップなどを加える。ステップは、選んでいるステップの次に加わる。
- ステップの下には、内容に書いたH3が並ぶ。押すと、内容の中のその場所へ移る。
- 「Basics」の「+ Add a field」で、`license`など、frontmatterのほかの項目を加える。
- frontmatterの内容は、図の先頭の「Basics」にすべて表示される。
- 一覧の項目か図のカードを選ぶと、その内容をフォームで編集できる。
- 図のカード右上の「Details」を押すと、カードを開いて中身をすべて表示する。図の右上の「Open all」では、まとめて開閉できる。
- 図は、`Ctrl`+`+`と`Ctrl`+`-`、タッチパッドでつまむ操作、`Ctrl`を押しながらのホイールで拡大・縮小できる。`Ctrl`+`0`か、図の上の「％」を押すと元の大きさに戻る（macOSでは、キーは`Cmd`を使う）。
- ステップから参照しているMarkdownの資料は、横に枝分かれしたカードになり、題名と概要が見える。`12 sections`のような見出しの数を押すと、見出しが並ぶ。見出しを押すと、資料のその場所を開く。
- カードかフォームの資料名を押すと、そのファイルをエディタで開く。
- 入力した内容はMarkdownと図に反映される。ファイルへの保存は「Save」ボタンで行う。

フォームが書き換えるのは、編集した項目だけである。ステップの名前を変えると、そのステップへのリンクも張り替える。反映するとMarkdownの構造が崩れる入力は、書き込まずに欄の下で理由を示す。

ステップ同士のつながりは、「Next steps」で決める。

- 決めるまでは、どこにもつながらない。図のカードには「Next step not decided」と表示される。
- 「+ Add a next step」で、次に進むステップを選ぶ。ここで終わるときは「End」を選ぶ。
- 進み先を2つ以上にすると、それぞれに条件を書く欄が出る。Markdownには`条件 → [行き先](#行き先)`と書かれる。
- 加えたばかりのステップは、どこからもつながっていない。前のステップの「Next steps」で選ぶ。

進み先が1つも書かれていないSkillでは、図の上に「Connect from top to bottom」ボタンが出る。押すと、書かれた順に進むリンクをMarkdownに書き加える。

### コマンド

コマンドパレットからは、次の操作ができる。

| コマンド | 内容 |
|---|---|
| `Skill: Create a New Skill` | フォルダーとSKILL.mdを作り、フォームと図を開く |
| `Skill: Open Workflow Diagram Preview` | 図を横に表示し、編集に合わせて更新する |
| `Skill: Export Workflow Diagram` | 図をPNGかSVGのファイルに保存する |

プレビューはSKILL.mdの右上のボタンから、書き出しは図の右上の「Export」ボタンとSkill Editorの上のアイコンからも実行できる。

![PNGで書き出したワークフロー図](images/diagram.png)

書き出すときは、載せる中身とファイルの形式を選ぶ。プレビューでのカードの開閉は影響しない。

- **Full text**（全文）：カードをすべて開き、ステップに書かれた内容を省かずに載せる。参照しているMarkdownの資料は、概要と見出しを載せる。
- **Summary**（省略）：流れをひと目で見渡せるよう、ステップの詳細を隠す。続きがあるカードには「…」が付く。

書き出す図は、エディタのテーマにかかわらず明るい配色になる。PNGは、通常は2倍の解像度になる。

## 既存のSkillを書き直す

この記法で書かれていないSkillは、開いても流れのある図にならない。[skills/convert-skill-to-workflow](skills/convert-skill-to-workflow/SKILL.md)は、既存のSkillをAIに書き直させるためのSkillである。

1. このリポジトリの`skills/convert-skill-to-workflow`フォルダーを、使っているAIツールのSkill置き場（Claude Codeなら`~/.claude/skills/`）にコピーする。
2. 「このSkillをワークフロー図にしたい」のように、対象のSKILL.mdを添えて頼む。

元のファイルは変えず、複製したほうを書き直す。知識や決まりごとが中心で順番のないSkillは、書き直さずに理由を伝える。AIが意味を変えていないとは限らないため、使う前に元の文章と見比べる。

書き直した結果は、図の形と文章の両方で確かめられる。Node.jsが入っていれば、AIが検査用のスクリプトも実行する。このスクリプトは単体でも使える。

```sh
node skills/convert-skill-to-workflow/scripts/check.cjs SKILL.md --original 元のSKILL.md --svg flow.svg
```

記法の問題と流れを表示し、`--original`を付けると、元のSkillから消えたコードとリンクも示す。エラーか警告があれば終了コードは1になる。

## ページ内リンクに黄色の波線が出る場合

VS CodeはSKILL.mdを専用の言語「skill」として扱い、`#見出し`へのリンクをファイル名とみなして「File '#…' not found」と警告することがある。図の表示には影響しない。

警告を消したい場合は、ワークスペースの`.vscode/settings.json`でSKILL.mdを通常のMarkdownとして扱う。ただし、VS CodeのSkill向けの検査や補完は使えなくなる。

```json
{
  "files.associations": {
    "SKILL.md": "markdown"
  }
}
```

## 開発

```sh
npm install
npm run build
npm test
npm run typecheck
```

`skills/convert-skill-to-workflow/scripts`の`check.cjs`と`THIRD_PARTY_NOTICES.txt`は、`npm run build`で作られるファイルである。フォルダーをコピーするだけで使えるように、コミットに含める。`src/core`か`src/cli`を変えたときは、ビルドし直したものを一緒にコミットする。

VS Codeでこのフォルダを開いてF5を押すと、拡張機能を読み込んだウィンドウが起動する。

## ライセンス

[MIT License](LICENSE)
