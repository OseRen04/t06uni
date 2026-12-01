# 利用者取得 API 設計書

## 1. 概要

ログイン中の利用者の情報を返す API。画面がログインしているかどうかを確かめるとき(ログイン・ログアウトの入口の出し分け)と、利用者名を表示するときに使う。

開発・テストでは `X-Dev-User-Id` ヘッダーで利用者を指定する。正式な認証は [ログイン API 設計](ログインAPI設計書.md)を参照。

実装は `backend/src/routes/me.ts` と `backend/src/auth.ts`。 [PR #54](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/54)・[PR #58](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/58)

## 2. エンドポイント

| メソッド | パス | 用途 | 成功時 | ログイン |
| --- | --- | --- | --- | --- |
| `GET` | `/api/v1/me` | ログイン中の利用者を取得する | `200 OK` | 必要 |

## 3. リクエスト

### ヘッダー

| ヘッダー | 値 | 必須 | 備考 |
| --- | --- | --- | --- |
| `Accept` | `application/json` | いいえ | |
| `X-Dev-User-Id` | 利用者 ID | 開発環境では必須 | 仮のログイン。英数字・`_`・`-` の 64 文字まで。本番(`APP_ENV=production`)では無視する |

ログインの方式が決まったら、`X-Dev-User-Id` の代わりに、その方式の認証情報(Cookie またはトークン)を送る。

### クエリパラメーター・ボディ

なし。

### リクエスト例

```http
GET /api/v1/me HTTP/1.1
Accept: application/json
X-Dev-User-Id: taro
```

```
curl -H "X-Dev-User-Id: taro" http://localhost:8787/api/v1/me
```

## 4. レスポンス

### 200 OK

| フィールド名 | 型 | 備考 |
| --- | --- | --- |
| `id` | string | 利用者 ID |
| `displayName` | string | 画面に出す名前。仮のログインでは `id` と同じ値 |

```json
{ "id": "taro", "displayName": "taro" }
```

仮のログインでは、初めて使われた利用者 ID はこの時点で `users` テーブルに作られる。`/api/v1/me/...` のほかの API でも同じ。

### エラー

エラーは共通形式 `{ "error": { "code", "message", "details" } }` で返す(`API共通仕様設計書.md`)。

| HTTP ステータス | `code` | 発生条件 | `message` |
| --- | --- | --- | --- |
| 400 | `VALIDATION_FAILED` | `X-Dev-User-Id` に使えない文字がある、または 65 文字以上 | X-Dev-User-Id は英数字・_・- の 64 文字以内で指定してください |
| 401 | `UNAUTHENTICATED` | ログインしていない(`X-Dev-User-Id` がない、または本番環境) | ログインしてください |
| 500 | `INTERNAL` | サーバー内部で処理に失敗した | サーバーでエラーが起きました。時間をおいてもう一度試してください |

```json
{
  "error": {
    "code": "UNAUTHENTICATED",
    "message": "ログインしてください",
    "details": {}
  }
}
```

## 未確定事項

- 正式認証の `displayName` の取得元を確認する。大学アカウントの氏名や、利用者が指定する名前が候補。[Issue #11](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/11)
