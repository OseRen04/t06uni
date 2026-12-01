# ヘルスチェック API 設計書

## 1. 概要

API サーバーが起動していて、リクエストに応答できるかを確かめる API。デプロイ後の動作確認や、開発時にサーバーが立ち上がったかの確認に使う。

確認対象は API プロセスの HTTP 応答。PostgreSQL の疎通は別途確認する。

実装は `backend/src/app.ts`。 [PR #54](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/54)・[PR #58](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/58)

## 2. エンドポイント

| メソッド | パス | 用途 | 成功時 | ログイン |
| --- | --- | --- | --- | --- |
| `GET` | `/healthz` | サーバーが応答できるかを確かめる | `200 OK` | 不要 |

`/api/v1` の外に置く。API の版が変わっても、同じパスで確かめられるようにするため。

## 3. リクエスト

### ヘッダー

| ヘッダー | 値 | 必須 |
| --- | --- | --- |
| `Accept` | `application/json` | いいえ |

### クエリパラメーター・ボディ

なし。

### リクエスト例

```http
GET /healthz HTTP/1.1
Accept: application/json
```

```
curl http://localhost:8787/healthz
```

## 4. レスポンス

### 200 OK

| フィールド名 | 型 | 備考 |
| --- | --- | --- |
| `status` | string | 常に `"ok"` |

```json
{ "status": "ok" }
```

### 疎通確認

起動中は `200` と `status: "ok"` の両方を確認する。プロセス停止、タイムアウト、プロキシ障害はそれぞれ接続の失敗として扱う。開発時の Vite プロキシ経由の確認は [Issue #59](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/59) と [PR #77](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/77) を参照する。

## 未確定事項

- データベースを含む readiness 確認の要否は、本番環境の設計で確認する。[Issue #28](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/28)
