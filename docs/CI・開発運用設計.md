# CI・開発運用設計

対象は [#7 フロントのテスト](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/7)、[#27 API テスト](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/27)、[#44 設計書テンプレート](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/44)、[#45 フロント CI](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/45)、[#46 バックエンド CI](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/46)、[#47 Issue・PR テンプレート](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/47)、[#48 命名規則](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/48)、[#49 PR の AI 活用](https://github.com/hs-shimadai-sisuso-t06/t06-/issues/49)。

## PR ごとの CI

`main` 宛ての PR を作成・更新したときに検査する。npm のルート lockfile を使って依存を復元し、採用する Node.js のバージョンをフロント・バックエンドでそろえる。リモート `main` のバックエンドの前提は Node.js 22 以上。[PR #54](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/54)

| 検査 | 対象と合格条件 | 現状・依存 |
| --- | --- | --- |
| フロント | Vite ビルド、TypeScript 型検査、画面・通信のテストが成功する。OpenAPI 変更時は生成型とコミット内容が一致する。 | フロントの型検査と生成コマンドの導入状況を確認してから必須にする。[フロントエンドテスト設計](../frontend/docs/フロントエンドテスト設計.md) |
| バックエンド | バックエンドの型検査、空のテスト DB への初期化、正常系とエラー応答の結合テストが成功する。 | PostgreSQL 16 のテストサービスをジョブに割り当てる。D1 を採用する場合は D1 向けジョブも設計する。[APIテスト設計](../backend/docs/APIテスト設計書.md) |
| API 契約 | OpenAPI の構文、参照、操作 ID の一意性を検査する。フロントとバックエンドが同じ契約を参照する。 | [OpenAPI](../backend/docs/openapi.yaml) の既存警告の扱いを CI 担当と決める。[PR #42](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/42) |

ルートの依存や OpenAPI が変わる場合は両方を検査する。CI の必須チェック名は変更が少ない名前にそろえ、検査の失敗ではログから失敗した工程を追えるようにする。テストジョブは隔離した一時データだけを使う。リリースの認証情報と公開手順は[本番デプロイ設計](本番デプロイ設計.md)を参照する。

## Issue と PR の記録項目

| 種別 | 記載する項目 |
| --- | --- |
| 機能・設計 Issue | 背景、対象画面・API、利用者ができること、受け入れ条件、依存 Issue、既存設計へのリンク。 |
| 不具合 Issue | 発生環境、再現操作、期待結果と実際の結果、影響範囲、確認に必要な資料。 |
| PR | 対応 Issue、修正概要、契約・DB・画面への影響、確認項目と結果、判断を求める箇所。Issue の完了条件を満たす場合は `Closes #番号` を付け、部分対応の場合は関連 Issue として参照する。 |

`#47` は GitHub 上で Closed。確認した `main` ツリーに `.github/` のテンプレート定義は見当たらないため、上表を配置時の設計案とし、配置先はリポジトリ管理者と確認する。API の設計書には既存の[バックエンド用テンプレート](../backend/docs/api設計書テンプレ.md)と[フロント用テンプレート](../frontend/docs/API通信設計書テンプレート.md)を使用する。ブランチ名とコミット接頭辞は [README の規則](../README.md) を参照する。設定や支援ツールもこのルールを参照する。

## PR での AI レビュー・競合整理

PR の担当者が AI レビューを依頼する方式を設計案とする。競合時は base と head の変更意図、対象 Issue、両変更を残す場合の確認項目を先にまとめ、作者が差分を確認して解消する。仕様の競合は関連 Issue の担当者へ確認する。AI の提案後も同じ CI とレビュールールで検査する。

PR #1 のレビュー記録には残り枠不足で Copilot レビューを開始できなかった旨がある。利用可能なアカウントと費用、Organization 設定、PR の閲覧権限を管理者と確認する。枠がない場合も手動レビューと CI を使う。[PR #1](https://github.com/hs-shimadai-sisuso-t06/t06-/pull/1)
