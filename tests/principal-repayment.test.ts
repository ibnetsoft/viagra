import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("principal repayment starts the day after a new member's purchase, stops at 100%, and uses the shared cap", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role service_role bypassrls;create role authenticated;create schema auth;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;`);
    for (const file of (await readdir("supabase/migrations")).filter((name) => name.endsWith(".sql")).sort())
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));

    const oldMember = crypto.randomUUID();
    const newMember = crypto.randomUUID();
    const meta = JSON.stringify({ name: "원금상환 검증", phone: "010-0000-0000", postcode: "04524", address: "서울 테스트" });
    for (const id of [oldMember, newMember])
      await db.query("insert into auth.users values($1,$2,$3)", [id, `${id}@example.invalid`, meta]);
    await db.query("update public.members set pv=1000000 where id=any($1::uuid[])", [[oldMember, newMember]]);
    const product = (await db.query<{ id: string }>(
      "select id from public.products where reward_plan='tier_2026' and pv_price=1000000 limit 1",
    )).rows[0].id;
    const login = async (id: string) => {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
      await db.exec("set role authenticated");
    };
    const oldOrder = crypto.randomUUID();
    const newOrder = crypto.randomUUID();
    await login(oldMember);
    await db.query("select public.buy_product($1,$2)", [product, oldOrder]);
    await login(newMember);
    await db.query("select public.buy_product($1,$2)", [product, newOrder]);
    await db.exec("reset role");

    // Simulate the activation boundary and a purchase made 60 days earlier.
    await db.exec(`update private.principal_repayment_policy set effective_at=now()-interval '65 days';
      update public.members set created_at=now()-interval '70 days' where id='${oldMember}';
      update public.members set created_at=now()-interval '62 days',bonus_limit=50000,bonus_paid=0 where id='${newMember}';
      update public.purchases set created_at=now()-interval '60 days' where id in ('${oldOrder}','${newOrder}');`);
    await db.exec("select private.close_due((now() at time zone 'Asia/Seoul')::date-61)");
    assert.equal((await db.query("select id from public.bonuses where kind='principal_repayment'")).rows.length, 0);
    await db.exec("select private.close_due((now() at time zone 'Asia/Seoul')::date-60)");
    const first = (await db.query<{ gross: number; paid: number; event_key: string }>(
      "select gross,paid,event_key from public.bonuses where kind='principal_repayment'",
    )).rows;
    assert.equal(first.length, 1);
    assert.equal(Number(first[0].gross), 20000);
    assert.equal(Number(first[0].paid), 20000);
    assert.ok(first[0].event_key.includes(newOrder));

    await db.exec("select private.close_due((now() at time zone 'Asia/Seoul')::date-1)");
    const totals = (await db.query<{ member_id: string; entries: number; gross: number; paid: number; expired: number }>(
      `select member_id,count(*)::integer entries,sum(gross)::bigint gross,
        sum(paid)::bigint paid,sum(expired)::bigint expired
       from public.bonuses where kind='principal_repayment' group by member_id`,
    )).rows;
    assert.equal(totals.length, 1);
    assert.equal(totals[0].member_id, newMember);
    assert.equal(Number(totals[0].entries), 50);
    assert.equal(Number(totals[0].gross), 1000000);
    assert.equal(Number(totals[0].paid), 50000);
    assert.equal(Number(totals[0].expired), 950000);
    await db.exec("select private.close_due((now() at time zone 'Asia/Seoul')::date-1)");
    assert.equal((await db.query("select id from public.bonuses where kind='principal_repayment'")).rows.length, 50);
    await login(newMember);
    await assert.rejects(
      db.query("select private.settle_principal_repayment_day((now() at time zone 'Asia/Seoul')::date-1)"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});
