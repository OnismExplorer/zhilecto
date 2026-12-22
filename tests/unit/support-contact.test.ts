import { describe, expect, it } from "vitest";
import { supportContact } from "@/lib/support";

describe("support contact (SUPPORT_CONTACT)", () => {
  it("is absent when not set or blank", () => {
    expect(supportContact(undefined)).toBeNull();
    expect(supportContact("   ")).toBeNull();
  });
  it("links an email address and a web address; other text is shown as is", () => {
    expect(supportContact(" admin@example.com ")).toEqual({ text: "admin@example.com", href: "mailto:admin@example.com" });
    expect(supportContact("https://example.com/help")).toEqual({ text: "https://example.com/help", href: "https://example.com/help" });
    expect(supportContact("微信 test-contact")).toEqual({ text: "微信 test-contact", href: null });
    // Not a link: no scheme other than http(s).
    expect(supportContact("javascript:alert(1)")).toEqual({ text: "javascript:alert(1)", href: null });
  });
});
