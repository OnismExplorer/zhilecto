/* global wx, getCurrentPages */
const config = require("../config");
const tokenKey = "zhilecto.session";
const originKey = "zhilecto.sessionOrigin";
const userKey = "zhilecto.sessionUser";
let loginPending = false;

function origin() {
  const { envVersion } = wx.getAccountInfoSync().miniProgram;
  const value = config.apiOrigin || (envVersion === "develop" ? config.developmentOrigin : "");
  if (!value) throw new Error("请配置知拾服务端 HTTPS 地址。");
  if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?\/?$/i.test(value) &&
      !(envVersion === "develop" && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(value))) {
    throw new Error("知拾服务地址格式无效。");
  }
  return value.replace(/\/$/, "");
}

function endpoint(operation) {
  return origin() + "/api/miniprogram/" + operation;
}

function token() {
  return wx.getStorageSync(originKey) === origin() ? wx.getStorageSync(tokenKey) : "";
}

function authHeader() {
  const current = token();
  return current ? { Authorization: "Bearer " + current } : {};
}

function saveToken(value, userId) {
  const changed = wx.getStorageSync(originKey) !== origin() || wx.getStorageSync(userKey) !== userId;
  wx.setStorageSync(originKey, origin());
  wx.setStorageSync(userKey, userId);
  wx.setStorageSync(tokenKey, value);
  return changed;
}

function clearToken() {
  wx.removeStorageSync(tokenKey);
}

function wechatCode() {
  return new Promise((resolve, reject) => wx.login({
    success: ({ code }) => code ? resolve(code) : reject(new Error("无法获取微信登录凭证，请重试。")),
    fail: () => reject(new Error("无法连接微信登录，请重试。")),
  }));
}

/** Where the mini program starts: the website (web-view), or the native pages (config.entry). */
function home() {
  return config.entry === "native" ? "/pages/today/index" : "/pages/web/index";
}

function pageUrl(page) {
  const query = Object.entries(page.options || {})
    .filter(([key]) => key !== "ticket")
    .map(([key, value]) => key + "=" + encodeURIComponent(value)).join("&");
  return "/" + page.route + (query ? "?" + query : "");
}

/**
 * Replaces the page stack with the login page (no back button: going back to a page that needs
 * a login would only open it again), which returns to `redirect` once signed in.
 */
function openLogin() {
  const page = getCurrentPages().slice(-1)[0];
  if (loginPending || page?.route === "pages/login/index") return;
  loginPending = true;
  const redirect = page ? "?redirect=" + encodeURIComponent(pageUrl(page)) : "";
  wx.reLaunch({ url: "/pages/login/index" + redirect, complete: () => { loginPending = false; } });
}

function requireLogin() {
  try {
    if (token()) return true;
  } catch {
    // The login page can show the configuration error when the user tries to connect.
  }
  openLogin();
  return false;
}

function networkError() {
  return new Error("无法连接知拾服务，请检查网络后重试。");
}

function decode(response, sentToken) {
  if (response.statusCode === 401 && sentToken && sentToken === token()) {
    clearToken();
    openLogin();
  }
  let result = response.data;
  if (typeof result === "string") {
    try { result = JSON.parse(result); } catch { result = null; }
  }
  if (response.statusCode >= 200 && response.statusCode < 300 && result?.ok) return result.data;
  const errors = Object.values(result?.fieldErrors || {});
  throw Object.assign(new Error(errors.join("；") || result?.message || "服务暂时无法完成操作，请重试。"), result || {});
}

const JUDGED = ["practice-code-run", "practice-code-submit", "exam-submit"];

function send(operation, body = null, extra = {}) {
  return new Promise((resolve, reject) => {
    const current = token();
    wx.request({
      url: endpoint(operation),
      method: "POST",
      data: body instanceof ArrayBuffer ? body : JSON.stringify(body),
      // Judging a question's cases can take minutes; everything else answers at once.
      timeout: JUDGED.includes(operation) ? 300000 : 60000,
      header: { ...authHeader(), "Content-Type": "application/json", ...extra },
      success(response) {
        try { resolve(decode(response, current)); } catch (error) { reject(error); }
      },
      fail: () => reject(networkError()),
    });
  });
}

function download(operation) {
  return new Promise((resolve, reject) => {
    const current = token();
    wx.downloadFile({
      url: endpoint(operation),
      header: authHeader(),
      timeout: 120000,
      success(response) {
        if (response.statusCode === 200) resolve(response.tempFilePath);
        else {
          try { decode(response, current); } catch (error) { reject(error); }
        }
      },
      fail: () => reject(networkError()),
    });
  });
}

function upload(operation, path, formData) {
  return new Promise((resolve, reject) => {
    const current = token();
    wx.uploadFile({
      url: endpoint(operation), filePath: path, name: "files", formData, header: authHeader(), timeout: 120000,
      success(response) {
        try { resolve(decode(response, current)); } catch (error) { reject(error); }
      },
      fail: () => reject(networkError()),
    });
  });
}

/**
 * Signs this side in with a one-time ticket from the website (a native page opened from the
 * web-view). Resolves false when the ticket is missing, used or expired.
 */
async function adopt(ticket) {
  if (!ticket) return false;
  try {
    const { token: value, userId } = await send("handoff", ticket);
    saveToken(value, userId);
    return true;
  } catch {
    return false;
  }
}

/** Opens the website signed in as the current user (a one-time ticket for the web-view). */
async function openWeb(path = "/") {
  const ticket = await send("web-ticket");
  wx.reLaunch({ url: "/pages/web/index?ticket=" + encodeURIComponent(ticket) + "&path=" + encodeURIComponent(path) });
}

module.exports = { origin, send, download, upload, saveToken, clearToken, requireLogin, openLogin, wechatCode, adopt, openWeb, home };
