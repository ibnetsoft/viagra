"use client";
import { useMemo, useState } from "react";
import { type AppData } from "@/lib/domain";
import { adminTransactions, koreaDay } from "@/lib/admin-transactions";

const time = (value: string) => new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hour12: false,
}).format(new Date(value));

export default function AdminTransactions({ data }: { data: AppData }) {
  const [day, setDay] = useState(() => koreaDay(new Date()));
  const [kind, setKind] = useState("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const rows = useMemo(() => adminTransactions(data), [data]);
  const kinds = [...new Set(rows.map((row) => row.kind))];
  const filtered = rows.filter((row) =>
    (!day || row.day === day) &&
    (kind === "all" || row.kind === kind) &&
    (!query || `${row.member} ${row.detail} ${row.amount}`.toLowerCase().includes(query.toLowerCase())),
  );
  const visible = filtered.slice((page - 1) * 50, page * 50);
  return <section className="panel padded">
    <div className="table-toolbar"><h2>일별 거래내역</h2><span>{filtered.length}건</span></div>
    <p className="muted small">입금 신청·승인, PV 충전, 구매, 보너스, 회원 이체, 스왑, 출금 등 발생 시각별 기록입니다. 같은 입금의 신청·승인·PV 충전은 각각 표시됩니다.</p>
    <div className="admin-transaction-filters">
      <label>날짜 <input type="date" value={day} onChange={(event) => { setDay(event.target.value); setPage(1); }} /></label>
      <button type="button" className="button compact" onClick={() => { setDay(""); setPage(1); }}>전체 기간</button>
      <label>종류 <select value={kind} onChange={(event) => { setKind(event.target.value); setPage(1); }}>
        <option value="all">전체</option>{kinds.map((value) => <option key={value} value={value}>{value}</option>)}
      </select></label>
      <label>검색 <input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="회원·내용·금액" /></label>
    </div>
    <div className="table-scroll"><table>
      <thead><tr><th>일시</th><th>종류</th><th>회원</th><th>내용</th><th>금액·수량</th><th>상태</th></tr></thead>
      <tbody>{visible.map((row) => <tr key={row.id}>
        <td>{time(row.at)}</td><td>{row.kind}</td><td>{row.member}</td><td>{row.detail}</td><td>{row.amount}</td><td>{row.status}</td>
      </tr>)}</tbody>
    </table></div>
    {!filtered.length && <p className="muted small">선택한 조건의 거래내역이 없습니다.</p>}
    {filtered.length > 50 && <div className="admin-transaction-pages">
      <button type="button" className="button compact" disabled={page === 1} onClick={() => setPage(page - 1)}>이전</button>
      <span>{page} / {Math.ceil(filtered.length / 50)}</span>
      <button type="button" className="button compact" disabled={page * 50 >= filtered.length} onClick={() => setPage(page + 1)}>다음</button>
    </div>}
  </section>;
}
