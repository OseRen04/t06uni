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
