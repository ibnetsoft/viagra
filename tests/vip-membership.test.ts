import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { demoCredit, seedDemo } from "../src/lib/demo";
import { demoProducts } from "../src/lib/member-data";

test("admin sets VIP total cap; a zero-sale VIP receives referral and sponsor bonuses within it", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;`);
    for (const file of (await readdir("supabase/migrations")).filter((name) => name.endsWith(".sql")).sort())
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    const [admin, vip, buyer] = Array.from({ length: 3 }, () => crypto.randomUUID());
    for (const id of [admin, vip, buyer])
      await db.query("insert into auth.users values($1,$2,$3)", [id, `${id}@example.invalid`, JSON.stringify({ name: "검증 회원", phone: "010-0000-0000" })]);
    await db.query("update public.members set role='admin' where id=$1", [admin]);
    await db.query("update public.members set referrer_id=$2,sponsor_id=$2,position='L' where id=$1", [buyer, vip]);
    const login = async (id: string) => {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
      await db.exec("set role authenticated");
    };
    await login(vip);
    await assert.rejects(db.query("select public.set_member_vip($1,true,105000)", [vip]), /관리자 권한/);
    await login(admin);
    await assert.rejects(db.query("select public.set_member_vip($1,true,105000)", [admin]), /일반 회원만/);
    await assert.rejects(db.query("select public.set_member_vip($1,true,0)", [vip]), /VIP 수당 한도/);
    await db.query("select public.set_member_vip($1,true,105000)", [vip]);
    await db.query("select public.set_member_vip($1,true,105000)", [vip]);
    assert.equal((await db.query<{ count: number }>("select count(*)::integer as count from public.audits where action='회원 VIP 수당 자격 변경'")).rows[0].count, 1);
    const product = "caa14000-0000-4000-8000-000000000101";
    const buyOnce = async () => {
      await login(admin);
      await db.query("select public.credit_tier($1,$2,'입금 확인',1000000)", [buyer, crypto.randomUUID()]);
      await login(buyer);
      await db.query("select public.buy_product($1,$2)", [product, crypto.randomUUID()]);
    };
    await buyOnce();
    await buyOnce();
    await login(admin);
    const state = await db.query<{ membership_tier: string; bonus_limit: number; bonus_paid: number; vip_bonus_limit: number; vip_bonus_paid: number }>(
      "select membership_tier,bonus_limit,bonus_paid,vip_bonus_limit,vip_bonus_paid from public.members where id=$1", [vip]);
    assert.deepEqual(state.rows[0], { membership_tier: "vip", bonus_limit: 0, bonus_paid: 0, vip_bonus_limit: 105000, vip_bonus_paid: 105000 });
    const payouts = await db.query<{ kind: string; paid: number; expired: number }>(
      "select kind,paid,expired from public.bonuses where member_id=$1 order by created_at,id", [vip]);
    assert.equal(payouts.rows.reduce((sum, row) => sum + row.paid, 0), 105000);
    assert.ok(payouts.rows.some((row) => row.kind === "referral1" && row.paid > 0));
    assert.ok(payouts.rows.some((row) => row.kind === "rollup" && row.expired > 0));
    await assert.rejects(db.query("select public.set_member_vip($1,true,100000)", [vip]), /한도를 낮출 수 없습니다/);
    await db.query("select public.credit_tier($1,$2,'VIP 본인 충전',1000000)", [vip, crypto.randomUUID()]);
    await login(vip);
    await db.query("select public.buy_product($1,$2)", [product, crypto.randomUUID()]);
    await buyOnce();
    await login(admin);
    assert.equal((await db.query<{ paid: number }>("select coalesce(sum(paid),0)::bigint as paid from public.bonuses where member_id=$1", [vip])).rows[0].paid, 105000);
    assert.ok((await db.query<{ bonus_limit: number }>("select bonus_limit from public.members where id=$1", [vip])).rows[0].bonus_limit > 105000);
    await db.query("select public.set_member_vip($1,false,105000)", [vip]);
    await buyOnce();
    await login(admin);
    const afterRemoval = await db.query<{ bonus_paid: number; vip_bonus_paid: number }>(
      "select bonus_paid,vip_bonus_paid from public.members where id=$1", [vip]);
    assert.deepEqual(afterRemoval.rows[0], { bonus_paid: 10000, vip_bonus_paid: 105000 });
    await assert.rejects(db.query("select public.set_member_vip($1,true,105000)", [vip]), /총수당보다/);
    await db.query("select public.set_member_vip($1,true,120000)", [vip]);
    await buyOnce();
    await login(admin);
    assert.equal((await db.query<{ paid: number }>("select coalesce(sum(paid),0)::bigint as paid from public.bonuses where member_id=$1", [vip])).rows[0].paid, 120000);
    await login(vip);
    const snapshot = await db.query<{ member_page_data: { member: { membership_tier: string; vip_bonus_limit: number } } }>("select public.member_page_data('all')");
    assert.equal(snapshot.rows[0].member_page_data.member.membership_tier, "vip");
    assert.equal(snapshot.rows[0].member_page_data.member.vip_bonus_limit, 120000);
  } finally {
    await db.close();
  }
});

test("demo VIP receives a capped bonus without consuming the purchase cap", () => {
  const data = seedDemo();
  const vip = data.members.find((member) => member.id === "demo-0")!;
  const buyer = data.members.find((member) => member.id === "demo-1")!;
  vip.membership_tier = "vip";
  vip.vip_bonus_limit = 5000;
  vip.vip_bonus_paid = 0;
  vip.bonus_limit = 0;
  vip.bonus_paid = 0;
  buyer.pv = 1000000;
  data.bonuses = [];
  const product = demoProducts.find((item) => item.pv_price === 1000000)!;
  const next = demoCredit(data, buyer.id, "VIP 후원 테스트", crypto.randomUUID(), product);
  const bonus = next.bonuses.find((row) => row.member_id === vip.id && row.kind === "rollup")!;
  assert.equal(bonus.paid, 5000);
  assert.equal(bonus.expired, 5000);
  assert.equal(next.members.find((member) => member.id === vip.id)?.vip_bonus_paid, 5000);
  assert.equal(next.members.find((member) => member.id === vip.id)?.bonus_paid, 0);
});

test("migration retains the existing limit of members already marked VIP", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;`);
    const files = (await readdir("supabase/migrations")).filter((name) => name.endsWith(".sql")).sort();
    const current = files.find((name) => name.endsWith("_vip_bonus_capacity.sql"))!;
    for (const file of files.filter((name) => name < current))
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    const member = crypto.randomUUID();
    await db.query("insert into auth.users values($1,$2,$3)", [member, `${member}@example.invalid`, JSON.stringify({ name: "검증 회원", phone: "010-0000-0000" })]);
    await db.query("update public.members set membership_tier='vip',bonus_limit=14000000 where id=$1", [member]);
    await db.exec(await readFile(`supabase/migrations/${current}`, "utf8"));
    const result = await db.query<{ vip_bonus_limit: number }>("select vip_bonus_limit from public.members where id=$1", [member]);
    assert.equal(result.rows[0].vip_bonus_limit, 14000000);
  } finally {
    await db.close();
  }
});
