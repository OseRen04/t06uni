# API 設計:GET /api/v1/places(教室・棟の自由検索)

作成日: 2026-11-17 / 対象イシュー: #18 / 関係するイシュー: #4、#5、#14、#15、#19

## 1. 概要

「教室・棟を探す」画面([CampusSearchScreen.tsx](../../frontend/src/app/components/CampusSearchScreen.tsx))の検索を、画面の中の処理([places.ts](../../frontend/src/app/data/places.ts) の `searchPlaces()`)からサーバーの API に移す。

| 項目 | 今(画面の中で検索) | この API にしたあと |
| --- | --- | --- |
| 検索の対象 | `campus.ts` の棟 8 件と、`catalog.ts`・時間割に出てくる教室 | `buildings`・`rooms` と、ログイン中の利用者の時間割（`timetable_entries`）に出てくる教室 |
| 該当なし | 入力した文字で模擬の教室を 1 件作って返す(`mockPlace()`) | 空の配列を返す |
| 棟を選んで探す | 棟のボタンを押すと、検索欄に棟名が入る(#5 の問題) | `buildingId` で棟を絞り込み、`q` で教室を探せる |
| 教室を使う講義 | 画面が時間割から探す | ログイン中は `usedBy` に入れて返す |

使う場面は次の 3 つ。

1. 検索欄に「104」「学部棟」「研究棟A 2F」などを入れて「検索」を押す → `GET /api/v1/places?q=...`
2. 「棟から探す」で棟を押す → `GET /api/v1/places?buildingId=学部棟`(その棟と、その棟の教室すべて)
3. 棟を選んだまま教室番号を入れて検索する(#5)→ `GET /api/v1/places?buildingId=学部棟&q=104`

結果を階ごとにまとめて表示する #4 は、レスポンスの `floor` を使って画面側でまとめる。API は階ごとに分けた形では返さない(並び順はすでに階の順になっている)。

## 2. エンドポイント

| 項目 | 値 |
| --- | --- |
| メソッド | `GET` |
| パス | `/api/v1/places` |
| ログイン | 任意。開発・テストでは仮認証を使用できる。[ログイン API 設計](ログインAPI設計書.md)を参照 |
| 実装 | PR #54 の `backend/src/routes/places.ts`。`backend/src/app.ts` で登録する |

## 3. リクエスト

### ヘッダー

| 名前 | 必須 | 内容 |
| --- | --- | --- |
| `X-Dev-User-Id` | 任意 | 開発・テストで使用する仮認証。OpenAPI の `session` Cookie は本認証の案 |

ボディはない(`GET` のため)。

### クエリパラメータ

| 名前 | 型 | 必須 | 例 | 内容 |
| --- | --- | --- | --- | --- |
| `q` | string | `buildingId` がないときは必須 | `104`、`研究棟A 2F` | 検索語。50 文字まで。空白のみなら省略と同じ扱い |
| `buildingId` | string | 任意 | `学部棟` | この棟と、この棟の教室だけを返す。空文字は `400` |
| `termId` | string | 任意 | `2026-2` | `usedBy` に使う時間割の学期。省略時は `/api/v1/terms` の `current`。`current: null` ならマスターデータのみを検索する |

空白以外の `q` と `buildingId` のどちらもなければ `400 VALIDATION_FAILED` を返す。明示した `termId` はログイン状態にかかわらず検証する。

### 検索語の扱い

今の `searchPlaces()` と同じ規則にし、全角・半角の違いだけを新しく吸収する。

| 規則 | 例 |
| --- | --- |
| 前後の空白を消し、全角・半角のスペースで語に分ける | `"研究棟A　2F"` → `["研究棟a", "2f"]` |
| 英字は小文字にそろえる | `"L101"` と `"l101"` は同じ |
| **新規**:Unicode の NFKC で正規化してから比べる(全角の数字・英字を半角にする) | `"１０４"` は `"104"` と同じ |
| すべての語が、次の 5 つのどれかに部分一致すれば当たり | 教室名(`104号室`)、棟名(`学部棟`)、教室番号(`104`)、`1F`、`1階` |

棟そのもの(教室ではない行)は、棟名だけで比べる。

例:`q=学部棟 1F` は「学部棟」と「1F」の両方に一致する行を返すので、学部棟の 1 階の教室が当たる。学部棟そのものは「1F」に一致しないので返さない。

### サンプル

```
GET /api/v1/places?q=%E7%A0%94%E7%A9%B6%E6%A3%9FA        (q=研究棟A)
GET /api/v1/places?buildingId=%E5%AD%A6%E9%83%A8%E6%A3%9F (buildingId=学部棟)
GET /api/v1/places?buildingId=%E5%AD%A6%E9%83%A8%E6%A3%9F&q=104
```

## 4. レスポンス

### 成功(200)

```json
{
  "query": { "q": "研究棟A", "buildingId": null, "tokens": ["研究棟a"] },
  "total": 3,
  "items": [
    { "kind": "building", "key": "b-研究棟A", "title": "研究棟A", "buildingId": "研究棟A" },
    { "kind": "room", "key": "r-room_0040", "roomId": "room_0040", "title": "103号室",
      "buildingId": "研究棟A", "floor": 1, "roomNumber": "103",
      "usedBy": [{ "entryId": "ent_0007", "name": "データ分析", "day": 4, "period": 2 }] },
    { "kind": "room", "key": "r-room_0041", "roomId": "room_0041", "title": "105号室",
      "buildingId": "研究棟A", "floor": 1, "roomNumber": "105" }
  ]
}
```

#### 全体

| フィールド | 型 | 備考 |
| --- | --- | --- |
| `query.q` | string \| null | 受け取った `q`(前後の空白を消したもの) |
| `query.buildingId` | string \| null | 受け取った `buildingId` |
| `query.tokens` | string[] | 正規化したあとの検索語。画面は一致した部分の強調表示(`Highlight`)にこれを使う |
| `total` | number | `items` の件数 |
| `items` | Place[] | 並び順は下の「並び順」のとおり |

#### items の 1 件(Place)

| フィールド | 型 | 備考 |
| --- | --- | --- |
| `kind` | `"building"` \| `"room"` | 棟そのものか、教室か |
| `key` | string | 一覧の中で重ならない値。React の `key` に使う。棟は `b-棟名`、教室一覧の教室は `r-教室ID`、時間割だけにある教室は `u-棟名-階-教室番号` |
| `title` | string | 画面に出す名前。棟は棟名、教室は `formatRoom()` と同じ規則(`104` → `104号室`、`アリーナ` はそのまま) |
| `buildingId` | string | 棟名。教室の行にも必ず入れる(フィードバック No.7:どの棟の教室か分かるように) |
| `roomId` | string \| null | 教室一覧(`rooms`)の ID。時間割だけにある教室(利用者が自分で入れた教室)は `null`。`kind: "building"` では出さない |
| `floor` | number | 教室のみ。階 |
| `roomNumber` | string | 教室のみ。教室番号 |
| `usedBy` | UsedBy[] | 教室のみ、ログイン中のみ。その教室を使う自分の講義。1 件もなければ出さない |

#### usedBy の 1 件

| フィールド | 型 | 備考 |
| --- | --- | --- |
| `entryId` | string | 時間割の講義の ID(`timetable_entries.id`) |
| `name` | string | 講義名 |
| `day` | number | 0=月 … 4=金 |
| `period` | number | 1〜5 |

今の画面は「時間割:データ分析(金曜 2限)」と表示しているので、講義名だけでなく曜日・時限も返す。

#### 並び順(今の `searchPlaces()` と同じ)

1. 棟の順(`buildings.sort_order`。`campus.ts` の並びと同じ)
2. 同じ棟の中では、棟そのもの → 教室
3. 教室は階の小さい順
4. 同じ階では教室番号の自然順(`localeCompare(…, "ja", { numeric: true })`。`101` → `102` → `110`、`L101` は数字の教室のあと)

#### 該当なし(200)

```json
{ "query": { "q": "zzz", "buildingId": null, "tokens": ["zzz"] }, "total": 0, "items": [] }
```

画面は「『zzz』に当たる教室・棟はありません」と表示する。模擬の教室は出さない。

### エラー

形式は [API 共通仕様](API共通仕様設計書.md)に従う。

| HTTP | code | 起きる場面 | message の例 |
| --- | --- | --- | --- |
| 400 | `VALIDATION_FAILED` | `q` も `buildingId` もない | 教室名か棟の名前を入れてください |
| 400 | `VALIDATION_FAILED` | `q` が 50 文字を超える | 検索語は 50 文字までにしてください |
| 400 | `VALIDATION_FAILED` | `termId` の形式が不正、または `terms` にない | 学期「2030-1」はありません |
| 400 | `VALIDATION_FAILED` | `buildingId` が空文字、または開発用 ID の形式が不正 | buildingId を指定してください |
| 404 | `NOT_FOUND` | `buildingId` が `buildings` にない | 棟「第9棟」はありません |
| 500 | `INTERNAL` | サーバーで読み込みに失敗した | サーバーでエラーが起きました。時間をおいてもう一度試してください |

`q` に当たるものがないのはエラーにしない(200 で空の配列)。

### キャッシュ

| 状態 | `Cache-Control` | 理由 |
| --- | --- | --- |
| ログインしていない | `public, max-age=300` | 棟・教室の一覧は全員共通で、変わるのはシード(#14)やシラバスの取り込み(#26)のときだけ |
| ログイン中 | `private, no-store` | `usedBy` に本人の時間割が入る |

## 5. 処理の流れ

1. `q`、`buildingId`、`termId` を検証する。明示した `termId` の存在も確認する。
2. 仮認証で利用者を特定する。棟を指定していれば、その棟のマスター情報だけを読み込む。指定の棟がなければ `404` を返す。
3. 利用者と学期が分かる場合は、その利用者・学期の時間割を読み込む。同じ棟・階・教室番号で教室をまとめ、曜日・時限順の `usedBy` を付ける。マスターにない教室の `roomId` は `null` とする。
4. 検索語で絞り込み、棟の表示順・階・教室番号の順で返す。マスターにない棟の教室は既知の棟の後ろに置く。

開発用の Hono/PostgreSQL 実装は [PR #54](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/54) を参照する。

## 6. 画面側の変更(#5・#4 と合わせて行う)

| ファイル | 変更 |
| --- | --- |
| `CampusSearchScreen.tsx` | `searchPlaces()` の代わりに API を呼ぶ。棟のボタンは検索欄に棟名を入れず、`buildingId` として持つ(#5) |
| `CampusSearchScreen.tsx` | 教室を `floor` ごとにまとめて表示する(#4) |
| `CampusSearchScreen.tsx` | 「時間割:○○」の表示は、ログイン中は `usedBy`、ログイン前は今と同じく手元の時間割から作る |
| `places.ts` | API に切り替えたら `searchPlaces()`・`buildPlaces()` を消す |
| `mockCourses.ts` | `mockPlace()` を消す |
| 読み込み中・通信エラー | 「検索しています…」を表示する。失敗したら「検索できませんでした。通信状態を確かめて、もう一度試してください」と表示し、`role="status"` で読み上げる |

## 7. テスト(完了条件)

#14 のシードデータに対して確かめる。

| No. | リクエスト | 期待する結果 |
| --- | --- | --- |
| 1 | `q=研究棟A` | 1 件目が棟「研究棟A」、続いて研究棟A の教室だけが階 → 教室番号の順に並ぶ(#18 の完了条件) |
| 2 | `q=104` | 教室番号に「104」を含む教室だけ。棟は含まない |
| 3 | `q=１０４`(全角) | No.2 と同じ結果 |
| 4 | `q=学部棟 1F` | 学部棟の 1 階の教室だけ。棟「学部棟」は含まない |
| 5 | `buildingId=学部棟` | 棟「学部棟」と、学部棟の教室すべて |
| 6 | `buildingId=学部棟&q=104` | 学部棟の 104 だけ(#5) |
| 7 | `q=zzz` | 200、`items` は空 |
| 8 | パラメータなし | 400 `VALIDATION_FAILED` |
| 9 | `q=` に 51 文字 | 400 `VALIDATION_FAILED` |
| 10 | `buildingId=第9棟` | 404 `NOT_FOUND` |
| 11 | ログインせずに `q=103` | どの教室にも `usedBy` がない。`Cache-Control: public, max-age=300` |
| 12 | ログインして `q=103`(時間割に研究棟A 103 の講義あり) | 研究棟A 103 の `usedBy` にその講義が入る。`Cache-Control: private, no-store`（開発・テストでは仮認証で確認） |
| 13 | ログインして、時間割に自分で入れた教室(`rooms` にない)の番号で検索 | その教室が `roomId: null`、`key: "u-…"` で返る（開発・テストでは仮認証で確認） |

シードによって検索結果の件数が変わるため、ここでは棟・階・教室番号と並び順を確認する。

## 8. 決めていないこと

| No. | 事項 | 決める場所 |
| --- | --- | --- |
| 1 | 本番の認証方式と、利用者固有の検索結果をキャッシュから取り違えないための運用 | #19・#28 |
| 2 | 教室の別名(「L101」を「図書館講義室」とも呼ぶ など)で検索できるようにするか。するなら `rooms` に `aliases` 列を足す | #11 |
