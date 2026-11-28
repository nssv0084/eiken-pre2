import { useEffect, useState } from "react";
import {
  QUESTION_TYPE_LABELS,
  QUESTION_TYPES,
  REPORT_REASON_LABELS,
  sourceLabel,
  type Item,
  type ItemStatus,
  type QuestionType,
} from "../../../../shared/types";
import { api } from "../../api";

const STATUS_LABELS: Record<ItemStatus, string> = {
  review: "確認待ち",
  approved: "出題中",
  reported: "報告あり",
  disabled: "無効",
  pending: "検証待ち",
};

const STATUS_ORDER: ItemStatus[] = ["review", "approved", "reported", "disabled"];

const FOCUS_LABELS = { word: "単語", idiom: "熟語", grammar: "文法" } as const;

const DIFFICULTY_LABELS: Record<number, string> = {
  1: "1 易しすぎる",
  2: "2 やや易しい",
  3: "3 標準",
  4: "4 やや難しい",
  5: "5 難しすぎる",
};

const hasDraft = (item: Item) => item.questions.some((q) => q.explanationDraft);

function ItemCard({ item, onChange, onEdit }: { item: Item; onChange: (item: Item) => void; onEdit: (id: string, editing: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const drafted = hasDraft(item);
  const [drafts, setDrafts] = useState(() => item.questions.map((q) => q.explanationDraft ?? ""));
  const editDraft = (i: number, text: string) => {
    const next = drafts.map((d, j) => (j === i ? text : d));
    setDrafts(next);
    onEdit(item.id, next.some((d, j) => d !== (item.questions[j].explanationDraft ?? "")));
  };

  const review = async (body: { status?: "approved" | "disabled"; exemplar?: boolean; explanations?: string[]; discardExplanations?: boolean }) => {
    setBusy(true);
    setError("");
    try {
      const res = await api<{ item: Item }>("PUT", `/admin/items/${item.id}`, body);
      onChange(res.item);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="card stack">
      <div className="row between wrap">
        <span className="muted small">
          {item.focus && `${FOCUS_LABELS[item.focus]} ・ `}
          {item.topic} ・ {new Date(item.createdAt).toLocaleDateString("ja-JP")}
        </span>
        <span className="row">
          {item.source === "past" && <span className="badge subtle">{sourceLabel(item, 0).replace(/ \(\d+\)$/, "")}</span>}
          {item.exemplar && <span className="badge">見本</span>}
          <span className="badge subtle">{STATUS_LABELS[item.status]}</span>
        </span>
      </div>
      {item.title && <h3 className="item-title">{item.title}</h3>}
      {item.passage && (
        <details>
          <summary>本文を表示</summary>
          <p className="passage">{item.passage}</p>
        </details>
      )}
      {item.questions.map((q, i) => (
        <div key={q.id} className="stack-sm">
          <p className="stem">
            {item.questions.length > 1 && <strong>設問{i + 1}　</strong>}
            {item.past && <span className="muted">({item.past.numbers[i]}) </span>}
            {q.stem}
          </p>
          <ol className="choices">
            {q.choices.map((c, j) => (
              <li key={j} className={j === q.answerIndex ? "correct" : undefined}>
                {c}
              </li>
            ))}
          </ol>
          {drafted ? (
            <label className="field">
              <span className="small">AIが作った解説（直してから付けられます）</span>
              <textarea rows={6} value={drafts[i]} onChange={(e) => editDraft(i, e.target.value)} />
            </label>
          ) : q.explanation ? (
            <p className="explanation">
              {q.explanationByAi && <span className="badge subtle">AIによる解説</span>} {q.explanation}
            </p>
          ) : (
            <p className="muted small">解説なし</p>
          )}
        </div>
      ))}
      {item.explanationNote && <p className="error small">AIからの注意: {item.explanationNote}</p>}

      <dl className="checks small">
        {item.difficulty !== undefined && (
          <>
            <dt>AIの難しさ判定</dt>
            <dd>{DIFFICULTY_LABELS[item.difficulty] ?? item.difficulty}</dd>
          </>
        )}
        {item.level && (
          <>
            <dt>語彙レベル</dt>
            <dd className={item.level.verdict === "pass" ? undefined : "error"}>{item.level.notes.join(" / ")}</dd>
          </>
        )}
        {item.verification?.notes && (
          <>
            <dt>AI検証</dt>
            <dd className={item.verification.passed ? undefined : "error"}>{item.verification.notes}</dd>
          </>
        )}
        {item.usageNote && (
          <>
            <dt>生徒の正答率</dt>
            <dd className="error">{item.usageNote}</dd>
          </>
        )}
        {item.reports?.map((r, i) => (
          <span key={i} style={{ display: "contents" }}>
            <dt>生徒の報告</dt>
            <dd className="error">
              {REPORT_REASON_LABELS[r.reason]}
              {r.comment && `「${r.comment}」`}（{r.by}、{new Date(r.at).toLocaleDateString("ja-JP")}）
            </dd>
          </span>
        ))}
        {item.reviewedBy && (
          <>
            <dt>講師の確認</dt>
            <dd>
              {item.reviewedBy}（{new Date(item.reviewedAt!).toLocaleDateString("ja-JP")}）
            </dd>
          </>
        )}
      </dl>

      {error && <p className="error small">{error}</p>}
      {drafted ? (
        <div className="row wrap">
          <button
            className="btn primary"
            disabled={busy || drafts.some((d) => d.trim() === "")}
            onClick={() => review({ explanations: drafts.map((d) => d.trim()) })}
          >
            この解説を付ける
          </button>
          <button className="btn" disabled={busy} onClick={() => review({ discardExplanations: true })}>
            破棄する
          </button>
        </div>
      ) : (
      <div className="row wrap">
        {(item.status !== "approved" || (!item.reviewedBy && item.source !== "past")) && (
          <button className="btn primary" disabled={busy} onClick={() => review({ status: "approved" })}>
            承認する
          </button>
        )}
        {item.status === "approved" && item.source !== "past" && (
          <button className="btn" disabled={busy} onClick={() => review({ exemplar: !item.exemplar })}>
            {item.exemplar ? "見本から外す" : "見本にする"}
          </button>
        )}
        {item.status !== "disabled" && (
          <button className="btn" disabled={busy} onClick={() => review({ status: "disabled" })}>
            無効にする
          </button>
        )}
      </div>
      )}
    </article>
  );
}

export function Items() {
  const [type, setType] = useState<QuestionType>("vocab");
  const [status, setStatus] = useState<ItemStatus | "explanation">("review");
  const [items, setItems] = useState<Item[]>();
  const [error, setError] = useState("");
  // 画面で解説を直している途中の題。まとめて付けるときは除く
  const [editing, setEditing] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMessage, setBulkMessage] = useState("");

  useEffect(() => {
    setItems(undefined);
    setError("");
    setEditing(new Set());
    setBulkMessage("");
    api<{ items: Item[] }>("GET", `/admin/items?type=${type}&status=${status}`)
      .then((r) => setItems(r.items))
      .catch((e: Error) => setError(e.message));
  }, [type, status]);

  const replace = (updated: Item) => setItems((prev) => prev?.map((i) => (i.id === updated.id ? updated : i)));
  const markEditing = (id: string, on: boolean) =>
    setEditing((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const drafts = items?.filter(hasDraft) ?? [];
  const bulkTargets = drafts.filter((i) => !editing.has(i.id));
  const skipped = drafts.length - bulkTargets.length;

  const attachAll = async () => {
    const note = skipped > 0 ? `\n直している途中の${skipped}題は付けません（個別に「この解説を付ける」を押してください）。` : "";
    if (!window.confirm(`表示中の${bulkTargets.length}題に、AIが作った解説をそのまま付けます。${note}`)) return;
    setBulkBusy(true);
    setBulkMessage("");
    let done = 0;
    const failed: string[] = [];
    // 1題ずつ順に送る（途中で失敗しても、ほかの題は付ける）
    for (const item of bulkTargets) {
      try {
        const explanations = item.questions.map((q) => q.explanationDraft ?? "");
        const res = await api<{ item: Item }>("PUT", `/admin/items/${item.id}`, { explanations });
        replace(res.item);
        done++;
      } catch (e) {
        failed.push(`${item.past ? sourceLabel(item, 0) : item.id}: ${(e as Error).message}`);
      }
    }
    setBulkBusy(false);
    setBulkMessage(
      [`${done}題に解説を付けました。`, skipped > 0 ? `直している途中の${skipped}題は残しています。` : "", ...failed.map((f) => `付けられなかった題 ${f}`)]
        .filter(Boolean)
        .join("\n"),
    );
  };

  return (
    <main className="page wide stack">
      <h1 className="title">問題一覧</h1>
      <p className="muted small">
        「見本」にした問題は、次からの問題作成で難しさの目安としてAIに渡されます。準2級らしいと思う問題を各形式で数問ずつ選んでください。
      </p>
      <div className="row wrap">
        <select value={type} onChange={(e) => setType(e.target.value as QuestionType)}>
          {QUESTION_TYPES.map((t) => (
            <option key={t} value={t}>
              {QUESTION_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value as ItemStatus | "explanation")}>
          {STATUS_ORDER.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
          <option value="explanation">過去問の解説の確認待ち</option>
        </select>
        <span className="muted small">新しい順に最大50件</span>
      </div>
      {status === "explanation" && drafts.length > 0 && (
        <div className="card row between wrap">
          <span className="small">
            確認待ちの下書き {drafts.length}題{skipped > 0 && `（うち直している途中 ${skipped}題）`}
          </span>
          <button className="btn primary" disabled={bulkBusy || bulkTargets.length === 0} onClick={attachAll}>
            {bulkBusy ? "付けています…" : `表示中の${bulkTargets.length}題をまとめて付ける`}
          </button>
        </div>
      )}
      {bulkMessage && <p className="card notice small" style={{ whiteSpace: "pre-line" }}>{bulkMessage}</p>}
      {error && <p className="error">{error}</p>}
      {!items && !error && <p className="muted">読み込み中…</p>}
      {items?.length === 0 && <p className="muted">該当する問題はありません</p>}
      {items?.map((item) => <ItemCard key={item.id} item={item} onChange={replace} onEdit={markEditing} />)}
    </main>
  );
}
