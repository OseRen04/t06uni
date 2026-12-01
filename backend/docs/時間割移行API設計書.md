# 時間割移行 API 設計書

## 1. 概要

ログインする前に端末のブラウザ(IndexedDB)に保存していた時間割を、ログイン後に利用者のアカウントへ移す API(#22)。画面はログイン直後に 1 回だけ呼ぶ。

移すときの決まりは次の 3 つ。

1. サーバーにすでに同じ学期・曜日・時限の講義がある場合は、**サーバーの講義を残し**、端末の講義は移さない(`skipped` で返す)。
2. 送った講義どうしで同じ曜日・時限が重なった場合は、**先に並んでいる方**を移し、後の方は `skipped` で返す。
3. 移した講義は授業一覧と結びつけない(`catalogId` は `null`)。端末の講義には授業一覧の ID がないため。

登録と確認は 1 つのトランザクションで行う。途中で失敗したら、1 件も移さない。

実装は `backend/src/routes/me.ts`。 [PR #54](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/54)・[PR #58](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/58)

## 2. エンドポイント

| メソッド | パス | 用途 | 成功時 | ログイン |
| --- | --- | --- | --- | --- |
| `POST` | `/api/v1/me/timetable/import` | 端末の時間割をアカウントに移す | `200 OK` | 必要 |

## 3. リクエスト

### ヘッダー

| ヘッダー | 値 | 必須 | 備考 |
| --- | --- | --- | --- |
| `Content-Type` | `application/json` | はい | |
| `Accept` | `application/json` | いいえ | |
| `X-Dev-User-Id` | 利用者 ID | 開発・テストでは必須 | 仮認証。[ログイン API 設計](ログインAPI設計書.md)を参照 |

### ボディ

| フィールド名 | 型 | 必須 | 備考 |
| --- | --- | --- | --- |
| `termId` | string | はい | 移す先の学期 ID。例: `2026-2`。`terms` にない学期は `400` |
| `entries` | object array | はい | 端末の講義。0〜25 件。空配列なら何もしない |
| `entries[].id` | string | はい | 端末での ID。例: `c1`。サーバーでは使わず、`skipped` を見分けるために返す |
| `entries[].name` | string | はい | 講義名。前後の空白を除いて 1〜100 文字 |
| `entries[].professor` | string | はい | 教員名。前後の空白を除いて 100 文字まで。空文字可 |
| `entries[].day` | integer | はい | 曜日。`0`=月 … `4`=金 |
| `entries[].period` | integer | はい | 時限。`1`〜`5` |
| `entries[].building` | string | はい | 棟名。前後の空白を除いて 1 文字以上 |
| `entries[].floor` | integer | はい | 階 |
| `entries[].roomNumber` | string | はい | 教室番号。前後の空白を除いて 1〜20 文字 |
| `entries[].color` | string | はい | `#RRGGBB` 形式。端末での色をそのまま使う |

`entries[]` は OpenAPI の `LocalCourse` に合わせる。端末の保存データに追加の項目がある場合は、上記の項目を取り出して送る。

件数の上限 25 件は、1 学期の時間割のコマ数(月〜金 × 1〜5 限)と同じ。

### リクエスト例

```http
POST /api/v1/me/timetable/import HTTP/1.1
Content-Type: application/json
Accept: application/json
X-Dev-User-Id: taro

{
  "termId": "2026-2",
  "entries": [
    { "id": "c1", "name": "マーケティング・マネジメント", "professor": "田中 教授", "day": 0, "period": 1,
      "building": "学部棟", "floor": 2, "roomNumber": "203", "color": "#F9A8D4" },
    { "id": "c3", "name": "情報処理入門", "professor": "山田 准教授", "day": 1, "period": 1,
      "building": "研究棟A", "floor": 1, "roomNumber": "105", "color": "#86EFAC" }
  ]
}
```

## 4. レスポンス

### 200 OK

| フィールド名 | 型 | 備考 |
| --- | --- | --- |
| `imported` | object array | サーバーに登録した講義。形は時間割取得 API の `entries[]`(`TimetableEntry`)と同じ。`id` はサーバーが新しく振る |
| `skipped` | object array | 移さなかった端末の講義。入力検証後の `LocalCourse` の形で返す。端末 ID を維持する |

両配列は、各配列内でリクエストに含まれていた講義の順序を維持する。

例: サーバーにすでに月曜 1 限の講義があった場合。

```json
{
  "imported": [
    {
      "id": "ent_5b0c2f1e-8a43-4d0e-9c1a-2f6d8e7b3a10",
      "termId": "2026-2",
      "catalogId": null,
      "name": "情報処理入門",
      "professor": "山田 准教授",
      "day": 1,
      "period": 1,
      "building": "研究棟A",
      "floor": 1,
      "roomNumber": "105",
      "color": "#86EFAC"
    }
  ],
  "skipped": [
    { "id": "c1", "name": "マーケティング・マネジメント", "professor": "田中 教授", "day": 0, "period": 1,
      "building": "学部棟", "floor": 2, "roomNumber": "203", "color": "#F9A8D4" }
  ]
}
```

画面は結果を次のように通知する。

```text
この端末の時間割 1 件をアカウントに移しました(1 件は重複のため移していません)
```

### エラー

エラーは共通形式 `{ "error": { "code", "message", "details" } }` で返す(`API共通仕様設計書.md`)。入力エラーは `details.fieldErrors` に項目ごとのメッセージが入る。

| HTTP ステータス | `code` | 発生条件 | `message` の例 |
| --- | --- | --- | --- |
| 400 | `VALIDATION_FAILED` | `termId` の形が違う、または `terms` にない | 学期「2030-1」はありません |
| 400 | `VALIDATION_FAILED` | `entries` が 26 件以上 | 一度に移せる講義は 25 件までです |
| 400 | `VALIDATION_FAILED` | `entries[]` の項目が足りない・範囲外(例: `period` が 6) | 時限は 1〜5 で指定してください |
| 400 | `VALIDATION_FAILED` | ボディが JSON でない | リクエストのボディが JSON の形になっていません |
| 400 | `VALIDATION_FAILED` | 開発用 ID の形式が不正 | X-Dev-User-Id は英数字・_・- の 64 文字以内で指定してください |
| 401 | `UNAUTHENTICATED` | ログインしていない | ログインしてください |
| 500 | `INTERNAL` | サーバー内部で処理に失敗した(1 件も移さない) | サーバーでエラーが起きました。時間をおいてもう一度試してください |

1 件でも入力エラーがあれば、1 件も移さない。

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "時限は 1〜5 で指定してください",
    "details": {
      "fieldErrors": [
        { "field": "entries.1.period", "message": "時限は 1〜5 で指定してください" }
      ]
    }
  }
}
```

## 未確定事項

- 端末データの保持期間と、利用者・学期ごとに初回移行を記録する方法は [Issue #22](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/22)、[Issue #24](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/24)、[Issue #74](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/74) で確認する。API の重複判定は処理時点で埋まっているコマを基準にする。再送時にコマが空いていれば、その講義を登録する。
- 端末の時間割には学期がない。移行先に現在の学期を使う案と、現在の学期がない場合の選択方法を [Issue #74](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/74) で確認する。
