import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { demoCredit, seedDemo } from "../src/lib/demo";
import { demoProducts } from "../src/lib/member-data";
import { remainingBonusLimit } from "../src/lib/domain";

async function database(beforePurchaseCap = false) {
  const db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;
    create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;`);
  const files = (await readdir("supabase/migrations")).filter((name) => name.endsWith(".sql")).sort();
  const purchaseCapMigration = files.find((name) => name.endsWith("_vip_purchase_based_cap.sql"))!;
  for (const file of files.filter((name) => !beforePurchaseCap || name < purchaseCapMigration))
    await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
  const signup = (id: string) => db.query("insert into auth.users values($1,$2,$3)", [
    id, id + "@example.invalid", JSON.stringify({ name: "검증 회원", phone: "010-0000-0000" }),
  ]);
  const login = async (id: string) => {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.exec("set role authenticated");
  };
  return { db, signup, login, purchaseCapMigration };
}

test("VIP uses only its own purchases: 200%, then 250% after an active direct buyer", async () => {
  const { db, signup, login } = await database();
  try {
    const [admin, vip, buyer] = Array.from({ length: 3 }, () => crypto.randomUUID());
    for (const id of [admin, vip, buyer]) await signup(id);
    await db.query("update public.members set role='admin' where id=$1", [admin]);
    await db.query("update public.members set referrer_id=$2 where id=$1", [buyer, vip]);
    const product = async (pv: number) => (await db.query<{ id: string }>(
      "select id from public.products where reward_plan='tier_2026' and pv_price=$1", [pv],
    )).rows[0].id;
    const topup = async (id: string, pv: number) => {
      await login(admin);
      await db.query("select public.credit_tier($1,$2,'입금 확인',$3)", [id, crypto.randomUUID(), pv]);
    };
    const buy = async (id: string, pv: number) => {
      await login(id);
      await db.query("select public.buy_product($1,$2)", [await product(pv), crypto.randomUUID()]);
    };
    const state = async () => (await db.query<{
      bonus_limit: number; bonus_paid: number; purchase_bonus_limit: number;
      referral_cap_unlocked: boolean; membership_tier: "regular" | "vip";
    }>("select bonus_limit,bonus_paid,purchase_bonus_limit,referral_cap_unlocked,membership_tier from public.members where id=$1", [vip])).rows[0];

    await login(vip);
    await assert.rejects(db.query("select public.set_member_vip($1,true)", [vip]), /관리자 권한/);
    await login(admin);
    await assert.rejects(db.query("select public.set_member_vip($1,true)", [admin]), /일반 회원만/);
    await topup(vip, 1000000);
    await buy(vip, 1000000);
    assert.equal((await state()).purchase_bonus_limit, 2000000);

    await login(admin);
    await db.query("select public.credit_bonus_cap($1,$2,10000000,'기존 관리자 한도')", [vip, crypto.randomUUID()]);
    await db.query("select public.set_member_vip($1,true)", [vip]);
    assert.equal((await state()).membership_tier, "vip");
    assert.equal((await state()).bonus_limit, 12000000);
    assert.equal(remainingBonusLimit({ ...seedDemo().members[0], ...await state() }, 0), 2000000);
    await assert.rejects(db.query("select public.credit_bonus_cap($1,$2,1000,'추가')", [vip, crypto.randomUUID()]), /추가할 수 없는 회원/);

    await topup(buyer, 1000000);
    await buy(buyer, 1000000);
    await login(admin);
    assert.equal((await state()).purchase_bonus_limit, 2500000);
    assert.equal((await state()).referral_cap_unlocked, true);
    const firstPaid = (await db.query<{ paid: number }>(
      "select coalesce(sum(paid),0)::bigint as paid from public.bonuses where member_id=$1", [vip],
    )).rows[0].paid;
    assert.equal(firstPaid, 100000);

    await topup(vip, 2000000);
    await buy(vip, 2000000);
    assert.equal((await state()).purchase_bonus_limit, 7500000);
    await login(vip);
    const snapshot = await db.query<{ member_page_data: { member: { purchase_bonus_limit: number } } }>(
      "select public.member_page_data('home')");
    assert.equal(snapshot.rows[0].member_page_data.member.purchase_bonus_limit, 7500000);

    await db.exec("reset role");
    await db.query("select private.award($1,$2,'rollup',10000000)", [vip, crypto.randomUUID()]);
    const payout = (await db.query<{ paid: number; expired: number }>(
      "select paid,expired from public.bonuses where member_id=$1 and kind='rollup' order by created_at desc limit 1", [vip],
    )).rows[0];
    assert.deepEqual(payout, { paid: 7400000, expired: 2600000 });
    await login(admin);
    await db.query("select public.set_member_vip($1,false)", [vip]);
    assert.equal((await state()).bonus_paid, 7500000);
  } finally {
    await db.close();
  }
});

test("migration replaces a historical VIP administrator ceiling without erasing payouts", async () => {
  const { db, signup, login, purchaseCapMigration } = await database(true);
  try {
    const [admin, vip] = Array.from({ length: 2 }, () => crypto.randomUUID());
    for (const id of [admin, vip]) await signup(id);
    await db.query("update public.members set role='admin' where id=$1", [admin]);
    await login(admin);
    await db.query("select public.credit_tier($1,$2,'입금 확인',2000000)", [vip, crypto.randomUUID()]);
    await login(vip);
    await db.query("select public.buy_product($1,$2)", [
      "caa14000-0000-4000-8000-000000000102", crypto.randomUUID(),
    ]);
    await login(admin);
    await db.query("select public.credit_bonus_cap($1,$2,10000000,'기존 한도')", [vip, crypto.randomUUID()]);
    await db.query("select public.set_member_vip($1,true,14000000)", [vip]);
    await db.exec("reset role");
    await db.query("select private.award($1,$2,'rollup',120000)", [vip, crypto.randomUUID()]);

    await db.exec(await readFile(`supabase/migrations/${purchaseCapMigration}`, "utf8"));
    const state = (await db.query<{
      bonus_limit: number; purchase_bonus_limit: number;
      vip_bonus_limit: number; vip_bonus_paid: number;
    }>("select bonus_limit,purchase_bonus_limit,vip_bonus_limit,vip_bonus_paid from public.members where id=$1", [vip])).rows[0];
    assert.deepEqual(state, {
      bonus_limit: 14000000, purchase_bonus_limit: 4000000,
      vip_bonus_limit: 14000000, vip_bonus_paid: 120000,
    });
    assert.equal(remainingBonusLimit({ ...seedDemo().members[0], ...state, membership_tier: "vip" }, 120000), 3880000);
    await login(admin);
    await db.query("select public.set_member_vip($1,false)", [vip]);
    const after = (await db.query<{ bonus_paid: number }>(
      "select bonus_paid from public.members where id=$1", [vip],
    )).rows[0];
    assert.equal(after.bonus_paid, 120000);
  } finally {
    await db.close();
  }
});

test("VIP without a purchase cannot draw from an old administrator-set VIP cap", async () => {
  const { db, signup, login } = await database();
  try {
    const [admin, vip, buyer] = Array.from({ length: 3 }, () => crypto.randomUUID());
    for (const id of [admin, vip, buyer]) await signup(id);
    await db.query("update public.members set role='admin' where id=$1", [admin]);
    await db.query("update public.members set referrer_id=$2 where id=$1", [buyer, vip]);
    await login(admin);
    await db.query("select public.set_member_vip($1,true)", [vip]);
    await db.exec("reset role");
    await db.query("update public.members set vip_bonus_limit=10000000 where id=$1", [vip]);
    await login(admin);
    await db.query("select public.credit_tier($1,$2,'입금 확인',1000000)", [buyer, crypto.randomUUID()]);
    await login(buyer);
    await db.query("select public.buy_product($1,$2)", [
      "caa14000-0000-4000-8000-000000000101", crypto.randomUUID(),
    ]);
    await login(admin);
    const payout = (await db.query<{ paid: number; expired: number }>(
      "select paid,expired from public.bonuses where member_id=$1 and kind='referral1'", [vip],
    )).rows[0];
    assert.deepEqual(payout, { paid: 0, expired: 100000 });
  } finally {
    await db.close();
  }
});

test("demo VIP payout uses purchase capacity, ignoring the old VIP field", () => {
  const data = seedDemo();
  const vip = data.members.find((member) => member.id === "demo-0")!;
  const buyer = data.members.find((member) => member.id === "demo-1")!;
  vip.membership_tier = "vip";
  vip.purchase_bonus_limit = 5000;
  vip.vip_bonus_limit = 10000000;
  buyer.pv = 1000000;
  data.bonuses = [];
  const product = demoProducts.find((item) => item.pv_price === 1000000)!;
  const next = demoCredit(data, buyer.id, "VIP 후원 테스트", crypto.randomUUID(), product);
  const bonus = next.bonuses.find((row) => row.member_id === vip.id && row.kind === "rollup")!;
  assert.equal(bonus.paid, 5000);
  assert.equal(bonus.expired, 5000);
  assert.equal(next.members.find((member) => member.id === vip.id)?.vip_bonus_paid, 0);
});
