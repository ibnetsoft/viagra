"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import BankFields from "./bank-fields";
import { saveMyBank } from "@/app/actions";
import { parseBankForm } from "@/lib/bank-options";
import { type MemberData, memberSnapshot } from "@/lib/member-data";
import { seedDemo } from "@/lib/demo";
export default function MemberBank({
  data,
  demo,
  onChange,
}: {
  data: MemberData;
  demo: boolean;
  onChange: (d: MemberData) => void;
}) {
  const [editing, setEditing] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const router = useRouter();
  const m = data.member;
  return (
    <section className="member-card" id="my-payout-account">
      <div className="member-section-heading">
        <h2>내 입금받을 계좌</h2>
        <button
          className="text-button"
          onClick={() => {
            setEditing(!editing);
            setMessage("");
          }}
          disabled={busy}
        >
          {editing ? "취소" : m.bank_name ? "내 계좌 수정" : "내 계좌 등록"}
        </button>
      </div>
      <p className="member-explanation">보너스를 출금할 때 입금받을 본인의 계좌입니다. 이 계좌는 회원 본인이 등록하고 변경할 수 있습니다.</p>
      {editing ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setMessage("");
            const f = new FormData(e.currentTarget);
            try {
              const parsed = parseBankForm(f);
              if (!parsed)
                throw new Error(
                  "은행, 계좌번호(숫자 8~20자리), 예금주를 확인하세요.",
                );
              if (demo) {
                const stored = localStorage.getItem("vital-partners-demo-v2");
                const updated = stored ? JSON.parse(stored) : seedDemo();
                Object.assign(
                  updated.members.find((v: { id: string }) => v.id === m.id),
                  parsed,
                );
                localStorage.setItem(
                  "vital-partners-demo-v2",
                  JSON.stringify(updated),
                );
                onChange(memberSnapshot(updated, m.id));
              } else {
                const r = await saveMyBank(f);
                if (r.error) throw new Error(r.error);
                router.refresh();
              }
              setEditing(false);
              setMessage("입금받을 계좌가 저장됐습니다.");
            } catch (e) {
              setMessage(
                e instanceof Error ? e.message : "저장하지 못했습니다.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <BankFields member={m} />
          <button className="member-primary" disabled={busy}>
            {busy ? "저장 중…" : "내 계좌 저장"}
          </button>
        </form>
      ) : m.bank_name ? (
        <dl className="member-details">
          <div>
            <dt>은행</dt>
            <dd>{m.bank_name}</dd>
          </div>
          <div>
            <dt>계좌번호</dt>
            <dd>{m.account_number}</dd>
          </div>
          <div>
            <dt>예금주</dt>
            <dd>{m.account_holder}</dd>
          </div>
        </dl>
      ) : (
        <p className="member-empty">아직 등록한 개인 계좌가 없습니다.</p>
      )}
      {message && (
        <p role="status" className="member-explanation">
          {message}
        </p>
      )}
    </section>
  );
}
