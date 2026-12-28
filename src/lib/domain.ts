export type Member = {
  username?: string;
  bank_name?: string | null;
  account_number?: string | null;
  account_holder?: string | null;
  id: string;
  member_code: string;
  name: string;
  email: string;
  phone: string;
  postcode: string;
  address: string;
  address_detail: string;
  role: "admin" | "member";
  grade?: string;
  status: "active" | "suspended";
  referrer_id: string | null;
  sponsor_id: string | null;
  position: "L" | "R" | null;
  center_id: string | null;
  pv: number;
  bonus_limit: number;
  bonus_paid: number;
  reward_plan?: "legacy" | "tier_2026";
  referral_cap_unlocked?: boolean;
  created_at: string;
};
export type Product = {
  id: string;
  name: string;
  description: string;
  pv_price: number;
  repeat_pv_price?: number;
  active: boolean;
  reward_plan?: "legacy" | "tier_2026";
};
export type Purchase = {
  payment_method?: "cash" | "pv";
  product_id?: string | null;
  product_name?: string;
  pv_spent?: number;
  id: string;
  member_id: string;
  kind: "initial" | "repeat";
  cash: number;
  pv: number;
  cap_added: number;
  shipping_status: "pending" | "delivered";
  recipient: string;
  phone: string;
  address: string;
  tracking: string;
  note: string;
  created_at: string;
};
export type Bonus = {
  id: string;
  member_id: string;
  event_key: string;
  kind: string;
  gross: number;
  paid: number;
  expired: number;
  reason: string;
  created_at: string;
};
export type Withdrawal = {
  id: string;
  member_id: string;
  amount: number;
  bank_name: string;
  account_number: string;
  account_holder: string;
  status: "pending" | "approved" | "rejected";
  note: string;
  admin_note: string;
  processed_by: string | null;
  processed_at: string | null;
  created_at: string;
};
export type Audit = {
  id: string;
  action: string;
  actor: string;
  detail: string;
  created_at: string;
};
export type Center = { id: string; name: string; owner_id: string };
export type Topup = {
  id: string;
  member_id: string;
  kind: "initial" | "repeat";
  cash: number;
  pv: number;
  note: string;
  created_at: string;
};
export type AppData = {
  withdrawals?: Withdrawal[];
  centerStats?: { center_id: string; sales_pv: number; today_pv: number }[];
  centerSales?: {
    purchase_id: string;
    center_id: string;
    center_name: string;
    owner_id: string;
    referrer_id: string | null;
    pv: number;
    day: string;
  }[];
  centerClosedDays?: string[];
  centerUnpaid?: {
    center_id?: string;
    id: string;
    day: string;
    center_name: string;
    owner_id: string;
    sales_pv: number;
    amount: number;
    reason: string;
    created_at: string;
  }[];
  topups?: Topup[];
  members: Member[];
  purchases: Purchase[];
  bonuses: Bonus[];
  audits: Audit[];
  centers: Center[];
};
export const terms = {
  initial: { cash: 370000, pv: 300000, cap: 1500000 },
  repeat: { cash: 270000, pv: 200000, cap: 1500000 },
} as const;
export const purchaseTiers = [
  { cash: 1100000, pv: 1000000 },
  { cash: 2200000, pv: 2000000 },
  { cash: 3300000, pv: 3000000 },
  { cash: 5500000, pv: 5000000 },
] as const;
export const money = (n: number) => new Intl.NumberFormat("ko-KR").format(n);
export const date = (s: string) =>
  new Intl.DateTimeFormat("ko-KR", {
    month: "2-digit",
    day: "2-digit",
    timeZone: "Asia/Seoul",
  }).format(new Date(s));
export const bonusNames: Record<string, string> = {
  referral1: "추천1",
  referral2: "추천2",
  triangle1: "과거 삼각 1",
  triangle2: "과거 삼각 2",
  triangle3: "과거 삼각 3",
  rollup: "후원 롤업",
  center: "센터 보너스",
  center_referral: "센터소개 보너스",
  team: "팀장 공동 보너스",
  head: "본부장 공동 보너스",
};
// Classify from the original amount, never the amount reduced by the payout cap.
export function bonusType(bonus: Pick<Bonus, "kind" | "gross">): string {
  if (bonus.kind !== "referral") return bonus.kind;
  if (Number(bonus.gross) === 90000) return "referral1";
  if (Number(bonus.gross) === 30000) return "referral2";
  return "referral";
}
export function bonusLabel(bonus: Pick<Bonus, "kind" | "gross">): string {
  return (
    bonusNames[bonusType(bonus)] ??
    (bonus.kind === "referral" ? "추천 보너스" : bonus.kind)
  );
}
export function allocateBonus(gross: number, limit: number, paid: number) {
  if (![gross, limit, paid].every((n) => Number.isSafeInteger(n) && n >= 0))
    throw new Error("금액은 0 이상의 정수여야 합니다.");
  const actual = Math.min(gross, Math.max(0, limit - paid));
  return { gross, paid: actual, expired: gross - actual };
}
export function rank(
  member: Member,
  members: Member[],
  centers: Center[] = [],
): string {
  if (member.role === "admin") return "관리자";
  if (centers.some((center) => center.owner_id === member.id)) return "센터";
  if (member.grade) return member.grade;
  const agents = (id: string) =>
    members.filter(
      (m) =>
        m.role === "member" &&
        m.referrer_id === id &&
        m.bonus_limit > 0 &&
        m.status === "active",
    );
  if (agents(member.id).filter((m) => agents(m.id).length >= 5).length >= 3)
    return "본부장";
  return agents(member.id).length >= 5 ? "팀장" : "에이전트";
}
