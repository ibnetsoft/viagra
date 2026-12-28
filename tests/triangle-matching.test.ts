import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("retired matching preserves history and never credits new purchases", async () => {
 const db = new PGlite();
 try {
  await db.exec(`create role anon;create role service_role bypassrls;create role authenticated;create schema auth;
   create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
   create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
   grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;`);
  const files=(await readdir('supabase/migrations')).filter(f=>f.endsWith('.sql')).sort();
  const migration=files.find(f=>f.includes('recurring_triangle_matching'))!;
  for(const file of files.filter(f=>f<migration)) await db.exec(await readFile('supabase/migrations/'+file,'utf8'));
  const ids=Array.from({length:15},()=>crypto.randomUUID());
  for(let i=0;i<ids.length;i++) {
   await db.query('insert into auth.users values($1,$2,$3)',[ids[i],ids[i]+'@example.invalid',JSON.stringify({name:'매칭테스트',phone:'010-0000-0000'})]);
   await db.query('update public.members set pv=3000000,sponsor_id=$2,position=$3 where id=$1',[ids[i],i?ids[Math.floor((i-1)/2)]:null,i?(i%2?'L':'R'):null]);
  }
  const product=(await db.query<any>('select id from public.products where active limit 1')).rows[0].id;
  const buy=async(i:number,request=crypto.randomUUID())=>{
   await db.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[i]]);
   await db.query('select public.buy_product($1,$2)',[product,request]);return request;
  };
  const triangleCounts=async()=> (await db.query<any>("select kind,count(*)::int as n from public.bonuses where kind like 'triangle%' group by kind order by kind")).rows;
  for(let i=0;i<15;i++) await buy(i);
  const initial=await triangleCounts();
  assert.deepEqual(initial,[{kind:'triangle1',n:7},{kind:'triangle2',n:6},{kind:'triangle3',n:4}]);
  // One-sided repeat purchase before migration must remain waiting.
  await buy(1);
  const ledgerBefore=(await db.query('select * from public.bonuses order by id')).rows;
  await db.exec(await readFile('supabase/migrations/'+migration,'utf8'));
  assert.deepEqual((await db.query('select * from public.bonuses order by id')).rows,ledgerBefore);
  assert.equal((await db.query<any>('select count(*)::int n from private.triangle_matches where migrated')).rows[0].n,7);
  await db.exec(await readFile('supabase/migrations/20261226000000_remove_triangle_bonus.sql','utf8'));
  assert.deepEqual((await db.query('select * from public.bonuses order by id')).rows,ledgerBefore);
  const creditCount=Number((await db.query<any>('select count(*)::int n from private.triangle_credits')).rows[0].n);
  const matchCount=Number((await db.query<any>('select count(*)::int n from private.triangle_matches')).rows[0].n);
  await buy(0);
  const req=await buy(2);
  await buy(2,req);
  for(let i=3;i<15;i++) await buy(i);
  await db.exec('select private.check_triangles();select private.match_triangles(true);');
  assert.deepEqual(await triangleCounts(),initial);
  assert.equal(Number((await db.query<any>('select count(*)::int n from private.triangle_credits')).rows[0].n),creditCount);
  assert.equal(Number((await db.query<any>('select count(*)::int n from private.triangle_matches')).rows[0].n),matchCount);
  await db.exec('set role authenticated');
  await assert.rejects(db.exec('select private.match_triangles(true)'),/permission denied/);
 } finally { await db.close(); }
});
import { seedDemo, demoCredit } from '../src/lib/demo';
import { demoProducts } from '../src/lib/member-data';
test('demo purchases no longer create matching payouts',()=>{
 let data=seedDemo();
 const millionProduct=demoProducts.find(product=>product.pv_price===1000000)!;
 const count=()=>data.bonuses.filter(b=>b.kind.startsWith('triangle')).length;
 assert.equal(count(),0);
 for(const id of ['demo-1','demo-0','demo-2'])
  data=demoCredit(data,id,'새 상품 충전',crypto.randomUUID(),undefined,1000000);
 data=demoCredit(data,'demo-1','재구매',crypto.randomUUID(),millionProduct);
 data=demoCredit(data,'demo-0','재구매',crypto.randomUUID(),millionProduct);
 data=demoCredit(data,'demo-2','재구매',crypto.randomUUID(),millionProduct);
 assert.equal(data.bonuses.filter(b=>b.kind.startsWith('triangle')).length,0);
});
