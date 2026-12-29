import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("bonus reporting reset preserves prior topup boundary, payouts, and history", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role service_role bypassrls;create role authenticated;create schema auth;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;`);
    const files = (await readdir("supabase/migrations")).filter((name) => name.endsWith(".sql")).sort();
    const reset = files.findIndex((name) => name.includes("bonus_reporting_reset_boundary"));
    assert.ok(reset > 0);
    for (const file of files.slice(0, reset))
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    const id = crypto.randomUUID();
    await db.query("insert into auth.users values($1,$2,$3)", [id, `${id}@example.invalid`, JSON.stringify({ name: "집계 회원", phone: "010-0000-0000" })]);
    await db.query("update public.members set bonus_limit=100000,bonus_paid=10000 where id=$1", [id]);
    await db.query("insert into public.bonuses(member_id,event_key,kind,gross,paid,expired) values($1,'old-bonus','referral1',10000,10000,0)", [id]);
    await db.exec("insert into public.admin_reporting_settings(id,topup_report_from) values(1,'2026-12-28T07:22:02Z')");
    for (const file of files.slice(reset))
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    const settings = (await db.query<any>("select topup_report_from,bonus_report_from from public.admin_reporting_settings where id=1")).rows[0];
    assert.equal(new Date(settings.topup_report_from).toISOString(), "2026-12-28T07:22:02.000Z");
    assert.ok(new Date(settings.bonus_report_from).getTime() > 0);
    assert.equal(Number((await db.query<any>("select bonus_paid from public.members where id=$1", [id])).rows[0].bonus_paid), 10000);
    assert.equal(Number((await db.query<any>("select sum(paid) as paid from public.bonuses where member_id=$1", [id])).rows[0].paid), 10000);
  } finally {
    await db.close();
  }
});
