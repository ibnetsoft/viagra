import MemberTheme from "@/components/member-theme";
import Login from "@/components/login";
import { configured } from "@/lib/supabase/server";
import { usernameField } from "@/lib/username";
import "../app/member.css";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string | string[] }>;
}) {
  const { ref } = await searchParams;
  const parsed = usernameField.safeParse(ref);
  const referralUsername = parsed.success ? parsed.data : "";
  return (
    <MemberTheme>
      <Login
        key={referralUsername}
        connected={configured()}
        referralUsername={referralUsername}
      />
    </MemberTheme>
  );
}
