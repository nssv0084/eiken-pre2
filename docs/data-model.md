# データ設計（DynamoDB）

- 関連: [要件定義書](requirements.md)、型定義 [shared/types.ts](../shared/types.ts)

テーブルは1つ（単一テーブル設計）。キーは `pk`（パーティションキー）と `sk`（ソートキー）。一覧の取得用に GSI を1つ（`gsi1pk`, `gsi1sk`）持つ。GSI の項目は、一覧に載せたいときだけ書き込む（スパースインデックス）。

級（grade）はキーに含める。今は `pre2` だけだが、他の級を追加してもデータが混ざらない。

## エンティティ

| エンティティ | pk | sk | gsi1pk | gsi1sk | 内容 |
|---|---|---|---|---|---|
| 出題単位（Item） | `ITEM#{itemId}` | `META` | `ITEMS#{grade}#{type}#{status}` | `{createdAt}` | 問題本体。語彙・短い会話は設問1つ、長文型と長い会話（会話文で genre が dialogue）は本文と設問2〜4つ |
| ユーザー | `USER#{sub}` | `PROFILE` | `USERS#{role}` | `{username}` | ニックネーム、級、受験日、開始日、周回・日、連続学習日数、形式別の累計（全体と過去問だけ）、通知の登録（端末ごとの送信先と鍵、最大5件） |
| 日別の学習量 | `USER#{sub}` | `DAY#{date}` | — | — | 日別の解答数・正答数（形式別） |
| 解答履歴 | `USER#{sub}` | `ANS#{timestamp}#{questionId}` | — | — | 1回ごとの解答（選んだ番号、正誤、どこで解いたか） |
| 設問ごとの状態 | `USER#{sub}` | `QS#{questionId}` | `REVIEW#{sub}`（復習中のみ） | `{nextReviewDate}` | 解答回数、連続正解数、復習の予定日、最後に間違えた周回 |
| その日の学習 | `USER#{sub}` | `SESSION#{cycle}#{day}` | — | — | その日のセット構成（出題する設問のID）と、どこまで解いたか |
| 課題 | `ASSIGN#{assignId}` | `META` | `ASSIGNS` | `{createdAt}` | 課題名、出題する設問、期限、対象の生徒 |
| 課題の進み具合 | `USER#{sub}` | `ASSIGN#{assignId}` | — | — | 生徒ごとの解答状況 |
| 問題の報告 | `REPORT#{reportId}` | `META` | `REPORTS#{status}` | `{createdAt}` | 報告した生徒、設問、理由、コメント |
| 周回別の集計 | `USER#{sub}` | `CYCLE#{cycle 3桁}` | — | — | 周回ごとの形式別の解答数・正答数 |
| 問題ごとの正答率 | `ITEM#{itemId}` | `STATS` | — | — | 復習以外での解答数・正答数、確認待ちに回した日時 |
| 見本の問題 | `EXEMPLAR#{grade}#{type}` | `{itemId}` | — | — | 講師が見本にした問題の写し（作問時にAIへ渡す） |
| 講師の承認数 | `STATS` | `TEACHER_APPROVED#{grade}#{type}` | — | — | 基準合わせの進み具合 |
| 生成ジョブ | `JOB#{jobId}` | `META` | `JOBS` | `{createdAt}` | 形式、数、テーマ、状態、作れた数、費用 |
| API 使用額 | `USAGE` | `TOTAL` | — | — | 累計の費用（マイクロドル単位の整数） |
| API 使用記録 | `USAGE` | `LOG#{timestamp}` | — | — | 1回ごとのモデル、トークン数、費用 |
| 設定 | `SETTINGS` | `GLOBAL` | — | — | 予算、為替レート、アラート日数（未学習・在庫）、抜き取り確認の割合、使用モデル、過去問の比率、準2級プラスの割合 |

設問 ID は `{itemId}:{番号}` とする。長文型でも設問ごとに正誤と復習を管理できる。

### 過去問（GEN-13〜16）

- 過去問も出題単位（Item）として同じ形で持ち、`source` を `past` にする（AI問題は `ai`、手入力は `manual`）。`grade` は出題するカリキュラムの級（`pre2`）で、準2級プラスの過去問も `pre2` に入れる。
- `past` に出どころを持つ: `examGrade`（`pre2` / `pre2plus`）、`examId`（例 `2026-2`）、`examDate`、`section`（大問。例 `1`、`2A`）、`numbers`（設問ごとの問題番号。`questions` と同じ順）。
- itemId は `past-{examGrade}-{examId}-{最初の問題番号}` に固定し、取り込み直しても同じ項目を上書きする（GEN-16）。
- 解説がない設問の `explanation` は空文字。AIが作って講師の確認を待つ解説は `explanationDraft` に入れ、生徒には返さない。講師が付けたら `explanation` に移し、`explanationByAi: true` を付ける（GEN-17〜19）。
- 解説の生成ジョブは、問題の生成ジョブと同じ `JOB#{jobId}` に `kind: "past-explanations"` で持つ。`approved` に下書きを作れた題数、`rejected` に作れなかった題数を入れる。
- 生徒のプロフィールに、過去問だけの形式別の累計を `past_{形式}_total`・`past_{形式}_correct` として持つ（入れ子にしないので、前からあるプロフィールにも ADD で足せる）。AI問題の正答率は、形式別の累計（`stats`）から過去問の分を引いて出す（過去問を入れる前の解答はすべてAI問題のため）（DSH-05）。
- 過去問のデータファイルはリポジトリに入れない。取り込みスクリプトにリポジトリの外のパスを渡す（NFR-08）。

## 主な読み方

| 用途 | 読み方 |
|---|---|
| 出題できる問題の一覧 | GSI `ITEMS#{grade}#{type}#approved` を Query |
| 講師の確認待ち | GSI `ITEMS#{grade}#{type}#review` と `REPORTS#open` を Query |
| 生徒一覧（講師ダッシュボード） | GSI `USERS#student` を Query（プロフィールに集計値を持たせ、1回で表示できるようにする） |
| 学習リマインダーの送信先 | GSI `USERS#student` を Query し、プロフィールの通知の登録を使う（通知の登録は講師の画面と生徒の `GET /me` には返さない） |
| 今日の復習 | GSI `REVIEW#{sub}` を `gsi1sk <= 今日` で Query |
| 解いたことのある設問 | `USER#{sub}` を `begins_with(sk, "QS#")` で Query |
| 日別グラフ | `USER#{sub}` を `begins_with(sk, "DAY#")` で Query |

## 出題単位の状態（status）

| 状態 | 意味 | 生徒に出すか |
|---|---|---|
| `pending` | AI 検証の待ち | 出さない |
| `approved` | 出題対象 | 出す |
| `review` | 講師の抜き取り確認の対象（AI 検証には合格） | 出す |
| `reported` | 生徒から報告があり講師の確認待ち | 出さない |
| `disabled` | 無効化（AI 検証の不合格、講師が無効化） | 出さない |

`review` の問題は出題するが、講師の確認待ちの一覧に表示する（要件 3.2 の抜き取り確認）。そのため出題時は GSI を `approved` と `review` の2回 Query する。

## バックアップと削除

- ポイントインタイムリカバリを有効にする。
- テーブルはスタックを削除しても残す（RemovalPolicy.RETAIN）。
- 生徒を削除するときは、Cognito のユーザーと `USER#{sub}` の項目をすべて削除する。
