# GET /api/v1/catalog 授業一覧検索

## 1. 概要

指定した学期の開講科目を、授業名・教員名・曜日・時限で検索する API。
`「授業を検索/登録する」画面`の授業検索で使用する。検索結果が少ない場合も、検索条件に合う授業だけを返す。画面用の模擬授業は生成しない。

検索条件はすべて AND で適用する。授業名と教員名は、入力を前後の空白で trim し、半角・全角スペースで分割したすべての語を、それぞれ授業名・教員名に部分一致させる。PR #54 の PostgreSQL 実装は入力語を NFKC 正規化し、`ILIKE` で照合する。`%`、`_`、`\` は検索語中の文字として扱う。

結果は曜日の昇順、時限の昇順（月曜1限から金曜5限）で返す。同じ曜日・時限の結果は、ページ間で順序が変わらないようカタログ内 ID の昇順にする。

## 2. エンドポイント

| 項目 | 値 |
| --- | --- |
| メソッド | `GET` |
| パス | `/api/v1/catalog` |
| 用途 | 指定学期の開講科目の検索・ページング |

## 3. リクエスト

### ヘッダー

| ヘッダー | 値 | 必須 |
| --- | --- | --- |
| `Accept` | `application/json` | いいえ |

### クエリパラメータ

| 名前 | 型 | 必須 | 制約・動作 |
| --- | --- | --- | --- |
| `termId` | string | はい | 検索対象の学期 ID。`terms` に登録された ID を指定する。例: `2026-1` |
| `q` | string | いいえ | 授業名を検索する語。PR #54 では 100 文字まで。未指定または空白のみなら授業名で絞り込まない |
| `professor` | string | いいえ | 教員名を検索する語。PR #54 では 100 文字まで。未指定または空白のみなら教員名で絞り込まない |
| `day` | integer | いいえ | 曜日。`0`=月曜、`1`=火曜、`2`=水曜、`3`=木曜、`4`=金曜 |
| `period` | integer | いいえ | 時限。`1`〜`5` |
| `limit` | integer | いいえ | 1ページの最大件数。省略時は`50`。指定可能範囲は`1`〜`200` |
| `cursor` | string | いいえ | 前ページのレスポンスで返された不透明なカーソル。初回リクエストでは省略する |

`q` と `professor` の各語は、対応する値に対する部分一致で照合する。複数語を指定した場合は、すべての語に一致する必要がある。曜日・時限を含むすべての条件は AND で適用する。

### ボディ

なし。

### リクエスト例

授業名に「経済」を含む授業を、学期`2026-1`から検索する。

```http
GET /api/v1/catalog?termId=2026-1&q=%E7%B5%8C%E6%B8%88&limit=50 HTTP/1.1
Accept: application/json
```

教員名を複数語で検索する場合は、空白を URL エンコードして渡す。

```http
GET /api/v1/catalog?termId=2026-1&professor=%E7%94%B0%E4%B8%AD%E3%80%80%E6%95%99%E6%8E%88 HTTP/1.1
Accept: application/json
```

## 4. レスポンス

### 200 OK

| フィールド名 | 型 | 備考 |
| --- | --- | --- |
| `items` | object array | 検索条件に一致した授業。最大件数はリクエストの`limit` |
| `nextCursor` | string \| null | 次ページがある場合は次ページ用カーソル。次ページがない場合は`null` |

`items` の各要素:

| フィールド名 | 型 | 備考 |
| --- | --- | --- |
| `id` | string | カタログ内で授業を識別する ID |
| `termId` | string | 授業が属する学期 ID |
| `name` | string | 授業名 |
| `professor` | string | 教員名 |
| `day` | integer | 曜日。`0`=月曜、`1`=火曜、`2`=水曜、`3`=木曜、`4`=金曜 |
| `period` | integer | 時限。`1`〜`5` |
| `building` | string | 建物名 |
| `floor` | integer | 階 |
| `roomNumber` | string | 教室番号 |

```json
{
  "items": [
    {
      "id": "catalog-course-id",
      "termId": "2026-1",
      "name": "ミクロ経済学",
      "professor": "田中 教授",
      "day": 2,
      "period": 1,
      "building": "学部棟",
      "floor": 1,
      "roomNumber": "109"
    }
  ],
  "nextCursor": null
}
```

### エラー

エラーは共通形式`{ "error": { "code", "message", "details" } }`で返す。

| HTTP ステータス | `code` | 発生条件 |
| --- | --- | --- |
| 400 | `VALIDATION_FAILED` | `termId` が指定されていないか形式が不正、検索語の上限超過、曜日・時限・`limit` が範囲外、またはカーソルが不正 |
| 404 | `NOT_FOUND` | 指定した`termId`が`terms`に存在しない |
| 500 | `INTERNAL` | サーバー内部で処理に失敗した |

### エラー例

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "時限は1〜5で指定してください",
    "details": {}
  }
}
```

## 関連設計

[OpenAPI](openapi.yaml) と [API 共通仕様](API共通仕様設計書.md) に従う。空きコマの絞り込みは、画面が取得済みの時間割を用いて行う。カタログは全利用者共通の検索結果を返す。[Issue #17](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/17)・[PR #54](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/54)
