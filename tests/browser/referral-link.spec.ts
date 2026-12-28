import { expect, test } from "@playwright/test";

test("member can copy a referral link that opens signup with the referrer filled", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/app/profile");

  const link = page.getByRole("textbox", { name: "추천 가입 링크" });
  await expect(link).toHaveValue(/\/login\?ref=demo2$/);
  const url = await link.inputValue();
  await page.getByRole("button", { name: "추천 링크 복사" }).click();
  await expect(page.getByRole("status")).toContainText("복사했습니다");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);

  await page.goto(url);
  await expect(
    page.getByRole("heading", { name: "파트너로 시작하기" }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "추천인 아이디" }),
  ).toHaveValue("demo2");
});

test("invalid referral query does not prefill signup", async ({ page }) => {
  await page.goto("/login?ref=invalid%20name");
  await expect(
    page.getByRole("heading", { name: "다시 만나 반갑습니다" }),
  ).toBeVisible();
});
