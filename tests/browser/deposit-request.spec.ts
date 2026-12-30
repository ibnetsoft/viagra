import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test("member reports a bank deposit and admin confirms PV credit", async ({ page }) => {
  await page.goto("/app/bonuses");
  const form = page.getByRole("heading", { name: "입금 신청" }).locator("..").locator("..").locator("form");
  await form.getByRole("textbox", { name: "입금자명" }).fill("홍길동");
  await form.getByRole("spinbutton", { name: "입금액 (원)" }).fill("3300000");
  await form.getByRole("button", { name: "입금 확인 요청" }).click();
  await expect(page.getByText("입금 신청이 접수됐습니다.", { exact: false })).toBeVisible();
  await page.goto("/admin");
  await page.locator(".sidebar nav").getByRole("button", { name: /PV 충전/ }).click();
  const section = page.getByRole("heading", { name: "회원 입금 신청" }).locator("..").locator("..");
  const row = section.getByRole("row", { name: /홍길동/ });
  await expect(row).toContainText("3,300,000원");
  page.once("dialog", (dialog) => dialog.accept());
  await row.getByRole("button", { name: "확인" }).click();
  await expect(row).toContainText("충전완료");
  await page.goto("/app/products");
  await expect(page.getByText("3,300,000", { exact: false }).first()).toBeVisible();
});
