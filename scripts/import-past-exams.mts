// 過去問（回ごとのJSON）を本番のテーブルに取り込む（GEN-13〜16）。データファイルはリポジトリの外に置く（NFR-08）
// 例: npx tsx scripts/import-past-exams.mts --dry-run C:/Users/.../eiken_pre2_2026-2.json
//     npx tsx scripts/import-past-exams.mts C:/Users/.../eiken_pre2_*.json
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { config } from "../infra/config";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const files = args.filter((a) => !a.startsWith("--"));
if (files.length === 0) {
  console.error("取り込むJSONファイルを指定してください（--dry-run で書き込まずに確認）");
  process.exit(1);
}

const { PastExamFile, convertPastExam, mergeReimport } = await import("../backend/src/lib/past-exams");
const { QUESTION_TYPE_LABELS } = await import("../shared/types");

const now = new Date().toISOString();
const converted = files.map((f) => {
  const parsed = PastExamFile.safeParse(JSON.parse(readFileSync(f, "utf8")));
  if (!parsed.success) {
    console.error(`${basename(f)}: 形式が違います: ${parsed.error.issues[0]?.path.join(".")} ${parsed.error.issues[0]?.message}`);
    process.exit(1);
  }
  const { items, errors } = convertPastExam(parsed.data, now);
  const counts = new Map<string, number>();
  for (const i of items) counts.set(i.type, (counts.get(i.type) ?? 0) + i.questions.length);
  const summary = [...counts].map(([t, n]) => `${QUESTION_TYPE_LABELS[t as keyof typeof QUESTION_TYPE_LABELS]} ${n}問`).join("、");
  console.log(`${basename(f)}（${parsed.data.grade} ${parsed.data.exam_id}）: ${items.length}題 — ${summary}`);
  for (const e of errors) console.log(`  取り込まない: ${e}`);
  return items;
});

if (dryRun) {
  console.log("ドライランのため、書き込んでいません。");
  process.exit(0);
}

execFileSync("npm", ["run", "check-account", "-w", "infra", "--silent"], { stdio: "inherit", shell: true });
process.env.AWS_PROFILE = config.awsProfile;
process.env.AWS_REGION = config.region;
process.env.TABLE_NAME = execFileSync(
  "aws",
  ["cloudformation", "describe-stacks", "--stack-name", "EikenApp", "--profile", config.awsProfile, "--region", config.region,
    "--query", "Stacks[0].Outputs[?OutputKey=='TableName'].OutputValue", "--output", "text"],
  { encoding: "utf8", shell: true },
).trim();
if (!process.env.TABLE_NAME) throw new Error("EikenApp スタックの TableName が見つかりません");

// TABLE_NAME を設定してから読み込む（db.ts は読み込んだ時点の値を使う）
const { getItem, putItem } = await import("../backend/src/lib/items");
let written = 0;
for (const item of converted.flat()) {
  await putItem(mergeReimport(await getItem(item.id), item));
  written++;
}
console.log(`${written}題を書き込みました（同じ回・問題番号は上書き）。`);
