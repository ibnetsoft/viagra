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
  membership_tier?: "regular" | "vip";
  grade?: string;
  status: "active" | "suspended";
  referrer_id: string | null;
  sponsor_id: string | null;
  position: "L" | "R" | null;
  center_id: string | null;
  pv: number;
  bonus_limit: number;
  bonus_paid: number;
  purchase_bonus_limit?: number;
  vip_bonus_limit?: number;
  vip_bonus_paid?: number;
  lucky_bag_count: number;
  treasure_box_count: number;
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
  shipping_forced?: boolean;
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
export type DepositRequest = {
  id: string;
  member_id: string;
  depositor_name: string;
  cash: number;
  pv: number;
  status: "pending" | "approved" | "rejected";
  admin_note: string;
  processed_by: string | null;
  processed_at: string | null;
  created_at: string;
};
export type MemberTransfer = {
  id: string;
  sender_id: string;
  recipient_id: string;
  sender_name: string;
  sender_username: string;
  recipient_name: string;
  recipient_username: string;
  asset: "bonus" | "pv" | "lucky_bag" | "treasure_box";
  amount: number;
  created_at: string;
};
export type MemberSwap = {
  id: string;
  member_id: string;
  direction: "bonus_to_pv" | "pv_to_bonus";
  amount: number;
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
export type BonusCapCredit = {
  id: string;
  member_id: string;
  amount: number;
  note: string;
  created_by: string;
  created_at: string;
};
export type AppData = {
  topupReportFrom?: string | null;
  bonusReportFrom?: string | null;
  withdrawals?: Withdrawal[];
  depositRequests?: DepositRequest[];
  memberTransfers?: MemberTransfer[];
  memberSwaps?: MemberSwap[];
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
  bonusCapCredits?: BonusCapCredit[];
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
  { cash: 550000, pv: 500000 },
  { cash: 1100000, pv: 1000000 },
  { cash: 2200000, pv: 2000000 },
  { cash: 3300000, pv: 3000000 },
  { cash: 5500000, pv: 5000000 },
] as const;
export function purchaseCollectibles(pv: number) {
  switch (pv) {
    case 2000000: return { luckyBags: 1, treasureBoxes: 0 };
    case 3000000: return { luckyBags: 2, treasureBoxes: 0 };
    case 5000000: return { luckyBags: 3, treasureBoxes: 1 };
    default: return { luckyBags: 0, treasureBoxes: 0 };
  }
}
export const money = (n: number) => new Intl.NumberFormat("ko-KR").format(n);
export function remainingBonusLimit(member: Member, totalPaid: number): number {
  return Math.max(0, member.membership_tier === "vip"
    ? (member.purchase_bonus_limit ?? 0) - totalPaid
    : member.bonus_limit - member.bonus_paid);
}
export const date = (s: string) =>
  new Intl.DateTimeFormat("ko-KR", {
    month: "2-digit",
    day: "2-digit",
    timeZone: "Asia/Seoul",
  }).format(new Date(s));
export const bonusNames: Record<string, string> = {
  principal_repayment: "원금상환",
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
  rank_advisor: "어드바이저 직급수당",
  rank_consultant: "컨설턴트 직급수당",
  rank_curator: "큐레이터 직급수당",
  rank_mentor: "멘토 직급수당",
  rank_director: "디렉터 직급수당",
};
export function isPrincipalRepaymentBonus(bonus: Pick<Bonus, "kind">): boolean {
  return bonus.kind === "principal_repayment";
}
export function principalRepaymentDay(bonus: Pick<Bonus, "kind" | "event_key">): string | null {
  return isPrincipalRepaymentBonus(bonus)
    ? /:(\d{4}-\d{2}-\d{2})$/.exec(bonus.event_key)?.[1] ?? null
    : null;
}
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
  purchases: Purchase[] = [],
): string {
  if (member.role === "admin") return "관리자";
  if (centers.some((center) => center.owner_id === member.id)) return "센터";
  if (member.grade) return member.grade;
  const children = new Map<string, Member[]>();
  for (const m of members) {
    if (m.role !== "member" || !m.sponsor_id) continue;
    children.set(m.sponsor_id, [...(children.get(m.sponsor_id) ?? []), m]);
  }
  const ownSales = new Map<string, number>();
  for (const p of purchases)
    ownSales.set(p.member_id, (ownSales.get(p.member_id) ?? 0) + p.pv);
  type Result = { sales: number; level: number; maxLevel: number };
  const memo = new Map<string, Result>();
  const visiting = new Set<string>();
  const empty: Result = { sales: 0, level: 0, maxLevel: 0 };
  const assess = (m: Member): Result => {
    const cached = memo.get(m.id);
    if (cached) return cached;
    if (visiting.has(m.id)) return empty;
    visiting.add(m.id);
    const direct = children.get(m.id) ?? [];
    const left = direct.find((child) => child.position === "L");
    const right = direct.find((child) => child.position === "R");
    const l = left ? assess(left) : empty;
    const r = right ? assess(right) : empty;
    let level =
      m.status === "active" && Math.min(l.sales, r.sales) >= 30_000_000
        ? 1
        : 0;
    if (m.status === "active")
      for (let threshold = 1; threshold <= 4; threshold++)
        if (l.maxLevel >= threshold && r.maxLevel >= threshold)
          level = threshold + 1;
    const result = {
      sales: (ownSales.get(m.id) ?? 0) + l.sales + r.sales,
      level,
      maxLevel: Math.max(level, l.maxLevel, r.maxLevel),
    };
    visiting.delete(m.id);
    memo.set(m.id, result);
    return result;
  };
  return ["일반회원", "어드바이저", "컨설턴트", "큐레이터", "멘토", "디렉터"][assess(member).level];
}
