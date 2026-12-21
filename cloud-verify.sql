-- 可选的隔离验证。仅在升级后执行，测试数据在事务末尾回滚，不发送邮件。
BEGIN;
DO $test$
DECLARE
 a uuid := gen_random_uuid();
 b uuid := gen_random_uuid();
 c uuid := gen_random_uuid();
 h uuid;
 i uuid;
 p uuid := gen_random_uuid();
 r uuid := gen_random_uuid();
 it uuid := gen_random_uuid();
 ev uuid := gen_random_uuid();
BEGIN
 IF EXISTS(SELECT FROM storage.buckets WHERE id='hk-photos' AND public) THEN RAISE EXCEPTION 'public photos'; END IF;
 IF EXISTS(SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN ('hk_households','hk_members','hk_items','hk_item_events','hk_rooms','hk_item_photos','hk_properties') AND (NOT relrowsecurity OR has_table_privilege('anon',oid,'select,insert,update,delete'))) THEN RAISE EXCEPTION 'anonymous access'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',a,'email','owner@example.invalid','role','authenticated')::text,true);
 h:=public.hk_connect('');
 i:=public.hk_invite(h);
 INSERT INTO public.hk_properties(id,household_id,name,created_at,updated_at) VALUES(p,h,'verification',1,1);
 INSERT INTO public.hk_rooms(id,household_id,property_id,name,created_at,updated_at) VALUES(r,h,p,'verification',1,1);
 INSERT INTO public.hk_items(id,household_id,property_id,room_id,name,type,created_at,updated_at) VALUES(it,h,p,r,'verification','food',1,1);
 INSERT INTO public.hk_item_events(id,household_id,item_id,updated_at,kind,body) VALUES(ev,h,it,1,0,'{}') ON CONFLICT(id) DO NOTHING;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',b,'email','member@example.invalid','role','authenticated')::text,true);
 IF EXISTS(SELECT FROM public.hk_properties WHERE id=p) THEN RAISE EXCEPTION 'uninvited access'; END IF;
 IF EXISTS(SELECT FROM public.hk_item_events WHERE id=ev) THEN RAISE EXCEPTION 'history leak'; END IF;
 IF public.hk_connect(i::text)<>h THEN RAISE EXCEPTION 'invite mismatch'; END IF;
 IF NOT EXISTS(SELECT FROM public.hk_properties WHERE id=p) THEN RAISE EXCEPTION 'missing member access'; END IF;
 IF NOT EXISTS(SELECT FROM public.hk_item_events WHERE id=ev AND actor_id=a) THEN RAISE EXCEPTION 'history author'; END IF;
 UPDATE public.hk_items SET name='',deleted=1,updated_at=2 WHERE id=it;
 IF EXISTS(SELECT FROM public.hk_item_events WHERE id=ev) THEN RAISE EXCEPTION 'history purge'; END IF;
 IF NOT hk_private.photo_access(h::text||'/file.jpg',true) THEN RAISE EXCEPTION 'member storage'; END IF;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',c,'email','other@example.invalid','role','authenticated')::text,true);
 IF hk_private.photo_access(h::text||'/file.jpg',false) THEN RAISE EXCEPTION 'storage leak'; END IF;
 IF EXISTS(SELECT FROM public.hk_properties WHERE id=p) THEN RAISE EXCEPTION 'tenant leak'; END IF;
 RESET ROLE;
END
$test$;
ROLLBACK;
