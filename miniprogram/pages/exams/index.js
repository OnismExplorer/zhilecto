/* global Page, wx */
const { send, requireLogin } = require("../../utils/api");
const { task, date } = require("../../utils/page");
Page({
  data: { busy: false, error: "", items: [], ready: false },
  onShow() { if (requireLogin()) this.load(); },
  async onPullDownRefresh() { await this.load(); wx.stopPullDownRefresh(); },
  load() {
    return task(this, async () => {
      const items = (await send("exams")).map((exam) => ({ ...exam, date: date(exam.startedAt) }));
      this.setData({ items, ready: true });
    });
  },
});
