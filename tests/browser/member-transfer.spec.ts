import { expect, test } from "@playwright/test";
import { seedDemo } from "../../src/lib/demo";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test("member verifies recipient ID before sending PV and admin can inspect the transfer", async ({ page }) => {
  await page.goto("/app/bonuses");
  await expect(page.getByRole("dialog", { name: "법인 입금 계좌" })).not.toBeVisible();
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

test("member can transfer bonus, PV, lucky bags and treasure boxes", async ({ page }) => {
  const snapshot = seedDemo();
  const sender = snapshot.members.find((member) => member.id === "demo-1")!;
  sender.lucky_bag_count = 5;
  sender.treasure_box_count = 2;
  sender.bonus_paid = 50000;
  snapshot.bonuses.push({
    id: crypto.randomUUID(), member_id: sender.id, event_key: "transfer-test",
    kind: "referral1", gross: 50000, paid: 50000, expired: 0,
    reason: "", created_at: new Date().toISOString(),
  });
  await page.goto("/app/bonuses");
  await page.evaluate((value) => localStorage.setItem("vital-partners-demo-v2", JSON.stringify(value)), snapshot);
  await page.reload();
  await page.getByRole("group", { name: "지갑 작업" }).getByRole("button", { name: "이체" }).click();
  const panel = page.getByRole("heading", { name: "회원 간 이체" }).locator("..").locator("..");
  const assets = [
    ["bonus", "10000"], ["pv", "5000"], ["lucky_bag", "2"], ["treasure_box", "1"],
  ] as const;
  for (const [asset, amount] of assets) {
    await panel.getByRole("combobox", { name: "전송 자산" }).selectOption(asset);
    await panel.getByRole("textbox", { name: "받는 사람 로그인 아이디" }).fill("demo3");
    await panel.getByRole("button", { name: "ID 확인" }).click();
    await expect(panel.getByText("받는 사람: 박지훈", { exact: false })).toBeVisible();
    await panel.getByRole("spinbutton", { name: /전송 (보너스|PV|복주머니|보물상자)/ }).fill(amount);
    page.once("dialog", (dialog) => dialog.accept());
    await panel.getByRole("button", { name: "확인한 회원에게 전송" }).click();
    await expect(panel.getByText("이체가 완료됐습니다.")).toBeVisible();
  }
  const result = await page.evaluate(() => JSON.parse(localStorage.getItem("vital-partners-demo-v2")!));
  const sent = result.members.find((member: { id: string }) => member.id === "demo-1");
  const received = result.members.find((member: { id: string }) => member.id === "demo-2");
  expect(result.memberTransfers.map((entry: { asset: string }) => entry.asset).sort())
    .toEqual(["bonus", "lucky_bag", "pv", "treasure_box"]);
  expect([sent.pv, sent.lucky_bag_count, sent.treasure_box_count, sent.bonus_paid]).toEqual([295000, 3, 1, 50000]);
  expect([received.pv, received.lucky_bag_count, received.treasure_box_count]).toEqual([305000, 2, 1]);
});
