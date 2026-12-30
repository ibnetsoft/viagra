import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test("member swaps PV and bonus-backed won both ways at 1:1 with no fee", async ({ page }) => {
  await page.goto("/app/bonuses");
  await page.getByRole("dialog", { name: "법인 입금 계좌" }).getByRole("button", { name: "닫기" }).click();
  const actions = page.getByRole("group", { name: "보너스 작업" });
  for (const name of ["입금", "이체", "스왑", "출금"])
    await expect(actions.getByRole("button", { name })).toBeVisible();
  await actions.getByRole("button", { name: "스왑" }).click();
  const panel = page.getByRole("heading", { name: "원화·PV 스왑" }).locator("..").locator("..");
  await expect(panel.getByText("1원 = 1 PV · 수수료 0원", { exact: false })).toBeVisible();
  await panel.getByRole("button", { name: "원화로 전환" }).click();
  await panel.getByRole("spinbutton", { name: "전환할 금액·PV" }).fill("10000");
  page.once("dialog", (dialog) => dialog.accept());
  await panel.getByRole("button", { name: "원화로 전환", exact: true }).last().click();
  await expect(panel.getByText("전환이 완료됐습니다.")).toBeVisible();
  await expect(panel.getByText("10,000원", { exact: false }).first()).toBeVisible();
  await panel.getByRole("button", { name: "PV로 전환" }).click();
  await panel.getByRole("spinbutton", { name: "전환할 금액·PV" }).fill("4000");
  page.once("dialog", (dialog) => dialog.accept());
  await panel.getByRole("button", { name: "PV로 전환", exact: true }).last().click();
  await expect(panel.getByText("6,000원", { exact: false }).first()).toBeVisible();
  await actions.getByRole("button", { name: "출금" }).click();
  await expect(page.getByRole("heading", { name: "출금 신청" })).toBeVisible();
  await page.goto("/admin");
  await page.locator(".sidebar nav").getByRole("button", { name: "출금 관리", exact: true }).click();
  await expect(page.getByRole("heading", { name: "원화·PV 스왑 내역" })).toBeVisible();
  await expect(page.getByRole("row", { name: /PV → 원화.*10,000.*0원/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /원화 → PV.*4,000.*0원/ })).toBeVisible();
});
