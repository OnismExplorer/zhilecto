/* global Page, wx */
const { send, adopt, requireLogin, wechatCode } = require("../../utils/api");
const { task, confirm } = require("../../utils/page");

/** Binds or unbinds WeChat sign-in for the account the website opened this page as. */
Page({
  data: { busy: false, error: "", ready: false, enabled: false, linked: false, expired: false },
  onLoad({ ticket }) {
    this.signedIn = ticket ? adopt(ticket) : Promise.resolve(null);
  },
  async onShow() {
    const adopted = await this.signedIn;
    if (adopted === false) return this.setData({ expired: true });
    if (requireLogin()) this.load();
  },
  load() {
    return task(this, async () => {
      const { wechatEnabled, wechatLinked, user } = await send("profile");
      this.setData({ ready: true, enabled: wechatEnabled, linked: wechatLinked, account: user.displayName || user.email });
    });
  },
  bind() {
    return task(this, async () => {
      await send("wechat-bind", await wechatCode());
      this.setData({ linked: true });
      wx.showToast({ title: "已绑定微信" });
    });
  },
  unbind() {
    return task(this, async () => {
      if (!await confirm("解绑后将不能用微信一键登录，需要使用邮箱和密码。", "解绑")) return;
      await send("wechat-unbind");
      this.setData({ linked: false });
      wx.showToast({ title: "已解绑" });
    });
  },
  back() {
    wx.navigateBack({ fail: () => wx.reLaunch({ url: "/pages/web/index?path=%2Fmanage%2Fsettings%2Faccount" }) });
  },
});
