"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const core = require(path.join(root, "exam_core.js"));
const bankSource = fs.readFileSync(path.join(root, "exam_bank.js"), "utf8");
const context = { window: {} };
vm.createContext(context);
vm.runInContext(bankSource, context, { filename: "exam_bank.js" });

const bank = context.window.EXAM_BANK;
assert.ok(bank && typeof bank === "object", "exam_bank.js 应导出 window.EXAM_BANK");
assert.ok(bank.meta && Array.isArray(bank.chapters), "题库缺少 meta 或 chapters");
assert.ok(Array.isArray(bank.questions) && bank.questions.length > 0, "题库缺少 questions");

const questions = bank.questions;
const validTypes = new Set(["choice", "fill", "judge", "short"]);
const chapters = new Set(bank.chapters);
const byId = new Map();
const stems = new Map();
const counts = { choice: 0, fill: 0, judge: 0, short: 0 };

function normalizeText(value) {
  return String(value).replace(/\s+/g, "").trim();
}

for (const [type, label] of Object.entries(core.TYPE_NAMES)) {
  assert.equal(bank.meta.type_labels[type], label, `type_labels.${type} 应与批改逻辑一致`);
}

for (const [type, required] of Object.entries(core.SPEC)) {
  assert.equal(
    bank.meta.paper_spec[type],
    required,
    `paper_spec.${type} 应与 exam_core.js 的组卷规格一致`,
  );
}
assert.equal(bank.meta.paper_spec.fill_blanks_per_question, 2, "填空题规格应为每题两空");
assert.ok(Array.isArray(bank.meta.choice_slots), "题库 meta 缺少 choice_slots");
assert.equal(
  JSON.stringify(bank.meta.choice_slots),
  JSON.stringify(core.CHOICE_SLOTS),
  "meta.choice_slots 应与 exam_core.js 的固定专题配置一致",
);

const validExamSlots = new Set(core.CHOICE_SLOTS.map((slot) => slot.key));
for (const [index, question] of questions.entries()) {
  const expectedId = `E${String(index + 1).padStart(3, "0")}`;
  const id = question.id;

  assert.equal(id, expectedId, `题目 ID 应连续，第 ${index + 1} 题应为 ${expectedId}`);
  assert.ok(validTypes.has(question.type), `${id}: 未知题型 ${question.type}`);
  assert.ok(chapters.has(question.chapter), `${id}: 未知章节 ${question.chapter}`);
  assert.equal(typeof question.stem, "string", `${id}: stem 应为字符串`);
  assert.ok(question.stem.trim().length > 0, `${id}: stem 不能为空`);
  assert.equal(typeof question.tip, "string", `${id}: tip 应为字符串`);
  assert.ok(question.tip.trim().length > 0, `${id}: tip 不能为空`);
  assert.ok(!byId.has(id), `${id}: ID 重复`);
  byId.set(id, question);
  if ("examSlot" in question) {
    assert.ok(
      validExamSlots.has(question.examSlot),
      `${id}: 未知专题 ${question.examSlot}`,
    );
  }

  const stemKey = `${question.type}|${normalizeText(question.stem)}`;
  assert.ok(!stems.has(stemKey), `${id}: 与 ${stems.get(stemKey)} 题干重复`);
  stems.set(stemKey, id);

  counts[question.type] += 1;

  if (question.type === "choice") {
    assert.ok(Array.isArray(question.options), `${id}: options 应为数组`);
    assert.ok(
      question.options.length >= 2 && question.options.length <= 6,
      `${id}: 选项数量应为 2—6 个`,
    );
    const optionSet = new Set(
      question.options.map((option) => {
        assert.equal(typeof option, "string", `${id}: 选项应为字符串`);
        assert.ok(option.trim().length > 0, `${id}: 选项不能为空`);
        return normalizeText(option);
      }),
    );
    assert.equal(optionSet.size, question.options.length, `${id}: 选项不能重复`);
    assert.ok(Array.isArray(question.answer) && question.answer.length > 0, `${id}: 选择题应有答案`);
    question.answer.forEach((answerIndex, answerPosition) => {
      assert.ok(Number.isInteger(answerIndex), `${id}: 选择题答案应为整数索引`);
      assert.ok(
        answerIndex >= 0 && answerIndex < question.options.length,
        `${id}: 选择题答案索引越界`,
      );
      if (answerPosition > 0) {
        assert.ok(
          answerIndex > question.answer[answerPosition - 1],
          `${id}: 选择题答案索引应升序且不重复`,
        );
      }
    });
  } else if (question.type === "fill") {
    assert.ok(Array.isArray(question.answer), `${id}: 填空题答案应为数组`);
    assert.equal(question.answer.length, 2, `${id}: 填空题必须恰好有两个答案`);
    assert.equal(
      (question.stem.match(/____/g) || []).length,
      2,
      `${id}: 填空题题干必须恰好有两个 ____`,
    );
    const answerSet = new Set();
    for (const answer of question.answer) {
      assert.equal(typeof answer, "string", `${id}: 填空答案应为字符串`);
      assert.ok(answer.trim().length > 0, `${id}: 填空答案不能为空`);
      const key = core.norm(answer);
      assert.ok(!answerSet.has(key), `${id}: 填空题两个答案不能相同`);
      answerSet.add(key);
    }
    if ("ordered" in question) {
      assert.equal(typeof question.ordered, "boolean", `${id}: ordered 应为布尔值`);
    }
  } else if (question.type === "judge") {
    assert.equal(typeof question.answer, "boolean", `${id}: 判断题答案应为布尔值`);
  } else {
    assert.equal(typeof question.answer, "string", `${id}: 简答题参考答案应为字符串`);
    assert.ok(question.answer.trim().length > 0, `${id}: 简答题参考答案不能为空`);
  }
}

assert.equal(byId.size, questions.length, "题目 ID 必须全部唯一");
for (const [type, required] of Object.entries(core.SPEC)) {
  assert.ok(counts[type] >= required, `${type} 题池仅 ${counts[type]} 题，少于组卷所需 ${required} 题`);
}

// 随机验证组卷、选项乱序后答案同步，以及满卷满分（客观题 50 分）。
for (let round = 0; round < 300; round += 1) {
  const paper = core.generate(questions);
  const seenIds = new Set();
  const choiceSlotCounts = Object.fromEntries(core.CHOICE_SLOTS.map((slot) => [slot.key, 0]));
  let generalChoiceCount = 0;
  let expectedObjectiveScore = 0;

  paper.sections.forEach((section, sectionIndex) => {
    assert.equal(
      section.questions.length,
      core.SPEC[section.type],
      `第 ${round + 1} 次组卷的 ${section.type} 题数不符`,
    );
    section.questions.forEach((question) => {
      assert.ok(!seenIds.has(question.id), `第 ${round + 1} 次组卷重复抽中 ${question.id}`);
      seenIds.add(question.id);

      if (section.type === "choice") {
        if (question.examSlot) {
          choiceSlotCounts[question.examSlot] += 1;
        } else {
          generalChoiceCount += 1;
        }
        const original = byId.get(question.id);
        const originalCorrect = original.answer
          .map((answerIndex) => original.options[answerIndex])
          .sort();
        const shuffledCorrect = question.answer
          .map((answerIndex) => question.options[answerIndex])
          .sort();
        assert.deepEqual(
          shuffledCorrect,
          originalCorrect,
          `${question.id}: 选项乱序后答案映射错位`,
        );
      } else {
        assert.ok(
          !question.examSlot,
          `第 ${round + 1} 次组卷的 ${section.type} 题 ${question.id} 不应进入专题受限题池`,
        );
      }
    });
    if (section.type !== "short") {
      expectedObjectiveScore += core.SPEC[section.type] * core.SCORE[section.type];
    }
  });
  for (const slot of core.CHOICE_SLOTS) {
    assert.equal(
      choiceSlotCounts[slot.key],
      slot.count,
      `第 ${round + 1} 次组卷的「${slot.label}」题数应为 ${slot.count}`,
    );
  }
  assert.equal(
    generalChoiceCount,
    core.SPEC.choice - core.CHOICE_SLOTS.reduce((sum, slot) => sum + slot.count, 0),
    `第 ${round + 1} 次组卷的通用选择题数量不符`,
  );

  const answers = {};
  paper.sections.forEach((section) => {
    section.questions.forEach((question, questionIndex) => {
      const key = `${section.type}:${questionIndex}`;
      if (section.type === "choice") answers[key] = question.answer.slice();
      else if (section.type === "fill") answers[key] = question.answer.slice();
      else if (section.type === "judge") answers[key] = question.answer;
    });
  });

  const results = core.grade(paper.sections, answers);
  const objectiveScore = results
    .filter((result) => result.section < 3)
    .reduce((sum, result) => sum + result.score, 0);
  assert.equal(
    objectiveScore,
    expectedObjectiveScore,
    `第 ${round + 1} 次随机组卷全答对时客观题得分异常`,
  );
  assert.equal(expectedObjectiveScore, 50, "客观题总分应为 50");
  assert.ok(
    results.filter((result) => result.section === 3).every((result) => result.score === 0),
    "简答题应直接展示参考答案，不参与自动计分",
  );
}

// 任一固定专题题池不足时，应明确报错而不是静默生成不符合规格的试卷。
const missingChemicalPool = questions.filter(
  (question) => !(question.type === "choice" && question.examSlot === "chemical-notation"),
);
assert.throws(
  () => core.generate(missingChemicalPool),
  /化学符号书写/,
  "缺少化学符号书写专题题池时应报错",
);

// 验证批改边界：不定项选择、填空题顺序/无序/归一化、判断与简答。
const choiceQuestion = {
  type: "choice",
  options: ["甲", "乙", "丙"],
  answer: [0, 2],
  tip: "解析",
};
const choiceSection = [{ type: "choice", questions: [choiceQuestion] }];
assert.equal(core.grade(choiceSection, { "choice:0": [0, 2] })[0].score, 1);
assert.equal(core.grade(choiceSection, { "choice:0": [0] })[0].score, 0);
assert.equal(core.grade(choiceSection, { "choice:0": [0, 1, 2] })[0].score, 0);

const orderedFill = {
  type: "fill",
  stem: "（____）和（____）",
  answer: ["甲", "乙"],
  ordered: true,
  tip: "解析",
};
const orderedSection = [{ type: "fill", questions: [orderedFill] }];
assert.equal(core.grade(orderedSection, { "fill:0": ["甲", "乙"] })[0].score, 2);
const orderedReversed = core.grade(orderedSection, { "fill:0": ["乙", "甲"] })[0];
assert.equal(orderedReversed.score, 0);
assert.equal(orderedReversed.correct, false);
const orderedOneCorrect = core.grade(orderedSection, { "fill:0": ["甲", "错误"] })[0];
assert.equal(orderedOneCorrect.score, 0, "有序填空题只答对一空不得分");
assert.equal(orderedOneCorrect.correct, false);

const unorderedFill = {
  type: "fill",
  stem: "（____）和（____）",
  answer: ["DNA", "RNA"],
  tip: "解析",
};
const unorderedSection = [{ type: "fill", questions: [unorderedFill] }];
assert.equal(core.grade(unorderedSection, { "fill:0": ["RNA", "DNA"] })[0].score, 2);
assert.equal(core.grade(unorderedSection, { "fill:0": ["dna", "r.n.a."] })[0].score, 2);
const unorderedOneCorrect = core.grade(unorderedSection, { "fill:0": ["DNA", "错误"] })[0];
assert.equal(unorderedOneCorrect.score, 1, "无序填空题答对一空应得 1 分");
assert.equal(unorderedOneCorrect.correct, false);

const judgeQuestion = { type: "judge", stem: "判断", answer: false, tip: "解析" };
const judgeSection = [{ type: "judge", questions: [judgeQuestion] }];
assert.equal(core.grade(judgeSection, { "judge:0": false })[0].score, 1);
assert.equal(core.grade(judgeSection, { "judge:0": "false" })[0].score, 0);

const shortQuestion = { type: "short", stem: "简答", answer: "参考答案", tip: "解析" };
const shortSection = [{ type: "short", questions: [shortQuestion] }];
const shortResult = core.grade(shortSection, {})[0];
assert.equal(shortResult.correct, true);
assert.equal(shortResult.score, 0);

for (const page of ["index.html", "mobile.html"]) {
  const html = fs.readFileSync(path.join(root, page), "utf8");
  assert.match(html, /<script src="exam_bank\.js"><\/script>/, `${page} 未加载题库`);
  assert.match(html, /<script src="exam_core\.js"><\/script>/, `${page} 未加载批改逻辑`);
}
const bankHtml = fs.readFileSync(path.join(root, "bank.html"), "utf8");
assert.match(bankHtml, /<script src="exam_bank\.js"><\/script>/, "bank.html 未加载题库");

const slotPoolSummary = core.CHOICE_SLOTS.map((slot) => {
  const poolSize = questions.filter(
    (question) => question.type === "choice" && question.examSlot === slot.key,
  ).length;
  return `${slot.label} ${poolSize}`;
}).join("｜");
const generalChoicePoolSize = questions.filter(
  (question) => question.type === "choice" && !question.examSlot,
).length;
const eligibleFillCount = questions.filter(
  (question) => question.type === "fill" && !question.examSlot && question.answer.length === 2,
).length;
const eligibleJudgeCount = questions.filter(
  (question) => question.type === "judge" && !question.examSlot,
).length;

console.log(
  [
    `题库验证通过：共 ${questions.length} 题`,
    `选择题 ${counts.choice}｜填空题 ${counts.fill}（可入卷 ${eligibleFillCount}）｜判断题 ${counts.judge}（可入卷 ${eligibleJudgeCount}）｜简答题 ${counts.short}`,
    `固定专题池：${slotPoolSummary}｜通用选择题 ${generalChoicePoolSize}`,
    "每套试卷固定为：期刊参考文献格式 1 题 + 学位论文参考文献 1 题 + 化学符号书写 1 题 + 通用选择题 17 题",
    "填空题计分已验证：无序题答对一空得 1 分；有序题仅两空全对得 2 分",
    "已完成 300 轮随机组卷、选项乱序映射、专题数量约束与满分批改验证",
  ].join("\n"),
);
