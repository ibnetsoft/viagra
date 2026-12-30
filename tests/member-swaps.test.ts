import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("1:1 fee-free swaps share spendable bonus with withdrawals", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role service_role bypassrls;create role authenticated;create schema auth;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;`);
    for (const file of (await readdir("supabase/migrations")).filter((name) => name.endsWith(".sql")).sort())
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    const [admin, member, recipient, outsider] = Array.from({ length: 4 }, () => crypto.randomUUID());
    for (const id of [admin, member, recipient, outsider])
      await db.query("insert into auth.users values($1,$2,$3)", [id, `${id}@example.invalid`, JSON.stringify({ name: "검증 회원", phone: "010-0000-0000" })]);
    await db.query("update public.members set role='admin' where id=$1", [admin]);
    await db.query("update public.members set pv=50000,bonus_limit=1000000,bonus_paid=100000,bank_name='신한은행',account_number='000123456789',account_holder='검증 회원' where id=$1", [member]);
    await db.query("insert into public.bonuses(member_id,event_key,kind,gross,paid,expired) values($1,'swap-seed','referral1',100000,100000,0)", [member]);
    const recipientUsername = (await db.query<{ username: string }>("select username from public.members where id=$1", [recipient])).rows[0].username;
    const login = async (id: string) => {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
      await db.exec("set role authenticated");
    };
    await login(member);
    const bonusToPv = crypto.randomUUID();
    await db.query("select public.swap_member_assets($1,'bonus_to_pv',30000)", [bonusToPv]);
    await db.query("select public.swap_member_assets($1,'bonus_to_pv',30000)", [bonusToPv]);
    await assert.rejects(db.query("select public.swap_member_assets($1,'bonus_to_pv',30001)", [bonusToPv]), /이미 사용된/);
    assert.equal((await db.query<{ withdrawal_available: number }>("select private.withdrawal_available($1)", [member])).rows[0].withdrawal_available, 70000);
    const pvToBonus = crypto.randomUUID();
    await db.query("select public.swap_member_assets($1,'pv_to_bonus',20000)", [pvToBonus]);
    assert.equal((await db.query<{ withdrawal_available: number }>("select private.withdrawal_available($1)", [member])).rows[0].withdrawal_available, 90000);
    assert.deepEqual((await db.query<any>("select pv,bonus_paid,bonus_limit from public.members where id=$1", [member])).rows[0],
      { pv: 60000, bonus_paid: 100000, bonus_limit: 1000000 });
    await db.query("select public.request_withdrawal(80000,'전환 후 출금')");
    await assert.rejects(db.query("select public.swap_member_assets($1,'bonus_to_pv',20000)", [crypto.randomUUID()]), /부족/);
    await assert.rejects(db.query("select public.transfer_member_asset($1,$2,'bonus',10001)", [crypto.randomUUID(), recipientUsername]), /부족/);
    assert.equal((await db.query<{ withdrawal_available: number }>("select private.withdrawal_available($1)", [member])).rows[0].withdrawal_available, 10000);
    await db.query("select public.transfer_member_asset($1,$2,'bonus',10000)", [crypto.randomUUID(), recipientUsername]);
    assert.equal((await db.query<{ withdrawal_available: number }>("select private.withdrawal_available($1)", [member])).rows[0].withdrawal_available, 0);
    assert.equal((await db.query<{ member_page_data: any }>("select public.member_page_data('bonuses')")).rows[0].member_page_data.memberSwaps.length, 2);
    await login(recipient);
    assert.equal((await db.query("select * from public.member_swaps")).rows.length, 0);
    await login(outsider);
    assert.equal((await db.query("select * from public.member_swaps")).rows.length, 0);
    await login(admin);
    await assert.rejects(db.query("select public.swap_member_assets($1,'pv_to_bonus',1)", [crypto.randomUUID()]), /전환할 수 없는/);
    assert.equal((await db.query<{ admin_workspace_data: any }>("select public.admin_workspace_data()")).rows[0].admin_workspace_data.memberSwaps.length, 2);
  } finally {
    await db.close();
  }
});
