/* global wx */
const { send, requireLogin } = require("./api");
const { task, labels, ratings, date } = require("./page");

function collection(kind) {
  const questions = kind === "question";
  return {
    data: {
      kind, heading: questions ? "题库" : "知识库",
      searchHint: questions ? "搜索题目、答案、要点" : "搜索知识点", busy: false, error: "",
      items: [], params: {}, page: 1, pages: 1, total: 0,
      topics: [], tags: [], topicName: "全部专题", tagName: "全部标签",
      masteryName: "掌握程度", typesName: "全部题型",
      mastery: [
        { id: "", name: "掌握程度" }, { id: "due", name: "已到期" }, { id: "new", name: "新题" },
        ...Object.entries(ratings).map(([id, name]) => ({ id, name })),
      ],
      typeOptions: [{ id: "", name: "全部题型" }, ...Object.entries(labels).map(([id, name]) => ({ id, name }))],
    },
    onShow() {
      if (requireLogin()) this.reload(true);
    },
    async onPullDownRefresh() {
      await this.reload(true);
      wx.stopPullDownRefresh();
    },
    reload(loadTaxonomy = false) {
      return task(this, async () => {
        const { params, page } = this.data;
        const [list, taxonomy] = await Promise.all([
          send(questions ? "questions" : "knowledge", { ...params, page: String(page) }),
          loadTaxonomy ? send("taxonomy") : null,
        ]);
        const items = list.items.map((item) => ({
          ...item,
          meta: [questions ? labels[item.type] : item.questionCount + " 道关联题", item.topicName,
            ratings[item.lastRating], item.dueAt ? "复习 " + date(item.dueAt) : "", item.starredAt ? "已收藏" : ""]
            .filter(Boolean).join(" · "),
        }));
        this.setData({ items, page: list.page, total: list.total, pages: Math.max(1, Math.ceil(list.total / (list.pageSize || 10))) });
        if (taxonomy) {
          const topics = [{ id: "", name: "全部专题" }, { id: "none", name: "未分类" }, ...taxonomy.topics];
          const tags = [{ id: "", name: "全部标签" }, ...taxonomy.tags];
          this.setData({ topics, tags, topicName: topics.find((item) => item.id === params.topic)?.name || topics[0].name,
            tagName: tags.find((item) => item.id === params.tag)?.name || tags[0].name });
        }
      });
    },
    search(event) {
      const value = event.detail.value;
      return this.change({ q: typeof value === "string" ? value : value.q });
    },
    change(patch) {
      if (this.data.busy) return;
      this.setData({ params: { ...this.data.params, ...patch }, page: 1 });
      return this.reload();
    },
    pick(event) {
      if (this.data.busy) return;
      const { key } = event.currentTarget.dataset;
      const lists = { topic: this.data.topics, tag: this.data.tags, mastery: this.data.mastery, types: this.data.typeOptions };
      const item = lists[key][Number(event.detail.value)];
      if (!item) return;
      this.setData({ [key + "Name"]: item.name });
      return this.change({ [key]: item.id });
    },
    toggle(event) {
      const { key } = event.currentTarget.dataset;
      return this.change({ [key]: this.data.params[key] ? "" : key === "status" ? "archived" : "1" });
    },
    turn(event) {
      if (this.data.busy) return;
      this.setData({ page: this.data.page + Number(event.currentTarget.dataset.step) });
      return this.reload();
    },
  };
}

module.exports = { collection };
