import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("instant center split: initial/repeat, snapshot, cap exemption, unpaid and permissions", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role service_role bypassrls; create role authenticated; create schema auth;
   create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
   create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
   grant usage on schema auth to authenticated,anon; grant execute on function auth.uid() to authenticated,anon;`);
    for (const f of (await readdir("supabase/migrations"))
      .filter((f) => f.endsWith(".sql"))
      .sort())
      await db.exec(await readFile(`supabase/migrations/${f}`, "utf8"));
    await db.exec("update public.products set active=true where reward_plan='legacy'");
    const [owner, ref, buyer, admin] = Array.from({ length: 4 }, () =>
      crypto.randomUUID(),
    );
    for (const id of [owner, ref, buyer, admin])
      await db.query("insert into auth.users values($1,$2,$3)", [
        id,
        `${id}@example.com`,
        JSON.stringify({ name: "검증", phone: "010-0000-0000" }),
      ]);
    await db.exec("update public.members set reward_plan='legacy'");
    await db.query("update public.members set role='admin' where id=$1", [
      admin,
    ]);
    await db.query(
      "update public.members set bonus_limit=1500000,bonus_paid=1500000 where id=any($1::uuid[])",
      [[owner, ref]],
    );
    await db.query("update public.members set referrer_id=$1 where id=$2", [
      ref,
      owner,
    ]);
    const center = crypto.randomUUID();
    await db.query(
      "insert into public.centers(id,name,owner_id) values($1,'검증센터',$2)",
      [center, owner],
    );
    await db.query(
      "update public.members set center_id=$1,pv=900000 where id=$2",
      [center, buyer],
    );
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      buyer,
    ]);
    const product = (
      await db.query<any>("select id from public.products where reward_plan='legacy' limit 1")
    ).rows[0].id;
    for (let i = 0; i < 3; i++) {
      const request = crypto.randomUUID();
      await db.query("select public.buy_product($1,$2)", [product, request]);
      await db.query("select public.buy_product($1,$2)", [product, request]);
      if (i === 1)
        await db.query(
          "update public.members set referrer_id=null where id=$1",
          [owner],
        );
    }
    assert.equal(
      (await db.query("select * from private.center_sales")).rows.length,
      3,
    );
    const instant = (await db.query<any>(
      "select kind,count(*)::integer as records,sum(paid)::bigint as paid from public.bonuses where kind in ('center','center_referral') group by kind order by kind",
    )).rows.map((row) => [row.kind, row.records, Number(row.paid)]);
    assert.deepEqual(instant, [["center", 3, 28000], ["center_referral", 2, 5000]]);
    assert.equal((await db.query<any>(
      "select count(*)::integer as records from private.center_sales where rewarded_instantly",
    )).rows[0].records, 3);
    // Move fixtures to a closed day. Production purchases are never rewritten.
    await db.exec(
      "update private.center_sales set day=(now() at time zone 'Asia/Seoul')::date-1; update public.purchases set created_at=now()-interval '1 day';",
    );
    await db.exec(
      "select private.close_due((now() at time zone 'Asia/Seoul')::date-1); select private.close_due((now() at time zone 'Asia/Seoul')::date-1)",
    );
    const rows = (await db.query<any>(
      "select kind,count(*)::integer as records,sum(paid)::bigint as paid,sum(expired)::bigint as expired from public.bonuses where kind in ('center','center_referral') group by kind order by kind",
    )).rows;
    assert.deepEqual(
      rows.map((r) => [r.kind, r.records, Number(r.paid), Number(r.expired)]),
      [
        ["center", 3, 28000, 0],
        ["center_referral", 2, 5000, 0],
      ],
    );
    const unpaid = (
      await db.query<any>("select * from public.center_referral_unpaid")
    ).rows;
    assert.equal(unpaid.length, 1);
    assert.equal(Number(unpaid[0].amount), 2000);
    assert.equal(Number(unpaid[0].sales_pv), 200000);
    for (const id of [owner, ref])
      assert.equal(
        Number(
          (
            await db.query<any>(
              "select bonus_paid from public.members where id=$1",
              [id],
            )
          ).rows[0].bonus_paid,
        ),
        1500000,
      );
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      buyer,
    ]);
    await db.exec("set role authenticated");
    assert.equal(
      (await db.query("select * from public.center_referral_unpaid")).rows
        .length,
      0,
    );
    assert.equal(
      Number(
        (await db.query<any>("select public.my_bonus_total() total")).rows[0]
          .total,
      ),
      0,
    );
    const unusedCenter = crypto.randomUUID();
    await db.exec("reset role");
    await db.query(
      "insert into public.centers(id,name,owner_id) values($1,'미사용센터',$2)",
      [unusedCenter, buyer],
    );
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      buyer,
    ]);
    await db.exec("set role authenticated");
    await assert.rejects(db.query("select public.admin_center_stats()"), /관리자/);
    await assert.rejects(db.query("select public.update_center($1,'거부',$2)",[center,buyer]), /관리자/);
    await assert.rejects(
      db.query("select public.delete_center($1)", [unusedCenter]),
      /관리자/,
    );
    await assert.rejects(
      db.query("select private.settle_centers(current_date-1)"),
      /permission denied/,
    );
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      admin,
    ]);
    await db.exec("set role authenticated");
    assert.equal(
      (await db.query("select * from public.center_referral_unpaid")).rows
        .length,
      1,
    );
    const stats=(await db.query<any>("select public.admin_center_stats() stats")).rows[0].stats;
    assert.equal(Number(stats[0].sales_pv),700000);
    await assert.rejects(db.query("select public.update_center($1,'테스트',$2)",[center,admin]),/정상 회원/);
    await assert.rejects(
      db.query("select public.delete_center($1)", [center]),
      /소속 회원/,
    );
    await db.query("select public.delete_center($1)", [unusedCenter]);
    assert.equal(
      Number(
        (await db.query<any>("select count(*) count from public.centers where id=$1", [
          unusedCenter,
        ])).rows[0].count,
      ),
      0,
    );
    await db.query("select public.update_center($1,'수정센터',$2)",[center,buyer]);
    assert.equal((await db.query<any>('select name from public.centers where id=$1',[center])).rows[0].name,'수정센터');
    await db.exec('reset role');
    assert.equal((await db.query<any>('select distinct owner_id from private.center_sales')).rows[0].owner_id,owner);
    await db.query("update public.members set center_id=null where id=$1", [buyer]);
    await db.exec('set role authenticated');
    await db.query("select public.delete_center($1)", [center]);
    await db.query("select public.delete_center($1)", [center]);
    await assert.rejects(
      db.query("select public.update_center($1,'다시 수정',$2)", [center, buyer]),
      /센터를 찾을 수 없습니다/,
    );
    assert.equal((await db.query<any>(
      "select count(*)::integer as count from public.centers where id=$1", [center],
    )).rows[0].count, 0, "archived centers are absent from the active admin listing");
    await db.exec('reset role');
    assert.ok((await db.query<any>(
      "select deleted_at from public.centers where id=$1", [center],
    )).rows[0].deleted_at, "the historical center row remains");
    assert.equal((await db.query<any>(
      "select count(*)::integer as count from private.center_sales where center_id=$1", [center],
    )).rows[0].count, 3);
    assert.equal((await db.query<any>(
      "select count(*)::integer as count from public.center_referral_unpaid where center_id=$1", [center],
    )).rows[0].count, 1);
    await assert.rejects(
      db.query("update public.members set center_id=$1 where id=$2", [center, buyer]),
      /선택한 센터/,
    );
    await assert.rejects(
      db.query("select private.signup_placement('','','',$1)", [center]),
      /선택한 센터/,
    );
    await db.query("insert into public.centers(name,owner_id) values('수정센터',$1)", [buyer]);
    await db.exec('set role authenticated');
    await assert.rejects(
      db.query("insert into public.center_referral_unpaid default values"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});

test("the daily close settles pre-change center sales without paying new sales twice", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role service_role bypassrls; create role authenticated; create schema auth;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon; grant execute on function auth.uid() to authenticated,anon;`);
    const migrations = (await readdir("supabase/migrations")).filter((file) => file.endsWith(".sql")).sort();
    const latest = migrations.find((file) => file.endsWith("_realtime_network_bonuses.sql"))!;
    for (const file of migrations.filter((file) => file < latest))
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    const [owner, introducer, buyer, center] = Array.from({ length: 4 }, () => crypto.randomUUID());
    for (const id of [owner, introducer, buyer])
      await db.query("insert into auth.users values($1,$2,$3)", [id, `${id}@example.invalid`,
        JSON.stringify({ name: "검증 회원", phone: "010-0000-0000" })]);
    await db.exec("update public.products set active=true where reward_plan='legacy'");
    await db.query("update public.members set reward_plan='legacy',pv=600000 where id=$1", [buyer]);
    await db.query("update public.members set bonus_limit=1000000 where id=any($1::uuid[])", [[owner, introducer]]);
    await db.query("update public.members set referrer_id=$2 where id=$1", [owner, introducer]);
    await db.query("insert into public.centers(id,name,owner_id) values($1,'검증센터',$2)", [center, owner]);
    await db.query("update public.members set center_id=$2 where id=$1", [buyer, center]);
    const product = (await db.query<{ id: string }>(
      "select id from public.products where reward_plan='legacy' limit 1",
    )).rows[0].id;
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [buyer]);
    await db.query("select public.buy_product($1,$2)", [product, crypto.randomUUID()]);
    assert.equal((await db.query("select id from public.bonuses where kind='center'")).rows.length, 0);

    await db.exec(await readFile(`supabase/migrations/${latest}`, "utf8"));
    await db.query("select public.buy_product($1,$2)", [product, crypto.randomUUID()]);
    const beforeClose = (await db.query<any>(
      "select kind,sum(paid)::bigint as paid from public.bonuses where kind in ('center','center_referral') group by kind order by kind",
    )).rows.map((row) => [row.kind, Number(row.paid)]);
    assert.deepEqual(beforeClose, [["center", 8000], ["center_referral", 2000]]);
    assert.deepEqual((await db.query<any>(
      "select rewarded_instantly from private.center_sales order by pv desc",
    )).rows.map((row) => row.rewarded_instantly), [false, true]);

    await db.exec("select private.settle_centers((now() at time zone 'Asia/Seoul')::date)");
    await db.exec("select private.settle_centers((now() at time zone 'Asia/Seoul')::date)");
    const afterClose = (await db.query<any>(
      "select kind,count(*)::integer as records,sum(paid)::bigint as paid from public.bonuses where kind in ('center','center_referral') group by kind order by kind",
    )).rows.map((row) => [row.kind, row.records, Number(row.paid)]);
    assert.deepEqual(afterClose, [["center", 2, 20000], ["center_referral", 2, 5000]]);
  } finally {
    await db.close();
  }
});
