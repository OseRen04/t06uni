# 時間割リセット API 設計書

## 1. 概要

開発・テスト環境で、ログイン中の利用者の指定学期の時間割をデモ用の 10 件に戻す。対象学期の削除とデモデータの登録は同じトランザクションで行う。根拠は [OpenAPI](openapi.yaml) と [PR #54](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/54)。

## 2. エンドポイント

| メソッド | パス | 用途 | 成功時 |
|---|---|---|---|
| `POST` | `/api/v1/me/timetable/reset` | デモ用 10 件に戻す | `200 OK` |

## 3. リクエスト

### ヘッダー

| ヘッダー | 値 | 備考 |
|---|---|---|
| `Accept` | `application/json` | JSON 応答を要求する |
| `X-Dev-User-Id` | 利用者 ID | 開発・テストで使用する仮認証。[ログイン API 設計](ログインAPI設計書.md)を参照 |

### クエリパラメーター

| 名前 | 型 | 必須 | 備考 |
|---|---|---|---|
| `termId` | string | いいえ | `YYYY-1` または `YYYY-2`。省略時は `GET /api/v1/terms` の `current` |

リクエストボディは送らない。

リクエスト例:

```http
POST /api/v1/me/timetable/reset?termId=2026-1 HTTP/1.1
Accept: application/json
X-Dev-User-Id: taro
```

## 4. レスポンス

| フィールド | 型 | 備考 |
|---|---|---|
| `termId` | string | リセットした学期 ID |
| `entries` | array | [時間割取得 API](時間割取得API設計書.md)と同じ形の 10 件。曜日・時限の昇順 |

`200 OK` の抜粋例。実際の `entries` は 10 件を含む。

```json
{
  "termId": "2026-1",
  "entries": [
    {
      "id": "entry-001",
      "termId": "2026-1",
      "catalogId": null,
      "name": "マーケティング・マネジメント",
      "professor": "田中 教授",
      "day": 0,
      "period": 1,
      "building": "学部棟",
      "floor": 2,
      "roomNumber": "203",
      "color": "#F9A8D4"
    }
  ]
}
```

| HTTP | コード | 条件 |
|---|---|---|
| 400 | `VALIDATION_FAILED` | `termId` の形式が不正、学期が存在しない、現在の学期を解決できない、または開発用 ID が不正 |
| 401 | `UNAUTHENTICATED` | 開発・テストで利用者を特定できない |
| 404 | `NOT_FOUND` | `APP_ENV=production`。認証より先に環境を判定する |
| 500 | `INTERNAL` | サーバーで更新に失敗した。トランザクションを取り消す |

エラー形式は[共通仕様](API共通仕様設計書.md)に従う。端末上のデモ用 UI と通信の扱いは [Issue #75](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/75) と [PR #76](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/76) を参照。
