# 時間割登録 API 設計書

## 1. 概要

ログイン中の利用者の時間割に講義を登録する。授業一覧 ID (`catalogId`) を送る方法と、講義情報を直接送る自由入力の方法を受け付ける。同じ学期・曜日・時限に別のエントリがある場合は登録せず、`409 SLOT_OCCUPIED` を返す。

本書は Issue の要件とフロントエンドの `Course` 型および `App.tsx` の `COLORS` を根拠に作成した。`docs/API設計.md` は作業ツリー内にないため、認証ヘッダーと共通エラー形式は未確認である。

## 2. エンドポイント

| メソッド | パス | 用途 | 成功時 |
|---|---|---|---|
| `POST` | `/api/v1/me/timetable/entries` | 授業一覧または自由入力からエントリを登録する | `201 Created` |

## 3. リクエスト

### ヘッダー

| ヘッダー | 値 | 備考 |
|---|---|---|
| `Accept` | `application/json` | JSON 応答を要求する |
| `Content-Type` | `application/json` | JSON ボディを送る |
| `Authorization` | API 共通認証仕様に従う | 認証方式・トークン形式は要確認 |

### ボディ

授業一覧から登録する場合は `catalogId` を送り、講義情報は送らない。自由入力では `catalogId` を省略し、講義情報を指定する。色は両方の方法で省略できる。

| フィールド | 型 | 必須 | 備考 |
|---|---|---|---|
| `catalogId` | string | 登録方法により必須 | 授業一覧の項目 ID |
| `name` | string | 自由入力時は必須 | 講義名。空文字不可 |
| `professor` | string | いいえ | 担当教員。省略時は空文字 |
| `day` | integer | 自由入力時は必須 | `0`=月曜〜`4`=金曜 |
| `period` | integer | 自由入力時は必須 | `1`〜`5` |
| `building` | string | 自由入力時は必須 | 建物名 |
| `floor` | integer | 自由入力時は必須 | 階数 |
| `roomNumber` | string | 自由入力時は必須 | 教室番号。空文字不可 |
| `color` | string | いいえ | `#RRGGBB` 形式。省略時は自動割り当て |

授業一覧から登録する例:

```http
POST /api/v1/me/timetable/entries HTTP/1.1
Content-Type: application/json
Accept: application/json
Authorization: Bearer <access-token>

{
  "catalogId": "catalog-001"
}
```

自由入力で登録する例:

```http
POST /api/v1/me/timetable/entries HTTP/1.1
Content-Type: application/json
Accept: application/json
Authorization: Bearer <access-token>

{
  "name": "情報処理入門",
  "professor": "山田 准教授",
  "day": 1,
  "period": 1,
  "building": "研究棟A",
  "floor": 1,
  "roomNumber": "105"
}
```

`color` 省略時は登録先学期の既存エントリ数を `n` として、`App.tsx` の `COLORS[n % 10]` を割り当てる。色の順序は `#F9A8D4`, `#93C5FD`, `#86EFAC`, `#FDE68A`, `#C4B5FD`, `#FCA5A5`, `#6EE7B7`, `#FCD34D`, `#A5B4FC`, `#FDBA74`。

## 4. レスポンス

| フィールド | 型 | 備考 |
|---|---|---|
| `entry` | object | 登録されたエントリ |
| `entry.id` | string | エントリ ID |
| `entry.termId` | string | 登録先学期 ID |
| `entry.catalogId` | string \| null | 授業一覧 ID。自由入力の場合は `null` |
| `entry.name` | string | 講義名 |
| `entry.professor` | string | 担当教員 |
| `entry.day` | integer | 曜日。`0`〜`4` |
| `entry.period` | integer | 時限。`1`〜`5` |
| `entry.building` | string | 建物名 |
| `entry.floor` | integer | 階数 |
| `entry.roomNumber` | string | 教室番号 |
| `entry.color` | string | `#RRGGBB` 形式 |

`201 Created` の例:

```json
{
  "entry": {
    "id": "entry-001",
    "termId": "2026-spring",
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
}
```

同じ学期・曜日・時限の重複時は `409 Conflict` を返す。`details.conflictingEntryId` に既存エントリ ID を含める。存在しない `catalogId` は `404 Not Found`、入力値不正は `400 Bad Request` とする。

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

対象学期の決定方法は要確認。`catalogId` のみの登録では授業一覧の項目から学期を特定する案、自由入力では `termId` を要求する案がある。現在のフロントエンド `CATALOG` には `catalogId` がないため、安定した ID の付与も必要。
