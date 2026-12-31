"use client";
import { AdminThemeToggle } from "./admin-theme";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleHelp,
  CreditCard,
  GitBranch,
  LayoutDashboard,
  Leaf,
  LogOut,
  Maximize2,
  Minimize2,
  Package,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Truck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { mutate, logout } from "@/app/actions";
import { panForZoom } from "@/lib/chart-view";
import {
  type AppData,
  type Member,
  type Purchase,
  bonusNames,
  bonusType,
  bonusLabel,
  isPrincipalRepaymentBonus,
  principalRepaymentDay,
  date,
  money,
  remainingBonusLimit,
  rank,
  purchaseTiers,
} from "@/lib/domain";
import {
  demoCredit,
  demoCreditBonusCap,
  demoCloseCenters,
  fillPendingPurchaseAddresses,
  seedDemo,
} from "@/lib/demo";
const BankFields = dynamic(() => import("./bank-fields"));
const AdminAnnouncements = dynamic(() => import("./admin-announcements"));
const SalesReport = dynamic(() => import("./sales-report"));
const AdminCenters = dynamic(() => import("./admin-centers"));
const AdminTransactions = dynamic(() => import("./admin-transactions"));

function prewarmAdminSections() {
  void Promise.allSettled([
    import("./bank-fields"),
    import("./admin-announcements"),
    import("./sales-report"),
    import("./admin-centers"),
    import("./admin-transactions"),
  ]);
}

type Tab =
  | "overview"
  | "sales"
  | "members"
  | "centers"
  | "credit"
  | "shipping"
  | "organization"
  | "bonuses"
  | "principalRepayments"
  | "withdrawals"
  | "transactions"
  | "settings"
  | "announcements";
const tabs = [
  { id: "announcements", label: "공지 관리", icon: CircleHelp },
  { id: "overview", label: "대시보드", icon: LayoutDashboard },
  { id: "withdrawals", label: "출금 관리", icon: Wallet },
  { id: "transactions", label: "거래내역", icon: CreditCard },
  { id: "sales", label: "매출 관리", icon: CreditCard },
  { id: "members", label: "회원 관리", icon: Users },
  { id: "centers", label: "센터 관리", icon: Users },
  { id: "credit", label: "PV 충전", icon: Wallet },
  { id: "shipping", label: "배송 관리", icon: Truck },
  { id: "organization", label: "조직도", icon: GitBranch },
  { id: "principalRepayments", label: "원금상환 내역", icon: CreditCard },
  { id: "bonuses", label: "보너스 내역", icon: CreditCard },
  { id: "settings", label: "운영 설정", icon: Settings2 },
] as const;
const titles: Record<Tab, [string, string]> = {
  announcements: [
    "공지 관리",
    "회원에게 공지를 보내고 수신과 읽음 현황을 확인하세요.",
  ],
  sales: [
    "매출 관리",
    "구매 승인일을 기준으로 기간별 매출과 구매 현황을 확인하세요.",
  ],
  overview: [
    "운영 현황을 한눈에",
    "오늘의 회원 활동과 처리할 업무를 확인하세요.",
  ],
  members: ["회원 관리", "회원 정보와 추천·후원 관계를 관리하세요."],
  centers: ["센터 관리", "센터장과 소속 회원, 매출과 보너스를 관리하세요."],
  credit: ["PV 충전", "입금을 확인하고 회원의 보유 PV를 충전하세요."],
  shipping: ["배송 관리", "구매 당시의 배송지와 상품 발송 상태를 확인하세요."],
  organization: [
    "파트너 조직도",
    "추천 관계와 좌·우 후원 배치를 각각 확인하세요.",
  ],
  bonuses: [
    "보너스 내역",
    "발생액부터 지급액과 소멸액까지 투명하게 확인하세요.",
  ],
  principalRepayments: [
    "원금상환 내역",
    "신규 회원의 상품구매 PV에 대한 일별 2% 원금상환을 확인하세요.",
  ],
  withdrawals: ["출금 관리", "회원의 출금 신청과 처리 상태를 확인하세요."],
  transactions: ["거래내역", "날짜별 입금·충전·구매·보너스·이체·스왑·출금을 확인하세요."],
  settings: ["운영 설정", "보상 기준, 일일 정산과 작업 기록을 관리하세요."],
};
const demoStorage = "vital-partners-demo-v2";
const missingDeliveryAddress = (address: string) =>
  ["", "()", "배송지 미등록"].includes(address.trim());
const MEMBER_PAGE_SIZE = 50;
const DEFAULT_PAGE_SIZE = 10;
const orgDepthOptions = [
  { label: "전체", value: 0 },
  { label: "3단계", value: 3 },
  { label: "5단계", value: 5 },
  { label: "10단계", value: 10 },
  { label: "15단계", value: 15 },
  { label: "20단계", value: 20 },
] as const;
const fullDate = (s: string) =>
  new Intl.DateTimeFormat("ko-KR", {
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
    timeZone: "Asia/Seoul",
  }).format(new Date(s));

export default function AdminWorkspace({
  demo,
  initialData,
  userId,
}: {
  demo: boolean;
  initialData: AppData | null;
  userId: string;
}) {
  const router = useRouter();
  const [data, setData] = useState<AppData>(() => initialData ?? seedDemo());
  const [tab, setTab] = useState<Tab>("overview"),
    [search, setSearch] = useState(""),
    [toast, setToast] = useState(""),
    [busy, setBusy] = useState(false);
  const [creditId, setCreditId] = useState<string | null>(null),
    [creditTierPv, setCreditTierPv] = useState<number>(1000000),
    [bonusCapId, setBonusCapId] = useState<string | null>(null),
    [bonusCapAmount, setBonusCapAmount] = useState(""),
    [edit, setEdit] = useState<Member | null>(null),
    [shipping, setShipping] = useState<Purchase | null>(null);
  const [filter, setFilter] = useState("all"),
    [orgMode, setOrgMode] = useState<"sponsor" | "referral">("sponsor"),
    [orgRootQuery, setOrgRootQuery] = useState("");
  const [orgRoot, setOrgRoot] = useState(userId),
    [orgDepth, setOrgDepth] = useState(3),
    [orgZoom, setOrgZoom] = useState(1),
    [orgFullscreen, setOrgFullscreen] = useState(false),
    [page, setPage] = useState(1);
  const [capPage, setCapPage] = useState(1);
  const requestId = useRef("");
  const bonusCapRequestId = useRef("");
  const orgCanvasRef = useRef<HTMLDivElement>(null);
  const orgScaleRef = useRef<HTMLDivElement>(null);
  const orgPanDrag = useRef<{
    pointerId: number;
    x: number;
    y: number;
    panX: number;
    panY: number;
  } | null>(null);
  const [serviceMemberId, setServiceMemberId] = useState<string | null>(null);
  const [orgSpacePressed, setOrgSpacePressed] = useState(false);
  const [orgPanning, setOrgPanning] = useState(false);
  const [orgPan, setOrgPan] = useState({ x: 0, y: 0 });
  useEffect(() => {
    const timer = window.setTimeout(prewarmAdminSections, 0);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (initialData) setData(initialData);
  }, [initialData]);
  useEffect(() => {
    if (demo) {
      try {
        const saved = localStorage.getItem(demoStorage);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (
            Array.isArray(parsed.members) &&
            Array.isArray(parsed.purchases) &&
            Array.isArray(parsed.bonuses) &&
            Array.isArray(parsed.audits) &&
            Array.isArray(parsed.centers)
          )
            setData(parsed);
        }
      } catch {}
    }
  }, [demo]);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(""), 5000);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  useEffect(() => {
    if (!orgFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOrgFullscreen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [orgFullscreen]);
  useEffect(() => {
    if (tab !== "organization") return;
    const isTypingTarget = (target: EventTarget | null) => {
      const element = target as HTMLElement | null;
      if (!element) return false;
      return Boolean(
        element.closest("input, textarea, select, button") ||
          element.isContentEditable,
      );
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Space" || isTypingTarget(event.target)) return;
      event.preventDefault();
      setOrgSpacePressed(true);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      setOrgSpacePressed(false);
      setOrgPanning(false);
      orgPanDrag.current = null;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [tab]);
  useEffect(() => {
    if (tab !== "organization") return;
    const target = orgCanvasRef.current;
    if (!target) return;

    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      const delta = e.deltaY < 0 ? 0.08 : -0.08;
      zoomOrgAt(Math.min(2.5, Math.max(0.15, Number((orgZoom + delta).toFixed(2)))), e.clientX, e.clientY);
    };

    target.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      target.removeEventListener("wheel", handleWheel);
    };
  }, [tab, orgZoom, orgPan]);
  const businessMembers = data.members
    .filter((m) => m.role === "member")
    .sort(
      (a, b) =>
        b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id),
    );
  const memberNumbers = new Map(
    businessMembers.map((m, index) => [m.id, businessMembers.length - index]),
  );
  const memberSalesPv = new Map<string, number>();
  for (const purchase of data.purchases) {
    if (purchase.payment_method !== "pv") continue;
    memberSalesPv.set(
      purchase.member_id,
      (memberSalesPv.get(purchase.member_id) ?? 0) + purchase.pv,
    );
  }
  const networkRoot = businessMembers.some((m) => m.id === orgRoot)
    ? orgRoot
    : (businessMembers.find(
        (m) =>
          !businessMembers.some(
            (parent) =>
              parent.id ===
              m[orgMode === "sponsor" ? "sponsor_id" : "referrer_id"],
          ),
      )?.id ??
      businessMembers[0]?.id ??
      "");
  const orgRootNeedle = orgRootQuery.trim().toLocaleLowerCase();
  const orgRootOptions = orgRootNeedle
    ? businessMembers.filter((m) =>
        `${m.name} ${m.username ?? ""} ${m.member_code}`
          .toLocaleLowerCase()
          .includes(orgRootNeedle),
      )
    : businessMembers;
  const orgRootSelectionVisible = orgRootOptions.some((m) => m.id === networkRoot);
  const me = data.members.find((m) => m.id === userId) ?? data.members[0];
  const member = (id: string | null) => data.members.find((m) => m.id === id);
  const selectTab = (t: Tab) => {
    setTab(t);
    setSearch("");
    setFilter("all");
    setPage(1);
  };
  const zoomOrgAt = (nextZoom: number, clientX: number, clientY: number) => {
    const scale = orgScaleRef.current;
    if (!scale || nextZoom === orgZoom) return;
    setOrgPan(panForZoom(orgPan, orgZoom, nextZoom, { x: clientX, y: clientY }, scale.getBoundingClientRect()));
    setOrgZoom(nextZoom);
  };
  const setOrgZoomStep = (delta: number) => {
    const rect = orgCanvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    zoomOrgAt(Math.min(2.5, Math.max(0.15, Number((orgZoom + delta).toFixed(2)))),
      rect.left + rect.width / 2, rect.top + rect.height / 2);
  };
  const beginOrgPan = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    orgPanDrag.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      panX: orgPan.x,
      panY: orgPan.y,
    };
    orgCanvasRef.current?.setPointerCapture?.(event.pointerId);
    setOrgPanning(true);
  };
  const moveOrgPan = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = orgPanDrag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    event.preventDefault();
    setOrgPan({
      x: current.panX + event.clientX - current.x,
      y: current.panY + event.clientY - current.y,
    });
  };
  const endOrgPan = (event: React.PointerEvent<HTMLDivElement>) => {
    if (orgPanDrag.current?.pointerId === event.pointerId) {
      orgCanvasRef.current?.releasePointerCapture?.(event.pointerId);
      orgPanDrag.current = null;
    }
    setOrgPanning(false);
  };
  const persist = (next: AppData) => {
    if (demo) localStorage.setItem(demoStorage, JSON.stringify(next));
    setData(next);
  };
  async function perform(
    action: string,
    payload: Record<string, unknown>,
    apply: () => AppData,
  ) {
    if (busy) return false;
    setBusy(true);
    try {
      if (demo) {
        persist(apply());
      } else {
        const result = await mutate(action, payload);
        if (result.error) throw new Error(result.error);
        router.refresh();
      }
      setToast("저장되었습니다.");
      return true;
    } catch (e) {
      setToast(e instanceof Error ? e.message : "저장하지 못했습니다.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  const openCredit = (id: string) => {
    requestId.current = crypto.randomUUID();
    setCreditTierPv(1000000);
    setCreditId(id);
  };
  const openBonusCap = (id: string) => {
    bonusCapRequestId.current = crypto.randomUUID();
    setBonusCapAmount("");
    setBonusCapId(id);
  };
  const filtered = businessMembers.filter(
    (m) =>
      `${m.name} ${m.member_code} ${m.phone}`
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (filter !== "suspended" || m.status === "suspended") &&
      (filter !== "vip" || m.membership_tier === "vip") &&
      (filter !== "pending" || m.bonus_limit === 0),
  );
  const pending = data.purchases.filter((p) => p.shipping_status === "pending");
  const purchased = businessMembers.filter((m) => m.bonus_limit > 0).length;
  const reportFrom = Date.parse(data.topupReportFrom ?? "");
  const reportTopups = (data.topups ?? []).filter(
    (topup) =>
      !Number.isFinite(reportFrom) ||
      Date.parse(topup.created_at) >= reportFrom,
  );
  const bonusReportFrom = Date.parse(data.bonusReportFrom ?? "");
  const reportBonuses = data.bonuses.filter(
    (bonus) =>
      !Number.isFinite(bonusReportFrom) ||
      Date.parse(bonus.created_at) >= bonusReportFrom,
  );
  const sales = reportTopups.reduce((a, p) => a + p.cash, 0),
    paid = reportBonuses.reduce((a, b) => a + b.paid, 0);
  const totalPaidByMember = new Map<string, number>();
  for (const bonus of data.bonuses)
    totalPaidByMember.set(bonus.member_id, (totalPaidByMember.get(bonus.member_id) ?? 0) + bonus.paid);
  const creditMember = member(creditId);
  const editTotalPaid = totalPaidByMember.get(edit?.id ?? "") ?? 0;
  const bonusCapMember = member(bonusCapId);
  const bonusCapValue = Number.isSafeInteger(Number(bonusCapAmount))
    ? Number(bonusCapAmount)
    : 0;
  const serviceMember = member(serviceMemberId);
  const serviceOrders = data.purchases
    .filter((p) => p.member_id === serviceMemberId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const creditTerms = purchaseTiers.find((tier) => tier.pv === creditTierPv) ?? purchaseTiers[0];
  const allBonuses = data.bonuses.filter(
    (b) =>
      (filter === "all" || bonusType(b) === filter) &&
      (!search || b.member_id === search),
  );
  const principalRepayments = data.bonuses.filter(
    (bonus) => isPrincipalRepaymentBonus(bonus) && (!search || bonus.member_id === search),
  ).sort((a, b) => (principalRepaymentDay(b) ?? b.created_at).localeCompare(principalRepaymentDay(a) ?? a.created_at));
  const allWithdrawals = [...(data.withdrawals ?? [])].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
  const pendingWithdrawals = allWithdrawals.filter((w) => w.status === "pending");
  const allDeposits = [...(data.depositRequests ?? [])].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
  const pendingDeposits = allDeposits.filter((row) => row.status === "pending");
  const allTransfers = [...(data.memberTransfers ?? [])].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
  const allSwaps = [...(data.memberSwaps ?? [])].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
  const shipments = data.purchases.filter(
    (p) =>
      (filter === "all" || p.shipping_status === filter) &&
      `${p.recipient} ${member(p.member_id)?.member_code ?? ""}`.includes(
        search,
      ),
  );
  function demoAudit(next: AppData, action: string, detail: string) {
    next.audits.unshift({
      id: crypto.randomUUID(),
      action,
      actor: "데모 관리자",
      detail,
      created_at: new Date().toISOString(),
    });
    return next;
  }
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a href="/admin" className="brand">
          <span className="brand-symbol">
            <Leaf size={23} />
          </span>
          <span>
            활력 파트너스<small>VITAL PARTNERS</small>
          </span>
        </a>
        <div className="workspace-tag">
          <span className="status-dot" />
          관리자 운영 사이트
          <ShieldCheck size={14} />
        </div>
        <p className="nav-caption">WORKSPACE</p>
        <nav>
          {tabs.map((t) => (
            <button
              key={t.id}
              className={`nav-item ${tab === t.id ? "active" : ""}`}
              onClick={() => selectTab(t.id)}
            >
              <t.icon size={19} />
              <span>{t.label}</span>
              {t.id === "shipping" && pending.length > 0 && (
                <b>{pending.length}</b>
              )}
              {t.id === "withdrawals" && pendingWithdrawals.length > 0 && (
                <b>{pendingWithdrawals.length}</b>
              )}
              {t.id === "credit" && pendingDeposits.length > 0 && (
                <b>{pendingDeposits.length}</b>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card">
            <CircleHelp size={19} />
            <strong>함께, 더 건강한 성장</strong>
            <p>
              파트너의 모든 활동을
              <br />
              한곳에서 관리하세요.
            </p>
          </div>
          <div className="profile">
            <span className="avatar">{me?.name.slice(0, 1)}</span>
            <div>
              <strong>{me?.name}</strong>
              <small>{"Administrator"}</small>
            </div>
            <button
              aria-label="로그아웃"
              onClick={() => {
                if (demo) router.push("/admin/login");
                else void logout("admin");
              }}
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            워크스페이스 <ChevronRight size={14} />
            <strong>{tabs.find((t) => t.id === tab)?.label}</strong>
          </div>
          <div className="topbar-right">
            <AdminThemeToggle />
            <span className="connection">
              <span className="status-dot" />
              {demo ? "샘플 데이터" : "서비스 연결됨"}
            </span>
            <span className="top-avatar">{me?.name.slice(0, 1)}</span>
          </div>
        </header>
        <main className="content">
          {demo && (
            <div className="demo-banner">
              <span>
                <ShieldCheck size={15} /> 미리보기 모드 · 샘플 데이터로 충전과
                배송 처리를 체험할 수 있습니다.
              </span>
              <button
                onClick={() => {
                  persist(seedDemo());
                  setToast("샘플 데이터를 초기화했습니다.");
                }}
              >
                초기화
              </button>
            </div>
          )}
          <div className="page-heading">
            <div>
              <span className="eyebrow">
                {tab === "overview"
                  ? "YOUR BUSINESS, AT A GLANCE"
                  : "VITAL PARTNERS WORKSPACE"}
              </span>
              <h1>{titles[tab][0]}</h1>
              <p>{titles[tab][1]}</p>
            </div>
            {
              <button
                className="button primary"
                onClick={() => selectTab("credit")}
              >
                <Plus size={17} />
                수동 충전
              </button>
            }
          </div>
          {tab === "overview" && (
            <>
              <div className="stat-grid">
                <Stat
                  label={"전체 회원"}
                  value={money(businessMembers.length)}
                  unit={"명"}
                  icon={<Users size={20} />}
                  foot={`구매 회원 ${purchased}명 · 가입 대기 ${businessMembers.length - purchased}명`}
                />
                <Stat
                  label={"누적 충전 입금액"}
                  value={money(sales)}
                  unit="원"
                  icon={<Wallet size={20} />}
                  foot={`최초 충전 ${reportTopups.filter((p) => p.kind === "initial").length}건 · 추가 충전 ${reportTopups.filter((p) => p.kind === "repeat").length}건`}
                />
                <Stat
                  label="누적 보너스 지급"
                  value={money(paid)}
                  unit="원"
                  icon={<CreditCard size={20} />}
                  foot={data.bonusReportFrom ? "집계 초기화 이후 지급액" : "한도 내 지급액 기준"}
                />
                <Stat
                  label="미배송 주문"
                  value={money(pending.length)}
                  unit="건"
                  icon={<Package size={20} />}
                  foot="배송 상태를 확인해 주세요"
                  accent
                />
              </div>
              <div className="overview-grid">
                <section className="panel activity-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>최근 구매 현황</h2>
                      <p>현금 구매와 PV 상품 구매 내역입니다.</p>
                    </div>
                    <button
                      className="text-button"
                      onClick={() => selectTab("credit")}
                    >
                      전체 보기 <ArrowUpRight size={15} />
                    </button>
                  </div>
                  <PurchaseTable
                    rows={data.purchases.slice(0, 5)}
                    members={data.members}
                  />
                </section>
                <section className="cap-card">
                  <span className="eyebrow">OPERATIONS SUMMARY</span>
                  <div className="cap-title">
                    <h2>배송 처리 현황</h2>
                    <span className="light-badge">전체 주문</span>
                  </div>
                  <div className="cap-value">
                    {pending.length}
                    <span>건</span>
                  </div>
                  <p>배송 처리가 필요한 주문</p>
                  <div className="progress-track">
                    <div
                      style={{
                        width: `${data.purchases.length ? ((data.purchases.length - pending.length) / data.purchases.length) * 100 : 0}%`,
                      }}
                    />
                  </div>
                  <div className="cap-labels">
                    <span>
                      배송완료 {data.purchases.length - pending.length}건
                    </span>
                    <span>전체 {data.purchases.length}건</span>
                  </div>
                  <div className="cap-note">
                    <ShieldCheck size={18} />
                    <span>
                      회원이 PV로 구매한 주문을 관리하세요.
                      <br />
                      <small>회원별 한도는 회원 관리에서 확인합니다.</small>
                    </span>
                  </div>
                </section>
              </div>
              <div className="overview-grid bottom-grid">
                <section className="panel">
                  <div className="panel-heading">
                    <div>
                      <h2>
                        처리할 배송{" "}
                        <span className="count">{pending.length}</span>
                      </h2>
                      <p>PV 결제가 완료된 주문입니다.</p>
                    </div>
                    <button
                      className="text-button"
                      onClick={() => selectTab("shipping")}
                    >
                      배송 관리 <ArrowUpRight size={15} />
                    </button>
                  </div>
                  {pending.slice(0, 3).map((p) => (
                    <div className="task-row" key={p.id}>
                      <span className="soft-icon">
                        <Package size={19} />
                      </span>
                      <div>
                        <strong>{p.recipient}</strong>
                        <p>
                          {p.product_name ?? "활력단 15개"} ·{" "}
                          {p.payment_method === "pv"
                            ? "PV 구매"
                            : p.kind === "initial"
                              ? "최초 구매"
                              : "재구매"}{" "}
                          <span>· {date(p.created_at)}</span>
                        </p>
                      </div>
                      <Badge status="pending" />
                      {
                        <button
                          className="icon-button"
                          aria-label={`${p.recipient} 배송 관리`}
                          onClick={() => setShipping(p)}
                        >
                          <ChevronRight size={18} />
                        </button>
                      }
                    </div>
                  ))}
                  {!pending.length && (
                    <Empty text="모든 주문의 배송이 완료되었습니다." />
                  )}
                </section>
                <section className="panel">
                  <div className="panel-heading">
                    <div>
                      <h2>최근 보너스</h2>
                      <p>집계 기간에 발생한 보너스와 실제 지급액입니다.</p>
                    </div>
                    <button
                      className="text-button"
                      onClick={() => selectTab("bonuses")}
                    >
                      전체 보기 <ArrowUpRight size={15} />
                    </button>
                  </div>
                  {reportBonuses.slice(0, 3).map((b) => (
                    <div className="task-row" key={b.id}>
                      <span className="soft-icon mint">
                        <ArrowDownLeft size={18} />
                      </span>
                      <div>
                        <strong>{bonusLabel(b)}</strong>
                        <p>
                          {member(b.member_id)?.name} · {date(b.created_at)}
                        </p>
                      </div>
                      <strong className="amount-positive">
                        +{money(b.paid)}
                        <small> 원</small>
                      </strong>
                    </div>
                  ))}
                  {!reportBonuses.length && (
                    <Empty text="집계 초기화 이후 발생한 보너스가 없습니다." />
                  )}
                </section>
              </div>
            </>
          )}
          {tab === "announcements" && (
            <AdminAnnouncements demo={demo} members={businessMembers} />
          )}
          {tab === "sales" && (
            <SalesReport
              purchases={data.purchases}
              topups={reportTopups}
              reportReset={Boolean(data.topupReportFrom)}
            />
          )}
          {tab === "transactions" && <AdminTransactions data={data} />}
          {tab === "members" && (
            <section className="panel">
              {serviceMember && (
                <section
                  className="member-service"
                  aria-label="선택 회원 충전 및 배송"
                >
                  <div className="panel-heading">
                    <div>
                      <h2>{serviceMember.name} · 충전 및 배송</h2>
                      <p>
                        {serviceMember.member_code} · {serviceMember.phone}
                      </p>
                    </div>
                    <button
                      className="icon-button"
                      aria-label="회원 처리 패널 닫기"
                      onClick={() => setServiceMemberId(null)}
                    >
                      <X size={18} />
                    </button>
                  </div>
                  <div className="member-service-summary">
                    <div>
                      <span>현재 PV</span>
                      <strong>{money(serviceMember.pv)} PV</strong>
                    </div>
                    <div>
                      <span>남은 보너스 한도</span>
                      <strong>
                        {money(remainingBonusLimit(serviceMember, totalPaidByMember.get(serviceMember.id) ?? 0))}
                        원
                      </strong>
                    </div>
                    <div>
                      <span>미배송 주문</span>
                      <strong>
                        {
                          serviceOrders.filter(
                            (p) => p.shipping_status === "pending",
                          ).length
                        }
                        건
                      </strong>
                    </div>
                    <button
                      className="button primary"
                      disabled={serviceMember.status !== "active" || busy}
                      onClick={() => openCredit(serviceMember.id)}
                    >
                      <Plus size={16} />
                      입금 확인 · PV 충전
                    </button>
                    <button
                      className="button"
                      disabled={serviceMember.status !== "active" || busy}
                      onClick={() => openBonusCap(serviceMember.id)}
                    >
                      <Plus size={16} />
                      보너스 한도 추가
                    </button>
                  </div>
                  <p className="member-service-help">
                    충전은 PV 잔액만 늘어납니다. 회원이 상품을 구매하면 배송
                    주문이 생성됩니다. 아래에서 주문별 배송 상태를 처리하세요.
                    {serviceMember.status !== "active" &&
                      " 이용 정지 회원은 충전할 수 없습니다."}
                  </p>
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>구매일 / 구분</th>
                          <th>금액 / 충전 PV</th>
                          <th>주문 배송지</th>
                          <th>배송 상태</th>
                          <th>처리</th>
                        </tr>
                      </thead>
                      <tbody>
                        {serviceOrders.map((p) => (
                          <tr key={p.id}>
                            <td>
                              {date(p.created_at)}
                              <small className="table-sub">
                                {p.payment_method === "pv"
                                  ? "PV 구매"
                                  : p.kind === "initial"
                                    ? "최초 구매"
                                    : "재구매"}
                              </small>
                            </td>
                            <td>
                              {money(p.cash)}원
                              <small className="table-sub">
                                {p.payment_method === "pv"
                                  ? `−${money(p.pv_spent ?? 0)}`
                                  : money(p.pv)}{" "}
                                PV
                              </small>
                            </td>
                            <td className="address-cell">
                              {p.address}
                              {p.tracking && (
                                <small className="table-sub">
                                  {p.tracking}
                                </small>
                              )}
                            </td>
                            <td>
                              <Badge status={p.shipping_status} />
                              {p.shipping_forced && <small className="table-sub">관리자 강제 완료</small>}
                            </td>
                            <td>
                              <button
                                className="button compact"
                                disabled={busy}
                                onClick={() => setShipping(p)}
                              >
                                배송 처리
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!serviceOrders.length && (
                    <Empty text="아직 상품 구매 내역이 없습니다. 충전 후 회원 앱에서 상품을 구매하세요." />
                  )}
                </section>
              )}
              <div className="table-toolbar">
                <div className="segmented">
                  {[
                    ["all", "전체 회원"],
                    ["pending", "첫 구매 대기"],
                    ["vip", "VIP 회원"],
                    ["suspended", "정지 회원"],
                  ].map(([v, l]) => (
                    <button
                      key={v}
                      className={filter === v ? "selected" : ""}
                      onClick={() => {
                        setFilter(v);
                        setPage(1);
                      }}
                    >
                      {l}
                    </button>
                  ))}
                </div>
                <SearchBox
                  value={search}
                  onChange={(s) => {
                    setSearch(s);
                    setPage(1);
                  }}
                  placeholder="이름, 회원번호, 연락처 검색"
                />
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">번호</th>
                      <th>회원</th>
                      <th>이름</th>
                      <th>전화번호</th>
                      <th>등급 / 상태</th>
                      <th>충전 PV</th>
                      <th>남은 보너스 한도</th>
                      <th>추천인</th>
                      <th>후원인</th>
                      <th>센터</th>
                      <th>관리</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.slice((page - 1) * MEMBER_PAGE_SIZE, page * MEMBER_PAGE_SIZE).map((m) => (
                      <tr key={m.id}>
                        <td className="member-sequence">
                          {memberNumbers.get(m.id)}
                        </td>
                        <td>
                          <Person member={m} />
                        </td>
                        <td>{m.name}</td>
                        <td>{m.phone || "미입력"}</td>
                        <td>
                          {m.membership_tier === "vip" ? <>
                            <span className="badge green">VIP 회원</span>
                            <small className="table-sub">{rank(m, data.members, data.centers, data.purchases)}</small>
                          </> : rank(m, data.members, data.centers, data.purchases)}
                          <small className="table-sub">
                            {m.status === "active" ? "정상" : "이용 정지"}
                          </small>
                        </td>
                        <td>
                          {money(m.pv)} <small>PV</small>
                        </td>
                        <td>{money(remainingBonusLimit(m, totalPaidByMember.get(m.id) ?? 0))}원</td>
                        <td>{member(m.referrer_id)?.name ?? "미배정"}</td>
                        <td>{member(m.sponsor_id)?.name ?? "미배정"}</td>
                        <td>
                          {data.centers.find((c) => c.id === m.center_id)
                            ?.name ?? "미배정"}
                        </td>
                        <td>
                          <button
                            className="button compact member-service-button"
                            onClick={() => setServiceMemberId(m.id)}
                            aria-pressed={serviceMemberId === m.id}
                          >
                            충전·배송
                          </button>
                          <button
                            className="button compact"
                            onClick={() => setEdit(m)}
                          >
                            정보 수정
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!filtered.length && <Empty text="검색 결과가 없습니다." />}
              <Pagination
                total={filtered.length}
                page={page}
                setPage={setPage}
                pageSize={MEMBER_PAGE_SIZE}
              />
            </section>
          )}
          {tab === "credit" && (
            <>
              <section className="panel padded">
                <div className="table-toolbar">
                  <h2>회원 입금 신청</h2>
                  <span>확인대기 {pendingDeposits.length}건</span>
                </div>
                <p className="muted small">법인 통장 입금자명과 실제 입금액을 확인한 뒤 승인해 주세요. 승인 시 표시된 PV가 자동 충전됩니다.</p>
                <div className="table-scroll">
                  <table>
                    <thead><tr><th>신청일</th><th>회원</th><th>입금자명</th><th>입금액</th><th>충전 PV</th><th>상태</th><th>관리</th></tr></thead>
                    <tbody>
                      {allDeposits.map((row) => (
                        <tr key={row.id}>
                          <td>{date(row.created_at)}</td>
                          <td>{member(row.member_id)?.name ?? "회원"} · {member(row.member_id)?.member_code}</td>
                          <td>{row.depositor_name}</td>
                          <td>{money(row.cash)}원</td>
                          <td>{money(row.pv)} PV</td>
                          <td>{row.status === "pending" ? "확인대기" : row.status === "approved" ? "충전완료" : "반려"}</td>
                          <td>{row.status === "pending" ? (
                            <div className="action-pair">
                              <button className="button compact" disabled={busy} onClick={() => {
                                if (!window.confirm(`${row.depositor_name} 명의로 ${money(row.cash)}원 입금된 것을 통장에서 확인했습니까? 승인하면 ${money(row.pv)} PV가 충전됩니다.`)) return;
                                void perform("deposit", { id: row.id, status: "approved", note: "통장 입금 확인" }, () => {
                                  const next = demoCredit(data, row.member_id, `입금자 ${row.depositor_name} · 통장 입금 확인`, row.id, undefined, row.pv);
                                  const target = next.depositRequests?.find((entry) => entry.id === row.id);
                                  if (target) {
                                    target.status = "approved";
                                    target.admin_note = "통장 입금 확인";
                                    target.processed_by = userId;
                                    target.processed_at = new Date().toISOString();
                                  }
                                  return demoAudit(next, "입금 승인", `${row.depositor_name} · ${money(row.cash)}원`);
                                });
                              }}>확인</button>
                              <button className="button compact danger" disabled={busy} onClick={() =>
                                perform("deposit", { id: row.id, status: "rejected", note: "입금 내역 불일치" }, () => {
                                  const next = structuredClone(data);
                                  const target = next.depositRequests?.find((entry) => entry.id === row.id);
                                  if (target) {
                                    target.status = "rejected";
                                    target.admin_note = "입금 내역 불일치";
                                    target.processed_by = userId;
                                    target.processed_at = new Date().toISOString();
                                  }
                                  return demoAudit(next, "입금 반려", `${row.depositor_name} · ${money(row.cash)}원`);
                                })
                              }>반려</button>
                            </div>
                          ) : <span className="muted small">처리완료</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!allDeposits.length && <Empty text="회원 입금 신청 내역이 없습니다." />}
              </section>
              <div className="purchase-plans">
                {purchaseTiers.map((tier) => (
                  <section className="panel plan" key={tier.pv}>
                    <span className="soft-icon">
                      <Package />
                    </span>
                    <div>
                      <span className="eyebrow">
                        PRODUCT PURCHASE
                      </span>
                      <h2>
                        상품구매 {money(tier.pv)} PV
                      </h2>
                      <p>입금 확인 후 {money(tier.pv)} PV 충전</p>
                    </div>
                    <strong>
                      {money(tier.cash)}
                      <small>원</small>
                    </strong>
                    <span className="badge green">전체 회원</span>
                  </section>
                ))}
              </div>
              {
                <section className="panel credit-picker">
                  <div>
                    <h2>입금 확인 후 수동 충전</h2>
                    <p>
                      입금액에 해당하는 PV만 충전합니다. 회원이 앱에서 활력단 상품을 구매하면 수당과 한도가 발생합니다.
                    </p>
                  </div>
                  <select
                    aria-label="충전할 회원"
                    value=""
                    onChange={(e) => {
                      if (e.target.value) openCredit(e.target.value);
                    }}
                  >
                    <option value="">충전할 회원을 선택하세요</option>
                    {data.members
                      .filter(
                        (m) => m.role === "member" && m.status === "active",
                      )
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} · {m.member_code}
                        </option>
                      ))}
                  </select>
                </section>
              }
              <section className="panel credit-picker">
                <div>
                  <h2>보너스 한도 추가</h2>
                  <p>
                    회원의 남은 보너스 한도에 입력한 금액을 더합니다. PV와 입금액,
                    이미 지급된 보너스는 변경되지 않습니다.
                  </p>
                </div>
                <select
                  aria-label="보너스 한도를 추가할 회원"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) openBonusCap(e.target.value);
                  }}
                >
                  <option value="">한도를 추가할 회원을 선택하세요</option>
                  {data.members
                    .filter((m) => m.role === "member" && m.status === "active")
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} · {m.member_code}
                      </option>
                    ))}
                </select>
              </section>
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>보너스 한도 추가 기록</h2>
                    <p>관리자가 추가한 한도와 처리 메모를 확인할 수 있습니다.</p>
                  </div>
                </div>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>처리일</th>
                        <th>회원</th>
                        <th>추가 금액</th>
                        <th>메모</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(data.bonusCapCredits ?? []).slice((capPage - 1) * 10, capPage * 10).map((entry) => (
                        <tr key={entry.id}>
                          <td>{date(entry.created_at)}</td>
                          <td>{member(entry.member_id)?.name ?? "탈퇴 회원"} · {member(entry.member_id)?.member_code}</td>
                          <td>+{money(entry.amount)}원</td>
                          <td>{entry.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!data.bonusCapCredits?.length && <p className="empty">추가 기록이 없습니다.</p>}
                </div>
                <Pagination total={data.bonusCapCredits?.length ?? 0} page={capPage} setPage={setCapPage} />
              </section>
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>PV 충전 기록</h2>
                    <p>입금 확인과 PV 충전 기록을 보관합니다. 집계 초기화 전 기록도 유지됩니다.</p>
                  </div>
                </div>
                <TopupTable
                  rows={(data.topups ?? []).slice((page - 1) * 10, page * 10)}
                  members={data.members}
                />
                <Pagination
                  total={data.topups?.length ?? 0}
                  page={page}
                  setPage={setPage}
                />
              </section>
            </>
          )}
          {tab === "shipping" && (
            <section className="panel">
              <div className="table-toolbar">
                <div className="segmented">
                  {[
                    ["all", "전체 주문"],
                    ["pending", "미배송"],
                    ["delivered", "배송완료"],
                  ].map(([v, l]) => (
                    <button
                      key={v}
                      className={filter === v ? "selected" : ""}
                      onClick={() => {
                        setFilter(v);
                        setPage(1);
                      }}
                    >
                      {l}
                    </button>
                  ))}
                </div>
                <SearchBox
                  value={search}
                  onChange={(s) => {
                    setSearch(s);
                    setPage(1);
                  }}
                  placeholder="수령인 또는 회원번호 검색"
                />
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>수령인 / 구매일</th>
                      <th>상품</th>
                      <th>배송지</th>
                      <th>배송 상태</th>
                      <th>운송장</th>
                      <th>관리</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shipments.slice((page - 1) * 10, page * 10).map((p) => (
                      <tr key={p.id}>
                        <td>
                          <strong>{p.recipient}</strong>
                          <small className="table-sub">
                            {date(p.created_at)} · {p.phone}
                          </small>
                        </td>
                        <td>
                          {p.product_name ?? "활력단 15개"}
                          <small className="table-sub">
                            {p.payment_method === "pv"
                              ? "PV 구매"
                              : p.kind === "initial"
                                ? "최초 구매"
                                : "재구매"}
                          </small>
                        </td>
                        <td className="address-cell">{p.address}</td>
                        <td>
                          <Badge status={p.shipping_status} />
                          {p.shipping_forced && <small className="table-sub">관리자 강제 완료</small>}
                        </td>
                        <td>{p.tracking || "—"}</td>
                        {
                          <td>
                            <button
                              className="button compact"
                              onClick={() => setShipping(p)}
                            >
                              배송 처리
                            </button>
                          </td>
                        }
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!shipments.length && <Empty text="해당하는 주문이 없습니다." />}
              <Pagination
                total={shipments.length}
                page={page}
                setPage={setPage}
              />
            </section>
          )}
          {tab === "organization" && (
            <section
              className={`panel ${orgFullscreen ? "admin-org-fullscreen" : ""}`}
            >
              <div className="table-toolbar">
                <div className="admin-org-toolbar-left">
                  {orgFullscreen && (
                    <button
                      type="button"
                      className="button compact admin-org-back-btn"
                      onClick={() => setOrgFullscreen(false)}
                      title="원래 화면으로 복귀 (Esc)"
                    >
                      <ArrowLeft size={16} />
                      되돌아가기
                    </button>
                  )}
                  <div className="segmented">
                    <button
                      className={orgMode === "sponsor" ? "selected" : ""}
                      onClick={() => setOrgMode("sponsor")}
                    >
                      후원 배치도
                    </button>
                    <button
                      className={orgMode === "referral" ? "selected" : ""}
                      onClick={() => setOrgMode("referral")}
                    >
                      추천 관계도
                    </button>
                  </div>
                </div>
                <div className="org-toolbar-controls">
                  <select
                    aria-label="조직도 표시 단계"
                    value={orgDepth}
                    onChange={(e) => setOrgDepth(Number(e.target.value))}
                  >
                    {orgDepthOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <div className="zoom-controls" aria-label="조직도 확대 축소">
                    <button className="button compact" onClick={() => setOrgZoomStep(-0.1)}>
                      축소
                    </button>
                    <button
                      className="button compact"
                      onClick={() => {
                        setOrgZoom(1);
                        setOrgPan({ x: 0, y: 0 });
                      }}
                      title="100%로 초기화"
                    >
                      {Math.round(orgZoom * 100)}%
                    </button>
                    <button className="button compact" onClick={() => setOrgZoomStep(0.1)}>
                      확대
                    </button>
                  </div>
                  <div className="org-root-picker">
                    <input
                      aria-label="조직도 기준 회원 검색"
                      value={orgRootQuery}
                      onChange={(e) => setOrgRootQuery(e.target.value)}
                      placeholder="이름 또는 아이디 검색"
                    />
                    <select
                      aria-label="조직도 기준 회원"
                      value={orgRootSelectionVisible ? networkRoot : ""}
                      onChange={(e) => {
                        if (!e.target.value) return;
                        setOrgRoot(e.target.value);
                      }}
                    >
                      {!orgRootSelectionVisible && (
                        <option value="" disabled>
                          검색 결과에서 선택
                        </option>
                      )}
                      {orgRootOptions.map((m) => (
                        <option value={m.id} key={m.id}>
                          {m.name} · {m.username ?? m.member_code}
                        </option>
                      ))}
                      {orgRootOptions.length === 0 && (
                        <option value="" disabled>
                          검색 결과 없음
                        </option>
                      )}
                    </select>
                  </div>
                  <button
                    type="button"
                    className="button compact admin-org-fullscreen-toggle"
                    onClick={() => setOrgFullscreen((v) => !v)}
                    title={
                      orgFullscreen
                        ? "원래 화면으로 복귀 (Esc)"
                        : "조직도 전체화면으로 보기"
                    }
                  >
                    {orgFullscreen ? (
                      <>
                        <Minimize2 size={15} />
                        원래대로
                      </>
                    ) : (
                      <>
                        <Maximize2 size={15} />
                        전체화면
                      </>
                    )}
                  </button>
                </div>
              </div>
              <div
                ref={orgCanvasRef}
                className={`tree-canvas ${orgSpacePressed ? "space-pan-ready" : ""} ${orgPanning ? "is-panning" : ""}`}
                onPointerDown={beginOrgPan}
                onPointerMove={moveOrgPan}
                onPointerUp={endOrgPan}
                onPointerCancel={endOrgPan}
              >
                {!networkRoot && (
                  <p className="empty">등록된 회원이 없습니다.</p>
                )}
                <div
                  ref={orgScaleRef}
                  className="tree-scale"
                  style={{ transform: `translate(${orgPan.x}px, ${orgPan.y}px) scale(${orgZoom})` }}
                >
                  <TreeNode
                    id={networkRoot}
                    members={businessMembers}
                    salesPv={memberSalesPv}
                    mode={orgMode}
                    depth={0}
                    maxDepth={orgDepth}
                  />
                </div>
              </div>
              <div className="panel-footer">
                {orgMode === "sponsor"
                  ? "좌·우 배치는 추천인과 별도로 관리됩니다."
                  : "추천 관계를 기준으로 표시합니다. 후원 배치와 다를 수 있습니다."}{" "}
                · 휴대폰에서는 손가락으로 밀어 이동할 수 있습니다. PC에서는 스페이스바를 누른 채 드래그하고, Ctrl+휠로 확대·축소할 수 있습니다.
              </div>
            </section>
          )}
          {tab === "principalRepayments" && (
            <>
              <div className="stat-grid three">
                <Stat label="원금상환 발생액" value={money(principalRepayments.reduce((sum, row) => sum + row.gross, 0))}
                  unit="원" icon={<CreditCard size={20} />} foot="구매 PV의 일별 2%" />
                <Stat label="실제 지급액" value={money(principalRepayments.reduce((sum, row) => sum + row.paid, 0))}
                  unit="원" icon={<Wallet size={20} />} foot="총수당 한도에 포함" />
                <Stat label="소멸액" value={money(principalRepayments.reduce((sum, row) => sum + row.expired, 0))}
                  unit="원" icon={<ShieldCheck size={20} />} foot="한도 초과 또는 회원 정지" />
              </div>
              <p className="muted small">기능 적용 후 가입한 회원의 PV 상품구매부터 기록됩니다. 구매 다음 날 첫 원금상환이 지급됩니다.</p>
              <section className="panel">
                <div className="table-toolbar">
                  <h2>원금상환 내역</h2>
                  <select aria-label="원금상환 회원" value={search} onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(1);
                  }}>
                    <option value="">전체 회원</option>
                    {businessMembers.map((m) => <option key={m.id} value={m.id}>{m.name} · {m.member_code}</option>)}
                  </select>
                </div>
                <div className="table-scroll">
                  <table>
                    <thead><tr><th>지급일</th><th>회원</th><th>종류</th><th>발생액</th><th>지급액</th><th>소멸액 / 사유</th></tr></thead>
                    <tbody>
                      {principalRepayments.slice((page - 1) * 10, page * 10).map((row) => (
                        <tr key={row.id}>
                          <td>{principalRepaymentDay(row) ?? date(row.created_at)}</td>
                          <td>{member(row.member_id)?.name ?? "회원"}</td>
                          <td>{bonusLabel(row)}</td>
                          <td>{money(row.gross)}원</td>
                          <td className="amount-positive">{money(row.paid)}원</td>
                          <td>{money(row.expired)}원<small className="table-sub">{row.reason}</small></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!principalRepayments.length && <Empty text="아직 원금상환 내역이 없습니다." />}
                <Pagination total={principalRepayments.length} page={page} setPage={setPage} />
              </section>
            </>
          )}
          {tab === "bonuses" && (
            <>
              <div className="stat-grid three">
                <Stat
                  label="총 발생액"
                  value={money(reportBonuses.reduce((a, b) => a + b.gross, 0))}
                  unit="원"
                  icon={<CreditCard size={20} />}
                  foot="지급액 + 소멸액"
                />
                <Stat
                  label="실제 지급액"
                  value={money(paid)}
                  unit="원"
                  icon={<Wallet size={20} />}
                  foot="센터·센터소개는 한도 차감 없이 지급"
                />
                <Stat
                  label="소멸액"
                  value={money(reportBonuses.reduce((a, b) => a + b.expired, 0))}
                  unit="원"
                  icon={<ShieldCheck size={20} />}
                  foot="재구매해도 소급 지급하지 않습니다"
                />
              </div>
              {data.bonusReportFrom && (
                <p className="muted small">보너스 합계는 집계 초기화 이후 기준입니다. 이 페이지의 보너스 내역에는 이전 기록도 남아 있습니다.</p>
              )}
              <section className="panel padded">
                <h2>출금 신청</h2>
                <p>승인대기 {pendingWithdrawals.length}건 · 출금 관리 메뉴에서 처리할 수 있습니다.</p>
                <button className="button compact" onClick={() => selectTab("withdrawals")}>
                  출금 관리로 이동
                </button>
              </section>
              <section className="panel padded">
                <h2>센터장추천미지급</h2>
                <p>
                  누적{" "}
                  {money(
                    (data.centerUnpaid ?? []).reduce(
                      (sum, row) => sum + row.amount,
                      0,
                    ),
                  )}
                  원 · 센터장 추천인이 없어 지급하지 않은 센터소개 보너스입니다. 실제
                  지급액·소멸액에 포함되지 않습니다.
                </p>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>매출일</th>
                        <th>센터</th>
                        <th>센터장</th>
                        <th>매출 PV</th>
                        <th>미지급액</th>
                        <th>사유</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(data.centerUnpaid ?? []).map((row) => (
                        <tr key={row.id}>
                          <td>{row.day}</td>
                          <td>{row.center_name}</td>
                          <td>{member(row.owner_id)?.name ?? "센터장"}</td>
                          <td>{money(row.sales_pv)} PV</td>
                          <td>{money(row.amount)}원</td>
                          <td>{row.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!data.centerUnpaid?.length && (
                  <Empty text="센터장추천미지급 내역이 없습니다." />
                )}
              </section>
              <section className="panel">
                <div className="table-toolbar">
                  <h2>보너스 원장</h2>
                  <select
                    aria-label="보너스 회원"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="">전체 회원</option>
                    {businessMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} · {m.member_code}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="보너스 종류"
                    value={filter}
                    onChange={(e) => {
                      setFilter(e.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="all">전체 보너스</option>
                    {Object.entries(bonusNames).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>발생일</th>
                        <th>회원</th>
                        <th>종류</th>
                        <th>발생액</th>
                        <th>지급액</th>
                        <th>소멸액 / 사유</th>
                      </tr>
                    </thead>
                    <tbody>
                      {allBonuses.slice((page - 1) * 10, page * 10).map((b) => (
                        <tr key={b.id}>
                          <td>{date(b.created_at)}</td>
                          <td>{member(b.member_id)?.name ?? "회원"}</td>
                          <td>{bonusLabel(b)}</td>
                          <td>{money(b.gross)}원</td>
                          <td className="amount-positive">{money(b.paid)}원</td>
                          <td>
                            {money(b.expired)}원
                            <small className="table-sub">{b.reason}</small>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!allBonuses.length && (
                  <Empty text="해당하는 보너스가 없습니다." />
                )}
                <Pagination
                  total={allBonuses.length}
                  page={page}
                  setPage={setPage}
                />
              </section>
            </>
          )}
          {tab === "withdrawals" && (
            <>
              <section className="panel padded">
                <div className="table-toolbar">
                  <h2>출금 신청 관리</h2>
                  <span>승인대기 {pendingWithdrawals.length}건</span>
                </div>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>신청일</th>
                        <th>회원</th>
                        <th>금액</th>
                        <th>계좌</th>
                        <th>상태</th>
                        <th>메모</th>
                        <th>관리</th>
                      </tr>
                    </thead>
                    <tbody>
                      {allWithdrawals.map((row) => (
                        <tr key={row.id}>
                          <td>{date(row.created_at)}</td>
                          <td>{member(row.member_id)?.name ?? "회원"}</td>
                          <td>{money(row.amount)}원</td>
                          <td>
                            {row.bank_name} · {row.account_number}
                            <small className="table-sub">{row.account_holder}</small>
                          </td>
                          <td>
                            {row.status === "pending"
                              ? "승인대기"
                              : row.status === "approved"
                                ? "승인완료"
                                : "반려"}
                          </td>
                          <td>
                            {row.note || "-"}
                            {row.admin_note && (
                              <small className="table-sub">관리자: {row.admin_note}</small>
                            )}
                          </td>
                          <td>
                            {row.status === "pending" ? (
                              <div className="action-pair">
                                <button
                                  className="button compact"
                                  disabled={busy}
                                  onClick={() =>
                                    perform(
                                      "withdrawal",
                                      { id: row.id, status: "approved", note: "" },
                                      () => {
                                        const next = structuredClone(data);
                                        const target = next.withdrawals?.find((w) => w.id === row.id);
                                        if (target) {
                                          target.status = "approved";
                                          target.processed_at = new Date().toISOString();
                                          target.processed_by = userId;
                                        }
                                        return demoAudit(next, "출금 승인", `${member(row.member_id)?.name ?? "회원"} · ${money(row.amount)}원`);
                                      },
                                    )
                                  }
                                >
                                  승인
                                </button>
                                <button
                                  className="button compact danger"
                                  disabled={busy}
                                  onClick={() =>
                                    perform(
                                      "withdrawal",
                                      { id: row.id, status: "rejected", note: "관리자 반려" },
                                      () => {
                                        const next = structuredClone(data);
                                        const target = next.withdrawals?.find((w) => w.id === row.id);
                                        if (target) {
                                          target.status = "rejected";
                                          target.admin_note = "관리자 반려";
                                          target.processed_at = new Date().toISOString();
                                          target.processed_by = userId;
                                        }
                                        return demoAudit(next, "출금 반려", `${member(row.member_id)?.name ?? "회원"} · ${money(row.amount)}원`);
                                      },
                                    )
                                  }
                                >
                                  반려
                                </button>
                              </div>
                            ) : (
                              <span className="muted small">처리완료</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!allWithdrawals.length && <Empty text="출금 신청 내역이 없습니다." />}
              </section>
              <section className="panel padded">
                <div className="table-toolbar"><h2>회원 간 이체 내역</h2><span>{allTransfers.length}건</span></div>
                <div className="table-scroll">
                  <table>
                    <thead><tr><th>전송일</th><th>보낸 회원</th><th>받은 회원</th><th>종류</th><th>금액·수량</th></tr></thead>
                    <tbody>{allTransfers.map((row) => (
                      <tr key={row.id}>
                        <td>{date(row.created_at)}</td>
                        <td>{row.sender_name} · {row.sender_username}</td>
                        <td>{row.recipient_name} · {row.recipient_username}</td>
                        <td>{row.asset === "bonus" ? "보너스" : row.asset === "pv" ? "PV" : row.asset === "lucky_bag" ? "복주머니" : "보물상자"}</td>
                        <td>{money(row.amount)}{row.asset === "bonus" ? "원" : row.asset === "pv" ? " PV" : "개"}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
                {!allTransfers.length && <Empty text="회원 간 이체 내역이 없습니다." />}
              </section>
              <section className="panel padded">
                <div className="table-toolbar"><h2>원화·PV 스왑 내역</h2><span>{allSwaps.length}건</span></div>
                <div className="table-scroll">
                  <table>
                    <thead><tr><th>전환일</th><th>회원</th><th>방향</th><th>전환 금액</th><th>수수료</th></tr></thead>
                    <tbody>{allSwaps.map((row) => (
                      <tr key={row.id}>
                        <td>{date(row.created_at)}</td>
                        <td>{member(row.member_id)?.name ?? "회원"} · {member(row.member_id)?.member_code}</td>
                        <td>{row.direction === "bonus_to_pv" ? "원화 → PV" : "PV → 원화"}</td>
                        <td>{money(row.amount)} {row.direction === "bonus_to_pv" ? "PV" : "원"}</td>
                        <td>0원</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
                {!allSwaps.length && <Empty text="전환 내역이 없습니다." />}
              </section>
            </>
          )}
          {tab === "centers" && (
            <AdminCenters
              data={data}
              busy={busy}
              onEditMember={setEdit}
              onSave={async (id, name, owner) =>
                perform(
                  id ? "update-center" : "center",
                  { id, name, owner },
                  () => {
                    const next = structuredClone(data);
                    if (
                      next.centers.some((c) => c.name === name && c.id !== id)
                    )
                      throw new Error("이미 존재하는 센터명입니다.");
                    if (id) {
                      const c = next.centers.find((c) => c.id === id);
                      if (!c) throw new Error("센터를 찾을 수 없습니다.");
                      c.name = name;
                      c.owner_id = owner;
                    } else
                      next.centers.push({
                        id: crypto.randomUUID(),
                        name,
                        owner_id: owner,
                      });
                    return demoAudit(
                      next,
                      id ? "센터 수정" : "센터 생성",
                      name,
                    );
                  },
                )
              }
              onDelete={async (id) =>
                perform("delete-center", { id }, () => {
                  const next = structuredClone(data);
                  const center = next.centers.find((c) => c.id === id);
                  if (!center) throw new Error("센터를 찾을 수 없습니다.");
                  if (next.members.some((m) => m.center_id === id))
                    throw new Error("소속 회원이 있는 센터는 삭제할 수 없습니다.");
                  next.centers = next.centers.filter((c) => c.id !== id);
                  next.centerStats = next.centerStats?.filter(
                    (s) => s.center_id !== id,
                  );
                  return demoAudit(next, "센터 삭제", center.name);
                })
              }
            />
          )}
          {tab === "settings" && (
            <>
              <div className="overview-grid">
                <section className="panel padded">
                  <h2>확정된 보상 기준</h2>
                  <dl className="rules">
                    <div>
                      <dt>상품구매</dt>
                      <dd>110만·220만·330만·550만원 입금 → 100만·200만·300만·500만 PV 충전</dd>
                    </div>
                    <div>
                      <dt>신규 회원 한도</dt>
                      <dd>구매 기준금액의 200% · 활성 구매 회원 1명 직추천 시 기존 구매분까지 250%</dd>
                    </div>
                    <div>
                      <dt>기존 회원 한도</dt>
                      <dd>기존 회원의 구매당 150만원 한도 유지</dd>
                    </div>
                    <div>
                      <dt>추천수당</dt>
                      <dd>최초 구매 PV의 10% · 직접 추천인 1대만 지급</dd>
                    </div>
                    <div>
                      <dt>후원수당</dt>
                      <dd>재구매 PV의 1%씩 · 상위 최대 10대</dd>
                    </div>
                    <div>
                      <dt>센터 등급</dt>
                      <dd>당일 소속 회원 구매 PV의 4% · 한도 제외</dd>
                    </div>
                    <div>
                      <dt>센터소개 보너스</dt>
                      <dd>
                        센터장의 직접 추천인에게 당일 센터 매출 PV의 1% · 한도
                        제외. 추천인이 없으면 센터장추천미지급 누적
                      </dd>
                    </div>
                    <div>
                      <dt>한도 초과</dt>
                      <dd>초과분 소멸 · 적립/이월 없음</dd>
                    </div>
                  </dl>
                  <p className="notice">
                    원장의 지급액은 보너스 적립 기록입니다. 은행 계좌로 자동
                    송금하는 기능은 포함하지 않습니다.
                  </p>
                </section>
                <section className="panel padded">
                  <h2>월간 직급·일일 센터·원금상환 정산</h2>
                  <p className="muted">
                    센터 매출 PV의 4%는 센터장, 1%는 센터장의 직접 추천인에게
                    지급합니다. 월간 상품구매 PV의 10%를 직급별 4:3:1:1:1로
                    나누고, 상위 직급도 하위 직급 몫을 함께 공유합니다. 월간 직급수당은
                    월말 이후 정산합니다. 신규 가입자의 상품구매 PV는 구매 다음 날부터
                    매일 2%씩 최대 50회 원금상환으로 발생하며 총수당 한도에 포함됩니다.
                    한국 시간 기준 마감된 날짜만 처리할 수 있습니다.
                  </p>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      if (demo) {
                        await perform("close", { day: f.get("day") }, () =>
                          demoCloseCenters(data, String(f.get("day"))),
                        );
                        return;
                      }
                      await perform("close", { day: f.get("day") }, () => data);
                    }}
                  >
                    <label>
                      정산일
                      <input
                        type="date"
                        name="day"
                        required
                        max={new Date(Date.now() - 86400000).toLocaleDateString(
                          "en-CA",
                          { timeZone: "Asia/Seoul" },
                        )}
                      />
                    </label>
                    <button className="button primary" disabled={busy || demo}>
                      선택일 정산 실행
                    </button>
                  </form>
                  <p className="muted small">
                    자동 마감은 Supabase의 예약 작업 설치 후 매일 00:01에
                    실행됩니다. 이미 정산한 날짜는 중복 지급하지 않습니다.
                  </p>
                </section>
              </div>
              <section className="panel">
                <div className="panel-heading">
                  <h2>관리자 작업 기록</h2>
                </div>
                {data.audits.slice(0, 20).map((a) => (
                  <div className="task-row" key={a.id}>
                    <span className="soft-icon">
                      <ShieldCheck size={18} />
                    </span>
                    <div>
                      <strong>{a.action}</strong>
                      <p>{a.detail}</p>
                    </div>
                    <small className="muted">{date(a.created_at)}</small>
                  </div>
                ))}
                {!data.audits.length && (
                  <Empty text="충전과 변경 이력이 여기에 기록됩니다." />
                )}
              </section>
            </>
          )}
          <footer className="footer">
            <span>© 2026 활력 파트너스</span>
            <span>건강한 연결, 함께하는 성장</span>
          </footer>
        </main>
      </div>
      {toast && (
        <div className="toast" role="status">
          <Check size={18} />
          {toast}
          <button aria-label="알림 닫기" onClick={() => setToast("")}>
            <X size={16} />
          </button>
        </div>
      )}
      {bonusCapMember && (
        <Modal
          title="보너스 한도 추가"
          subtitle={`${bonusCapMember.name} · ${bonusCapMember.member_code}`}
          close={() => {
            if (!busy) setBonusCapId(null);
          }}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const amount = Number(f.get("amount"));
              const note = String(f.get("note") ?? "");
              if (
                await perform(
                  "bonus-cap-credit",
                  { member: bonusCapMember.id, request: bonusCapRequestId.current, amount, note },
                  () => demoCreditBonusCap(data, bonusCapMember.id, bonusCapRequestId.current, amount, note),
                )
              ) {
                setCapPage(1);
                setBonusCapId(null);
              }
            }}
          >
            <label>
              추가할 보너스 한도 (원)
              <input
                name="amount"
                type="number"
                min={1}
                max={1000000000000}
                step={1}
                inputMode="numeric"
                value={bonusCapAmount}
                onChange={(e) => setBonusCapAmount(e.target.value)}
                required
                placeholder="추가할 금액 입력"
              />
            </label>
            <div className="order-summary">
              <span>추가 후 남은 보너스 한도</span>
              <strong>
                {money(bonusCapMember.bonus_limit - bonusCapMember.bonus_paid + bonusCapValue)}원
              </strong>
              <dl>
                <div>
                  <dt>현재 남은 한도</dt>
                  <dd>{money(bonusCapMember.bonus_limit - bonusCapMember.bonus_paid)}원</dd>
                </div>
                <div>
                  <dt>추가 금액</dt>
                  <dd>+{money(bonusCapValue)}원</dd>
                </div>
              </dl>
            </div>
            {bonusCapMember.membership_tier === "vip" &&
              <p className="muted small">이 금액은 일반 회원 한도에 추가됩니다. VIP 체크 중에는 별도로 설정한 VIP 총수당 한도가 적용됩니다.</p>}
            <label>
              처리 메모
              <input name="note" required maxLength={500} placeholder="예: 리더 보너스 한도 추가" />
            </label>
            <p className="muted small">PV·입금액·이미 지급된 보너스는 변경되지 않습니다.</p>
            <button className="button primary wide" disabled={busy}>
              {busy ? "처리 중…" : "보너스 한도 추가 확정"}
            </button>
          </form>
        </Modal>
      )}
      {creditMember && (
        <Modal
          title="입금 확인 · 수동 충전"
          subtitle={`${creditMember.name} · ${creditMember.member_code}`}
          close={() => {
            if (!busy) setCreditId(null);
          }}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const note = String(f.get("note"));
              if (
                await perform(
                  "credit",
                  { member: creditMember.id, request: requestId.current, note, tier: creditTierPv },
                  () =>
                    demoCredit(data, creditMember.id, note, requestId.current, undefined, creditTierPv),
                )
              )
                setCreditId(null);
            }}
          >
            <label>
              상품구매 금액
              <select value={creditTierPv} onChange={(e) => setCreditTierPv(Number(e.target.value))}>
                {purchaseTiers.map((tier) => <option key={tier.pv} value={tier.pv}>{money(tier.cash)}원 → {money(tier.pv)} PV</option>)}
              </select>
            </label>
            <div className="order-summary">
              <span>
                상품구매 PV 충전
              </span>
              <strong>{money(creditTerms.cash)}원</strong>
              <dl>
                <div>
                  <dt>충전 PV</dt>
                  <dd>+{money(creditTerms.pv)} PV</dd>
                </div>
                <div>
                  <dt>추가 보너스 한도</dt>
                  <dd>{creditMember.reward_plan === "tier_2026"
                    ? `충전 시 추가 없음 · 상품구매 시 ${money(creditTerms.pv * (creditMember.referral_cap_unlocked ? 2.5 : 2))}원`
                    : "충전 시 추가 없음 · 상품 구매 시 150만원"}</dd>
                </div>
              </dl>
            </div>
            <label>
              입금 확인 메모
              <input
                name="note"
                required
                maxLength={500}
                placeholder="예: 9/10 김민준 입금 확인"
              />
            </label>
            <div className="delivery-preview">
              <strong>상품 배송지</strong>
              <p>
                ({creditMember.postcode}) {creditMember.address}{" "}
                {creditMember.address_detail}
              </p>
              <span>{creditMember.phone}</span>
            </div>
            <label className="checkbox-label">
              <input type="checkbox" required />
              현금 {money(creditTerms.cash)}원 입금을 확인했습니다.
            </label>
            <button className="button primary wide" disabled={busy}>
              {busy ? "충전 중…" : "PV 충전 확정"}
            </button>
          </form>
        </Modal>
      )}
      {shipping && (
        <Modal
          title="배송 상태 변경"
          subtitle={`${shipping.recipient} · ${shipping.product_name ?? "활력단 15개"}`}
          close={() => {
            if (!busy) setShipping(null);
          }}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const status = String(
                f.get("status"),
              ) as Purchase["shipping_status"];
              const tracking = String(f.get("tracking"));
              const forceCompletion = status === "delivered" &&
                shipping.shipping_status === "pending" &&
                missingDeliveryAddress(shipping.address);
              if (forceCompletion && !window.confirm("배송지 없이 배송완료로 처리하시겠습니까? 관리자 강제 처리 기록이 남습니다.")) return;
              if (
                await perform(
                  forceCompletion ? "shipping-force" : "shipping",
                  forceCompletion
                    ? { purchase: shipping.id, tracking }
                    : { purchase: shipping.id, status, tracking },
                  () => {
                    const next = structuredClone(data);
                    const p = next.purchases.find((p) => p.id === shipping.id)!;
                    p.shipping_status = status;
                    if (forceCompletion) p.shipping_forced = true;
                    else if (status === "pending") p.shipping_forced = false;
                    p.tracking = tracking;
                    return demoAudit(
                      next,
                      forceCompletion ? "배송 강제 완료" : "배송 수정",
                      `${shipping.recipient} · ${forceCompletion ? "배송완료 강제 처리" : status === "delivered" ? "배송완료" : "미배송"}`,
                    );
                  },
                )
              )
                setShipping(null);
            }}
          >
            <div className="delivery-preview">
              <strong>
                {shipping.recipient} · {shipping.phone}
              </strong>
              <p>{shipping.address}</p>
            </div>
            {missingDeliveryAddress(shipping.address) &&
              <p className="muted">배송지 미등록 주문입니다. 배송완료를 선택해 저장하면 관리자 강제 처리로 기록됩니다.</p>}
            {shipping.shipping_forced && <p className="muted">이 주문은 관리자가 강제로 배송완료 처리했습니다.</p>}
            <label>
              배송 상태
              <select name="status" defaultValue={shipping.shipping_status}>
                <option value="pending">미배송</option>
                <option value="delivered">배송완료</option>
              </select>
            </label>
            <label>
              택배사 / 운송장 번호 (선택)
              <input
                name="tracking"
                defaultValue={shipping.tracking}
                maxLength={100}
                placeholder="예: CJ대한통운 1234567890"
              />
            </label>
            <button className="button primary wide" disabled={busy}>
              {busy ? "저장 중…" : "배송 상태 저장"}
            </button>
          </form>
        </Modal>
      )}
      {edit && (
        <Modal
          title="회원 정보 수정"
          subtitle={edit.member_code}
          close={() => {
            if (!busy) setEdit(null);
          }}
        >
          {edit.role === "member" && <form className="member-tier-control" onSubmit={async (event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const enabled = form.has("vip_enabled");
            const limit = Number(form.get("vip_bonus_limit"));
            if (!Number.isSafeInteger(limit) || limit < 0 || limit > 1000000000000 || (enabled && limit === 0)) {
              setToast("VIP 수당 한도를 확인하세요. VIP 체크 시 1원 이상 입력하세요.");
              return;
            }
            if (limit < (edit.vip_bonus_paid ?? 0) || (enabled && limit < editTotalPaid)) {
              setToast("이미 지급된 수당보다 VIP 한도를 낮출 수 없습니다.");
              return;
            }
            if (await perform("member-vip", { member: edit.id, enabled, limit }, () => {
              const next = structuredClone(data);
              next.members = next.members.map((m) => m.id === edit.id
                ? { ...m, membership_tier: enabled ? "vip" : "regular", vip_bonus_limit: limit } : m);
              return demoAudit(next, "회원 VIP 수당 자격 변경", `${edit.member_code} · VIP ${enabled ? "설정" : "해제"} · 한도 ${limit}원`);
            })) setEdit({ ...edit, membership_tier: enabled ? "vip" : "regular", vip_bonus_limit: limit });
          }}>
            <label className="member-tier-checkbox">
              <input type="checkbox" name="vip_enabled" defaultChecked={edit.membership_tier === "vip"} disabled={busy} />
              <span><strong>VIP 회원</strong><small>본인 구매 없이도 수당을 받을 수 있는 자격</small></span>
            </label>
            <label>VIP 수당 총한도 (원)
              <input name="vip_bonus_limit" type="number" min={0} max={1000000000000} step={1} required disabled={busy}
                defaultValue={edit.vip_bonus_limit ?? 0} />
            </label>
            <small>누적 지급 수당 {money(editTotalPaid)}원 · VIP 한도는 이를 포함한 총수당 한도입니다.</small>
            <button className="button compact" disabled={busy}>{busy ? "저장 중…" : "VIP 설정 저장"}</button>
          </form>}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const payload = {
                ...edit,
                name: String(f.get("name")),
                phone: String(f.get("phone")),
                postcode: String(f.get("postcode")),
                address: String(f.get("address")),
                address_detail: String(f.get("address_detail")),
                bank_name: String(f.get("bank_name") ?? ""),
                account_number: String(f.get("account_number") ?? "").replace(
                  /[- ]/g,
                  "",
                ),
                account_holder: String(f.get("account_holder") ?? ""),
                password: String(f.get("password") ?? ""),
                status: String(f.get("status")) as Member["status"],
                referrer_id: String(f.get("referrer_id") || "") || null,
                sponsor_id: String(f.get("sponsor_id") || "") || null,
                position: (String(f.get("position") || "") ||
                  null) as Member["position"],
                center_id: String(f.get("center_id") || "") || null,
                lucky_bag_count: Number(f.get("lucky_bag_count")),
                treasure_box_count: Number(f.get("treasure_box_count")),
              };
              if (
                await perform("member", payload, () => {
                  if (payload.id === userId && payload.status !== "active")
                    throw new Error("자신의 계정을 정지할 수 없습니다.");
                  if (Boolean(payload.sponsor_id) !== Boolean(payload.position))
                    throw new Error("후원인과 좌·우 위치를 함께 선택하세요.");
                  if (
                    data.members.some(
                      (m) =>
                        m.id !== payload.id &&
                        m.sponsor_id &&
                        m.sponsor_id === payload.sponsor_id &&
                        m.position === payload.position,
                    )
                  )
                    throw new Error("이미 사용 중인 후원 자리입니다.");
                  for (const key of ["referrer_id", "sponsor_id"] as const) {
                    let id = payload[key];
                    const visited = new Set<string>();
                    while (id) {
                      if (id === payload.id || visited.has(id))
                        throw new Error("순환 관계는 등록할 수 없습니다.");
                      visited.add(id);
                      id = member(id)?.[key] ?? null;
                    }
                  }
                  const next = structuredClone(data);
                  next.members = next.members.map((m) =>
                    m.id === edit.id ? payload : m,
                  );
                  fillPendingPurchaseAddresses(next, edit.id);
                  return demoAudit(next, "회원 수정", edit.member_code);
                })
              )
                setEdit(null);
            }}
          >
            <p>
              로그인 아이디:{" "}
              <strong>{edit.username ?? edit.member_code.toLowerCase()}</strong>
            </p>
            <label>
              비밀번호 변경 (선택)
              <input
                name="password"
                type="password"
                minLength={6}
                maxLength={128}
                placeholder="변경 시 6자 이상 입력"
                autoComplete="new-password"
              />
            </label>
            <div className="form-grid">
              <label>
                이름
                <input
                  name="name"
                  defaultValue={edit.name}
                  required
                  maxLength={80}
                />
              </label>
              <label>
                연락처
                <input
                  name="phone"
                  defaultValue={edit.phone}
                  required
                  pattern="[0-9+\- ]{9,20}"
                />
              </label>
            </div>
            <label>
              우편번호 (선택)
              <input
                name="postcode"
                defaultValue={edit.postcode}
                pattern="[0-9]{5}"
                maxLength={5}
              />
            </label>
            <label>
              기본 주소 (선택)
              <input
                name="address"
                defaultValue={edit.address}
                maxLength={200}
              />
            </label>
            <label>
              상세 주소 (선택)
              <input
                name="address_detail"
                defaultValue={edit.address_detail}
                maxLength={200}
              />
            </label>
            <h3>계좌 정보</h3>
            <BankFields member={edit} required={false} />
            <label>
              회원 상태
              <select name="status" defaultValue={edit.status}>
                <option value="active">정상</option>
                <option value="suspended">이용 정지</option>
              </select>
            </label>
            <fieldset>
              <legend>추천 · 후원 관계</legend>
              <p className="muted small">
                구매 이력과 관계없이 관리자가 수정할 수 있습니다. 하위 회원은
                현재 회원을 따라 이동하며, 기존 보너스 기록은 유지됩니다.
              </p>
              {(["referrer_id", "sponsor_id"] as const).map((key) => (
                <label key={key}>
                  {key === "referrer_id" ? "추천인" : "후원 배치 상위 회원"}
                  <select name={key} defaultValue={edit[key] ?? ""}>
                    <option value="">미배정</option>
                    {data.members
                      .filter((m) => m.role === "member" && m.id !== edit.id)
                      .map((m) => (
                        <option value={m.id} key={m.id}>
                          {m.name} · {m.member_code}
                        </option>
                      ))}
                  </select>
                </label>
              ))}
              <label>
                후원 위치
                <select name="position" defaultValue={edit.position ?? ""}>
                  <option value="">미배정</option>
                  <option value="L">좌측</option>
                  <option value="R">우측</option>
                </select>
              </label>
            </fieldset>
            <label>
              소속 센터
              <select name="center_id" defaultValue={edit.center_id ?? ""}>
                <option value="">미배정</option>
                {data.centers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="form-grid">
              <label>
                복주머니 개수
                <input
                  name="lucky_bag_count"
                  type="number"
                  min={0}
                  max={1000000000}
                  step={1}
                  required
                  defaultValue={edit.lucky_bag_count ?? 0}
                />
              </label>
              <label>
                보물상자 개수
                <input
                  name="treasure_box_count"
                  type="number"
                  min={0}
                  max={1000000000}
                  step={1}
                  required
                  defaultValue={edit.treasure_box_count ?? 0}
                />
              </label>
            </div>
            <button className="button primary wide" disabled={busy}>
              {busy ? "저장 중…" : "회원 정보 저장"}
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  unit,
  icon,
  foot,
  accent = false,
}: {
  label: string;
  value: string;
  unit: string;
  icon: React.ReactNode;
  foot: string;
  accent?: boolean;
}) {
  return (
    <section className={`stat-card ${accent ? "accent" : ""}`}>
      <div className="stat-top">
        <span>{label}</span>
        <span className="stat-icon">{icon}</span>
      </div>
      <div className="stat-value">
        {value}
        <small>{unit}</small>
      </div>
      <p>{foot}</p>
    </section>
  );
}
function Person({ member }: { member: Member }) {
  const username = member.username ?? member.member_code.toLowerCase();
  return (
    <div className="person">
      <span className="avatar small-avatar">{username.slice(0, 1).toUpperCase()}</span>
      <div>
        <strong>{username}</strong>
        <small>{member.member_code}</small>
      </div>
    </div>
  );
}
function Badge({ status }: { status: string }) {
  return (
    <span className={`badge ${status === "delivered" ? "green" : "amber"}`}>
      <span />
      {status === "delivered" ? "배송완료" : "미배송"}
    </span>
  );
}
function PurchaseTable({
  rows,
  members,
}: {
  rows: Purchase[];
  members: Member[];
}) {
  return (
    <>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>회원</th>
              <th>구매 구분</th>
              <th>구매 금액</th>
              <th>충전 PV</th>
              <th>배송 상태</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td>
                  <strong>{p.recipient}</strong>
                  <small className="table-sub">
                    {members.find((m) => m.id === p.member_id)?.member_code} ·{" "}
                    {date(p.created_at)}
                  </small>
                </td>
                <td>
                  <span
                    className={`type-badge ${p.kind === "repeat" ? "repeat" : ""}`}
                  >
                    {p.payment_method === "pv"
                      ? "PV 구매"
                      : p.kind === "initial"
                        ? "최초 구매"
                        : "재구매"}
                  </span>
                </td>
                <td>{money(p.cash)}원</td>
                <td>
                  {p.payment_method === "pv"
                    ? `−${money(p.pv_spent ?? 0)}`
                    : money(p.pv)}{" "}
                  <small>PV</small>
                </td>
                <td>
                  <Badge status={p.shipping_status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <Empty text="아직 구매 내역이 없습니다." />}
    </>
  );
}
function Empty({ text }: { text: string }) {
  return (
    <div className="empty">
      <Package size={27} />
      <p>{text}</p>
    </div>
  );
}
function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (s: string) => void;
  placeholder: string;
}) {
  return (
    <div className="search">
      <Search size={17} />
      <input
        aria-label={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </div>
  );
}
function Pagination({
  total,
  page,
  setPage,
  pageSize = DEFAULT_PAGE_SIZE,
}: {
  total: number;
  page: number;
  setPage: (n: number) => void;
  pageSize?: number;
}) {
  return (
    <div className="pagination">
      <span>총 {money(total)}건</span>
      <div>
        <button disabled={page <= 1} onClick={() => setPage(page - 1)}>
          이전
        </button>
        <span>
          {page} / {Math.max(1, Math.ceil(total / pageSize))}
        </span>
        <button disabled={page * pageSize >= total} onClick={() => setPage(page + 1)}>
          다음
        </button>
      </div>
    </div>
  );
}
function Modal({
  title,
  subtitle,
  close,
  children,
}: {
  title: string;
  subtitle: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, []);
  return (
    <dialog
      className="modal"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="modal-head">
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        <button className="icon-button" aria-label="닫기" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function TreeNode({
  id,
  members,
  salesPv,
  mode,
  depth,
  maxDepth,
}: {
  id: string;
  members: Member[];
  salesPv: Map<string, number>;
  mode: "sponsor" | "referral";
  depth: number;
  maxDepth: number;
}) {
  const m = members.find((m) => m.id === id);
  if (!m) return null;
  const children = members
    .filter((m) =>
      mode === "sponsor" ? m.sponsor_id === id : m.referrer_id === id,
    )
    .sort((a, b) =>
      mode === "sponsor"
        ? `${a.position ?? ""}${a.name}`.localeCompare(`${b.position ?? ""}${b.name}`)
        : a.name.localeCompare(b.name),
    );
  const canRenderChildren = maxDepth === 0 || depth < maxDepth;
  return (
    <div className="tree-branch">
      <div className={`tree-node ${depth === 0 ? "root-node" : ""}`}>
        <strong>{m.name}</strong>
        <small className="tree-meta">
          <span>ID {m.username ?? m.member_code.toLowerCase()}</span>
          <span>가입일 {fullDate(m.created_at)}</span>
          <span>매출PV {money(salesPv.get(m.id) ?? 0)} PV</span>
        </small>
        <span className="tree-position">
          {depth === 0
            ? "기준 회원"
            : mode === "sponsor"
              ? m.position === "L"
                ? "좌측"
                : "우측"
              : "직접 추천"}
        </span>
      </div>
      {canRenderChildren && children.length > 0 && (
        <div className="tree-children">
          {children.map((c) => (
            <TreeNode
              key={c.id}
              id={c.id}
              members={members}
              salesPv={salesPv}
              mode={mode}
              depth={depth + 1}
              maxDepth={maxDepth}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function TopupTable({
  rows,
  members,
}: {
  rows: NonNullable<AppData["topups"]>;
  members: Member[];
}) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>충전일</th>
            <th>회원</th>
            <th>입금액</th>
            <th>충전 PV</th>
            <th>메모</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id}>
              <td>{date(p.created_at)}</td>
              <td>{members.find((m) => m.id === p.member_id)?.name}</td>
              <td>{money(p.cash)}원</td>
              <td>+{money(p.pv)} PV</td>
              <td>{p.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="empty">충전 기록이 없습니다.</p>}
    </div>
  );
}
