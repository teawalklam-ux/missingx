// Run with @electric-sql/pglite installed in the test environment.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const { PGlite } = createRequire(import.meta.url)('@electric-sql/pglite')
const db = new PGlite()
const setup = readFileSync(new URL('../../cloud-setup.sql', import.meta.url), 'utf8')
const sql = async query => (await db.query(query)).rows
const one = async query => Object.values((await sql(query))[0])[0]
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth; CREATE SCHEMA storage;
GRANT USAGE ON SCHEMA auth,storage TO authenticated,anon;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.uid')::uuid $$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('email',auth.uid()::text||'@example.org') $$;
CREATE TABLE storage.buckets(id text primary key,name text, public boolean,file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects(bucket_id text,name text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT ALL ON storage.objects TO anon,authenticated;
CREATE POLICY hk_photos_public_read ON storage.objects FOR SELECT TO anon USING (true);
CREATE TABLE hk_households(id uuid PRIMARY KEY,name text NOT NULL,created_at bigint,updated_at bigint,deleted smallint DEFAULT 0);
CREATE POLICY anon_all ON hk_households FOR ALL TO anon USING(true);
GRANT ALL ON hk_households TO anon;
`)
await db.exec(setup)
await db.exec(setup)
const events=readFileSync(new URL('../../supabase/migrations/20261211034109_missingx_item_events.sql',import.meta.url),'utf8')
await db.exec(events)
await db.exec(events)
assert.equal(await one("select public from storage.buckets where id='hk-photos'"),false)
await db.exec("SET ROLE anon")
await assert.rejects(sql("SELECT * FROM hk_item_events"), /permission denied/)
await assert.rejects(sql("SELECT * FROM hk_households"), /permission denied/)
await assert.rejects(sql("SELECT hk_connect()"), /permission denied/)
const login = async id => db.exec(`SET ROLE authenticated; SET test.uid='${id}'`)
await login(crypto.randomUUID())
const home=await one("select hk_connect()")
assert.equal(await one("select hk_connect()"),home)
const invite=await one(`select hk_invite('${home}')`)
const prop=crypto.randomUUID()
await sql(`insert into hk_properties(id,household_id,name,created_at,updated_at) values ('${prop}','${home}','家',1,12)`)
const room=crypto.randomUUID(), item=crypto.randomUUID(), event=crypto.randomUUID()
await sql(`insert into hk_rooms(id,household_id,property_id,name,created_at,updated_at) values('${room}','${home}','${prop}','厨房',1,1)`)
await sql(`insert into hk_items(id,household_id,property_id,room_id,name,type,created_at,updated_at) values('${item}','${home}','${prop}','${room}','牛奶','food',1,1)`)
const append=`insert into hk_item_events(id,household_id,item_id,updated_at,kind,body) values('${event}','${home}','${item}',1,0,'{}') on conflict(id) do nothing`
await sql(append)
await sql(append)
assert.equal(await one('select count(*) from hk_item_events where actor_id=auth.uid()'),1)
await assert.rejects(sql("update hk_item_events set actor_id=gen_random_uuid()"), /permission denied/)
await sql("delete from hk_item_events")
assert.equal(await one("select count(*) from hk_item_events"),1)
await sql(`insert into storage.objects values ('hk-photos','${home}/photo.jpg')`)
await login(crypto.randomUUID())
assert.equal(await one("select count(*) from hk_item_events"),0)
await assert.rejects(sql(append.replace(event,crypto.randomUUID())),/row-level security/)
assert.equal((await sql("select * from hk_properties")).length,0)
assert.equal((await sql("select * from storage.objects")).length,0)
await assert.rejects(sql(`insert into hk_properties(id,household_id,name,created_at,updated_at) values(gen_random_uuid(),'${home}','bad',1,1)`),/row-level security/)
assert.equal(await one(`select hk_connect('${invite}')`),home)
assert.equal((await sql("select * from storage.objects")).length,1)
await assert.rejects(sql(`select hk_invite('${home}')`),/创建者/)
assert.equal(await one("select count(*) from hk_item_events"),1)
await sql("update hk_items set name='',deleted=1,updated_at=3")
assert.equal(await one("select count(*) from hk_item_events"),0)
await sql("update hk_properties set name='新',updated_at=22")
await sql(`insert into hk_properties(id,household_id,name,created_at,updated_at) values ('${prop}','${home}','旧',1,20) ON CONFLICT(id) DO UPDATE SET name=excluded.name,updated_at=excluded.updated_at`)
assert.equal(await one("select name from hk_properties"),"新")
await login(crypto.randomUUID())
await assert.rejects(sql(`select hk_connect('${invite}')`),/邀请码/)
assert.notEqual(await one("select hk_connect()"),home)
assert.equal((await sql("select * from hk_properties")).length,0)
await db.exec("SET ROLE anon")
assert.equal((await sql("select * from storage.objects")).length,0)
await db.exec(`RESET ROLE;
  CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT (current_setting('request.jwt.claims')::jsonb->>'sub')::uuid $$;
  CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$ SELECT current_setting('request.jwt.claims')::jsonb $$;`)
const before = await one('SELECT count(*) FROM hk_households')
await db.exec(readFileSync(new URL('../../cloud-verify.sql',import.meta.url),'utf8'))
assert.equal(await one('SELECT count(*) FROM hk_households'),before)
await db.close()
console.log('PASS migration x2, OTP identity stub, membership, one-time invitation, RLS, private photos, stale upsert')
