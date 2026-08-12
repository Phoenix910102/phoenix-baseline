import { expect, test } from "@playwright/test";

test("starts a local-first session and reaches context collection", async ({
  page,
}) => {
  await page.goto("./");
  await expect(
    page.getByRole("heading", { name: /什麼條件讓你行得通/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: /開始完整基線/ }).click();
  await page.getByText("我理解這是研究原型").click();
  await page.getByText("我理解資料會保存在這台裝置").click();
  await page.getByRole("button", { name: "同意並繼續" }).click();
  await expect(
    page.getByRole("heading", { name: "先留下今天的大腦天氣。" }),
  ).toBeVisible();
});
