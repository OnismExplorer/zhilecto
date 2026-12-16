/* global Page, wx */
const { origin } = require("../../utils/api");

function decoded(value) {
  try { return /%[0-9a-f]{2}/i.test(value || "") ? decodeURIComponent(value) : value || ""; } catch { return ""; }
}

/**
 * Forwards a share card made on the website to a WeChat chat. The friend opens the card's public
 * page (/c/<token>) in the mini program; it needs no account. The top of this page doubles as the
 * forwarded message's picture.
 */
Page({
  data: { token: "", title: "", link: "" },
  onLoad(query) {
    const token = /^[\w-]{16,64}$/.test(query.token || "") ? query.token : "";
    const title = decoded(query.title).slice(0, 60) || "来看看我在知拾的学习成果";
    let link = "";
    try { link = token ? origin() + "/c/" + token : ""; } catch { /* shown as unavailable below */ }
    this.setData({ token, title, link });
    if (token) wx.showShareMenu({ menus: ["shareAppMessage"] });
  },
  copy() {
    wx.setClipboardData({ data: this.data.title + " " + this.data.link });
  },
  back() {
    wx.navigateBack({ fail: () => wx.reLaunch({ url: "/pages/web/index" }) });
  },
  onShareAppMessage() {
    const { token, title } = this.data;
    return { title, path: "/pages/web/index?path=" + encodeURIComponent(token ? "/c/" + token : "/") };
  },
});
