# キャンパス授業ナビ API 全体設計

確認日 2026-11-29。設計の根拠は [Issue #11](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/11)、[Issue #29](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/29)、[PR #42](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/42)、[PR #54](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/54)、[PR #58](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/58)。全件の確認結果は[Issue・PR対応表](Issue・PR対応表.md)を参照する。

## 目的と責務

時間割を利用者のアカウントに保存し、複数の端末で参照する。授業データは CSV で更新でき、フロア案内は教室単位で追加できるようにする。フロントエンドは画面状態、入力の補助、オフライン時の表示を担当する。API は共通データの検索と時間割の所有者確認、入力検証、更新の競合処理を担当する。

| 範囲 | 使用する設計書 |
| --- | --- |
| リクエストとレスポンス | [OpenAPI](../backend/docs/openapi.yaml)・[API共通仕様](../backend/docs/API共通仕様設計書.md) |
| 公開 API | [ヘルスチェック](../backend/docs/ヘルスチェックAPI設計書.md)・[学期・棟・教室](../backend/docs/マスターデータAPI設計.md)・[授業検索](../backend/docs/catalog検索API設計.md)・[教室・棟検索](../backend/docs/api設計_places.md)・[フロア案内](../backend/docs/フロア案内取得API設計書.md) |
| 利用者 | [ログイン・ログアウト](../backend/docs/ログインAPI設計書.md)・[利用者情報](../backend/docs/利用者取得API設計書.md) |
| 時間割 | [取得](../backend/docs/時間割取得API設計書.md)・[登録と置き換え](../backend/docs/時間割登録API設計書.md)・[変更](../backend/docs/時間割変更API設計書.md)・[削除](../backend/docs/時間割削除API設計書.md)・[端末からの移行](../backend/docs/時間割移行API設計書.md)・[開発用リセット](../backend/docs/時間割リセットAPI設計書.md) |
| データ | [DB](../backend/docs/データベース設計書.md)・[シード](../backend/docs/初期データシード設計書.md)・[CSV取込](../backend/docs/シラバスCSV取込設計.md) |
| 画面との接続 | [通信共通設計](../frontend/docs/フロントエンドAPI通信共通設計.md)・[画面設計](../frontend/docs/時間割・検索画面設計.md)・[地図](../frontend/docs/地図・位置情報設計.md) |
| 品質と運用 | [APIテスト](../backend/docs/APIテスト設計書.md)・[CI・開発運用](CI・開発運用設計.md)・[本番デプロイ](本番デプロイ設計.md) |

PR #54 の判断に合わせ、設計書に差がある場合は OpenAPI の契約を基準にする。学期 ID は `年度-1`（前期）・`年度-2`（後期）、一覧のページ送りは `{ items, nextCursor }`、時間割の登録は `termId` 必須、開発用リセットは更新後の時間割を返して本番では 404 とする。既存実装との差は個別設計書または下記の判断事項に記録する。

## 開発時の構成

リモート `main` の PR #54 は `backend/` の Hono（Node.js）・TypeScript・PostgreSQL 16 を採用している。開発時は Vite の `/api` と `/healthz` をポート 8787 へ転送する。HTTP 層の確認は `GET /healthz`、DB の確認はマスター取得で行う。ログインが必要な操作は、開発時だけ識別子 `X-Dev-User-Id` で確認できる。学期の判定には日本時間の日付を使い、表示は「前期」「後期」とする。

一方、Issue #13・#28・#29 には Cloudflare Workers + D1 で一部 API を手動公開した経緯がある。PR #55 は D1 側のテーブル設計で、PR #54 と異なる運用構成を対象にしている。[構成の差とリリース条件](本番デプロイ設計.md)

## 位置情報と徒歩経路

- React フロントエンドはブラウザーの Geolocation API で現在地を取得する。位置情報の監視は地図画面を開いている間だけ行い、画面を閉じたら停止する。位置情報は保存しない。HTTPS または `localhost` で利用する。
- 徒歩経路は Geoapify Routing API の `mode=walk` で取得する。React から Geoapify を直接呼ばず、バックエンドに候補 `POST /api/v1/routes/walking` を設けて中継する。リクエストには現在地の緯度・経度と目的棟 ID を渡し、バックエンドは棟 ID に対応する入口座標と Geoapify API キーを使う。API キーはサーバー環境変数に置き、`VITE_` 変数やブラウザーへ渡すレスポンスには含めない。ローカルでのキー設定手順は[バックエンド README](../backend/README.md)を参照する。
- 経路応答には Geoapify が返す経路形状、距離、所要時間を含める。GPS 拒否・非対応・範囲外では、確定した正門座標を起点にする。API キー設定名、経路 API の正式な入出力、エラー応答は、実装前に OpenAPI へ追加する。
- この経路 API は未実装である。位置情報と地図の詳細は[地図・位置情報設計](../frontend/docs/地図・位置情報設計.md)を参照する。Geoapify の仕様は[Routing API](https://apidocs.geoapify.com/docs/routing/)を参照する。

## チームで決める事項

| 事項 | 確認済みの根拠と設計上の扱い | 確認先 |
| --- | --- | --- |
| 本番実行基盤・費用上限 | Issue #28 の Workers + D1 と、PR #54 の Node.js + PostgreSQL を照合する。全 API のリリース先、フロントの配信先、予算と運用担当を一緒に決める。 | インフラ担当・チーム代表 [#28](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/28) |
| 認証方式とセッション | 大学の Google アカウント案と匿名 ID＋引き継ぎコード案を比較する。OpenAPI のセッション Cookie は仮仕様。フロントのログイン入口、復帰先、認証情報の受け渡しは本番オリジンと合わせて決める。 | フロント・バックエンド・インフラ担当 [#11](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/11)・[#19](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/19) |
| Geoapify 経路表示 | 現在のキャンパスマップは地理座標に結び付いていない模式 SVG。Geoapify の経路形状を正確に重ねるには、SVG の地理座標較正または地図タイル表示への切替が必要。表示方式と Geoapify キーの本番管理先を実装前に決める。 | フロント・バックエンド・インフラ担当 |
| 実シラバスの調達 | 提供元、提供形式と更新時期を決め、CSV への列対応と取込単位を確認する。 | データ担当・シラバス提供元 [#26](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/26) |
| フロア案内の対象と座標 | 104 講義室の 3 段階を確認の基準にする。追加撮影する教室数、写真の公開先、フロア図と `position` の基準を決める。 | 地図・データ担当 [#25](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/25) |
| 移行後の端末データ | ログイン直後の移行と重複スキップを設計済み。移行後の IndexedDB の保持期間・削除方針を確認する。 | フロント・データ担当 [#22](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/22) |

## 依存関係

- 公開マスターと検索は DB と初期データ、共通仕様を基に接続できる。画面の検索と一覧は認証方式の決定前にも検証できる。
- 複数端末の時間割は本番認証と利用者単位の保存が前提。取得・変更・削除・置き換えを先に確認し、その後に移行・キャッシュを接続する。
- フロア案内の追加には教室マスター、案内ステップ、対応する写真と座標が必要。CSV 取込は提供データの形式と既存授業の識別方法を確定してから本番導入する。
- 本番自動公開の前に対象基盤、認証、DB 運用と CI の必須検査を確定する。[本番デプロイ設計](本番デプロイ設計.md)・[CI・開発運用設計](CI・開発運用設計.md)
