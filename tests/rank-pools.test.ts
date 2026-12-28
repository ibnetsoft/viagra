import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { rank, type Member, type Purchase } from "../src/lib/domain";

test("head shares the team pool once and separately receives the head pool", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role service_role bypassrls;create role authenticated;create schema auth;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;`);
    for (const file of (await readdir("supabase/migrations"))
      .filter((f) => f.endsWith(".sql"))
      .sort())
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    await db.exec("update private.rank_policy set effective_day=(now() at time zone 'Asia/Seoul')::date");
    const ids = Array.from({ length: 21 }, () => crypto.randomUUID());
    for (const id of ids)
      await db.query("insert into auth.users values($1,$2,$3)", [
        id,
        `${id}@example.com`,
        JSON.stringify({
          bank_name: "KB국민은행",
          account_number: "000000000000",
          account_holder: "테스트 회원",
          name: "회원",
          phone: "010-0000-0000",
          postcode: "04524",
          address: "서울 테스트",
        }),
      ]);
    await db.exec("update public.members set bonus_limit=1500000");
    // The head has only three referrals: union must include it even without five direct agents.
    for (let team = 1; team <= 3; team++) {
      await db.query("update public.members set referrer_id=$1 where id=$2", [
        ids[0],
        ids[team],
      ]);
      for (let child = 0; child < 5; child++)
        await db.query("update public.members set referrer_id=$1 where id=$2", [
          ids[team],
          ids[4 + (team - 1) * 5 + child],
        ]);
    }
    await db.query(
      "insert into public.purchases(id,member_id,kind,cash,pv,cap_added,recipient,phone,address,note,created_by,created_at,payment_method,pv_spent,product_id) values($1,$2,'repeat',0,200000,1500000,'회원','010-0000-0000','서울','테스트',$2,now()-interval '1 day','pv',200000,'caa14000-0000-4000-8000-000000000001')",
      [crypto.randomUUID(), ids[20]],
    );
    const close = () =>
      db.exec(
        "select private.close_day((now() at time zone 'Asia/Seoul')::date-1)",
      );
    await close();
    await close();
    let rows = (
      await db.query<{ member_id: string; kind: string; paid: number }>(
        "select member_id,kind,paid from public.bonuses",
      )
    ).rows;
    assert.equal(rows.filter((r) => r.kind === "team").length, 4);
    assert.equal(rows.filter((r) => r.kind === "head").length, 1);
    assert.equal(
      Number(
        rows.find((r) => r.member_id === ids[0] && r.kind === "team")?.paid,
      ),
      10000,
    );
    assert.equal(
      Number(
        rows.find((r) => r.member_id === ids[0] && r.kind === "head")?.paid,
      ),
      20000,
    );
    // Qualifying for both ranks still counts the head only once in the lower pool.
    for (const id of ids.slice(19))
      await db.query("update public.members set referrer_id=$1 where id=$2", [
        ids[0],
        id,
      ]);
    await db.exec(
      "delete from public.bonuses;delete from private.daily_closes;update public.members set bonus_paid=0",
    );
    await close();
    rows = (await db.query("select member_id,kind,paid from public.bonuses"))
      .rows as typeof rows;
    assert.equal(rows.filter((r) => r.kind === "team").length, 4);
    assert.equal(rows.filter((r) => r.member_id === ids[0]).length, 2);
  } finally {
    await db.close();
  }
});

test("five sponsor-leg ranks and 4:3:1:1:1 monthly sharing", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role service_role bypassrls;create role authenticated;create schema auth;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;`);
    for (const file of (await readdir("supabase/migrations"))
      .filter((f) => f.endsWith(".sql")).sort())
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));

    // Binary sponsor tree: director, 2 mentors, 4 curators, 8 consultants,
    // 16 advisors and 32 purchasing leaves.
    const ids = Array.from({ length: 63 }, () => crypto.randomUUID());
    const metadata = JSON.stringify({ name: "직급 검증", phone: "010-0000-0000", postcode: "04524", address: "서울 테스트" });
    await db.query(`insert into auth.users(id,email,raw_user_meta_data)
      select id,id::text||'@example.invalid',$2::jsonb from unnest($1::uuid[]) id`, [ids, metadata]);
    await db.query(`update public.members m set sponsor_id=x.parent,position=x.pos
      from unnest($1::uuid[],$2::uuid[],$3::text[]) x(id,parent,pos) where m.id=x.id`, [
      ids.slice(1), ids.slice(1).map((_, i) => ids[Math.floor(i / 2)]),
      ids.slice(1).map((_, i) => i % 2 ? "R" : "L"),
    ]);
    await db.exec("update public.members set bonus_limit=100000000");
    const month = (await db.query<{ month: string }>(
      "select (date_trunc('month',now() at time zone 'Asia/Seoul')-interval '1 month')::date as month",
    )).rows[0].month;
    await db.query("update private.rank_policy set effective_day=$1", [month]);
    const leaves = ids.slice(31);
    const addSales = (count: number) => db.query(`insert into public.purchases
      (id,member_id,kind,cash,pv,cap_added,recipient,phone,address,note,created_by,
       created_at,payment_method,pv_spent,product_id)
      select gen_random_uuid(),leaf,'repeat',0,5000000,10000000,'회원','010-0000-0000',
        '서울 테스트','직급 검증',leaf,($2::date+interval '14 days') at time zone 'Asia/Seoul',
        'pv',5000000,'caa14000-0000-4000-8000-000000000105'::uuid
      from unnest($1::uuid[]) leaf cross join generate_series(1,$3)`, [leaves, month, count]);
    await addSales(5);
    assert.equal(Number((await db.query<{ level: number }>(
      "select level from private.rank_levels((now() at time zone 'Asia/Seoul')::date) where member_id=$1", [ids[15]],
    )).rows[0].level), 0, "25 million PV on each leg is below the advisor threshold");
    await addSales(1);

    const levels = (await db.query<{ member_id: string; level: number }>(
      "select member_id,level from private.rank_levels((now() at time zone 'Asia/Seoul')::date)",
    )).rows;
    for (const [level, count] of [[5, 1], [4, 2], [3, 4], [2, 8], [1, 16], [0, 32]])
      assert.equal(levels.filter((row) => Number(row.level) === level).length, count);
    const members = (await db.query<Member>("select * from public.members")).rows;
    const purchases = (await db.query<Purchase>("select * from public.purchases")).rows;
    assert.equal(rank(members.find((m) => m.id === ids[0])!, members, [], purchases), "디렉터");
    assert.equal(rank(members.find((m) => m.id === ids[15])!, members, [], purchases), "어드바이저");

    await db.query("update public.members set bonus_limit=1000000 where id=$1", [ids[0]]);
    await db.query("select private.close_due(($1::date+interval '1 month'-interval '1 day')::date)", [month]);
    const bands = (await db.query<{ kind: string; gross: number; paid: number; recipients: number }>(
      "select kind,sum(gross)::bigint gross,sum(paid)::bigint paid,count(*)::integer recipients from public.bonuses where kind like 'rank_%' group by kind order by kind",
    )).rows;
    assert.deepEqual(bands.map((row) => [row.kind, Number(row.gross), row.recipients]), [
      ["rank_advisor", 38400000, 31],
      ["rank_consultant", 28800000, 15],
      ["rank_curator", 9600000, 7],
      ["rank_director", 9600000, 1],
      ["rank_mentor", 9600000, 3],
    ]);
    assert.equal(Number((await db.query<{ bonus_paid: number }>(
      "select bonus_paid from public.members where id=$1", [ids[0]],
    )).rows[0].bonus_paid), 1000000, "all rank bands share the member's payout cap");
    await db.query("select private.close_due(($1::date+interval '1 month'-interval '1 day')::date)", [month]);
    assert.equal(Number((await db.query<{ count: number }>(
      "select count(*)::integer as count from public.bonuses where kind like 'rank_%'",
    )).rows[0].count), 57, "monthly close is idempotent");
    assert.equal(Number((await db.query<{ count: number }>(
      "select count(*)::integer as count from public.bonuses where kind in ('team','head')",
    )).rows[0].count), 0, "new sales do not create legacy daily rank awards");
  } finally {
    await db.close();
  }
});
