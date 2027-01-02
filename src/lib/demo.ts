import {
  allocateBonus,
  type AppData,
  type Member,
  type Product,
  purchaseTiers,
  purchaseCollectibles,
  terms,
} from "./domain";
const names = [
  "김민준",
  "이서연",
  "박지훈",
  "최유진",
  "정도윤",
  "한수빈",
  "윤하준",
];
export function seedDemo(): AppData {
  const members: Member[] = names.map((name, i) => ({
    id: `demo-${i}`,
    member_code: `VP${String(1001 + i)}`,
    username: `demo${i + 1}`,
    name,
    email: `member${i + 1}@example.com`,
    phone: "010-0000-0000",
    postcode: "04524",
    address: "서울특별시 중구 세종대로 110",
    address_detail: "예시 배송지",
    role: "member",
    membership_tier: "regular",
    status: "active",
    referrer_id: i ? `demo-${Math.max(0, i - 2)}` : null,
    sponsor_id: i ? `demo-${Math.floor((i - 1) / 2)}` : null,
    position: i ? (i % 2 ? "L" : "R") : null,
    center_id: "center-demo",
    pv: 300000,
    bonus_limit: 1500000,
    bonus_paid: 0,
    purchase_bonus_limit: 600000,
    vip_bonus_limit: 0,
    vip_bonus_paid: 0,
    lucky_bag_count: 0,
    treasure_box_count: 0,
    created_at: new Date(Date.UTC(2026, 8, 1 + i)).toISOString(),
  }));
  const data: AppData = {
    members,
    topups: members.map((m, i) => ({
      id: `topup-${i}`,
      member_id: m.id,
      kind: "initial",
      cash: 370000,
      pv: 300000,
      note: "샘플 PV 충전",
      created_at: m.created_at,
    })),
    purchases: members.map((m, i) => ({
      id: `purchase-${i}`,
      member_id: m.id,
      kind: "initial",
      payment_method: "pv",
      pv_spent: 300000,
      cash: 0,
      pv: 300000,
      cap_added: 1500000,
      shipping_status: i < 3 ? "delivered" : "pending",
      recipient: m.name,
      phone: m.phone,
      address: `(${m.postcode}) ${m.address} ${m.address_detail}`,
      tracking: "",
      note: "샘플 입금 확인",
      created_at: m.created_at,
    })),
    bonuses: [],
    bonusCapCredits: [],
    withdrawals: [],
    depositRequests: [],
    memberTransfers: [],
    memberSwaps: [],
    audits: [],
    centers: [{ id: "center-demo", name: "서울 센터", owner_id: "demo-0" }],
  };
  award(data, "demo-0", "demo-referral-1", "referral1", 30000);
  data.members.push({
    ...members[0],
    id: "demo-admin",
    name: "운영 관리자",
    member_code: "ADMIN",
    username: "demo_admin",
    email: "admin@example.com",
    role: "admin",
    referrer_id: null,
    sponsor_id: null,
    position: null,
    center_id: null,
    pv: 0,
    bonus_limit: 0,
    bonus_paid: 0,
  });
  return data;
}
export function purchaseDeliveryAddress(member: Member): string {
  return /^\d{5}$/.test(member.postcode) && member.address.trim()
    ? `(${member.postcode}) ${member.address} ${member.address_detail}`.trim()
    : "배송지 미등록";
}
export function fillPendingPurchaseAddresses(data: AppData, memberId: string): void {
  const member = data.members.find((row) => row.id === memberId);
  if (!member) return;
  const address = purchaseDeliveryAddress(member);
  if (address === "배송지 미등록") return;
  for (const order of data.purchases) {
    if (order.member_id === memberId && order.payment_method === "pv"
      && order.shipping_status === "pending" && order.address === "배송지 미등록")
      order.address = address;
  }
}
export function demoCreditBonusCap(
  original: AppData,
  memberId: string,
  requestId: string,
  amount: number,
  note: string,
): AppData {
  const data = structuredClone(original);
  data.bonusCapCredits ??= [];
  const existing = data.bonusCapCredits.find((entry) => entry.id === requestId);
  if (existing) {
    if (existing.member_id !== memberId || existing.amount !== amount || existing.note !== note.trim())
      throw new Error("이미 사용된 요청 번호입니다.");
    return data;
  }
  const member = data.members.find((entry) => entry.id === memberId);
  if (!member || member.role !== "member" || member.status !== "active")
    throw new Error("한도를 추가할 수 없는 회원입니다.");
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1000000000000 || !note.trim() || note.trim().length > 500)
    throw new Error("추가 금액과 처리 메모를 확인하세요.");
  member.bonus_limit += amount;
  const created_at = new Date().toISOString();
  data.bonusCapCredits.unshift({ id: requestId, member_id: memberId, amount, note: note.trim(), created_by: "demo-admin", created_at });
  data.audits.unshift({ id: crypto.randomUUID(), action: "보너스 한도 추가", actor: "데모 관리자", detail: `${member.member_code} · +${amount}원 · ${note.trim()}`, created_at });
  return data;
}
function award(
  data: AppData,
  id: string,
  key: string,
  kind: string,
  gross: number,
) {
  if (data.bonuses.some((b) => b.member_id === id && b.event_key === key))
    return;
  const member = data.members.find((m) => m.id === id);
  if (!member || member.role !== "member") return;
  const allocation = allocateBonus(
    gross,
    member.status === "active"
      ? (member.reward_plan ?? "legacy") === "legacy" && (kind === "center" || kind === "center_referral")
        ? member.bonus_paid + gross
        : member.bonus_limit
      : 0,
    member.bonus_paid,
  );
  if (member.reward_plan === "tier_2026" || (kind !== "center" && kind !== "center_referral"))
    member.bonus_paid += allocation.paid;
  data.bonuses.unshift({
    id: crypto.randomUUID(),
    member_id: id,
    event_key: key,
    kind,
    ...allocation,
    reason: allocation.expired
      ? member.status === "suspended"
        ? "회원 정지"
        : "지급 한도 초과"
      : "",
    created_at: new Date().toISOString(),
  });
}
export function demoCredit(
  original: AppData,
  id: string,
  note: string,
  requestId: string,
  product?: Product,
  tierPv?: number,
): AppData {
  const data = structuredClone(original);
  if (
    data.purchases.some((p) => p.id === requestId) ||
    data.topups?.some((p) => p.id === requestId)
  )
    return data;
  const member = data.members.find((m) => m.id === id);
  if (!member || member.role !== "member" || member.status !== "active")
    throw new Error("충전할 수 없는 회원입니다.");
  if (!product) {
    data.topups ??= [];
    const kind = data.topups.some((p) => p.member_id === id)
      ? "repeat"
      : "initial";
    const t = tierPv
      ? purchaseTiers.find((tier) => tier.pv === tierPv)
      : terms[kind];
    if (!t) throw new Error("상품구매 금액을 선택하세요.");
    member.pv += t.pv;
    data.topups.unshift({
      id: requestId,
      member_id: id,
      kind,
      cash: t.cash,
      pv: t.pv,
      note,
      created_at: new Date().toISOString(),
    });
    data.audits.unshift({
      id: crypto.randomUUID(),
      action: "PV 충전",
      actor: "데모 관리자",
      detail: member.name + " · " + t.pv + " PV",
      created_at: new Date().toISOString(),
    });
    return data;
  }
  const kind = data.purchases.some((p) => p.member_id === id)
    ? "repeat"
    : "initial";
  const t = product
    ? {
        cash: 0,
        pv:
          kind === "repeat"
            ? (product.repeat_pv_price ?? product.pv_price)
            : product.pv_price,
        cap: member.reward_plan === "tier_2026"
          ? product.pv_price * (member.referral_cap_unlocked ? 2.5 : 2)
          : 1500000,
      }
    : terms[kind];
  if (product && (!product.active || member.pv < t.pv))
    throw new Error("보유 PV가 부족합니다.");
  member.pv += product ? -t.pv : t.pv;
  member.bonus_limit += t.cap;
  if (product) {
    member.purchase_bonus_limit = (member.purchase_bonus_limit ?? 0) +
      t.pv * (member.referral_cap_unlocked ? 2.5 : 2);
    const gift = purchaseCollectibles(t.pv);
    member.lucky_bag_count = (member.lucky_bag_count ?? 0) + gift.luckyBags;
    member.treasure_box_count = (member.treasure_box_count ?? 0) + gift.treasureBoxes;
  }
  data.purchases.unshift({
    id: requestId,
    member_id: id,
    kind,
    cash: t.cash,
    payment_method: product ? "pv" : "cash",
    product_id: product?.id,
    product_name: product?.name ?? "활력단 15개",
    pv_spent: product ? t.pv : 0,
    pv: t.pv,
    cap_added: t.cap,
    shipping_status: "pending",
    recipient: member.name,
    phone: member.phone,
    address: purchaseDeliveryAddress(member),
    tracking: "",
    note,
    created_at: new Date().toISOString(),
  });
  if (kind === "initial") {
    const referrer = data.members.find((m) => m.id === member.referrer_id);
    if (referrer && (referrer.reward_plan === "tier_2026" || referrer.membership_tier === "vip")
      && !referrer.referral_cap_unlocked) {
      referrer.referral_cap_unlocked = true;
      const extra = data.purchases
        .filter((p) => p.member_id === referrer.id && p.payment_method === "pv")
        .reduce((sum, p) => sum + p.pv / 2, 0);
      referrer.purchase_bonus_limit = (referrer.purchase_bonus_limit ?? 0) + extra;
      if (referrer.reward_plan === "tier_2026") referrer.bonus_limit += extra;
    }
    if (member.referrer_id)
      award(
        data,
        member.referrer_id,
        `${requestId}:referral`,
        "referral1",
        Math.floor(t.pv / 10),
      );
  }
  let parent = member.sponsor_id;
  for (let depth = 1; depth <= 10 && parent; depth++) {
    award(data, parent, `${requestId}:rollup`, "rollup", Math.floor(t.pv / 100));
    parent = data.members.find((m) => m.id === parent)?.sponsor_id ?? null;
  }
  const center = data.centers.find((c) => c.id === member.center_id);
  if (center) {
    const owner = data.members.find(
      (m) => m.id === center.owner_id && m.role === "member",
    );
    if (owner) {
      (data.centerSales ??= []).push({
        purchase_id: requestId,
        center_id: center.id,
        center_name: center.name,
        owner_id: owner.id,
        referrer_id: owner.referrer_id,
        pv: t.pv,
        rewarded_instantly: true,
        day: new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Seoul",
        }).format(new Date()),
      });
      award(data, owner.id, `${requestId}:center`, "center", Math.floor(t.pv * 4 / 100));
      if (owner.referrer_id)
        award(data, owner.referrer_id, `${requestId}:center_referral`, "center_referral", Math.floor(t.pv / 100));
      else {
        const day = (data.centerSales ?? []).at(-1)!.day;
        const existing = (data.centerUnpaid ?? []).find((row) =>
          row.day === day && row.center_id === center.id && row.owner_id === owner.id);
        if (existing) {
          existing.sales_pv += t.pv;
          existing.amount += Math.floor(t.pv / 100);
        } else
          (data.centerUnpaid ??= []).unshift({
            id: crypto.randomUUID(), center_id: center.id, day,
            center_name: center.name, owner_id: owner.id,
            sales_pv: t.pv, amount: Math.floor(t.pv / 100),
            reason: "센터장 추천인 없음", created_at: new Date().toISOString(),
          });
      }
    }
  }
  data.audits.unshift({
    id: crypto.randomUUID(),
    action: product ? "PV 상품 구매" : "수동 충전",
    actor: "데모 관리자",
    detail: `${member.name} · ${t.cash.toLocaleString()}원 확인`,
    created_at: new Date().toISOString(),
  });
  return data;
}

export function demoCloseCenters(original: AppData, day: string): AppData {
  const data = structuredClone(original);
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
  }).format(new Date());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day >= today)
    throw new Error("마감된 날짜만 정산할 수 있습니다.");
  if (data.centerClosedDays?.includes(day)) return data;
  (data.centerClosedDays ??= []).push(day);
  const sales = (data.centerSales ?? []).filter((s) => s.day === day && !s.rewarded_instantly);
  const owners = new Map<string, typeof sales>();
  for (const sale of sales) {
    const key = `${sale.center_id}:${sale.owner_id}`;
    owners.set(key, [...(owners.get(key) ?? []), sale]);
  }
  for (const [key, rows] of owners) {
    const first = rows[0];
    award(
      data,
      first.owner_id,
      `center:${day}:${first.center_id}`,
      "center",
      Math.floor((rows.reduce((n, s) => n + s.pv, 0) * 4) / 100),
    );
    for (const ref of new Set(rows.map((s) => s.referrer_id))) {
      const pv = rows
        .filter((s) => s.referrer_id === ref)
        .reduce((n, s) => n + s.pv, 0);
      const amount = Math.floor(pv / 100);
      if (ref)
        award(
          data,
          ref,
          `center-referral:${day}:${key}`,
          "center_referral",
          amount,
        );
      else
        (data.centerUnpaid ??= []).unshift({
          id: crypto.randomUUID(),
          day,
          center_name: first.center_name,
          owner_id: first.owner_id,
          sales_pv: pv,
          amount,
          reason: "센터장 추천인 없음",
          created_at: new Date().toISOString(),
        });
    }
  }
  return data;
}
