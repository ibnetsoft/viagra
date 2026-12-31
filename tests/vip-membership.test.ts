import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { demoCreditBonusCap, seedDemo } from "../src/lib/demo";
import { remainingBonusLimit } from "../src/lib/domain";

async function database(beforeLatest = false) {
  const db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;
    create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;`);
  const files = (await readdir("supabase/migrations")).filter((name) => name.endsWith(".sql")).sort();
  const latest = files.find((name) => name.endsWith("_unified_bonus_capacity.sql"))!;
  for (const file of files.filter((name) => !beforeLatest || name < latest))
    await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
  const signup = (id: string) => db.query("insert into auth.users values($1,$2,$3)", [
    id, id + "@example.invalid", JSON.stringify({ name: "검증 회원", phone: "010-0000-0000" }),
  ]);
  const login = async (id: string) => {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.exec("set role authenticated");
  };
  return { db, signup, login, latest };
}

test("admin credit lets an unpurchased member receive bonuses up to the credited total", async () => {
  const { db, signup, login } = await database();
  try {
    const [admin, referrer, buyer] = Array.from({ length: 3 }, () => crypto.randomUUID());
    for (const id of [admin, referrer, buyer]) await signup(id);
    await db.query("update public.members set role='admin' where id=$1", [admin]);
    await db.query("update public.members set referrer_id=$2 where id=$1", [buyer, referrer]);
    await login(admin);
    await db.query("select public.credit_bonus_cap($1,$2,500000,'리더 한도')", [referrer, crypto.randomUUID()]);
    await db.query("select public.credit_tier($1,$2,'입금 확인',1000000)", [buyer, crypto.randomUUID()]);
    await login(buyer);
    await db.query("select public.buy_product($1,$2)", [
      "caa14000-0000-4000-8000-000000000101", crypto.randomUUID(),
    ]);
    await db.exec("reset role");
    const first = (await db.query<{ paid: number }>(
      "select paid from public.bonuses where member_id=$1 and kind='referral1'", [referrer],
    )).rows[0];
    assert.equal(first.paid, 100000);
    await db.query("select private.award($1,$2,'rollup',600000)", [referrer, crypto.randomUUID()]);
    const second = (await db.query<{ paid: number; expired: number }>(
      "select paid,expired from public.bonuses where member_id=$1 and kind='rollup'", [referrer],
    )).rows[0];
    assert.deepEqual(second, { paid: 400000, expired: 200000 });
    await login(admin);
    await db.query("select public.credit_bonus_cap($1,$2,200000,'추가 한도')", [referrer, crypto.randomUUID()]);
    await db.exec("reset role");
    await db.query("select private.award($1,$2,'rollup',150000)", [referrer, crypto.randomUUID()]);
    const member = (await db.query<{ bonus_limit: number; bonus_paid: number }>(
      "select bonus_limit,bonus_paid from public.members where id=$1", [referrer],
    )).rows[0];
    assert.deepEqual(member, { bonus_limit: 700000, bonus_paid: 650000 });
    assert.equal(remainingBonusLimit({ ...seedDemo().members[0], ...member }), 50000);
    assert.equal((await db.query<{ count: number }>(
      "select count(*)::integer as count from public.purchases where member_id=$1", [referrer],
    )).rows[0].count, 0);
  } finally {
    await db.close();
  }
});

test("a buyer keeps the 200/250% purchase cap and gains every admin credit on top", async () => {
  const { db, signup, login } = await database();
  try {
    const [admin, buyer, child] = Array.from({ length: 3 }, () => crypto.randomUUID());
    for (const id of [admin, buyer, child]) await signup(id);
    await db.query("update public.members set role='admin' where id=$1", [admin]);
    await db.query("update public.members set referrer_id=$2 where id=$1", [child, buyer]);
    const topup = async (id: string, pv: number) => {
      await login(admin);
      await db.query("select public.credit_tier($1,$2,'입금 확인',$3)", [id, crypto.randomUUID(), pv]);
    };
    const buy = async (id: string, product: string) => {
      await login(id);
      await db.query("select public.buy_product($1,$2)", [product, crypto.randomUUID()]);
    };
    const cap = async () => (await db.query<{ bonus_limit: number }>(
      "select bonus_limit from public.members where id=$1", [buyer],
    )).rows[0].bonus_limit;
    await topup(buyer, 1000000);
    await buy(buyer, "caa14000-0000-4000-8000-000000000101");
    await login(admin);
    assert.equal(await cap(), 2000000);
    await db.query("select public.credit_bonus_cap($1,$2,500000,'추가 한도')", [buyer, crypto.randomUUID()]);
    assert.equal(await cap(), 2500000);
    await topup(child, 1000000);
    await buy(child, "caa14000-0000-4000-8000-000000000101");
    await login(admin);
    assert.equal(await cap(), 3000000);
    await topup(buyer, 2000000);
    await buy(buyer, "caa14000-0000-4000-8000-000000000102");
    await login(admin);
    assert.equal(await cap(), 8000000);
    await db.query("select public.credit_bonus_cap($1,$2,200000,'추가 한도')", [buyer, crypto.randomUUID()]);
    assert.equal(await cap(), 8200000);
  } finally {
    await db.close();
  }
});

test("existing VIP labels remain while their old payouts and admin credits join the common cap", async () => {
  const { db, signup, login, latest } = await database(true);
  try {
    const [admin, vip, purchasedVip, buyer, secondBuyer] =
      Array.from({ length: 5 }, () => crypto.randomUUID());
    for (const id of [admin, vip, purchasedVip, buyer]) await signup(id);
    await db.query("update public.members set role='admin' where id=$1", [admin]);
    await db.query("update public.members set referrer_id=$2 where id=$1", [buyer, vip]);
    await login(admin);
    await db.query("select public.credit_bonus_cap($1,$2,500000,'기존 관리자 한도')", [vip, crypto.randomUUID()]);
    await db.query("select public.set_member_vip($1,true)", [vip]);
    await db.query("select public.credit_tier($1,$2,'입금 확인',1000000)", [purchasedVip, crypto.randomUUID()]);
    await login(purchasedVip);
    await db.query("select public.buy_product($1,$2)", [
      "caa14000-0000-4000-8000-000000000101", crypto.randomUUID(),
    ]);
    await login(admin);
    await db.query("select public.set_member_vip($1,true)", [purchasedVip]);
    await db.exec("reset role");
    await db.query("select private.award($1,$2,'rollup',120000)", [purchasedVip, crypto.randomUUID()]);
    await login(admin);
    await db.query("select public.credit_tier($1,$2,'입금 확인',1000000)", [buyer, crypto.randomUUID()]);
    await login(buyer);
    await db.query("select public.buy_product($1,$2)", [
      "caa14000-0000-4000-8000-000000000101", crypto.randomUUID(),
    ]);

    await db.exec("reset role");
    await db.exec(await readFile(`supabase/migrations/${latest}`, "utf8"));
    assert.equal((await db.query<{ exists: boolean }>(
      "select to_regprocedure('public.set_member_vip(uuid,boolean)') is not null as exists",
    )).rows[0].exists, false);
    assert.equal((await db.query<{ exists: boolean }>(
      "select to_regprocedure('public.set_member_tier(uuid,text)') is not null as exists",
    )).rows[0].exists, false);
    const prior = (await db.query<{
      membership_tier: string; bonus_limit: number; bonus_paid: number;
    }>("select membership_tier,bonus_limit,bonus_paid from public.members where id=$1", [purchasedVip])).rows[0];
    assert.deepEqual(prior, { membership_tier: "vip", bonus_limit: 2000000, bonus_paid: 120000 });
    await signup(secondBuyer);
    await db.query("update public.members set referrer_id=$2 where id=$1", [secondBuyer, vip]);
    await login(admin);
    await db.query("select public.credit_bonus_cap($1,$2,500000,'새 관리자 한도')", [vip, crypto.randomUUID()]);
    await db.query("select public.credit_tier($1,$2,'입금 확인',1000000)", [secondBuyer, crypto.randomUUID()]);
    await login(secondBuyer);
    await db.query("select public.buy_product($1,$2)", [
      "caa14000-0000-4000-8000-000000000101", crypto.randomUUID(),
    ]);
    await login(admin);
    const state = (await db.query<{ bonus_limit: number; bonus_paid: number; membership_tier: string }>(
      "select bonus_limit,bonus_paid,membership_tier from public.members where id=$1", [vip],
    )).rows[0];
    assert.deepEqual(state, { bonus_limit: 1000000, bonus_paid: 100000, membership_tier: "vip" });
  } finally {
    await db.close();
  }
});

test("demo credits a VIP-labeled member through the same bonus cap", () => {
  const data = seedDemo();
  const vip = data.members[0];
  vip.membership_tier = "vip";
  vip.bonus_limit = 0;
  vip.bonus_paid = 0;
  const credited = demoCreditBonusCap(data, vip.id, crypto.randomUUID(), 500000, "운영 한도");
  assert.equal(credited.members[0].bonus_limit, 500000);
});
