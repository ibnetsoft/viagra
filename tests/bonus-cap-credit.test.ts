import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { demoCreditBonusCap, seedDemo } from "../src/lib/demo";

test("admin adds bonus capacity once without a PV topup or payout", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role service_role bypassrls;create role authenticated;create schema auth;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;`);
    for (const file of (await readdir("supabase/migrations")).filter((name) => name.endsWith(".sql")).sort())
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    const [admin, member, suspended] = Array.from({ length: 3 }, () => crypto.randomUUID());
    for (const id of [admin, member, suspended])
      await db.query("insert into auth.users values($1,$2,$3)", [id, `${id}@example.invalid`, JSON.stringify({ name: "검증 회원", phone: "010-0000-0000" })]);
    await db.query("update public.members set role='admin' where id=$1", [admin]);
    await db.query("update public.members set status='suspended' where id=$1", [suspended]);
    const login = async (id: string) => {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
      await db.exec("set role authenticated");
    };
    const request = crypto.randomUUID();
    await login(admin);
    await db.query("select public.credit_bonus_cap($1,$2,$3,$4)", [member, request, 500000, "리더 한도 추가"]);
    await db.query("select public.credit_bonus_cap($1,$2,$3,$4)", [member, request, 500000, "리더 한도 추가"]);
    await assert.rejects(db.query("select public.credit_bonus_cap($1,$2,$3,$4)", [member, request, 600000, "리더 한도 추가"]), /이미 사용된 요청/);
    await assert.rejects(db.query("select public.credit_bonus_cap($1,$2,$3,$4)", [member, crypto.randomUUID(), 0, "리더 한도 추가"]), /추가 금액/);
    await assert.rejects(db.query("select public.credit_bonus_cap($1,$2,$3,$4)", [suspended, crypto.randomUUID(), 1000, "리더 한도 추가"]), /추가할 수 없는 회원/);
    await assert.rejects(db.query("select public.credit_bonus_cap($1,$2,$3,$4)", [admin, crypto.randomUUID(), 1000, "리더 한도 추가"]), /추가할 수 없는 회원/);
    await assert.rejects(db.query("insert into public.bonus_cap_credits(id,member_id,amount,note,created_by) values($1,$2,1,'직접 입력',$3)", [crypto.randomUUID(), member, admin]), /permission denied/);
    const row = (await db.query<any>("select pv,bonus_limit,bonus_paid from public.members where id=$1", [member])).rows[0];
    assert.deepEqual([Number(row.pv), Number(row.bonus_limit), Number(row.bonus_paid)], [0, 500000, 0]);
    assert.equal((await db.query("select * from public.bonus_cap_credits")).rows.length, 1);
    assert.equal((await db.query("select * from public.pv_topups")).rows.length, 0);
    assert.equal((await db.query("select * from public.bonuses")).rows.length, 0);
    await login(member);
    await assert.rejects(db.query("select public.credit_bonus_cap($1,$2,$3,$4)", [member, crypto.randomUUID(), 1000, "부당한 추가"]), /관리자 권한/);
    assert.equal((await db.query("select * from public.bonus_cap_credits")).rows.length, 0);
  } finally {
    await db.close();
  }
});

test("demo bonus capacity matches the live operation and is idempotent", () => {
  const initial = seedDemo();
  const request = crypto.randomUUID();
  const updated = demoCreditBonusCap(initial, "demo-0", request, 500000, "리더 한도 추가");
  assert.equal(updated.members[0].bonus_limit, initial.members[0].bonus_limit + 500000);
  assert.equal(updated.members[0].pv, initial.members[0].pv);
  assert.equal(updated.members[0].bonus_paid, initial.members[0].bonus_paid);
  assert.equal(demoCreditBonusCap(updated, "demo-0", request, 500000, "리더 한도 추가").bonusCapCredits?.length, 1);
});
