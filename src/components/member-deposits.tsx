"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { requestMyDeposit } from "@/app/actions";
import { date, money, purchaseTiers } from "@/lib/domain";
import { seedDemo } from "@/lib/demo";
import { memberSnapshot, type MemberData } from "@/lib/member-data";

const statusText = { pending: "확인대기", approved: "PV 충전완료", rejected: "반려" } as const;

export default function MemberDeposits({ data, demo, onChange, openAccount, onAccountOpened }: {
  data: MemberData;
  demo: boolean;
  onChange: (data: MemberData) => void;
  openAccount: boolean;
  onAccountOpened: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const accountDialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const requests = data.depositRequests ?? [];
  useEffect(() => {
    if (!openAccount || !accountDialog.current) return;
    if (!accountDialog.current.open) accountDialog.current.showModal();
    onAccountOpened();
  }, [openAccount, onAccountOpened]);
  return (
    <section className="member-card">
      <div className="member-section-heading">
        <h2>입금 신청</h2>
        <button type="button" className="text-button" onClick={() => accountDialog.current?.showModal()}>회사 입금 계좌 보기</button>
      </div>
      <p className="member-explanation">
        아래 법인 계좌로 입금한 뒤 실제 입금자명과 입금액을 입력해 주세요.
        관리자가 통장 입금을 확인하면 입금액 ÷ 1.1에 해당하는 PV가 충전됩니다.
      </p>
      <dialog ref={accountDialog} className="member-checkout member-deposit-dialog" aria-labelledby="deposit-account-title">
        <div className="member-section-heading">
          <h2 id="deposit-account-title">법인 입금 계좌</h2>
          <button type="button" className="text-button" onClick={() => accountDialog.current?.close()}>닫기</button>
        </div>
        <p className="member-explanation">PV 충전금을 회사에 보내는 계좌입니다. 보너스 출금금을 입금받을 개인 계좌는 내 정보에서 등록합니다.</p>
        <dl className="member-details">
          <div><dt>은행</dt><dd>IBK기업은행</dd></div>
          <div><dt>계좌번호</dt><dd>111-225971-04-017</dd></div>
          <div><dt>예금주</dt><dd>유아리치(주)</dd></div>
        </dl>
        <button type="button" className="member-primary" onClick={async () => {
          try {
            await navigator.clipboard.writeText("111-225971-04-017");
            setCopied(true);
          } catch { setCopied(false); }
        }}>{copied ? "계좌번호 복사됨" : "계좌번호 복사"}</button>
        <p className="member-explanation">입금 후 아래 신청란에 실제 입금자명과 금액을 등록해 주세요.</p>
      </dialog>
      <form className="member-edit-form" onSubmit={async (event) => {
        event.preventDefault();
        const element = event.currentTarget;
        const form = new FormData(element);
        const name = String(form.get("depositorName") ?? "").trim();
        const cash = Number(form.get("cash"));
        if (!name || name.length > 80 || !purchaseTiers.some((tier) => tier.cash === cash)) {
          setMessage("입금자명과 신청 가능한 입금액을 확인하세요.");
          return;
        }
        setBusy(true);
        setMessage("");
        try {
          if (demo) {
            const saved = localStorage.getItem("vital-partners-demo-v2");
            const next = saved ? JSON.parse(saved) : seedDemo();
            next.depositRequests ??= [];
            if (next.depositRequests.some((row: { member_id: string; depositor_name: string; cash: number; status: string }) =>
              row.member_id === data.member.id && row.depositor_name === name && row.cash === cash && row.status === "pending")) {
              throw new Error("같은 입금자명과 금액의 확인대기 신청이 이미 있습니다.");
            }
            next.depositRequests.unshift({
              id: crypto.randomUUID(), member_id: data.member.id, depositor_name: name,
              cash, pv: cash * 10 / 11, status: "pending", admin_note: "",
              processed_by: null, processed_at: null, created_at: new Date().toISOString(),
            });
            localStorage.setItem("vital-partners-demo-v2", JSON.stringify(next));
            onChange(memberSnapshot(next, data.member.id));
          } else {
            const result = await requestMyDeposit(form);
            if (result.error) throw new Error(result.error);
            router.refresh();
          }
          element.reset();
          setMessage("입금 신청이 접수됐습니다. 관리자 확인 후 PV가 충전됩니다.");
        } catch (error) {
          setMessage(error instanceof Error ? error.message : "신청하지 못했습니다.");
        } finally {
          setBusy(false);
        }
      }}>
        <label>입금자명<input name="depositorName" maxLength={80} placeholder="실제 입금자명" required disabled={busy} /></label>
        <label>입금액 (원)<input name="cash" type="number" min={1} step={1} placeholder="예: 3300000" required disabled={busy} /></label>
        <p className="member-explanation">신청 가능: {purchaseTiers.map((tier) => `${money(tier.cash)}원 → ${money(tier.pv)} PV`).join(" · ")}</p>
        <button className="member-primary" disabled={busy}>{busy ? "신청 중…" : "입금 확인 요청"}</button>
      </form>
      {message && <p role="status" className="member-explanation">{message}</p>}
      <div className="member-withdrawal-list">
        {requests.map((row) => (
          <div key={row.id} className="member-bonus-row">
            <div>
              <strong>{statusText[row.status]}</strong>
              <p>{date(row.created_at)} · {row.depositor_name} · {money(row.pv)} PV</p>
              {row.admin_note && <small>{row.admin_note}</small>}
            </div>
            <b>{money(row.cash)}원</b>
          </div>
        ))}
        {!requests.length && <p className="member-empty">아직 입금 신청 내역이 없어요.</p>}
      </div>
    </section>
  );
}
