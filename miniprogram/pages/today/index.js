/* global Page, wx */
const { send, requireLogin } = require("../../utils/api");
const { task, act, date, setTimezone, mobileTypes, startPractice } = require("../../utils/page");

Page({
  data: { busy: false, error: "", ready: false, minutes: [3, 5, 15] },
  onShow() {
    if (requireLogin()) this.reload();
  },
  async onPullDownRefresh() {
    await this.reload();
    wx.stopPullDownRefresh();
  },
  reload() {
    return task(this, async () => {
      const [{ overview, activity, wrongCount, cards, official, exam }, maintenance] = await Promise.all([
        send("today"), send("maintenance").catch(() => null),
      ]);
      setTimezone(overview.timezone);
      this.setData({
        ready: true, maintenance, overview, activity, wrongCount, cards, official, exam,
        goalWidth: Math.round(Math.min(1, activity.today / activity.goal) * 100),
        dueAt: date(overview.nextDueAt, overview.timezone),
      });
    });
  },
  daily(event) {
    const minutes = Number(event.currentTarget.dataset.minutes);
    return act(this, () => startPractice("practice-daily", { minutes, types: mobileTypes }));
  },
  join(event) {
    const id = event.currentTarget.dataset.id;
    return act(this, async () => {
      await send("official-join", id);
      wx.showToast({ title: "已加入" });
      const { overview, activity, wrongCount, cards, official, exam } = await send("today");
      this.setData({ overview, activity, wrongCount, cards, official, exam });
    });
  },
});
