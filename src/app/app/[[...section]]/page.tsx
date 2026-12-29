import { notFound, redirect } from "next/navigation";
import { configured, createClient } from "@/lib/supabase/server";
import MemberApp, { type MemberSection } from "@/components/member-app";
import { memberSnapshot, type MemberData } from "@/lib/member-data";
import { seedDemo } from "@/lib/demo";
import type { Member } from "@/lib/domain";
export const dynamic = "force-dynamic";
export default async function Page({
  params,
}: {
  params: Promise<{ section?: string[] }>;
}) {
  const { section: segments } = await params;
  const section = segments?.[0] ?? "home";
  if (
    (segments?.length ?? 0) > 1 ||
    ![
      "home",
      "bonuses",
      "orders",
      "profile",
      "products",
      "organization",
      "notifications",
    ].includes(section)
  )
    notFound();
  if (!configured()) {
    if (
      process.env.NODE_ENV === "production" &&
      process.env.ENABLE_DEMO !== "true"
    )
      return (
        <main className="setup">
          <h1>서비스를 준비하고 있습니다.</h1>
        </main>
      );
    return (
      <MemberApp
        key={section}
        demo
        initialData={memberSnapshot(seedDemo(), "demo-1")}
        section={section as MemberSection}
      />
    );
  }
  const client = await createClient();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) redirect("/login");
  const { data: snapshot, error } = await client.rpc("member_page_data", {
    p_section: section,
  });
  if (error || !snapshot?.member)
    throw new Error("회원 정보를 불러오지 못했습니다.");
  const member = snapshot.member as Member;
  if (member.role === "admin") redirect("/login");
  if (member.status !== "active")
    return (
      <main className="setup">
        <h1>이용이 정지된 계정입니다.</h1>
        <p>관리자에게 문의하세요.</p>
        <a href="/login">로그인 화면</a>
      </main>
    );
  return (
    <MemberApp
      key={section}
      demo={false}
      section={section as MemberSection}
      initialData={snapshot as MemberData}
    />
  );
}
