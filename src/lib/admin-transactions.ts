import { type AppData, bonusLabel, isPrincipalRepaymentBonus, money } from "./domain";

export type AdminTransaction = {
  id: string;
  at: string;
  day: string;
  kind: string;
  member: string;
  detail: string;
  amount: string;
  status: string;
};

export const koreaDay = (value: string | Date) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));

export function adminTransactions(data: AppData): AdminTransaction[] {
  const rows: AdminTransaction[] = [];
  const names = new Map(data.members.map((member) => [member.id, `${member.name} · ${member.member_code}`]));
  const name = (id: string) => names.get(id) ?? "탈퇴·미확인 회원";
  const add = (id: string, at: string, kind: string, member: string, detail: string, amount: string, status = "완료") => {
    rows.push({ id, at, day: koreaDay(at), kind, member, detail, amount, status });
  };
  for (const row of data.depositRequests ?? []) {
    add(`deposit-request-${row.id}`, row.created_at, "입금 신청", name(row.member_id), `입금자 ${row.depositor_name}`, `${money(row.cash)}원`, "확인대기");
    if (row.processed_at) add(`deposit-result-${row.id}`, row.processed_at, row.status === "approved" ? "입금 승인" : "입금 반려", name(row.member_id), `입금자 ${row.depositor_name} · ${money(row.cash)}원`, row.status === "approved" ? `${money(row.pv)} PV` : "-", row.status === "approved" ? "충전완료" : "반려");
  }
  for (const row of data.topups ?? [])
    add(`topup-${row.id}`, row.created_at, "PV 충전", name(row.member_id), row.note || "관리자 충전", `${money(row.pv)} PV`);
  for (const row of data.purchases)
    add(`purchase-${row.id}`, row.created_at, "상품 구매", name(row.member_id), row.product_name || row.kind, `${money(row.pv_spent ?? row.pv)} PV`);
  for (const row of data.bonuses)
    add(`bonus-${row.id}`, row.created_at, isPrincipalRepaymentBonus(row) ? "원금상환" : "보너스 지급", name(row.member_id), `${bonusLabel(row)} · 발생 ${money(row.gross)}원 · 소멸 ${money(row.expired)}원`, `${money(row.paid)}원`);
  for (const row of data.memberTransfers ?? [])
    add(`transfer-${row.id}`, row.created_at, "회원 이체", `${row.sender_name} → ${row.recipient_name}`,
      `${row.sender_username} → ${row.recipient_username} · ${row.asset === "pv" ? "PV" : row.asset === "bonus" ? "보너스" : row.asset === "lucky_bag" ? "복주머니" : "보물상자"}`,
      `${money(row.amount)} ${row.asset === "pv" ? "PV" : row.asset === "bonus" ? "원" : "개"}`);
  for (const row of data.memberSwaps ?? [])
    add(`swap-${row.id}`, row.created_at, "스왑", name(row.member_id), row.direction === "bonus_to_pv" ? "원화 → PV" : "PV → 원화", `${money(row.amount)} ${row.direction === "bonus_to_pv" ? "PV" : "원"}`);
  for (const row of data.withdrawals ?? []) {
    add(`withdrawal-request-${row.id}`, row.created_at, "출금 신청", name(row.member_id), `${row.bank_name} · ${row.account_holder}`, `${money(row.amount)}원`, "승인대기");
    if (row.processed_at) add(`withdrawal-result-${row.id}`, row.processed_at, row.status === "approved" ? "출금 승인" : "출금 반려", name(row.member_id), row.admin_note || row.note || "-", `${money(row.amount)}원`, row.status === "approved" ? "승인완료" : "반려");
  }
  for (const row of data.bonusCapCredits ?? [])
    add(`cap-${row.id}`, row.created_at, "보너스 한도 추가", name(row.member_id), row.note || "관리자 추가", `${money(row.amount)}원`);
  return rows.sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
}
