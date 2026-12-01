# API 共通仕様設計書

## 1. 概要

`backend/` の `/api/v1` で、エラー応答、入力値検証、共有型、対応する一覧のページネーションを統一する。

API の契約は [OpenAPI](openapi.yaml) に従う。開発時の認証や入力エラーの詳細は [Issue #15](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/15) と [PR #54](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/54) を参照。

## 2. 適用範囲

| 対象 | 適用する共通仕様 |
|---|---|
| `/api/v1` | 共通エラー形式、入力のある操作は Zod による検証 |
| `/terms`、`/buildings`、`/rooms`、`/catalog` | `limit` と `cursor` によるページネーション |
| フロントエンドとサーバー | OpenAPI に定義する API 型。共有パッケージ化は下記参照 |

`/places` は検索結果全体を、`/me/timetable` は 1 学期分を返す。本文のない成功応答は `204`、ログイン画面への遷移案は `302` とする。

## 3. リクエスト

### ヘッダー

| ヘッダー | 値 | 備考 |
|---|---|---|
| `Accept` | `application/json` | JSON 応答を要求する |
| `Content-Type` | `application/json` | JSON ボディを送る場合に指定する |
| `X-Dev-User-Id` | 利用者 ID | 開発・テストでのみ使用する。[ログイン API 設計](ログインAPI設計書.md)を参照 |

### Zod による入力値検証

サーバーはスキーマを定義したリクエストの入力を Zod で検証する。検証に失敗した場合は `400 Bad Request` と `VALIDATION_FAILED` を返す。

クエリパラメーターは HTTP 上では文字列として届くため、`limit`・`day`・`period` は整数の文字列表現を確認してから数値と範囲を検証する。空文字、小数、指数表記は入力エラーとする。学期 ID は `YYYY-1`（前期）または `YYYY-2`（後期）とする。

曜日や時限など、利用者が修正できる入力エラーには日本語のメッセージを返す。Zod での検証失敗時は先頭のメッセージを `error.message` に、全件を `details.fieldErrors` に格納する。項目名は `entries.1.period` のように `.` でつなぎ、ボディ全体のエラーには `(body)` を用いる。

例: 時限が `6` の場合は、次のメッセージを返す。

```text
時限は 1〜5 で指定してください
```

### 共有型とスキーマ

PR #54 では、サーバーの Zod スキーマは `backend/src/validation.ts` と各ルートに置いている。フロントエンドと共通パッケージにする場合は、API のデータ型・Zod スキーマを `shared/` に置く案がある。

| 定義 | 内容 |
|---|---|
| `shared/src/api-error.ts` | エラーコード、共通エラー応答型、Zod スキーマ |
| `shared/src/pagination.ts` | ページネーションのクエリ型、レスポンス型、Zod スキーマ |
| `shared/src/timetable.ts` | API が送受信する時間割データの型と Zod スキーマ |

この案では Zod スキーマから `z.infer` で TypeScript 型を導出する。サーバーは実行時検証にスキーマを使用し、フロントエンドは同じ型を読み込む。フロントエンドの `frontend/src/app/types.ts` から共有型を再エクスポートして既存の参照に対応する。`Destination` など画面表示専用の型はフロントエンドに置く。

共有パッケージの採否、名称、workspace 設定は [Issue #15](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/15) と [Issue #23](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/23) の担当者に確認する。

### 一覧のページネーション

一覧 API は query パラメーター `limit` と `cursor` を共通で受け付ける。

| パラメーター | 型 | 必須 | 既定値 | 制約 |
|---|---|---|---|---|
| `limit` | integer | いいえ | `50` | `1`〜`200`。範囲外や整数でない場合は `VALIDATION_FAILED` |
| `cursor` | string | いいえ | なし | サーバーが発行した不透明な継続位置。クライアントは内容を解釈しない |

最初のページでは `cursor` を省略する。次のページを取得するときは、前のレスポンスに含まれる `nextCursor` をそのまま指定する。次ページがない場合、`nextCursor` は `null` とする。`limit` を省略した場合、サーバーは `50` 件を上限に返す。最大値 `200` を超える指定は `200` に丸めず、入力エラーとして返す。

各 API は、データが同一の間にページをまたいで重複や欠落が起きないよう安定した並び順を定義する。同じ検索条件でページを送る。検索条件を変更した場合はカーソルを破棄し、初回から取得する。カーソルは不透明な値として扱う。

リクエスト例:

```http
GET /api/v1/catalog?termId=2026-1&limit=50 HTTP/1.1
Accept: application/json
```

次ページのリクエスト例:

```http
GET /api/v1/catalog?termId=2026-1&limit=50&cursor=eyJvIjo1MH0 HTTP/1.1
Accept: application/json
```

## 4. レスポンス

### 共通エラー形式

すべてのエラー応答は、HTTP ステータスコードと次の JSON 形式で返す。`details` は常にオブジェクトとし、追加情報がない場合は `{}` を返す。

| フィールド | 型 | 備考 |
|---|---|---|
| `error` | object | エラー情報 |
| `error.code` | string | 下表に定義する機械判定用コード |
| `error.message` | string | 利用者に表示できる日本語メッセージ |
| `error.details` | object | フィールド別エラーや競合 ID などの追加情報。情報がなければ空オブジェクト |

| HTTP ステータス | `code` | 用途 |
|---|---|---|
| `400 Bad Request` | `VALIDATION_FAILED` | Zod の入力値検証に失敗した |
| `401 Unauthorized` | `UNAUTHENTICATED` | 認証情報がない、または無効 |
| `404 Not Found` | `NOT_FOUND` | 対象リソースが存在しない、または利用者が参照できない |
| `409 Conflict` | `SLOT_OCCUPIED` | 同じ時間割の曜日・時限に別の講義が登録されている |
| `500 Internal Server Error` | `INTERNAL` | 想定外のサーバーエラーが発生した |

入力値検証エラーの例:

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "時限は 1〜5 で指定してください",
    "details": {
      "fieldErrors": [
        {
          "field": "period",
          "message": "時限は 1〜5 で指定してください"
        }
      ]
    }
  }
}
```

コマ重複エラーの例:

```json
{
  "error": {
    "code": "SLOT_OCCUPIED",
    "message": "指定された曜日・時限には別の講義が登録されています。",
    "details": {
      "conflictingEntryId": "entry-002"
    }
  }
}
```

想定外エラーの例:

```json
{
  "error": {
    "code": "INTERNAL",
    "message": "サーバー内部でエラーが発生しました。",
    "details": {}
  }
}
```

`INTERNAL` のレスポンスには、例外内容、SQL、スタックトレースなど内部情報を含めない。詳細はサーバーログに記録する。

### 一覧レスポンス形式

| フィールド | 型 | 備考 |
|---|---|---|
| `items` | array | 現在のページに含まれるデータ |
| `nextCursor` | string \| null | 次ページ取得用カーソル。次ページがない場合は `null` |

`GET /api/v1/catalog` の `200 OK` の抜粋例。

```json
{
  "items": [
    {
      "id": "cat_0001",
      "termId": "2026-1",
      "name": "情報処理入門",
      "professor": "山田 准教授",
      "day": 1,
      "period": 1,
      "building": "研究棟A",
      "floor": 1,
      "roomNumber": "105"
    }
  ],
  "nextCursor": "eyJvIjo1MH0"
}
```

最終ページでは `nextCursor` を `null` にする。`/terms` では同じ階層に `current` を加える。
