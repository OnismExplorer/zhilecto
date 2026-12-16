import { expect, test } from "@playwright/test";
import { createAccount, go, login, noHorizontalOverflow, ready, reload, setDisplayName, snap } from "./fixtures";

test("学习小组: create, invite by link, join with a nickname, see each other and nudge; weekly digest can be turned off", async ({ page, browser }) => {
  const owner = await createAccount("group-owner");
  await setDisplayName(owner, "阿松");
  await login(page, owner);
  await go(page, "/groups");
  await ready(page);
  await expect(page.getByText("还没有加入学习小组")).toBeVisible();
  await snap(page, "groups-empty");

  await page.getByLabel("小组名称").fill("秋招互助小队");
  await page.getByRole("button", { name: "创建小组" }).click();
  await expect(page).toHaveURL(/\/groups\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "秋招互助小队" })).toBeVisible();
  const invite = await page.getByLabel("邀请链接", { exact: true }).inputValue();
  expect(invite).toMatch(/\/groups\/join\/[\w-]{16,}$/);
  await snap(page, "group-alone");

  // A friend without a 昵称 opens the link: asked for one, so the team does not see 成员 N.
  const ctx = await browser.newContext();
  const mate = await ctx.newPage();
  const mateEmail = await createAccount("group-mate");
  await login(mate, mateEmail);
  await go(mate, invite);
  await ready(mate);
  await expect(mate.getByText("秋招互助小队")).toBeVisible();
  await expect(mate.getByText("组长 阿松")).toBeVisible();
  await mate.getByLabel("你在组里显示的昵称（可选）").fill("小林");
  await snap(mate, "group-join");
  await mate.getByRole("button", { name: "加入小组" }).click();
  await expect(mate).toHaveURL(/\/groups\/[0-9a-f-]{36}$/);
  const members = mate.getByRole("list", { name: "成员" });
  await expect(members.getByTestId("group-member")).toHaveCount(2);
  await expect(members).toContainText("阿松");
  await expect(members).toContainText("小林（我）");
  await noHorizontalOverflow(mate);

  // Nobody studied today: a teammate can be nudged once a day.
  await mate.getByRole("button", { name: "拍一拍 阿松" }).click();
  await expect(mate.getByText("已拍了拍 TA").or(mate.getByText("今天拍过了"))).toBeVisible();
  await reload(mate);
  await expect(mate.getByText("今天拍过了")).toBeVisible();
  await snap(mate, "group-board");

  // The owner sees the new member, and the invite link still works for one more.
  await reload(page);
  await expect(page.getByRole("list", { name: "成员" }).getByTestId("group-member")).toHaveCount(2);
  await expect(page.getByText("还能加入 4 人")).toBeVisible();

  // 小组周报 can be switched off in 设置 and stays off.
  await go(mate, "/manage/settings");
  await ready(mate);
  const digest = mate.getByRole("switch", { name: "小组周报" });
  await expect(digest).toHaveAttribute("aria-checked", "true");
  await digest.click();
  await expect(mate.getByText("已关闭小组周报")).toBeVisible();
  await reload(mate);
  await expect(mate.getByRole("switch", { name: "小组周报" })).toHaveAttribute("aria-checked", "false");
  await expect(mate.getByRole("switch", { name: "每周挑战提醒" })).toHaveAttribute("aria-checked", "true");
  await ctx.close();
});
