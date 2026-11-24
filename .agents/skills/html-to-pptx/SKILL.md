---
name: html-to-pptx
description: Convert HTML/CSS slide presentations into editable PowerPoint PPTX files. Use when exporting HTML or browser-based slides to PowerPoint, or when asked 「このHTMLスライドをPPTXに変換して」. Supports an explicit visual mode for image-based slides.
---

# HTML → PowerPoint

HTMLスライドを、このリポジトリの共通変換CLIで `.pptx` に変換する。標準はテキストと基本図形の編集可能性を優先する `editable`。処理・設定は `scripts/html_to_pptx.py` に集約されており、Skill内に別の変換器を作らない。

## 入力と出力

リポジトリのルート（`scripts/html_to_pptx.py` があるディレクトリ）で実行する。ユーザー指定のローカルHTMLの存在を確認し、相対参照するCSS・画像・フォントも確認する。出力先が未指定なら入力と同じディレクトリの同名 `.pptx` を使い、既存成果物と衝突するなら別名を選ぶ。入力HTMLを変換の都合で書き換えない。依存が未導入ならREADMEのPython仮想環境の導入手順を実行する。

Markdownだけが指定された場合、まず既存の作成手段でHTMLを生成する。このリポジトリの `frontend/docs/スライド.md` はMarp形式で、既存の `md-to-pdf` はA4文書用である。詳細はルートから `docs/html-to-pptx.md` を読む。

## 変換

通常の依頼・「編集可能なPowerPoint」には次を実行する。

```bash
.venv/bin/python scripts/html_to_pptx.py "path/to/slides.html" --output "path/to/slides.pptx" --mode editable
```

見た目優先と明示された場合は、文字・図形がスライド画像に統合されPowerPointで編集できなくなることを伝え、次を実行する。

```bash
.venv/bin/python scripts/html_to_pptx.py "path/to/slides.html" --output "path/to/slides.pptx" --mode visual
```

`editable` で失敗したり警告が出たりしても、黙って `visual` へ切り替えない。導入方法、追加オプションは `docs/html-to-pptx.md` と `.venv/bin/python scripts/html_to_pptx.py --help` を参照する。

ページ認識が違う場合は `--selector '.slide'` などで指定する。`../` の画像を使う場合は必要な共通親だけを `--asset-root` に指定する。JavaScriptは標準で無効、外部通信も標準で禁止される。`--allow-scripts` は信頼できるHTMLで必要な場合だけ使い、`--allow-network https://example.com` は必要な通信先・目的を確認して指定する。信頼できないHTMLのために制限を解除しない。`--report result.json` で検証に使う結果・警告を保存できる。

## 検証と報告

CLIの終了コードと警告を確認し、出力ファイルの存在を確認する。仮想環境の `python-pptx` で開き、ページ数と主要な日本語テキスト、`editable` のテキストがテキストフレームに入っていることを確認する。画像・SVGの存在と配置も対象に含める。必要に応じて `.venv/bin/python -m unittest discover -s tests -p 'test_html_to_pptx.py'` で回帰確認する。

PowerPointやLibreOfficeのレンダリング環境があればHTMLと比較する。レンダリングしていなければ見た目は未検証と報告し、XML内にテキストがあることだけで完全な再現を保証しない。

生成物のパス、方式、スライド数、編集できる要素、警告・未検証箇所を簡潔に報告する。複雑なCSS、フォント置換、SVG内の部品編集などの制限は `docs/html-to-pptx.md` を参照する。

## エラー対応

入力やローカル画像の不足はパスを修正し、依存やブラウザの不足はREADMEの導入手順に従う。CLIが示した原因を確認してから再実行する。未対応CSSには警告を報告し、元HTMLを保ったうえで対応可能な装飾へ直す案、または明示的な `visual` 利用を提案する。ネットワークやJavaScriptが必要なら、通信先・目的と必要性を説明してユーザーの意図を確認する。
