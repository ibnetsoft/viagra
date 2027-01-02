import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("new signups use five product-purchase tiers and a shared 200/250% payout cap", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role service_role bypassrls;create role authenticated;create schema auth;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;`);
    const migrations = (await readdir("supabase/migrations"))
      .filter((name) => name.endsWith(".sql")).sort();
    const cohortIndex = migrations.findIndex((name) => name.includes("new_member_purchase_tiers"));
    assert.ok(cohortIndex > 0);
    for (const file of migrations.slice(0, cohortIndex))
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));

    const legacy = crypto.randomUUID();
    const signup = (id: string) => db.query("insert into auth.users values($1,$2,$3)", [
      id, `${id}@example.invalid`,
      JSON.stringify({ name: "검증 회원", phone: "010-0000-0000", postcode: "04524", address: "서울 테스트 주소" }),
    ]);
    await signup(legacy);
    for (const file of migrations.slice(cohortIndex))
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    assert.deepEqual((await db.query<any>(
      "select name,pv_price from public.products where active order by pv_price",
    )).rows.map((row) => [row.name, Number(row.pv_price)]), [
      ["활력단 38개", 500000],
      ["활력단 75개", 1000000], ["활력단 150개", 2000000], ["활력단 225개", 3000000],
      ["활력단 375개", 5000000],
    ]);
    const [admin, referrer, child, half, two, three, five, owner, introducer] =
      Array.from({ length: 9 }, () => crypto.randomUUID());
    for (const id of [admin, referrer, child, half, two, three, five, owner, introducer]) await signup(id);
    await db.query("update public.members set role='admin' where id=$1", [admin]);
    const plans = (await db.query<any>("select id,reward_plan,bonus_limit from public.members where id=any($1::uuid[]) order by id", [[legacy, referrer]])).rows;
    assert.deepEqual(new Set(plans.map((m) => m.reward_plan)), new Set(["legacy", "tier_2026"]));

    const login = (id: string) => db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    const credit = async (id: string, pv: number, request = crypto.randomUUID()) => {
      await login(admin);
      await db.query("select public.credit_tier($1,$2,'입금 확인',$3)", [id, request, pv]);
      return request;
    };
    const product = async (pv: number) => (await db.query<any>(
      "select id from public.products where reward_plan='tier_2026' and pv_price=$1", [pv],
    )).rows[0].id;
    const buy = async (id: string, pv: number, request = crypto.randomUUID()) => {
      await login(id);
      await db.query("select public.buy_product($1,$2)", [await product(pv), request]);
      return request;
    };
    const member = async (id: string) => (await db.query<any>(
      "select pv,bonus_limit,bonus_paid,referral_cap_unlocked from public.members where id=$1", [id],
    )).rows[0];

    await db.query("update public.members set referrer_id=$1 where id=$2", [referrer, child]);
    const center = crypto.randomUUID();
    await db.query("update public.members set referrer_id=$1 where id=$2", [introducer, owner]);
    await db.query("insert into public.centers(id,name,owner_id) values($1,'신규센터',$2)", [center, owner]);
    await db.query("update public.members set center_id=$1 where id=$2", [center, child]);
    await login(admin);
    await db.query("select public.credit_bonus_cap($1,$2,5000,'센터 즉시 지급 한도')", [owner, crypto.randomUUID()]);
    await db.query("select public.credit_bonus_cap($1,$2,2000,'센터소개 즉시 지급 한도')", [introducer, crypto.randomUUID()]);

    await login(referrer);
    await assert.rejects(db.query("select public.credit_tier($1,$2,'입금 확인',$3)",
      [referrer, crypto.randomUUID(), 1000000]), /관리자 권한/);
    await login(admin);
    await assert.rejects(db.query("select public.credit_tier($1,$2,'입금 확인',$3)",
      [referrer, crypto.randomUUID(), 1500000]), /상품구매 금액/);

    const firstTopup = await credit(referrer, 1000000);
    await login(admin);
    await db.query("select public.credit_tier($1,$2,'입금 확인',$3)", [referrer, firstTopup, 1000000]);
    await assert.rejects(db.query("select public.credit_tier($1,$2,'입금 확인',$3)", [referrer, firstTopup, 2000000]), /사용된 요청/);
    await assert.rejects(db.query("select public.credit_purchase($1,$2,'입금 확인')", [referrer, crypto.randomUUID()]), /신규 회원/);
    assert.equal(Number((await member(referrer)).bonus_limit), 0);
    const firstBuy = await buy(referrer, 1000000);
    await buy(referrer, 1000000, firstBuy);
    assert.equal(Number((await member(referrer)).bonus_limit), 2000000);
    assert.equal((await member(referrer)).referral_cap_unlocked, false);
    await login(referrer);
    await assert.rejects(db.query("select public.buy_product($1,$2)", [
      "caa14000-0000-4000-8000-000000000001", crypto.randomUUID(),
    ]), /구매할 수 없는 상품/);

    await credit(child, 1000000);
    await buy(child, 1000000);
    assert.equal(Number((await member(referrer)).bonus_limit), 2500000);
    assert.equal((await member(referrer)).referral_cap_unlocked, true);
    assert.equal(Number((await member(referrer)).bonus_paid), 100000);
    await credit(referrer, 2000000);
    await buy(referrer, 2000000);
    assert.equal(Number((await member(referrer)).bonus_limit), 7500000);
    for (const [id, pv, cap] of [[half, 500000, 1000000], [two, 2000000, 4000000], [three, 3000000, 6000000], [five, 5000000, 10000000]] as const) {
      await credit(id, pv);
      await buy(id, pv);
      assert.equal(Number((await member(id)).bonus_limit), cap);
    }
    await db.query("update public.members set referrer_id=$1 where id=$2", [five, two]);
    assert.equal(Number((await member(five)).bonus_limit), 12500000);
    await db.query("update public.members set referrer_id=$1 where id=$2", [two, three]);
    assert.equal(Number((await member(two)).bonus_limit), 5000000);
    assert.deepEqual((await db.query<any>(
      "select cash,pv from public.pv_topups where pv>=500000 group by cash,pv order by pv",
    )).rows.map((row) => [Number(row.cash), Number(row.pv)]), [
      [550000, 500000], [1100000, 1000000], [2200000, 2000000], [3300000, 3000000], [5500000, 5000000],
    ]);

    await credit(owner, 1000000);
    await buy(owner, 1000000);
    await credit(introducer, 1000000);
    await buy(introducer, 1000000);
    await db.exec("select private.settle_centers((now() at time zone 'Asia/Seoul')::date)");
    assert.deepEqual((await db.query<any>(
      "select member_id,kind,gross,paid,expired from public.bonuses where kind in ('center','center_referral') order by kind",
    )).rows.map((row) => [row.member_id, row.kind, Number(row.gross), Number(row.paid), Number(row.expired)]), [
      [owner, "center", 40000, 5000, 35000],
      [introducer, "center_referral", 10000, 2000, 8000],
    ]);
    assert.equal(Number((await member(owner)).bonus_paid), 5000);
    assert.equal(Number((await member(introducer)).bonus_paid), 2000);

    await login(admin);
    await db.query("select public.credit_tier($1,$2,'입금 확인',$3)", [legacy, crypto.randomUUID(), 1000000]);
    await login(legacy);
    await assert.rejects(db.query("select public.buy_product($1,$2)", [
      "caa14000-0000-4000-8000-000000000001", crypto.randomUUID(),
    ]), /구매할 수 없는 상품/);
    await db.query("select public.buy_product($1,$2)", [await product(1000000), crypto.randomUUID()]);
    assert.equal(Number((await member(legacy)).bonus_limit), 1500000);
  } finally {
    await db.close();
  }
});
