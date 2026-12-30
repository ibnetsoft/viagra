import { test } from "node:test";
import assert from "node:assert/strict";
import { adminTransactions, koreaDay } from "../src/lib/admin-transactions";
import type { AppData } from "../src/lib/domain";

test("admin ledger uses Korea calendar days and records each financial event", () => {
  const data = {
    members: [{ id: "member", name: "홍길동", member_code: "M001" }],
    purchases: [{ id: "purchase", member_id: "member", created_at: "2026-12-29T15:30:00Z", pv_spent: 1000000, pv: 1000000, kind: "initial" }],
    bonuses: [], audits: [], centers: [],
    depositRequests: [{ id: "deposit", member_id: "member", depositor_name: "홍길동", cash: 1100000, pv: 1000000, status: "approved", created_at: "2026-12-29T14:00:00Z", processed_at: "2026-12-29T15:00:00Z" }],
    topups: [{ id: "topup", member_id: "member", kind: "initial", cash: 1100000, pv: 1000000, note: "통장 확인", created_at: "2026-12-29T15:00:00Z" }],
    memberTransfers: [{ id: "transfer", sender_name: "홍길동", recipient_name: "김철수", sender_username: "hong", recipient_username: "kim", asset: "pv", amount: 1000, created_at: "2026-12-30T01:00:00Z" }],
  } as unknown as AppData;
  const rows = adminTransactions(data);
  assert.equal(koreaDay("2026-12-29T15:00:00Z"), "2026-12-30");
  assert.equal(rows.length, 5);
  assert.equal(rows.filter((row) => row.day === "2026-12-30").length, 4);
  assert.deepEqual(new Set(rows.map((row) => row.kind)), new Set(["입금 신청", "입금 승인", "PV 충전", "상품 구매", "회원 이체"]));
  assert.equal(rows.find((row) => row.kind === "입금 승인")?.amount, "1,000,000 PV");
  assert.match(rows.find((row) => row.kind === "회원 이체")?.detail ?? "", /PV/);
});
