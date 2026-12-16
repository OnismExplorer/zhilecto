import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

describe("proxy", () => {
  it("passes the page asked for on to the page (never the browser's own value)", () => {
    const res = proxy(new NextRequest("https://zl.test/banks/join/abcdefghijklmnop1234?x=1", { headers: { "x-zl-path": "//evil.example" } }));
    expect(res.headers.get("x-middleware-request-x-zl-path")).toBe("/banks/join/abcdefghijklmnop1234?x=1");
  });
});
