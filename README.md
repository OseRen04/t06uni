# コミットメッセージのルール

| 接頭辞 | 説明 |
| --- | --- |
| fix | バグの修正、Linter 修正などコードの修正があるコミット |
| feat | 新規機能などコードに追加があるコミット |
| hotfix | リリース後やシステム停止が起こる場合に緊急の変更を要するコミット |
| update | 既存のコードで問題ないが、修正を加えるコミット |
| upgrade | バージョンアップデート時のみ |
| docs | ドキュメント更新時のコミット |
| revert | 以前のコミットに戻す場合のコミット |
| build | ビルドやツール、CI/CD の変更を行う場合のコミット |
| chore | 上記の接頭辞に当てはまらないもの |

# ブランチ名のルール

作業ブランチには対応する Issue 番号を含め、`<接頭辞>/<Issue番号>-<作業内容>` の形式にします。



| 接頭辞 | 説明 | ブランチ名の例 |
| --- | --- | --- |
| fix | バグや Linter の指摘など、コードの不具合を修正する場合 | `fix/123-login-error` |
| feat | 新しい機能を追加する場合 | `feat/124-campus-search` |
| hotfix | リリース後の不具合やシステム停止に緊急対応する場合 | `hotfix/125-server-error` |
| update | 不具合ではない既存のコードを修正する場合 | `update/126-search-layout` |
| upgrade | ライブラリなどのバージョンを更新する場合 | `upgrade/127-vite-version` |
| docs | ドキュメントを更新する場合 | `docs/128-readme` |
| revert | 以前の変更を取り消す場合 | `revert/129-campus-search` |
| build | ビルド・ツール・CI/CD の設定を変更する場合 | `build/130-ci-config` |
| chore | 上記の接頭辞に当てはまらない作業を行う場合 | `chore/131-ignore-cache` |

# HTMLスライドをPowerPointへ変換する

共通CLIでローカルのHTML/CSSスライドを `.pptx` へ変換する。標準の `editable` は文字・基本図形をPowerPointの編集可能なオブジェクトにする。`visual` はスライド全体を画像にするため、文字・図形は編集できない。失敗時に方式を自動変更することはない。

Python 3.11以上を使用し、リポジトリのルートで導入する。既存のReactアプリ用npm依存とは独立している。

```bash
python3 --version
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-pptx.txt
.venv/bin/python -m playwright install chromium
```

LinuxでChromiumのOSライブラリが不足する場合は、環境管理者が `.venv/bin/python -m playwright install --with-deps chromium` を実行する。Windowsの仮想環境のPythonは `.venv\Scripts\python.exe` を使う。

```bash
.venv/bin/python scripts/html_to_pptx.py input.html --output output.pptx --mode editable
.venv/bin/python scripts/html_to_pptx.py input.html --output output-visual.pptx --mode visual
.venv/bin/python scripts/html_to_pptx.py input.html --output output.pptx --selector '.slide' --report output.json
```

Codexでは `$html-to-pptx slides.html を編集可能なPowerPointに変換してください`、Claude Codeでは `/html-to-pptx slides.html を編集可能なPowerPointに変換してください` と依頼する。両方のSkillは同じCLIを実行する。

HTMLのJavaScriptと外部通信は標準で無効。相対パスのCSS・画像は入力HTMLの親ディレクトリ内で読み込み、`../` の素材が必要な場合は `--asset-root` で許可する共通親を指定する。依存導入時はPyPIとPlaywrightのブラウザ配布先へ接続するが、変換に外部APIやHTMLアップロードは不要。

フォントは埋め込まないため、変換環境とPowerPoint側に必要な日本語フォントを用意する。複雑なCSSには警告と部分的な画像化・省略があり、完全な再現は保証しない。SVGはベクター画像として保持するが、内部の部品は個別編集できない。

リポジトリの調査結果、OSSの固定コミット・ライセンス、ページ判定、既存Marp原稿からの利用、テストと制限事項は [docs/html-to-pptx.md](docs/html-to-pptx.md) を参照。
