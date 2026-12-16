/* global Page, wx */
const { send, requireLogin } = require("../../utils/api");
const { task, mobileTypes, labels, difficulties, startPractice, confirm } = require("../../utils/page");

const sources = [{ id: "all", name: "全部题目" }, { id: "starred", name: "收藏" }, { id: "wrong", name: "错题本" }];
const orders = [{ id: "weak", name: "薄弱优先" }, { id: "random", name: "随机" }];
const typeOptions = [...mobileTypes, "coding"].map((id) => ({ id, name: labels[id] }));
const initial = { source: "all", order: "weak", count: 10, duration: 30, title: "", topic: "", tag: "", difficulty: "", types: mobileTypes };

Page({
  data: { busy: false, error: "", typeOptions, difficultyOptions: [{ id: "", name: "全部难度" }, ...Object.entries(difficulties).map(([id, name]) => ({ id, name }))], sources, orders, form: initial, chosen: {}, points: {}, topics: [], tags: [], presets: [], names: {} },
  onLoad({ mode, source, knowledge }) {
    this.setData({ mode: mode === "exam" ? "exam" : "practice", knowledge: knowledge || "", form: { ...initial, source: source === "wrong" ? "wrong" : "all" } });
  },
  onShow() {
    if (requireLogin()) this.load();
  },
  load() {
    return task(this, async () => {
      const [taxonomy, today] = await Promise.all([send("taxonomy"), this.data.mode === "practice" ? send("today") : null]);
      this.setData({ topics: [{ id: "", name: "全部专题" }, ...taxonomy.topics], tags: [{ id: "", name: "全部标签" }, ...taxonomy.tags], presets: today?.presets || [] });
      this.apply(this.data.form);
    });
  },
  apply(form) {
    const { topics, tags, difficultyOptions } = this.data;
    const chosen = Object.fromEntries(form.types.map((id) => [id, true]));
    const names = {};
    for (const [key, list] of [["topic", topics], ["tag", tags], ["difficulty", difficultyOptions], ["order", orders], ["source", sources]]) {
      names[key] = list.find((item) => item.id === form[key])?.name || list[0]?.name || "";
    }
    this.setData({ form, chosen, names, available: null });
  },
  pick(event) {
    const { field } = event.currentTarget.dataset;
    const lists = { topic: this.data.topics, tag: this.data.tags, difficulty: this.data.difficultyOptions, source: sources, order: orders };
    this.apply({ ...this.data.form, [field]: lists[field][Number(event.detail.value)].id });
  },
  input(event) {
    const { field } = event.currentTarget.dataset;
    this.apply({ ...this.data.form, [field]: event.detail.value });
  },
  pointsInput(event) {
    this.setData({ points: { ...this.data.points, [event.currentTarget.dataset.type]: event.detail.value } });
  },
  toggle(event) {
    const id = event.currentTarget.dataset.id;
    const { types } = this.data.form;
    this.apply({ ...this.data.form, types: types.includes(id) ? types.filter((type) => type !== id) : [...types, id] });
  },
  params() {
    const { mode, form, knowledge, points } = this.data;
    const { types, topic, tag, difficulty, source, order, title } = form;
    const count = Number(form.count);
    if (!types.length) throw new Error("至少选择一种题型。");
    if (!Number.isInteger(count) || count < 1 || count > (mode === "exam" ? 100 : 50)) throw new Error("请填写有效的题量。");
    if (mode === "practice") return { types, count, order, topicId: topic || undefined, tagId: tag || undefined, difficulty: difficulty ? [difficulty] : [], starred: source === "starred", wrong: source === "wrong" };
    return { types, count, source, title, topics: topic ? [topic] : [], tags: tag ? [tag] : [], knowledge: knowledge ? [knowledge] : [],
      difficulty: difficulty ? [difficulty] : [], durationMinutes: Number(form.duration) || null,
      points: Object.fromEntries(Object.entries(points).filter(([, value]) => value !== "").map(([type, value]) => [type, Number(value)])),
    };
  },
  check() {
    return task(this, async () => {
      const config = this.params();
      if (this.data.mode === "exam") {
        const counts = await send("exam-pool", config);
        this.setData({ available: Object.values(counts).reduce((sum, count) => sum + count, 0) });
      } else {
        const { count: _count, order: _order, ...filters } = config;
        this.setData({ available: await send("practice-pool", filters) });
      }
    });
  },
  start() {
    return task(this, async () => {
      const config = this.params();
      if (this.data.mode === "exam") {
        const { examId } = await send("exam-create", config);
        wx.redirectTo({ url: "/pages/exams/run?id=" + examId });
      } else await startPractice("practice-start", { config }, true);
    });
  },
  preset(event) {
    const preset = this.data.presets.find((item) => item.id === event.currentTarget.dataset.id);
    if (!preset) return;
    const { config } = preset;
    this.apply({ ...initial, ...config, topic: config.topicId || "", tag: config.tagId || "", difficulty: config.difficulty?.[0] || "", source: config.starred ? "starred" : config.wrong ? "wrong" : "all", types: config.types || typeOptions.map(({ id }) => id) });
  },
  presetName(event) { this.setData({ presetName: event.detail.value }); },
  savePreset() {
    return task(this, async () => {
      const presets = await send("practice-preset-save", { name: this.data.presetName || "", config: this.params() });
      this.setData({ presets, presetName: "" });
    });
  },
  removePreset(event) {
    const { id } = event.currentTarget.dataset;
    return task(this, async () => {
      if (await confirm("删除这个练习方案？", "删除")) this.setData({ presets: await send("practice-preset-delete", id) });
    });
  },
});
