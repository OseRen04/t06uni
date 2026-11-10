# キャンパス授業ナビ

フロントエンドと、今後バックエンドを開発するためのフォルダを分けたモノレポです。

```text
t06uni/
├── frontend/           # React / Vite アプリ・画像・資料・設定
├── backend/            # 空フォルダ（実装なし）
├── package.json        # ワークスペース共通の操作
└── package-lock.json   # npm の依存関係を一括管理
```

## 起動とビルド

リポジトリのルートで実行します。

```bash
npm ci
npm run dev
npm run build
```

ビルド結果は `frontend/dist/` に出力します。`cd frontend` して `npm run dev`・`npm run build` を実行することもできます。依存パッケージのインストールはルートで行ってください。

フロントエンドに依存パッケージを追加する場合：

```bash
npm install <package> --workspace frontend
```

アプリの仕様・資料は [frontend/README.md](frontend/README.md) を参照してください。

`backend` は空のため Git では追跡されません。クローン先で必要になった際は `mkdir backend` で作成してください。
