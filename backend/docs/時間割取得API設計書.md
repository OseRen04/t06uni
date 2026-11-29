# 時間割取得 API 設計書

## 1. 概要

ログイン中の利用者自身について、1 学期分の時間割エントリを曜日・時限の昇順で返す。API 契約は [OpenAPI](openapi.yaml)、実装の根拠は [PR #54](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/54)。

## 2. エンドポイント

| メソッド | パス | 用途 | 成功時 |
|---|---|---|---|
| `GET` | `/api/v1/me/timetable` | 指定学期または現在の学期の時間割を取得する | `200 OK` |

## 3. リクエスト

### ヘッダー

| ヘッダー | 値 | 備考 |
|---|---|---|
| `Accept` | `application/json` | JSON 応答を要求する |
| `X-Dev-User-Id` | 利用者 ID | 開発・テストで使用する仮認証。[ログイン API 設計](ログインAPI設計書.md)を参照 |

### クエリパラメーター

| フィールド | 型 | 必須 | 備考 |
|---|---|---|---|
| `termId` | string | いいえ | `YYYY-1` または `YYYY-2`。省略時は `GET /api/v1/terms` の `current` |

リクエストボディはない。1 学期分をまとめて返す。

リクエスト例:

```http
GET /api/v1/me/timetable?termId=2026-1 HTTP/1.1
Accept: application/json
X-Dev-User-Id: taro
```

## 4. レスポンス

| フィールド | 型 | 備考 |
|---|---|---|
| `termId` | string | 取得対象の学期 ID |
| `entries` | array | 学期内の時間割エントリ。該当するエントリがない場合は空配列 |
| `entries[].id` | string | エントリ ID |
| `entries[].termId` | string | エントリが属する学期 ID |
| `entries[].catalogId` | string \| null | 授業一覧 ID。自由入力の場合は `null` |
| `entries[].name` | string | 講義名 |
| `entries[].professor` | string | 担当教員。未入力の場合は空文字 |
| `entries[].day` | integer | 曜日。`0`=月曜〜`4`=金曜 |
| `entries[].period` | integer | 時限。`1`〜`5` |
| `entries[].building` | string | 建物名 |
| `entries[].floor` | integer | 階数 |
| `entries[].roomNumber` | string | 教室番号 |
| `entries[].color` | string | `#RRGGBB` 形式 |

`200 OK` の例:

```json
{
  "termId": "2026-1",
  "entries": [
    {
      "id": "entry-001",
      "termId": "2026-1",
      "catalogId": "catalog-001",
      "name": "情報処理入門",
      "professor": "山田 准教授",
      "day": 1,
      "period": 1,
      "building": "研究棟A",
      "floor": 1,
      "roomNumber": "105",
      "color": "#F9A8D4"
    }
  ]
}
```

エラー形式は[共通仕様](API共通仕様設計書.md)に従う。

| HTTP | コード | 条件 |
|---|---|---|
| 400 | `VALIDATION_FAILED` | `termId` の形式が不正、学期が存在しない、現在の学期を解決できない、または開発用 ID の形式が不正 |
| 401 | `UNAUTHENTICATED` | 利用者を特定できない |
| 500 | `INTERNAL` | サーバーで取得に失敗した |
