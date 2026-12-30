import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test("member verifies recipient ID before sending PV and admin can inspect the transfer", async ({ page }) => {
  await page.goto("/app/bonuses");
  await page.getByRole("dialog", { name: "법인 입금 계좌" }).getByRole("button", { name: "닫기" }).click();
  await page.getByRole("button", { name: "이체", exact: true }).click();
  const panel = page.getByRole("heading", { name: "회원 간 이체" }).locator("..").locator("..");
  await expect(panel.getByRole("button", { name: "확인한 회원에게 전송" })).toBeDisabled();
  await panel.getByRole("textbox", { name: "받는 사람 로그인 아이디" }).fill("demo3");
  await panel.getByRole("button", { name: "ID 확인" }).click();
  await expect(panel.getByText("받는 사람: 박지훈", { exact: false })).toBeVisible();
  await panel.getByRole("spinbutton", { name: "전송 PV" }).fill("5000");
  page.once("dialog", (dialog) => dialog.accept());
  await panel.getByRole("button", { name: "확인한 회원에게 전송" }).click();
  await expect(panel.getByText("이체가 완료됐습니다.")).toBeVisible();
  await expect(panel.getByText("보냄 · PV")).toBeVisible();
  await page.goto("/admin");
  await page.locator(".sidebar nav").getByRole("button", { name: "출금 관리", exact: true }).click();
  await expect(page.getByRole("heading", { name: "회원 간 이체 내역" })).toBeVisible();
  await expect(page.getByRole("row", { name: /이서연.*박지훈.*PV.*5,000/ })).toBeVisible();
});
