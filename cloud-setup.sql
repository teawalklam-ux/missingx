-- 归位 1.1.0。只在归位项目执行，整段运行。保留历史数据，旧匿名家庭不会自动分配给新用户。
BEGIN;
CREATE TABLE IF NOT EXISTS hk_households (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  owner_id UUID,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  deleted SMALLINT NOT NULL DEFAULT 0
);
ALTER TABLE hk_households ADD COLUMN IF NOT EXISTS owner_id UUID;

CREATE TABLE IF NOT EXISTS hk_members (
  id UUID PRIMARY KEY,
  household_id UUID NOT NULL REFERENCES hk_households(id),
  user_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','editor','viewer')),
  display_name TEXT,
  invited_email TEXT,
  joined_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  deleted SMALLINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS hk_properties (
  id UUID PRIMARY KEY,
  household_id UUID NOT NULL REFERENCES hk_households(id),
  name TEXT NOT NULL,
  sort INT NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  deleted SMALLINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS hk_properties_updated ON hk_properties(updated_at);

CREATE TABLE IF NOT EXISTS hk_rooms (
  id UUID PRIMARY KEY,
  household_id UUID NOT NULL REFERENCES hk_households(id),
  property_id UUID NOT NULL REFERENCES hk_properties(id),
  name TEXT NOT NULL,
  sort INT NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  deleted SMALLINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS hk_rooms_updated ON hk_rooms(updated_at);

CREATE TABLE IF NOT EXISTS hk_items (
  id UUID PRIMARY KEY,
  household_id UUID NOT NULL REFERENCES hk_households(id),
  property_id UUID NOT NULL REFERENCES hk_properties(id),
  room_id UUID NOT NULL REFERENCES hk_rooms(id),
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  qty INT NOT NULL DEFAULT 1,
  unit TEXT NOT NULL DEFAULT '个',
  purchased_at BIGINT,
  expires_at BIGINT,
  note TEXT,
  brand TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  deleted SMALLINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS hk_items_updated ON hk_items(updated_at);
CREATE INDEX IF NOT EXISTS hk_items_household ON hk_items(household_id, deleted);

CREATE TABLE IF NOT EXISTS hk_item_photos (
  id UUID PRIMARY KEY,
  household_id UUID NOT NULL REFERENCES hk_households(id),
  item_id UUID NOT NULL REFERENCES hk_items(id),
  local_path TEXT,
  remote_path TEXT,
  sync_state SMALLINT NOT NULL DEFAULT 0,
  sort INT NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  deleted SMALLINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS hk_item_photos_updated ON hk_item_photos(updated_at);

-- ============================================================

-- 独立的服务端变更序号，设备断网后补传的旧记录也可以被其他设备发现。
CREATE SCHEMA IF NOT EXISTS hk_private;
REVOKE ALL ON SCHEMA hk_private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA hk_private TO authenticated;
CREATE SEQUENCE IF NOT EXISTS hk_private.revision;
GRANT USAGE ON SEQUENCE hk_private.revision TO authenticated;
CREATE OR REPLACE FUNCTION hk_private.stamp() RETURNS trigger LANGUAGE plpgsql
SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.updated_at < OLD.updated_at THEN RETURN NULL; END IF;
  NEW.revision := nextval('hk_private.revision');
  RETURN NEW;
END $$;

DO $$
DECLARE t text; pol text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hk_households','hk_members','hk_properties','hk_rooms','hk_items','hk_item_photos'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname='public' AND tablename=t LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', pol,t);
    END LOOP;
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS revision bigint NOT NULL DEFAULT nextval(''hk_private.revision'')', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I(revision)',t||'_revision',t);
    EXECUTE format('DROP TRIGGER IF EXISTS hk_stamp ON public.%I',t);
    EXECUTE format('CREATE TRIGGER hk_stamp BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION hk_private.stamp()',t);
  END LOOP;
END $$;

CREATE TABLE IF NOT EXISTS hk_private.invites (
  code uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.hk_households(id),
  valid_until timestamptz NOT NULL DEFAULT now() + interval '24 hours'
);
REVOKE ALL ON hk_private.invites FROM PUBLIC, anon, authenticated;
ALTER TABLE hk_private.invites ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION hk_private.access(hid uuid, writing boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT FROM public.hk_households h WHERE h.id=hid AND h.deleted=0 AND h.owner_id IS NOT NULL
      AND (h.owner_id=auth.uid() OR EXISTS (
        SELECT FROM public.hk_members m WHERE m.household_id=h.id AND m.deleted=0
        AND m.user_id=auth.uid()::text AND (NOT writing OR m.role='editor')
      ))
  )
$$;
CREATE POLICY hk_home ON hk_households FOR SELECT TO authenticated USING (hk_private.access(id));
CREATE POLICY hk_people ON hk_members FOR SELECT TO authenticated USING (hk_private.access(household_id));
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hk_properties','hk_rooms','hk_items','hk_item_photos'] LOOP
    EXECUTE format('GRANT INSERT,UPDATE ON public.%I TO authenticated',t);
    EXECUTE format('CREATE POLICY hk_read ON public.%I FOR SELECT TO authenticated USING (hk_private.access(household_id))',t);
    EXECUTE format('CREATE POLICY hk_write ON public.%I FOR ALL TO authenticated USING (hk_private.access(household_id,true)) WITH CHECK (hk_private.access(household_id,true))',t);
  END LOOP;
END $$;

-- 每个邮箱账号绑定一个家庭。在服务器事务中认领一次性邀请码，客户端不能改所有者或角色。
CREATE OR REPLACE FUNCTION hk_private.connect_home(invitation text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  uid uuid := auth.uid(); hid uuid; ts bigint := floor(extract(epoch FROM now()) * 1000);
  mail text := auth.jwt()->>'email'; member_role text := 'owner';
BEGIN
  IF uid IS NULL OR coalesce(mail,'')='' THEN RAISE EXCEPTION '需要邮箱登录'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(uid::text));
  SELECT h.id INTO hid FROM public.hk_households h WHERE h.deleted=0 AND h.owner_id IS NOT NULL
    AND (h.owner_id=uid OR EXISTS (SELECT FROM public.hk_members m WHERE m.household_id=h.id AND m.user_id=uid::text AND m.deleted=0))
    ORDER BY h.created_at LIMIT 1;
  IF hid IS NOT NULL THEN
    IF invitation<>'' THEN RAISE EXCEPTION '此账号已绑定家庭，请使用尚未绑定的邮箱加入'; END IF;
    RETURN hid;
  END IF;
  IF coalesce(invitation,'')<>'' THEN
    DELETE FROM hk_private.invites WHERE code::text=lower(invitation) AND valid_until>now() RETURNING household_id INTO hid;
    IF hid IS NULL THEN RAISE EXCEPTION '邀请码已使用、过期或无效'; END IF;
    member_role := 'editor';
  ELSE
    hid := gen_random_uuid();
    INSERT INTO public.hk_households(id,name,owner_id,created_at,updated_at) VALUES(hid,'我的家',uid,ts,ts);
  END IF;
  INSERT INTO public.hk_members(id,household_id,user_id,role,display_name,invited_email,joined_at,updated_at)
    VALUES(gen_random_uuid(),hid,uid::text,member_role,split_part(mail,'@',1),mail,ts,ts);
  RETURN hid;
END $$;
CREATE OR REPLACE FUNCTION hk_private.invite(hid uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT FROM public.hk_households WHERE id=hid AND owner_id=auth.uid() AND deleted=0)
    THEN RAISE EXCEPTION '仅家庭创建者可邀请'; END IF;
  DELETE FROM hk_private.invites WHERE household_id=hid;
  INSERT INTO hk_private.invites(household_id) VALUES(hid) RETURNING code INTO result;
  RETURN result;
END $$;
CREATE OR REPLACE FUNCTION public.hk_connect(invitation text DEFAULT '') RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT hk_private.connect_home(invitation) $$;
CREATE OR REPLACE FUNCTION public.hk_invite(hid uuid) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT hk_private.invite(hid) $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hk_private FROM PUBLIC,anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA hk_private TO authenticated;
REVOKE ALL ON FUNCTION public.hk_connect(text), public.hk_invite(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hk_connect(text), public.hk_invite(uuid) TO authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('hk-photos', 'hk-photos', false, 5242880, ARRAY['image/jpeg'])
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg'];

DROP POLICY IF EXISTS "hk_photos_public_read"   ON storage.objects;
DROP POLICY IF EXISTS "hk_photos_public_insert" ON storage.objects;
DROP POLICY IF EXISTS "hk_photos_public_update" ON storage.objects;
DROP POLICY IF EXISTS "hk_photos_public_delete" ON storage.objects;
DROP POLICY IF EXISTS "hk_photos_member_read"   ON storage.objects;
DROP POLICY IF EXISTS "hk_photos_member_insert" ON storage.objects;
DROP POLICY IF EXISTS "hk_photos_member_update" ON storage.objects;
DROP POLICY IF EXISTS "hk_photos_member_delete" ON storage.objects;


CREATE OR REPLACE FUNCTION hk_private.photo_access(object_name text, writing boolean)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
BEGIN
  RETURN hk_private.access(split_part(object_name,'/',1)::uuid,writing);
EXCEPTION WHEN invalid_text_representation THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION hk_private.photo_access(text,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION hk_private.photo_access(text,boolean) TO authenticated;
CREATE POLICY "hk_photos_member_read" ON storage.objects FOR SELECT TO authenticated
 USING (bucket_id='hk-photos' AND hk_private.photo_access(name,false));
CREATE POLICY "hk_photos_member_insert" ON storage.objects FOR INSERT TO authenticated
 WITH CHECK (bucket_id='hk-photos' AND hk_private.photo_access(name,true));
CREATE POLICY "hk_photos_member_update" ON storage.objects FOR UPDATE TO authenticated
 USING (bucket_id='hk-photos' AND hk_private.photo_access(name,true))
 WITH CHECK (bucket_id='hk-photos' AND hk_private.photo_access(name,true));
CREATE POLICY "hk_photos_member_delete" ON storage.objects FOR DELETE TO authenticated
 USING (bucket_id='hk-photos' AND hk_private.photo_access(name,true));
NOTIFY pgrst, 'reload schema';
COMMIT;
