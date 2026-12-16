/* global Page, wx */
const config = require("../../config");
const { origin } = require("../../utils/api");

function decoded(value) {
  try { return /%[0-9a-f]{2}/i.test(value) ? decodeURIComponent(value) : value; } catch { return ""; }
}

/** A path on the website ("/today", "/c/<token>"), URL-encoded once, or the home page. */
function sitePath(value) {
  const path = decoded(value || "");
  if (!/^\/(?![/\\])[^\s\0]*$/.test(path)) return "/";
  try { return encodeURI(decodeURI(path)); } catch { return "/"; }
}

Page({
  data: { src: "" },
  onLoad(query) {
    if (config.entry === "native") {
      wx.reLaunch({ url: "/pages/today/index" });
      return;
    }
    try {
      const base = origin();
      const path = sitePath(query.path);
      // A ticket from a native page (WeChat sign-in) signs the web-view in, then continues to path.
      const src = /^[A-Za-z0-9_-]{43}$/.test(query.ticket || "")
        ? base + "/api/miniprogram/web-session?ticket=" + query.ticket + "&next=" + encodeURIComponent(path)
        : base + path;
      this.setData({ src });
    } catch (error) {
      wx.showModal({ title: "知拾", content: error.message, showCancel: false });
    }
  },
  /** Forwarding shares the page being read; the friend opens the same page of the website. */
  onShareAppMessage({ webViewUrl }) {
    let path = "/";
    try {
      const base = origin();
      if (webViewUrl && webViewUrl.startsWith(base + "/")) path = webViewUrl.slice(base.length);
    } catch {
      // Without a configured origin there is nothing to share but the mini program itself.
    }
    if (path.startsWith("/api/")) path = "/";
    return { title: "知拾 · 面试题库与知识复习", path: "/pages/web/index?path=" + encodeURIComponent(path) };
  },
});
