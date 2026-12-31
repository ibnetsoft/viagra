import { expect, test } from "@playwright/test";
import { seedDemo } from "../../src/lib/demo";

test("member buys without an address and registers it before admin ships", async ({ page }) => {
  const data = seedDemo();
  const member = data.members.find((row) => row.id === "demo-1")!;
  member.pv = 1_000_000;
  member.postcode = "";
  member.address = "";
  member.address_detail = "";
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/products");
  await page.evaluate((snapshot) => localStorage.setItem("vital-partners-demo-v2", JSON.stringify(snapshot)), data);
  await page.reload();
  const card = page.locator(".member-product").filter({ hasText: "활력단 75개" });
  await expect(card.getByRole("button", { name: "상품 선택 · PV로 구매" })).toBeEnabled();
  await card.getByRole("button", { name: "상품 선택 · PV로 구매" }).click();
  await expect(page.getByRole("dialog")).toContainText("배송지 미등록");
  await page.getByRole("dialog").getByRole("button", { name: "1,000,000 PV 결제 확정" }).click();
  await expect(page.getByRole("status")).toContainText("구매가 완료");
  await expect(page.locator(".member-shop-balance")).toContainText("0 PV");
  await page.getByRole("navigation", { name: "회원 앱 메뉴" }).getByRole("link", { name: "구매·배송" }).click();
  await expect(page.locator(".member-order-card").filter({ hasText: "활력단 75개" })).toContainText("배송지 미등록");

  await page.goto("/admin");
  await page.locator(".sidebar nav").getByRole("button", { name: "배송 관리" }).click();
  await page.getByRole("row").filter({ hasText: "활력단 75개" }).getByRole("button", { name: "배송 처리" }).click();
  await expect(page.getByRole("dialog").locator('option[value="delivered"]')).not.toHaveAttribute("disabled", "");
  await page.getByRole("dialog").getByRole("button", { name: "닫기" }).click();

  await page.goto("/app/profile");
  const address = page.getByRole("heading", { name: "나의 배송지" }).locator("..").locator("..");
  await address.getByRole("button", { name: "배송지 등록" }).click();
  await address.getByRole("textbox", { name: "우편번호" }).fill("04524");
  await address.getByRole("textbox", { name: "기본 주소" }).fill("서울특별시 테스트로 1");
  await address.getByRole("textbox", { name: "상세 주소" }).fill("101호");
  await address.getByRole("button", { name: "배송지 저장" }).click();
  await page.getByRole("navigation", { name: "회원 앱 메뉴" }).getByRole("link", { name: "구매·배송" }).click();
  await expect(page.locator(".member-order-card").filter({ hasText: "활력단 75개" })).toContainText("(04524) 서울특별시 테스트로 1 101호");
  await page.goto("/admin");
  await page.locator(".sidebar nav").getByRole("button", { name: "배송 관리" }).click();
  await page.getByRole("row").filter({ hasText: "활력단 75개" }).getByRole("button", { name: "배송 처리" }).click();
  await expect(page.getByRole("dialog").locator('option[value="delivered"]')).not.toHaveAttribute("disabled", "");
});

test("admin can force complete an order without an address", async ({ page }) => {
  const data = seedDemo();
  const order = data.purchases.find((purchase) => purchase.member_id === "demo-1")!;
  order.product_name = "강제처리 테스트 상품";
  order.address = "배송지 미등록";
  order.shipping_status = "pending";
  order.shipping_forced = false;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin");
  await page.evaluate((snapshot) => localStorage.setItem("vital-partners-demo-v2", JSON.stringify(snapshot)), data);
  await page.reload();
  await page.locator(".sidebar nav").getByRole("button", { name: "배송 관리" }).click();
  await page.getByRole("row").filter({ hasText: "강제처리 테스트 상품" })
    .getByRole("button", { name: "배송 처리" }).click();
  await expect(page.getByRole("dialog").locator('option[value="delivered"]')).not.toHaveAttribute("disabled", "");
  await page.getByRole("dialog").getByRole("combobox", { name: "배송 상태" }).selectOption("delivered");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("dialog").getByRole("button", { name: "배송 상태 저장" }).click();
  await expect(page.getByRole("row").filter({ hasText: "강제처리 테스트 상품" })).toContainText("관리자 강제 완료");
  await page.goto("/app/orders");
  await expect(page.locator(".member-order-card").filter({ hasText: "강제처리 테스트 상품" }))
    .toContainText("관리자 강제 완료");
});
