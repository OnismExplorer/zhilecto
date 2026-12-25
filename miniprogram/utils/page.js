/* global wx */
const { send } = require("./api");
const labels = { essay: "问答", single: "单选", multiple: "多选", judge: "判断", blank: "填空", coding: "编程", ordering: "排序", output: "代码输出", design: "系统设计" };
const ratings = { again: "不会", hard: "模糊", good: "熟悉" };
const difficulties = { easy: "简单", medium: "中等", hard: "困难" };
const types = Object.keys(labels);
const mobileTypes = types.filter((type) => type !== "coding");
const codingLanguages = ["javascript", "typescript", "python", "java", "go", "cpp", "c", "rust", "sql", "shell", "other"];
let profileTimezone = "Asia/Shanghai";

function setTimezone(timezone) {
  if (timezone) profileTimezone = timezone;
}

function date(value, timezone = profileTimezone) {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("zh-CN", { timeZone: timezone, dateStyle: "short", timeStyle: "short", hour12: false }).format(parsed);
  } catch {
    return parsed.toLocaleString();
  }
}

/**
 * A short vibration: "tap" when a choice is pressed (before the network answers), "success" when
 * something is done or right, "failure" when it is wrong or did not work. Ignored where unsupported.
 */
const HAPTICS = { tap: "light", success: "medium", failure: "heavy" };
function haptic(kind = "tap") {
  try {
    wx.vibrateShort({ type: HAPTICS[kind] || "light", fail() {} });
  } catch {
    // No vibration on this device or base library.
  }
}

/** The vibration for a graded answer (open answers have no verdict). */
function hapticFor(correct) {
  if (correct === true) haptic("success");
  else if (correct === false) haptic("failure");
}

/** Shows a failure where it is seen: a toast, or a dialog when the message is too long for one. */
function notify(message) {
  haptic("failure");
  if (message.length <= 28) wx.showToast({ title: message, icon: "none", duration: 2500 });
  else wx.showModal({ title: "没有完成", content: message, showCancel: false, confirmText: "知道了" });
}

/**
 * Runs one request at a time for a page. A failure is shown in the page's `error` (loading, and
 * forms whose error sits beside the button), or with `{ toast: true }` as a toast, for actions
 * whose button may be far from where the page shows errors.
 */
async function task(page, action, { toast = false } = {}) {
  if (page.data.busy) return;
  page.setData({ busy: true, error: "" });
  try {
    await action();
  } catch (error) {
    const message = error.message || "操作失败，请重试。";
    if (toast) notify(message);
    else page.setData({ error: message });
  } finally {
    page.setData({ busy: false });
  }
}

/** An action whose failure is shown as a toast (see task). */
function act(page, action) {
  return task(page, action, { toast: true });
}

function confirm(content, confirmText = "确认", cancelText = "取消") {
  return new Promise((resolve) => wx.showModal({
    title: "知拾", content, confirmText, cancelText,
    success: (result) => resolve(result.confirm), fail: () => resolve(false),
  }));
}

function showPractice(id, replacePage = false) {
  const url = "/pages/practice/index?id=" + id;
  if (replacePage) wx.redirectTo({ url });
  else wx.navigateTo({ url });
}

async function startPractice(operation, body, replacePage = false) {
  try {
    const { sessionId } = await send(operation, body);
    showPractice(sessionId, replacePage);
  } catch (error) {
    if (!error.openSessionId) throw error;
    const replace = await confirm("你有一次未结束的练习。", "开始新的", "继续练习");
    if (!replace) {
      showPractice(error.openSessionId, replacePage);
      return;
    }
    const { sessionId } = await send(operation, { ...body, replace: true });
    showPractice(sessionId, replacePage);
  }
}

module.exports = { labels, ratings, difficulties, types, mobileTypes, codingLanguages, date, setTimezone, task, act, notify, haptic, hapticFor, confirm, startPractice };
