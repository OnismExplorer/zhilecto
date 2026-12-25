import { describe, expect, it } from "vitest";
import { hideContacts } from "@/features/resume/shared";

describe("hideContacts", () => {
  it("hides phone numbers, mail addresses, ID numbers and labelled accounts", () => {
    expect(hideContacts("林晓 | 138-0013-8000 | lin.x+cv@mail.example.com")).toBe("林晓 | ［电话］ | ［邮箱］");
    expect(hideContacts("手机：+86 13800138000")).not.toMatch(/\d/);
    expect(hideContacts("身份证 11010519900307123X，")).toBe("身份证 ［证件号］，");
    expect(hideContacts("**微信**：linxiao_88\n项目")).toBe("**微信**：［联系方式］\n项目");
    expect(hideContacts("电话: (021) 6123 4567")).not.toMatch(/6123/);
  });
  it("leaves dates, figures and links of the projects alone", () => {
    const text = "2021.03 - 2023.08 · QPS 从 1200 提到 15000，首屏 1.35 秒，日志 13800138 条\nhttps://github.com/lin/app";
    expect(hideContacts(text)).toBe(text);
  });
});
