/* global Component */
const letters = "ABCDEFGHIJ";
const { codingLanguages: languages } = require("../../utils/page");

Component({
  properties: {
    question: { type: Object, value: null },
    response: { type: Object, value: null },
    locked: Boolean,
    // The answer has been shown: options return to their authored order, so the explanation's
    // letters match. Kept apart from `locked`, which also covers a request in flight.
    revealed: Boolean,
    instant: Boolean,
    judgeLanguages: { type: Array, value: [] },
  },
  data: { languages, choices: [], blanks: [], orderItems: [], snippet: null, codeLanguage: "javascript", text: "", code: "" },
  observers: {
    "question, response, revealed, judgeLanguages": function (question, response, revealed, judgeLanguages) {
      if (!question) return;
      const selected = response?.choices || [response?.choice];
      const correct = question.answerKey?.correct;
      const correctIds = Array.isArray(correct) ? correct : [correct];
      const order = revealed ? question.authoredOrder : null;
      const options = order ? [...(question.options || [])].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)) : question.options || [];
      const choices = options.map((option, index) => ({
        ...option, letter: letters[index], selected: selected.includes(option.id),
        correct: correctIds.includes(option.id),
      }));
      // Text fields take their value once per question: writing it back on every keystroke moves
      // the cursor and makes long answers lag on phones. The page does not echo typed answers
      // back either, so the latest code and language are remembered here.
      const fresh = question.id !== this.shownId;
      if (fresh) {
        this.shownId = question.id;
        this.latestCode = null;
        this.chosenLanguage = null;
      }
      const available = judgeLanguages.length ? judgeLanguages : languages;
      const preferred = this.chosenLanguage || response?.language || question.coding?.language || question.answerKey?.language;
      // 排序题: the items in the learner's order; revealed, each says whether it is in its place.
      const right = question.answerKey?.order || [];
      const arranged = response?.order?.length ? response.order : (question.options || []).map((option) => option.id);
      const orderItems = arranged.map((id, index) => ({ ...(question.options || []).find((option) => option.id === id), index, last: index === arranged.length - 1, right: revealed && right.length ? right[index] === id : null }));
      // 代码输出题: the code is part of the question.
      const snippet = question.snippet || (question.type === "output" && question.answerKey ? { language: question.answerKey.language, code: question.answerKey.code } : null);
      const patch = { choices, orderItems, snippet, languages: available, codeLanguage: available.includes(preferred) ? preferred : available[0] };
      if (fresh) {
        patch.text = response?.kind === "text" || response?.kind === "design" ? response.text : "";
        patch.code = response?.kind === "code" ? response.code : question.coding?.starter || "";
        patch.blanks = Array.from({ length: question.blankCount || question.answerKey?.blanks?.length || 0 }, (_, index) => ({
          index, value: response?.blanks?.[index] || "",
        }));
        this.blankValues = patch.blanks.map((blank) => blank.value);
      }
      this.setData(patch);
    },
  },
  methods: {
    choose(event) {
      if (this.data.locked) return;
      const { id } = event.currentTarget.dataset;
      const { response, question } = this.data;
      if (question.type === "single") this.emit({ kind: "single", choice: id }, this.data.instant);
      else {
        const choices = response?.choices || [];
        this.emit({ kind: "multiple", choices: choices.includes(id) ? choices.filter((choice) => choice !== id) : [...choices, id] });
      }
    },
    judge(event) {
      if (this.data.locked) return;
      this.emit({ kind: "judge", value: event.currentTarget.dataset.value === "yes" }, this.data.instant);
    },
    fill(event) {
      this.blankValues[Number(event.currentTarget.dataset.index)] = event.detail.value;
      this.emit({ kind: "blank", blanks: [...this.blankValues] });
    },
    write(event) {
      if (this.data.question.type === "coding") {
        this.latestCode = event.detail.value;
        this.emit({ kind: "code", code: event.detail.value, language: this.data.codeLanguage });
      } else if (this.data.question.type === "design") {
        // The board is drawn on the website; one drawn there is kept.
        this.emit({ kind: "design", board: this.data.response?.board || { nodes: [], edges: [] }, text: event.detail.value });
      } else this.emit({ kind: "text", text: event.detail.value });
    },
    language(event) {
      const language = this.data.languages[Number(event.detail.value)];
      this.chosenLanguage = language;
      this.setData({ codeLanguage: language });
      const code = this.latestCode ?? this.data.response?.code ?? this.data.question.coding?.starter ?? "";
      this.emit({ kind: "code", code, language });
    },
    move(event) {
      if (this.data.locked) return;
      const { index, step } = event.currentTarget.dataset;
      const order = this.data.orderItems.map((item) => item.id);
      const to = Number(index) + Number(step);
      if (to < 0 || to >= order.length) return;
      [order[index], order[to]] = [order[to], order[index]];
      this.emit({ kind: "order", order });
    },
    emit(response, submit = false) {
      this.triggerEvent("response", { response, submit });
    },
  },
});
