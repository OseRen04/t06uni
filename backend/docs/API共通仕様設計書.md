# API 共通仕様設計書

## 1. 概要

`server/` のすべての `/api/v1` エンドポイントで、エラー応答、入力値検証、共有型、一覧ページネーションの形式を統一する。本書は個別のエンドポイントではなく、複数のエンドポイントに適用する共通契約を定義する。

本書は Issue の要件と Issue #12 の Hono サーバー構成を根拠に作成した。参照指定の `docs/API設計.md` は作業ツリー内に存在しないため、エラー形式とページネーションの形は本書での提案である。

## 2. 適用範囲

この共通仕様は、`server/` に実装する `/api/v1` の全エンドポイントに適用する。ページネーション仕様は、複数件を返す一覧エンドポイントに適用する。

| 対象 | 適用する共通仕様 |
|---|---|
| すべての API | 共通エラー形式、JSON 形式、Zod によるリクエスト検証 |
| 一覧 API | `limit` と `cursor` によるページネーション |
| フロントエンドとサーバー | `shared/` の API 型と Zod スキーマ |

## 3. リクエスト

### ヘッダー

| ヘッダー | 値 | 備考 |
|---|---|---|
| `Accept` | `application/json` | JSON 応答を要求する |
| `Content-Type` | `application/json` | JSON ボディを送る場合に指定する |
| `Authorization` | API 認証仕様に従う | 認証方式は共通認証設計で定義する |

### Zod による入力値検証

サーバーはルートハンドラーで処理を開始する前に、パスパラメーター、クエリパラメーター、リクエストボディを Zod スキーマで検証する。検証に失敗した入力は処理せず、`400 Bad Request` と `VALIDATION_FAILED` を返す。

クエリパラメーターは HTTP 上では文字列として届くため、`limit` は Zod の coercion で整数に変換してから検証する。空文字や数値に変換できない文字列は受け付けない。

曜日や時限など、利用者が修正できる入力エラーには日本語のメッセージを返す。複数の入力が不正な場合は、各フィールドのエラーを `details.fieldErrors` に格納する。Zod の内部エラーやスタックトレースはレスポンスに含めない。

例: 時限が `6` の場合は、次のメッセージを返す。

```text
時限は 1〜5 で指定してください
```

### 共有型とスキーマ

フロントエンドとサーバーが同じ API 型定義を参照できるよう、リポジトリ直下に `shared/` を設ける。`shared/` には API のデータ型と Zod スキーマのみを置き、画面コンポーネント、DB 処理、サーバー固有処理は置かない。

| 定義 | 内容 |
|---|---|
| `shared/src/api-error.ts` | エラーコード、共通エラー応答型、Zod スキーマ |
| `shared/src/pagination.ts` | ページネーションのクエリ型、レスポンス型、Zod スキーマ |
| `shared/src/timetable.ts` | API が送受信する時間割データの型と Zod スキーマ |

Zod スキーマから `z.infer` で TypeScript 型を導出する。サーバーは実行時検証にスキーマを使用し、フロントエンドは同じ型を import する。フロントエンドの `src/app/types.ts` は共有型を再 export し、既存コンポーネントの import を段階的に保つ。画面表示専用の `Destination` など API データでない型は共有対象にしない。

現在のルート `package.json` と `pnpm-workspace.yaml` は `frontend` のみを workspace としている。Issue #12 で `server/` を追加するときに、`shared/` も workspace に追加する。共有パッケージ名と実際の workspace 設定は実装時に確定する。

### 一覧のページネーション

一覧 API は query パラメーター `limit` と `cursor` を共通で受け付ける。

| パラメーター | 型 | 必須 | 既定値 | 制約 |
|---|---|---|---|---|
| `limit` | integer | いいえ | `50` | `1`〜`200`。範囲外や整数でない場合は `VALIDATION_FAILED` |
| `cursor` | string | いいえ | なし | サーバーが発行した不透明な継続位置。クライアントは内容を解釈しない |

最初のページでは `cursor` を省略する。次のページを取得するときは、前のレスポンスに含まれる `nextCursor` をそのまま指定する。次ページがない場合、`nextCursor` は `null` とする。`limit` を省略した場合、サーバーは `50` 件を上限に返す。最大値 `200` を超える指定は `200` に丸めず、入力エラーとして返す。

一覧 API はページをまたいで重複や欠落が起きないよう、リソースごとに安定した並び順を定義する。カーソルの内部表現は API 契約に含めず、サーバー実装に閉じる。

リクエスト例:

```http
GET /api/v1/me/timetable?termId=2026-spring&limit=50 HTTP/1.1
Accept: application/json
Authorization: Bearer <access-token>
```

次ページのリクエスト例:

```http
GET /api/v1/me/timetable?termId=2026-spring&limit=50&cursor=cursor-example-opaque HTTP/1.1
Accept: application/json
Authorization: Bearer <access-token>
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
    "message": "入力内容を確認してください。",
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
| `page` | object | ページ情報 |
| `page.limit` | integer | リクエストに適用した件数上限 |
| `page.nextCursor` | string \| null | 次ページ取得用カーソル。次ページがない場合は `null` |

`200 OK` の例:

```json
{
  "items": [
    {
      "id": "course-001",
      "name": "情報処理入門"
    }
  ],
  "page": {
    "limit": 50,
    "nextCursor": "eyJvZmZzZXQiOjUwfQ"
  }
}
```

最終ページでは `nextCursor` を `null` にする。全件数 (`total`) は共通レスポンスに含めない。
