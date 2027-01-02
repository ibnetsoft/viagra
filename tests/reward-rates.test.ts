import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { demoCredit, seedDemo } from "../src/lib/demo";

test("current referral, sponsor and center rates apply once per purchase", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role service_role bypassrls;create role authenticated;create schema auth;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;`);
    for (const file of (await readdir("supabase/migrations"))
      .filter((name) => name.endsWith(".sql"))
      .sort()) {
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    }
    await db.exec("update public.products set active=true where reward_plan='legacy'");

    const sponsors = Array.from({ length: 11 }, () => crypto.randomUUID());
    const buyer = crypto.randomUUID();
    for (const id of [...sponsors, buyer]) {
      await db.query("insert into auth.users values($1,$2,$3)", [
        id,
        `${id}@example.invalid`,
        JSON.stringify({ name: "검증 회원", phone: "010-0000-0000" }),
      ]);
    }
    await db.exec("update public.members set reward_plan='legacy'");
    for (let i = 0; i < sponsors.length; i++) {
      await db.query(
        "update public.members set bonus_limit=1500000,sponsor_id=$2,position=$3 where id=$1",
        [sponsors[i], sponsors[i + 1] ?? null, i + 1 < sponsors.length ? "L" : null],
      );
    }
    await db.query("update public.members set referrer_id=$2 where id=$1", [
      sponsors[0],
      sponsors[1],
    ]);
    const center = crypto.randomUUID();
    await db.query("insert into public.centers(id,name,owner_id) values($1,'검증센터',$2)", [
      center,
      sponsors[0],
    ]);
    await db.query(
      "update public.members set pv=500000,referrer_id=$2,sponsor_id=$2,position='L',center_id=$3 where id=$1",
      [buyer, sponsors[0], center],
    );

    const product = (await db.query<{ id: string }>("select id from public.products where reward_plan='legacy' limit 1")).rows[0].id;
    const initial = crypto.randomUUID();
    const repeat = crypto.randomUUID();
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [buyer]);
    for (const request of [initial, initial, repeat, repeat]) {
      await db.query("select public.buy_product($1,$2)", [product, request]);
    }
    assert.equal((await db.query("select id from public.purchases")).rows.length, 2);

    const referral = (await db.query<any>(
      "select member_id,kind,gross,paid from public.bonuses where event_key=$1",
      [initial + ":referral"],
    )).rows;
    assert.deepEqual(referral.map((row) => [row.member_id, row.kind, Number(row.gross), Number(row.paid)]), [
      [sponsors[0], "referral1", 30000, 30000],
    ]);

    const firstSponsorRewards = (await db.query<any>(
      "select member_id,gross,paid from public.bonuses where event_key=$1",
      [initial + ":rollup"],
    )).rows;
    assert.equal(firstSponsorRewards.length, 10);
    assert.deepEqual(new Set(firstSponsorRewards.map((row) => row.member_id)), new Set(sponsors.slice(0, 10)));
    assert.ok(firstSponsorRewards.every((row) => Number(row.gross) === 3000 && Number(row.paid) === 3000));

    const sponsorRewards = (await db.query<any>(
      "select member_id,gross,paid from public.bonuses where event_key=$1",
      [repeat + ":rollup"],
    )).rows;
    assert.equal(sponsorRewards.length, 10);
    assert.deepEqual(new Set(sponsorRewards.map((row) => row.member_id)), new Set(sponsors.slice(0, 10)));
    assert.ok(sponsorRewards.every((row) => Number(row.gross) === 2000 && Number(row.paid) === 2000));

    await db.exec("select private.settle_centers((now() at time zone 'Asia/Seoul')::date)");
    await db.exec("select private.settle_centers((now() at time zone 'Asia/Seoul')::date)");
    const centerRewards = (await db.query<any>(
      "select member_id,kind,count(*)::integer as records,sum(gross)::bigint as gross,sum(paid)::bigint as paid from public.bonuses where kind in ('center','center_referral') group by member_id,kind order by kind",
    )).rows;
    assert.deepEqual(centerRewards.map((row) => [row.member_id, row.kind, row.records, Number(row.gross), Number(row.paid)]), [
      [sponsors[0], "center", 2, 20000, 20000],
      [sponsors[1], "center_referral", 2, 5000, 5000],
    ]);

    const unintroducedBuyer = crypto.randomUUID();
    await db.query("insert into auth.users values($1,$2,$3)", [
      unintroducedBuyer,
      `${unintroducedBuyer}@example.invalid`,
      JSON.stringify({ name: "미추천 검증 회원", phone: "010-0000-0000" }),
    ]);
    await db.query("update public.members set reward_plan='legacy' where id=$1", [unintroducedBuyer]);
    const secondCenter = crypto.randomUUID();
    await db.query("insert into public.centers(id,name,owner_id) values($1,'미추천센터',$2)", [
      secondCenter,
      sponsors[10],
    ]);
    await db.query("update public.members set pv=300000,center_id=$2 where id=$1", [
      unintroducedBuyer,
      secondCenter,
    ]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [unintroducedBuyer]);
    await db.query("select public.buy_product($1,$2)", [product, crypto.randomUUID()]);
    await db.exec("select private.settle_centers((now() at time zone 'Asia/Seoul')::date)");
    await db.exec("select private.settle_centers((now() at time zone 'Asia/Seoul')::date)");
    const unpaid = (await db.query<any>("select amount from public.center_referral_unpaid")).rows;
    assert.deepEqual(unpaid.map((row) => Number(row.amount)), [3000]);
    const noRefCenterBonus = (await db.query<any>(
      "select gross,paid from public.bonuses where member_id=$1 and kind='center'",
      [sponsors[10]],
    )).rows;
    assert.deepEqual(noRefCenterBonus.map((row) => [Number(row.gross), Number(row.paid)]), [[12000, 12000]]);
    assert.equal((await db.query("select id from public.bonuses where kind like 'triangle%'")).rows.length, 0);
  } finally {
    await db.close();
  }
});

test("demo purchase immediately grants sponsor and center bonuses exactly once", () => {
  const data = seedDemo();
  data.purchases = data.purchases.filter((row) => row.member_id !== "demo-1");
  data.members.find((row) => row.id === "demo-0")!.referrer_id = "demo-2";
  const product = {
    id: crypto.randomUUID(), name: "검증 상품", description: "",
    pv_price: 300000, repeat_pv_price: 200000, active: true,
  };
  const order = crypto.randomUUID();
  const bought = demoCredit(data, "demo-1", "PV 상품 구매", order, product);
  const retried = demoCredit(bought, "demo-1", "PV 상품 구매", order, product);
  assert.deepEqual(
    retried.bonuses.filter((bonus) => bonus.event_key.startsWith(order)).map((bonus) =>
      [bonus.kind, bonus.gross, bonus.paid]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    [["center", 12000, 12000], ["center_referral", 3000, 3000],
      ["referral1", 30000, 30000], ["rollup", 3000, 3000]],
  );
  assert.equal(retried.centerSales?.length, 1);
  assert.equal(retried.centerSales?.[0].rewarded_instantly, true);
});
