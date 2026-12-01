# ログイン・ログアウト API 設計書

## 1. 概要

利用者ごとに時間割を分けて保存するためのログインと、ログアウトの API。

ログイン方式は未決定。候補は次の 2 つで、時間割 API は認証された利用者 ID を基準にデータを分ける。[Issue #11](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/11)・[Issue #19](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/19)

| 案 | 内容 |
| --- | --- |
| A | 大学の Google アカウントでログイン(OpenID Connect) |
| B | ログインせず端末ごとに匿名 ID を発行し、別の端末には 6 桁の引き継ぎコードで移す |

PR #54 は開発・テストで仮認証の `X-Dev-User-Id` を使う。`/auth/login`・`/auth/logout` は [OpenAPI](openapi.yaml) にある本認証の設計案で、PR #54 では未実装のため、その実装に送ると `404 NOT_FOUND` になる。[PR #54](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/54)・[PR #58](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/58)

実装: 仮のログインは `backend/src/auth.ts`(PR #54)

## 2. エンドポイント

| メソッド | パス | 用途 | 成功時 | ログイン | 状態 |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/v1/auth/login` | ログイン画面へ移動する | `302 Found` | 不要 | 未実装(#19) |
| `POST` | `/api/v1/auth/logout` | ログアウトする | `204 No Content` | 必要 | 未実装(#19) |
| — | `X-Dev-User-Id` ヘッダー | 開発環境での仮のログイン | — | — | 実装済み |

## 3. リクエスト

### 仮のログイン(`X-Dev-User-Id`)

ログインが必要な API(`/api/v1/me/...`)と、ログインが任意の API(`/api/v1/places`)のリクエストに付ける。ログインの API を呼ぶ必要はない。

| ヘッダー | 値 | 備考 |
| --- | --- | --- |
| `X-Dev-User-Id` | 利用者 ID | 英数字・`_`・`-` の 64 文字まで。初めて使う ID は、その場で利用者が作られる |

| 環境(`APP_ENV`) | 仮のログイン |
| --- | --- |
| `development`(既定) | 有効 |
| `test` | 有効(`test/api.test.ts` が使う) |
| `production` | 無効。`/api/v1/me` と認証必須の時間割操作は `401`。デモ用の `/api/v1/me/timetable/reset` は環境判定により `404` |

ヘッダーが省略または空の場合は未認証として扱う。

```http
GET /api/v1/me/timetable?termId=2026-2 HTTP/1.1
Accept: application/json
X-Dev-User-Id: taro
```

### `GET /api/v1/auth/login`(未実装)

| クエリパラメーター | 型 | 必須 | 備考 |
| --- | --- | --- | --- |
| `redirectTo` | string | いいえ | ログイン後に戻る画面のパス。省略時は `/`。外部の URL は受け付けない(別のサイトに飛ばされないように) |

```http
GET /api/v1/auth/login?redirectTo=%2F HTTP/1.1
```

### `POST /api/v1/auth/logout`(未実装)

ボディはない。ログイン中の認証情報(Cookie など)を付けて送る。

```http
POST /api/v1/auth/logout HTTP/1.1
```

## 4. レスポンス

### `GET /api/v1/auth/login`:302 Found

ログイン画面(案 A なら Google のログイン画面)へ移動させる。ログインが終わると、サーバーは認証情報を発行し、`redirectTo` の画面に戻す。

| ヘッダー | 値 | 備考 |
| --- | --- | --- |
| `Location` | ログイン画面の URL | |

認証情報の渡し方は、`openapi.yaml` では仮に `session` という Cookie(`HttpOnly`・`Secure`・`SameSite=Lax`)にしている。フロントと API を別のドメインに置く場合は Cookie が使いにくい(Safari が他のサイトの Cookie を止めることがある)ため、`Authorization` ヘッダーで送るトークン方式も #19 で検討する(#28 に記載)。

### `POST /api/v1/auth/logout`:204 No Content

認証情報を無効にする。ボディは空。

```http
HTTP/1.1 204 No Content
```

### エラー

エラーは共通形式 `{ "error": { "code", "message", "details" } }` で返す(`API共通仕様設計書.md`)。

| HTTP ステータス | `code` | 発生条件 | `message` |
| --- | --- | --- | --- |
| 400 | `VALIDATION_FAILED` | `X-Dev-User-Id` に使えない文字がある、または 65 文字以上 | X-Dev-User-Id は英数字・_・- の 64 文字以内で指定してください |
| 400 | `VALIDATION_FAILED` | 外部サイトを指す `redirectTo` を拒否する場合（設計案） | 戻り先は、このアプリの画面のパスで指定してください |
| 401 | `UNAUTHENTICATED` | ログインしていない状態でログインが必要な API を呼んだ | ログインしてください |

PR #54 では認証の要否を `requireUser()` と `findUser()` で共通化している。正式認証でも、利用者の解決と各ルートの時間割処理の責務を分ける。

## 未確定事項

- ログインの方式(案 A / 案 B)。#11 で決める。
- 認証情報の渡し方(Cookie か `Authorization` ヘッダーか)。フロントの置き場所(#28)と合わせて決める。
- ログインの有効期限、期限切れ時の画面、`redirectTo` の検証とエラー形式は [Issue #19](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/19) で確認する。
