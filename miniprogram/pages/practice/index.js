/* global Page, wx */
const { send, requireLogin } = require("../../utils/api");
const { task, act, labels, ratings, date, confirm, startPractice, haptic, hapticFor } = require("../../utils/page");
const objective = ["single", "multiple", "judge", "blank", "ordering", "output"];

function interval(seconds) {
  if (seconds < 3600) return Math.max(1, Math.round(seconds / 60)) + " 分钟";
  if (seconds < 86400) return Math.round(seconds / 3600) + " 小时";
  return Math.round(seconds / 86400) + " 天";
}

function result(items) {
  return items.reduce((stats, item) => {
    if (item.status === "rated") stats.rated++;
    if (item.status === "skipped") stats.skipped++;
    if (item.status === "pending") stats.pending++;
    if (item.score === 1) stats.right++;
    if (item.score > 0 && item.score < 1) stats.partial++;
    if (item.score === 0) stats.wrong++;
    if (item.isCorrect === false || item.rating === "again") stats.missed.push(item.questionId);
    return stats;
  }, { rated: 0, skipped: 0, pending: 0, right: 0, partial: 0, wrong: 0, missed: [] });
}

Page({
  data: { busy: false, error: "", labels, session: null, current: null, position: 0, summary: false, ratingOptions: [], elapsedLabel: "00:00" },
  onLoad({ id }) { this.setData({ id }); },
  onShow() {
    this.visibleSince = Date.now();
    this.timer = setInterval(() => this.renderClock(), 1000);
    if (requireLogin()) this.reload();
  },
  onHide() {
    this.stopClock();
    this.saveDraft();
  },
  onUnload() {
    this.stopClock();
    this.saveDraft();
  },
  /** The unsent answer is kept on the device (written at most every 400 ms while typing). */
  saveDraft() {
    clearTimeout(this.draftTimer);
    const draft = this.draft;
    this.draft = null;
    if (!draft) return;
    try { wx.setStorageSync("zhilecto.practice." + draft.id, draft.response); }
    catch { this.setData({ error: "设备存储已满，回答无法暂存。" }); }
  },
  dropDraft(id) {
    if (this.draft?.id === id) {
      clearTimeout(this.draftTimer);
      this.draft = null;
    }
    wx.removeStorageSync("zhilecto.practice." + id);
  },
  stopClock() {
    clearInterval(this.timer);
    if (this.visibleSince) this.elapsedBase = this.elapsed();
    this.visibleSince = 0;
  },
  elapsed() {
    return Math.min(24 * 3600000, (this.elapsedBase || 0) + (this.visibleSince ? Date.now() - this.visibleSince : 0));
  },
  renderClock() {
    const seconds = Math.floor(this.elapsed() / 1000);
    this.setData({ elapsedLabel: String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0") });
  },
  reload() { return task(this, () => this.loadSession(this.data.current?.id)); },
  async loadSession(keepId) {
    const session = await send("practice-session", this.data.id);
    const running = session.status === "active" || session.status === "paused";
    this.elapsedBase = running ? Math.max(this.elapsed(), session.elapsedMs) : session.elapsedMs;
    this.visibleSince = running ? Date.now() : 0;
    // A finished session (ended early, or completed elsewhere) keeps its unanswered items as
    // "pending", but they can no longer be answered: like the website, it opens on the summary.
    const pending = running ? session.items.findIndex((item) => item.status === "pending") : -1;
    const previous = session.items.findIndex((item) => item.id === keepId && item.status !== "unavailable");
    const { items, ...meta } = session;
    this.items = items;
    const summary = previous < 0 && pending < 0;
    this.setData({ session: { ...meta, count: items.length, running }, stats: result(items), summary });
    if (!summary) this.showItem(previous >= 0 ? previous : pending);
    this.renderClock();
  },
  showItem(position) {
    const current = this.items[position];
    if (!current) return;
    // Write the draft still waiting on the timer first, so reading it back gets the latest words.
    this.saveDraft();
    const saved = wx.getStorageSync("zhilecto.practice." + current.id);
    const codingAnswer = wx.getStorageSync("zhilecto.codeReference." + current.id);
    // Time on this question, counted anew after every submission (the server adds it up).
    if (this.openedItem !== current.id) this.openedAt = this.elapsed();
    this.openedItem = current.id;
    const canJudge = current.type === "coding" && this.data.session.judgeLanguages.length > 0;
    this.response = current.status === "pending" ? saved || current.response || null : current.response;
    this.setData({
      position, current: codingAnswer ? { ...current, ...codingAnswer, revealed: true } : current, summary: false,
      response: this.response,
      nextDue: "", canJudge, sampleRuns: [],
      objective: objective.includes(current.type),
      ratingOptions: Object.entries(ratings).map(([id, name]) => ({ id, name, interval: interval(current.previews[id]) })),
    });
  },
  changeResponse(event) {
    const { current } = this.data;
    if (current.status !== "pending" || (current.revealed && !this.data.canJudge) || this.data.busy) return;
    const { response, submit } = event.detail;
    this.response = response;
    // Typed answers stay in the input itself; re-rendering the page on every keystroke lags.
    if (!["text", "code", "blank", "design"].includes(response.kind)) this.setData({ response });
    this.draft = { id: current.id, response };
    clearTimeout(this.draftTimer);
    this.draftTimer = setTimeout(() => this.saveDraft(), 400);
    if (submit) this.answer();
  },
  answer() {
    return act(this, async () => {
      const { current, id } = this.data;
      if (this.data.canJudge) {
        const { item } = await send("question", current.questionId);
        const answer = { answerMd: item.answerMd, keyPointsMd: item.keyPointsMd, pitfallsMd: item.pitfallsMd };
        wx.setStorageSync("zhilecto.codeReference." + current.id, answer);
        this.setData({ current: { ...current, ...answer, revealed: true } });
        return;
      }
      let response = this.response;
      if (!response) {
        if (current.type === "essay") response = { kind: "text", text: "" };
        else if (current.type === "design") response = { kind: "design", board: { nodes: [], edges: [] }, text: "" };
        else if (current.type === "coding") response = { kind: "code", code: current.coding?.starter || "", language: current.coding?.language || "javascript" };
        // 排序题: the order on screen is already an answer.
        else if (current.type === "ordering") response = { kind: "order", order: (current.options || []).map((option) => option.id) };
        else throw new Error("请先作答。");
      }
      const submission = { sessionId: id, itemId: current.id, response, elapsedMs: this.elapsed() };
      if (objective.includes(current.type)) {
        submission.rate = { requestId: current.requestId, expectedStateVersion: current.stateVersion };
      }
      const outcome = await send("practice-answer", submission);
      hapticFor(outcome.correct);
      this.dropDraft(current.id);
      await this.loadSession(current.id);
      if (outcome.rated) this.setData({ nextDue: date(outcome.rated.nextDueAt) });
    });
  },
  code() {
    const { current, session } = this.data;
    const { response } = this;
    const preferred = current.coding?.language;
    const language = response?.language || (session.judgeLanguages.includes(preferred) ? preferred : session.judgeLanguages[0]);
    const code = response?.code ?? current.coding?.starter ?? "";
    if (!code.trim()) throw new Error("请先写下代码。");
    return { code, language };
  },
  runSamples() {
    return act(this, async () => {
      const sampleRuns = await send("practice-code-run", { questionId: this.data.current.questionId, ...this.code() });
      this.setData({ sampleRuns });
    });
  },
  submitCode() {
    return act(this, async () => {
      const { current, id } = this.data;
      const outcome = await send("practice-code-submit", {
        sessionId: id, itemId: current.id, ...this.code(), viewedAnswer: current.revealed,
        requestId: current.requestId, expectedStateVersion: current.stateVersion, elapsedMs: this.elapsed(),
        spentMs: Math.max(0, this.elapsed() - (this.openedAt || 0)),
      });
      this.openedAt = this.elapsed();
      hapticFor(outcome.submission ? outcome.submission.verdict === "AC" : null);
      this.dropDraft(current.id);
      await this.loadSession(current.id);
      if (outcome.rated) this.setData({ nextDue: date(outcome.rated.nextDueAt) });
    });
  },
  rate(event) {
    const { rating } = event.currentTarget.dataset;
    if (!this.data.busy) haptic();
    return act(this, async () => {
      const { current, id } = this.data;
      const rated = await send("practice-rate", {
        sessionId: id, itemId: current.id, rating, requestId: current.requestId,
        expectedStateVersion: current.stateVersion, elapsedMs: this.elapsed(),
      });
      await this.loadSession(current.id);
      this.setData({ nextDue: date(rated.nextDueAt) });
    });
  },
  skip() {
    return act(this, async () => {
      const { current, id } = this.data;
      await send("practice-skip", { sessionId: id, itemId: current.id, elapsedMs: this.elapsed() });
      this.dropDraft(current.id);
      await this.loadSession();
    });
  },
  undo() {
    return act(this, async () => {
      await send("practice-undo", { sessionId: this.data.id, itemId: this.data.current.id });
      await this.loadSession(this.data.current.id);
    });
  },
  /** Items that can be opened: not archived, and once the session has ended, not left unanswered. */
  viewable(item) {
    return item.status !== "unavailable" && (this.data.session.running || item.status !== "pending");
  },
  next() {
    const { position } = this.data;
    const following = this.items.findIndex((item, index) => index > position && this.viewable(item));
    if (following >= 0) return this.showItem(following);
    const pending = this.data.session.running ? this.items.findIndex((item) => item.status === "pending") : -1;
    if (pending >= 0) this.showItem(pending);
    else this.setData({ summary: true });
  },
  previous() {
    const { position } = this.data;
    for (let index = position - 1; index >= 0; index--) {
      if (this.viewable(this.items[index])) { this.showItem(index); break; }
    }
  },
  pause() {
    return act(this, async () => {
      await send("practice-pause", { id: this.data.id, elapsedMs: this.elapsed() });
      wx.navigateBack({ fail: () => wx.switchTab({ url: "/pages/today/index" }) });
    });
  },
  finish() {
    return act(this, async () => {
      if (!await confirm("结束后，本次尚未完成的题目将被跳过。", "结束练习")) return;
      await send("practice-finish", { id: this.data.id, elapsedMs: this.elapsed() });
      haptic("success");
      await this.loadSession();
    });
  },
  retryWrong() {
    return act(this, () => startPractice("practice-questions", { ids: this.data.stats.missed }, true));
  },
});
