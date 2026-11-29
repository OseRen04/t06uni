# 疎通確認 フロントエンド API 通信設計書

## 1. 対象画面と目的

- 対応 Issue・PR　[#59](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/59)、[#77](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/77)
- 対象　開発環境のブラウザ。アプリの画面・コンポーネントは対象外。
- 目的　フロントエンドのオリジンから、Vite の開発プロキシ経由でバックエンドにリクエストが届き、応答を受け取れることを確認する。
- 参照仕様　[OpenAPI](../../backend/docs/openapi.yaml)、[バックエンドの起動手順](https://github.com/hs-shimadai-sisuso-t06/t06-/blob/52b069d3ac4191884d7241d6daa0eb700a9152a1/backend/README.md)

## 2. 呼び出す API

| 呼び出し契機 | メソッド・パス | operationId | 成功ステータス | 認証 |
| --- | --- | --- | --- | --- |
| 開発者が Vite と同じオリジンの /healthz をブラウザで開く | `GET /healthz` | `getHealth` | `200 OK` | 不要 |

ブラウザはフロントエンドと同じオリジン（既定は `http://localhost:5173`）の相対パス `/healthz` を呼ぶ。Vite は `http://localhost:8787` に転送する。本番環境からの呼び出しは対象外。

## 3. 画面入力とリクエストの対応

画面入力、パスパラメーター、クエリ、リクエストボディ、独自ヘッダーは対象外。認証なしのブラウザで確認する。

## 4. レスポンスと画面状態

| 状態 | 確認方法 |
| --- | --- |
| 通信中 | 開発者ツールの Network タブでリクエストの進行を確認する。 |
| 成功 | HTTP ステータスが `200` で、JSON の `status` が `"ok"` であることを確認する。 |
| 空結果 | 対象外。空の応答や `status` の欠落は失敗として扱う。 |
| 失敗 | Console のエラーと Network タブのステータス・応答を確認する。 |

結果は開発者ツールで確認する。確認操作に伴う画面更新やページ分割は対象外。

## 5. エラー時の動作

| 条件 | 確認内容 | 復帰方法 |
| --- | --- | --- |
| HTTP ステータスが `200` 以外、または通信失敗 | Network タブの要求 URL、ステータスや失敗理由を確認する。 | バックエンドの起動状態と Vite の転送先を確認し、手動で再試行する。 |
| JSON を読み取れない、または `status` が `"ok"` 以外 | Network タブの応答本文を確認する。 | `/healthz` がバックエンドのルートへ転送されているか確認し、修正後に再試行する。 |

## 6. 実装箇所と動作確認

| 担当箇所 | ファイル・責務 |
| --- | --- |
| フロントエンドの開発プロキシ | [マージ済みの vite.config.ts](https://github.com/hs-shimadai-sisuso-t06/t06-/blob/52b069d3ac4191884d7241d6daa0eb700a9152a1/frontend/vite.config.ts) が `/healthz` をバックエンドへ転送する。 |
| バックエンドの応答 | [app.ts](https://github.com/hs-shimadai-sisuso-t06/t06-/blob/52b069d3ac4191884d7241d6daa0eb700a9152a1/backend/src/app.ts) が `{"status":"ok"}` を返す。 |

PR #54 を含む checkout のルートから、別々のターミナルで `npm run dev:api` と `npm run dev` を実行する。開発者ツールの Network タブを開き、Vite が示すオリジンに `/healthz` を付けた URL をブラウザで開く。同一オリジンへの GET、HTTP 200、本文 `{"status":"ok"}` を確認する。

| 確認ケース | 操作と期待結果 |
| --- | --- |
| 正常系 | 両方のサーバーを起動して実行すると、フロントエンドと同じオリジンの `/healthz` が `200` と `status: ok` を返す。 |
| 異常系 | バックエンドを停止して実行すると、通信エラーまたは `200` 以外を確認できる。 |
| 復帰 | バックエンドを再起動して実行すると、再び `200` と `status: ok` が返る。 |

この確認の対象は HTTP ルートの応答まで。データベースの疎通は、データを取得する API で別途確認する。
