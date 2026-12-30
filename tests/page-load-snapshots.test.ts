import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("page snapshots keep admin data complete and member data private", async () => {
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
    await db.query("update public.members set name='추천인 회원' where id=$1", [other]);
    await db.query("insert into public.bonuses(member_id,event_key,kind,gross,paid,expired) values($1,'mine','referral1',10000,10000,0),($2,'other','referral1',20000,20000,0)", [member, other]);
    const login = async (id: string) => {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
      await db.exec("set role authenticated");
    };

    await login(admin);
    const topup = crypto.randomUUID();
    const order = crypto.randomUUID();
    await db.query("select public.credit_tier($1,$2,'입금 확인',1000000)", [member, topup]);
    await login(member);
    await db.query("select public.buy_product('caa14000-0000-4000-8000-000000000101',$1)", [order]);
    assert.equal((await db.query<{ address: string }>("select address from public.purchases where id=$1", [order])).rows[0].address, "배송지 미등록");
    await login(admin);
    await assert.rejects(db.query("select public.update_shipping($1,'delivered','')", [order]), /배송지를 등록한 뒤/);
    await login(member);
    await assert.rejects(db.query("select public.force_update_shipping($1,'택배 123')", [order]), /관리자 권한/);
    await login(admin);
    await db.query("select public.force_update_shipping($1,'택배 123')", [order]);
    assert.deepEqual((await db.query<{ shipping_status: string; shipping_forced: boolean; tracking: string; delivered_at: string | null }>(
      "select shipping_status,shipping_forced,tracking,delivered_at from public.purchases where id=$1", [order],
    )).rows.map(({ shipping_status, shipping_forced, tracking, delivered_at }) => ({
      shipping_status, shipping_forced, tracking, delivered: delivered_at !== null,
    })), [{ shipping_status: "delivered", shipping_forced: true, tracking: "택배 123", delivered: true }]);
    assert.equal((await db.query<{ action: string }>("select action from public.audits where detail like $1", [`${order} · %`])).rows[0].action, "배송 강제 완료");
    await db.query("select public.update_shipping($1,'pending','')", [order]);
    assert.equal((await db.query<{ shipping_forced: boolean }>("select shipping_forced from public.purchases where id=$1", [order])).rows[0].shipping_forced, false);
    await login(member);
    await db.query("select public.update_my_address('04524','서울특별시 테스트로 1','101호')");
    assert.equal((await db.query<{ address: string }>("select address from public.purchases where id=$1", [order])).rows[0].address,
      "(04524) 서울특별시 테스트로 1 101호");
    await db.exec("reset role");
    await db.query("update public.members set referrer_id=$2 where id=$1", [member, other]);
    await login(admin);
    const adminData = (await db.query<{ admin_workspace_data: any }>("select public.admin_workspace_data()")).rows[0].admin_workspace_data;
    assert.equal(adminData.profile.id, admin);
    assert.equal(adminData.members.length, 3);
    assert.equal(adminData.bonuses.length, 2);
    assert.deepEqual(adminData.purchases.map((purchase: { id: string }) => purchase.id), [order]);
    assert.equal(adminData.purchases[0].address, "(04524) 서울특별시 테스트로 1 101호");
    assert.deepEqual(adminData.topups.map((entry: { id: string }) => entry.id), [topup]);
    assert.ok(Array.isArray(adminData.centers));
    assert.ok(Array.isArray(adminData.centerStats));
    assert.ok(Array.isArray(adminData.topups));
    assert.ok(Array.isArray(adminData.withdrawals));
    assert.ok(adminData.bonusReportFrom);

    const adminMemberData = (await db.query<{ member_page_data: any }>("select public.member_page_data('bonuses')")).rows[0].member_page_data;
    assert.equal(adminMemberData.member.id, admin);
    assert.equal(adminMemberData.bonuses, undefined);

    await login(member);
    const hiddenAdminData = (await db.query<{ admin_workspace_data: any }>("select public.admin_workspace_data()")).rows[0].admin_workspace_data;
    assert.equal(hiddenAdminData.profile.id, member);
    assert.equal(hiddenAdminData.members, undefined);
    assert.equal(hiddenAdminData.bonuses, undefined);

    const home = (await db.query<{ member_page_data: any }>("select public.member_page_data('home')")).rows[0].member_page_data;
    assert.equal(home.member.id, member);
    assert.equal(home.totalPaid, 10000);
    assert.equal(home.purchaseCount, 1);
    assert.deepEqual(home.purchases.map((purchase: { id: string }) => purchase.id), [order]);
    assert.deepEqual(home.bonuses, []);
    const bonuses = (await db.query<{ member_page_data: any }>("select public.member_page_data('bonuses')")).rows[0].member_page_data;
    assert.deepEqual(bonuses.bonuses.map((bonus: { member_id: string }) => bonus.member_id), [member]);
    const profile = (await db.query<{ member_page_data: any }>("select public.member_page_data('profile')")).rows[0].member_page_data;
    assert.equal(profile.referrerName, "추천인 회원");
    await login(other);
    assert.equal((await db.query<{ member_page_data: any }>("select public.member_page_data('profile')")).rows[0].member_page_data.referrerName, null);
    await login(member);
    const products = (await db.query<{ member_page_data: any }>("select public.member_page_data('products')")).rows[0].member_page_data;
    assert.equal(products.purchaseCount, 1);
    const orders = (await db.query<{ member_page_data: any }>("select public.member_page_data('orders')")).rows[0].member_page_data;
    assert.deepEqual(orders.purchases.map((purchase: { id: string }) => purchase.id), [order]);
    const all = (await db.query<{ member_page_data: any }>("select public.member_page_data('all')")).rows[0].member_page_data;
    assert.equal(all.member.id, member);
    assert.equal(all.totalPaid, home.totalPaid);
    assert.equal(all.purchaseCount, home.purchaseCount);
    assert.deepEqual(all.purchases, orders.purchases);
    assert.deepEqual(all.bonuses, bonuses.bonuses);
    assert.deepEqual(all.products, products.products);
    assert.equal(all.referrerName, profile.referrerName);
    assert.deepEqual(products.products.map((product: { pv_price: number }) => Number(product.pv_price)),
      [500000, 1000000, 2000000, 3000000, 5000000]);
    await assert.rejects(db.query("select public.member_page_data('invalid')"), /화면을 확인/);
  } finally {
    await db.close();
  }
});
