import { expect, test } from "@playwright/test";

test("deposit account opens below the wallet buttons and copies its number", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/bonuses");
  const details = page.locator("#deposit-account-details");
  await expect(details).toHaveCount(0);
  await page.getByRole("group", { name: "지갑 작업" }).getByRole("button", { name: "입금" }).click();
  await expect(details).toContainText("IBK기업은행 · 유아리치(주)");
  await expect(details).toContainText("111-225971-04-017");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await details.getByRole("button", { name: "계좌번호 복사" }).click();
  await expect(details.getByRole("status")).toHaveText("계좌번호를 복사했습니다.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("111-225971-04-017");
});
