/* 模拟考试核心逻辑：组卷 + 批改（浏览器与 node 共用, UMD） */
(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) {
    module.exports = factory();
  } else {
    root.ExamCore = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // 固定试卷组成：20 选择 ×1 + 10 填空 ×2空 ×1 + 10 判断 ×1 + 5 简答 ×10
  var SPEC = { choice: 20, fill: 10, judge: 10, short: 5 };
  var SCORE = { choice: 1, fill: 2, judge: 1, short: 10 };
  // 选择题固定专题：每套试卷各抽 1 道，其余选择题从无 examSlot 的通用题中抽取。
  var CHOICE_SLOTS = [
    { key: "journal-reference", label: "期刊参考文献格式", count: 1 },
    { key: "thesis-reference", label: "学位论文参考文献", count: 1 },
    { key: "chemical-notation", label: "化学符号书写", count: 1 },
  ];

  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /** 选项打乱并同步 answer 索引（answer 为索引数组） */
  function shuffleChoices(q) {
    var n = q.options.length;
    var idx = shuffle(Array.from({ length: n }, function (_, i) { return i; }));
    var opts = idx.map(function (i) { return q.options[i]; });
    var ans = q.answer.map(function (i) { return idx.indexOf(i); }).sort(function (a, b) { return a - b; });
    return Object.assign({}, q, { options: opts, answer: ans });
  }

  /** 生成一套卷：按 type 抽题，并为选择题锁定三个固定专题 */
  function generate(bank) {
    if (!Array.isArray(bank)) throw new TypeError("题库必须为题目数组");
    var types = ["choice", "fill", "judge", "short"];
    var used = new Set();
    var sections = [];
    var choicePicked = [];

    // 先为每个固定专题抽题，保证每套卷恰好各有一道。
    CHOICE_SLOTS.forEach(function (slot) {
      var slotPool = shuffle(bank.filter(function (q) {
        return q.type === "choice" && q.examSlot === slot.key && !used.has(q.id);
      }));
      if (slotPool.length < slot.count) {
        throw new Error("题库缺少专题「" + slot.label + "」所需的选择题");
      }
      slotPool.slice(0, slot.count).forEach(function (q) {
        used.add(q.id);
        choicePicked.push(q);
      });
    });

    // 其余选择题只从未标记专题的通用题中抽取。
    var generalChoiceCount = SPEC.choice - choicePicked.length;
    var generalChoicePool = shuffle(bank.filter(function (q) {
      return q.type === "choice" && !q.examSlot && !used.has(q.id);
    }));
    if (generalChoicePool.length < generalChoiceCount) {
      throw new Error("题库通用选择题不足，无法补足 " + SPEC.choice + " 道选择题");
    }
    generalChoicePool.slice(0, generalChoiceCount).forEach(function (q) {
      used.add(q.id);
      choicePicked.push(q);
    });

    sections.push({
      type: "choice",
      questions: shuffle(choicePicked).map(shuffleChoices),
    });

    types.slice(1).forEach(function (t) {
      var pool = shuffle(bank.filter(function (q) {
        if (q.type !== t || used.has(q.id) || q.examSlot) return false;
        // 填空题固定两空：无序题每空 1 分；有序题两空全对得 2 分。不抽单空或三空及以上题目。
        if (t === "fill" && (!Array.isArray(q.answer) || q.answer.length !== 2)) return false;
        return true;
      }));
      if (pool.length < SPEC[t]) {
        throw new Error("题库可用 " + t + " 题不足，需要 " + SPEC[t] + " 题");
      }
      var picked = pool.slice(0, SPEC[t]);
      picked.forEach(function (q) { used.add(q.id); });
      sections.push({ type: t, questions: picked });
    });

    return { sections: sections, spec: SPEC, choiceSlots: CHOICE_SLOTS };
  }

  /** 答案归一化：忽略空白、标点、全角半角、大小写 */
  function norm(s) {
    return String(s == null ? "" : s)
      .replace(/[，,。.、；;：:（）()【】\[\]“‘’”"'<>《》\/\\|_—\-–\s]+/g, "")
      .toLowerCase()
      .trim();
  }

  /**
   * 批改一套卷。
   * @param {Array} sections 由 generate 生成
   * @param {Object} answers { "choice:0": [0,2], "fill:1": ["答案1","答案2"], "judge:3": true }
   * @returns {Array} results: [{section, index, q, correct, got, expected, tip, score}]
   */
  function grade(sections, answers) {
    var results = [];
    sections.forEach(function (sec, si) {
      sec.questions.forEach(function (q, qi) {
        var key = sec.type + ":" + qi;
        var user = answers[key];
        var correct = false, score = 0, expected = "", got = "", tip = q.tip || "";
        if (sec.type === "choice") {
          got = (user || []).slice().sort(function (a, b) { return a - b; });
          var ans = q.answer.slice();
          expected = ans.join(",");
          correct = got.length === ans.length && ans.every(function (x) { return got.indexOf(x) >= 0; });
          if (correct) score = SCORE.choice;
          expected = ans.map(function (i) { return String.fromCharCode(65 + i) + "." + q.options[i]; }).join("；");
          got = got.length ? got.map(function (i) { return String.fromCharCode(65 + i); }).join(",") : "（未作答）";
        } else if (sec.type === "fill") {
          var blanks = q.answer.length;
          var gotList = [];
          var uList = new Array(blanks);
          for (var k = 0; k < blanks; k++) {
            var raw = "";
            if (user && user[k] != null) raw = String(user[k]).trim();
            uList[k] = raw;
            gotList.push(raw || "（未作答）");
          }
          var hit = 0;
          if (q.ordered) {
            // 明确要求顺序的题目：按位置逐一比较
            for (var k2 = 0; k2 < blanks; k2++) {
              if (uList[k2] !== "" && norm(uList[k2]) === norm(q.answer[k2])) hit++;
            }
          } else {
            // 默认无序：每个标准答案匹配一个尚未匹配的用户答案（一对一无序）
            var used = new Array(blanks).fill(false);
            for (var a = 0; a < blanks; a++) {
              var target = norm(q.answer[a]);
              for (var u2 = 0; u2 < blanks; u2++) {
                if (!used[u2] && uList[u2] !== "" && norm(uList[u2]) === target) {
                  used[u2] = true;
                  hit++;
                  break;
                }
              }
            }
          }
          correct = hit === blanks;
          if (!blanks) score = 0;
          else if (q.ordered) score = correct ? SCORE.fill : 0;
          else score = SCORE.fill * hit / blanks;
          got = gotList.join(" / ");
          expected = q.answer.join(" / ");
        } else if (sec.type === "judge") {
          got = user === undefined || user === null ? "（未作答）" : (user ? "√" : "×");
          expected = q.answer ? "√" : "×";
          correct = typeof user === "boolean" && user === q.answer;
          if (correct) score = SCORE.judge;
        } else { // short: 参考展示，不计答题
          score = 0; correct = true;
        }
        results.push({
          section: si, index: qi, q: q, correct: correct,
          got: got, expected: expected, tip: tip, score: score,
        });
      });
    });
    return results;
  }

  return {
    SPEC: SPEC, SCORE: SCORE, CHOICE_SLOTS: CHOICE_SLOTS,
    shuffle: shuffle, shuffleChoices: shuffleChoices,
    generate: generate, grade: grade, norm: norm,
    TYPE_NAMES: { choice: "不定项选择题", fill: "填空题", judge: "判断题", short: "简答题" },
  };
});
