# 時間割登録 API 設計書

## 1. 概要

ログイン中の利用者の時間割に、授業一覧から選んだ講義または自由入力した講義を登録する。登録先のコマに講義がある場合は `409 SLOT_OCCUPIED` を返し、`replace: true` が指定されている場合は置き換える。

登録と置き換えの契約は [OpenAPI](openapi.yaml)および [PR #54](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/54) に従う。置き換えの要件は [Issue #21](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/21) を参照。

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
| `X-Dev-User-Id` | 利用者 ID | 開発・テストで使用する仮認証。[ログイン API 設計](ログインAPI設計書.md)を参照 |

### ボディ

両方式で `termId` を送る。カタログ登録は `catalogId` から講義情報をコピーする。自由入力は講義情報を直接指定する。各方式の定義にないフィールドは `400` になる。

| フィールド | 型 | 必須 | 備考 |
|---|---|---|---|
| `termId` | string | はい | 登録先学期 ID。例 `2026-1` |
| `catalogId` | string | カタログ登録時 | `GET /api/v1/catalog` が返す授業 ID。指定した学期と一致すること |
| `name` | string | 自由入力時 | 講義名。前後の空白を取り除いた後に 1〜100 文字 |
| `professor` | string | 自由入力時 | 担当教員。前後の空白を取り除いた後に 100 文字まで。未入力なら空文字を送る |
| `day` | integer | 自由入力時は必須 | `0`=月曜〜`4`=金曜 |
| `period` | integer | 自由入力時は必須 | `1`〜`5` |
| `building` | string | 自由入力時は必須 | 建物名。前後の空白を取り除いた後に 1 文字以上 |
| `floor` | integer | 自由入力時は必須 | 階数 |
| `roomNumber` | string | 自由入力時は必須 | 教室番号。前後の空白を取り除いた後に 1〜20 文字 |
| `color` | string | いいえ | `#RRGGBB` 形式。省略時は自動割り当て |
| `replace` | boolean | いいえ | 省略時 `false`。利用者が置き換えを確認した場合に `true` |

授業一覧から登録する例:

```http
POST /api/v1/me/timetable/entries HTTP/1.1
Content-Type: application/json
Accept: application/json
X-Dev-User-Id: taro

{
  "termId": "2026-1",
  "catalogId": "catalog-001"
}
```

自由入力で登録する例:

```http
POST /api/v1/me/timetable/entries HTTP/1.1
Content-Type: application/json
Accept: application/json
X-Dev-User-Id: taro

{
  "termId": "2026-1",
  "name": "情報処理入門",
  "professor": "山田 准教授",
  "day": 1,
  "period": 1,
  "building": "研究棟A",
  "floor": 1,
  "roomNumber": "105"
}
```

`color` 省略時は登録先学期の既存エントリ数を `n` として、10 色の添字 `n % 10` の色を割り当てる。添字は `0` から始まり、置き換え時は既存エントリを削除した後の件数で計算する。色の順序は `#F9A8D4`, `#93C5FD`, `#86EFAC`, `#FDE68A`, `#C4B5FD`, `#FCA5A5`, `#6EE7B7`, `#FCD34D`, `#A5B4FC`, `#FDBA74`。

空きコマなら新規登録する。`replace: true` で対象コマに講義がある場合は、その利用者・学期・曜日・時限のエントリの削除と新規登録を同一トランザクションで行う。登録が失敗した場合は元のエントリを保持する。

## 4. レスポンス

| フィールド | 型 | 備考 |
|---|---|---|
| `entry` | object | 登録されたエントリ |
| `replaced` | object \| null | 置き換え前のエントリ。型は `entry` と同じ。置き換えがなければ `null` |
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
  },
  "replaced": null
}
```

エラー形式は[共通仕様](API共通仕様設計書.md)に従う。

| HTTP | コード | 条件 |
|---|---|---|
| 400 | `VALIDATION_FAILED` | 入力・開発用 ID が不正、学期が存在しない、またはカタログと学期が一致しない |
| 401 | `UNAUTHENTICATED` | 利用者を特定できない |
| 404 | `NOT_FOUND` | カタログに `catalogId` がない |
| 409 | `SLOT_OCCUPIED` | 置き換えの指定がなく、利用者の同一学期・曜日・時限が埋まっている。`details.conflictingEntryId` に既存 ID を入れる |
| 500 | `INTERNAL` | サーバーで登録に失敗した |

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

置き換えの確認後に別端末で対象コマが更新される場合、PR #54 の `replace: true` は処理時点でそのコマを占有する講義を置き換える。確認時の講義 ID を条件にする契約は [Issue #21](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/21) で要確認。
