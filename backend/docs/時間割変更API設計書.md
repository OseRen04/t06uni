# 時間割変更 API 設計書

## 1. 概要

ログイン中の利用者が所有する時間割エントリを部分更新する。「講義を編集」画面で変更する講義名、担当教員、曜日、時限、建物、階数、教室番号を受け付ける。他の利用者のエントリは存在しない場合と同じ `404` で扱う。

## 2. エンドポイント

| メソッド | パス | 用途 | 成功時 |
|---|---|---|---|
| `PATCH` | `/api/v1/me/timetable/entries/{entryId}` | 指定エントリを部分更新する | `200 OK` |

## 3. リクエスト

### ヘッダー

| ヘッダー | 値 | 備考 |
|---|---|---|
| `Accept` | `application/json` | JSON 応答を要求する |
| `Content-Type` | `application/json` | JSON ボディを送る |
| `Authorization` | API 共通認証仕様に従う | 認証方式・トークン形式は要確認 |

### パスパラメーター

| フィールド | 型 | 必須 | 備考 |
|---|---|---|---|
| `entryId` | string | はい | 更新対象のエントリ ID |

### ボディ

更新するフィールドだけを指定する。少なくとも 1 フィールドが必要で、省略したフィールドは変更しない。

| フィールド | 型 | 必須 | 備考 |
|---|---|---|---|
| `name` | string | いいえ | 講義名。空文字不可 |
| `professor` | string | いいえ | 担当教員。空文字可 |
| `day` | integer | いいえ | 曜日。`0`=月曜〜`4`=金曜 |
| `period` | integer | いいえ | 時限。`1`〜`5` |
| `building` | string | いいえ | 建物名 |
| `floor` | integer | いいえ | 階数 |
| `roomNumber` | string | いいえ | 教室番号。空文字不可 |

リクエスト例:

```http
PATCH /api/v1/me/timetable/entries/entry-001 HTTP/1.1
Content-Type: application/json
Accept: application/json
Authorization: Bearer <access-token>

{
  "day": 2,
  "period": 3,
  "roomNumber": "201"
}
```

## 4. レスポンス

| フィールド | 型 | 備考 |
|---|---|---|
| `entry` | object | 更新後のエントリ |
| `entry.id` | string | エントリ ID |
| `entry.termId` | string | 学期 ID |
| `entry.catalogId` | string \| null | 授業一覧 ID。自由入力の場合は `null` |
| `entry.name` | string | 講義名 |
| `entry.professor` | string | 担当教員 |
| `entry.day` | integer | 曜日。`0`〜`4` |
| `entry.period` | integer | 時限。`1`〜`5` |
| `entry.building` | string | 建物名 |
| `entry.floor` | integer | 階数 |
| `entry.roomNumber` | string | 教室番号 |
| `entry.color` | string | `#RRGGBB` 形式 |

`200 OK` の例:

```json
{
  "entry": {
    "id": "entry-001",
    "termId": "2026-spring",
    "catalogId": "catalog-001",
    "name": "情報処理入門",
    "professor": "山田 准教授",
    "day": 2,
    "period": 3,
    "building": "研究棟A",
    "floor": 1,
    "roomNumber": "201",
    "color": "#F9A8D4"
  }
}
```

別エントリが同一学期・曜日・時限を使用中の場合、変更せず `409 Conflict` と `details.conflictingEntryId` を返す。対象 ID が存在しない、または別利用者の所有である場合は `404 Not Found`。入力値不正は `400 Bad Request`。エラー JSON の共通形式は要確認。
