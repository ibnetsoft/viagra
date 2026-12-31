"use client";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  Copy,
  Home,
  ShoppingBag,
  Network,
  Leaf,
  LogOut,
  Package,
  ShieldCheck,
  Truck,
  UserRound,
  Wallet,
} from "lucide-react";
import { bonusLabel, date, isPrincipalRepaymentBonus, money, principalRepaymentDay, remainingBonusLimit } from "@/lib/domain";
import { availableBonus, type MemberData, memberSnapshot } from "@/lib/member-data";
import { logout } from "@/app/actions";
import MemberNotifications from "./member-notifications";
import { MemberThemeToggle, MemberThemeSettings } from "./member-theme";
import { MemberHomeInstall } from "./member-home-install";
import MemberBank from "./member-bank";
import MemberShop from "./member-shop";
import MemberOrganization from "./member-organization";
import { MemberAddress, MemberBasicInfo } from "./member-profile-settings";
import MemberWithdrawals from "./member-withdrawals";
import MemberDeposits from "./member-deposits";
import MemberTransfers from "./member-transfers";
import MemberSwaps from "./member-swaps";
import { loadOrganizationPage } from "@/app/actions";
export type MemberSection =
  | "home"
  | "bonuses"
  | "orders"
  | "profile"
  | "products"
  | "organization"
  | "notifications";
const nav = [
  { id: "home", href: "/app", label: "홈", icon: Home },
  { id: "products", href: "/app/products", label: "상품", icon: ShoppingBag },
  {
    id: "organization",
    href: "/app/organization",
    label: "조직도",
    icon: Network,
  },
  { id: "bonuses", href: "/app/bonuses", label: "지갑", icon: Wallet },
  { id: "orders", href: "/app/orders", label: "구매·배송", icon: Package },
  { id: "profile", href: "/app/profile", label: "내 정보", icon: UserRound },
] as const;
const sections = new Set<MemberSection>(["home", "bonuses", "orders", "profile", "products", "organization", "notifications"]);
function sectionFromPath(path: string): MemberSection | null {
  if (path === "/app" || path === "/app/" || path === "/app/home") return "home";
  const match = /^\/app\/([^/]+)\/?$/.exec(path);
  return match && sections.has(match[1] as MemberSection) ? match[1] as MemberSection : null;
}
export default function MemberApp({
  demo,
  initialData,
  section,
}: {
  demo: boolean;
  initialData: MemberData;
  section: MemberSection;
}) {
  const [data, setData] = useState(initialData),
    [filter, setFilter] = useState("all");
  const [activeSection, setActiveSection] = useState(section);
  const organizationRequest = useRef<{ promise: ReturnType<typeof loadOrganizationPage>; expires: number } | null>(null);
  const [bonusAction, setBonusAction] = useState<"deposit" | "transfer" | "swap" | "withdraw">("deposit");
  const [showDepositAccount, setShowDepositAccount] = useState(false);
  const router = useRouter();
  useEffect(() => {
    const sync = () => setActiveSection(sectionFromPath(window.location.pathname) ?? section);
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [section]);
  useEffect(() => {
    if (demo || section === "organization") return;
    organizationRequest.current = {
      promise: loadOrganizationPage("sponsor", initialData.member.id, 3)
        .catch(() => ({ error: "조직도를 불러오지 못했습니다." })),
      expires: Date.now() + 30_000,
    };
  }, [demo, initialData.member.id, section]);
  useEffect(() => {
    if (activeSection === "organization") organizationRequest.current = null;
  }, [activeSection]);
  function navigateInsideApp(event: MouseEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const anchor = target.closest("a[href]");
    if (!anchor || anchor.hasAttribute("download") || (anchor.getAttribute("target") && anchor.getAttribute("target") !== "_self")) return;
    const url = new URL(anchor.getAttribute("href")!, window.location.href);
    const next = url.origin === window.location.origin ? sectionFromPath(url.pathname) : null;
    if (!next) return;
    event.preventDefault();
    const destination = url.pathname + url.search + url.hash;
    if (window.location.pathname + window.location.search + window.location.hash !== destination)
      window.history.pushState(null, "", destination);
    setActiveSection(next);
    if (url.hash) requestAnimationFrame(() => document.getElementById(decodeURIComponent(url.hash.slice(1)))?.scrollIntoView());
    else window.scrollTo(0, 0);
  }
  useEffect(() => {
    setData(initialData);
    if (!demo) return;
    const sync = () => {
      try {
        const saved = localStorage.getItem("vital-partners-demo-v2");
        if (saved) setData(memberSnapshot(JSON.parse(saved), "demo-1"));
      } catch {}
    };
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener("focus", sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("focus", sync);
    };
  }, [demo, initialData]);
  const { member, purchases, bonuses, centerName, referrerName } = data;
  const visibleBonuses = bonuses.filter((bonus) =>
    filter === "all" ||
    (filter === "paid" && bonus.paid > 0) ||
    (filter === "expired" && bonus.expired > 0) ||
    (filter === "principal" && isPrincipalRepaymentBonus(bonus)));
  const totalPaid = data.totalPaid ?? bonuses.reduce((sum, bonus) => sum + bonus.paid, 0);
  const vip = member.membership_tier === "vip";
  const limit = vip ? (member.vip_bonus_limit ?? 0) : member.bonus_limit;
  const limitUsed = vip ? totalPaid : member.bonus_paid;
  const remaining = remainingBonusLimit(member, totalPaid);
  const percentage = limit
    ? Math.min(100, (limitUsed / limit) * 100)
    : 0;
  const latest = [...purchases].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  )[0];
  return (
    <div className="member-stage" onClickCapture={navigateInsideApp}>
      <div className="member-frame">
        <header className="member-header">
          <a href="/app" className="member-logo">
            <Leaf size={22} />
            활력<span>PARTNERS</span>
          </a>
          <MemberNotifications demo={demo} memberId={member.id} />
          <MemberThemeToggle />
          <a
            href="/app/profile"
            className="member-avatar"
            aria-label="내 정보"
          >
            {member.name.slice(0, 1)}
          </a>
        </header>
        <main className="member-content">
          {demo && (
            <div className="member-demo">회원 앱 미리보기 · 샘플 데이터</div>
          )}
          {activeSection === "notifications" && (
            <MemberNotifications demo={demo} memberId={member.id} inbox />
          )}
          {activeSection === "products" && (
            <MemberShop data={data} demo={demo} onChange={setData} />
          )}
          {activeSection === "organization" && (
            <MemberOrganization demo={demo} memberId={member.id}
              initialRequest={organizationRequest.current && organizationRequest.current.expires > Date.now()
                ? organizationRequest.current.promise : null} />
          )}
          {activeSection === "home" && (
            <>
              <div className="member-greeting">
                <p>오늘도 활력 있는 하루</p>
                <h1>
                  {member.name}님,
                  <br />
                  함께 성장해요<span>🌿</span>
                </h1>
                <span className="member-grade">
                  {member.membership_tier === "vip"
                    ? `VIP 회원${member.grade ? ` · ${member.grade}` : ""}`
                    : member.grade ?? "일반회원"} · {member.member_code}
                </span>
              </div>
              <section className="member-wallet">
                <div className="member-wallet-top">
                  <span>나의 보너스</span>
                  <Wallet size={20} />
                </div>
                <h2>
                  {money(totalPaid)}
                  <small>원</small>
                </h2>
                <div className="member-wallet-meta">
                  <p>지금까지 지급된 보너스</p>
                  <span>
                    복주머니: {money(member.lucky_bag_count ?? 0)}개　보물상자: {money(member.treasure_box_count ?? 0)}개
                  </span>
                </div>
                <a href="/app/bonuses">
                  보너스 내역 보기
                  <ArrowUpRight size={17} />
                </a>
              </section>
              <div className="member-mini-grid">
                <section>
                  <span>보유 PV</span>
                  <strong>
                    {money(member.pv)}
                    <small>PV</small>
                  </strong>
                </section>
                <section>
                  <span>나의 구매</span>
                  <strong>
                    {data.purchaseCount ?? purchases.length}
                    <small>회</small>
                  </strong>
                </section>
              </div>
              <section className="member-card member-limit">
                <div className="member-section-heading">
                  <h2>더 받을 수 있는 보너스</h2>
                  <ShieldCheck size={18} />
                </div>
                <strong>
                  {money(remaining)}
                  <small>원</small>
                </strong>
                <div
                  className="member-progress"
                  role="progressbar"
                  aria-label="보너스 지급 한도 사용률"
                  aria-valuenow={Math.round(percentage)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <span style={{ width: `${percentage}%` }} />
                </div>
                <div className="member-limit-labels">
                  <span>한도 사용 {money(limitUsed)}원</span>
                  <span>총 한도 {money(limit)}원</span>
                </div>
                <p>
                  {vip
                    ? <>관리자가 설정한 <b>VIP 총수당 한도</b>가 적용돼요. 기존 지급 수당도 이 한도에 포함됩니다.</>
                    : member.reward_plan === "tier_2026"
                    ? <>상품구매 시 기준금액의 <b>{member.referral_cap_unlocked ? "250%" : "200%"}</b>만큼 한도가 추가돼요. 활성 구매 회원 1명을 직접 추천하면 250%로 상향돼요. 관리자 추가 한도는 별도로 반영됩니다.</>
                    : <>구매할 때마다 한도 <b>150만원</b>이 추가돼요. 관리자 추가 한도는 별도로 반영됩니다.</>}
                </p>
              </section>
              <section className="member-card">
                <div className="member-section-heading">
                  <h2>나의 배송</h2>
                  <a href="/app/orders">
                    전체 보기
                    <ChevronRight size={14} />
                  </a>
                </div>
                {latest ? (
                  <a href="/app/orders" className="member-order-preview">
                    <span className="member-package">
                      <Package />
                    </span>
                    <div>
                      <strong>{latest.product_name ?? "활력단 15개"}</strong>
                      <p>
                        {date(latest.created_at)} 구매 ·{" "}
                        {latest.kind === "initial" ? "첫 구매" : "재구매"}
                      </p>
                    </div>
                    <span className={`member-status ${latest.shipping_status}`}>
                      {latest.shipping_status === "delivered"
                          ? latest.shipping_forced
                            ? "관리자 강제 완료"
                            : "배송완료"
                          : "미배송"}
                    </span>
                  </a>
                ) : (
                  <p className="member-empty">
                    첫 구매 후 배송 현황을 확인할 수 있어요.
                  </p>
                )}
              </section>
              <aside className="member-tip">
                <Leaf size={20} />
                <div>
                  <strong>건강한 일상, 함께하는 성장</strong>
                  <p>나의 모든 파트너 활동을 여기에서 확인하세요.</p>
                </div>
              </aside>
            </>
          )}
          {activeSection === "bonuses" && (
            <>
              <div className="member-page-title">
                <p>MY WALLET</p>
                <h1>원화·PV 지갑</h1>
              </div>
              <section className="member-wallet">
                <div className="member-wallet-top">
                  <span>사용 가능 원화</span>
                  <Wallet size={20} />
                </div>
                <h2>
                  {money(availableBonus(data))}
                  <small>원</small>
                </h2>
                <div className="member-wallet-meta">
                  <p>누적 지급 보너스 {money(totalPaid)}원</p>
                  <span>보유 PV {money(member.pv)} PV</span>
                </div>
              </section>
              <div className="member-wallet-actions" role="group" aria-label="지갑 작업">
                {([
                  ["deposit", "입금"], ["transfer", "이체"],
                  ["swap", "스왑"], ["withdraw", "출금"],
                ] as const).map(([action, label]) => (
                  <button key={action} type="button" className={bonusAction === action ? "active" : ""}
                    aria-pressed={bonusAction === action} onClick={() => {
                      setBonusAction(action);
                      if (action === "deposit") setShowDepositAccount(true);
                    }}>{label}</button>
                ))}
              </div>
              {bonusAction === "deposit" && <MemberDeposits data={data} demo={demo} onChange={setData}
                showAccount={showDepositAccount} onToggleAccount={() => setShowDepositAccount((visible) => !visible)} />}
              {bonusAction === "transfer" && <MemberTransfers data={data} demo={demo} onChange={setData} />}
              {bonusAction === "swap" && <MemberSwaps data={data} demo={demo} onChange={setData} />}
              {bonusAction === "withdraw" && <MemberWithdrawals data={data} />}
              <div className="member-filter">
                <button
                  className={filter === "all" ? "on" : ""}
                  onClick={() => setFilter("all")}
                >
                  전체
                </button>
                <button
                  className={filter === "paid" ? "on" : ""}
                  onClick={() => setFilter("paid")}
                >
                  지급 내역
                </button>
                <button
                  className={filter === "expired" ? "on" : ""}
                  onClick={() => setFilter("expired")}
                >
                  소멸 내역
                </button>
                <button
                  className={filter === "principal" ? "on" : ""}
                  onClick={() => setFilter("principal")}
                >
                  원금상환
                </button>
              </div>
              <section className="member-card">
                {visibleBonuses.map((b) => (
                    <div key={b.id} className="member-bonus-row">
                      <div>
                        <strong>{bonusLabel(b)}</strong>
                        <p>
                          {principalRepaymentDay(b) ?? date(b.created_at)} · 발생 {money(b.gross)}원
                        </p>
                        {b.expired > 0 && (
                          <small>
                            소멸 {money(b.expired)}원 · {b.reason}
                          </small>
                        )}
                      </div>
                      <b>+{money(b.paid)}원</b>
                    </div>
                  ))}
                {visibleBonuses.length === 0 && (
                  <p className="member-empty">
                    {filter === "principal" ? "아직 원금상환 내역이 없어요." : "아직 해당 보너스 내역이 없어요."}
                  </p>
                )}
              </section>
              <p className="member-explanation">
                한도를 초과한 보너스는 소멸되며 이월되지 않아요. 재구매 이후
                새로 발생하는 보너스부터 지급돼요.
              </p>
            </>
          )}
          {activeSection === "orders" && (
            <>
              <div className="member-page-title">
                <p>MY ORDERS</p>
                <h1>구매와 배송</h1>
                <span>구매한 상품의 배송 상태를 확인하세요.</span>
              </div>
              {purchases.length === 0 && (
                <section className="member-card">
                  <p className="member-empty">아직 구매 내역이 없어요.</p>
                </section>
              )}
              {[...purchases]
                .sort((a, b) => b.created_at.localeCompare(a.created_at))
                .map((p) => (
                  <section className="member-card member-order-card" key={p.id}>
                    <div className="member-section-heading">
                      <span>{date(p.created_at)} 구매</span>
                      <span className={`member-status ${p.shipping_status}`}>
                        {p.shipping_status === "delivered"
                          ? p.shipping_forced
                            ? "관리자 강제 완료"
                            : "배송완료"
                          : "미배송"}
                      </span>
                    </div>
                    <div className="member-order-preview">
                      <span className="member-package">
                        <Package size={28} />
                      </span>
                      <div>
                        <h2>{p.product_name ?? "활력단 15개"}</h2>
                        <p>
                          {p.kind === "initial" ? "최초 구매" : "재구매"} ·{" "}
                          {p.payment_method === "pv"
                            ? `${money(p.pv_spent ?? 0)} PV 결제`
                            : `${money(p.cash)}원`}
                        </p>
                      </div>
                    </div>
                    <div className="member-order-points">
                      <span>
                        {p.payment_method === "pv"
                          ? `−${money(p.pv_spent ?? 0)}`
                          : `+${money(p.pv)}`}{" "}
                        PV
                      </span>
                      <span>한도 +{money(p.cap_added)}원</span>
                    </div>
                    <div className="member-delivery">
                      <Truck size={16} />
                      <div>
                        <strong>
                          {p.recipient} · {p.phone}
                        </strong>
                        <p>{p.address}</p>
                        {p.address === "배송지 미등록" && p.shipping_status === "pending" &&
                          <p><a href="/app/profile" className="member-account-link">배송지 등록하기 →</a></p>}
                        {p.tracking && <p>운송장 · {p.tracking}</p>}
                      </div>
                    </div>
                  </section>
                ))}
              <p className="member-explanation">
                상품 메뉴에서 PV로 구매할 수 있어요. PV 충전은 입금 확인 후
                관리자가 처리해요. 배송지 변경은 내 정보에서 직접 수정할 수 있어요.
              </p>
            </>
          )}
          {activeSection === "profile" && (
            <>
              <div className="member-page-title">
                <p>MY ACCOUNT</p>
                <h1>내 정보</h1>
              </div>
              <section className="member-card member-profile">
                <span className="member-avatar">{member.name.slice(0, 1)}</span>
                <h2>{member.name}</h2>
                <span className="member-grade">
                  {member.membership_tier === "vip"
                    ? `VIP 회원${member.grade ? ` · ${member.grade}` : ""}`
                    : member.grade ?? "일반회원"}
                </span>
                <p>{member.member_code}</p>
              </section>
              <MemberBank data={data} demo={demo} onChange={setData} />
              <MemberReferralLink username={member.username} />
              <MemberBasicInfo
                data={data}
                demo={demo}
                centerName={centerName}
                referrerName={referrerName}
                onChange={setData}
              />
              <MemberAddress data={data} demo={demo} onChange={setData} />
              <MemberThemeSettings />
              <MemberHomeInstall />
              <button
                className="member-logout"
                onClick={() =>
                  demo ? router.push("/login") : void logout("member")
                }
              >
                <LogOut size={17} />
                로그아웃
              </button>
            </>
          )}
          <footer className="member-footer">
            VITAL PARTNERS · 함께하는 건강한 일상
          </footer>
        </main>
        <nav className="member-bottom-nav" aria-label="회원 앱 메뉴">
          {nav.map((item) => (
            <a
              href={item.href}
              key={item.id}
              aria-current={activeSection === item.id ? "page" : undefined}
              className={activeSection === item.id ? "current" : ""}
            >
              <item.icon size={21} />
              <span>{item.label}</span>
            </a>
          ))}
        </nav>
      </div>
    </div>
  );
}

function MemberReferralLink({ username }: { username?: string }) {
  const [link, setLink] = useState("");
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    if (!username) {
      setLink("");
      return;
    }
    const url = new URL("/login", window.location.origin);
    url.searchParams.set("ref", username);
    setLink(url.toString());
  }, [username]);

  return (
    <section className="member-card member-referral">
      <h2>추천 가입 링크</h2>
      <p>링크를 받은 분은 회원가입 화면에 내 아이디가 추천인으로 입력됩니다.</p>
      {username ? (
        <div className="member-referral-row">
          <input
            aria-label="추천 가입 링크"
            readOnly
            value={link}
            onFocus={(event) => event.currentTarget.select()}
            onClick={(event) => event.currentTarget.select()}
          />
          <button
            type="button"
            aria-label="추천 링크 복사"
            disabled={!link}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                setFeedback("추천 링크를 복사했습니다.");
              } catch {
                setFeedback("복사할 수 없습니다. 링크를 선택해 직접 복사해 주세요.");
              }
            }}
          >
            {feedback === "추천 링크를 복사했습니다." ? (
              <Check size={18} />
            ) : (
              <Copy size={18} />
            )}
            복사
          </button>
        </div>
      ) : (
        <p>추천 링크를 만들 수 없습니다. 관리자에게 로그인 아이디를 확인해 주세요.</p>
      )}
      {feedback && (
        <p className="member-referral-feedback" role="status">
          {feedback}
        </p>
      )}
    </section>
  );
}
