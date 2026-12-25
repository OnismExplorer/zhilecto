/* global Page, wx */
const { send, requireLogin } = require("../../utils/api");
const { task, act, labels, ratings, confirm, startPractice, haptic } = require("../../utils/page");

function key(exam, item) { return "zhilecto.exam." + exam + "." + item; }

Page({
  data: { busy: false, error: "", count: 0, current: null, position: 0, labels, ratingOptions: Object.entries(ratings).map(([id, name]) => ({ id, name })) },
  onLoad({ id }) { this.setData({ id }); },
  onShow() {
    this.away = false;
    if (requireLogin()) this.reload();
    this.clock = setInterval(() => this.tick(), 1000);
  },
  onHide() { this.leave(); },
  // Leaving within the save delay must not drop the last answer: it is kept and sent now.
  onUnload() { this.unloaded = true; this.leave(); },
  leave() {
    this.away = true;
    clearInterval(this.clock);
    clearTimeout(this.saveTimer);
    clearTimeout(this.judgeTimer);
    this.persist();
    void this.flush().catch(() => {});
  },
  reload() { return task(this, () => this.loadExam()); },
  async loadExam() {
    const exam = await send("exam", this.data.id);
    const { items, score, ...meta } = exam;
    this.items = items;
    if (exam.status === "active" && await this.sendStored(exam.id).catch(() => false)) {
      return this.loadExam();
    }
    this.clockOffset = Date.parse(exam.now) - Date.now();
    const pending = items.findIndex((item) => !item.response);
    const position = this.data.current ? Math.min(this.data.position, items.length - 1) : exam.status === "active" && pending >= 0 ? pending : 0;
    const tiles = items.map((item) => ({
      id: item.id, flagged: item.flagged, answered: !!item.response || !!wx.getStorageSync(key(exam.id, item.id)),
    }));
    if (exam.status === "submitted") items.forEach((item) => wx.removeStorageSync(key(exam.id, item.id)));
    this.setData({ exam: meta, count: items.length, tiles, scoreLabel: score?.ratio == null ? "待评估" : Math.round(score.ratio * 100) + " 分",
      missed: items.filter((item) => item.response && (item.score === 0 || item.isCorrect === false)).map((item) => item.questionId),
    });
    this.showItem(position);
    this.tick();
    this.watchJudge();
  },
  /** Coding answers are judged after handing in: how far that is, until the results are there. */
  watchJudge() {
    clearTimeout(this.judgeTimer);
    const { judging } = this.data.exam;
    const running = !!judging && !judging.stopped;
    this.setData({ judging: running, judgeText: running
      ? "正在评测编程题" + (judging.answers > 1 ? " " + judging.answer + " / " + judging.answers : "") + (judging.total > 1 ? " · 用例 " + judging.done + " / " + judging.total : "") + "…"
      : "" });
    if (running && !this.away) this.judgeTimer = setTimeout(() => this.loadExam().catch(() => this.watchJudge()), 3000);
  },
  showItem(position) {
    const current = this.items[position];
    if (!current) return;
    const saved = this.data.exam.status === "active" ? wx.getStorageSync(key(this.data.id, current.id)) : null;
    this.setData({ current, position, response: saved?.response || current.response || null, scheduled: !!saved });
  },
  tick() {
    const { exam } = this.data;
    if (!exam || exam.status !== "active" || !exam.deadlineAt) return;
    // Under maintenance the clock stands still; the time comes back afterwards.
    const now = exam.paused ? Date.parse(exam.now) : Date.now() + this.clockOffset;
    const seconds = Math.max(0, Math.ceil((Date.parse(exam.deadlineAt) - now) / 1000));
    this.setData({ remaining: String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0") });
    if (!seconds && !this.data.busy) this.reload();
  },
  changeResponse(event) {
    if (this.data.exam.status !== "active" || this.data.busy) return;
    const { response } = event.detail;
    const { current, position, tiles, scheduled } = this.data;
    this.pending = { response, stamp: Date.now(), itemId: current.id, stored: false };
    const patch = {};
    // Typed answers stay in the input itself; re-rendering on every keystroke lags on phones.
    if (!["text", "code", "blank", "design"].includes(response.kind)) patch.response = response;
    if (!scheduled) patch.scheduled = true;
    if (!tiles[position].answered) patch["tiles[" + position + "].answered"] = true;
    if (Object.keys(patch).length) this.setData(patch);
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.persist();
      this.flush().catch((error) => this.toast(error));
    }, 450);
  },
  /** Keeps the unsent answer on the device, so it survives going offline or closing the page. */
  persist() {
    const entry = this.pending;
    if (!entry || entry.stored) return;
    try {
      wx.setStorageSync(key(this.data.id, entry.itemId), { response: entry.response, stamp: entry.stamp });
      entry.stored = true;
    } catch {
      this.setData({ error: "设备存储已满，断网时无法暂存回答。" });
    }
  },
  /**
   * Sends answers kept on the device by an earlier visit (closed before they were saved). Resolves
   * true when the exam closed meanwhile and must be loaded again.
   */
  async sendStored(examId) {
    for (const item of this.items) {
      const path = key(examId, item.id);
      const stored = wx.getStorageSync(path);
      if (!stored || this.pending?.itemId === item.id) continue;
      try {
        await send("exam-answer", { examId, itemId: item.id, response: stored.response });
      } catch (error) {
        if (error.reason === "EXAM_CLOSED") return true;
        throw error;
      }
      if (wx.getStorageSync(path)?.stamp === stored.stamp) wx.removeStorageSync(path);
      item.response = stored.response;
    }
    return false;
  },
  async flush() {
    clearTimeout(this.saveTimer);
    if (this.inFlight) await this.inFlight;
    const { id, current } = this.data;
    if (!current || this.data.exam.status !== "active") return;
    const stored = wx.getStorageSync(key(id, current.id));
    const entry = this.pending || (stored && { ...stored, itemId: current.id, stored: true });
    if (!entry) return;
    this.pending = null;
    const path = key(id, entry.itemId);
    const save = send("exam-answer", { examId: id, itemId: entry.itemId, response: entry.response });
    this.inFlight = save;
    try {
      await save;
      if (wx.getStorageSync(path)?.stamp === entry.stamp) wx.removeStorageSync(path);
      const item = this.items.find(({ id }) => id === entry.itemId);
      if (item) item.response = entry.response;
      if (!this.unloaded && this.data.current.id === entry.itemId && !this.pending) this.setData({ scheduled: false });
    } catch (error) {
      if (!this.pending) {
        this.pending = entry;
        this.persist();
      }
      if (error.reason === "EXAM_CLOSED") {
        this.pending = null;
        if (!this.unloaded) await this.loadExam();
      } else throw error;
    } finally {
      if (this.inFlight === save) this.inFlight = null;
    }
  },
  go(event) {
    const { index } = event.currentTarget.dataset;
    return act(this, async () => {
      if (this.data.exam.status === "active") await this.flush();
      this.showItem(Number(index));
    });
  },
  flag() {
    if (!this.data.busy) haptic();
    return act(this, async () => {
      await this.flush();
      const { id, current, position, exam } = this.data;
      if (exam.status !== "active") return;
      const flagged = !current.flagged;
      await send("exam-answer", { examId: id, itemId: current.id, flagged });
      this.items[position].flagged = flagged;
      this.setData({ "current.flagged": flagged, ["tiles[" + position + "].flagged"]: flagged });
    });
  },
  retrySave() { return act(this, () => this.flush()); },
  toast(error) {
    wx.showToast({ title: error.message || "保存失败，请重试。", icon: "none" });
  },
  submit() {
    return act(this, async () => {
      const { tiles } = this.data;
      const unanswered = tiles.filter((tile) => !tile.answered).length;
      const flagged = tiles.filter((tile) => tile.flagged).length;
      const notes = [unanswered && "还有 " + unanswered + " 题未作答", flagged && flagged + " 题标记待查"].filter(Boolean);
      if (!await confirm((notes.length ? notes.join("，") + "。" : "") + "确认交卷并查看结果？", "交卷")) return;
      await this.flush();
      if (this.data.exam.status === "submitted") return;
      // Answers kept on the device from an earlier visit are part of the paper too.
      if (await this.sendStored(this.data.id)) return this.loadExam();
      await send("exam-submit", this.data.id);
      haptic("success");
      await this.loadExam();
    });
  },
  rate(event) {
    const { rating } = event.currentTarget.dataset;
    if (!this.data.busy) haptic();
    return act(this, async () => {
      await send("exam-rate", { examId: this.data.id, itemId: this.data.current.id, rating });
      await this.loadExam();
    });
  },
  retryWrong() {
    return act(this, () => startPractice("practice-questions", { ids: this.data.missed }, true));
  },
  remove() {
    return act(this, async () => {
      if (!await confirm("删除这次考试记录？", "删除")) return;
      await send("exam-delete", this.data.id);
      wx.navigateBack();
    });
  },
});
