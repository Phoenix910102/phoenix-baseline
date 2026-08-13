import { expect, test } from "@playwright/test";

const reachContext = async (page: import("@playwright/test").Page) => {
  await page.goto("./");
  await page.getByRole("button", { name: /開始完整基線/ }).click();
  await page.getByText("我理解這是研究原型").click();
  await page.getByText("我理解資料會保存在這台裝置").click();
  await page.getByRole("button", { name: "同意並繼續" }).click();
};

const saveSyntheticContext = async (
  page: import("@playwright/test").Page,
) => {
  await page.getByLabel("昨晚睡眠（小時）").fill("7.5");
  await page.getByLabel("今天醒來時間").fill("2026-08-13T07:30");
  await page.getByLabel("最後進食時間").fill("2026-08-13T08:00");
  await page.getByLabel("咖啡因").selectOption({ label: "無" });
  await page.getByLabel("環境").selectOption({ label: "安靜室內" });
  await page.getByLabel("本次反應輸入方式").selectOption("keyboard");
  await page.getByLabel("慣用手").selectOption("right");
  await page.getByLabel("鍵盤配置").fill("SYNTHETIC 注音");
  const scales = page.locator(".scale-field select");
  for (let index = 0; index < 4; index += 1)
    await scales.nth(index).selectOption("0");
  await page.getByRole("button", { name: "保存今天的狀態" }).click();
};

test("starts a local-first session and reaches context collection", async ({
  page,
}) => {
  await page.goto("./");
  await expect(
    page.getByRole("heading", { name: /什麼條件讓你行得通/ }),
  ).toBeVisible();
  await reachContext(page);
  await expect(
    page.getByRole("heading", { name: "先留下今天的大腦天氣。" }),
  ).toBeVisible();
});

test("context ratings start empty and an explicit zero remains valid", async ({
  page,
}) => {
  await reachContext(page);
  const scales = page.locator(".scale-field select");
  await expect(scales).toHaveCount(4);
  for (let index = 0; index < 4; index += 1)
    await expect(scales.nth(index)).toHaveValue("");

  await saveSyntheticContext(page);
  await expect(page.getByText("選擇下一組，或先休息。")).toBeVisible();
});

test("checkpoints an interrupted module and exposes the resume path", async ({
  page,
}) => {
  await reachContext(page);
  await saveSyntheticContext(page);

  await page.locator(".session-module-list button").first().click();
  const preScales = page.locator(".scale-field select");
  await expect(preScales).toHaveCount(5);
  for (let index = 0; index < 5; index += 1)
    await preScales.nth(index).selectOption("0");
  await page.getByRole("button", { name: "保存並開始模組" }).click();

  await expect(
    page.getByRole("heading", { name: /固定一種輸入/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "開始這一組" }).click();
  await expect(page.getByRole("button", { name: "反應測驗區" })).toBeVisible();
  await page.getByRole("button", { name: "儲存並離開" }).click();

  await page.getByRole("button", { name: "我的紀錄" }).click();
  await page.getByRole("button", { name: "繼續／查看" }).click();
  await expect(
    page.getByRole("button", { name: "重新快照並繼續" }),
  ).toBeVisible();
});
