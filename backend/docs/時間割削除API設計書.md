# 時間割削除 API 設計書

## 1. 概要

ログイン中の利用者が所有する時間割エントリを削除する。別の利用者が所有するエントリは、存在しない場合と同じ `404` で扱う。

## 2. エンドポイント

| メソッド | パス | 用途 | 成功時 |
|---|---|---|---|
| `DELETE` | `/api/v1/me/timetable/entries/{entryId}` | 指定エントリを削除する | `204 No Content` |

## 3. リクエスト

### ヘッダー

| ヘッダー | 値 | 備考 |
|---|---|---|
| `Authorization` | API 共通認証仕様に従う | 認証方式・トークン形式は要確認 |

### パスパラメーター

| フィールド | 型 | 必須 | 備考 |
|---|---|---|---|
| `entryId` | string | はい | 削除対象のエントリ ID |

リクエストボディは送らない。

リクエスト例:

```http
DELETE /api/v1/me/timetable/entries/entry-001 HTTP/1.1
Authorization: Bearer <access-token>
```

## 4. レスポンス

成功時は `204 No Content` を返し、レスポンスボディは空とする。

| HTTP ステータス | 内容 |
|---|---|
| `204 No Content` | エントリを削除した |
| `401 Unauthorized` | 認証情報がない、または無効 |
| `404 Not Found` | エントリが存在しない、または別利用者の所有である |

`204 No Content` の例:

```http
HTTP/1.1 204 No Content
```

エラー JSON の共通形式は API 共通仕様の確認が必要。
