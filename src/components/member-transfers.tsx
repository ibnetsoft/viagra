"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { findTransferRecipient, sendMyTransfer } from "@/app/actions";
import { date, money, type MemberTransfer } from "@/lib/domain";
import { seedDemo } from "@/lib/demo";
import { availableBonus, memberSnapshot, type MemberData } from "@/lib/member-data";

const assetNames: Record<MemberTransfer["asset"], string> = {
  bonus: "보너스 (원)", pv: "PV", lucky_bag: "복주머니 (개)", treasure_box: "보물상자 (개)",
};
const assetUnits: Record<MemberTransfer["asset"], string> = {
  bonus: "원", pv: "PV", lucky_bag: "개", treasure_box: "개",
};
function transferableBalance(data: MemberData, asset: MemberTransfer["asset"]): number {
  if (asset === "bonus") return availableBonus(data);
  if (asset === "pv") return data.member.pv;
  if (asset === "lucky_bag") return data.member.lucky_bag_count ?? 0;
  return data.member.treasure_box_count ?? 0;
}

export default function MemberTransfers({ data, demo, onChange }: {
  data: MemberData;
  demo: boolean;
  onChange: (data: MemberData) => void;
}) {
  const [username, setUsername] = useState("");
  const [asset, setAsset] = useState<MemberTransfer["asset"]>("pv");
  const [verified, setVerified] = useState<{ username: string; name: string; member_code: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const requestId = useRef<string | null>(null);
  const router = useRouter();
  const available = transferableBalance(data, asset);
  const transfers = data.memberTransfers ?? [];
  return (
    <section className="member-card">
      <div className="member-section-heading"><h2>회원 간 이체</h2><span>{money(available)} {assetUnits[asset]} 가능</span></div>
      <p className="member-explanation">받는 사람의 로그인 아이디를 확인한 뒤 보너스·PV·복주머니·보물상자를 보낼 수 있어요. 보너스는 사용 가능한 원화 잔액에서 전송하며, 전송은 즉시 반영됩니다.</p>
      <form className="member-edit-form" onSubmit={async (event) => {
        event.preventDefault();
        const element = event.currentTarget;
        const form = new FormData(element);
        const amount = Number(form.get("amount"));
        if (form.get("asset") !== asset) {
          setMessage("전송 자산을 다시 선택하세요.");
          return;
        }
        if (!verified || verified.username !== username.trim().toLowerCase()) {
          setMessage("받는 사람의 아이디를 먼저 확인하세요.");
          return;
        }
        if (!Number.isSafeInteger(amount) || amount <= 0 || amount > available) {
          setMessage("전송 수량과 사용 가능액을 확인하세요.");
          return;
        }
        if (!window.confirm(`${verified.name} (${verified.username})님에게 ${money(amount)} ${assetUnits[asset]} (${assetNames[asset]})을 보내시겠습니까?`)) return;
        requestId.current ??= crypto.randomUUID();
        form.set("request", requestId.current);
        form.set("recipientUsername", verified.username);
        setBusy(true);
        setMessage("");
        try {
          if (demo) {
            const saved = localStorage.getItem("vital-partners-demo-v2");
            const next = saved ? JSON.parse(saved) : seedDemo();
            const sender = next.members.find((m: { id: string }) => m.id === data.member.id);
            const recipient = next.members.find((m: { username: string }) => m.username === verified.username);
            if (!sender || !recipient || sender.id === recipient.id || recipient.role !== "member" || recipient.status !== "active")
              throw new Error("이체할 수 없는 회원입니다.");
            next.memberTransfers ??= [];
            const existing = next.memberTransfers.find((row: MemberTransfer) => row.id === requestId.current);
            if (existing) {
              if (existing.sender_id !== sender.id || existing.recipient_id !== recipient.id || existing.asset !== asset || existing.amount !== amount)
                throw new Error("이미 사용된 요청 번호입니다.");
            } else {
              const liveAvailable = transferableBalance(memberSnapshot(next, sender.id), asset);
              if (amount > liveAvailable) throw new Error("이체 가능한 잔액이 부족합니다.");
              if (asset === "pv") { sender.pv -= amount; recipient.pv += amount; }
              if (asset === "lucky_bag") { sender.lucky_bag_count -= amount; recipient.lucky_bag_count += amount; }
              if (asset === "treasure_box") { sender.treasure_box_count -= amount; recipient.treasure_box_count += amount; }
              next.memberTransfers.unshift({
                id: requestId.current, sender_id: sender.id, recipient_id: recipient.id,
                sender_name: sender.name, sender_username: sender.username,
                recipient_name: recipient.name, recipient_username: recipient.username,
                asset, amount, created_at: new Date().toISOString(),
              });
            }
            localStorage.setItem("vital-partners-demo-v2", JSON.stringify(next));
            onChange(memberSnapshot(next, sender.id));
          } else {
            const result = await sendMyTransfer(form);
            if (result.error) throw new Error(result.error);
            router.refresh();
          }
          requestId.current = null;
          element.reset();
          setAsset("pv");
          setUsername("");
          setVerified(null);
          setMessage("이체가 완료됐습니다.");
        } catch (error) {
          setMessage(error instanceof Error ? error.message : "이체하지 못했습니다.");
        } finally {
          setBusy(false);
        }
      }}>
        <label>전송 자산
          <select name="asset" value={asset} disabled={busy} onChange={(event) => {
            setAsset(event.target.value as MemberTransfer["asset"]);
            setMessage("");
            requestId.current = null;
          }}>
            {Object.entries(assetNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>받는 사람 로그인 아이디
          <div className="member-transfer-lookup">
            <input value={username} onChange={(event) => { setUsername(event.target.value); setVerified(null); setMessage(""); requestId.current = null; }} placeholder="회원 로그인 아이디" maxLength={20} disabled={busy} required />
            <button type="button" disabled={busy || !username.trim()} onClick={async () => {
              setBusy(true); setMessage(""); setVerified(null);
              try {
                const input = username.trim().toLowerCase();
                if (demo) {
                  const saved = localStorage.getItem("vital-partners-demo-v2");
                  const source = saved ? JSON.parse(saved) : seedDemo();
                  const member = source.members.find((m: { username: string; id: string; role: string; status: string }) =>
                    m.username === input && m.id !== data.member.id && m.role === "member" && m.status === "active");
                  if (!member) throw new Error("받는 사람을 찾을 수 없습니다. 아이디를 확인하세요.");
                  setVerified({ username: member.username, name: member.name, member_code: member.member_code });
                } else {
                  const result = await findTransferRecipient(input);
                  if (result.error || !result.recipient) throw new Error(result.error ?? "받는 사람을 찾을 수 없습니다.");
                  setVerified(result.recipient);
                }
              } catch (error) {
                setMessage(error instanceof Error ? error.message : "아이디를 확인하지 못했습니다.");
              } finally { setBusy(false); }
            }}>ID 확인</button>
          </div>
        </label>
        {verified && <p className="member-transfer-verified" role="status">받는 사람: {verified.name} · {verified.username} · {verified.member_code}</p>}
        <label>전송 {assetNames[asset]}
          <input key={asset} name="amount" type="number" min={1} max={available || undefined} step={1}
            placeholder={`보낼 ${assetNames[asset]}`} onChange={() => { requestId.current = null; }}
            disabled={busy || available <= 0} required />
        </label>
        <button className="member-primary" disabled={busy || !verified || available <= 0}>{busy ? "처리 중…" : "확인한 회원에게 전송"}</button>
      </form>
      {message && <p role="status" className="member-explanation">{message}</p>}
      <div className="member-withdrawal-list">
        {transfers.map((row) => {
          const sent = row.sender_id === data.member.id;
          return <div key={row.id} className="member-bonus-row">
            <div><strong>{sent ? "보냄" : "받음"} · {assetNames[row.asset]}</strong>
              <p>{date(row.created_at)} · {sent ? row.recipient_name : row.sender_name} ({sent ? row.recipient_username : row.sender_username})</p>
            </div>
            <b>{sent ? "−" : "+"}{money(row.amount)}</b>
          </div>;
        })}
        {!transfers.length && <p className="member-empty">아직 이체 내역이 없어요.</p>}
      </div>
    </section>
  );
}
