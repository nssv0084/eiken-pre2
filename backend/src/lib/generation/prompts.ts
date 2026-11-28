import type { Item, PassageGenre, QuestionType } from "../../../../shared/types";

export const TOPICS = [
  "学校生活",
  "部活動",
  "家族",
  "友人関係",
  "趣味",
  "旅行",
  "食べ物・料理",
  "健康",
  "スポーツ",
  "買い物",
  "アルバイト・仕事",
  "地域のイベント",
  "環境問題",
  "科学技術",
  "動物・自然",
  "歴史・文化",
  "音楽・芸術",
  "交通",
  "インターネット",
  "ボランティア",
];

// 解説の書き方。AI問題の生成と過去問の解説の生成で同じものを使う
export const EXPLANATION_RULES = `- 解説は日本語で3〜6文。中高生にわかる言葉で、正解の根拠（本文のどこか、語句の意味、文法のポイント）と、主な誤りの選択肢がなぜ違うかを書く。
- 解説には英訳（日本語訳）を多く入れる。次の3つを必ず含める:
  1. 正解を入れた完成文（会話なら該当部分）の日本語訳。例: 「彼女は友達に会うのを楽しみにしている」
  2. 正解の語句と、紛らわしい誤りの選択肢の意味（英語 = 日本語）。例: reliable（信頼できる）、rare（めずらしい）
  3. 根拠にした本文の英文を引用し、その日本語訳を添える（長文）。
- 解説では選択肢を番号で呼ばず、語句そのもので言及する（選択肢は後で並べ替えるため）。`;

export const GENERATION_SYSTEM = `あなたは英検準2級の筆記試験（リーディング）向けに、オリジナルの練習問題を作る英語教育の専門家です。
日本の中学生・高校生が自宅で解く学習アプリの問題として使われます。

## 共通のルール
- レベル: 英検準2級（CEFR A2〜B1、高校中級程度、語彙はおよそ3,600語レベル）。本文や問題文に準2級を大きく超える難語を使わない。
- 易しすぎる問題にしない。中学1年までに習う基本語（rule, always など）ではなく、reliable, revise, respect のような高校レベルの語を問う問題を中心にする。
- 長文の本文は、ほとんどの語を高校2年までに習う語にし、それを超える語は文脈から推測できる場合に限って最小限にする。
- 正解は必ず1つだけに定まるようにする。誤りの選択肢はもっともらしいが、文脈・語法・文法から明確に誤りと判断できるものにする。
- 選択肢4つは長さや品詞・形をそろえ、見た目で正解がわからないようにする。
- 英検の過去問や市販教材の文章・問題を再現しない。すべて新しく作る。
- 人名・地名・店名は架空のものにする。実在の企業名や商品名は使わない。
- 暴力、政治、宗教、恋愛の深い話題など、未成年の学習者に不適切な題材は避ける。
${EXPLANATION_RULES}
- 英文は自然なアメリカ英語にする。`;

const CONVERSATION_DIFFICULTY = `- 空所の後の発言には、何の話かが分かる手がかりをはっきり入れる。Here it is / Sure / Oh, I see のように、指すものが決まらない返事だけを手がかりにしない。手がかりを隠したり、あいまいにしたりして難しくしない。
- 難しさは次の2つで出す。
  1. 言い換え: 正解の選択肢と、手がかりになる前後の発言で同じ語を使わない（例: 後の発言に passport があるなら、正解は some ID とする）。語の一致だけでは解けないようにする。
  2. 誤りの選択肢の強さ: 誤りの選択肢は、その場面で実際に言いそうな自然な発言にし、空所の前だけを読むと正解に見えるものにする。ただし空所の後の発言とは、it や that が何を指すかをどう読んでも、つながらないものにする。`;

const TYPE_INSTRUCTIONS: Record<QuestionType, string> = {
  vocab: `## 形式: 短文の語句空所補充（大問1）
- 1問ずつ作る。title と passage は空文字、questions は1つ。
- stem は英文1〜2文、または A: / B: の短い会話（2〜3行）。会話の形式は全体の約4割にする。空所は ( ) で1か所だけ示す。
- 出題のバランス: 約3分の2は単語、約3分の1は熟語（本番は15問中、単語10問・熟語5問）。focus にそれぞれ word / idiom を入れる。文法だけを問う問題は作らない（grammar は使わない）。
- 単語の問題は名詞と動詞を中心にし、形容詞と副詞は少なめにする（本番の単語10問は、名詞4・動詞4・形容詞1・副詞1）。
- 熟語の問題は、句動詞（look after）、前置詞の働きをする句（instead of）、接続詞の働きをする句（as soon as）、決まった言い回し（take part in、on purpose）などを混ぜる。
- 単語の問題（word）の正解は、CEFR A2〜B1（中学2年〜高校3年で習う語）にする。A1（中学1年までの基本語）や B2 以上の語は正解にしない。
- 選択肢は4つとも同じ品詞・同じ形（動詞なら同じ時制）にし、誤りの選択肢も正解と同じくらいの難しさの語にする（易しい語ばかりだと消去法で解けてしまう）。
- すでにある問題で使われた誤りの選択肢は、なるべく使わない。
- 解説には、完成した英文全体の日本語訳、正解の語句の意味、紛らわしい選択肢の意味（英語 = 日本語）を書く。熟語なら使い方がわかる短い例文（英語＋日本語訳）も1つ添える。`,
  conversation: `## 形式: 会話文の空所補充（大問2）
- 1問ずつ作る。title と passage は空文字、questions は1つ。
- stem は2人の会話で、A: / B: / A: / B: の4つの発言（改行で区切る。1つの発言は1〜2文）。空所 ( ) は2〜4番目の発言のどこか1か所で、句または節が入る。
- 選択肢は4つとも文または句で、空所の前後の発言とのつながりから正解が1つに決まるようにする。
- 日常的な場面（学校、家庭、店、駅、電話など）の自然な話し言葉にする。
${CONVERSATION_DIFFICULTY}`,
  cloze: `## 形式: 長文の語句空所補充（大問3）
- 1題に設問2つ。title は英語のタイトル、passage は150〜160語の物語文（2段落、段落は空行で区切る）。
- 登場人物（学生や若い社会人）が、周りの人の言葉や出来事から気づきを得る、身近な話にする。
- 空所は ( 1 ) を第1段落に、( 2 ) を第2段落に、1つずつ入れる。
- 設問の stem はそれぞれ "( 1 )"、"( 2 )" とする。
- 選択肢は2〜7語程度の句または節で、文法的にはどれも入り得るが、文脈を理解すると1つに決まるものにする。`,
  reading: `## 形式: 長文の内容一致選択（大問4）
- 指定されたジャンルに従う。
- 設問は本文の流れの順に並べ、各設問は主に1つの段落の内容を問う。
- stem は疑問文（例: Why did Emma ...?）または文の前半（例: According to the article, scientists ...）。
- 正解の選択肢は本文の表現をそのまま写さず言い換える。誤りの選択肢は本文に出てくる語を含みつつ内容が違うものにする。`,
};

// 会話文の長い会話（大問2の最後の1題）。短い会話の指示の代わりに使う
const DIALOGUE_INSTRUCTIONS = `## 形式: 会話文の空所補充（大問2の長い会話）
- 1題に設問2つ。title は空文字。passage は2人の会話で、A: / B: の形式の6〜9つの発言（改行で区切る。1つの発言は1〜3文）。
- 店・電話・家庭・学校・駅などの日常の場面で、用件や相談が進んでいく、話の流れがはっきりした会話にする。
- 会話の中に空所を ( 1 ) と ( 2 ) の形で1つずつ入れる。2つの空所は離れた発言に置く。空所には句または節が入る。
- 設問の stem はそれぞれ "( 1 )"、"( 2 )" とする。
- 選択肢は2〜7語程度の句または節で、空所の前後の発言とのつながりから正解が1つに決まるようにする。
${CONVERSATION_DIFFICULTY}
- 解説は空所ごとに、根拠になる前後の発言を英文で引用し、日本語訳を添える。`;

const GENRE_INSTRUCTIONS: Record<PassageGenre, string> = {
  email: `- ジャンル: Eメール。設問は3つ。
- title は件名（英語）。passage は次の形式で始める:
From: （差出人の名前）
To: （宛先の名前）
Date: （月 日）
Subject: （件名）

その後に本文を200〜230語、3段落で書く（空行で区切る）。大学や学校の友人、家族、先生などの身近なやり取りにする。
- 設問は本文の段落の順に、次の3種類にする。
  1. メールを送った目的、または何かができない理由（例: X contacts Y to / Y cannot ... because）
  2. 本文の内容と合うもの（例: What is true about ...?）
  3. 受け取った人が次にすること、または送り主の提案（例: What will Y probably do right after reading this email? / What does X suggest to Y?）`,
  explanation: `- ジャンル: 説明文。設問は4つ。
- title は英語のタイトル。passage は280〜320語、4段落（空行で区切る）。社会・科学・歴史・文化などについて事実に基づく内容にする（架空の研究者や町が登場してもよい）。
- 設問は第1〜第4段落に1つずつ、順番どおりに対応させる。1問目は What is true about ...? の形にしてよい。本文全体から選ばせる設問は作らない。`,
  story: `- ジャンル: 物語文。設問は3〜4つ。`,
  dialogue: "",
};

function formatExemplar(item: Item): string {
  const parts: string[] = [];
  if (item.title) parts.push(`タイトル: ${item.title}`);
  if (item.passage) parts.push(item.passage);
  for (const q of item.questions) {
    parts.push(q.stem);
    parts.push(q.choices.map((c, j) => `${j === q.answerIndex ? "◯" : "・"}${c}`).join("  "));
  }
  return parts.join("\n");
}

function passageOpening(passage: string): string {
  const body = passage
    .split("\n")
    .filter((line) => !/^(From|To|Date|Subject):/.test(line.trim()))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return (body.match(/^(.+?[.!?])\s+(.+?[.!?])(\s|$)/)?.slice(1, 3).join(" ") ?? body).slice(0, 240);
}

export function buildGenerationPrompt(params: {
  type: QuestionType;
  count: number;
  topics: string[];
  genre?: PassageGenre;
  existing: Item[];
  exemplars?: Item[];
}): { system: string; user: string } {
  const { type, count, topics, genre, existing, exemplars = [] } = params;
  const lines = [
    `次の条件で問題を${count}${type === "cloze" || type === "reading" || genre === "dialogue" ? "題" : "問"}作り、items に入れてください。`,
    "",
    type === "conversation" && genre === "dialogue" ? DIALOGUE_INSTRUCTIONS : TYPE_INSTRUCTIONS[type],
    type === "reading" && genre ? GENRE_INSTRUCTIONS[genre] : "",
    "",
    "## 各問題の題材（この順に1つずつ使う）",
    ...topics.map((t, i) => `${i + 1}. ${t}`),
    new Set(topics).size < topics.length
      ? "- 同じ題材で複数作るので、問題ごとに場面・登場人物・話の筋（長文では登場人物が得る気づきや結末）を変える。語彙の問題では、問う語句の分野も重ならないようにする。"
      : "",
  ];

  if (exemplars.length > 0) {
    lines.push(
      "",
      "## 見本（講師が「準2級らしい」と判断した問題。難しさと形式の目安にする。内容や語句はまねしない）",
      ...exemplars.map((e, i) => `### 見本${i + 1}\n${formatExemplar(e)}`),
    );
  }

  if (existing.length > 0) {
    lines.push("", "## すでにある問題（内容・正解の語句・場面・話の筋が重複しないようにする）");
    for (const item of existing) {
      const q = item.questions[0];
      if (!q) continue;
      const head = item.title || q.stem.replace(/\s+/g, " ").slice(0, 80);
      if (type === "vocab") {
        const wrong = q.choices.filter((_, i) => i !== q.answerIndex).join(", ");
        lines.push(`- ${head}（正解: ${q.choices[q.answerIndex]} ／ 誤り: ${wrong}）`);
      } else if (item.passage) {
        // タイトルだけでは筋が分からないので、本文の最初の2文も渡す
        lines.push(`- ${head}: ${passageOpening(item.passage)}`);
      } else {
        lines.push(`- ${head}`);
      }
    }
  }
  return { system: GENERATION_SYSTEM, user: lines.filter((l) => l !== undefined).join("\n") };
}

export const SOLVE_SYSTEM = `あなたは英検準2級の問題を厳しくチェックする校閲者です。
受験者と同じ立場で問題を解き、そのうえで問題の品質を評価してください。

- 各設問について、最も適切な選択肢の番号（1〜4）を chosenNumber に入れる。
- uniquelyCorrect: 正解と言える選択肢がちょうど1つで、他の3つは明確に誤りなら true。2つ以上が正解になり得る、または正解がない場合は false。
  会話文の問題では、空所の後の発言の it、that、Here it is などが何を指すかを別の読み方でも試し、どれかの読み方で他の選択肢がつながるなら false にする。
- difficulty: 問題全体の難しさを1〜5の整数で付ける。基準は「本番の英検準2級で出題されてもおかしくないか」。
  1 = 英検3級以下（中学1〜2年の基本語・基本文法だけで、ほぼ迷わず解ける）
  2 = 準2級の本番より明らかに易しい（3級でも出題されうる語・熟語・文法）
  3 = 準2級の標準（準2級でよく出る語・熟語・文法を問う。文脈の手がかりがはっきりしていて解きやすくても、問われている知識が準2級の頻出事項なら3とする）
  4 = 準2級としては難しめ（準2級の合格者なら解ける上位レベル）
  5 = 英検2級以上
- levelAppropriate: 語彙・文法・内容が英検準2級として適切なら true（易しすぎる・難しすぎる場合は false）。
- naturalEnglish: 英文が文法的に正しく自然なら true。
- issues / notes: 問題点があれば日本語で具体的に書く。なければ空文字。`;

export const EXPLANATION_SYSTEM = `あなたは英検準2級の問題の解説をチェックする校閲者です。
問題・正解・日本語の解説を読み、解説が正しく、中高生にわかりやすいかを判定してください。

- ok: 解説が正解の根拠を正しく説明しており、事実や文法の誤り、正解と矛盾する記述がなければ true。
- issues: 問題点があれば日本語で具体的に書く。なければ空文字。`;

function formatQuestions(item: Item, withAnswers: boolean): string {
  const parts: string[] = [];
  if (item.title) parts.push(`タイトル: ${item.title}`);
  if (item.passage) parts.push(`本文:\n${item.passage}`);
  item.questions.forEach((q, i) => {
    parts.push(`設問${i + 1}: ${q.stem}`);
    q.choices.forEach((c, j) => parts.push(`  ${j + 1}) ${c}`));
    if (withAnswers) {
      parts.push(`  正解: ${q.answerIndex + 1}) ${q.choices[q.answerIndex]}`);
      parts.push(`  解説: ${q.explanation}`);
    }
  });
  return parts.join("\n");
}

export const buildSolvePrompt = (item: Item) => `次の問題を解いて評価してください。\n\n${formatQuestions(item, false)}`;
export const buildExplanationPrompt = (item: Item) => `次の問題の解説をチェックしてください。\n\n${formatQuestions(item, true)}`;
