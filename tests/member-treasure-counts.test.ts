import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("admin saves member counts without changing financial balances, and members cannot edit them", async () => {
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
    const login = async (id: string) => {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
      await db.exec("set role authenticated");
    };
    const save = (bags: number, boxes: number) => db.query(
      "select public.update_member_with_collectibles($1,'검증 회원','010-0000-0000','00000','주소','','active',null,null,null,null,null,null,null,$2,$3)",
      [member, bags, boxes],
    );
    await login(admin);
    await save(5, 1);
    const first = (await db.query<any>("select lucky_bag_count,treasure_box_count,pv,bonus_paid,bonus_limit from public.members where id=$1", [member])).rows[0];
    assert.deepEqual([first.lucky_bag_count, first.treasure_box_count], [5, 1]);
    assert.deepEqual([Number(first.pv), Number(first.bonus_paid), Number(first.bonus_limit)], [0, 0, 0]);
    await save(0, 0);
    await assert.rejects(save(-1, 0), /보유 개수/);
    await login(member);
    await assert.rejects(save(99, 99), /관리자 권한/);
    const final = (await db.query<any>("select lucky_bag_count,treasure_box_count from public.members where id=$1", [member])).rows[0];
    assert.deepEqual([final.lucky_bag_count, final.treasure_box_count], [0, 0]);
  } finally {
    await db.close();
  }
});
