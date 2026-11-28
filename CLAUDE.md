# 英検準2級トレーニング — AI への指示

家族向けの学習 Web アプリ（親が講師役、子どもが生徒役）。過去問は家族の私的な学習にだけ使い、データをリポジトリに入れない。保守担当は1人。詳細は docs/ を参照。

## 進め方
- 返答はすべて日本語。
- 仕様が先。機能を足すときは docs/requirements.md（と必要なら screens.md、data-model.md）を先に更新し、同じ PR でコードを変える。
- 要件には [CUR-01] のような番号を付ける。新しい要件は既存の接頭辞の続き番号で追加し、番号は使い回さない。テスト名の先頭に対応する番号を入れる（例: `it("[REV-01] 間違えたら翌日に復習", ...)`）。
- 変更は `npm run verify` が通ってから完了とする。UI を変えたら実際に画面で確認する。
- 破壊的な操作（デプロイ、データ削除、force push）は実行前にユーザーへ確認する。

## スキル（.claude/skills）
- `/review-pr` — PR を作る前に、この変更をプロジェクト固有の観点（要件との対応、認可、インフラ、生成プロンプト、画面）でレビューする。汎用のバグ検出は `/code-review`。

## hooks（.claude/hooks、.claude/settings.json）
- guard-bash: force push、--no-verify、スタックの destroy、別プロファイルでの aws/cdk、シークレット値の取得を止める。コマンド全文を見るので、ヒアドキュメントに該当の文字列が入っていても止まる。ファイルは Write ツールで書く。
- guard-secrets: アクセスキー・API キー・秘密鍵に見える文字列のファイル書き込みを止める。テストで使う偽のキーは文字列を結合して作る。
- hooks に止められたら迂回せず、理由をユーザーに伝えて指示を待つ。個人の許可ルールは .claude/settings.local.json（Git に含めない）に置く。

## コマンド
- `npm run verify` — 型チェック + ビルド + テスト + 要件トレース（CI と同じ）
- `npm run trace` — 要件とテストの対応表。テストのない要件の一覧が出る。存在しない番号を参照すると失敗する
- `npm run typecheck` / `npm test` / `npm run dev`
- `npm run deploy` — 本番へデプロイ（手元から行う場合は確認が必要）

## 構成
shared/（型・カリキュラム・日付）、backend/（Lambda、テストは backend/test）、frontend/（React + Vite）、infra/（AWS CDK）、docs/（仕様）。

## 守ること
- AWS はプロファイル `eiken`（アカウントは infra/config.ts に固定）。他のアカウントに触れない。`check-account` を迂回しない。
- API キー、アクセスキー、パスワードをコード・チャット・コミットに書かない。Anthropic の API キーは Secrets Manager。
- 問題生成は Anthropic API を直接使う（Bedrock は使わない）。費用は予算の90%で止まる。上限は設定画面で変える。
- 生成プロンプトを変えたら、少量を試し生成して品質（承認率、難易度、解説）を確認する。
- 問題データは全生徒で共有。テストで作ったデータは必ず消す。
- 学習日の区切りは日本時間の午前3時。
