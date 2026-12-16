/* global Page, wx */
const { send, requireLogin, clearToken, wechatCode } = require("../../utils/api");
const { task, act, confirm, setTimezone } = require("../../utils/page");

Page({
  data: { busy: false, error: "", settings: null, name: "", official: [], passwordOpen: false, deleteOpen: false, algorithms: ["固定间隔", "FSRS"] },
  onShow() { if (requireLogin()) this.reload(); },
  async onPullDownRefresh() { await this.reload(); wx.stopPullDownRefresh(); },
  reload() { return task(this, () => this.load()); },
  async load() {
    const [profile, official] = await Promise.all([send("profile"), send("official")]);
    setTimezone(profile.settings.timezone);
    const days = profile.activity.days.map((day) => ({ ...day, level: day.rest ? "rest" : Math.min(4, Math.ceil(day.count / 2)) }));
    this.setData({ ...profile, days, name: profile.user.displayName || "", official,
      algorithmIndex: profile.settings.scheduler === "fsrs" ? 1 : 0,
      goodDays: profile.scheduler.fixed.goodDays.join("，"),
    });
  },
  save(event) {
    return act(this, async () => {
      const { timezone, dailyGoal, dailyNewLimit } = event.detail.value;
      await send("profile-save", { timezone, dailyGoal, dailyNewLimit });
      await this.load();
      wx.showToast({ title: "已保存" });
    });
  },
  rename(event) {
    return act(this, async () => {
      await send("profile-name", event.detail.value.name);
      await this.load();
      wx.showToast({ title: "已保存" });
    });
  },
  algorithm(event) { this.setData({ algorithmIndex: Number(event.detail.value) }); },
  saveAlgorithm(event) {
    return act(this, async () => {
      const { againMinutes, hardHours, goodDays, retention, maximumDays } = event.detail.value;
      const input = this.data.algorithmIndex === 1
        ? { kind: "fsrs", againMinutes, retention, maximumDays, weights: this.data.scheduler.fsrs.weights }
        : { kind: "fixed", againMinutes, hardHours, goodDays: goodDays.split(/[,，、\s]+/).filter(Boolean) };
      await send("scheduler-save", input);
      await this.load();
      wx.showToast({ title: "已保存" });
    });
  },
  toggle(event) {
    const { key } = event.currentTarget.dataset;
    this.setData({ [key]: !this.data[key] });
  },
  password(event) {
    return act(this, async () => {
      await send("profile-password", event.detail.value);
      this.setData({ passwordOpen: false });
      wx.showToast({ title: "密码已更新" });
    });
  },
  join(event) {
    const id = event.currentTarget.dataset.id;
    return act(this, async () => {
      await send("official-join", id);
      await this.load();
      wx.showToast({ title: "已加入" });
    });
  },
  logout() {
    return act(this, async () => {
      await send("logout");
      this.signedOut();
    });
  },
  bindWechat() {
    return act(this, async () => {
      await send("wechat-bind", await wechatCode());
      await this.load();
      wx.showToast({ title: "已绑定微信" });
    });
  },
  unbindWechat() {
    return act(this, async () => {
      if (!await confirm("解绑后请用知拾账号登录。", "解绑")) return;
      await send("wechat-unbind");
      this.signedOut();
    });
  },
  deleteAccount(event) {
    return act(this, async () => {
      if (!await confirm("永久删除账号、题库和学习记录？此操作无法撤销。", "删除账号")) return;
      await send("profile-delete", event.detail.value);
      this.signedOut();
    });
  },
  signedOut() {
    clearToken();
    this.setData({ settings: null, user: null, activity: null, days: [], official: [], deleteOpen: false, passwordOpen: false });
    wx.reLaunch({ url: "/pages/login/index" });
  },
});
