import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("a member reports a deposit and only admin approval credits PV once", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role service_role bypassrls;create role authenticated;create schema auth;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;`);
    for (const file of (await readdir("supabase/migrations")).filter((name) => name.endsWith(".sql")).sort())
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    const [admin, member, other] = Array.from({ length: 3 }, () => crypto.randomUUID());
    for (const id of [admin, member, other])
      await db.query("insert into auth.users values($1,$2,$3)", [id, `${id}@example.invalid`, JSON.stringify({ name: "검증 회원", phone: "010-0000-0000" })]);
    await db.query("update public.members set role='admin' where id=$1", [admin]);
    const login = async (id: string) => {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
      await db.exec("set role authenticated");
    };
    await login(member);
    await assert.rejects(db.query("select public.request_deposit('홍길동',1234567)"), /신청 가능한 입금액/);
    const id = (await db.query<{ request_deposit: string }>("select public.request_deposit('홍길동',3300000)")).rows[0].request_deposit;
    await assert.rejects(db.query("select public.request_deposit('홍길동',3300000)"), /duplicate key/);
    const own = (await db.query<{ member_page_data: any }>("select public.member_page_data('bonuses')")).rows[0].member_page_data;
    assert.equal(own.depositRequests.length, 1);
    assert.equal(own.depositRequests[0].pv, 3000000);
    await assert.rejects(db.query("select public.process_deposit($1,'approved','')", [id]), /관리자/);
    await login(other);
    assert.equal((await db.query("select * from public.deposit_requests")).rows.length, 0);
    assert.equal((await db.query<{ member_page_data: any }>("select public.member_page_data('bonuses')")).rows[0].member_page_data.depositRequests.length, 0);
    await login(admin);
    const adminData = (await db.query<{ admin_workspace_data: any }>("select public.admin_workspace_data()" )).rows[0].admin_workspace_data;
    assert.equal(adminData.depositRequests.length, 1);
    await db.query("select public.process_deposit($1,'approved','통장 확인')", [id]);
    await assert.rejects(db.query("select public.process_deposit($1,'approved','재처리')", [id]), /이미 처리/);
    assert.deepEqual((await db.query<{ pv: number; cash: number }>("select pv,cash from public.pv_topups where id=$1", [id])).rows[0], { pv: 3000000, cash: 3300000 });
    await login(member);
    assert.equal((await db.query<{ pv: number }>("select pv from public.members where id=$1", [member])).rows[0].pv, 3000000);
    const rejected = (await db.query<{ request_deposit: string }>("select public.request_deposit('홍길동',1100000)")).rows[0].request_deposit;
    await login(admin);
    await db.query("select public.process_deposit($1,'rejected','입금 없음')", [rejected]);
    assert.equal((await db.query("select * from public.pv_topups where id=$1", [rejected])).rows.length, 0);
  } finally {
    await db.close();
  }
});
