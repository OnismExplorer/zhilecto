/* global Page */
const { send, requireLogin } = require("../../utils/api");
const { task, act, date, ratings, confirm, startPractice, mobileTypes, haptic } = require("../../utils/page");

Page({
  data: { items: [], ready: false, revealed: false, position: 0, current: null, resolved: false, busy: false, error: "", ratingOptions: Object.entries(ratings).map(([id, name]) => ({ id, name })) },
  onLoad({ mode }) {
    this.setData({ mode: mode === "cards" || mode === "quick" ? mode : "wrong" });
  },
  onShow() { if (requireLogin()) this.reload(); },
  reload() { return task(this, () => this.load()); },
  async load() {
    const { mode, resolved } = this.data;
    const items = mode === "wrong"
      ? (await send("wrong", { resolved })).map((item) => ({ ...item, when: date(item.lastWrongAt) }))
      : await send(mode === "cards" ? "knowledge-cards" : "knowledge-quick");
    this.setData({ ready: true, items, current: items[0] || null, position: 0, revealed: false });
  },
  toggle() {
    return act(this, async () => {
      this.setData({ resolved: !this.data.resolved });
      await this.load();
    });
  },
  practice() { return act(this, () => startPractice("practice-start", { config: { wrong: true, count: 10, types: mobileTypes } })); },
  remove(event) {
    return act(this, async () => {
      if (!await confirm("将该题移出错题本？", "移出")) return;
      await send("wrong-remove", [event.currentTarget.dataset.id]);
      await this.load();
    });
  },
  reveal() { this.setData({ revealed: true }); },
  rate(event) {
    const rating = event.currentTarget.dataset.id;
    if (!this.data.busy) haptic();
    return act(this, async () => {
      const { current } = this.data;
      const outcome = await send("knowledge-rate", { knowledgeId: current.id, rating, requestId: current.requestId, expectedStateVersion: current.stateVersion });
      this.next(date(outcome.nextDueAt));
    });
  },
  skip() { this.next(""); },
  next(nextDue) {
    const position = this.data.position + 1;
    this.setData({ position, current: this.data.items[position] || null, revealed: false, nextDue });
  },
});
