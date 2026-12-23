/* global Page, wx */
const { send, requireLogin } = require("../../utils/api");
const { task, act, date, labels, ratings, difficulties, confirm, startPractice } = require("../../utils/page");

Page({
  data: { busy: false, error: "", shown: false, item: null, noteOpen: false },
  onLoad({ kind, id }) {
    this.setData({ kind: kind === "knowledge" ? "knowledge" : "question", id });
  },
  onShow() {
    if (requireLogin()) this.reload();
  },
  reload() {
    return task(this, () => this.loadItem());
  },
  async loadItem() {
    const { kind, id } = this.data;
    // Without an id the server can only refuse the request; say what to do instead.
    if (!id) throw new Error(kind === "knowledge" ? "没有找到要打开的知识点，请返回列表重新选择。" : "没有找到要打开的题目，请返回列表重新选择。");
    const data = await send(kind === "knowledge" ? "knowledge-item" : "question", id);
    const item = data.item;
    const history = (data.history || []).map((entry) => ({
      ...entry,
      label: entry.kind === "reset" ? "重置复习进度" : ratings[entry.rating],
      atLabel: date(entry.at), dueLabel: date(entry.nextDueAt),
    }));
    this.setData({
      ...data, history, note: data.note || "", dueLabel: date(item.review?.dueAt),
      meta: [labels[item.type], difficulties[item.difficulty], item.topicName, ...(item.tags || []).map((tag) => tag.name)].filter(Boolean).join(" · "),
    });
  },
  reveal() { this.setData({ shown: !this.data.shown }); },
  practice() {
    const { item, kind } = this.data;
    const ids = kind === "question" ? [item.id] : (item.questions || []).filter((q) => !q.archived).map((q) => q.id).slice(0, 100);
    return act(this, () => startPractice("practice-questions", { ids }));
  },
  archive() {
    return act(this, async () => {
      const { item, kind } = this.data;
      const archived = !item.archivedAt;
      if (archived && !await confirm("归档后，这条内容不会出现在日常学习中。", "归档")) return;
      await send(kind + "-archive", { id: item.id, archived });
      await this.loadItem();
    });
  },
  remove() {
    return act(this, async () => {
      const { item, kind } = this.data;
      if (!await confirm("内容会移到回收站，30 天内可以恢复，之后自动彻底删除。", "删除")) return;
      await send("trash", { kind, ids: [item.id] });
      wx.showToast({ title: "已移到回收站" });
      await this.loadItem();
    });
  },
  restore() {
    return act(this, async () => {
      const { item, kind } = this.data;
      await send("trash-restore", { kind, ids: [item.id] });
      wx.showToast({ title: "已恢复" });
      await this.loadItem();
    });
  },
  star() {
    return act(this, async () => {
      const { item, kind } = this.data;
      await send(kind + "-star", { id: item.id, starred: !item.starredAt });
      await this.loadItem();
    });
  },
  reset() {
    return act(this, async () => {
      if (!await confirm("将这道题的复习进度重置为新题？", "重置")) return;
      await send("question-reset", this.data.id);
      await this.loadItem();
    });
  },
  queue() {
    return act(this, async () => {
      await send("knowledge-queue", this.data.id);
      wx.showToast({ title: "已加入复习" });
    });
  },
  editNote() { this.setData({ noteOpen: true }); },
  noteInput(event) { this.setData({ note: event.detail.value }); },
  saveNote() {
    return act(this, async () => {
      await send("question-note", { id: this.data.id, text: this.data.note });
      this.setData({ noteOpen: false });
    });
  },
});
