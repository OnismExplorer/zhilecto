/* global Page, wx */
const { send, requireLogin } = require("../../utils/api");
const { task, labels, types, difficulties, codingLanguages: languages } = require("../../utils/page");

const kinds = Object.keys(difficulties);
const letters = "ABCDEFGHIJ";

function initial(kind, item = {}) {
  const common = {
    title: item.title || "", topic: item.topicName || "", tagsText: (item.tags || []).map((tag) => tag.name).join("，"),
    sourceUrl: item.sourceUrl || "", sourceNote: item.sourceNote || "",
  };
  if (kind === "knowledge") {
    return { ...common, summary: item.summary || "", bodyMd: item.bodyMd || "", links: item.questions || [] };
  }
  const key = item.answerKey;
  const { options } = item;
  const correct = Array.isArray(key?.correct) ? key.correct : [key?.correct];
  return {
    ...common,
    type: item.type || "essay", prompt: item.prompt || "", answerMd: item.answerMd || "", keyPointsMd: item.keyPointsMd || "",
    pitfallsMd: item.pitfallsMd || "", personalAnswerMd: item.personalAnswerMd || "", externalId: item.externalId || "",
    difficulty: item.difficulty || "medium", links: item.knowledge || [],
    optionsText: (options || []).map((option) => option.md.replace(/\n/g, "\\n")).join("\n"),
    correctText: (options || []).map((option, index) => correct.includes(option.id) ? letters[index] : "").filter(Boolean).join(""),
    fixedOrder: !!key?.fixedOrder, judge: key?.correct === true,
    blanksText: (key?.blanks || []).map((blank) => blank.join("|")).join("\n"),
    ordered: key?.ordered !== false, caseSensitive: !!key?.caseSensitive,
    codingKey: key?.language ? key : null, designBoard: key?.board || null,
    codeLanguage: key?.language || "javascript", starter: key?.starter || "",
    samplesText: key?.samples?.length ? JSON.stringify(key.samples, null, 2) : "",
    judgeCasesText: item.judgeCases?.length ? JSON.stringify(item.judgeCases, null, 2) : "",
    // Too many to edit here: they are not sent, and saving leaves them as they are.
    caseCount: item.caseCount || 0,
  };
}

function toInput(form, kind, originalOptions) {
  const { title, topic, tagsText, sourceUrl, sourceNote, links } = form;
  const shared = { title, topic, tags: tagsText.split(/[,，、|]+/).map((tag) => tag.trim()).filter(Boolean), sourceUrl, sourceNote };
  if (kind === "knowledge") return { ...shared, summary: form.summary, bodyMd: form.bodyMd, questionIds: links.map(({ id }) => id) };
  const { type, prompt, answerMd, keyPointsMd, pitfallsMd, personalAnswerMd, difficulty, externalId } = form;
  const question = { ...shared, type, prompt, answerMd, keyPointsMd, pitfallsMd, personalAnswerMd, difficulty, externalId, knowledgeIds: links.map(({ id }) => id) };
  if (type === "single" || type === "multiple") {
    const used = new Set((originalOptions || []).map(({ id }) => id));
    question.options = form.optionsText.split(/\r?\n/).filter((line) => line.trim()).map((line, index) => {
      let replacement = "z" + index;
      while (used.has(replacement)) replacement = "x" + replacement;
      used.add(replacement);
      return { id: originalOptions?.[index]?.id || replacement, md: line.replace(/\\n/g, "\n") };
    });
    const selected = form.correctText.toUpperCase().replace(/[\s,，、]+/g, "");
    const ids = [...new Set(selected)].map((letter) => question.options[letters.indexOf(letter)]?.id);
    if (ids.some((id) => !id) || (type === "single" && ids.length !== 1)) throw new Error("请填写有效的正确选项字母。");
    question.answerKey = { correct: type === "single" ? ids[0] : ids, fixedOrder: form.fixedOrder };
  } else if (type === "judge") question.answerKey = { correct: form.judge };
  else if (type === "blank") question.answerKey = {
    blanks: form.blanksText.split(/\r?\n/).filter((line) => line.trim()).map((line) => line.split("|")),
    ordered: form.ordered, caseSensitive: form.caseSensitive,
  };
  // The reference board is drawn on the website and kept as it is.
  else if (type === "design") question.answerKey = { board: form.designBoard };
  else if (type === "coding") {
    try {
      if (!form.caseCount) question.judgeCases = form.judgeCasesText ? JSON.parse(form.judgeCasesText) : [];
      question.answerKey = {
        ...form.codingKey, language: form.codeLanguage, starter: form.starter,
        samples: form.samplesText ? JSON.parse(form.samplesText) : [],
      };
    } catch {
      throw new Error("样例和隐藏用例应使用 JSON 数组格式。");
    }
  }
  return question;
}

Page({
  data: { busy: false, ready: false, error: "", preview: false, matches: [], languages, typeLabels: types.map((type) => labels[type]), difficultyLabels: kinds.map((kind) => difficulties[kind]) },
  onLoad({ kind, id }) {
    this.setData({ kind: kind === "knowledge" ? "knowledge" : "question", id: id || "" });
  },
  onShow() {
    if (!this.data.ready && requireLogin()) this.load();
  },
  load() {
    return task(this, async () => {
      const { kind, id } = this.data;
      const data = id ? await send(kind === "question" ? "question" : "knowledge-item", id) : null;
      const item = data?.item;
      const { user } = await send("profile");
      this.draftKey = "zhilecto.editor." + user.id + "." + kind + "." + (id || "new");
      const draft = wx.getStorageSync(this.draftKey);
      const form = draft ? draft.form : initial(kind, item);
      this.originalOptions = draft ? draft.originalOptions : item?.options || null;
      this.version = draft ? draft.version : item?.version || 0;
      this.setData({ form, labels, difficulties, ready: true, restoredDraft: !!draft });
    });
  },
  persist(form) {
    this.setData({ form });
    try {
      wx.setStorageSync(this.draftKey, { form, version: this.version, originalOptions: this.originalOptions });
    } catch {
      this.setData({ error: "设备存储已满，草稿无法保存到本机。" });
    }
  },
  input(event) {
    const { name } = event.currentTarget.dataset;
    this.persist({ ...this.data.form, [name]: event.detail.value });
  },
  pick(event) {
    const { name } = event.currentTarget.dataset;
    const choices = { type: types, difficulty: kinds, codeLanguage: languages }[name];
    this.persist({ ...this.data.form, [name]: choices[Number(event.detail.value)] });
  },
  togglePreview() { this.setData({ preview: !this.data.preview }); },
  searchLinks(event) {
    const q = typeof event.detail.value === "string" ? event.detail.value : event.detail.value.q;
    return task(this, async () => {
      const matches = await send(this.data.kind === "question" ? "knowledge-picker" : "question-picker", q || "");
      const linked = new Set(this.data.form.links.map(({ id }) => id));
      this.setData({ matches: matches.filter(({ id }) => !linked.has(id)) });
    });
  },
  addLink(event) {
    const entry = this.data.matches.find(({ id }) => id === event.currentTarget.dataset.id);
    if (!entry) return;
    this.persist({ ...this.data.form, links: [...this.data.form.links, entry] });
    this.setData({ matches: this.data.matches.filter(({ id }) => id !== entry.id) });
  },
  removeLink(event) {
    this.persist({ ...this.data.form, links: this.data.form.links.filter(({ id }) => id !== event.currentTarget.dataset.id) });
  },
  discard() {
    wx.showModal({
      title: "放弃本机草稿？", content: "将重新加载最近保存的内容。",
      success: ({ confirm }) => {
        if (!confirm) return;
        wx.removeStorageSync(this.draftKey);
        this.load();
      },
    });
  },
  save() {
    return task(this, async () => {
      const { form, kind, id } = this.data;
      const input = toInput(form, kind, this.originalOptions);
      const result = await send(kind + (id ? "-update" : "-create"), id ? { id, input, version: this.version } : input);
      wx.removeStorageSync(this.draftKey);
      wx.showToast({ title: "已保存" });
      if (id) wx.navigateBack();
      else wx.redirectTo({ url: "/pages/detail/index?kind=" + kind + "&id=" + result.id });
    });
  },
});
