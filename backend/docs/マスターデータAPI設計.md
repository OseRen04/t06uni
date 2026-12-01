# マスターデータ取得 API 設計

## 1. 概要

フロントエンドが使用する学期・棟・教室のマスターデータを取得する API。対象は全利用者共通のデータとし、利用者ごとの絞り込みは行わない。

一覧は [API 共通仕様](API共通仕様設計書.md) と [OpenAPI](openapi.yaml) に従う。`limit` は省略時 `50`、最大 `200`、続きは `cursor` で取得する。シード済みのデータを返す。

学期の `current` は、リクエスト時点の日本時間の日付が学期の開始日・終了日の範囲内にある学期の ID とする。該当する学期がない場合は `null` とする。開始日・終了日は両端を含み、複数の学期期間が重複しないことを前提とする。

## 2. エンドポイント

| メソッド | パス | 用途 |
| --- | --- | --- |
| `GET` | `/api/v1/terms` | 学期一覧と現在の日付に該当する学期 ID を取得する |
| `GET` | `/api/v1/buildings` | 棟一覧を表示順で取得する |
| `GET` | `/api/v1/rooms?buildingId={buildingId}` | 指定した棟の教室一覧を取得する |

## 3. リクエスト

### ヘッダー

| ヘッダー | 値 | 必須 |
| --- | --- | --- |
| `Accept` | `application/json` | いいえ |

### クエリパラメータ

#### `GET /api/v1/terms`

| 名前 | 型 | 必須 | 制約・動作 |
| --- | --- | --- | --- |
| `limit` | integer | いいえ | 1ページの最大件数。省略時 `50`、指定可能範囲 `1`〜`200` |
| `cursor` | string | いいえ | 前ページのレスポンスで返された不透明なカーソル |

学期は開始日の昇順で返し、同じ開始日なら ID 順にする。`current` はページングにかかわらず、該当する学期があればその ID を返す。

#### `GET /api/v1/buildings`

| 名前 | 型 | 必須 | 制約・動作 |
| --- | --- | --- | --- |
| `limit` | integer | いいえ | 1ページの最大件数。省略時 `50`、指定可能範囲 `1`〜`200` |
| `cursor` | string | いいえ | 前ページのレスポンスで返された不透明なカーソル |

棟は `order` の昇順で返し、同じ `order` なら ID 順にする。

#### `GET /api/v1/rooms`

| 名前 | 型 | 必須 | 制約・動作 |
| --- | --- | --- | --- |
| `buildingId` | string | はい | 検索対象の棟 ID。例: `学部棟` |
| `limit` | integer | いいえ | 1ページの最大件数。省略時 `50`、指定可能範囲 `1`〜`200` |
| `cursor` | string | いいえ | 前ページのレスポンスで返された不透明なカーソル |

棟 ID が存在し、教室がない場合は `items: []` を返す。教室は階の昇順、同じ階では教室番号の数値を考慮した昇順で返す。

### ボディ

3 エンドポイントともリクエストボディはない。

### リクエスト例

```http
GET /api/v1/terms HTTP/1.1
Accept: application/json
```

```http
GET /api/v1/buildings HTTP/1.1
Accept: application/json
```

学部棟の教室をまとめて取得する例。

```http
GET /api/v1/rooms?buildingId=%E5%AD%A6%E9%83%A8%E6%A3%9F&limit=200 HTTP/1.1
Accept: application/json
```

## 4. レスポンス

### 200 OK

3 エンドポイントとも、一覧は次のページング形式で返す。

| フィールド名 | 型 | 備考 |
| --- | --- | --- |
| `items` | object array | 条件に一致したマスターデータ |
| `nextCursor` | string \| null | 次ページがある場合はカーソル。次ページがない場合は `null` |

#### `GET /api/v1/terms` の `items`

| フィールド名 | 型 | 備考 |
| --- | --- | --- |
| `id` | string | 学期 ID。例: `2026-1`、`2026-2` |
| `name` | string | 学期名。例: `前期`、`後期` |
| `startDate` | string | 開始日。`YYYY-MM-DD` 形式 |
| `endDate` | string | 終了日。`YYYY-MM-DD` 形式 |

学期一覧のレスポンスには、次のフィールドを追加する。

| フィールド名 | 型 | 備考 |
| --- | --- | --- |
| `current` | string \| null | 今日の日付が期間内にある学期の `id`。該当なしの場合は `null` |

```json
{
  "items": [
    {
      "id": "2026-1",
      "name": "前期",
      "startDate": "2026-04-01",
      "endDate": "2026-09-30"
    },
    {
      "id": "2026-2",
      "name": "後期",
      "startDate": "2026-10-01",
      "endDate": "2027-03-31"
    }
  ],
  "current": "2026-2",
  "nextCursor": null
}
```

#### `GET /api/v1/buildings` の `items`

棟の位置・表示情報は、フロントエンドのキャンパスマップが使用する `CampusBuilding` の形で返す。

| フィールド名 | 型 | 備考 |
| --- | --- | --- |
| `id` | string | 棟 ID |
| `order` | integer | 表示順。値の昇順で返す |
| `x`, `y`, `w`, `h` | number | 地図上の棟の位置と幅・高さ |
| `labelX`, `labelY` | number | 地図上の棟名ラベルの位置 |
| `pinX`, `pinY` | number | 地図上のピン位置 |
| `door` | object | 棟の入口座標。`x`, `y` を持つ |
| `access` | object | 道路と入口をつなぐ座標。`x`, `y` を持つ |
| `hasClassrooms` | boolean | 授業の登録先として選択できる棟なら `true` |

シードデータの棟数は 8 件。表示順はフロントエンドの `CAMPUS_BUILDINGS` の順序を維持する。

```json
{
  "items": [
    {
      "id": "学部棟",
      "order": 0,
      "x": 120,
      "y": 150,
      "w": 52,
      "h": 128,
      "labelX": 146,
      "labelY": 214,
      "pinX": 146,
      "pinY": 134,
      "door": { "x": 120, "y": 214 },
      "access": { "x": 117, "y": 214 },
      "hasClassrooms": true
    }
  ],
  "nextCursor": null
}
```

#### `GET /api/v1/rooms` の `items`

| フィールド名 | 型 | 備考 |
| --- | --- | --- |
| `id` | string | 教室 ID。シードデータでは `room_0001` 形式 |
| `buildingId` | string | 所属する棟の ID |
| `floor` | integer | 階 |
| `roomNumber` | string | 教室番号 |

```json
{
  "items": [
    {
      "id": "room_0012",
      "buildingId": "学部棟",
      "floor": 1,
      "roomNumber": "104"
    }
  ],
  "nextCursor": null
}
```

シードデータ全体では棟 8 件、教室 79 件。教室の合計を確認するには、棟一覧を取得して棟ごとに `/rooms` を呼び、全ページを集計する。

### エラー

エラーは共通形式 `{ "error": { "code", "message", "details" } }` で返す。

| HTTP ステータス | `code` | 発生条件 |
| --- | --- | --- |
| 400 | `VALIDATION_FAILED` | `buildingId` がない、`limit` が範囲外、またはカーソルが不正 |
| 404 | `NOT_FOUND` | 指定した `buildingId` が存在しない |
| 500 | `INTERNAL` | サーバー内部で処理に失敗した |

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "buildingId を指定してください",
    "details": { "fieldErrors": [{ "field": "buildingId", "message": "buildingId を指定してください" }] }
  }
}
```

## 確認事項

- 2026 年度の日付は PR #54 の開発用シード値。正式な学期日程とシード更新の運用は [Issue #11](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/11) と [Issue #14](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/14) で確認する。
- シード投入後に棟 8 件・教室 79 件、現在の学期、教室を持たない棟の空配列、未知の棟 ID の `404`、ページ送りを確認する。[Issue #16](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/16)・[PR #54](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/54)
