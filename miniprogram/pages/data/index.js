/* global Page, wx */
const { send, download, upload, requireLogin, adopt } = require("../../utils/api");
const { task, act, labels, confirm } = require("../../utils/page");

const files = {
  questions: ["csv", "xlsx", "apkg"], knowledge: ["md", "markdown", "zip"], restore: ["json", "zip"],
};
const duplicates = [{ id: "skip", name: "跳过重复" }, { id: "overwrite", name: "覆盖已有内容" }, { id: "keep_both", name: "保留两份" }];
const exportsList = [
  { id: "import-template", name: "CSV 导入模板", filename: "知拾题库导入模板.csv" },
  { id: "export-questions", name: "题库 CSV", filename: "知拾题库.csv" },
  { id: "export-questions?format=xlsx", name: "题库 Excel", filename: "知拾题库.xlsx" },
  { id: "export-knowledge", name: "知识点 Markdown ZIP", filename: "知拾知识库.zip" },
  { id: "backup", name: "完整备份 ZIP", filename: "知拾完整备份.zip" },
  { id: "backup?format=json", name: "备份 JSON", filename: "知拾备份.json" },
];

function read(path, encoding) {
  return new Promise((resolve, reject) => wx.getFileSystemManager().readFile({
    filePath: path, encoding, success: ({ data }) => resolve(data), fail: () => reject(new Error("无法读取文件，请重新选择。")),
  }));
}

function choose(extensions) {
  return new Promise((resolve, reject) => wx.chooseMessageFile({
    count: 1, type: "file", extension: extensions,
    success: ({ tempFiles }) => resolve(tempFiles[0]),
    fail: (error) => /cancel/.test(error.errMsg) ? resolve(null) : reject(new Error("无法从微信聊天选择文件。")),
  }));
}

function fileKind(name) {
  return name.toLowerCase().split(".").pop();
}

Page({
  data: { mode: "questions", busy: false, error: "", duplicates, duplicateIndex: 0, exportsList, preview: null, pasted: "", page: 1, skipped: {} },
  /** Opened from the website: `ticket` signs in, `mode` picks what to import, `section=export` scrolls to the exports. */
  onLoad({ ticket, mode, section }) {
    if (files[mode]) this.setData({ mode });
    this.section = section;
    this.signedIn = ticket ? adopt(ticket) : Promise.resolve(null);
  },
  async onShow() {
    const adopted = await this.signedIn;
    if (adopted === false) {
      this.setData({ error: "登录凭证已失效，请返回网页再试一次。", expired: true });
      return;
    }
    if (!requireLogin()) return;
    if (this.section === "export") {
      this.section = null;
      wx.pageScrollTo({ selector: "#exports", duration: 240 });
    }
  },
  mode(event) {
    if (this.data.busy) return;
    this.reset(event.currentTarget.dataset.mode);
  },
  reset(mode = this.data.mode) {
    this.source = null;
    this.file = null;
    this.preview = null;
    this.requestId = "";
    this.setData({ mode, preview: null, page: 1, previewRows: [], previewTotal: 0, filename: "", result: "", error: "", duplicateIndex: 0, skipped: {}, decisions: {} });
  },
  paste(event) { this.setData({ pasted: event.detail.value }); },
  pastePreview() {
    return task(this, async () => {
      if (!this.data.pasted.trim()) throw new Error("请粘贴 CSV 内容。");
      this.reset("questions");
      this.source = { format: "csv", text: this.data.pasted };
      this.setData({ filename: "粘贴的 CSV" });
      await this.previewQuestions();
    });
  },
  chooseFile() {
    return task(this, async () => {
      const { mode } = this.data;
      const file = await choose(files[mode]);
      if (!file) return;
      this.reset(mode);
      const extension = fileKind(file.name);
      if (!files[mode].includes(extension)) throw new Error("请选择支持的文件格式。");
      this.file = file;
      this.setData({ filename: file.name });
      if (mode === "questions") {
        if (file.size > (extension === "csv" ? 5 : 10) * 1024 * 1024) throw new Error("文件太大，请拆分后导入。");
        this.source = extension === "csv" ? { format: "csv", text: await read(file.path, "utf8") } : { format: extension, data: await read(file.path, "base64") };
        await this.previewQuestions();
      } else if (mode === "knowledge") {
        if (extension !== "zip" && file.size > 1024 * 1024) throw new Error("单篇 Markdown 最大 1 MB。");
        const preview = await upload("import-knowledge?mode=preview", file.path, { fileName: file.name });
        this.setPreview(preview, preview.docs.map((doc) => ({ key: doc.path, title: doc.title, error: doc.error, duplicate: doc.duplicateOf ? "同名知识点" : "" })));
      } else {
        if (file.size > 50 * 1024 * 1024) throw new Error("小程序支持恢复最大 50 MB 的备份。更大的备份可在网页版恢复。");
        const array = await read(file.path);
        const preview = await send("restore?mode=preview", array, { "Content-Type": "application/octet-stream" });
        const counts = Object.entries(preview.counts || {}).map(([name, count]) => name + " " + count);
        this.setPreview({ ...preview, counts }, []);
      }
    });
  },
  async previewQuestions() {
    const preview = await send("import-preview", this.source);
    this.setPreview(preview, preview.rows.map((row) => ({
      key: String(row.line), title: row.prompt, meta: "第 " + row.line + " 行 · " + (labels[row.type] || ""),
      duplicate: row.duplicate ? row.duplicate.existingPrompt : "",
    })));
  },
  setPreview(preview, rows) {
    this.rows = rows;
    this.preview = preview;
    const { rows: _rows, docs: _docs, ...summary } = preview;
    this.setData({
      preview: { ...summary, errors: summary.errors?.slice(0, 100) || [], errorCount: summary.errors?.length || 0 },
      previewTotal: rows.length, previewRows: rows.slice(0, 20), page: 1, pages: Math.max(1, Math.ceil(rows.length / 20)),
    });
  },
  turn(event) {
    const page = this.data.page + Number(event.currentTarget.dataset.step);
    this.setData({ page, previewRows: this.rows.slice((page - 1) * 20, page * 20) });
  },
  chooseDefault(event) { this.setData({ duplicateIndex: Number(event.detail.value) }); },
  chooseRow(event) {
    const key = event.currentTarget.dataset.key;
    const choice = Number(event.detail.value);
    this.setData({ decisions: { ...this.data.decisions, [key]: duplicates[choice].id } });
  },
  toggleSkip(event) {
    const key = event.currentTarget.dataset.key;
    this.setData({ skipped: { ...this.data.skipped, [key]: !this.data.skipped[key] } });
  },
  commit() {
    return task(this, async () => {
      const { mode, duplicateIndex, decisions, skipped } = this.data;
      const preview = this.preview;
      const defaultDecision = duplicates[duplicateIndex].id;
      if (mode === "restore" && !await confirm("恢复备份会将文件中的数据写入当前知拾账号。", "恢复")) return;
      if (!this.requestId) this.requestId = await send("request-id");
      const requestId = this.requestId;
      let result;
      if (mode === "questions") {
        const chosen = { ...decisions };
        if (defaultDecision !== "skip" || Object.keys(chosen).length) {
          for (const row of preview.rows) {
            if (row.duplicate && !chosen[row.line]) chosen[row.line] = defaultDecision;
          }
        }
        const output = await send("import-commit", { source: this.source, fileName: this.file?.name || null, requestId, decisions: chosen, defaultDecision });
        result = "已新增 " + output.created + " 道，覆盖 " + output.overwritten + " 道，跳过 " + output.skipped + " 道。";
      } else if (mode === "knowledge") {
        const output = await upload("import-knowledge?mode=commit", this.file.path, {
          fileName: this.file.name, requestId, skip: JSON.stringify(Object.keys(skipped).filter((key) => skipped[key])),
        });
        result = "已导入 " + output.created + " 条知识点，跳过 " + output.skipped + " 条。";
      } else {
        const restoreMode = preview.accountEmpty ? "empty" : "merge";
        await send("restore?mode=commit&restore=" + restoreMode + "&duplicates=" + defaultDecision, await read(this.file.path), {
          "Content-Type": "application/octet-stream", "X-Request-Id": requestId,
        });
        result = "备份已恢复。";
      }
      this.reset(mode);
      this.setData({ result, pasted: "" });
      wx.pageScrollTo({ scrollTop: 0, duration: 180 });
    });
  },
  exportFile(event) {
    return act(this, async () => {
      const item = exportsList.find(({ id }) => id === event.currentTarget.dataset.id);
      const path = await download(item.id);
      try {
        await new Promise((resolve, reject) => wx.shareFileMessage({
          filePath: path, fileName: item.filename, success: resolve,
          fail: (error) => /cancel/.test(error.errMsg) ? resolve() : reject(new Error("无法发送文件，请在微信真机中使用，或通过网页版下载。")),
        }));
      } finally {
        wx.getFileSystemManager().unlink({ filePath: path, fail() {} });
      }
    });
  },
});
