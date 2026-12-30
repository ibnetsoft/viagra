import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("P2P transfers move bonus, PV and collectibles once without changing payout caps", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role service_role bypassrls;create role authenticated;create schema auth;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;`);
    for (const file of (await readdir("supabase/migrations")).filter((name) => name.endsWith(".sql")).sort())
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    const [admin, sender, recipient, outsider] = Array.from({ length: 4 }, () => crypto.randomUUID());
    for (const id of [admin, sender, recipient, outsider])
      await db.query("insert into auth.users values($1,$2,$3)", [id, `${id}@example.invalid`, JSON.stringify({ name: "검증 회원", phone: "010-0000-0000" })]);
    await db.query("update public.members set role='admin' where id=$1", [admin]);
    await db.query("update public.members set pv=10000,lucky_bag_count=5,treasure_box_count=2,bonus_limit=1000000,bonus_paid=100000,bank_name='신한은행',account_number='000123456789',account_holder='검증 회원' where id=$1", [sender]);
    await db.query("update public.members set bank_name='신한은행',account_number='000123456789',account_holder='검증 회원' where id=$1", [recipient]);
    await db.query("insert into public.bonuses(member_id,event_key,kind,gross,paid,expired) values($1,'transfer-seed','referral1',100000,100000,0)", [sender]);
    const username = (await db.query<{ username: string }>("select username from public.members where id=$1", [recipient])).rows[0].username;
    const senderUsername = (await db.query<{ username: string }>("select username from public.members where id=$1", [sender])).rows[0].username;
    const login = async (id: string) => {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
      await db.exec("set role authenticated");
    };
    await login(sender);
    const found = (await db.query<{ find_transfer_recipient: any }>("select public.find_transfer_recipient($1)", [username])).rows[0].find_transfer_recipient;
    assert.equal(found.username, username);
    assert.equal((await db.query<{ find_transfer_recipient: any }>("select public.find_transfer_recipient($1)", [senderUsername])).rows[0].find_transfer_recipient, null);
    await assert.rejects(db.query("select public.transfer_member_asset($1,$2,'invalid',1)", [crypto.randomUUID(), username]), /이체 자산을 확인/);
    await assert.rejects(db.query("select private.transfer_member_asset($1,$2,'bonus',1)", [crypto.randomUUID(), username]), /permission denied/);
    const transferId = crypto.randomUUID();
    await db.query("select public.transfer_member_asset($1,$2,'pv',4000)", [transferId, username]);
    await db.query("select public.transfer_member_asset($1,$2,'pv',4000)", [transferId, username]);
    await assert.rejects(db.query("select public.transfer_member_asset($1,$2,'pv',4001)", [transferId, username]), /이미 사용된 요청/);
    await assert.rejects(db.query("select public.transfer_member_asset($1,$2,'pv',7000)", [crypto.randomUUID(), username]), /부족/);
    for (const [asset, amount] of [["bonus", 30000], ["lucky_bag", 2], ["treasure_box", 1]] as const) {
      const id = crypto.randomUUID();
      await db.query("select public.transfer_member_asset($1,$2,$3,$4)", [id, username, asset, amount]);
      await db.query("select public.transfer_member_asset($1,$2,$3,$4)", [id, username, asset, amount]);
      await assert.rejects(db.query("select public.transfer_member_asset($1,$2,$3,$4)", [id, username, asset, amount + 1]), /이미 사용된 요청/);
    }
    for (const [asset, amount] of [["bonus", 80000], ["lucky_bag", 4], ["treasure_box", 2]] as const)
      await assert.rejects(db.query("select public.transfer_member_asset($1,$2,$3,$4)", [crypto.randomUUID(), username, asset, amount]), /부족/);
    const senderBalance = (await db.query<any>("select pv,lucky_bag_count,treasure_box_count,bonus_paid from public.members where id=$1", [sender])).rows[0];
    assert.deepEqual(senderBalance, { pv: 6000, lucky_bag_count: 3, treasure_box_count: 1, bonus_paid: 100000 });
    assert.equal((await db.query<{ withdrawal_available: number }>("select private.withdrawal_available($1)", [sender])).rows[0].withdrawal_available, 70000);
    await login(recipient);
    assert.equal((await db.query<{ withdrawal_available: number }>("select private.withdrawal_available($1)", [recipient])).rows[0].withdrawal_available, 30000);
    assert.deepEqual((await db.query<any>("select pv,lucky_bag_count,treasure_box_count from public.members where id=$1", [recipient])).rows[0],
      { pv: 4000, lucky_bag_count: 2, treasure_box_count: 1 });
    assert.equal((await db.query<{ member_page_data: any }>("select public.member_page_data('bonuses')")).rows[0].member_page_data.memberTransfers.length, 4);
    await login(outsider);
    assert.equal((await db.query("select * from public.member_transfers")).rows.length, 0);
    await login(admin);
    await assert.rejects(db.query("select public.transfer_member_asset($1,$2,'pv',1)", [crypto.randomUUID(), username]), /로그인|이체/);
    assert.equal((await db.query<{ admin_workspace_data: any }>("select public.admin_workspace_data()")).rows[0].admin_workspace_data.memberTransfers.length, 4);
  } finally {
    await db.close();
  }
});
