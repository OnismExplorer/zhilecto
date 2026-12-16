/* global Page, wx */
const { send, saveToken, wechatCode, openWeb, home } = require("../../utils/api");
const { task } = require("../../utils/page");

function decoded(value) {
  try { return /%[0-9a-f]{2}/i.test(value || "") ? decodeURIComponent(value) : value || ""; } catch { return ""; }
}

/**
 * Two ways in: from a native page that needs a login (returns to `redirect`), or from the website's
 * "微信快捷登录" (mode=wechat: signs in with WeChat, then signs the web-view in and opens `next`).
 */
Page({
  data: { email: "", password: "", busy: false, error: "", wechatLogin: false, mode: "native" },
  onLoad(query) {
    const redirect = decoded(query.redirect);
    const next = decoded(query.next);
    this.redirect = /^\/pages\/[\w/-]+(\?.*)?$/.test(redirect) ? redirect : "";
    this.next = /^\/(?![/\\])/.test(next) ? next : "/today";
    const mode = query.mode === "wechat" ? "wechat" : "native";
    this.setData({ mode });
    if (mode === "wechat") {
      this.setData({ wechatLogin: true });
      this.wechat();
    } else {
      send("capabilities").then(({ wechatLogin }) => this.setData({ wechatLogin })).catch(() => {});
    }
  },
  update(event) {
    this.setData({ [event.currentTarget.dataset.field]: event.detail.value });
  },
  login(event) {
    return task(this, async () => {
      const { email, password } = event.detail.value;
      await this.complete(await send("login", { email, password }));
    });
  },
  wechat() {
    return task(this, async () => this.complete(await send("wechat-login", await wechatCode())));
  },
  async complete({ token, userId }) {
    saveToken(token, userId);
    this.setData({ password: "" });
    if (this.data.mode === "wechat") await openWeb(this.next);
    else if (this.redirect) wx.reLaunch({ url: this.redirect });
    // Signed in natively with the website as the home page: sign the web-view in too.
    else if (home() === "/pages/web/index") await openWeb("/today");
    else wx.reLaunch({ url: home() });
  },
  /** Back to the website's own login (email, GitHub, sign-up). */
  webLogin() {
    wx.reLaunch({ url: "/pages/web/index?path=" + encodeURIComponent("/login?next=" + encodeURIComponent(this.next)) });
  },
});
