import { test, expect } from "@playwright/test";

test("signup collects a sponsor and left or right seat", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "처음이신가요? 회원가입" }).click();
  const sponsor = page.getByRole("textbox", { name: "후원인 아이디" });
  const position = page.getByRole("combobox", { name: "후원 위치" });
  await expect(position).toBeDisabled();
  await sponsor.fill("sponsor1");
  await expect(page.getByRole("button", { name: "후원 빈자리 확인" })).toBeEnabled();
  await position.selectOption("R");
  expect(await page.locator("form").evaluate((form) => {
    const values = new FormData(form as HTMLFormElement);
    return [values.get("sponsor_username"), values.get("sponsor_position")];
  })).toEqual(["sponsor1", "R"]);
});
