# 時間割変更 API 設計書

## 1. 概要

ログイン中の利用者が所有する時間割エントリを部分更新する。「講義を編集」画面で変更する講義名、担当教員、曜日、時限、建物、階数、教室番号、色を受け付ける。契約は [OpenAPI](openapi.yaml) と [PR #54](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/54) に従う。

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
| `X-Dev-User-Id` | 利用者 ID | 開発・テストで使用する仮認証。[ログイン API 設計](ログインAPI設計書.md)を参照 |

### パスパラメーター

| フィールド | 型 | 必須 | 備考 |
|---|---|---|---|
| `entryId` | string | はい | 更新対象のエントリ ID |

### ボディ

更新するフィールドを 1 つ以上指定する。省略したフィールドの値を維持する。次の表にないフィールドを指定すると `400` を返す。

| フィールド | 型 | 必須 | 備考 |
|---|---|---|---|
| `name` | string | いいえ | 講義名。前後の空白を取り除いた後に 1〜100 文字 |
| `professor` | string | いいえ | 担当教員。前後の空白を取り除いた後に 100 文字まで。空文字可 |
| `day` | integer | いいえ | 曜日。`0`=月曜〜`4`=金曜 |
| `period` | integer | いいえ | 時限。`1`〜`5` |
| `building` | string | いいえ | 建物名。前後の空白を取り除いた後に 1 文字以上 |
| `floor` | integer | いいえ | 階数 |
| `roomNumber` | string | いいえ | 教室番号。前後の空白を取り除いた後に 1〜20 文字 |
| `color` | string | いいえ | `#RRGGBB` 形式 |

リクエスト例:

```http
PATCH /api/v1/me/timetable/entries/entry-001 HTTP/1.1
Content-Type: application/json
Accept: application/json
X-Dev-User-Id: taro

{
  "day": 2,
  "period": 3,
  "roomNumber": "201"
}
```

## 4. レスポンス

| フィールド | 型 | 備考 |
|---|---|---|
| `id` | string | エントリ ID |
| `termId` | string | 学期 ID |
| `catalogId` | string \| null | 授業一覧 ID。自由入力の場合は `null` |
| `name` | string | 講義名 |
| `professor` | string | 担当教員 |
| `day` | integer | 曜日。`0`〜`4` |
| `period` | integer | 時限。`1`〜`5` |
| `building` | string | 建物名 |
| `floor` | integer | 階数 |
| `roomNumber` | string | 教室番号 |
| `color` | string | `#RRGGBB` 形式 |

`200 OK` の例:

```json
{
  "id": "entry-001",
  "termId": "2026-1",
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
```

エラー形式は[共通仕様](API共通仕様設計書.md)に従う。

| HTTP | コード | 条件 |
|---|---|---|
| 400 | `VALIDATION_FAILED` | 入力・開発用 ID が不正、または変更項目がない |
| 401 | `UNAUTHENTICATED` | 利用者を特定できない |
| 404 | `NOT_FOUND` | 対象 ID が存在しない、または別の利用者のエントリ |
| 409 | `SLOT_OCCUPIED` | 更新先のコマを同一利用者の別エントリが使用中。変更せず `details.conflictingEntryId` を返す |
| 500 | `INTERNAL` | サーバーで変更に失敗した |
