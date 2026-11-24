# HTML → PPTX 変換

## 既存構成と統合範囲

調査日: 2026-11-17。

| 項目 | 調査結果 |
| --- | --- |
| 言語・アプリ | TypeScript / React 18 / Vite 6 / Tailwind CSS 4。`frontend/` にWebアプリを置く。 |
| パッケージ管理 | ルートのnpm workspaceと `package-lock.json`。`pnpm-workspace.yaml` も存在する。既存アプリの依存は変更しない。 |
| スライド原稿 | `frontend/docs/スライド.md`。Marp frontmatter、`---` による改ページ、`../画面遷移図/` の相対画像を使用。生成済みのプレゼンHTMLとMarp実行依存は追跡されていない。 |
| 既存HTML生成 | `frontend/scripts/md_to_pdf/build_html.mjs` がmarkedでMarkdown群をA4文書HTMLへ変換する。`.cover` / `.toc` / `.doc`、CSS改ページ、日本語フォントを使用し、`run.sh` がmacOS ChromeでPDF化する。スライド用HTML生成とは別の処理。 |
| エクスポートUI | アプリ内にスライド作成・PPTXエクスポートUIは存在しない。CLIを追加し、既存UIに無関係な機能を組み込まない。 |
| 既存エージェント設定 | `.claude/skills/md-to-pdf` と `concrete-writing`。リポジトリ内に `AGENTS.md` / `CLAUDE.md` / Codex Skillはなかった。 |

変換処理はルートの `scripts/html_to_pptx.py` を共通の入口にする。HTMLファイルを入力にし、既存のMarkdown原稿・PDF生成処理・Reactアプリを変更しない。

## 変換エンジンの選定とライセンス

| 候補 | 固定した調査対象 | 判断 |
| --- | --- | --- |
| [Hasasasa/html-to-editable-pptx](https://github.com/Hasasasa/html-to-editable-pptx/tree/17c1dbb76e958543dc2741a7d50ca374354f33b7) | `17c1dbb76e958543dc2741a7d50ca374354f33b7`、MIT | 採用。PlaywrightでDOMを測定し、python-pptxでテキスト・基本図形を組み立てる。複雑な装飾だけを画像化でき、外部のBrowserContextを渡す測定APIに既存のローカル通信制御を統合できる。 |
| [GX-Alex/html2pptx](https://github.com/GX-Alex/html2pptx/tree/1887e4b0997e9a2fc1f314336daa6172f46e4a37) | `1887e4b0997e9a2fc1f314336daa6172f46e4a37`、MIT | 比較のみ。SVGをPowerPointの図形にする実装があるが、Node.js・独自CDP接続、1280×720と特定のdeck/slide形式への依存があり、このプロジェクトへの導入負担が大きい。 |

Hasasasaの測定・分類・組み立てに必要なスクリプトだけを `vendor/html-to-editable-pptx/` に固定して同梱する。変換エンジンをゼロから再実装せず、プロジェクト側のラッパーでページ抽出、任意サイズ、日本語環境、SVG原本の保持、リソース制限、警告を補う。上流の `convert.py` はGoogle Fonts取得処理を持つため直接実行しない。上流全体のSkillも読み込ませない。

商用利用を許容するMITライセンスの著作権表示と許諾文は同梱の `LICENSE` で保持する。上流の機能一覧は[対応CSS](https://github.com/Hasasasa/html-to-editable-pptx/blob/17c1dbb76e958543dc2741a7d50ca374354f33b7/references/supported-css.md)、[測定処理](https://github.com/Hasasasa/html-to-editable-pptx/blob/17c1dbb76e958543dc2741a7d50ca374354f33b7/scripts/measure.py)、[組み立て処理](https://github.com/Hasasasa/html-to-editable-pptx/blob/17c1dbb76e958543dc2741a7d50ca374354f33b7/scripts/assemble.py)で確認した。これは上流の対応内容であり、未検証の見た目を保証するものではない。

ライセンスの根拠は [HasasasaのLICENSE](https://github.com/Hasasasa/html-to-editable-pptx/blob/17c1dbb76e958543dc2741a7d50ca374354f33b7/LICENSE)、[GX-AlexのLICENSE](https://github.com/GX-Alex/html2pptx/blob/1887e4b0997e9a2fc1f314336daa6172f46e4a37/LICENSE)。入力に含める画像・フォント・文章の使用権は変換ライブラリのライセンスとは別に確認する。

Python依存は推移依存も含めて `requirements-pptx.txt` で固定する。以下は導入した各配布パッケージのライセンスメタデータで確認した一覧。ライセンス文面は各パッケージの `.dist-info` 配下に同梱される。

| 依存 | 固定バージョン | 用途 | ライセンス |
| --- | --- | --- | --- |
| python-pptx | 1.0.2 | PPTX生成・読込 | MIT |
| playwright | 1.65.2 | Chromiumによる測定・描画 | Apache-2.0 |
| fonttools | 4.68.0 | フォント情報の処理 | MIT |
| Pillow | 13.0.0 | 画像の処理 | MIT-CMU |
| lxml | 6.1.3 | OOXML処理 | BSD-3-Clause |
| greenlet | 3.5.6 | Playwrightの推移依存 | MIT AND PSF-2.0 |
| typing_extensions | 4.16.0 | python-pptxの推移依存 | PSF-2.0 |
| XlsxWriter | 3.3.1 | python-pptxの推移依存 | BSD-2-Clause |

同梱コードのコメント・docstring（埋め込みJavaScript/CSS内のコメントを含む）は日本語化している。処理・実行時文字列は変更せず、プロジェクト固有の動作補正は `scripts/pptx_engine.py` に集約する。上流の著作権表示・MIT許諾文は原文を保持する。

固定コミットとSHA-256は `vendor/html-to-editable-pptx/SOURCE.json` に記録する。`upstream_files` は上流原本、`files` は同梱した日本語版のハッシュで、`modifications` に翻訳内容を記す。ChromiumはPlaywrightの固定バージョンに対応するビルドを導入し、ブラウザ同梱のライセンスを保持する。

## 導入と実行

Python 3.11以上とPlaywright Chromiumを使用する。導入はルート [README](../README.md) の手順に従う。Python依存は `requirements-pptx.txt` に固定し、アプリ用npm依存から独立させている。

```bash
.venv/bin/python scripts/html_to_pptx.py slides.html --output slides.pptx --mode editable
.venv/bin/python scripts/html_to_pptx.py slides.html --output slides-visual.pptx --mode visual
```

`--mode` を省略すると `editable`。入力ファイルは変更しない。変換に使用する一時ファイルは処理終了時に削除する。警告があっても方式を切り替えない。

| オプション | 用途 |
| --- | --- |
| `--output PATH` | 出力PPTXのパス（必須）。既存ファイルは成功時に置き換える。 |
| `--mode editable\|visual` | テキスト・図形を編集可能にする方式、または1ページ1画像の方式。 |
| `--selector CSS` | ページを表す要素を明示する。例: `--selector '.slide'`。 |
| `--width PX --height PX` | スライド寸法をCSS pxで指定する。必ず両方指定する。通常はHTMLの寸法から推定する。 |
| `--asset-root DIR` | 読み込みを許可するローカル素材のルート。既定は入力HTMLの親ディレクトリ。 |
| `--allow-scripts` | HTMLのJavaScriptを有効にする。信頼できる入力で必要な場合のみ使用する。 |
| `--allow-network ORIGIN` | 許可する通信先originを指定する。複数回指定可能。例: `https://fonts.googleapis.com`。 |
| `--browser-executable PATH` | Playwrightのダウンロード済みChromium以外のブラウザ実行ファイルを指定する。互換性は個別に確認する。 |
| `--report PATH` | 変換結果・警告をJSONで保存する。 |
| `--timeout SECONDS` | ブラウザ操作のタイムアウト秒数。既定は30。 |

アプリケーションから呼ぶ場合も同じCLIをサブプロセスで実行できる。入力・出力パスを引数配列で渡し、終了コードと警告を確認する。Pythonからは `scripts.html_to_pptx.convert_html(input_path, output_path, mode="editable")` を利用でき、戻り値に変換結果・警告を含む。組み立てエンジンがプロセス内の設定を共有するため、同時変換は別のワーカープロセスで行う。

## ページ形式と既存原稿

`data-pptx-slide`、`.slide`、Marp、Reveal.jsのページ、および既存のA4文書用 `.cover` / `.toc` / `section.doc` を自動検出する。該当する要素がなければ `body` を1ページとして扱い、寸法の既定値は1280×720。自動検出が目的と異なる場合は `--selector` を指定する。同じPPTX内でサイズが異なるページは、サイズ未指定の場合エラーにする。共通の `--width` / `--height` を明示して統一するか、出力を分ける。

`frontend/docs/スライド.md` はHTMLではないため、MarpのHTMLエクスポートで先にHTMLを生成する。相対画像の位置を保つため、HTMLは元原稿の隣に保存するとよい。既存の `md-to-pdf` を実行してもMarpスライドHTMLにはならない。Marpが未導入の場合は、Node.js環境で次の固定バージョンを使える（初回はnpmレジストリへ接続する）。

```bash
npx --yes @marp-team/marp-cli@4.5.1 frontend/docs/スライド.md --html --output frontend/docs/スライド.html
.venv/bin/python scripts/html_to_pptx.py frontend/docs/スライド.html \
  --output frontend/docs/スライド.pptx --asset-root frontend --mode editable
```

上の `--asset-root frontend` は `frontend/画面遷移図/` にある相対画像を許可する。HTMLを別の場所に置いた場合は相対URLの解決先も変わるため、素材を含めて配置する。

## 編集できる要素と制約

| HTMLの要素 | `editable` での扱い |
| --- | --- |
| 通常のテキスト | PowerPointのテキストとして配置する。色・サイズ・太字・配置などは可能な範囲で反映する。 |
| 基本的な矩形・円・線 | PowerPointの図形として配置する。CSSすべての表現やレイアウトを再現するものではない。 |
| HTMLの表 | セル単位のテキスト・罫線・画像を配置する。PowerPointの表オブジェクトには変換しない。 |
| PNG/JPEGなどの画像 | 画像オブジェクトとして埋め込む。画像内の文字や部品は編集できない。 |
| SVG | 自立したインラインSVGはSVG原本とPNG代替画像を埋め込む。外部参照や `foreignObject` がある場合は警告してそのSVGだけをPNG化する。SVG対応PowerPointでも内部の部品は個別編集できない。 |
| 複雑なCSS装飾 | 対応できる装飾だけ画像化する場合がある。警告を確認する。すべてのCSSの対応や損失の自動検出は保証しない。 |

`visual` はChromiumで描画した各ページを画像化して配置する。ページ内の文字と図形は編集できない。SVGもスライド画像に統合される。

日本語文字列はUnicodeテキストとして保存するが、フォントの埋め込みは行わない。変換マシンとPowerPoint閲覧マシンの両方に使用フォントが必要で、フォント置換により折り返しや行高が変わることがある。文字列がPPTX内に残ることと、日本語グリフが同じ見た目で表示されることは別に検証する。

アニメーション、インタラクティブな操作、ブラウザ固有の合成・フィルター、複雑な重なり順は完全には保持できない。PPTXを開いたときの見た目はPowerPointのバージョンにも依存する。変換後にページ数・日本語テキスト・画像・主要な位置を確認する。

## ローカル処理とリソース制御

HTMLは一時的なローカルHTTP経由でChromiumに読み込ませる。標準でHTMLのJavaScriptを無効にし、外部通信を禁止する。素材は `--asset-root` の範囲だけを許可する。ソースHTMLの書き換えや外部サーバーへの送信は不要。

必要な外部CSS・フォント・画像はローカルに配置するのが基本。外部リソースを明示的に許可する場合は、通信先originと読み込みの目的を確認して `--allow-network` を指定する。Google FontsなどでCSSとフォント実体のoriginが異なる場合は、それぞれ必要になる。許可した通信先には通常のリクエスト情報が送られる。

`--allow-scripts` は信頼できるHTMLの動的生成が不可欠な場合だけ使う。ネットワーク制限はOSの隔離機能ではない。信頼できないHTMLは別ユーザーやコンテナなど適切に隔離した環境で処理する。

導入時にはPyPI（Pythonパッケージ）とPlaywrightのブラウザ配布先（Chromium）へ接続する。実行時の変換に有料APIやリモート変換サービスは使わない。

測定用JavaScriptはPlaywright側で実行し、入力HTMLのスクリプトは標準のCSPで遮断する。上流モジュールの読み込みにより空のフォントキャッシュディレクトリ（Unixでは `~/.cache/html-to-pptx/fonts`、`XDG_CACHE_HOME` 指定時はその配下）が作られるが、フォント取得・インストール・HTML保存は行わない。

## 検証とエラー対応

```bash
.venv/bin/python -m unittest discover -s tests -p 'test_html_to_pptx.py'
```

`python-pptx` でPPTXを再読込し、ページ数、編集可能なテキストフレーム、日本語文字列、基本図形の種類と位置、画像とSVGを検証する。CLIの入力エラーと未対応CSSの警告も確認する。

2026-11-17、macOS arm64 / Python 3.12.16 / Playwright Chromium 159で22テストが成功した。単一・複数・非表示ページ、日本語の文字と書式、矩形・円・線・配置、SVGの原本と内部グラデーション、表内画像とセル位置、装飾の部分画像化、visual、4:3、入力不変、失敗時の出力保全、一時ファイル削除、DOM描画順、JSの遮断と許可、外部通信遮断、asset-rootとsymlink制限を確認した。両Skillのfrontmatter検証とSkill経由の独立変換検証も成功した。

既存の `frontend/docs/スライド.md` をMarp CLI 4.5.1でHTML化し、両モードで10ページへ変換した。編集可能PPTXには元HTMLの全965文字（空白を除く）と画像6枚が残ることを確認した。5〜9ページは元HTMLから既に高さ720pxを超えており、変換時にもoverflowを警告する。原稿の分割・画像や文字の縮小による修正が必要で、変換器は自動で内容を書き換えたりページを増やしたりしない。Marpの正規化前後で主要要素のブラウザ上の座標に2pxを超える差がないことを確認したが、PPTX描画後の比較ではない。

既存Reactアプリの `npm run build` も成功した。LibreOffice/sofficeは未導入だったため、PPTXを描画した画像との比較およびPowerPoint実機の編集操作は未検証。生成PPTX・JSONレポートはローカルの `artifacts/pptx/` に保存した（Git管理対象外）。

| 症状 | 確認・対応 |
| --- | --- |
| 入力が見つからない | 実行ディレクトリとHTMLパスを確認する。Markdownではなく生成済みHTMLを渡す。 |
| ブラウザが起動できない | Playwright Chromiumの導入とOS依存を確認する。必要なら `--browser-executable` を指定する。 |
| CSS・画像が欠落 | HTMLからの相対パス、`--asset-root` の範囲、ブロックされた外部リソースの警告を確認する。 |
| ページ数が合わない | `--selector` でページ要素を指定する。Revealの入れ子sectionなどを確認する。 |
| 未対応CSSの警告 | 対応する単純な装飾へ変える、該当箇所を画像素材にする、または編集不可を理解して `visual` を指定する。 |
| 日本語の見た目が違う | 変換環境・閲覧環境のフォントを確認する。フォントはPPTXへ埋め込まれない。 |

LibreOffice等のPPTXレンダラーが使える場合は、HTML画像とPPTXのレンダリング画像を比較する。利用できなければ見た目の比較は未検証として扱う。PPTXのXML検証だけで完全なレイアウト再現を保証しない。

## Skillの共有

Codexは `.agents/skills/html-to-pptx/SKILL.md`、Claude Codeは `.claude/skills/html-to-pptx/SKILL.md` から同じSkillを読む。Claude側のファイルは正本への相対シンボリックリンクで、Gitはモード `120000` とリンク先を保存する。macOS/Linuxの通常のcloneで利用できる。WindowsではGitのsymlink対応（Developer Modeまたは権限と `core.symlinks=true`）が必要になる。リンクが通常テキストとして展開された環境では、正本からClaude側へコピーして使用し、正本を編集して同期する。

```text
Codex:       $html-to-pptx slides.html を編集可能なPowerPointに変換してください
Claude Code: /html-to-pptx slides.html を編集可能なPowerPointに変換してください
```

新しいSkillがまだ認識されていないセッションでは、リポジトリを開き直し、Skillファイルを明示して依頼できる。両方とも同じCLIを呼ぶ。
