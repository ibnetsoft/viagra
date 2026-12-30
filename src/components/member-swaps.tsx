"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { swapMyAssets } from "@/app/actions";
import { date, money, type MemberSwap } from "@/lib/domain";
import { seedDemo } from "@/lib/demo";
import { availableBonus, memberSnapshot, type MemberData } from "@/lib/member-data";

const directionName = {
  bonus_to_pv: "원화 → PV",
  pv_to_bonus: "PV → 원화",
} as const;

export default function MemberSwaps({ data, demo, onChange }: {
  data: MemberData;
  demo: boolean;
  onChange: (data: MemberData) => void;
}) {
  const [direction, setDirection] = useState<MemberSwap["direction"]>("bonus_to_pv");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const requestId = useRef<string | null>(null);
  const router = useRouter();
  const bonus = availableBonus(data);
  const pv = data.member.pv;
  const source = direction === "bonus_to_pv" ? bonus : pv;
  const unit = direction === "bonus_to_pv" ? "원" : "PV";
  const targetUnit = direction === "bonus_to_pv" ? "PV" : "원";
  const value = Number(amount);
  const swaps = data.memberSwaps ?? [];
  return (
    <section className="member-card">
      <div className="member-section-heading"><h2>원화 ↔ PV 스왑</h2></div>
      <div className="member-swap-modes" role="group" aria-label="전환 방향">
        {(["bonus_to_pv", "pv_to_bonus"] as const).map((option) =>
          <button key={option} type="button" className={direction === option ? "active" : ""}
            aria-pressed={direction === option} disabled={busy} onClick={() => {
              setDirection(option); setAmount(""); setMessage(""); requestId.current = null;
            }}>{directionName[option]}</button>,
        )}
      </div>
      <p className="member-explanation">원화는 출금 가능한 보너스 잔액입니다. 1원 = 1 PV · 수수료 0원 · 전환 즉시 반영</p>
      <div className="member-swap-balances">
        <div><span>사용 가능 원화 (보너스)</span><strong>{money(bonus)}원</strong></div>
        <div><span>보유 PV</span><strong>{money(pv)} PV</strong></div>
      </div>
      <form className="member-edit-form" onSubmit={async (event) => {
        event.preventDefault();
        const element = event.currentTarget;
        if (!Number.isSafeInteger(value) || value <= 0 || value > source) {
          setMessage("전환 금액과 사용 가능 잔액을 확인하세요.");
          return;
        }
        if (!window.confirm(`${money(value)} ${unit}을 ${money(value)} ${targetUnit}로 전환하시겠습니까? 수수료는 없습니다.`)) return;
        requestId.current ??= crypto.randomUUID();
        const form = new FormData(element);
        form.set("request", requestId.current);
        form.set("direction", direction);
        setBusy(true);
        setMessage("");
        try {
          if (demo) {
            const saved = localStorage.getItem("vital-partners-demo-v2");
            const next = saved ? JSON.parse(saved) : seedDemo();
            const member = next.members.find((entry: { id: string }) => entry.id === data.member.id);
            if (!member || member.role !== "member" || member.status !== "active") throw new Error("전환할 수 없는 회원입니다.");
            const live = memberSnapshot(next, member.id);
            if (value > (direction === "bonus_to_pv" ? availableBonus(live) : member.pv))
              throw new Error("전환 가능한 잔액이 부족합니다.");
            member.pv += direction === "bonus_to_pv" ? value : -value;
            next.memberSwaps ??= [];
            next.memberSwaps.unshift({ id: requestId.current, member_id: member.id,
              direction, amount: value, created_at: new Date().toISOString() });
            localStorage.setItem("vital-partners-demo-v2", JSON.stringify(next));
            onChange(memberSnapshot(next, member.id));
          } else {
            const result = await swapMyAssets(form);
            if (result.error) throw new Error(result.error);
            router.refresh();
          }
          requestId.current = null;
          element.reset();
          setAmount("");
          setMessage("전환이 완료됐습니다.");
        } catch (error) {
          setMessage(error instanceof Error ? error.message : "전환하지 못했습니다.");
        } finally { setBusy(false); }
      }}>
        <label>전환할 금액·PV
          <input name="amount" type="number" min={1} max={source || undefined} step={1}
            value={amount} onChange={(event) => setAmount(event.target.value)}
            placeholder={`최대 ${money(source)} ${unit}`} disabled={busy || source <= 0} required />
        </label>
        {Number.isSafeInteger(value) && value > 0 && <p className="member-swap-preview">받는 금액: {money(value)} {targetUnit} · 수수료 0원</p>}
        <button className="member-primary" disabled={busy || source <= 0}>{busy ? "전환 중…" : directionName[direction]}</button>
      </form>
      {message && <p role="status" className="member-explanation">{message}</p>}
      <div className="member-withdrawal-list">
        {swaps.map((row) => <div key={row.id} className="member-bonus-row">
          <div><strong>{directionName[row.direction]}</strong><p>{date(row.created_at)} · 1:1 · 수수료 0원</p></div>
          <b>{money(row.amount)} {row.direction === "bonus_to_pv" ? "PV" : "원"}</b>
        </div>)}
        {!swaps.length && <p className="member-empty">아직 전환 내역이 없어요.</p>}
      </div>
    </section>
  );
}
