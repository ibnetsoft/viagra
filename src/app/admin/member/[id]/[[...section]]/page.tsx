import { notFound, redirect } from "next/navigation";
import MemberTheme from "@/components/member-theme";
import MemberApp, { type MemberSection } from "@/components/member-app";
import { configured, createClient } from "@/lib/supabase/server";
import { memberSnapshot } from "@/lib/member-data";
import { seedDemo } from "@/lib/demo";
import { rank, type AppData, type Product } from "@/lib/domain";
import "@/app/app/member.css";

export const dynamic = "force-dynamic";
const previewSections = new Set(["home", "products", "bonuses", "orders", "profile"]);

export default async function Page({
  params,
}: {
  params: Promise<{ id: string; section?: string[] }>;
}) {
  const { id, section: segments } = await params;
  const section = segments?.[0] ?? "home";
  if ((segments?.length ?? 0) > 1 || !previewSections.has(section)) notFound();

  let data: AppData;
  let products: Product[] | undefined;
  if (!configured()) {
    if (process.env.NODE_ENV === "production" && process.env.ENABLE_DEMO !== "true")
      notFound();
    data = seedDemo();
  } else {
    const client = await createClient();
    const { data: { user } } = await client.auth.getUser();
    if (!user) redirect("/admin/login");
    const { data: snapshot, error } = await client.rpc("admin_workspace_data");
    if (error || !snapshot?.profile || snapshot.profile.role !== "admin"
      || snapshot.profile.status !== "active") redirect("/admin/login");
    const { profile: _profile, ...workspace } = snapshot;
    data = workspace as AppData;
    const { data: activeProducts, error: productError } = await client
      .from("products")
      .select("id,name,description,pv_price,repeat_pv_price,active,reward_plan")
      .eq("active", true)
      .order("pv_price");
    if (productError) throw new Error("상품 목록을 불러오지 못했습니다.");
    products = activeProducts as Product[];
  }

  const member = data.members.find((row) => row.id === id && row.role === "member");
  if (!member) notFound();
  const view = memberSnapshot(data, id);
  view.member = { ...member, grade: rank(member, data.members, data.centers, data.purchases) };
  if (products) view.products = products;
  return (
    <MemberTheme>
      <MemberApp
        demo={false}
        adminPreviewBase={`/admin/member/${id}`}
        initialData={view}
        section={section as MemberSection}
      />
    </MemberTheme>
  );
}
