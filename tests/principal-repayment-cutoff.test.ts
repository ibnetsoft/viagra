import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("the first intended member receives the due repayment and sees it in her wallet", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role service_role bypassrls;create role authenticated;create schema auth;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;`);
    const correction = "20261231021831_include_first_principal_member.sql";
    for (const file of (await readdir("supabase/migrations")).filter((name) => name.endsWith(".sql") && name !== correction).sort())
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));

    const member = "492a1b80-4fd5-41ac-b451-45212fe634d9";
    await db.query("insert into auth.users values($1,'first@example.invalid',$2)", [member,
      JSON.stringify({ name: "고운정", phone: "010-0000-0000", postcode: "04524", address: "서울 테스트" })]);
    await db.query("update public.members set pv=2000000,created_at=now()-interval '3 days' where id=$1", [member]);
    const product = (await db.query<{ id: string }>(
      "select id from public.products where reward_plan='tier_2026' and pv_price=2000000 limit 1",
    )).rows[0].id;
    const order = crypto.randomUUID();
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [member]);
    await db.exec("set role authenticated");
    await db.query("select public.buy_product($1,$2)", [product, order]);
    await db.exec("reset role");
    await db.query("update public.purchases set created_at=now()-interval '1 day' where id=$1", [order]);

    const script = await readFile(`supabase/migrations/${correction}`, "utf8");
    await db.exec(script);
    const credited = (await db.query<{ gross: number; paid: number; event_key: string }>(
      "select gross,paid,event_key from public.bonuses where member_id=$1 and kind='principal_repayment'", [member],
    )).rows;
    assert.equal(credited.length, 1);
    assert.equal(Number(credited[0].gross), 40000);
    assert.equal(Number(credited[0].paid), 40000);
    assert.ok(credited[0].event_key.includes(order));
    await db.exec(script);
    assert.equal((await db.query("select id from public.bonuses where kind='principal_repayment'")).rows.length, 1);

    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [member]);
    await db.exec("set role authenticated");
    const wallet = (await db.query<{ member_page_data: { bonuses: { kind: string; paid: number }[] } }>(
      "select public.member_page_data('bonuses')",
    )).rows[0].member_page_data;
    assert.equal(wallet.bonuses.find((bonus) => bonus.kind === "principal_repayment")?.paid, 40000);
  } finally {
    await db.close();
  }
});
