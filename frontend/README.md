# キャンパス授業ナビ(仮)

公開版は空の時間割から始まり、授業・棟・教室の検索には同じオリジンの `/api/v1` を使う。APIへの接続に失敗した場合は再試行できる。ローカルでは `npm run build` でもデモデータを使う。公開版と同じ設定でビルドするには `CAMPUS_HOSTED=1 npm run build` を実行する。


時間割から授業を選ぶだけで、現在地から建物までの道順と、建物内の教室の位置を続けて確認できるモバイル向け Web アプリのプロトタイプ。

対象ユーザーは、大学内で授業間を移動する学生(特に新入生や、初めて使う教室が多い学生)。詳しい背景・課題設定は [docs/t06中間報告.md](docs/t06中間報告.md) を参照。

## アプリのスクショ

| 時間割画面 | キャンパスマップ画面 | フロア案内画面 |
| --- | --- | --- |
| ![時間割画面](画面遷移図/home.png) | ![キャンパスマップ画面](画面遷移図/campusMap.png) | ![フロア案内画面](画面遷移図/floor_01.png) |
| 曜日・時限ごとに授業を表示し、授業の検索・登録と、教室・棟の検索ができる。 | 選んだ授業の建物までの道順と、現在地からの徒歩時間(例: 徒歩約3分)を表示する。 | 目的の教室がある棟・階のフロアマップを表示する(フロアマップのデータは未作成)。 |

全画面の遷移をまとめた図は [画面遷移図/画面遷移図.png](画面遷移図/画面遷移図.png)。スクショと遷移図は MVP 確定前の版で、フロア案内画面の写真と3ステップ案内は現在のアプリにはない。

## 仕様(MVPの必須機能)

MVP 最終決定の項目と、それを実装している場所。

### 時間割

| MVP 項目 | 内容 | 実装 |
| --- | --- | --- |
| 時間割の作成と編集 | 講義は「授業を検索/登録する」画面から登録する(時間割画面の「授業を検索/登録する」ボタンか、空きコマをタップ)。時間割画面の「削除」ボタンで削除モードにし、講義の右上の×で削除する(確認ダイアログあり)。削除モード中に講義をタップすると編集画面に移り内容を変更できる。同じ曜日・時限への重複登録はできない | [Timetable.tsx](src/app/components/Timetable.tsx)、[CourseEditScreen.tsx](src/app/components/CourseEditScreen.tsx) |
| 授業登録検索(授業名、曜日、何コマ、教授の名前) | 別画面の「授業を検索/登録する」で、授業名・曜日・何コマ・教員名の4つの条件を指定して「検索」を押すと(授業名・教員名の入力中は Enter でも可)結果が出て、結果の「登録」ボタンで時間割に入れる。検索を押すまで結果は出さない。条件は組み合わせられ、空きコマから開いたときはその曜日・時限が最初から選ばれている(結果は検索を押してから出る)。結果は曜日・時限ごとにまとめ、最初は空いているコマの授業だけを表示する(「空きコマのみ」を外すと登録済みのコマも出る)。一致した文字は黄色で強調する。ローカルでは、該当が3件未満のときは検索条件どおりの模擬の授業を自動で作って結果に出す | [CourseSearchScreen.tsx](src/app/components/CourseSearchScreen.tsx)、[catalog.ts](src/app/data/catalog.ts)、[mockCourses.ts](src/app/data/mockCourses.ts) |
| 時間割表に講義名, 講義室, 棟, 階層を表示 | 各セルに講義名・棟・階・教室番号を表示する | [Timetable.tsx](src/app/components/Timetable.tsx) |
| キャンパス自由検索(教室名, 棟の名前) | 時間割画面の「教室・棟を探す」ボタンから別画面を開き、教室名・棟の名前を入れて「検索」を押すか、「棟から探す」の棟を選ぶ。結果は棟ごとにまとめ、時間割で使っている教室には授業名を添える。結果をタップするとキャンパスマップを開き、戻ると検索結果に戻る。ローカルでは、該当がないときは入力した名前の模擬の教室を出す | [CampusSearchScreen.tsx](src/app/components/CampusSearchScreen.tsx)、[places.ts](src/app/data/places.ts) |
| 曜日時間のフォーマット | 曜日・時限・時刻の表記を「木曜 1限 8:50–10:20」の形にそろえる。表記は1つのファイルの関数で作る | [schedule.ts](src/app/lib/schedule.ts) |

### キャンパスマップ

| MVP 項目 | 内容 | 実装 |
| --- | --- | --- |
| 現在地(GPS) | ブラウザの位置情報(Geolocation API)で現在地を取り、地図上に表示する。位置情報が許可されていない・キャンパスの外にいる・取得できないときは、正門を仮の現在地にして理由を表示する | [useCampusLocation.ts](src/app/hooks/useCampusLocation.ts) |
| 大学マップ | 建物・道路・緑地を描いたキャンパスマップ。目的の建物を強調し、ピンを立てる | [CampusMap.tsx](src/app/components/CampusMap.tsx)、[campus.ts](src/app/data/campus.ts) |
| 方角 | 北を示す方位磁針に加え、スマホの方角センサーで向いている方角を現在地マーカーに扇形で表示する。iPhone の Safari では「向いている方角を表示」ボタンを押して許可する。PC では表示されない | [useCampusLocation.ts](src/app/hooks/useCampusLocation.ts)、[CampusMap.tsx](src/app/components/CampusMap.tsx) |
| 案内経路 | 現在地から目的の建物の入口まで、道路に沿った最短経路を描き、徒歩時間を計算する | [campus.ts](src/app/data/campus.ts) の `findRoute` |

### フロアマップ

| MVP 項目 | 内容 | 実装 |
| --- | --- | --- |
| フロアマップ | **未実装(データ待ち)**。画面には「ここにフロアマップを表示」という枠と、行き先の棟・階・教室だけを表示している | [FloorMap.tsx](src/app/components/FloorMap.tsx) |
| 目的の教室のピン | **未実装(データ待ち)**。フロアマップのデータができたら、教室番号で部屋を探してピンを立てる | [FloorMap.tsx](src/app/components/FloorMap.tsx) |

### 現在の制約

| 制約 | 対応方法 |
| --- | --- |
| キャンパスマップは架空の配置で、GPS の緯度経度との対応が未設定(`CAMPUS_GEO = null`)。このため今は常に正門を起点に案内する | [campus.ts](src/app/data/campus.ts) の `CAMPUS_GEO` に、地図の北端・南端の緯度と西端・東端の経度を入れる |
| フロアマップのデータがまだない | 棟・階ごとの部屋の配置データを用意する |
| 授業一覧はダミーデータ(手書きのサンプル19件と、各曜日・各コマ3件ずつの自動生成で計94件)。検索結果が3件未満のときは模擬の授業を自動で作る | [catalog.ts](src/app/data/catalog.ts) を実際のシラバスのデータに置き換え、[mockCourses.ts](src/app/data/mockCourses.ts) の模擬データを外す |
| 時間割の変更はページを開いている間だけ保持され、再読み込みすると初期状態に戻る | 保存(永続化)は未実装 |
| スマホのブラウザで位置情報と方角センサーを使うには HTTPS で配信する必要がある(PC の `localhost` は例外) | 公開するときは HTTPS のホスティング(Vercel、Netlify、GitHub Pages など)を使う |

発展機能の検討リストは [docs/t06中間報告.md](docs/t06中間報告.md) の「発展機能として検討するもの」を参照。

## アクセシビリティ(WCAG 2.2 AA)

すべての画面を WCAG 2.2 の AA に沿って作っている。axe-core(WCAG 2.2 A/AA のルール)で全画面を確認し、違反 0 件。

| 達成基準 | このアプリでの対応 |
| --- | --- |
| 1.1.1 非テキストコンテンツ | キャンパスマップの図に、道順と徒歩時間を文章で付けている。飾りのアイコンは読み上げない |
| 1.3.1 情報及び関係性 | 時間割は表(行=時限、列=曜日)として読み上げる。入力欄と見出しを結び付け、選択肢はグループとして伝える |
| 1.4.3 / 1.4.11 コントラスト | 文字は 4.5:1 以上、入力欄の枠などの部品は 3:1 以上の色にしている |
| 1.4.10 リフロー | 幅 320px でも横スクロールが出ない。スマホでは端末風の枠と飾りの時刻を出さない |
| 2.2.2 一時停止 | 現在地の円は 1 回だけ脈打って止まる。OS の「視差効果を減らす」設定ではアニメーションを減らす |
| 2.4.2 / 2.4.3 タイトル・フォーカス順序 | 画面ごとにページタイトルを変え、画面を開いたら見出しにフォーカスを移す |
| 2.4.7 / 2.4.11 フォーカス | キーボード操作中は 3px の青い枠を出す。固定の見出しでフォーカスが隠れないようにしている |
| 2.5.8 ターゲットサイズ | 押せる部品は 24px 以上(削除ボタン、入力を消す×など) |
| 3.3.1 / 3.3.4 エラー・誤操作の防止 | 講義の削除は確認ダイアログを出す。保存できないときは理由を文字で示し、問題の欄へフォーカスを移す |
| 4.1.2 / 4.1.3 名前・役割・状態、ステータスメッセージ | 選択中の選択肢は aria-pressed で伝える。登録・保存・削除の結果と検索件数は読み上げる |

## ドキュメントの在処

| ドキュメント | 内容 |
| --- | --- |
| [docs/t06中間報告.md](docs/t06中間報告.md) | 対象ユーザー・課題設定・MVP機能・利用フローを含む中間報告書 |
| [docs/中間報告改良版.md](docs/中間報告改良版.md) | 中間報告の改良版 |
| [docs/システム構成.md](docs/システム構成.md) | 画面構成、入力・処理・出力、案内に使う情報の一覧 |
| [docs/利用フロー.md](docs/利用フロー.md) | 利用者が時間割から講義室入口に着くまでの操作フロー |
| [docs/スライド.md](docs/スライド.md) | 発表用スライドのMarkdownソース(Marp形式) |
| [docs/仕様更新_フィードバック反映.md](docs/仕様更新_フィードバック反映.md) | 2026-10-20 のフィードバック(付箋5枚・意見7件)をもとにした仕様の更新案と未確定事項 |
| [docs/pdf/](docs/pdf/) | 上記ドキュメントをまとめたPDF(例: 利用フローとシステム構成.pdf) |
| [guidelines/Guidelines.md](guidelines/Guidelines.md) | UI実装のガイドライン |
| [ATTRIBUTIONS.md](ATTRIBUTIONS.md) | 使用素材のクレジット |

## 起動方法

```bash
cd ..        # frontendからリポジトリのルートへ移動
npm ci       # 依存パッケージのインストール
npm run dev  # 開発サーバーを起動(Vite)
```

本番ビルドはルートで `npm run build`（`frontend/dist/` に出力）。`frontend` 内から `npm run dev`・`npm run build` を実行することもできる。

### Geoapify の周辺地図

松江キャンパスの周辺地図にはブラウザ公開用のタイル専用キーを使う。Vercel の `t06uni` の Production に `VITE_GEOAPIFY_API_KEY` を設定して再デプロイする。Geoapify 側では `https://t06uni.vercel.app/` を許可リファラーに設定する。徒歩経路用のサーバーキーはバックエンドで管理する。

キーが未設定の場合は構内案内図を表示する。周辺地図から「構内案内図を表示」を押すと、従来の棟案内に切り替わる。

### PWA

iPhone では Safari の共有メニューから「ホーム画面に追加」を選び、「ウェブアプリとして開く」が表示されたらオンにする。Android の Chrome ではメニューから「ホーム画面に追加」→「インストール」を選ぶ。

オンラインで一度開いて画面のキャッシュが完了すると、オフラインでもアプリを起動できる。授業一覧と時間割は同梱のサンプルデータを使い、時間割の編集は再起動すると初期状態に戻る。

## Skillについて

リポジトリのルートにある `.claude/skills/` に、Claude Code がドキュメント作成時に使うSkillを用意している。HTML → PPTXはCodex向けの `.agents/skills/` からも利用できる。

| Skill | 用途 |
| --- | --- |
| [concrete-writing](../.claude/skills/concrete-writing/SKILL.md) | 報告書やREADMEなどを書く際に「様々な」「適切に」のような抽象表現を検出し、数値・固有名詞を伴う具体的な表現に置き換える。 |
| [md-to-pdf](../.claude/skills/md-to-pdf/SKILL.md) | Markdownドキュメントを headless Chrome でPDF化する。`scripts/md_to_pdf/run.sh` を使い、表紙・目次付きのA4 PDFを `docs/pdf/` に生成する。 |
| [html-to-pptx](../.claude/skills/html-to-pptx/SKILL.md) | HTML/CSSスライドを編集可能なPowerPointに変換する。導入とCLIは [ルートREADME](../README.md)、調査結果と制約は [変換ドキュメント](../docs/html-to-pptx.md) を参照。 |

## 使用技術

| 分類 | 技術 |
| --- | --- |
| フレームワーク | React 18, Vite 6 |
| 言語 | TypeScript |
| スタイリング | Tailwind CSS 4, `@tailwindcss/vite` |
| UIコンポーネント | Radix UI, MUI (`@mui/material`), shadcn系コンポーネント一式(`src/app/components/ui/`) |
| フォーム | react-hook-form |
| ルーティング | react-router |
| その他 | lucide-react(アイコン)、sonner(トースト通知)、recharts(グラフ)、date-fns |
| 位置情報 | ブラウザの Geolocation API(現在地)、DeviceOrientationEvent(方角) |
| PDF生成 | Node.js + marked + headless Chrome(`scripts/md_to_pdf/`) |

このプロジェクトは Figma Make で生成したコードバンドルを起点にしている。元デザインは [Figma](https://www.figma.com/design/cpKA0CQzFXUiVBOxrLYnWk/%E3%83%A2%E3%83%90%E3%82%A4%E3%83%AB%E3%83%9E%E3%83%83%E3%83%97%E3%83%97%E3%83%AD%E3%83%88%E3%82%BF%E3%82%A4%E3%83%97) を参照。
