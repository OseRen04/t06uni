# backend(キャンパス授業ナビ API)

Hono(Node.js)と PostgreSQL 16 で動く API サーバー。仕様は [docs/openapi.yaml](docs/openapi.yaml)。

## 必要なもの

- Node.js 22 以上(2026-11-24 は v26.13.1 で確認)
- Docker Desktop(PostgreSQL を動かす)

## 初回の準備

リポジトリのルートで実行する。

```
npm install
docker compose up -d       # PostgreSQL を起動(compose.yaml)
npm run db:setup           # テーブルを作り、初期データを入れる
```

`db:setup` の初期データ:学期 2 件、棟 8 件、教室 79 件、授業一覧 188 件(前期・後期に同じ 94 件)、フロア案内 1 件(学部棟 1F 104)。何回流しても件数は増えない。

## 起動

```
npm run dev:api            # http://localhost:8787(ファイルを保存すると再起動する)
npm run dev                # フロント http://localhost:5173(/api と /healthz は 8787 に転送)
```

## Geoapify API キー(連携実装後)

Geoapify Routing API の連携実装後、API キーはバックエンドの環境変数 `GEOAPIFY_API_KEY` として渡す。キーをソースコードやフロントエンドの環境変数に書かない。

ローカル開発では、バックエンドを起動する PowerShell ターミナルで次を実行する。

```powershell
$env:GEOAPIFY_API_KEY = "取得したキー"
npm run dev:api
```

環境変数はその PowerShell セッションでのみ有効。新しいターミナルを開いたときは、バックエンド起動前に再設定する。Geoapify 連携は未実装のため、設定しただけでは現在の API サーバーはキーを読み込まない。

## 仮のログイン

ログインの方式(#11・#19)が決まるまで、開発中は `X-Dev-User-Id` ヘッダーで利用者を指定する。初めての ID はその場で利用者が作られる。

```
curl -H "X-Dev-User-Id: taro" http://localhost:8787/api/v1/me/timetable
```

- ヘッダーがないと `/api/v1/me/...` は `401 UNAUTHENTICATED`
- ID に使える文字は英数字・`_`・`-` の 64 文字まで
- `APP_ENV=production` ではヘッダーを無視する(`/api/v1/me/...` はすべて 401、時間割リセットは 404)

## API

| メソッド | パス | ログイン | 内容 |
| --- | --- | --- | --- |
| GET | `/healthz` | 不要 | 動作確認 |
| GET | `/api/v1/terms` | 不要 | 学期と、今日(日本時間)の学期 |
| GET | `/api/v1/buildings` | 不要 | 棟(地図の表示情報つき) |
| GET | `/api/v1/rooms?buildingId=` | 不要 | 棟の教室 |
| GET | `/api/v1/rooms/{roomId}/guide` | 不要 | 建物内の案内 |
| GET | `/api/v1/catalog?termId=` | 不要 | 授業一覧の検索 |
| GET | `/api/v1/places?q=` | 任意 | 教室・棟の検索(ログイン中は `usedBy` つき) |
| GET | `/api/v1/me` | 必要 | ログイン中の利用者 |
| GET | `/api/v1/me/timetable` | 必要 | 時間割 |
| POST | `/api/v1/me/timetable/entries` | 必要 | 講義を登録(`replace: true` で置き換え) |
| PATCH | `/api/v1/me/timetable/entries/{entryId}` | 必要 | 講義を変更 |
| DELETE | `/api/v1/me/timetable/entries/{entryId}` | 必要 | 講義を削除 |
| POST | `/api/v1/me/timetable/import` | 必要 | 端末の時間割を移す |
| POST | `/api/v1/me/timetable/reset` | 必要 | デモ用 10 件に戻す(本番以外) |

`openapi.yaml` にある `/api/v1/auth/login`・`/api/v1/auth/logout` は、ログインの方式が決まってから作る(#19)。

## テスト

```
npm run test:api
```

`campus_navi_test` という DB を毎回作り直し、`test/api.test.ts` の 39 件を流す。PostgreSQL が起動している必要がある。

## テーブルを変える

1. `migrations/` に `0002_○○.sql` のように番号を 1 つ増やしたファイルを足す(流したファイルは書き換えない)
2. `npm run db:migrate --workspace backend`

## ファイル

| ファイル | 内容 |
| --- | --- |
| `src/app.ts` | ルートのまとめ、404・500 の処理 |
| `src/routes/master.ts` | 学期・棟・教室・フロア案内 |
| `src/routes/catalog.ts` | 授業一覧の検索 |
| `src/routes/places.ts` | 教室・棟の検索 |
| `src/routes/me.ts` | 利用者と時間割 |
| `src/auth.ts` | 仮のログイン(`X-Dev-User-Id`) |
| `src/validation.ts` | 入力の検証(zod)と一覧の区切り(`limit`・`cursor`) |
| `src/errors.ts` | エラー応答 `{ error: { code, message, details } }` |
| `migrations/0001_init.sql` | テーブル 7 つ |
| `scripts/migrate.ts` / `scripts/seed.ts` | テーブル作成 / 初期データ |
