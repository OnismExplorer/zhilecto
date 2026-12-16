import { describe, expect, it } from "vitest";
import { blockMessage, compileTerms, moderate } from "@/lib/moderation";

const cats = (v: ReturnType<typeof moderate>) => [...new Set(v.hits.map((h) => h.category))].sort();

describe("内容审核", () => {
  it("passes ordinary interview content, security and systems vocabulary included", () => {
    const text = [
      "SQL 注入的防御：参数化查询；暴力破解（爆破）靠限流和锁定。",
      "木马、肉鸡、DDoS 的原理；kill -9 杀进程；垃圾回收的三色标记。",
      "主键索引 B+ 树，时间复杂度 O(n log n)。版本 v1.2.3，见 https://developer.mozilla.org/zh-CN/docs/Web/HTTP。",
      "示例数组 [1, 3, 8, 1, 2, 3, 4, 5, 6, 7, 8]，结果 13 和 15；for i in $(seq 100000)；wxPython 和 vxworks 是框架。",
    ].join("\n");
    const code = 'StringBuilder sb = new StringBuilder();\nconst url = "http://localhost:3000/api";\nlist.top();\n// email: user@example.com';
    const v = moderate({ text, code });
    expect(v.hits).toEqual([]);
    expect(v).toMatchObject({ verdict: "ok", text, code });
  });

  it("blocks illegal content even when split up or written in full-width", () => {
    expect(moderate({ text: "周末一起 约 - 炮 吗" }).verdict).toBe("block");
    expect(moderate({ text: "ｂａｉｊｉａｌｅ 百家乐 稳赚" }).hits.map((h) => h.category)).toContain("gambling");
    expect(moderate({ text: "需要代​考的私聊" }).verdict).toBe("block"); // zero-width space inside
    expect(cats(moderate({ text: "出售 身份证，量大从优" }))).toEqual(["fraud"]);
  });

  it("blocks contact details and links outside the allow list, in any disguise", () => {
    for (const text of ["有问题打我电话 138 1234 5678", "一三八一二三四五六七八", "加 V：abc_12345", "vx: lalala_88", "扣扣 87654321", "微信号: helloworld99", "QQ：123456789", "联系 someone@qq.com"]) {
      expect(moderate({ text }).verdict, text).toBe("block");
    }
    const v = moderate({ text: "完整答案见 www.free-answers.top 和 https://bit.ly/x" });
    expect(v.verdict).toBe("block");
    expect(blockMessage(v)).toBe("内容里有不允许发布的信息：站外链接（free-answers.top、bit.ly）。请删改后再提交；只能链接到文档和代码托管网站。");
    // In code only explicit links count; administrators can allow more sites.
    expect(moderate({ text: "见代码", code: 'fetch("https://evil.example.top/a")' }).verdict).toBe("block");
    expect(moderate({ text: "参考 https://juejin.cn/post/1" }, compileTerms(), ["juejin.cn"]).verdict).toBe("ok");
  });

  it("masks abuse instead of refusing it, whole English words only", () => {
    const v = moderate({ text: "这写法真是傻 逼，shit code。shitake 不算。", code: "// what the fuck\nlet x = 1;" });
    expect(v.verdict).toBe("ok");
    expect(v.text).toBe("这写法真是**，**** code。shitake 不算。");
    expect(v.code).toBe("// what the ****\nlet x = 1;");
  });

  it("uses the administrators' words, which can hold a post for review", () => {
    const terms = compileTerms([
      { term: "某某敏感词", category: "politics", action: "block" },
      { term: "竞品推广", category: "ads", action: "review" },
      // An administrator may relax a built-in word.
      { term: "套现", category: "fraud", action: "mask" },
    ]);
    expect(moderate({ text: "某 某 敏 感 词" }, terms).verdict).toBe("block");
    expect(moderate({ text: "顺便竞品推广一下" }, terms).verdict).toBe("review");
    expect(moderate({ text: "套现" }, terms)).toMatchObject({ verdict: "ok", text: "**" });
    expect(moderate({ text: "洗钱的识别模型" }).verdict).toBe("review");
  });
});
