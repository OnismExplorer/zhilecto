/* global Page, wx */
const { send, requireLogin } = require("../../utils/api");
const { task, act, labels, confirm, startPractice } = require("../../utils/page");

const headlines = { plans: "学习计划", taxonomy: "专题与标签", insights: "学习概览" };
const planDefault = { name: "", targetRole: "", targetDate: "", dailyGoal: 10, notes: "", topicIds: [] };
const categoryDefault = { name: "", description: "", color: null, parentId: null };

Page({
  data: { busy: false, error: "", ready: false, items: [], topicChoices: [], archived: false, kind: "topic", q: "", edit: null, selected: {} },
  onLoad({ mode }) {
    const activeMode = ["plans", "taxonomy", "insights"].includes(mode) ? mode : "plans";
    this.setData({ mode: activeMode, title: headlines[activeMode] });
  },
  onShow() { if (requireLogin()) this.reload(); },
  reload() { return task(this, () => this.load()); },
  async load() {
    const { mode, archived } = this.data;
    if (mode === "insights") {
      const data = await send("insights");
      this.setData({ ...data, ready: true, accuracy: data.accuracy.map((item) => ({ ...item, label: labels[item.type], percent: Math.round(item.accuracy * 100) })) });
      return;
    }
    const [categories, plans] = await Promise.all([
      send("taxonomy"), mode === "plans" ? send("plans", archived ? "archived" : "active") : null,
    ]);
    this.categories = categories;
    this.setData({ topicChoices: categories.topics, ready: true });
    if (plans) this.setData({ items: plans });
    else this.filterCategories();
  },
  filterCategories() {
    const { kind, q } = this.data;
    const entries = this.categories[kind === "topic" ? "topics" : "tags"];
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    const text = q.trim().toLowerCase();
    const items = entries.filter((entry) => !text || entry.name.toLowerCase().includes(text)).map((entry) => ({
      ...entry, parentName: byId.get(entry.parentId)?.name || "",
    }));
    this.setData({ items });
  },
  toggleArchived() {
    this.setData({ archived: !this.data.archived, edit: null });
    return this.reload();
  },
  category(event) {
    if (this.data.busy) return;
    this.setData({ kind: event.currentTarget.dataset.kind, q: "", edit: null });
    this.filterCategories();
  },
  search(event) {
    this.setData({ q: event.detail.value });
    this.filterCategories();
  },
  edit(event) {
    const { mode, kind } = this.data;
    const id = event.currentTarget.dataset.id;
    const row = this.data.items.find((item) => item.id === id);
    if (mode === "plans") {
      const edit = row ? { ...row, topicIds: row.topics.map(({ id }) => id), targetDate: row.targetDate || "" } : { ...planDefault };
      this.setData({ edit, selected: Object.fromEntries(edit.topicIds.map((id) => [id, true])) });
    } else {
      const options = this.categories[kind === "topic" ? "topics" : "tags"].filter((entry) => entry.id !== id);
      const parentChoices = [{ id: null, name: "无上级专题" }, ...options];
      const edit = row || { ...categoryDefault };
      this.setData({ edit, mergeChoices: options, parentChoices, parentIndex: Math.max(0, parentChoices.findIndex(({ id }) => id === edit.parentId)) });
    }
    wx.pageScrollTo({ scrollTop: 0, duration: 180 });
  },
  closeEditor() { this.setData({ edit: null }); },
  input(event) {
    this.setData({ ["edit." + event.currentTarget.dataset.field]: event.detail.value });
  },
  date(event) { this.setData({ "edit.targetDate": event.detail.value }); },
  clearDate() { this.setData({ "edit.targetDate": "" }); },
  topic(event) {
    const { id } = event.currentTarget.dataset;
    const { topicIds } = this.data.edit;
    const selected = !this.data.selected[id];
    this.setData({ "edit.topicIds": selected ? [...topicIds, id] : topicIds.filter((value) => value !== id), ["selected." + id]: selected });
  },
  parent(event) {
    const parentIndex = Number(event.detail.value);
    this.setData({ parentIndex, "edit.parentId": this.data.parentChoices[parentIndex].id });
  },
  save() {
    return act(this, async () => {
      const { mode, kind, edit } = this.data;
      if (mode === "plans") {
        const { id, version, name, targetRole, targetDate, notes, topicIds, dailyGoal } = edit;
        const input = { name, targetRole, targetDate, notes, topicIds, dailyGoal };
        await (id ? send("plan-update", { id, version, input }) : send("plan-create", input));
      } else {
        const { id, name, color, description, parentId } = edit;
        const input = { name, color: color || null, description, ...(kind === "topic" ? { parentId } : {}) };
        await send(id ? "taxonomy-update" : "taxonomy-create", { id, kind, input });
      }
      this.setData({ edit: null });
      await this.load();
      wx.showToast({ title: "已保存" });
    });
  },
  archive(event) {
    return act(this, async () => {
      await send("plan-status", { id: event.currentTarget.dataset.id, status: this.data.archived ? "active" : "archived" });
      await this.load();
    });
  },
  remove() {
    return act(this, async () => {
      const { edit, mode, kind } = this.data;
      if (!await confirm("永久删除「" + edit.name + "」？", "删除")) return;
      await (mode === "plans" ? send("plan-delete", edit.id) : send("taxonomy-delete", { kind, id: edit.id }));
      this.setData({ edit: null });
      await this.load();
    });
  },
  merge(event) {
    return act(this, async () => {
      const { edit, kind, mergeChoices } = this.data;
      const target = mergeChoices[Number(event.detail.value)];
      if (!target || !await confirm("将「" + edit.name + "」合并到「" + target.name + "」？", "合并")) return;
      await send("taxonomy-merge", { kind, id: edit.id, target: target.id });
      this.setData({ edit: null });
      await this.load();
    });
  },
  clean() {
    return act(this, async () => {
      const { kind } = this.data;
      if (!await confirm("清理没有关联内容的" + (kind === "topic" ? "专题" : "标签") + "？", "清理")) return;
      const { names } = await send("taxonomy-clean", kind);
      await this.load();
      wx.showToast({ title: "已清理 " + names.length + " 项", icon: "none" });
    });
  },
  start(event) {
    const { id } = event.currentTarget.dataset;
    return act(this, () => startPractice("practice-filtered", { filters: { plan: id }, size: 10 }));
  },
});
