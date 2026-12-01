# Issue・PR 対応表

確認日 2026-11-29。対象は [hs-shimadai-sisuso-t06/t06-](https://github.com/hs-shimadai-sisuso-t06/t06-) の全状態。GitHub の本文とコメント、PR の変更ファイルとレビューを確認し、リモート `main` の `52b069d3` と照合した。

- Issue 53 件（Open 44 件、Closed 9 件）。
- Pull Request 24 件（Merged 14 件、Open 10 件）。

状態欄は確認時点の GitHub の記録。作業ツリーの基点は `9af46d78` のため、`52b069d3` にあるアプリ・設定を参照する記述にはリモート側の反映状況を示した。旧 `src/` 配置を変更する PR #43・#50〜#53 は、現行 `frontend/src/` の画面設計へ仕様を反映した。各設計書には確認した契約、設計案、チームで判断する項目を記載した。全体の依存関係は [API 全体設計](API設計.md) を参照する。

## Issue

| 項目 | GitHub の状態 | 確認内容 | 設計書 |
| --- | --- | --- | --- |
| [#2](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/2) 【フロント】ピン表示場所 | Open | 目的地を示すピンはフロアマップに表示。キャンパス図の経路と区別する。 | [地図・位置情報](../frontend/docs/地図・位置情報設計.md) |
| [#3](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/3) 【フロント】時間割画面の「授業を検索/登録する」ボタンを削除 | Open | 時間割上部の検索ボタンを削除し、空きセルからの検索導線を維持する。PR #53。 | [時間割・検索画面](../frontend/docs/時間割・検索画面設計.md) |
| [#4](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/4) 【フロント】「棟から探す」の教室一覧を階層ごとに表示する | Open | 選んだ棟の教室を階ごとにまとめ、見出しで開閉する。PR #52。 | [時間割・検索画面](../frontend/docs/時間割・検索画面設計.md) |
| [#5](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/5) 【フロント】棟選択後も教室番号・教室名で検索できるようにする | Open | 棟選択と検索語を別に持ち、教室名・番号で棟内検索する。PR #51。 | [時間割・検索画面](../frontend/docs/時間割・検索画面設計.md)・[教室・棟検索](../frontend/docs/教室・棟検索API通信設計書.md) |
| [#6](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/6) 【フロント】授業検索画面の「空きコマのみ」チェックボックスを削除 | Open | 一般検索では登録済みコマを除外し、切替を削除する。PR #50 と #21 の置き換え導線を照合。 | [時間割・検索画面](../frontend/docs/時間割・検索画面設計.md)・[授業検索](../frontend/docs/授業一覧検索API通信設計書.md) |
| [#7](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/7) frontendのテストを設計する | Open | 画面操作、API 通信、時間割、地図、オフラインのテストを設計。 | [フロントテスト](../frontend/docs/フロントエンドテスト設計.md) |
| [#8](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/8) 【フロント】フロアマップの表示方向について | Open | 入館した向きに合わせ、階ごとの表示方向と座標変換を定義する。 | [地図・位置情報](../frontend/docs/地図・位置情報設計.md) |
| [#9](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/9) 【フロント】キャンパスマップについて | Open | キャンパスマップ上部のボックス削除。PR #32 の仕様と #31 のマージを照合。 | [地図・位置情報](../frontend/docs/地図・位置情報設計.md) |
| [#10](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/10) 【フロント】　地図の操作について | Open | キャンパスマップをドラッグで移動。PR #33 の仕様と #31 のマージを照合。 | [地図・位置情報](../frontend/docs/地図・位置情報設計.md) |
| [#11](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/11) 【設計】未確定事項を決める(認証方式・本番環境・学期の呼び方など) | Open | 技術・学期名の根拠、認証と本番基盤の相違、予算、CSV 提供元、撮影範囲を記録。 | [API 全体](API設計.md)・[本番デプロイ](本番デプロイ設計.md) |
| [#12](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/12) 【バックエンド】server/ の雛形を作る(Hono + TypeScript・/healthz・Vite プロキシ) | Closed | PR #54 の Hono、ポート 8787、Vite プロキシ、ヘルスチェックを記載。 | [API 全体](API設計.md)・[疎通確認](../frontend/docs/疎通確認API通信設計書.md) |
| [#13](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/13) 【バックエンド】DB スキーマとマイグレーションを作る(PostgreSQL + Drizzle) | Open | D1 の設計・経緯と PR #54 の PostgreSQL スキーマを整理。PR #55。 | [DB](../backend/docs/データベース設計書.md)・[本番デプロイ](本番デプロイ設計.md) |
| [#14](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/14) 【バックエンド】初期データのシードスクリプトを作る(buildSeed() の移植) | Open | 既存フロントの移植、安定した ID、再投入と件数を整理。PR #62 と #54 の初期データを照合。 | [シード](../backend/docs/初期データシード設計書.md) |
| [#15](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/15) 【バックエンド】共通のエラー形式・入力チェック・型の共有 | Closed | 共通エラー、入力、ページング、OpenAPI からの型共有を記載。PR #40・#54。 | [API 共通](../backend/docs/API共通仕様設計書.md)・[OpenAPI](../backend/docs/openapi.yaml) |
| [#16](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/16) 【バックエンド】GET /terms・/buildings・/rooms | Open | 学期と現在値、棟の順序、棟別教室取得。PR #38・#54。 | [マスター API](../backend/docs/マスターデータAPI設計.md) |
| [#17](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/17) 【バックエンド】GET /catalog 授業一覧の検索 | Closed | クエリと全語一致、曜日・時限・ID 順、模擬授業の扱い。PR #35・#54。 | [catalog API](../backend/docs/catalog検索API設計.md) |
| [#18](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/18) 【バックエンド】GET /places 教室・棟の自由検索 | Closed | 棟と教室の自由検索、階順、利用者の講義、空結果。PR #39・#54。 | [places API](../backend/docs/api設計_places.md) |
| [#19](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/19) 【バックエンド】ログイン(/auth/login・/auth/logout・/me) | Open | ログイン・ログアウトと利用者取得、開発用識別子、本番の未決事項。 | [認証 API](../backend/docs/ログインAPI設計書.md)・[利用者 API](../backend/docs/利用者取得API設計書.md) |
| [#20](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/20) 【バックエンド】時間割の取得・登録・変更・削除(/me/timetable) | Closed | 時間割 CRUD、色、所有者、重複、開発リセットの API と確認ケース。PR #36・#54。 | [時間割 API](../backend/docs/時間割取得API設計書.md)・[API テスト](../backend/docs/APIテスト設計書.md) |
| [#21](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/21) 【バックエンド・フロント】埋まっているコマの置き換え登録(フィードバック No.5) | Open | 置き換え確認、競合時の通知と `replaced` を記載。一般検索での除外は #6 と照合。 | [登録 API](../backend/docs/時間割登録API設計書.md)・[時間割・検索画面](../frontend/docs/時間割・検索画面設計.md)・[講義登録](../frontend/docs/講義登録API通信設計書.md) |
| [#22](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/22) 【バックエンド・フロント】端末の時間割をアカウントに移す(/me/timetable/import) | Open | ログイン直後の端末時間割移行、スキップ、再試行、移行後の保持方針。 | [移行 API](../backend/docs/時間割移行API設計書.md)・[時間割取込](../frontend/docs/時間割取込API通信設計書.md) |
| [#23](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/23) 【フロント】API クライアントを作り useDatabase を API に差し替える | Open | API クライアント、画面との接続、エラー後の復帰、複数端末の確認。 | [フロント通信共通](../frontend/docs/フロントエンドAPI通信共通設計.md) |
| [#24](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/24) 【フロント】オフライン時に IndexedDB のキャッシュで表示する | Open | IndexedDB に最新取得を保存し、オフラインは読取のみ。ユーザー・学期の分離を設計。 | [フロント通信共通](../frontend/docs/フロントエンドAPI通信共通設計.md) |
| [#25](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/25) 【バックエンド・フロント】フロア案内 API(/rooms/{roomId}/guide)と FloorMap の差し替え | Open | 案内の段階、写真・座標、案内がない場合、教室の解決方法。 | [フロア案内 API](../backend/docs/フロア案内取得API設計書.md)・[フロア案内](../frontend/docs/フロア案内取得API通信設計書.md)・[地図・位置情報](../frontend/docs/地図・位置情報設計.md) |
| [#26](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/26) 【バックエンド】シラバス CSV の取り込みスクリプト | Open | CSV の列、行単位の検証、全件検証後の反映と既存時間割の保護。PR #41。 | [CSV 取込](../backend/docs/シラバスCSV取込設計.md) |
| [#27](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/27) 【バックエンド】API のテストと GitHub Actions | Open | API 正常・異常系テスト、隔離 DB、型検査と PR での実行。 | [API テスト](../backend/docs/APIテスト設計書.md)・[CI・開発運用](CI・開発運用設計.md) |
| [#28](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/28) 【インフラ】本番環境へのデプロイ | Open | Workers + D1 公開履歴、実装との差、フロント配信・CORS・認証・自動化の条件。 | [本番デプロイ](本番デプロイ設計.md) |
| [#29](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/29) 【設計】バックエンド開発のまとめ | Open | API 設計の索引、本番との違い、依存関係。PR #58 の個別仕様を参照。 | [API 全体](API設計.md) |
| [#30](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/30) 【フロント】フロアマップの操作方法 | Open | 建物内へ移る操作、階選択、案内未整備の扱い。PR #31。 | [地図・位置情報](../frontend/docs/地図・位置情報設計.md) |
| [#37](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/37) figmaで整理したUI修正するべき箇所 | Open | 場所優先表示、上部検索ボタン削除、「削除・編集」、前期・後期切替。 | [時間割・検索画面](../frontend/docs/時間割・検索画面設計.md) |
| [#44](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/44) 設計書のテンプレを作成する | Closed | バックエンドのテンプレートと、フロントのネットワーク境界・型の設計。 | [バックエンド用テンプレート](../backend/docs/api設計書テンプレ.md)・[フロント通信共通](../frontend/docs/フロントエンドAPI通信共通設計.md) |
| [#45](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/45) フロントエンドのCIを作成する | Open | フロントの PR 検査、ビルド・型検査・テスト・生成型照合。 | [CI・開発運用](CI・開発運用設計.md)・[フロントテスト](../frontend/docs/フロントエンドテスト設計.md) |
| [#46](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/46) バックエンドのCIを作成する | Open | バックエンドの PR 検査、PostgreSQL と型検査・結合テスト。 | [CI・開発運用](CI・開発運用設計.md)・[API テスト](../backend/docs/APIテスト設計書.md) |
| [#47](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/47) issueとPRのテンプレを作る | Closed | Issue・PR の記載項目。閉じた Issue と main のテンプレート実体の確認結果を記載。 | [CI・開発運用](CI・開発運用設計.md) |
| [#48](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/48) ブランチとコミットの命名規則を作成し, AIが認識できる形にする | Closed | README にある作業ブランチとコミット接頭辞を使用する。 | [README](../README.md)・[CI・開発運用](CI・開発運用設計.md) |
| [#49](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/49) PR内でAIを使えるようにする | Open | PR での AI レビューと競合整理の運用案。利用枠・権限の確認先を記載。 | [CI・開発運用](CI・開発運用設計.md) |
| [#56](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/56) フロントエンドのAPI通信設計書テンプレートを追加する | Closed | 画面操作・送信・応答・失敗・確認項目のテンプレート。PR #57。 | [フロント用テンプレート](../frontend/docs/API通信設計書テンプレート.md) |
| [#59](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/59) 【フロントエンド】 疎通確認（GET /healthz） | Open | Vite 経由で疎通と復帰を確認。PR #77。 | [疎通確認](../frontend/docs/疎通確認API通信設計書.md) |
| [#60](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/60) 【フロントエンド】 学期一覧の取得（GET /api/v1/terms） | Open | 一覧、`current`、初期学期、空と通信失敗の扱い。 | [学期一覧](../frontend/docs/学期一覧取得API通信設計書.md) |
| [#61](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/61) 【フロントエンド】 棟一覧の取得（GET /api/v1/buildings） | Open | 棟一覧の取得、地図への反映、選択肢とページング。 | [棟一覧](../frontend/docs/棟一覧取得API通信設計書.md) |
| [#63](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/63) [フロントエンド設計] 教室一覧の取得（GET /api/v1/rooms） | Open | 棟指定、階別表示、ページ追加、棟切替時の遅延応答。 | [教室一覧](../frontend/docs/教室一覧取得API通信設計書.md) |
| [#64](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/64) [フロントエンド設計] 教室への案内の取得（GET /api/v1/rooms/{roomId}/guide） | Open | 教室 ID の取得、案内の段階、404・通信失敗時の表示。 | [フロア案内](../frontend/docs/フロア案内取得API通信設計書.md) |
| [#65](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/65) [フロントエンド設計] 授業一覧の検索（GET /api/v1/catalog） | Open | 検索条件とページ送り、検索変更による結果初期化、空きコマ判定。 | [授業検索](../frontend/docs/授業一覧検索API通信設計書.md) |
| [#66](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/66) [フロントエンド設計] 教室・棟検索（GET /api/v1/places） | Open | 検索語と棟 ID の指定、階ごとの表示と利用講義。 | [教室・棟検索](../frontend/docs/教室・棟検索API通信設計書.md) |
| [#67](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/67) [フロントエンド設計] ログイン画面への遷移（GET /api/v1/auth/login） | Open | ログイン画面遷移、`redirectTo`、302 後の復帰と確認先。 | [ログイン](../frontend/docs/ログインAPI通信設計書.md) |
| [#68](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/68) [フロントエンド設計] ログアウト（POST /api/v1/auth/logout） | Open | ログアウトの 204、利用者状態解除、失敗時の扱い。 | [ログアウト](../frontend/docs/ログアウトAPI通信設計書.md) |
| [#69](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/69) [フロントエンド設計] ログイン中の利用者の取得（GET /api/v1/me） | Open | 認証状態の取得契機と 401 の表示。 | [利用者取得](../frontend/docs/ログイン利用者取得API通信設計書.md) |
| [#70](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/70) [フロントエンド設計] 時間割の取得（GET /api/v1/me/timetable） | Open | 初回取得・学期切替・時間割表示と通信失敗時の動作。 | [時間割取得](../frontend/docs/時間割取得API通信設計書.md) |
| [#71](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/71) [フロントエンド設計] 講義の登録（POST /api/v1/me/timetable/entries） | Open | カタログと自由入力、競合確認と置き換え、成功後の画面更新。 | [講義登録](../frontend/docs/講義登録API通信設計書.md) |
| [#72](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/72) [フロントエンド設計] 講義の変更（PATCH /api/v1/me/timetable/entries/{entryId}） | Open | 部分変更、入れ替え競合、対象なし、失敗時の復帰。 | [講義変更](../frontend/docs/講義変更API通信設計書.md) |
| [#73](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/73) [フロントエンド設計] 講義の削除（DELETE /api/v1/me/timetable/entries/{entryId}） | Open | 削除確認、204、再取得と削除失敗時の復帰。 | [講義削除](../frontend/docs/講義削除API通信設計書.md) |
| [#74](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/74) [フロントエンド設計] 端末の時間割の取り込み（POST /api/v1/me/timetable/import） | Open | 端末データの移行条件、スキップ、完了後の取得と表示。 | [時間割取込](../frontend/docs/時間割取込API通信設計書.md) |
| [#75](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/75) [フロントエンド設計] 時間割のデモ状態へのリセット（POST /api/v1/me/timetable/reset） | Open | 開発用リセットの確認、デモ時間割の反映、本番の非表示。PR #76。 | [時間割リセット](../frontend/docs/時間割リセットAPI通信設計書.md) |

## Pull Request

| 項目 | GitHub の状態 | 確認内容 | 設計書 |
| --- | --- | --- | --- |
| [#1](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/1) Organize frontend in an npm workspace and reserve backend directory | Merged | npm ワークスペース化と frontend の移設を確認。Copilot レビューを利用できなかった記録を #49 に反映。 | [CI・開発運用](CI・開発運用設計.md) |
| [#31](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/31) フロアマップの操作方法を追加しました | Merged | 「建物に入る」から階を切り替える変更。マージ結果のキャンパス・フロア差分を確認。 | [地図・位置情報](../frontend/docs/地図・位置情報設計.md) |
| [#32](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/32) キャンパスマップについて追加しました | Merged | 上部ボックス削除。#33・#34 と同一 head の変更が #31 経由で main にある。 | [地図・位置情報](../frontend/docs/地図・位置情報設計.md) |
| [#33](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/33) 地図の操作について追加しました | Merged | 地図ドラッグ。#32・#34 と同一 head の変更が #31 経由で main にある。 | [地図・位置情報](../frontend/docs/地図・位置情報設計.md) |
| [#34](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/34) ピンの表示場所を追加しました | Merged | ピンの表示位置。#32・#33 と同一 head の変更が #31 経由で main にある。 | [地図・位置情報](../frontend/docs/地図・位置情報設計.md) |
| [#35](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/35) 【バックエンド】GET /catalog 授業一覧の検索 | Merged | catalog 設計書を追加した差分。#17 と OpenAPI、実装を照合。 | [catalog API](../backend/docs/catalog検索API設計.md) |
| [#36](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/36) 時間割API設計書を追加 | Merged | 時間割取得・登録・変更・削除・リセットの設計書 5 本。#54 が示した契約との差を反映。 | [時間割 API](../backend/docs/時間割取得API設計書.md)・[登録 API](../backend/docs/時間割登録API設計書.md) |
| [#38](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/38) 【バックエンド】GET /terms・/buildings・/rooms | Merged | マスター取得 3 操作の設計書。#16 と OpenAPI、実装を照合。 | [マスター API](../backend/docs/マスターデータAPI設計.md) |
| [#39](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/39) GET /api/v1/places(教室・棟の自由検索)の API 設計書を追加 | Merged | places の棟絞り込み、階表示、エラーと検索条件。#18・#4・#5。 | [places API](../backend/docs/api設計_places.md) |
| [#40](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/40) 共通仕様設計書 | Merged | 共通仕様の追加。ページングや開発認証を #54 と照合。 | [API 共通](../backend/docs/API共通仕様設計書.md) |
| [#41](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/41) シラバス CSV の取り込みスクリプト | Merged | CSV 取込設計を追加。授業 ID の保持と DB 基盤への依存を整理。 | [CSV 取込](../backend/docs/シラバスCSV取込設計.md) |
| [#42](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/42) 全 API のリクエスト・レスポンスを OpenAPI 3.1(YAML)で定義 | Merged | OpenAPI 3.1 の 16 操作、入力・認証・エラー定義。仮のセッションと本番基盤の差を追跡。 | [OpenAPI](../backend/docs/openapi.yaml)・[API 全体](API設計.md) |
| [#43](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/43) figmaで整理したUI修正するべき箇所を追加しました | Open | Figma の修正項目と変更差分を確認。#37 の画面仕様として記載。 | [時間割・検索画面](../frontend/docs/時間割・検索画面設計.md) |
| [#50](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/50) 授業検索を登録可能なコマに限定 | Open | 登録済みコマの除外、切替の削除、模擬補完差分。#6 と #21 の導線を照合。 | [時間割・検索画面](../frontend/docs/時間割・検索画面設計.md)・[授業検索](../frontend/docs/授業一覧検索API通信設計書.md) |
| [#51](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/51) 棟の選択と教室検索の入力を分離 | Open | 選択棟と検索語を別状態で管理し、解除と該当なし表示を設計。 | [時間割・検索画面](../frontend/docs/時間割・検索画面設計.md)・[教室・棟検索](../frontend/docs/教室・棟検索API通信設計書.md) |
| [#52](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/52) 教室一覧を階ごとの開閉表示に変更 | Open | 棟内の教室を階ごとの開閉表示にする差分。#4 の画面と照合。 | [時間割・検索画面](../frontend/docs/時間割・検索画面設計.md)・[教室一覧](../frontend/docs/教室一覧取得API通信設計書.md) |
| [#53](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/53) 時間割上部の授業検索ボタンを削除 | Open | 時間割上部の授業検索ボタン削除。#3・#37 と照合。 | [時間割・検索画面](../frontend/docs/時間割・検索画面設計.md) |
| [#54](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/54) feat: backend/docs の API を Hono + PostgreSQL で実装 | Merged | main の Hono + PostgreSQL、14 操作、仮認証、OpenAPI を優先する判断を反映。 | [API 全体](API設計.md)・[API テスト](../backend/docs/APIテスト設計書.md)・[本番デプロイ](本番デプロイ設計.md) |
| [#55](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/55) DB スキーマとマイグレーションを作る(PostgreSQL + Drizzle) | Open | PR の D1 初期テーブル設計と PostgreSQL 版の相違を記載。#13。 | [DB](../backend/docs/データベース設計書.md)・[本番デプロイ](本番デプロイ設計.md) |
| [#57](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/57) フロントエンドのAPI通信設計書テンプレートを追加 | Merged | main のフロントテンプレートを反映し、Issue #56 の要件と照合。 | [フロント用テンプレート](../frontend/docs/API通信設計書テンプレート.md) |
| [#58](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/58) docs: 個別の設計書がない API の設計書を追加 | Open | 個別設計 5 本・6 操作と、座標・認証・移行後のデータの論点を反映。 | [API 全体](API設計.md)・[フロア案内 API](../backend/docs/フロア案内取得API設計書.md)・[認証 API](../backend/docs/ログインAPI設計書.md)・[利用者 API](../backend/docs/利用者取得API設計書.md)・[移行 API](../backend/docs/時間割移行API設計書.md)・[ヘルスチェック API](../backend/docs/ヘルスチェックAPI設計書.md) |
| [#62](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/62) 初期データシード設計書 | Open | シード設計提案を PR #54 のデータと照合し、件数の違いを明記。#14。 | [シード](../backend/docs/初期データシード設計書.md) |
| [#76](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/76) 時間割のデモ状態へのリセット（POST /api/v1/me/timetable/reset） | Open | 開発時の確認、成功応答の扱い、404、エラー後の復帰を照合。 | [時間割リセット](../frontend/docs/時間割リセットAPI通信設計書.md) |
| [#77](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/77) 疎通確認APIの通信設計書を追加 | Open | Vite プロキシ経由の疎通確認、停止時の失敗、再起動後の動作。#59。 | [疎通確認](../frontend/docs/疎通確認API通信設計書.md) |
