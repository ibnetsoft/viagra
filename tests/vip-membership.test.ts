import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("only an admin can change a member's VIP label without changing balances", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;`);
    for (const file of (await readdir("supabase/migrations")).filter((name) => name.endsWith(".sql")).sort())
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    const admin = crypto.randomUUID(), member = crypto.randomUUID();
    for (const id of [admin, member])
      await db.query("insert into auth.users values($1,$2,$3)", [id, `${id}@example.invalid`, JSON.stringify({ name: "검증 회원", phone: "010-0000-0000" })]);
    await db.query("update public.members set role='admin' where id=$1", [admin]);
    const login = async (id: string) => {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
      await db.exec("set role authenticated");
    };
    await login(member);
    await assert.rejects(db.query("select public.set_member_tier($1,'vip')", [member]), /관리자 권한/);
    await login(admin);
    await assert.rejects(db.query("select public.set_member_tier($1,'vip')", [admin]), /일반 회원만/);
    await assert.rejects(db.query("select public.set_member_tier($1,'invalid')", [member]), /회원 등급/);
    await db.query("select public.set_member_tier($1,'vip')", [member]);
    await db.query("select public.set_member_tier($1,'vip')", [member]);
    const state = await db.query<{ membership_tier: string; pv: number; bonus_limit: number; bonus_paid: number }>(
      "select membership_tier,pv,bonus_limit,bonus_paid from public.members where id=$1", [member]);
    assert.deepEqual(state.rows[0], { membership_tier: "vip", pv: 0, bonus_limit: 0, bonus_paid: 0 });
    assert.equal((await db.query<{ count: number }>("select count(*)::integer as count from public.audits where action='회원 VIP 등급 변경'")).rows[0].count, 1);
    await login(member);
    const snapshot = await db.query<{ member_page_data: { member: { membership_tier: string } } }>("select public.member_page_data('all')");
    assert.equal(snapshot.rows[0].member_page_data.member.membership_tier, "vip");
    await login(admin);
    await db.query("select public.set_member_tier($1,'regular')", [member]);
    assert.equal((await db.query<{ membership_tier: string }>("select membership_tier from public.members where id=$1", [member])).rows[0].membership_tier, "regular");
  } finally {
    await db.close();
  }
});
