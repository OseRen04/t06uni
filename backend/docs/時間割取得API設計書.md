# 時間割取得 API 設計書

## 1. 概要

ログイン中の利用者自身について、指定した学期の時間割エントリを返す。別の利用者の時間割は返さない。`docs/API設計.md` は作業ツリー内にないため、認証ヘッダーと共通エラー形式は未確認である。

## 2. エンドポイント

| メソッド | パス | 用途 | 成功時 |
|---|---|---|---|
| `GET` | `/api/v1/me/timetable?termId={termId}` | 指定学期の時間割を取得する | `200 OK` |

## 3. リクエスト

### ヘッダー

| ヘッダー | 値 | 備考 |
|---|---|---|
| `Accept` | `application/json` | JSON 応答を要求する |
| `Authorization` | API 共通認証仕様に従う | 認証方式・トークン形式は要確認 |

### クエリパラメーター

| フィールド | 型 | 必須 | 備考 |
|---|---|---|---|
| `termId` | string | はい | 取得対象の学期 ID |

リクエスト例:

```http
GET /api/v1/me/timetable?termId=2026-spring HTTP/1.1
Accept: application/json
Authorization: Bearer <access-token>
```

## 4. レスポンス

| フィールド | 型 | 備考 |
|---|---|---|
| `termId` | string | 取得対象の学期 ID |
| `entries` | array | 学期内の時間割エントリ。該当するエントリがない場合は空配列 |
| `entries[].id` | string | エントリ ID |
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
  "termId": "2026-spring",
  "entries": [
    {
      "id": "entry-001",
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

`termId` を省略した場合は `400 Bad Request` を返す。認証失敗時は `401 Unauthorized` を返す。エラー JSON の共通形式は要確認。
