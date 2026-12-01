# フロア案内取得 API 設計書

## 1. 概要

建物の入口から目的の教室までの案内を、段階ごとに返す API。フロアマップ画面(`FloorMap.tsx`)で、写真・説明・フロア図上の現在地を段階ごとに切り替えて表示するために使う(#25)。

案内のデータは教室ごとに `floor_guides` テーブルに持つ。初期データは学部棟 1F 104 講義室の 3 段階（正面玄関 → エレベーター前 → 104 講義室入口）。[システム構成](../../frontend/docs/システム構成.md)を参照する。案内のない教室には `404` を返す。

全員共通のデータなので、ログインは不要。

実装は `backend/src/routes/master.ts`。本書の元になった設計は [PR #58](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/58)、API 実装は [PR #54](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/54)。

## 2. エンドポイント

| メソッド | パス | 用途 | 成功時 | ログイン |
| --- | --- | --- | --- | --- |
| `GET` | `/api/v1/rooms/{roomId}/guide` | 指定した教室までの案内を取得する | `200 OK` | 不要 |

## 3. リクエスト

### ヘッダー

| ヘッダー | 値 | 必須 |
| --- | --- | --- |
| `Accept` | `application/json` | いいえ |

### パスパラメーター

| 名前 | 型 | 必須 | 備考 |
| --- | --- | --- | --- |
| `roomId` | string | はい | 教室 ID。`GET /api/v1/rooms` が返す `id`。初期データでの例は `room_0012` |

### クエリパラメーター・ボディ

なし。

### リクエスト例

教室 ID は、先に `GET /api/v1/rooms?buildingId=学部棟` で調べる。

```http
GET /api/v1/rooms/room_0012/guide HTTP/1.1
Accept: application/json
```

## 4. レスポンス

### 200 OK

| フィールド名 | 型 | 備考 |
| --- | --- | --- |
| `roomId` | string | リクエストで指定した教室 ID |
| `steps` | object array | 案内の段階。1 件以上。`order` の昇順 |
| `steps[].order` | integer | 何段階目か。1 から始まる |
| `steps[].title` | string | 段階の見出し。例: `学部棟の正面玄関` |
| `steps[].description` | string | 画面に出す説明文 |
| `steps[].photoUrl` | string | 目印の写真のパス。例: `/assets/genkan.png` |
| `steps[].position` | object | フロア図上の現在地マーカーの位置 `{ x, y }`(number) |

```json
{
  "roomId": "room_0012",
  "steps": [
    {
      "order": 1,
      "title": "学部棟の正面玄関",
      "description": "学部棟の西側にある正面玄関から入ります。",
      "photoUrl": "/assets/genkan.png",
      "position": { "x": 0, "y": 214 }
    },
    {
      "order": 2,
      "title": "エレベーター前",
      "description": "玄関を入って右に進むと、エレベーターがあります。",
      "photoUrl": "/assets/genkan02.png",
      "position": { "x": 26, "y": 214 }
    },
    {
      "order": 3,
      "title": "104講義室入口",
      "description": "エレベーターの向かい側が 104 講義室の入口です。",
      "photoUrl": "/assets/kougisitu.jpg",
      "position": { "x": 40, "y": 230 }
    }
  ]
}
```

### エラー

エラーは共通形式 `{ "error": { "code", "message", "details" } }` で返す(`API共通仕様設計書.md`)。

| HTTP ステータス | `code` | 発生条件 | `message` |
| --- | --- | --- | --- |
| 404 | `NOT_FOUND` | 教室 ID がない、または案内のデータがない | この教室の建物内案内はまだありません |
| 500 | `INTERNAL` | サーバー内部で処理に失敗した | サーバーでエラーが起きました。時間をおいてもう一度試してください |

教室がない場合と、教室はあるが案内がない場合を分けない。画面はどちらの場合も「この教室の建物内案内はまだありません」と表示する。

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "この教室の建物内案内はまだありません",
    "details": {}
  }
}
```

## 未確定事項

- 初期データの `position` は仮値。案内に使う図版、原点、座標単位、階をまたぐ案内の座標の持ち方を地図担当と確認する。[Issue #25](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/25)・[PR #58](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/58)
- `photoUrl` は初期データでは相対パスを返す。写真を何教室分用意するかと、配信元およびパス解決の規則を確認する。[Issue #11](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/11)・[Issue #25](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/25)・[Issue #28](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/28)
