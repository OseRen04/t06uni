# 時間割リセット API 設計書

## 1. 概要

開発環境で、ログイン中の利用者の時間割をデモ用の 10 件に戻す。開発環境以外からの呼び出しは拒否する。現在のデモ用 10 件はフロントエンドの `App.tsx` にある `INITIAL_COURSES` に定義されている。

## 2. エンドポイント

| メソッド | パス | 用途 | 成功時 |
|---|---|---|---|
| `POST` | `/api/v1/me/timetable/reset` | デモ用 10 件に戻す | `200 OK` |

## 3. リクエスト

### ヘッダー

| ヘッダー | 値 | 備考 |
|---|---|---|
| `Accept` | `application/json` | JSON 応答を要求する |
| `Authorization` | API 共通認証仕様に従う | 認証方式・トークン形式は要確認 |

リクエストボディは送らない。

リクエスト例:

```http
POST /api/v1/me/timetable/reset HTTP/1.1
Accept: application/json
Authorization: Bearer <access-token>
```

## 4. レスポンス

| フィールド | 型 | 備考 |
|---|---|---|
| `reset` | boolean | リセットが完了した場合は `true` |
| `entryCount` | integer | リセット後のエントリ数。`10` |

`200 OK` の例:

```json
{
  "reset": true,
  "entryCount": 10
}
```

| HTTP ステータス | 内容 |
|---|---|
| `401 Unauthorized` | 認証情報がない、または無効 |
| `403 Forbidden` | 開発環境以外から呼び出した |

リセット対象を現在の学期に限定するか、利用者の全学期にするかは要確認。API 共通エラー形式も要確認。
