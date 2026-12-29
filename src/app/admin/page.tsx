import { configured, createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import Workspace from "@/components/admin-workspace";
import type { AppData } from "@/lib/domain";
export const dynamic = "force-dynamic";
export default async function Page() {
  if (!configured()) {
    if (
      process.env.NODE_ENV !== "production" ||
      process.env.ENABLE_DEMO === "true"
    )
      return <Workspace demo initialData={null} userId="demo-admin" />;
    return (
      <main className="setup">
        <h1>활력 파트너스</h1>
        <p>서비스 연결을 준비하고 있습니다.</p>
        <p>관리자는 Supabase 환경변수와 데이터베이스 설치를 완료해 주세요.</p>
      </main>
    );
  }
  const client = await createClient();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) redirect("/admin/login");
  const { data: snapshot, error } = await client.rpc("admin_workspace_data");
  if (error)
    return (
      <main className="setup">
        <h1>데이터를 불러오지 못했습니다.</h1>
        <p>연결 상태와 접근 권한을 확인한 후 다시 시도하세요.</p>
        <a href="/admin">다시 시도</a>
      </main>
    );
  if (!snapshot?.profile)
    return (
      <main className="setup">
        <h1>회원 정보를 불러오지 못했습니다.</h1>
        <p>관리자에게 데이터베이스 설치 상태를 확인해 주세요.</p>
      </main>
    );
  if (snapshot.profile.role !== "admin") redirect("/admin/login");
  if (snapshot.profile.status !== "active")
    return (
      <main className="setup">
        <h1>이용이 정지된 계정입니다.</h1>
        <p>관리자에게 문의하세요.</p>
        <a href="/admin/login">관리자 로그인</a>
      </main>
    );
  const { profile: _profile, ...workspaceData } = snapshot;
  return (
    <Workspace
      demo={false}
      initialData={workspaceData as AppData}
      userId={user.id}
    />
  );
}
