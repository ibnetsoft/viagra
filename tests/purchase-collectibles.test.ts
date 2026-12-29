import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { demoCredit, seedDemo } from "../src/lib/demo";
import { demoProducts } from "../src/lib/member-data";

test("confirmed PV purchases grant the matching items once per order", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role service_role bypassrls;create role authenticated;create schema auth;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;`);
    for (const file of (await readdir("supabase/migrations")).filter((name) => name.endsWith(".sql")).sort())
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    const [admin, member] = [crypto.randomUUID(), crypto.randomUUID()];
    for (const id of [admin, member])
      await db.query("insert into auth.users values($1,$2,$3)", [id, `${id}@example.invalid`, JSON.stringify({ name: "검증 회원", phone: "010-0000-0000" })]);
    await db.query("update public.members set role='admin' where id=$1", [admin]);
    const login = (id: string) => db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    const counts = async () => {
      const row = (await db.query<any>("select lucky_bag_count,treasure_box_count from public.members where id=$1", [member])).rows[0];
      return [row.lucky_bag_count, row.treasure_box_count];
    };
    let previous = [0, 0];
    for (const [pv, expected] of [
      [500000, [0, 0]],
      [1000000, [0, 0]],
      [2000000, [1, 0]],
      [3000000, [3, 0]],
      [5000000, [6, 1]],
      [5000000, [9, 2]],
    ] as const) {
      await login(admin);
      await db.query("select public.credit_tier($1,$2,'입금 확인',$3)", [member, crypto.randomUUID(), pv]);
      assert.deepEqual(await counts(), previous);
      const product = (await db.query<any>("select id from public.products where active and pv_price=$1", [pv])).rows[0].id;
      const order = crypto.randomUUID();
      await login(member);
      await db.query("select public.buy_product($1,$2)", [product, order]);
      await db.query("select public.buy_product($1,$2)", [product, order]);
      assert.deepEqual(await counts(), expected);
      previous = [...expected];
    }
    assert.equal(Number((await db.query<any>("select count(*) as n from public.purchases where member_id=$1", [member])).rows[0].n), 6);
    assert.equal(Number((await db.query<any>("select count(*) as n from public.audits where action='상품구매 보유품 지급'")).rows[0].n), 4);
  } finally {
    await db.close();
  }
});

test("demo purchases use the same gifts and ignore request retries", () => {
  let data = seedDemo();
  const member = data.members.find((m) => m.id === "demo-0")!;
  member.pv = 20_000_000;
  for (const [pv, bags, boxes] of [[1000000, 0, 0], [2000000, 1, 0], [3000000, 3, 0], [5000000, 6, 1]] as const) {
    const product = demoProducts.find((p) => p.pv_price === pv)!;
    const request = crypto.randomUUID();
    data = demoCredit(data, member.id, "PV 상품 구매", request, product);
    data = demoCredit(data, member.id, "PV 상품 구매", request, product);
    const current = data.members.find((m) => m.id === member.id)!;
    assert.deepEqual([current.lucky_bag_count, current.treasure_box_count], [bags, boxes]);
  }
});
